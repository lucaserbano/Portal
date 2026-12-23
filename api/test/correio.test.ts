import { env } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { pruneMail, readMailbox } from '../src/imap';
import { parseMail } from '../src/mime';
import { now, seedClient } from './helpers';

const e = env as any;
const bin = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0) & 255);
const utf8 = (s: string) => new TextEncoder().encode(s);
const b64 = (b: Uint8Array) => btoa(String.fromCharCode(...b));
const mail = (head: string, body: string | Uint8Array) => parseMail(utf8(head.replace(/\n/g, '\r\n') + '\r\n\r\n'), typeof body === 'string' ? utf8(body) : body);

describe('ler mensagem', () => {
  it('assunto e nome codificados, inclusive letra cortada entre dois pedaços', () => {
    const acao = utf8('ação');
    const m = mail(`From: =?ISO-8859-1?Q?Jo=E3o_Silva?= <Joao@Exemplo.com>\nSubject: =?UTF-8?B?${b64(acao.slice(0, 2))}?=\n =?UTF-8?B?${b64(acao.slice(2))}?= em aberto\nMessage-ID: <a@b>`, 'oi');
    expect(m).toMatchObject({ from_name: 'João Silva', from_addr: 'joao@exemplo.com', subject: 'ação em aberto', message_id: '<a@b>', text: 'oi' });
  });

  it('texto em ISO-8859-1 com quoted-printable', () => {
    expect(mail('Content-Type: text/plain; charset=ISO-8859-1\nContent-Transfer-Encoding: quoted-printable', 'Ol=E1, tudo =\r\nbem?').text).toBe('Olá, tudo bem?');
  });

  it('texto em 8 bits, sem codificação', () => {
    expect(mail('Content-Type: text/plain; charset="iso-8859-1"', bin('Ol\xe1')).text).toBe('Olá');
    expect(mail('Content-Type: text/plain; charset=inventado', utf8('Olá')).text).toBe('Olá');
  });

  it('prefere o texto puro; base64 cortado no meio não quebra', () => {
    const b = b64(utf8('Orçamento para o logo. '.repeat(20)));
    const m = mail('Content-Type: multipart/alternative; boundary="x=1"', `--x=1\r\nContent-Type: text/html\r\n\r\n<b>html</b>\r\n--x=1\r\nContent-Type: text/plain; charset=utf-8\r\nContent-Transfer-Encoding: base64\r\n\r\n${b.slice(0, 101)}`);
    expect(m.text).toMatch(/^Orçamento para o logo\. Orçamento/);
    expect(m.text).not.toContain('html');
  });

  it('partes dentro de partes, com anexo ignorado', () => {
    const m = mail('Content-Type: multipart/mixed; boundary=A', '--A\r\nContent-Type: multipart/alternative; boundary=B\r\n\r\n--B\r\nContent-Type: text/plain\r\n\r\nCorpo\r\n--B--\r\n--A\r\nContent-Type: text/plain; name=nota.txt\r\nContent-Disposition: attachment; filename=nota.txt\r\n\r\nSEGREDO DO ANEXO\r\n--A--');
    expect(m.text).toBe('Corpo');
  });

  it('só HTML: tira estilo, script e etiquetas', () => {
    expect(mail('Content-Type: text/html; charset=utf-8', '<style>p{color:red}</style><p>Ol&aacute;&nbsp;Ana &amp; Bia</p><script>x()</script><p>Tudo&#32;bem?<br>Sim &lt;3</p><!-- oculto -->').text).toBe('Olá Ana & Bia\nTudo bem?\nSim <3');
  });

  it('corta o histórico citado e textos longos', () => {
    expect(mail('Content-Type: text/plain', 'Pode ser.\r\n\r\n> antiga\r\n> outra').text).toBe('Pode ser.');
    expect(mail('Content-Type: text/plain', 'a'.repeat(9000)).text.length).toBeLessThanOrEqual(4001);
  });

  it('endereço: vale o de verdade, não o nome que imita outro', () => {
    expect(mail('From: "banco@itau.com.br <banco@itau.com.br>" <golpe@x.com>\nReply-To: outro@y.com', '')).toMatchObject({ from_addr: 'golpe@x.com', reply_to: 'outro@y.com' });
    expect(mail('From: sem endereco\nReply-To: a@b@c, <x>', '')).toMatchObject({ from_addr: '', reply_to: '' });
    expect(mail('', '')).toMatchObject({ from_addr: '', subject: '', text: '' });
  });
});

