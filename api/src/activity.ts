// Registro de atividade: quem fez o quê e quando (base do agente arquivista). Não guarda conteúdo.
import type { MiddlewareHandler } from 'hono';
import { matchedRoutes } from 'hono/route';
import type { Env } from './index';

export type Actor = 'dono' | 'claude' | 'cliente';
const KEEP_DAYS = 365;
const now = () => Math.floor(Date.now() / 1000);
const IGNORE = /^\/(auth|sessions|widget|backup|agenda|mail|day|agents|agent-items|ai)\b/;

const PUBLIC_ENTITY: Record<string, string> = { a: 'approvals', aprovar: 'approvals', formularios: 'forms', reuniao: 'bookings', agendar: 'bookings', reserva: 'bookings', desbloquear: 'contracts', p: 'proposals' };

export const logActivity =
  (actor: Actor): MiddlewareHandler<{ Bindings: Env }> =>
  async (c, next) => {
    await next();
    if (c.req.method === 'GET' || c.req.method === 'OPTIONS' || !c.res.ok) return;
    const route = matchedRoutes(c).filter((r) => r.method !== 'ALL').at(-1)?.path;
    if (!route || IGNORE.test(route)) return;
    const parts = route.split('/').filter(Boolean);
    const isPublic = parts[0] === 'public';
    // páginas públicas: o parâmetro é o código secreto do link, e ele nunca é anotado
    let id = isPublic ? null : (c.req.param('id') ?? null);
    if (!id && !isPublic && c.res.headers.get('Content-Type')?.includes('json')) {
      const made = (await c.res.clone().json().catch(() => null)) as { id?: unknown } | null;
      if (typeof made?.id === 'string') id = made.id;
    }
    // central do cliente: /public/c/:token/<seção>
    const area = parts[1] === 'c' ? parts[3] : parts[1];
    const entity = isPublic ? (PUBLIC_ENTITY[area] ?? area) : parts[0];
    c.executionCtx.waitUntil(
      c.env.DB.prepare('INSERT INTO activity (at, actor, route, entity, entity_id) VALUES (?, ?, ?, ?, ?)')
        .bind(now(), actor, `${c.req.method} ${route}`, entity, id)
        .run()
        .catch((e) => console.log(JSON.stringify({ onde: 'atividade', erro: String(e) }))),
    );
  };

/** Apaga o que passou de um ano (roda no cron) */
export const pruneActivity = (env: Env) => env.DB.prepare('DELETE FROM activity WHERE at < ?').bind(now() - KEEP_DAYS * 86400).run();
