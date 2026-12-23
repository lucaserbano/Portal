// Projeto do cliente: etapas com datas previstas e a situação (atrasado, em dia, adiantado)
import { Hono } from 'hono';
import type { Env } from './index';
import { type Row, day, line, newId, now, today } from './lib/base';

type Dates = { start_on: string | null; end_on: string | null; done_on: string | null };
export type Status = 'atrasado' | 'adiantado' | 'em dia' | 'concluido';

/** Situação num dia. `current` é a posição da primeira etapa não concluída (-1 = projeto sem etapas). */
export function projectStatus(stages: Dates[], on: string): { status: Status; current: number } {
  if (!stages.length) return { status: 'em dia', current: -1 };
  const i = stages.findIndex((s) => !s.done_on);
  if (i < 0) return { status: 'concluido', current: stages.length };
  const cur = stages[i];
  const prev = stages[i - 1];
  if (cur.end_on && on > cur.end_on) return { status: 'atrasado', current: i };
  // a etapa atual começa quando a anterior termina; terminar no dia previsto não é adiantar
  const early = !!prev?.done_on && !!cur.start_on && prev.done_on < cur.start_on && (!prev.end_on || prev.done_on < prev.end_on);
  return { status: early ? 'adiantado' : 'em dia', current: i };
}

/** Etapas de partida por tipo de serviço */
export const MODELS = [
  { id: 'ars', name: 'Ars (branding)', stages: ['Diagnóstico', 'Branding 101', 'Produção', 'Aprovação', 'Lançamento'] },
  { id: 'video', name: 'Produção de vídeo', stages: ['Planejamento', 'Gravação', 'Edição', 'Aprovação', 'Entrega'] },
  { id: 'vazio', name: 'Sem etapas', stages: [] as string[] },
];

const stagesOf = async (env: Env, id: string) =>
  (await env.DB.prepare('SELECT id, name, position, start_on, end_on, done_on, note FROM project_stages WHERE project_id = ? ORDER BY position, rowid').bind(id).all<Row>()).results as (Row & Dates)[];

/** O projeto ativo mais recente, só com o que o cliente pode ver */
export async function currentProject(env: Env, clientId: string) {
  const p = await env.DB.prepare('SELECT id, name, start_on, end_on FROM projects WHERE client_id = ? AND archived = 0 ORDER BY created_at DESC, rowid DESC LIMIT 1').bind(clientId).first<Row>();
  if (!p) return null;
  const stages = await stagesOf(env, p.id);
  return {
    name: p.name as string,
    start_on: p.start_on as string | null,
    end_on: p.end_on as string | null,
    ...projectStatus(stages, today()),
    stages: stages.map((s) => ({ name: s.name as string, start_on: s.start_on, end_on: s.end_on, done_on: s.done_on, note: s.note as string })),
  };
}

export const projects = new Hono<{ Bindings: Env }>();

projects.get('/clients/:id/projects', async (c) => {
  const rows = (await c.env.DB.prepare('SELECT * FROM projects WHERE client_id = ? AND archived = 0 ORDER BY created_at DESC, rowid DESC').bind(c.req.param('id')).all<Row>()).results;
  return c.json({
    projects: await Promise.all(
      rows.map(async (p) => {
        const stages = await stagesOf(c.env, p.id);
        return { id: p.id, name: p.name, start_on: p.start_on, end_on: p.end_on, ...projectStatus(stages, today()), stages };
      }),
    ),
    models: MODELS,
  });
});

/** Lê os dias do pedido; devolve a mensagem de erro se algum estiver torto ou fora de ordem */
function dates(b: Row, keys: string[], cur: Row = {}): Row | string {
  const out: Row = {};
  for (const k of keys) {
    if (b[k] === undefined) continue;
    const d = day(b[k]);
    if (d === undefined) return 'Data inválida.';
    out[k] = d;
  }
  const a = out.start_on === undefined ? cur.start_on : out.start_on;
  const z = out.end_on === undefined ? cur.end_on : out.end_on;
  return a && z && z < a ? 'O fim não pode ser antes do início.' : out;
}
const save = (env: Env, table: string, id: string, set: Row) =>
  env.DB.prepare(`UPDATE ${table} SET ${Object.keys(set).map((k) => `${k} = ?`).join(', ')} WHERE id = ?`).bind(...Object.values(set), id);