// ---------- servidor de mentira ----------
type Msg = { uid: number; head: string; body: string; at?: number };
let boxes: Record<string, Msg[]>;
let log: string[];
let mode: 'ok' | 'senha' | 'mudo' | 'cai';
const imapDate = (t: number) => {
  const d = new Date(t * 1000).toUTCString().split(' ');
  return `${d[1]}-${d[2]}-${d[3]} ${d[4]} +0000`;
};
function fake() {
  const toClient = new TransformStream<Uint8Array, Uint8Array>();
  const toServer = new TransformStream<Uint8Array, Uint8Array>();
  const w = toClient.writable.getWriter();
  // resposta em pedaços pequenos, como numa rede ruim
  const say = async (s: string) => {
    const b = utf8(s);
    for (let i = 0; i < b.length; i += 700) await w.write(b.slice(i, i + 700));
  };
  (async () => {
    if (mode === 'mudo') return;
    await say('* OK pronto\r\n');
    const r = toServer.readable.getReader();
    let buf = '';
    let box: Msg[] = [];
    for (;;) {
      const { value, done } = await r.read();
      if (done) return;
      buf += new TextDecoder().decode(value);
      for (let n; (n = buf.indexOf('\r\n')) >= 0; ) {
        const l = buf.slice(0, n);
        buf = buf.slice(n + 2);
        log.push(l);
        const [tag, ...rest] = l.split(' ');
        const cmd = rest.join(' ');
        if (cmd === 'AUTHENTICATE PLAIN') await say('+ \r\n');
        else if (!cmd) await say(mode === 'senha' ? 'a1 NO [AUTHENTICATIONFAILED] nao\r\n' : 'a1 OK dentro\r\n');
        else if (cmd.startsWith('LIST')) await say(`* LIST (\\HasNoChildren) "." INBOX\r\n* LIST (\\HasNoChildren \\Junk) "." "INBOX.Lixo Eletronico"\r\n* LIST (\\Sent) "." INBOX.Sent\r\n${tag} OK\r\n`);
        else if (cmd.startsWith('EXAMINE')) {
          box = boxes[cmd.slice(8).replace(/"/g, '')] ?? [];
          await say(`* ${box.length} EXISTS\r\n* OK [UIDVALIDITY 77] ok\r\n${tag} OK [READ-ONLY]\r\n`);
        } else if (cmd.startsWith('UID SEARCH')) await say(`* SEARCH ${box.filter((m) => !(/NOT FROM "([^"]+)"/.exec(cmd)?.[1] && m.head.includes(/NOT FROM "([^"]+)"/.exec(cmd)![1]))).map((m) => m.uid).join(' ')}\r\n${tag} OK\r\n`);
        else if (cmd.startsWith('UID FETCH')) {
          if (mode === 'cai') return void (await w.abort(new Error('caiu')));
          const ids = cmd.split(' ')[2].split(',').map(Number);
          for (const m of box.filter((x) => ids.includes(x.uid))) {
            const h = m.head.replace(/\n/g, '\r\n') + '\r\n\r\n';
            await say(`* 1 FETCH (UID ${m.uid} INTERNALDATE "${imapDate(m.at ?? now() - 60)}" BODY[HEADER.FIELDS (FROM)] {${utf8(h).length}}\r\n${h} BODY[TEXT]<0> {${utf8(m.body).length}}\r\n${m.body})\r\n`);
          }
          await say(`${tag} OK\r\n`);
        } else await say(`${tag} OK\r\n`);
      }
    }
  })().catch(() => {});
  return { readable: toClient.readable, writable: toServer.writable, close: async () => {} };
}
const run = async (id: string, status = 'rodando') =>
  env.DB.prepare("INSERT OR REPLACE INTO agent_runs (id, day, agent, slot, asked_by, status, asked_at) VALUES (?, '2027-01-01', 'carteiro', ?, 'botao', ?, 1)").bind(id, id, status).run();
const read = (id: string) => readMailbox(env, id, fake as any, 400);

beforeEach(async () => {
  await seedClient();
  Object.assign(e, { ARS_IMAP_HOST: 'imap.teste', ARS_IMAP_USER: 'contato@ars.teste', ARS_IMAP_PASSWORD: 'sênha "difícil"\\' });
  mode = 'ok';
  log = [];
  boxes = {
    INBOX: [
      { uid: 5, head: 'From: Ana <ana@exemplo.com>\nReply-To: ana.pessoal@exemplo.com\nSubject: Logo\nMessage-ID: <1@x>', body: 'Quanto custa?\r\nA1 OK ) {3}' },
      { uid: 6, head: 'From: Ars <contato@ars.teste>\nSubject: aviso do portal', body: 'x' },
      { uid: 7, head: 'From: velho@exemplo.com\nSubject: antiga', body: 'x', at: now() - 10 * 86400 },
    ],
    'INBOX.Lixo Eletronico': [{ uid: 5, head: 'From: bia@exemplo.com\nSubject: Proposta', body: 'Oi' }],
  };
  await run('ex_1');
});
afterEach(() => {
  for (const k of ['ARS_IMAP_HOST', 'ARS_IMAP_USER', 'ARS_IMAP_PASSWORD']) delete e[k];
});

describe('caixa da Ars', () => {
  it('lê a entrada e o spam, sem marcar como lida e sem as próprias mensagens', async () => {
    const r = await read('ex_1');
    expect(r.aviso).toBeUndefined();
    expect(r.mensagens).toMatchObject([
      { de: 'Ana <ana@exemplo.com>', responder_para: 'ana.pessoal@exemplo.com', assunto: 'Logo', texto: 'Quanto custa?\nA1 OK ) {3}' },
      { de: 'bia@exemplo.com', assunto: 'Proposta', spam: true },
    ]);
    expect(new Set(r.mensagens.map((m: any) => m.id)).size).toBe(2);
    const all = log.join('\n');
    expect(all).toContain('BODY.PEEK[TEXT]');
    expect(all).not.toMatch(/SELECT|STORE|EXPUNGE|COPY|MOVE|APPEND|BODY\[/);
    expect(new TextDecoder().decode(bin(atob(log[1])))).toBe('\0contato@ars.teste\0sênha "difícil"\\');
  });

  it('guarda quem escreveu, nunca o texto', async () => {
    await read('ex_1');
    const rows = (await env.DB.prepare('SELECT * FROM mail_seen ORDER BY subject').all<any>()).results;
    expect(rows).toMatchObject([{ from_addr: 'ana@exemplo.com', reply_to: 'ana.pessoal@exemplo.com', message_id: '<1@x>', spam: 0 }, { from_addr: 'bia@exemplo.com', spam: 1 }]);
    expect(JSON.stringify(rows)).not.toContain('Quanto custa');
  });

  it('se o agente não terminou, a mensagem volta na próxima; se terminou, não', async () => {
    await read('ex_1');
    await run('ex_2');
    expect((await read('ex_2')).mensagens).toHaveLength(2);
    await run('ex_2', 'concluido');
    await run('ex_3');
    expect((await read('ex_3')).mensagens).toHaveLength(0);
  });

  it('no máximo 20 mensagens, as mais novas, avisando que há outras', async () => {
    boxes.INBOX = Array.from({ length: 40 }, (_, i) => ({ uid: 100 + i, head: `From: p${i}@exemplo.com\nSubject: M${i}`, body: 'x' }));
    const r = await read('ex_1');
    expect(r.mensagens).toHaveLength(20);
    expect(r.mensagens.map((m: any) => m.assunto)).toContain('M39');
    expect(r.mensagens.map((m: any) => m.assunto)).toContain('Proposta');
    expect(r.aviso).toMatch(/mais/);
  });

  it('avisos do próprio portal não tomam o lugar dos e-mails de verdade', async () => {
    boxes.INBOX = [{ uid: 1, head: 'From: ana@exemplo.com\nSubject: Real', body: 'x' }, ...Array.from({ length: 40 }, (_, i) => ({ uid: 100 + i, head: 'From: Ars <contato@ars.teste>\nSubject: aviso', body: 'x' }))];
    const r = await read('ex_1');
    expect(r.mensagens.map((m: any) => m.assunto)).toEqual(['Real', 'Proposta']);
    expect(r.aviso).toBeUndefined();
  });

  it.each([['senha', /senha/i], ['mudo', /não respondeu/], ['cai', /não respondeu/]] as const)('%s: avisa e segue, sem mostrar a senha', async (m, text) => {
    mode = m;
    const r = await read('ex_1');
    expect(r.mensagens).toEqual([]);
    expect(r.aviso).toMatch(text);
    expect(JSON.stringify(r)).not.toContain('difícil');
  });

  it('sem senha gravada, avisa que não está ligada', async () => {
    delete e.ARS_IMAP_PASSWORD;
    expect(await read('ex_1')).toMatchObject({ mensagens: [], aviso: expect.stringMatching(/não está ligada/) });
    expect(log).toHaveLength(0);
  });

  it('esquece depois de 60 dias', async () => {
    await read('ex_1');
    await env.DB.prepare("UPDATE mail_seen SET seen_at = ? WHERE from_addr = 'ana@exemplo.com'").bind(now() - 61 * 86400).run();
    await pruneMail(env);
    expect(await env.DB.prepare('SELECT COUNT(*) AS n FROM mail_seen').first('n')).toBe(1);
  });
});
