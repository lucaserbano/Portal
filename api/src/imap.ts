// Caixa de e-mail da Ars, só leitura: EXAMINE e BODY.PEEK não marcam nada como lido, e nenhum comando daqui altera a caixa.
// O texto das mensagens vai para o agente e não é guardado; ficam só remetente, assunto e data, por 60 dias.
import { connect } from 'cloudflare:sockets';
import type { Env } from './index';
import { now } from './lib/base';
import { parseMail } from './mime';

const DAYS = 4; // cobre o fim de semana: de sexta às 7h até segunda às 7h
const MAX = 20;
const MAX_SPAM = 6;
const BODY_BYTES = 8_000; // sobra para 4.000 caracteres de texto e cabe no processamento do plano grátis
const MAX_BYTES = 2_000_000;

type Socket = { readable: ReadableStream<Uint8Array>; writable: WritableStream<Uint8Array>; close(): Promise<unknown> };
type Open = (host: string) => Socket;
const tls: Open = (host) => connect({ hostname: host, port: 993 }, { secureTransport: 'on', allowHalfOpen: false }) as unknown as Socket;

class BadPassword extends Error {}
/** Uma resposta do servidor: o texto e os blocos {n} que vieram dentro dela */
type Reply = { text: string; blocks: Uint8Array[] };

class Imap {
  private r: ReadableStreamDefaultReader<Uint8Array>;
  private w: WritableStreamDefaultWriter<Uint8Array>;
  private buf = new Uint8Array();
  private total = 0;
  private n = 1;
  constructor(s: Socket) {
    this.r = s.readable.getReader();
    this.w = s.writable.getWriter();
  }
  private async more() {
    const { value, done } = await this.r.read();
    if (done || !value) throw new Error('conexão encerrada');
    if ((this.total += value.length) > MAX_BYTES) throw new Error('resposta grande demais');
    const b = new Uint8Array(this.buf.length + value.length);
    b.set(this.buf);
    b.set(value, this.buf.length);
    this.buf = b;
  }
  private async take(n: number) {
    while (this.buf.length < n) await this.more();
    const b = this.buf.slice(0, n);
    this.buf = this.buf.slice(n);
    return b;
  }
  private async line() {
    for (let from = 0; ; ) {
      const i = this.buf.indexOf(10, from);
      if (i >= 0) return new TextDecoder().decode(await this.take(i + 1)).replace(/\r?\n$/, '');
      from = this.buf.length;
      await this.more();
    }
  }
  async reply(): Promise<Reply> {
    const out: Reply = { text: await this.line(), blocks: [] };
    for (let m; (m = /\{(\d+)\}$/.exec(out.text)); ) {
      out.blocks.push(await this.take(+m[1]));
      out.text = out.text.slice(0, m.index) + '\u0000' + (await this.line());
    }
    return out;
  }
  send = (s: string) => this.w.write(new TextEncoder().encode(s + '\r\n'));
  /** Envia e junta as respostas até a confirmação */
  async run(cmd: string) {
    const tag = `a${++this.n}`;
    await this.send(`${tag} ${cmd}`);
    const got: Reply[] = [];
    for (;;) {
      const r = await this.reply();
      if (!r.text.startsWith(`${tag} `)) got.push(r);
      else if (/^\S+ OK/i.test(r.text)) return got;
      else throw new Error(`recusado: ${cmd.split(' ')[0]}`);
    }
  }
  async login(user: string, pass: string) {
    await this.reply();
    await this.send('a1 AUTHENTICATE PLAIN');
    if (!(await this.reply()).text.startsWith('+')) throw new Error('login não aceito pelo servidor');
    await this.send(btoa(String.fromCharCode(...new TextEncoder().encode(`\0${user}\0${pass}`))));
    for (;;) {
      const { text } = await this.reply();
      if (/^a1 OK/i.test(text)) return;
      if (text.startsWith('a1 ')) throw new BadPassword();
    }
  }
}

const quote = (s: string) => `"${s.replace(/[\\"]/g, '\\$&')}"`;
type Found = { id: string; uid: number; spam: boolean };
export type Message = { id: string; de: string; responder_para?: string; assunto: string; quando: string; spam?: true; texto: string };
export type Mailbox = { mensagens: Message[]; aviso?: string };

