// Aprovação pelo cliente (link secreto /a/<token>, sem login). Um pedido junta, sem separar por mês:
//   tema  = ainda sem roteiro: o cliente aprova a ideia antes de escrever
//   post  = tema com roteiro: o cliente aprova o post pronto (capa, imagens, legenda)
import { Hono, type Context } from 'hono';
import type { Env } from './index';
import { brandOf, signedUrl } from './files';
import { sha256 } from './auth';
import { humanCheck } from './turnstile';
import { sendMail, mailReady } from './mail';
import { publicProfile, syncPostsLater } from './editorial';
import { clientMarkdown } from './markdown';

const now = () => Math.floor(Date.now() / 1000);
const newId = (p: string) => `${p}_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
const token = () => crypto.randomUUID().replace(/-/g, '') + crypto.randomUUID().replace(/-/g, '').slice(0, 8);
type Row = Record<string, any>;
type Answer = { ok: boolean; note: string };
type Snap = { id: string; title: string; kind?: 'tema' | 'post' };
/** Tipo do item (pedidos antigos tinham um tipo só para o pedido inteiro) */
const itemKind = (a: Row, x: Snap) => x.kind ?? (a.kind === 'posts' ? 'post' : 'tema');

/** Os itens como estão agora (título, formato, data, capa, legenda e imagens do roteiro) */
async function liveItems(env: Env, origin: string, a: Row) {
  const snap: Snap[] = JSON.parse(a.items_json || '[]');
  if (!snap.length) return [];
  const ids = snap.map((x) => x.id);
  const q = ids.map(() => '?').join(',');
  const themes = new Map(
    (await env.DB.prepare(`SELECT * FROM themes WHERE id IN (${q})`).bind(...ids).all<Row>()).results.map((t) => [t.id, t]),
  );
  // roteiro mais recente de cada tema: texto, legenda, hashtags e imagens (slides)
  const scripts = new Map<string, Row>();
  for (const s of (await env.DB.prepare(`SELECT id, theme_id, caption, hashtags, body_md FROM scripts WHERE theme_id IN (${q}) ORDER BY updated_at`).bind(...ids).all<Row>()).results)
    scripts.set(s.theme_id, s);
  const sids = [...scripts.values()].map((s) => s.id);
  const imgs = sids.length
    ? (await env.DB.prepare(`SELECT script_id, r2_key, caption FROM script_images WHERE script_id IN (${sids.map(() => '?').join(',')}) ORDER BY position, created_at`).bind(...sids).all<Row>()).results
    : [];
  return Promise.all(
    snap.map(async (x) => {
      const t = themes.get(x.id);
      const kind = itemKind(a, x);
      if (!t) return { id: x.id, title: x.title, kind, gone: true };
      const s = scripts.get(x.id);
      const post = kind === 'post';
      const images = post && s ? await Promise.all(imgs.filter((i) => i.script_id === s.id).map(async (i) => ({ url: await signedUrl(env, origin, i.r2_key), caption: i.caption }))) : [];
      return {
        id: t.id,
        kind,
        title: t.title,
        format: t.format,
        pillar: t.pillar,
        notes: t.notes,
        publish_at: t.publish_at,
        status: t.status,
        cover: t.cover_key ? await signedUrl(env, origin, t.cover_key) : null,
        caption: post ? (s?.caption ?? '') : '',
        hashtags: post ? (s?.hashtags ?? '') : '',
        script: post ? clientMarkdown(s?.body_md ?? '') : '',
        images,
      };
    }),
  );
}

export const hasPosts = (a: Row) => (JSON.parse(a.items_json || '[]') as Snap[]).some((x) => itemKind(a, x) === 'post');

/** O pedido como o cliente vê (página /a e central) */
export async function approvalView(env: Env, origin: string, a: Row) {
  return {
    kind: a.kind,
    title: a.title,
    intro: a.intro,
    closed: !!a.closed_at,
    responded_at: a.responded_at,
    response: a.response_json ? JSON.parse(a.response_json) : null,
    items: await liveItems(env, origin, a),
  };
}

/** Prévia do feed: os posts com data do cliente (os da aprovação aparecem no lugar deles) */
export async function approvalFeed(env: Env, origin: string, cid: string, handle: string | null) {
  const ps = (
    await env.DB.prepare("SELECT id, title, format, status, publish_at, cover_key FROM themes WHERE client_id = ? AND publish_at IS NOT NULL AND status != 'descartado'").bind(cid).all<Row>()
  ).results;
  return {
    profile: await publicProfile(env, origin, cid),
    handle: handle ?? '',
    posts: await Promise.all(ps.map(async ({ cover_key, ...p }) => ({ ...p, cover: cover_key ? await signedUrl(env, origin, cover_key) : null }))),
  };
}

/** Quantos temas e posts esperam a primeira resposta do cliente */
export async function pendingApprovals(env: Env, cid: string) {
  const rows = (await env.DB.prepare('SELECT kind, items_json FROM approvals WHERE client_id = ? AND closed_at IS NULL AND responded_at IS NULL').bind(cid).all<Row>()).results;
  const kinds = rows.flatMap((a) => (JSON.parse(a.items_json || '[]') as Snap[]).map((x) => itemKind(a, x)));
  return { temas: kinds.filter((k) => k === 'tema').length, posts: kinds.filter((k) => k === 'post').length };
}

const summary = (a: Row) => {
  const items = (JSON.parse(a.items_json || '[]') as Snap[]).map((x) => ({ ...x, kind: itemKind(a, x) }));
  const r = a.response_json ? (JSON.parse(a.response_json) as { items: Record<string, Answer>; general?: string }) : null;
  const answers = r ? Object.values(r.items) : [];
  return {
    id: a.id,
    kind: a.kind,
    title: a.title,
    intro: a.intro,
    created_at: a.created_at,
    responded_at: a.responded_at,
    closed_at: a.closed_at,
    count: items.length,
    approved: answers.filter((x) => x.ok).length,
    notes: answers.filter((x) => x.note?.trim()).length,
    response: r,
    items,
  };
};

// =====================================================================
// Com login
// =====================================================================
export const approvals = new Hono<{ Bindings: Env }>();

approvals.get('/clients/:id/approvals', async (c) => {
  const rows = (await c.env.DB.prepare('SELECT * FROM approvals WHERE client_id = ? ORDER BY created_at DESC').bind(c.req.param('id')).all<Row>()).results;
  return c.json({ approvals: rows.map((a) => ({ ...summary(a), url: `${c.env.CLIENT_URL}/a/${a.token}` })), email_ready: mailReady(c.env) });
});

// { title?, intro?, theme_ids: [] } — cada tema entra como "tema" (sem roteiro) ou "post" (com roteiro)
approvals.post('/clients/:id/approvals', async (c) => {
  const cid = c.req.param('id');
  const b = await c.req.json<Row>();
  const ids: string[] = Array.isArray(b.theme_ids) ? b.theme_ids.map(String).slice(0, 150) : [];
  if (!ids.length) return c.json({ error: 'Escolha pelo menos um item.' }, 400);
  const q = ids.map(() => '?').join(',');
  const rows = (
    await c.env.DB.prepare(
      `SELECT t.id, t.title, t.publish_at, EXISTS (SELECT 1 FROM scripts s WHERE s.theme_id = t.id) AS has_script
       FROM themes t WHERE t.client_id = ? AND t.id IN (${q})`,
    )
      .bind(cid, ...ids)
      .all<Row>()
  ).results;
  if (!rows.length) return c.json({ error: 'Itens não encontrados.' }, 400);
  // ordem: posts prontos primeiro, depois temas; dentro de cada grupo, pela data de publicação
  rows.sort((x, y) => y.has_script - x.has_script || (x.publish_at ?? 9e12) - (y.publish_at ?? 9e12) || ids.indexOf(x.id) - ids.indexOf(y.id));
  const id = newId('ap');
  const tk = token();
  const dia = new Date(now() * 1000 - 3 * 3600e3).toISOString().slice(0, 10).split('-').reverse().join('/');
  await c.env.DB.prepare('INSERT INTO approvals (id, client_id, token, kind, title, intro, items_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(
      id,
      cid,
      tk,
      'misto',
      String(b.title ?? '').trim().slice(0, 200) || `Para aprovar (${dia})`,
      String(b.intro ?? '').slice(0, 2000),
      JSON.stringify(rows.map((r) => ({ id: r.id, title: r.title, kind: r.has_script ? 'post' : 'tema' }))),
      now(),
    )
    .run();
  return c.json({ id, url: `${c.env.CLIENT_URL}/a/${tk}` });
});

// { title?, intro?, closed?: boolean }
approvals.patch('/approvals/:id', async (c) => {
  const b = await c.req.json<Row>();
  const sets: string[] = [];
  const vals: unknown[] = [];
  if (b.title !== undefined) sets.push('title = ?'), vals.push(String(b.title).slice(0, 200));
  if (b.intro !== undefined) sets.push('intro = ?'), vals.push(String(b.intro).slice(0, 2000));
  if (b.closed !== undefined) sets.push('closed_at = ?'), vals.push(b.closed ? now() : null);
  if (sets.length) await c.env.DB.prepare(`UPDATE approvals SET ${sets.join(', ')} WHERE id = ?`).bind(...vals, c.req.param('id')).run();
  return c.json({ ok: true });
});

approvals.delete('/approvals/:id', async (c) => {
  await c.env.DB.batch([
    c.env.DB.prepare('DELETE FROM approval_sends WHERE approval_id = ?').bind(c.req.param('id')),
    c.env.DB.prepare('DELETE FROM approvals WHERE id = ?').bind(c.req.param('id')),
  ]);
  return c.json({ ok: true });
});

// =====================================================================
// Público
// =====================================================================
export const publicApprovals = new Hono<{ Bindings: Env }>();
const valid = (t: string) => /^[a-f0-9]{40}$/.test(t);

async function byToken(env: Env, tk: string) {
  if (!valid(tk)) return null;
  return env.DB.prepare('SELECT a.*, c.name AS client, c.handle FROM approvals a JOIN clients c ON c.id = a.client_id WHERE a.token = ? AND c.archived = 0')
    .bind(tk)
    .first<Row>();
}

publicApprovals.get('/public/a/:token', async (c) => {
  const a = await byToken(c.env, c.req.param('token'));
  if (!a) return c.json({ error: 'Este link não está mais ativo.' }, 404);
  const origin = new URL(c.req.url).origin;
  const cl = await c.env.DB.prepare('SELECT * FROM clients WHERE id = ?').bind(a.client_id).first<Row>();
  c.header('Cache-Control', 'no-store');
  return c.json({
    client: a.client,
    ...(await approvalView(c.env, origin, a)),
    feed: hasPosts(a) ? await approvalFeed(c.env, origin, a.client_id, a.handle) : null,
    brand: await brandOf(c.env, origin, cl),
  });
});

// { items: { <id>: { ok, note } }, general?, website? (isca) }
publicApprovals.post('/public/a/:token', async (c) => {
  const a = await byToken(c.env, c.req.param('token'));
  return a ? answerApproval(c, a) : c.json({ error: 'Este link não está mais ativo.' }, 404);
});

/** Grava a resposta do cliente (link /a ou central). `a` é a linha de approvals com o nome do cliente em `client`. */
export async function answerApproval(c: Context<{ Bindings: Env }>, a: Row) {
  if (a.closed_at) return c.json({ error: 'Esta aprovação já foi encerrada.' }, 403);
  const b = await c.req.json<Row>().catch(() => ({}) as Row);
  if (b.website) return c.json({ ok: true });
  const ip = await sha256((c.req.header('CF-Connecting-IP') ?? 'local') + a.id);
  const recent = await c.env.DB.prepare('SELECT COUNT(*) AS n FROM approval_sends WHERE approval_id = ? AND ip_hash = ? AND at > ?').bind(a.id, ip, now() - 3600).first<{ n: number }>();
  if ((recent?.n ?? 0) >= 10) return c.json({ error: 'Muitos envios seguidos. Tente de novo mais tarde.' }, 429);
  const robot = await humanCheck(c.env, b.turnstile, c.req.header('CF-Connecting-IP'));
  if (robot) return c.json({ error: robot }, 403);

  const snap: Snap[] = JSON.parse(a.items_json || '[]');
  const kindOf = new Map(snap.map((x) => [x.id, itemKind(a, x)]));
  const items: Record<string, Answer> = {};
  for (const x of snap) {
    const v = b.items?.[x.id] ?? {};
    items[x.id] = { ok: !!v.ok, note: String(v.note ?? '').slice(0, 3000) };
  }
  const general = String(b.general ?? '').slice(0, 5000);
  const t = now();
  const stmts = [
    c.env.DB.prepare('UPDATE approvals SET response_json = ?, responded_at = ? WHERE id = ?').bind(JSON.stringify({ items, general }), t, a.id),
    c.env.DB.prepare('INSERT INTO approval_sends (approval_id, ip_hash, at) VALUES (?, ?, ?)').bind(a.id, ip, t),
  ];
  for (const [id, v] of Object.entries(items)) {
    stmts.push(
      c.env.DB.prepare('UPDATE themes SET client_ok = ?, client_note = ?, client_at = ?, client_kind = ?, updated_at = ? WHERE id = ? AND client_id = ?').bind(
        v.ok ? 1 : 0, v.note, t, kindOf.get(id) === 'post' ? 'posts' : 'temas', t, id, a.client_id,
      ),
    );
    // tema aprovado pelo cliente: a ideia passa a "aprovado" (o roteiro, se houver, acompanha)
    if (kindOf.get(id) === 'tema' && v.ok) {
      stmts.push(c.env.DB.prepare("UPDATE themes SET status = 'aprovado' WHERE id = ? AND client_id = ? AND status = 'ideia'").bind(id, a.client_id));
      stmts.push(c.env.DB.prepare("UPDATE scripts SET status = 'aprovado' WHERE theme_id = ? AND status = 'ideia'").bind(id));
    }
  }
  await c.env.DB.batch(stmts);
  syncPostsLater(c);

  const ok = Object.values(items).filter((x) => x.ok).length;
  const lines = snap.map((x) => {
    const v = items[x.id];
    return `${v.ok ? '✓' : '·'} ${itemKind(a, x) === 'post' ? '[post] ' : '[tema] '}${x.title}${v.note.trim() ? `\n   ajuste: ${v.note.trim()}` : ''}`;
  });
  const text =
    `${a.client} respondeu “${a.title}”: ${ok} de ${snap.length} aprovados.\n\n${lines.join('\n')}` +
    (general.trim() ? `\n\nComentário geral:\n${general.trim()}` : '') +
    `\n\nVer no portal: ${c.env.SITE_URL}/clientes/${a.client_id}?aba=aprovacoes`;
  c.executionCtx.waitUntil(sendMail(c.env, { subject: `${a.client}: ${ok}/${snap.length} aprovados (${a.title})`, text }).catch((e) => console.log('mail', String(e))));
  return c.json({ ok: true, responded_at: t });
}
