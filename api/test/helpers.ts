import { SELF, env } from 'cloudflare:test';
import { app } from '../src/app';

/** portal (privado), páginas dos clientes e o endereço antigo do servidor (só durante a transição) */
export const APP = 'https://pyle.teste';
export const CLIENT = 'https://cliente.teste';
export const OLD = 'https://pyle-api.exemplo.workers.dev';
export const PASSWORD = 'teste-local';
export const now = () => Math.floor(Date.now() / 1000);
export const TOKEN = (c: string) => c.repeat(40);

type Init = RequestInit & { ip?: string };
/** Chamada a um endereço completo, sem seguir redirecionamentos */
export function raw(url: string, init: Init = {}) {
  const h = new Headers(init.headers);
  if (init.ip) h.set('CF-Connecting-IP', init.ip);
  if (typeof init.body === 'string' && !h.has('Content-Type')) h.set('Content-Type', 'application/json');
  return SELF.fetch(url, { ...init, headers: h, redirect: 'manual' });
}
/** Chamada à API pelo portal, como o navegador faz (com Origin) */
export function call(path: string, init: Init = {}) {
  const h = new Headers(init.headers);
  if (!h.has('Origin')) h.set('Origin', APP);
  return raw(`${APP}/api${path}`, { ...init, headers: h });
}
export const login = (username: string, password: string, ip = '10.0.0.1') =>
  call('/auth/login', { method: 'POST', body: JSON.stringify({ username, password }), ip });

/** Sessão válida: devolve os cabeçalhos que autenticam uma chamada */
export async function session(userAgent = 'teste'): Promise<Record<string, string>> {
  const r = await call('/auth/login', { method: 'POST', body: JSON.stringify({ username: 'pyle', password: PASSWORD }), ip: '10.9.9.9', headers: { 'User-Agent': userAgent } });
  return { Cookie: r.headers.get('Set-Cookie')!.split(';')[0] };
}

/** As únicas rotas que podem existir sem login. Rota nova aberta sem querer = teste vermelho. */
const OPEN = [
  'GET /health', 'POST /auth/login', 'POST /caixa-ars', 'GET /files/:key{.+}', 'GET /mimg', 'GET /widget', 'GET /public/login-image', 'GET /public/config',
  'GET /public/c/:token', 'GET /public/t/:token', 'GET /public/r/:token',
  'GET /public/a/:token', 'POST /public/a/:token', 'GET /public/forms/:slug', 'POST /public/forms/:slug',
  ...['tarefas', 'aprovar', 'posts', 'metricas', 'formularios', 'contrato', 'reuniao'].map((s) => `GET /public/c/:token/${s}`),
  ...['aprovar/:id', 'formularios/:id', 'desbloquear', 'reuniao'].map((s) => `POST /public/c/:token/${s}`),
  'GET /public/p/:token', 'POST /public/p/:token/aceitar',
  'GET /public/agendar', 'POST /public/agendar', 'GET /public/reserva/:token', 'POST /public/reserva/:token/remarcar', 'POST /public/reserva/:token/cancelar',
];
const registered = [...new Set(app.routes.filter((r) => r.method !== 'ALL').map((r) => `${r.method} ${r.path}`))];
/** Toda rota do app que exige login: [método, caminho com parâmetros preenchidos] */
export const privateRoutes = registered.filter((r) => !OPEN.includes(r)).map((r) => {
  const [method, path] = r.split(' ');
  return [method, path.replace(/:[a-z]+(\{[^}]*\})?/gi, 'x')] as const;
});

/** Chaves de um objeto, em ordem (para conferir que nada a mais vazou) */
export const keys = (o: unknown) => Object.keys(o as object).sort();

/** Um cliente com tudo que as páginas públicas mostram, inclusive o que NÃO podem mostrar */
export async function seedClient() {
  const t = now();
  const db = env.DB;
  // o banco é o mesmo durante o arquivo de teste inteiro: começa do zero
  await db.batch(['agent_items', 'agent_runs', 'workdays', 'mail_seen', 'receivables', 'contracts', 'proposals', 'projects', 'settings', 'bookings', 'form_assignments', 'approval_sends', 'approvals', 'form_responses', 'forms', 'themes', 'tasks', 'clients', 'login_attempts', 'sessions', 'activity'].map((x) => db.prepare(`DELETE FROM ${x}`)));
  await db.batch([
    db.prepare("INSERT INTO clients (id, name, handle, notes, fee_cents, due_day, share_token, report_token, created_at, updated_at) VALUES ('c_1', 'Cliente Teste', 'teste', 'ANOTACAO-INTERNA', 123456, 10, ?, ?, ?, ?)").bind(TOKEN('a'), TOKEN('b'), t, t),
    db.prepare("INSERT INTO tasks (id, title, description_md, client_id, client_visible, share_token, share_desc, created_at, updated_at) VALUES ('t_vis', 'Tarefa visível', 'DESCRICAO-OCULTA', 'c_1', 1, ?, 0, ?, ?)").bind(TOKEN('c'), t, t),
    db.prepare("INSERT INTO tasks (id, title, client_id, client_visible, created_at, updated_at) VALUES ('t_priv', 'TAREFA-INTERNA', 'c_1', 0, ?, ?)").bind(t, t),
    db.prepare("INSERT INTO themes (id, client_id, title, notes, publish_at, created_at, updated_at) VALUES ('th_1', 'c_1', 'Tema 1', 'ideia', ?, ?, ?)").bind(t + 86400, t, t),
    db.prepare("INSERT INTO approvals (id, client_id, token, kind, title, items_json, created_at) VALUES ('ap_1', 'c_1', ?, 'misto', 'Para aprovar', ?, ?)").bind(TOKEN('d'), JSON.stringify([{ id: 'th_1', title: 'Tema 1', kind: 'tema' }]), t),
    db.prepare("INSERT INTO forms (id, slug, title, fields, client_id, created_at, updated_at) VALUES ('f_1', 'briefing', 'Briefing', ?, 'c_1', ?, ?)").bind(JSON.stringify([{ id: 'q1', type: 'short', label: 'Nome', required: true }]), t, t),
  ]);
}
