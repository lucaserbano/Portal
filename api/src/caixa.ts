// Caixa de e-mail da Ars. O Worker não consegue abri-la: a Cloudflare proíbe conexões para a própria rede, onde fica o
// servidor da Hostinger. Quem lê é uma rotina do GitHub Actions no repositório de dados (.github/workflows/caixa.yml),
// sem marcar nada como lido, e entrega aqui. O portal pede a leitura 10 minutos antes de cada rodada do carteiro: o
// horário do próprio GitHub atrasa horas ou nem roda. O texto fica só até o carteiro terminar.
import { Hono } from 'hono';
import type { Env } from './index';
import { type Row, line, now } from './lib/base';

const DAYS = 4; // cobre o fim de semana: de sexta às 7h até segunda às 7h
const MAX = 20;
const MAX_SPAM = 6;
const MAX_TEXT = 4000;
const MAX_BODY = 1_000_000;
const STALE_S = 3 * 3600;
const KEY = 'caixa_ars';
const ISSUER = 'https://token.actions.githubusercontent.com';

// ---------- Pedir a leitura ----------
/** Usa a chave do backup, que já pode gravar no repositório de dados. Se falhar, o carteiro avisa que a última leitura é antiga. */
export async function askReading(env: Env) {
  if (!env.GITHUB_TOKEN) return false;
  let why: unknown = 'rede';
  try {
    const r = await fetch(`https://api.github.com/repos/${env.BACKUP_REPO}/dispatches`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.GITHUB_TOKEN}`, Accept: 'application/vnd.github+json', 'User-Agent': 'pyle-caixa', 'X-GitHub-Api-Version': '2022-11-28', 'Content-Type': 'application/json' },
      body: JSON.stringify({ event_type: 'ler-caixa' }),
      signal: AbortSignal.timeout(15_000),
    });
    if (r.ok) return true;
    why = r.status;
  } catch {}
  console.log(JSON.stringify({ onde: 'pedir leitura da caixa', erro: why }));
  return false;
}

// ---------- Quem entrega ----------
const unb64 = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const json = (s: string) => JSON.parse(new TextDecoder().decode(unb64(s))) as Row;

/** O GitHub assina um certificado para cada execução. Vale só o da rotina caixa.yml, no ramo main do repositório de dados: não há senha para vazar. */
async function fromRoutine(env: Env, auth: string) {
  try {
    const [h, p, s, extra] = auth.replace(/^Bearer /, '').split('.');
    const head = json(h);
    if (head.alg !== 'RS256' || !s || extra !== undefined) return false;
    const c = json(p);
    const ok =
      c.iss === ISSUER &&
      c.aud === env.SITE_URL &&
      c.repository === env.BACKUP_REPO &&
      c.repository_visibility === 'private' &&
      c.ref === 'refs/heads/main' &&
      c.workflow_ref === `${env.BACKUP_REPO}/.github/workflows/caixa.yml@refs/heads/main` &&
      c.exp > now() &&
      !(c.nbf > now() + 60);
    if (!ok) return false;
    const { keys } = (await (await fetch(`${ISSUER}/.well-known/jwks`, { signal: AbortSignal.timeout(10_000) })).json()) as { keys: (JsonWebKey & { kid: string })[] };
    const jwk = keys.find((k) => k.kid === head.kid && k.kty === 'RSA');
    if (!jwk) return false;
    const alg = { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' };
    const key = await crypto.subtle.importKey('jwk', { kty: 'RSA', n: jwk.n, e: jwk.e }, alg, false, ['verify']);
    return await crypto.subtle.verify(alg, key, unb64(s), new TextEncoder().encode(`${h}.${p}`));
  } catch {
    return false;
  }
}

// ---------- O que chega ----------
const ADDR = /^[^\s<>@,;:"()\\]+@[^\s<>@,;:"()\\]+\.[^\s<>@,;:"()\\]+$/;
const str = (v: unknown) => (typeof v === 'string' ? v : '');
const addr = (v: unknown) => {
  const a = str(v).trim().toLowerCase();
  return ADDR.test(a) && a.length <= 254 ? a : '';
};
function clean(m: Row) {
  const text = str(m.texto).trim();
  const at = Number(m.enviado_em);
  return {
    id: m.id,
    from_name: line(str(m.de_nome), 120),
    from_addr: addr(m.de),
    reply_to: addr(m.responder_para),
    subject: line(str(m.assunto), 300),
    message_id: /^<[^<>\s]{3,300}>$/.test(str(m.message_id)) ? m.message_id : '',
    sent_at: at > 0 ? Math.min(Math.floor(at), now()) : now(),
    spam: m.spam === true ? 1 : 0,
    text: text.length > MAX_TEXT ? text.slice(0, MAX_TEXT) + '…' : text,
  };
}

export const caixa = new Hono<{ Bindings: Env }>();

// { mensagens: [...] } ou { erro: 'senha' | 'servidor' }
caixa.post('/caixa-ars', async (c) => {
  if (!(await fromRoutine(c.env, c.req.header('Authorization') ?? ''))) return c.json({ error: 'Não autorizado.' }, 401);
  const raw = await c.req.text();
  if (raw.length > MAX_BODY) return c.json({ error: 'Grande demais.' }, 413);
  const b = JSON.parse(raw) as Row;
  const db = c.env.DB;
  if (b.erro) {
    const erro = b.erro === 'senha' ? 'senha' : 'servidor';
    await db.prepare("INSERT INTO settings (key, value) VALUES (?1, json_object('at', 0, 'erro', ?2)) ON CONFLICT(key) DO UPDATE SET value = json_set(value, '$.erro', ?2)").bind(KEY, erro).run();
    return c.json({ ok: true });
  }
  if (!Array.isArray(b.mensagens)) return c.json({ error: 'Pedido inválido.' }, 400);
  // os avisos que o portal manda para a própria caixa não interessam ao carteiro
  const own = [c.env.ARS_IMAP_USER, c.env.NOTIFY_EMAIL].map((a) => a?.toLowerCase());
  const list = b.mensagens.filter((m: Row) => /^ml_[es]\d+_\d+$/.test(m?.id)).map(clean).filter((m) => !m.from_addr || !own.includes(m.from_addr));
  const [r] = await db.batch([
    // um comando só, com a lista inteira. A mesma mensagem lida de novo não muda nada: nem o texto já apagado volta
    db.prepare(
      `INSERT INTO mail_seen (id, message_id, from_name, from_addr, reply_to, subject, sent_at, spam, text, seen_at)
       SELECT value->>'id', value->>'message_id', value->>'from_name', value->>'from_addr', value->>'reply_to', value->>'subject', value->>'sent_at', value->>'spam', value->>'text', ?2
       FROM json_each(?1) WHERE true ON CONFLICT(id) DO NOTHING`,
    ).bind(JSON.stringify(list), now()),
    db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES (?, json_object('at', ?, 'erro', NULL))").bind(KEY, now()),
  ]);
  return c.json({ ok: true, novas: r.meta.changes });
});

// ---------- O que o carteiro recebe ----------
export type Message = { id: string; de: string; responder_para?: string; assunto: string; quando: string; spam?: true; texto: string };
export type Mailbox = { mensagens: Message[]; aviso?: string };

const status = async (env: Env) => {
  const s = await env.DB.prepare('SELECT value FROM settings WHERE key = ?').bind(KEY).first<{ value: string }>();
  return s ? (JSON.parse(s.value) as { at: number; erro: string | null }) : null;
};
export const mailboxOn = async (env: Env) => {
  const s = await status(env);
  return !!s?.at && !s.erro;
};
const when = (t: number) => new Date(t * 1000).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

/** Mensagens que nenhuma execução terminada recebeu ainda; se o agente parou no meio, elas voltam */
export async function readMailbox(env: Env, run: string): Promise<Mailbox> {
  const [s, { results }] = await Promise.all([
    status(env),
    env.DB.prepare(
      `SELECT m.* FROM mail_seen m LEFT JOIN agent_runs r ON r.id = m.run_id
       WHERE m.sent_at >= ? AND m.replied_at IS NULL AND COALESCE(r.status, '') != 'concluido' ORDER BY m.sent_at DESC LIMIT 200`,
    ).bind(now() - DAYS * 86400).all<Row>(),
  ]);
  const junk = results.filter((m) => m.spam).slice(0, MAX_SPAM);
  const all = [...results.filter((m) => !m.spam).slice(0, MAX - junk.length), ...junk];
  if (all.length) await env.DB.prepare('UPDATE mail_seen SET run_id = ? WHERE id IN (SELECT value FROM json_each(?))').bind(run, JSON.stringify(all.map((m) => m.id))).run();
  const left = results.length - all.length;
  const avisos = [
    !s && 'A caixa da Ars ainda não está ligada ao portal.',
    s?.erro === 'senha' && 'A caixa da Ars recusou a senha gravada no GitHub.',
    s?.erro === 'servidor' && 'O servidor da caixa da Ars não respondeu na última tentativa.',
    s?.at && s.at < now() - STALE_S && `A última leitura da caixa da Ars foi em ${when(s.at)}: pode haver e-mails mais novos.`,
    left && `Há mais ${left} mensagens na caixa da Ars além destas.`,
  ].filter(Boolean);
  return {
    mensagens: all.map((m) => ({
      id: m.id,
      de: m.from_name ? `${m.from_name} <${m.from_addr}>` : m.from_addr,
      ...(m.reply_to && m.reply_to !== m.from_addr && { responder_para: m.reply_to }),
      assunto: m.subject,
      quando: when(m.sent_at),
      ...(m.spam && { spam: true as const }),
      texto: m.text,
    })),
    ...(avisos.length && { aviso: avisos.join(' ') }),
  };
}

export const pruneMail = (env: Env) =>
  env.DB.batch([
    env.DB.prepare('DELETE FROM mail_seen WHERE seen_at < ?').bind(now() - 60 * 86400),
    env.DB.prepare("UPDATE mail_seen SET text = '' WHERE text != '' AND seen_at < ?").bind(now() - 5 * 86400),
  ]);
