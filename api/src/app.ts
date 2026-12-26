// Todas as rotas da API. A entrada do Worker (index.ts) decide o que cada endereço pode acessar.
import { Hono } from 'hono';
import { cors } from 'hono/cors';
import type { Env } from './index';
import { FAIL_WINDOW_S, MAX_FAILS, verifyPassword } from './auth';
import { closeSession, openSession, requireSession, sameOrigin, sessions } from './sessions';
import { hostKind } from './hosts';
import { logActivity } from './activity';
import { runBackup } from './backup';
import { agenda } from './agenda';
import { agents } from './agents';
import { ai } from './ai';
import { aiDocs } from './ai-docs';
import { aiUsage } from './ai-usage';
import { items } from './items';
import { boards } from './boards';
import { caixa } from './caixa';
import { syncTasks } from './caldav';
import { editorial } from './editorial';
import { approvals, publicApprovals } from './approvals';
import { finance } from './finance';
import { businessRoutes } from './business';
import { mindmaps } from './mindmaps';
import { projects } from './projects';
import { proposals, publicProposals } from './proposals';
import { contracts } from './contracts';
import { booking, publicBooking } from './booking';
import { hub, publicHub } from './hub';
import { meta, publicMeta } from './meta';
import { forms, publicForms } from './forms';
import { mailReady, sendMail } from './mail';
import { social } from './social';
import { publicShare, share } from './share';
import { widgetAdmin, widgetPublic } from './widget';
import { loginImage, siteImages } from './site';
import { details } from './details';
import { verify } from './files';

const now = () => Math.floor(Date.now() / 1000);

export const app = new Hono<{ Bindings: Env }>();

// CORS só no endereço antigo (o site no GitHub Pages chama de outro domínio). No novo é tudo no mesmo lugar.
const oldSite = cors({
  origin: (origin, c) => (c.env.ALLOWED_ORIGINS.split(',').includes(origin) ? origin : null),
  allowHeaders: ['Authorization', 'Content-Type'],
  allowMethods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
  maxAge: 86400,
});
app.use('*', (c, next) => (hostKind(c.env, c.req.url) === 'antigo' ? oldSite(c, next) : next()));

app.onError((e, c) => {
  // corpo que não é JSON é erro de quem chamou, não do servidor
  if (e instanceof SyntaxError) return c.json({ error: 'Pedido inválido.' }, 400);
  console.log(JSON.stringify({ onde: `${c.req.method} ${c.req.routePath}`, erro: String(e), pilha: e.stack }));
  return c.json({ error: 'Algo deu errado no servidor. Tente de novo.' }, 500);
});
app.notFound((c) => c.json({ error: 'Não encontrado.' }, 404));

app.get('/health', (c) => c.json({ ok: true }));

// ---------- Login ----------
app.post('/auth/login', sameOrigin, async (c) => {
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

  await c.env.DB.prepare('DELETE FROM login_attempts WHERE ip = ? OR at < ?').bind(ip, since).run();
  return c.json(await openSession(c));
});

// ---------- Arquivos: URL assinada (sem sessão, para <img> e downloads) ----------
app.get('/files/:key{.+}', async (c) => {
  const key = decodeURIComponent(c.req.param('key'));
  if (!(await verify(c.env, key, c.req.query('e'), c.req.query('s')))) return c.text('Link expirado.', 403);
  const obj = await c.env.FILES.get(key);
  if (!obj) return c.text('Não encontrado.', 404);
  const h = new Headers();
  obj.writeHttpMetadata(h);
  // contrato: o link dura minutos e nada fica guardado no aparelho
  const contract = key.startsWith('contracts/');
  h.set('Cache-Control', contract ? 'private, no-store' : 'private, max-age=86400');
  h.set('X-Content-Type-Options', 'nosniff');
  // Arquivo enviado nunca roda como página (evita HTML/JS malicioso)
  // (contrato é sempre PDF conferido no envio; sem "sandbox" para o Safari conseguir desenhar)
  h.set('Content-Security-Policy', `${contract ? '' : 'sandbox; '}default-src 'none'; img-src 'self'; style-src 'unsafe-inline'`);
  return new Response(obj.body, { headers: h });
});

// ---------- Formulários públicos (link /f/slug, sem login) ----------
app.use('/public/*', logActivity('cliente'));
// o que as páginas públicas precisam saber antes de enviar algo
app.get('/public/config', (c) => c.json({ turnstile: (c.env.TURNSTILE_SECRET && c.env.TURNSTILE_SITE_KEY) || null }));
app.route('/', publicForms);
app.route('/', publicShare);
app.route('/', publicApprovals);
app.route('/', publicMeta);
app.route('/', publicBooking);
app.route('/', publicHub);
app.route('/', publicProposals);
app.route('/', widgetPublic);
app.route('/', loginImage);
// a rotina do GitHub que lê a caixa da Ars: sem sessão, confere o certificado dela
app.route('/', caixa);

// ---------- Tudo abaixo exige sessão ----------
export const api = new Hono<{ Bindings: Env }>();

api.use('*', sameOrigin, requireSession, logActivity('dono'), async (c, next) => {
  await next();
  // Depois de qualquer alteração, manda ao iCloud as tarefas com data que mudaram (em segundo plano)
  if (c.req.method !== 'GET' && c.res.ok && !/^\/(events|agenda|auth|sessions|backup|mail|day|agents|ai)\b/.test(c.req.path)) {
    c.executionCtx.waitUntil(syncTasks(c.env, c.env.SITE_URL).catch((e) => console.log('sync', String(e))));
  }
});

api.post('/auth/logout', async (c) => {
  await closeSession(c);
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

api.route('/', sessions);
api.route('/', boards);
api.route('/', details);
api.route('/', agenda);
api.route('/', agents);
api.route('/', items);
api.route('/', ai);
api.route('/', aiDocs);
api.route('/', aiUsage);
api.route('/', forms);
api.route('/', social);
api.route('/', editorial);
api.route('/', approvals);
api.route('/', finance);
api.route('/', businessRoutes);
api.route('/', mindmaps);
api.route('/', projects);
api.route('/', proposals);
api.route('/', contracts);
api.route('/', booking);
api.route('/', hub);
api.route('/', meta);
api.route('/', share);
api.route('/', widgetAdmin);
api.route('/', siteImages);

api.post('/backup', async (c) => c.json(await runBackup(c.env)));

// Ajustes: e-mail de teste, sempre e só para o dono
api.post('/mail/test', async (c) => {
  if (!mailReady(c.env)) return c.json({ error: 'O envio de e-mails ainda não foi configurado no servidor.' }, 409);
  const when = new Date().toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'short' });
  const ok = await sendMail(c.env, {
    subject: 'Teste do Pyle: os avisos estão chegando',
    text: `Este é um e-mail de teste, pedido em Ajustes em ${when}.\n\nSe você está lendo, os avisos do portal estão chegando neste endereço.\n\n${c.env.SITE_URL}`,
  }).catch(() => false);
  return ok ? c.json({ ok: true, to: c.env.NOTIFY_EMAIL }) : c.json({ error: 'O serviço de e-mail recusou o envio. Confira no Resend se o domínio está verificado.' }, 502);
});

app.route('/', api);
