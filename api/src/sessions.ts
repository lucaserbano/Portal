// Sessão do portal: cookie que o navegador guarda e scripts não conseguem ler. No banco fica só o SHA-256.
import { Hono, type Context, type MiddlewareHandler } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import type { Env } from './index';
import { SESSION_DAYS, newToken, sha256 } from './auth';
import { hostKind } from './hosts';

type C = Context<{ Bindings: Env }>;
const now = () => Math.floor(Date.now() / 1000);
const COOKIE = 'pyle'; // vai como "__Host-pyle": só https, só este endereço
const SEEN_EVERY = 600; // anota "visto por último" no máximo a cada 10 min

const isOld = (c: C) => hostKind(c.env, c.req.url) === 'antigo';
const tokenOf = (c: C) => (isOld(c) ? c.req.header('Authorization')?.replace(/^Bearer /, '') : getCookie(c, COOKIE, 'host'));

/** Cria a sessão. No portal ela vai no cookie; no endereço antigo, devolve a chave (transição). */
export async function openSession(c: C) {
  const token = newToken();
  await c.env.DB.batch([
    c.env.DB.prepare('DELETE FROM sessions WHERE expires_at < ?').bind(now()),
    c.env.DB.prepare('INSERT INTO sessions (token_hash, created_at, expires_at, last_seen_at, user_agent) VALUES (?, ?, ?, ?, ?)').bind(
      await sha256(token),
      now(),
      now() + SESSION_DAYS * 86400,
      now(),
      (c.req.header('User-Agent') ?? '').slice(0, 300),
    ),
  ]);
  if (isOld(c)) return { token };
  setCookie(c, COOKIE, token, { prefix: 'host', path: '/', secure: true, httpOnly: true, sameSite: 'Strict', maxAge: SESSION_DAYS * 86400 });
  return { ok: true };
}

export async function closeSession(c: C) {
  const token = tokenOf(c);
  if (token) await c.env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(await sha256(token)).run();
  if (!isOld(c)) deleteCookie(c, COOKIE, { prefix: 'host', path: '/', secure: true });
}

/** Alterações só valem vindas do próprio portal: outro site não consegue usar o cookie */
export const sameOrigin: MiddlewareHandler<{ Bindings: Env }> = async (c, next) => {
  if (!['GET', 'HEAD', 'OPTIONS'].includes(c.req.method) && !isOld(c)) {
    const from = c.req.header('Origin');
    if (!from || (from !== new URL(c.req.url).origin && from !== c.env.DEV_ORIGIN)) return c.json({ error: 'Pedido de outro site recusado.' }, 403);
  }
  await next();
};

export const requireSession: MiddlewareHandler<{ Bindings: Env }> = async (c, next) => {
  const token = tokenOf(c);
  if (!token) return c.json({ error: 'Não autenticado.' }, 401);
  const hash = await sha256(token);
  const s = await c.env.DB.prepare('SELECT expires_at, last_seen_at FROM sessions WHERE token_hash = ?').bind(hash).first<{ expires_at: number; last_seen_at: number | null }>();
  if (!s || s.expires_at < now()) return c.json({ error: 'Sessão expirada.' }, 401);
  if ((s.last_seen_at ?? 0) < now() - SEEN_EVERY)
    c.executionCtx.waitUntil(c.env.DB.prepare('UPDATE sessions SET last_seen_at = ? WHERE token_hash = ?').bind(now(), hash).run());
  await next();
};

// ---------- Aparelhos conectados (Ajustes) ----------
export const sessions = new Hono<{ Bindings: Env }>();

sessions.get('/sessions', async (c) => {
  const mine = await sha256(tokenOf(c)!);
  const rows = await c.env.DB.prepare('SELECT rowid AS id, token_hash, user_agent, created_at, last_seen_at FROM sessions WHERE expires_at >= ? ORDER BY COALESCE(last_seen_at, created_at) DESC')
    .bind(now())
    .all<{ id: number; token_hash: string; user_agent: string; created_at: number; last_seen_at: number | null }>();
  return c.json({ sessions: rows.results.map(({ token_hash, ...s }) => ({ ...s, current: token_hash === mine })) });
});

sessions.delete('/sessions/:id', async (c) => {
  await c.env.DB.prepare('DELETE FROM sessions WHERE rowid = ?').bind(Number(c.req.param('id'))).run();
  return c.json({ ok: true });
});

// Sai de todos os outros aparelhos (este continua)
sessions.delete('/sessions', async (c) => {
  await c.env.DB.prepare('DELETE FROM sessions WHERE token_hash != ?').bind(await sha256(tokenOf(c)!)).run();
  return c.json({ ok: true });
});
