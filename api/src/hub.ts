// Central do cliente (/c/<código>): uma página só, com o projeto e tudo que a pessoa precisa ver ou responder.
// O esqueleto diz quais seções existem; cada seção é buscada à parte, e o servidor confere de novo se ela está ligada.
import { Hono, type Context } from 'hono';
import type { Env } from './index';
import { hasPermit, unlock } from './access';
import { answerApproval, approvalFeed, approvalView, hasPosts, pendingApprovals } from './approvals';
import { sha256 } from './auth';
import { bookingRules, nextMeetings, openSlots, reserve } from './booking';
import { hasContracts, visibleContracts } from './contracts';
import { brandOf } from './files';
import { answerForm } from './forms';
import { type Row, isLink, line, now } from './lib/base';
import { agendaData, reportData, lastDays, metaReady, monthPeriod, validMonth } from './meta';
import { currentProject } from './projects';
import { publicTasks } from './share';

type C = Context<{ Bindings: Env }>;
export const SECTIONS = ['projeto', 'tarefas', 'aprovar', 'posts', 'metricas', 'formularios', 'contrato', 'reuniao'] as const;
type Section = (typeof SECTIONS)[number];

/** Seções ligadas para este cliente (nada gravado = todas) */
const enabled = (cl: Row): Section[] => {
  const on = cl.hub_sections ? (JSON.parse(cl.hub_sections) as string[]) : null;
  return SECTIONS.filter((s) => !on || on.includes(s));
};
const hubUrl = (env: Env, cl: Row) => (cl.share_token ? `${env.CLIENT_URL}/c/${cl.share_token}` : null);

const PENDING_FORMS = `SELECT a.id, a.sent_at, f.title, f.description, f.fields, f.thanks FROM form_assignments a JOIN forms f ON f.id = a.form_id
  WHERE a.client_id = ? AND a.answered_at IS NULL AND f.open = 1 AND f.archived = 0 ORDER BY a.sent_at`;

/** O que espera uma ação do cliente */
async function pendingOf(env: Env, cid: string) {
  const [ap, forms] = await Promise.all([pendingApprovals(env, cid), env.DB.prepare(PENDING_FORMS).bind(cid).all()]);
  return { ...ap, formularios: forms.results.length };
}

/** Seções que têm o que mostrar */
async function filled(env: Env, cl: Row, project: unknown): Promise<Section[]> {
  const [n, contract, rules] = await Promise.all([
    env.DB.prepare(
      `SELECT (SELECT COUNT(*) FROM tasks WHERE client_id = ?1 AND client_visible = 1) AS tarefas,
              (SELECT COUNT(*) FROM approvals WHERE client_id = ?1) AS aprovar,
              (SELECT COUNT(*) FROM themes WHERE client_id = ?1 AND publish_at IS NOT NULL AND status != 'descartado') AS posts,
              (SELECT COUNT(*) FROM form_assignments WHERE client_id = ?1) AS formularios`,
    )
      .bind(cl.id)
      .first<Record<string, number>>(),
    hasContracts(env, cl.id),
    bookingRules(env),
  ]);
  const has: Record<Section, boolean> = {
    projeto: !!project,
    tarefas: !!n!.tarefas,
    aprovar: !!n!.aprovar,
    posts: !!n!.posts,
    metricas: metaReady(env) && !!(cl.ig_user_id || cl.ad_account_id),
    formularios: !!n!.formularios,
    contrato: contract,
    reuniao: !!rules.meet_url,
  };
  return enabled(cl).filter((s) => has[s]);
}

// =====================================================================
// Público
// =====================================================================
export const publicHub = new Hono<{ Bindings: Env }>();
const GONE = { error: 'Este link não está mais ativo.' };

/** Cliente do link; com `section`, só se ela estiver ligada */
async function clientOf(c: C, section?: Section) {
  const tk = c.req.param('token') ?? '';
  const cl = isLink(tk) ? await c.env.DB.prepare('SELECT * FROM clients WHERE share_token = ? AND archived = 0').bind(tk).first<Row>() : null;
  c.header('Cache-Control', 'no-store');
  return cl && (!section || enabled(cl).includes(section)) ? cl : null;
}
const originOf = (c: C) => new URL(c.req.url).origin;

