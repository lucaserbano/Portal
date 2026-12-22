// Todas as rotas da API. A entrada do Worker (index.ts) decide o que cada endereço pode acessar.
import { Hono } from 'hono';
import { cors } from 'hono/cors';
import type { Env } from './index';
import { FAIL_WINDOW_S, MAX_FAILS, SESSION_DAYS, newToken, sha256, verifyPassword } from './auth';
import { runBackup } from './backup';
import { agenda } from './agenda';
import { boards } from './boards';
import { syncTasks } from './caldav';
import { editorial } from './editorial';
import { approvals, publicApprovals } from './approvals';
import { finance } from './finance';
import { mindmaps } from './mindmaps';
import { meta, publicMeta } from './meta';
import { forms, publicForms } from './forms';
import { social } from './social';
import { publicShare, share } from './share';
import { widgetAdmin, widgetPublic } from './widget';
import { loginImage, siteImages } from './site';
import { details } from './details';
import { verify } from './files';

const now = () => Math.floor(Date.now() / 1000);

export const app = new Hono<{ Bindings: Env }>();

app.use('*', (c, next) =>
  cors({
    origin: (origin) => (c.env.ALLOWED_ORIGINS.split(',').includes(origin) ? origin : null),
    allowHeaders: ['Authorization', 'Content-Type'],
    allowMethods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
    maxAge: 86400,
  })(c, next),
);

app.get('/health', (c) => c.json({ ok: true }));

// ---------- Login ----------
app.post('/auth/login', async (c) => {
  const ip = c.req.header('CF-Connecting-IP') ?? 'local';
  const since = now() - FAIL_WINDOW_S;
  const fails = await c.env.DB.prepare('SELECT COUNT(*) AS n FROM login_attempts WHERE ip = ? AND at > ?')
    .bind(ip, since)
    .first<{ n: number }>();
  if ((fails?.n ?? 0) >= MAX_FAILS) {
    return c.json({ error: 'Muitas tentativas. Tente de novo em 15 minutos.' }, 429);
  }

  const { username, password } = await c.req.json<{ username?: string; password?: string }>().catch(() => ({ username: undefined, password: undefined }));
  const userOk = (username ?? '').trim().toLowerCase() === (c.env.LOGIN_USER || 'pyle').toLowerCase();
  if (!userOk || !password || !c.env.PASSWORD_HASH || !(await verifyPassword(password, c.env.PASSWORD_HASH))) {
    await c.env.DB.prepare('INSERT INTO login_attempts (ip, at) VALUES (?, ?)').bind(ip, now()).run();
    return c.json({ error: 'Login ou senha incorretos.' }, 401);
  }

  const token = newToken();
  await c.env.DB.batch([
    c.env.DB.prepare('DELETE FROM login_attempts WHERE ip = ? OR at < ?').bind(ip, since),
    c.env.DB.prepare('DELETE FROM sessions WHERE expires_at < ?').bind(now()),
    c.env.DB.prepare('INSERT INTO sessions (token_hash, created_at, expires_at, user_agent) VALUES (?, ?, ?, ?)').bind(
      await sha256(token),
      now(),
      now() + SESSION_DAYS * 86400,
      c.req.header('User-Agent') ?? '',
    ),
  ]);
  return c.json({ token });
});

// ---------- Arquivos: URL assinada (sem sessão, para <img> e downloads) ----------
app.get('/files/:key{.+}', async (c) => {
  const key = decodeURIComponent(c.req.param('key'));
  if (!(await verify(c.env, key, c.req.query('e'), c.req.query('s')))) return c.text('Link expirado.', 403);
  const obj = await c.env.FILES.get(key);
  if (!obj) return c.text('Não encontrado.', 404);
  const h = new Headers();
  obj.writeHttpMetadata(h);
  h.set('Cache-Control', 'private, max-age=86400');
  h.set('X-Content-Type-Options', 'nosniff');
  // Arquivo enviado nunca roda como página (evita HTML/JS malicioso)
  h.set('Content-Security-Policy', "sandbox; default-src 'none'; img-src 'self'; style-src 'unsafe-inline'");
  return new Response(obj.body, { headers: h });
});

// ---------- Formulários públicos (link /f/slug, sem login) ----------
app.route('/', publicForms);
app.route('/', publicShare);
app.route('/', publicApprovals);
app.route('/', publicMeta);
app.route('/', widgetPublic);
app.route('/', loginImage);

// ---------- Tudo abaixo exige sessão ----------
export const api = new Hono<{ Bindings: Env }>();

api.use('*', async (c, next) => {
  const token = c.req.header('Authorization')?.replace(/^Bearer /, '');
  if (!token) return c.json({ error: 'Não autenticado.' }, 401);
  const s = await c.env.DB.prepare('SELECT expires_at FROM sessions WHERE token_hash = ?')
    .bind(await sha256(token))
    .first<{ expires_at: number }>();
  if (!s || s.expires_at < now()) return c.json({ error: 'Sessão expirada.' }, 401);
  await next();
  // Depois de qualquer alteração, manda ao iCloud as tarefas com data que mudaram (em segundo plano)
  if (c.req.method !== 'GET' && c.res.ok && !/^\/(events|agenda|auth|backup)/.test(c.req.path)) {
    c.executionCtx.waitUntil(syncTasks(c.env, c.env.SITE_URL).catch((e) => console.log('sync', String(e))));
  }
});

api.post('/auth/logout', async (c) => {
  const token = c.req.header('Authorization')!.replace(/^Bearer /, '');
  await c.env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(await sha256(token)).run();
  return c.json({ ok: true });
});

api.get('/me', (c) => c.json({ ok: true }));

api.get('/boards', async (c) => {
  const boards = await c.env.DB.prepare(
    `SELECT b.id, b.name,
       (SELECT COUNT(*) FROM lists l WHERE l.board_id = b.id) AS lists,
       (SELECT COUNT(DISTINCT p.task_id) FROM task_placements p JOIN tasks t ON t.id = p.task_id
          WHERE p.board_id = b.id AND t.done_at IS NULL) AS open_tasks,
       (SELECT COUNT(DISTINCT p.task_id) FROM task_placements p JOIN tasks t ON t.id = p.task_id
          WHERE p.board_id = b.id AND t.done_at IS NULL AND t.due_at < ?) AS late_tasks
     FROM boards b WHERE b.archived = 0 ORDER BY b.position`,
  )
    .bind(now())
    .all();
  const inbox = await c.env.DB.prepare(
    'SELECT COUNT(*) AS n FROM tasks WHERE id NOT IN (SELECT task_id FROM task_placements)',
  ).first<{ n: number }>();
  return c.json({ boards: boards.results, inbox: inbox?.n ?? 0 });
});

api.route('/', boards);
api.route('/', details);
api.route('/', agenda);
api.route('/', forms);
api.route('/', social);
api.route('/', editorial);
api.route('/', approvals);
api.route('/', finance);
api.route('/', mindmaps);
api.route('/', meta);
api.route('/', share);
api.route('/', widgetAdmin);
api.route('/', siteImages);

api.post('/backup', async (c) => c.json(await runBackup(c.env)));

app.route('/', api);