// { name, model?, start_on?, end_on? }
projects.post('/clients/:id/projects', async (c) => {
  const cid = c.req.param('id');
  const b = await c.req.json<Row>();
  const name = line(b.name, 200);
  if (!name) return c.json({ error: 'Dê um nome ao projeto.' }, 400);
  const d = dates(b, ['start_on', 'end_on']);
  if (typeof d === 'string') return c.json({ error: d }, 400);
  if (!(await c.env.DB.prepare('SELECT id FROM clients WHERE id = ?').bind(cid).first())) return c.json({ error: 'Cliente não encontrado.' }, 404);
  const id = newId('pj');
  const stages = MODELS.find((m) => m.id === b.model)?.stages ?? [];
  await c.env.DB.batch([
    c.env.DB.prepare('INSERT INTO projects (id, client_id, name, start_on, end_on, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)').bind(id, cid, name, d.start_on ?? null, d.end_on ?? null, now(), now()),
    ...stages.map((s, i) => c.env.DB.prepare('INSERT INTO project_stages (id, project_id, name, position) VALUES (?, ?, ?, ?)').bind(newId('et'), id, s, i + 1)),
  ]);
  return c.json({ id });
});

projects.patch('/projects/:id', async (c) => {
  const b = await c.req.json<Row>();
  const cur = await c.env.DB.prepare('SELECT * FROM projects WHERE id = ?').bind(c.req.param('id')).first<Row>();
  if (!cur) return c.json({ error: 'Projeto não encontrado.' }, 404);
  const set = dates(b, ['start_on', 'end_on'], cur);
  if (typeof set === 'string') return c.json({ error: set }, 400);
  if (line(b.name, 200)) set.name = line(b.name, 200);
  if (b.archived !== undefined) set.archived = b.archived ? 1 : 0;
  await save(c.env, 'projects', cur.id, { ...set, updated_at: now() }).run();
  return c.json({ ok: true });
});

projects.delete('/projects/:id', async (c) => {
  await c.env.DB.prepare('DELETE FROM projects WHERE id = ?').bind(c.req.param('id')).run();
  return c.json({ ok: true });
});

projects.post('/projects/:id/stages', async (c) => {
  const pid = c.req.param('id');
  const name = line((await c.req.json<Row>()).name, 200);
  if (!name) return c.json({ error: 'Dê um nome à etapa.' }, 400);
  if (!(await c.env.DB.prepare('SELECT id FROM projects WHERE id = ?').bind(pid).first())) return c.json({ error: 'Projeto não encontrado.' }, 404);
  const id = newId('et');
  await c.env.DB.prepare('INSERT INTO project_stages (id, project_id, name, position) SELECT ?, ?, ?, COALESCE(MAX(position), 0) + 1 FROM project_stages WHERE project_id = ?').bind(id, pid, name, pid).run();
  return c.json({ id });
});

// { name?, start_on?, end_on?, done_on?, note?, position? }
projects.patch('/stages/:id', async (c) => {
  const b = await c.req.json<Row>();
  const cur = await c.env.DB.prepare('SELECT * FROM project_stages WHERE id = ?').bind(c.req.param('id')).first<Row>();
  if (!cur) return c.json({ error: 'Etapa não encontrada.' }, 404);
  const set = dates(b, ['start_on', 'end_on', 'done_on'], cur);
  if (typeof set === 'string') return c.json({ error: set }, 400);
  if (line(b.name, 200)) set.name = line(b.name, 200);
  if (b.note !== undefined) set.note = String(b.note).slice(0, 2000);
  if (Number.isFinite(b.position)) set.position = b.position;
  if (Object.keys(set).length) await save(c.env, 'project_stages', cur.id, set).run();
  return c.json({ ok: true });
});

projects.delete('/stages/:id', async (c) => {
  await c.env.DB.prepare('DELETE FROM project_stages WHERE id = ?').bind(c.req.param('id')).run();
  return c.json({ ok: true });
});