publicHub.get('/public/c/:token', async (c) => {
  const cl = await clientOf(c);
  if (!cl) return c.json(GONE, 404);
  const on = enabled(cl);
  const project = on.includes('projeto') ? await currentProject(c.env, cl.id) : null;
  const [sections, wait, meetings, brand] = await Promise.all([
    filled(c.env, cl, project),
    pendingOf(c.env, cl.id),
    on.includes('reuniao') ? nextMeetings(c.env, cl.id) : [],
    brandOf(c.env, originOf(c), cl),
  ]);
  const ap = on.includes('aprovar');
  return c.json({
    client: cl.name,
    brand,
    sections,
    project,
    pending: { temas: ap ? wait.temas : 0, posts: ap ? wait.posts : 0, formularios: on.includes('formularios') ? wait.formularios : 0 },
    meeting: meetings[0] ?? null,
    now: now(),
  });
});

publicHub.get('/public/c/:token/tarefas', async (c) => {
  const cl = await clientOf(c, 'tarefas');
  if (!cl) return c.json(GONE, 404);
  const rows = (
    await c.env.DB.prepare('SELECT * FROM tasks WHERE client_id = ? AND client_visible = 1 ORDER BY done_at IS NOT NULL, due_at IS NULL, due_at, created_at').bind(cl.id).all<Row>()
  ).results;
  return c.json({ tasks: await publicTasks(c.env, rows), now: now() });
});

publicHub.get('/public/c/:token/aprovar', async (c) => {
  const cl = await clientOf(c, 'aprovar');
  if (!cl) return c.json(GONE, 404);
  const o = originOf(c);
  // primeiro o que espera resposta; o já respondido fica embaixo. 12 por vez: cada pedido faz até 3 consultas (limite: 50)
  const rows = (
    await c.env.DB.prepare('SELECT * FROM approvals WHERE client_id = ? ORDER BY closed_at IS NOT NULL, responded_at IS NOT NULL, created_at DESC LIMIT 12').bind(cl.id).all<Row>()
  ).results;
  return c.json({
    approvals: await Promise.all(rows.map(async (a) => ({ id: a.id, ...(await approvalView(c.env, o, a)) }))),
    feed: rows.some(hasPosts) ? await approvalFeed(c.env, o, cl.id, cl.handle) : null,
  });
});
publicHub.post('/public/c/:token/aprovar/:id', async (c) => {
  const cl = await clientOf(c, 'aprovar');
  const a = cl && (await c.env.DB.prepare('SELECT * FROM approvals WHERE id = ? AND client_id = ?').bind(c.req.param('id'), cl.id).first<Row>());
  return a ? answerApproval(c, { ...a, client: cl.name, handle: cl.handle }) : c.json(GONE, 404);
});

publicHub.get('/public/c/:token/posts', async (c) => {
  const cl = await clientOf(c, 'posts');
  return cl ? c.json({ ...(await agendaData(c.env, originOf(c), cl)), handle: cl.handle ?? '', now: now() }) : c.json(GONE, 404);
});

// ?m=AAAA-MM mostra um mês fechado; sem isso, os últimos 30 dias
publicHub.get('/public/c/:token/metricas', async (c) => {
  const cl = await clientOf(c, 'metricas');
  if (!cl) return c.json(GONE, 404);
  const m = c.req.query('m');
  return c.json(validMonth(m) ? await reportData(c.env, originOf(c), cl, monthPeriod(m!), m) : await reportData(c.env, originOf(c), cl, lastDays(30)));
});

publicHub.get('/public/c/:token/formularios', async (c) => {
  const cl = await clientOf(c, 'formularios');
  if (!cl) return c.json(GONE, 404);
  const [wait, done] = await Promise.all([
    c.env.DB.prepare(PENDING_FORMS).bind(cl.id).all<Row>(),
    c.env.DB.prepare(
      `SELECT a.id, a.answered_at, f.title, r.answers FROM form_assignments a JOIN forms f ON f.id = a.form_id JOIN form_responses r ON r.id = a.response_id
       WHERE a.client_id = ? ORDER BY a.answered_at DESC LIMIT 20`,
    )
      .bind(cl.id)
      .all<Row>(),
  ]);
  return c.json({
    pending: wait.results.map((f) => ({ ...f, fields: JSON.parse(f.fields) })),
    answered: done.results.map((f) => ({
      id: f.id,
      title: f.title,
      answered_at: f.answered_at,
      answers: (JSON.parse(f.answers) as Row[]).map((x) => ({ label: x.label, value: x.value })),
    })),
  });
});
publicHub.post('/public/c/:token/formularios/:id', async (c) => {
  const cl = await clientOf(c, 'formularios');
  const id = c.req.param('id');
  const f = cl && (await c.env.DB.prepare('SELECT f.* FROM form_assignments a JOIN forms f ON f.id = a.form_id WHERE a.id = ? AND a.client_id = ? AND f.archived = 0').bind(id, cl.id).first<Row>());
  return f ? answerForm(c, f, { assignment: id, client_id: cl.id, client: cl.name }) : c.json(GONE, 404);
});

