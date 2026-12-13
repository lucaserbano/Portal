import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { FAIL_WINDOW_S, MAX_FAILS, SESSION_DAYS, newToken, sha256, verifyPassword } from './auth';
import { runBackup } from './backup';
import { agenda } from './agenda';
import { boards } from './boards';
import { syncPosts, syncTasks } from './caldav';
import { editorial } from './editorial';
import { approvals, publicApprovals } from './approvals';
import { finance } from './finance';
import { mindmaps } from './mindmaps';
import { meta, metaDaily, publicMeta } from './meta';
import { forms, publicForms } from './forms';
import { social } from './social';
import { publicShare, share } from './share';
import { widgetAdmin, widgetPublic } from './widget';
import { OAuthProvider, type OAuthHelpers } from '@cloudflare/workers-oauth-provider';
import { mcpHandler } from './mcp';
import { loginImage, siteImages } from './site';
import { authorize } from './oauth';
import { details } from './details';
import { verify } from './files';

export interface Env {
  DB: D1Database;
  ALLOWED_ORIGINS: string;
  BACKUP_REPO: string;
  PASSWORD_HASH: string;
  GITHUB_TOKEN?: string;
  FILES: R2Bucket;
  FILE_KEY: string;
  FILES_QUOTA_BYTES: string;
  SITE_URL: string;
  LOGIN_USER: string;
  ICLOUD_EMAIL?: string;
  ICLOUD_APP_PASSWORD?: string;
  PYLE_CALENDAR?: string;
  OAUTH_KV: KVNamespace;
  OAUTH_PROVIDER: OAuthHelpers;
  RESEND_API_KEY?: string;
  NOTIFY_EMAIL?: string;
  META_TOKEN?: string;
  /** só para testes locais: outra base da Graph API */
  META_GRAPH?: string;
}

const now = () => Math.floor(Date.now() / 1000);

const app = new Hono<{ Bindings: Env }>();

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
const api = new Hono<{ Bindings: Env }>();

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

// ---------- Conector do Claude (MCP + OAuth) ----------
// O OAuthProvider fica na frente de tudo: /mcp exige token OAuth; /authorize é a página de senha;
// o resto (a API do portal) segue para o app Hono como antes.
const providers = new Map<string, OAuthProvider<Env>>();
function provider(origin: string) {
  let p = providers.get(origin);
  if (!p) {
    p = new OAuthProvider<Env>({
      apiRoute: '/mcp',
      apiHandler: mcpHandler,
      defaultHandler: {
        fetch: (request: Request, env: Env, ctx: ExecutionContext) =>
          new URL(request.url).pathname === '/authorize' ? authorize(request, env) : app.fetch(request, env, ctx),
      },
      authorizeEndpoint: '/authorize',
      tokenEndpoint: '/oauth/token',
      clientRegistrationEndpoint: '/oauth/register',
      scopesSupported: ['mcp:read', 'mcp:write', 'offline_access'],
      resourceMetadata: { resource: `${origin}/mcp`, authorization_servers: [origin] },
      requiredScopes: ['mcp:read'],
      clientIdMetadataDocumentEnabled: true,
      accessTokenTTL: 3600,
    } as any);
    providers.set(origin, p);
  }
  return p;
}

export default {
  fetch: (request: Request, env: Env, ctx: ExecutionContext) => provider(new URL(request.url).origin).fetch(request, env, ctx),
  async scheduled(_event: ScheduledController, env: Env, ctx: ExecutionContext) {
    ctx.waitUntil(runBackup(env).then((r) => console.log('backup', JSON.stringify(r))));
    ctx.waitUntil(syncTasks(env, env.SITE_URL).then((r) => console.log('sync', JSON.stringify(r))).catch((e) => console.log('sync', String(e))));
    ctx.waitUntil(syncPosts(env, env.SITE_URL).then((r) => console.log('posts', JSON.stringify(r))).catch((e) => console.log('posts', String(e))));
    ctx.waitUntil(metaDaily(env).then((r) => console.log('meta', JSON.stringify(r))).catch((e) => console.log('meta', String(e))));
  },
} satisfies ExportedHandler<Env>;