async function read(env: Env, run: string, im: Imap): Promise<Mailbox> {
  const own = [env.ARS_IMAP_USER!, env.NOTIFY_EMAIL ?? ''].map((a) => a.toLowerCase());
  await im.login(env.ARS_IMAP_USER!, env.ARS_IMAP_PASSWORD!);
  const spam = (await im.run('LIST "" "*"'))
    .map((l) => /^\* LIST \(([^)]*)\) (?:"[^"]*"|NIL) (?:"((?:[^"\\]|\\.)*)"|(\S+))$/i.exec(l.text))
    .find((m) => m && (/\\Junk\b/i.test(m[1]) || /(^|[./])(junk|spam)$/i.test(m[2] ?? m[3])));
  const since = now() - DAYS * 86400;
  const [, d, m, y] = new Date((since - 86400) * 1000).toUTCString().split(' ');
  // o que já foi entregue a uma execução que terminou não volta; se o agente parou no meio, volta
  const seen = new Set((await env.DB.prepare("SELECT s.id FROM mail_seen s JOIN agent_runs r ON r.id = s.run_id WHERE r.status = 'concluido' OR s.replied_at IS NOT NULL").all<{ id: string }>()).results.map((r) => r.id));

  // os avisos que o portal manda para a própria caixa ficam de fora já na busca, para não ocupar o lugar dos outros
  const open = async (box: string, isSpam: boolean, max: number) => {
    const validity = (await im.run(`EXAMINE ${quote(box)}`)).map((l) => /UIDVALIDITY (\d+)/i.exec(l.text)?.[1]).find(Boolean) ?? '0';
    const uids = (await im.run(`UID SEARCH SINCE ${+d}-${m}-${y} NOT FROM ${quote(env.ARS_IMAP_USER!)}`)).flatMap((l) => (/^\* SEARCH/i.test(l.text) ? (l.text.match(/\d+/g) ?? []) : [])).map(Number);
    const fresh: Found[] = uids.map((uid) => ({ uid, spam: isSpam, id: `ml_${isSpam ? 's' : 'e'}${validity}_${uid}` })).filter((f) => !seen.has(f.id)).sort((a, b) => b.uid - a.uid);
    const pick = fresh.slice(0, max);
    const got: (Message & { at: number; row: ReturnType<typeof parseMail> })[] = [];
    if (pick.length) {
      const list = await im.run(`UID FETCH ${pick.map((f) => f.uid).join(',')} (UID INTERNALDATE BODY.PEEK[HEADER.FIELDS (FROM REPLY-TO SUBJECT MESSAGE-ID CONTENT-TYPE CONTENT-TRANSFER-ENCODING)] BODY.PEEK[TEXT]<0.${BODY_BYTES}>)`);
      for (const r of list) {
        const f = pick.find((x) => x.uid === Number(/\bUID (\d+)/i.exec(r.text)?.[1]));
        const at = Date.parse(/INTERNALDATE "([^"]+)"/i.exec(r.text)?.[1].trim().replace(/-/g, ' ').replace(/ (\d{4})$/, ' -$1') ?? '') / 1000 || now();
        if (!f || !r.blocks.length || at < since) continue;
        const row = parseMail(r.blocks[0], r.blocks[1] ?? new Uint8Array());
        if (own.includes(row.from_addr)) continue;
        got.push({
          id: f.id,
          de: row.from_name ? `${row.from_name} <${row.from_addr}>` : row.from_addr,
          ...(row.reply_to && row.reply_to !== row.from_addr && { responder_para: row.reply_to }),
          assunto: row.subject,
          quando: new Date(at * 1000).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }),
          ...(isSpam && { spam: true as const }),
          texto: row.text,
          at,
          row,
        });
      }
    }
    return { got, left: fresh.length - pick.length };
  };

  const junk = spam ? await open((spam[2] ?? spam[3]).replace(/\\(.)/g, '$1'), true, MAX_SPAM) : { got: [], left: 0 };
  const inbox = await open('INBOX', false, MAX - junk.got.length);
  const all = [...inbox.got, ...junk.got];
  if (all.length) {
    await env.DB.batch(
      all.map(({ id, spam: s, at, row }) =>
        env.DB.prepare(
          'INSERT INTO mail_seen (id, run_id, message_id, from_name, from_addr, reply_to, subject, sent_at, spam, seen_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET run_id = excluded.run_id',
        ).bind(id, run, row.message_id, row.from_name, row.from_addr, row.reply_to, row.subject, Math.floor(at), s ? 1 : 0, now()),
      ),
    );
  }
  const left = inbox.left + junk.left;
  return { mensagens: all.map(({ at: _a, row: _r, ...x }) => x), ...(left && { aviso: `Há mais ${left} mensagens na caixa da Ars além destas.` }) };
}

/** Mensagens novas da caixa da Ars. Qualquer falha vira aviso: o resto do trabalho do carteiro segue. */
export async function readMailbox(env: Env, run: string, open: Open = tls, timeout = 20_000): Promise<Mailbox> {
  if (!env.ARS_IMAP_PASSWORD || !env.ARS_IMAP_HOST || !env.ARS_IMAP_USER) return { mensagens: [], aviso: 'A caixa da Ars ainda não está ligada ao portal.' };
  let s: Socket | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    s = open(env.ARS_IMAP_HOST);
    const work = read(env, run, new Imap(s));
    work.catch(() => {}); // se o tempo acabar antes, o erro tardio não sobra solto
    return await Promise.race([work, new Promise<never>((_, no) => (timer = setTimeout(() => no(new Error('tempo esgotado')), timeout)))]);
  } catch (e) {
    if (e instanceof BadPassword) return { mensagens: [], aviso: 'A caixa da Ars recusou a senha gravada no portal.' };
    console.log(JSON.stringify({ onde: 'imap', erro: (e as Error).message }));
    return { mensagens: [], aviso: 'A caixa da Ars não respondeu agora.' };
  } finally {
    clearTimeout(timer);
    s?.close().catch(() => {});
  }
}

export const pruneMail = (env: Env) => env.DB.prepare('DELETE FROM mail_seen WHERE seen_at < ?').bind(now() - 60 * 86400).run();
