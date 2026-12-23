// Reuniões: a pessoa escolhe um horário livre (página /agendar ou central do cliente) e pode remarcar ou cancelar.
// O evento mora no iCloud; a tabela bookings guarda quem marcou e segura o horário.
import { Hono, type Context } from 'hono';
import type { Env } from './index';
import { sha256 } from './auth';
import { buildEvent, busyEvents, createEvent, deleteEvent, updateEvent, type EventInput } from './caldav';
import { brandOf } from './files';
import { type Row, isLink, line, newId, newLink, now } from './lib/base';
import { sendMail } from './mail';
import { DEFAULT_RULES, freeSlots, type Busy, type Rules } from './slots';
import { humanCheck } from './turnstile';

type C = Context<{ Bindings: Env }>;
const KEY = 'agendamento';
const CACHE = 'agendamento_ocupado';
const CACHE_S = 120;
const DAY = 86400;
const IP_MAX = 3; // reuniões por aparelho num dia
const SITE_MAX = 20; // reuniões novas num dia pela página aberta (contra robô trocando de IP)
const EMAIL_MAX = 2; // reuniões futuras por e-mail
const MOVE_MAX = 5; // vezes que dá para remarcar
const DOWN = 'Não consegui consultar a agenda agora. Tente de novo em alguns minutos.';
const TAKEN = 'Este horário acabou de ser ocupado. Escolha outro.';

export async function bookingRules(env: Env): Promise<Rules> {
  const s = await env.DB.prepare('SELECT value FROM settings WHERE key = ?').bind(KEY).first<{ value: string }>();
  return { ...DEFAULT_RULES, ...(s ? JSON.parse(s.value) : {}) };
}

/** Ocupação: iCloud + reuniões já marcadas. Lança erro se algum calendário não responder. */
async function busyNow(env: Env, r: Rules, fresh: boolean): Promise<(Busy & { uid: string })[]> {
  const t = now();
  const mine = (await env.DB.prepare("SELECT start_at AS start, end_at AS end, COALESCE(event_uid, '') AS uid FROM bookings WHERE status = 'marcada' AND end_at > ?").bind(t).all<Busy & { uid: string }>()).results;
  if (!fresh) {
    const hit = await env.DB.prepare('SELECT value FROM settings WHERE key = ?').bind(CACHE).first<{ value: string }>();
    const c = hit ? (JSON.parse(hit.value) as { at: number; busy: (Busy & { uid: string })[] }) : null;
    if (c && t - c.at < CACHE_S && c.at <= t) return [...c.busy, ...mine];
  }
  const busy = await busyEvents(env, t, t + (r.horizon_days + 2) * DAY);
  await env.DB.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)').bind(CACHE, JSON.stringify({ at: t, busy })).run();
  return [...busy, ...mine];
}
const forget = (env: Env) => env.DB.prepare('DELETE FROM settings WHERE key = ?').bind(CACHE).run();

/** O que a página de escolher horário precisa */
export async function openSlots(c: C) {
  c.header('Cache-Control', 'no-store');
  const r = await bookingRules(c.env);
  if (!r.meet_url) return c.json({ open: false, minutes: r.minutes, slots: [], now: now() });
  try {
    return c.json({ open: true, minutes: r.minutes, slots: freeSlots(r, await busyNow(c.env, r, false), now()), now: now() });
  } catch (e) {
    console.log(JSON.stringify({ onde: 'agenda', erro: String(e) }));
    return c.json({ error: DOWN }, 503);
  }
}

// ---------- mensagens ----------
const from = (env: Env) => {
  const m = /^\s*(.*?)\s*<([^>]+)>\s*$/.exec(env.MAIL_FROM ?? '');
  return { name: m?.[1] || 'Ars', email: m?.[2] ?? '' };
};
const when = (t: number) => {
  const o = { timeZone: 'America/Sao_Paulo' } as const;
  return `${new Date(t * 1000).toLocaleDateString('pt-BR', { ...o, weekday: 'long', day: 'numeric', month: 'long' })}, às ${new Date(t * 1000).toLocaleTimeString('pt-BR', { ...o, hour: '2-digit', minute: '2-digit' })} (horário de Brasília)`;
};
const manageUrl = (env: Env, b: Row) => `${env.CLIENT_URL}/reuniao/${b.token}`;

