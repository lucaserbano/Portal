// Contratos do cliente. Nesta fase o PDF assinado é enviado à mão; o cliente abre com o código de acesso.
import { Hono } from 'hono';
import type { Env } from './index';
import { newCode } from './access';
import { signedUrl, usedBytes } from './files';
import { type Row, day, line, newId, now } from './lib/base';

const MAX_PDF = 20 * 1024 * 1024;
const LINK_S = 10 * 60;
const STATUS = ['rascunho', 'enviado', 'assinado', 'encerrado'];

/** O que o cliente vê depois de digitar o código */
export async function visibleContracts(env: Env, origin: string, cid: string) {
  const rows = (
    await env.DB.prepare("SELECT title, status, signed_on, r2_key FROM contracts WHERE client_id = ? AND status != 'rascunho' AND r2_key IS NOT NULL ORDER BY created_at DESC, rowid DESC").bind(cid).all<Row>()
  ).results;
  return Promise.all(rows.map(async ({ r2_key, ...c }) => ({ title: c.title as string, status: c.status as string, signed_on: c.signed_on as string | null, url: await signedUrl(env, origin, r2_key, LINK_S) })));
}
export const hasContracts = async (env: Env, cid: string) =>
  !!(await env.DB.prepare("SELECT 1 FROM contracts WHERE client_id = ? AND status != 'rascunho' AND r2_key IS NOT NULL LIMIT 1").bind(cid).first());

export const contracts = new Hono<{ Bindings: Env }>();

contracts.get('/clients/:id/contracts', async (c) => {
  const cid = c.req.param('id');
  const [cl, rows] = await Promise.all([
    c.env.DB.prepare('SELECT access_code_hash FROM clients WHERE id = ?').bind(cid).first<Row>(),
    c.env.DB.prepare('SELECT * FROM contracts WHERE client_id = ? ORDER BY created_at DESC, rowid DESC').bind(cid).all<Row>(),
  ]);
  if (!cl) return c.json({ error: 'Cliente não encontrado.' }, 404);
  const origin = new URL(c.req.url).origin;
  return c.json({
    has_code: !!cl.access_code_hash,
    contracts: await Promise.all(rows.results.map(async ({ r2_key, ...x }) => ({ ...x, url: r2_key ? await signedUrl(c.env, origin, r2_key, 3600) : null }))),
  });
});

contracts.post('/clients/:id/contracts', async (c) => {
  const cid = c.req.param('id');
  const title = line((await c.req.json<Row>()).title, 200);
  if (!title) return c.json({ error: 'Dê um título ao contrato.' }, 400);
  if (!(await c.env.DB.prepare('SELECT id FROM clients WHERE id = ?').bind(cid).first())) return c.json({ error: 'Cliente não encontrado.' }, 404);
  const id = newId('ct');
  await c.env.DB.prepare('INSERT INTO contracts (id, client_id, title, created_at, updated_at) VALUES (?, ?, ?, ?, ?)').bind(id, cid, title, now(), now()).run();
  return c.json({ id });
});

// { title?, status?, signed_on?, project_id? }
contracts.patch('/contracts/:id', async (c) => {
  const b = await c.req.json<Row>();
  const cur = await c.env.DB.prepare('SELECT client_id FROM contracts WHERE id = ?').bind(c.req.param('id')).first<Row>();
  if (!cur) return c.json({ error: 'Contrato não encontrado.' }, 404);
  const set: Row = { updated_at: now() };
  if (line(b.title, 200)) set.title = line(b.title, 200);
  if (b.status !== undefined) {
    if (!STATUS.includes(b.status)) return c.json({ error: 'Situação inválida.' }, 400);
    set.status = b.status;
  }
  if (b.signed_on !== undefined) {
    set.signed_on = day(b.signed_on);
    if (set.signed_on === undefined) return c.json({ error: 'Data inválida.' }, 400);
  }
  if (b.project_id !== undefined) {
    const p = b.project_id ? await c.env.DB.prepare('SELECT id FROM projects WHERE id = ? AND client_id = ?').bind(b.project_id, cur.client_id).first<Row>() : null;
    if (b.project_id && !p) return c.json({ error: 'Projeto não encontrado.' }, 404);
    set.project_id = p?.id ?? null;
  }
  await c.env.DB.prepare(`UPDATE contracts SET ${Object.keys(set).map((k) => `${k} = ?`).join(', ')} WHERE id = ?`).bind(...Object.values(set), c.req.param('id')).run();
  return c.json({ ok: true });
});

contracts.post('/contracts/:id/file', async (c) => {
  const cur = await c.env.DB.prepare('SELECT id, client_id, r2_key, size FROM contracts WHERE id = ?').bind(c.req.param('id')).first<Row>();
  if (!cur) return c.json({ error: 'Contrato não encontrado.' }, 404);
  const file = (await c.req.formData()).get('file');
  if (!(file instanceof File)) return c.json({ error: 'Arquivo ausente.' }, 400);
  if (file.size > MAX_PDF) return c.json({ error: 'O PDF passa de 20 MB.' }, 413);
  // confere o começo do arquivo, não só o nome ou o tipo que o navegador informa
  if ((await file.slice(0, 5).text()) !== '%PDF-') return c.json({ error: 'Envie o contrato em PDF.' }, 415);
  if ((await usedBytes(c.env)) - cur.size + file.size > Number(c.env.FILES_QUOTA_BYTES)) return c.json({ error: 'Espaço de arquivos do portal cheio.' }, 507);
  const key = `contracts/${cur.client_id}/${cur.id}-${crypto.randomUUID().slice(0, 8)}.pdf`;
  await c.env.FILES.put(key, file.stream(), { httpMetadata: { contentType: 'application/pdf', contentDisposition: 'inline; filename="contrato.pdf"' } });
  await c.env.DB.prepare('UPDATE contracts SET r2_key = ?, size = ?, updated_at = ? WHERE id = ?').bind(key, file.size, now(), cur.id).run();
  if (cur.r2_key) await c.env.FILES.delete(cur.r2_key);
  return c.json({ ok: true });
});

contracts.delete('/contracts/:id', async (c) => {
  const cur = await c.env.DB.prepare('SELECT r2_key FROM contracts WHERE id = ?').bind(c.req.param('id')).first<Row>();
  await c.env.DB.prepare('DELETE FROM contracts WHERE id = ?').bind(c.req.param('id')).run();
  if (cur?.r2_key) await c.env.FILES.delete(cur.r2_key);
  return c.json({ ok: true });
});

// Código que o cliente digita para abrir o contrato: aparece só nesta resposta
contracts.post('/clients/:id/access-code', async (c) => {
  const cid = c.req.param('id');
  if (!(await c.env.DB.prepare('SELECT id FROM clients WHERE id = ?').bind(cid).first())) return c.json({ error: 'Cliente não encontrado.' }, 404);
  return c.json({ code: await newCode(c.env, cid) });
});