// O contrato pede o código; a permissão vem no cabeçalho X-Acesso e nunca vai para o endereço da página
publicHub.get('/public/c/:token/contrato', async (c) => {
  const cl = await clientOf(c, 'contrato');
  if (!cl) return c.json(GONE, 404);
  if (!(await hasPermit(c.env, cl, c.req.header('X-Acesso')))) return c.json({ locked: true });
  return c.json({ locked: false, contracts: await visibleContracts(c.env, originOf(c), cl.id) });
});
publicHub.post('/public/c/:token/desbloquear', async (c) => {
  const cl = await clientOf(c, 'contrato');
  if (!cl) return c.json(GONE, 404);
  const { code } = await c.req.json<Row>().catch(() => ({}) as Row);
  const r = await unlock(c.env, cl, code, await sha256((c.req.header('CF-Connecting-IP') ?? 'local') + cl.id));
  return 'error' in r ? c.json({ error: r.error }, r.status) : c.json(r);
});

publicHub.get('/public/c/:token/reuniao', async (c) => ((await clientOf(c, 'reuniao')) ? openSlots(c) : c.json(GONE, 404)));
publicHub.post('/public/c/:token/reuniao', async (c) => {
  const cl = await clientOf(c, 'reuniao');
  return cl ? reserve(c, { origin: 'central', client: cl }) : c.json(GONE, 404);
});

// =====================================================================
// Com login: visão geral do cliente e ajustes da central
// =====================================================================
export const hub = new Hono<{ Bindings: Env }>();
const byId = (c: C) => c.env.DB.prepare('SELECT * FROM clients WHERE id = ?').bind(c.req.param('id')).first<Row>();

hub.get('/clients/:id/overview', async (c) => {
  const cl = await byId(c);
  if (!cl) return c.json({ error: 'Cliente não encontrado.' }, 404);
  const [project, pending, meetings, contract] = await Promise.all([
    currentProject(c.env, cl.id),
    pendingOf(c.env, cl.id),
    nextMeetings(c.env, cl.id),
    c.env.DB.prepare('SELECT title, status, signed_on FROM contracts WHERE client_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 1').bind(cl.id).first(),
  ]);
  return c.json({ project, pending, meetings, contract, url: hubUrl(c.env, cl) });
});

hub.get('/clients/:id/hub', async (c) => {
  const cl = await byId(c);
  if (!cl) return c.json({ error: 'Cliente não encontrado.' }, 404);
  return c.json({
    url: hubUrl(c.env, cl),
    sections: enabled(cl),
    showing: await filled(c.env, cl, await currentProject(c.env, cl.id)),
    contact_email: cl.contact_email,
    contact_phone: cl.contact_phone,
    has_code: !!cl.access_code_hash,
  });
});

// { sections?: string[], contact_email?, contact_phone? }
hub.patch('/clients/:id/hub', async (c) => {
  if (!(await byId(c))) return c.json({ error: 'Cliente não encontrado.' }, 404);
  const b = await c.req.json<Row>();
  const set: Row = {};
  if (Array.isArray(b.sections)) set.hub_sections = JSON.stringify(SECTIONS.filter((s) => b.sections.includes(s)));
  if (b.contact_email !== undefined) set.contact_email = line(b.contact_email, 200);
  if (b.contact_phone !== undefined) set.contact_phone = line(b.contact_phone, 40);
  if (Object.keys(set).length) {
    await c.env.DB.prepare(`UPDATE clients SET ${Object.keys(set).map((k) => `${k} = ?`).join(', ')} WHERE id = ?`).bind(...Object.values(set), c.req.param('id')).run();
  }
  return c.json({ ok: true });
});