/** Convite para a agenda de quem marcou: o mesmo UID nas mudanças, para o calendário atualizar em vez de repetir */
function invite(env: Env, b: Row, r: Rules, cancel = false) {
  const org = from(env);
  const ics = buildEvent(
    `reuniao-${b.id}`,
    { title: `Reunião com a ${org.name}`, start: b.start_at, end: b.end_at, all_day: false, location: r.meet_url, notes: `Entrar: ${r.meet_url}\nRemarcar ou cancelar: ${manageUrl(env, b)}` },
    [
      `SEQUENCE:${b.seq}`,
      `STATUS:${cancel ? 'CANCELLED' : 'CONFIRMED'}`,
      ...(org.email ? [`ORGANIZER;CN="${org.name.replace(/"/g, '')}":mailto:${org.email}`] : []),
      `ATTENDEE;CN="${b.name.replace(/"/g, '')}";PARTSTAT=ACCEPTED;RSVP=FALSE:mailto:${b.email}`,
    ],
  );
  const method = cancel ? 'CANCEL' : 'REQUEST';
  return { filename: 'reuniao.ics', content: ics.replace('CALSCALE:GREGORIAN', `CALSCALE:GREGORIAN\r\nMETHOD:${method}`), type: `text/calendar; charset=utf-8; method=${method}` };
}

const ABOUT = { marcada: 'marcada', remarcada: 'remarcada', cancelada: 'cancelada' } as const;
function tell(c: C, b: Row, r: Rules, what: keyof typeof ABOUT, client = '') {
  const env = c.env;
  const org = from(env);
  const cancel = what === 'cancelada';
  const person = [
    `Olá, ${b.name}.`,
    cancel ? `A reunião de ${when(b.start_at)} foi cancelada.` : `Sua reunião está ${ABOUT[what]} para ${when(b.start_at)}.`,
    cancel ? `Para escolher outro horário: ${env.CLIENT_URL}/agendar` : `Entrar pelo Google Meet: ${r.meet_url}\nRemarcar ou cancelar: ${manageUrl(env, b)}`,
    org.name,
  ].join('\n\n');
  const owner = [
    `${b.name}${client ? ` (${client})` : ''}: reunião ${ABOUT[what]}${cancel ? ', era' : ''} ${when(b.start_at)}.`,
    [`E-mail: ${b.email}`, b.phone && `Telefone: ${b.phone}`].filter(Boolean).join('\n'),
    b.note && `Assunto:\n${b.note}`,
    `Ver na agenda: ${env.SITE_URL}/agenda`,
  ].filter(Boolean).join('\n\n');
  c.executionCtx.waitUntil(
    Promise.all([
      sendMail(env, { to: b.email, subject: `Reunião ${ABOUT[what]}: ${when(b.start_at)}`, text: person, replyTo: org.email || undefined, attachments: [invite(env, b, r, cancel)] }),
      sendMail(env, { subject: `Reunião ${ABOUT[what]}: ${b.name}, ${when(b.start_at)}`, text: owner, replyTo: b.email }),
    ]).catch((e) => console.log(JSON.stringify({ onde: 'email reunião', erro: String(e) }))),
  );
}

const ownerEvent = (env: Env, b: Row, r: Rules, client: string): EventInput => ({
  title: `Reunião com ${b.name}${client && client !== b.name ? ` (${client})` : ''}`,
  start: b.start_at,
  end: b.end_at,
  all_day: false,
  location: r.meet_url,
  notes: [b.email, b.phone, b.note, `Para desmarcar avisando a pessoa: ${env.SITE_URL}/ajustes`].filter(Boolean).join('\n'),
  remind_min: 30,
});
const clientName = async (env: Env, id: string | null) => (id ? ((await env.DB.prepare('SELECT name FROM clients WHERE id = ?').bind(id).first<{ name: string }>())?.name ?? '') : '');

// ---------- marcar, remarcar, cancelar ----------
/** O nome vai num e-mail nosso para um endereço que a pessoa digitou: nada que vire link */
const plainName = (v: unknown) => line(line(v, 200).replace(/https?:\/\//gi, ' ').replace(/[<>/\\:@"]/g, ' ').replace(/\.(?=\S)/g, ' '), 80);
const CLASH = "SELECT 1 FROM bookings x WHERE x.status = 'marcada' AND x.start_at < ? AND x.end_at > ?";

/** { name, email, phone?, note?, start, website? (isca), turnstile } */
export async function reserve(c: C, where: { origin: 'central' | 'site'; client?: Row }) {
  const b = await c.req.json<Row>().catch(() => ({}) as Row);
  if (b.website) return c.json({ ok: true });
  const r = await bookingRules(c.env);
  if (!r.meet_url) return c.json({ error: 'O agendamento está fechado no momento.' }, 409);
  const name = plainName(b.name);
  const email = String(b.email ?? '').trim().toLowerCase();
  if (!name) return c.json({ error: 'Escreva o seu nome.' }, 400);
  if (email.length > 200 || !/^[^\s@<>",;:]+@[^\s@<>",;:]+\.[^\s@<>",;:]+$/.test(email)) return c.json({ error: 'Confira o e-mail: a confirmação vai para ele.' }, 400);
  const t = now();
  const ip = await sha256((c.req.header('CF-Connecting-IP') ?? 'local') + KEY);
  const n = (await c.env.DB.prepare("SELECT COALESCE(SUM(ip_hash = ?1 AND created_at > ?2), 0) AS ip, COALESCE(SUM(email = ?3 AND status = 'marcada' AND start_at > ?4), 0) AS email, COALESCE(SUM(origin = 'site' AND created_at > ?2), 0) AS site FROM bookings").bind(ip, t - DAY, email, t).first<{ ip: number; email: number; site: number }>())!;
  if (where.origin === 'site' && n.site >= SITE_MAX) return c.json({ error: 'O limite de marcações de hoje foi atingido. Tente de novo amanhã.' }, 429);
  if (n.ip >= IP_MAX) return c.json({ error: 'Muitas reuniões marcadas deste aparelho hoje. Tente de novo amanhã.' }, 429);
  if (n.email >= EMAIL_MAX) return c.json({ error: 'Já há reuniões marcadas com este e-mail. Use o link da confirmação para remarcar.' }, 429);
  const robot = await humanCheck(c.env, b.turnstile, c.req.header('CF-Connecting-IP'));
  if (robot) return c.json({ error: robot }, 403);

  const start = Number(b.start);
  try {
    if (!freeSlots(r, await busyNow(c.env, r, true), t).includes(start)) return c.json({ error: TAKEN }, 409);
  } catch (e) {
    console.log(JSON.stringify({ onde: 'agenda', erro: String(e) }));
    return c.json({ error: DOWN }, 503);
  }
  const row: Row = { id: newId('re'), client_id: where.client?.id ?? null, name, email, phone: line(b.phone, 40), note: String(b.note ?? '').trim().slice(0, 1000), start_at: start, end_at: start + r.minutes * 60, token: newLink(), seq: 0 };
  // segura o horário numa instrução só: de dois pedidos ao mesmo tempo, um passa
  const held = await c.env.DB.prepare(
    `INSERT INTO bookings (id, client_id, name, email, phone, note, start_at, end_at, token, origin, ip_hash, created_at, updated_at)
     SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ? WHERE NOT EXISTS (${CLASH})`,
  )
    .bind(row.id, row.client_id, name, email, row.phone, row.note, start, row.end_at, row.token, where.origin, ip, t, t, row.end_at, start)
    .run();
  if (!held.meta.changes) return c.json({ error: TAKEN }, 409);
  const client = where.client?.name ?? '';
  try {
    const ev = await createEvent(c.env, ownerEvent(c.env, row, r, client));
    await c.env.DB.prepare('UPDATE bookings SET event_href = ?, event_uid = ? WHERE id = ?').bind(ev.href, ev.uid, row.id).run();
  } catch (e) {
    console.log(JSON.stringify({ onde: 'agenda', erro: String(e) }));
    await c.env.DB.prepare('DELETE FROM bookings WHERE id = ?').bind(row.id).run();
    return c.json({ error: 'Não consegui marcar agora. Tente de novo em alguns minutos.' }, 502);
  }
  await forget(c.env);
  tell(c, row, r, 'marcada', client);
  return c.json({ ok: true, start_at: start, end_at: row.end_at, manage: manageUrl(c.env, row) });
}

const byToken = (env: Env, tk: string) => (isLink(tk) ? env.DB.prepare('SELECT * FROM bookings WHERE token = ?').bind(tk).first<Row>() : null);
const settled = (b: Row) => (b.status !== 'marcada' ? 'Esta reunião já foi cancelada.' : b.start_at <= now() ? 'Esta reunião já começou.' : null);

async function move(c: C, b: Row) {
  const no = settled(b);
  if (no) return c.json({ error: no }, 409);
  if (b.seq >= MOVE_MAX) return c.json({ error: 'Esta reunião já foi remarcada muitas vezes. Responda ao e-mail da confirmação.' }, 429);
  const start = Number((await c.req.json<Row>().catch(() => ({}) as Row)).start);
  const r = await bookingRules(c.env);
  try {
    const busy = (await busyNow(c.env, r, true)).filter((x) => !b.event_uid || x.uid !== b.event_uid);
    if (!freeSlots(r, busy, now()).includes(start)) return c.json({ error: TAKEN }, 409);
  } catch {
    return c.json({ error: DOWN }, 503);
  }
  const next: Row = { ...b, start_at: start, end_at: start + r.minutes * 60, seq: b.seq + 1 };
  const held = await c.env.DB.prepare(`UPDATE bookings SET start_at = ?, end_at = ?, seq = ?, updated_at = ? WHERE id = ? AND status = 'marcada' AND seq = ? AND NOT EXISTS (${CLASH} AND x.id != ?)`)
    .bind(start, next.end_at, next.seq, now(), b.id, b.seq, next.end_at, start, b.id)
    .run();
  if (!held.meta.changes) return c.json({ error: TAKEN }, 409);
  const client = await clientName(c.env, b.client_id);
  try {
    await updateEvent(c.env, b.event_href, b.event_uid, ownerEvent(c.env, next, r, client));
  } catch (e) {
    console.log(JSON.stringify({ onde: 'agenda', erro: String(e) }));
    await c.env.DB.prepare('UPDATE bookings SET start_at = ?, end_at = ?, seq = ? WHERE id = ?').bind(b.start_at, b.end_at, b.seq, b.id).run();
    return c.json({ error: 'Não consegui remarcar agora. O horário antigo continua valendo.' }, 502);
  }
  await forget(c.env);
  tell(c, next, r, 'remarcada', client);
  return c.json({ ok: true, start_at: start, end_at: next.end_at });
}

async function cancel(c: C, b: Row) {
  const no = settled(b);
  if (no) return c.json({ error: no }, 409);
  try {
    if (b.event_href) await deleteEvent(c.env, b.event_href);
  } catch (e) {
    console.log(JSON.stringify({ onde: 'agenda', erro: String(e) }));
    return c.json({ error: 'Não consegui cancelar agora. Tente de novo em alguns minutos.' }, 502);
  }
  const done = await c.env.DB.prepare("UPDATE bookings SET status = 'cancelada', seq = seq + 1, updated_at = ? WHERE id = ? AND status = 'marcada'").bind(now(), b.id).run();
  if (!done.meta.changes) return c.json({ error: 'Esta reunião já foi cancelada.' }, 409);
  await forget(c.env);
  tell(c, { ...b, seq: b.seq + 1 }, await bookingRules(c.env), 'cancelada', await clientName(c.env, b.client_id));
  return c.json({ ok: true });
}

/** Próximas reuniões de um cliente (central e portal) */
export const nextMeetings = async (env: Env, cid: string) =>
  (await env.DB.prepare("SELECT start_at, end_at, token FROM bookings WHERE client_id = ? AND status = 'marcada' AND end_at > ? ORDER BY start_at").bind(cid, now()).all<Row>()).results.map((b) => ({
    start_at: b.start_at as number,
    end_at: b.end_at as number,
    manage: manageUrl(env, b),
  }));

// ---------- Público ----------
export const publicBooking = new Hono<{ Bindings: Env }>();
publicBooking.get('/public/agendar', (c) => openSlots(c));
publicBooking.post('/public/agendar', (c) => reserve(c, { origin: 'site' }));

const GONE = { error: 'Este link não está mais ativo.' };
publicBooking.get('/public/reserva/:token', async (c) => {
  const b = await byToken(c.env, c.req.param('token'));
  if (!b) return c.json(GONE, 404);
  const cl = b.client_id ? await c.env.DB.prepare('SELECT * FROM clients WHERE id = ?').bind(b.client_id).first<Row>() : null;
  c.header('Cache-Control', 'no-store');
  return c.json({
    name: b.name,
    start_at: b.start_at,
    end_at: b.end_at,
    status: b.status,
    past: b.end_at <= now(),
    meet_url: b.status === 'marcada' ? (await bookingRules(c.env)).meet_url : null,
    brand: await brandOf(c.env, new URL(c.req.url).origin, cl),
    now: now(),
  });
});
publicBooking.post('/public/reserva/:token/remarcar', async (c) => {
  const b = await byToken(c.env, c.req.param('token'));
  return b ? move(c, b) : c.json(GONE, 404);
});
publicBooking.post('/public/reserva/:token/cancelar', async (c) => {
  const b = await byToken(c.env, c.req.param('token'));
  return b ? cancel(c, b) : c.json(GONE, 404);
});

// ---------- Com login ----------
export const booking = new Hono<{ Bindings: Env }>();

booking.get('/booking/settings', async (c) => c.json({ rules: await bookingRules(c.env), page: `${c.env.CLIENT_URL}/agendar` }));

const HM = /^([01]\d|2[0-3]):[0-5]\d$/;
// { meet_url?, notice_h?, gap_min?, horizon_days?, windows? }
booking.put('/booking/settings', async (c) => {
  const b = await c.req.json<Row>();
  const next: Row = await bookingRules(c.env);
  if (b.meet_url !== undefined) {
    const u = String(b.meet_url).trim();
    if (u && !/^https:\/\/meet\.google\.com\/[a-z0-9-]+(\?\S*)?$/i.test(u)) return c.json({ error: 'Cole o link da sala: https://meet.google.com/…' }, 400);
    next.meet_url = u;
  }
  for (const [k, min, max] of [['notice_h', 0, 336], ['gap_min', 0, 120], ['horizon_days', 1, 60]] as const) {
    if (b[k] === undefined) continue;
    const n = Number(b[k]);
    if (!Number.isInteger(n) || n < min || n > max) return c.json({ error: `Use um número de ${min} a ${max}.` }, 400);
    next[k] = n;
  }
  if (b.windows !== undefined) {
    const w: Rules['windows'] = {};
    for (const [d, list] of Object.entries((b.windows ?? {}) as Row)) {
      if (!/^[0-6]$/.test(d) || !Array.isArray(list) || list.length > 6) return c.json({ error: 'Janelas inválidas.' }, 400);
      for (const x of list) if (!Array.isArray(x) || !HM.test(x[0]) || !HM.test(x[1]) || x[0] >= x[1]) return c.json({ error: 'Confira os horários: use, por exemplo, 10:00-11:00.' }, 400);
      if (list.length) w[d] = list.map((x: string[]) => [x[0], x[1]] as [string, string]).sort((p, q) => p[0].localeCompare(q[0]));
    }
    next.windows = w;
  }
  await c.env.DB.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)').bind(KEY, JSON.stringify(next)).run();
  await forget(c.env);
  return c.json({ ok: true });
});

booking.get('/bookings', async (c) => {
  const rows = await c.env.DB.prepare(
    `SELECT b.id, b.client_id, cl.name AS client, b.name, b.email, b.phone, b.note, b.start_at, b.end_at, b.origin
     FROM bookings b LEFT JOIN clients cl ON cl.id = b.client_id WHERE b.status = 'marcada' AND b.end_at > ? ORDER BY b.start_at`,
  )
    .bind(now())
    .all();
  return c.json({ bookings: rows.results });
});

booking.post('/bookings/:id/cancelar', async (c) => {
  const b = await c.env.DB.prepare('SELECT * FROM bookings WHERE id = ?').bind(c.req.param('id')).first<Row>();
  return b ? cancel(c, b) : c.json({ error: 'Reunião não encontrada.' }, 404);
});
