import { env } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { call, seedClient, session } from './helpers';

const ask = async (method: string, path: string, body?: object) => {
  const r = await call(path, { method, headers: await session(), body: body && JSON.stringify(body) });
  return { status: r.status, body: (await r.json()) as any };
};
const upload = async (id: string) => {
  const fd = new FormData();
  fd.append('file', new File(['%PDF-1.7 x'], 'c.pdf', { type: 'application/pdf' }));
  return call(`/contracts/${id}/file`, { method: 'POST', headers: await session(), body: fd });
};
const all = async (sql: string, ...b: unknown[]) => (await env.DB.prepare(sql).bind(...b).all<any>()).results;
const sign = (id: string, signed_on = '2027-01-08') => ask('PATCH', `/contracts/${id}`, { status: 'assinado', signed_on });
const parcels = () => all("SELECT kind, due_on, amount_cents, received_on, project_id IS NOT NULL AS linked FROM receivables WHERE kind != 'mensal' ORDER BY kind");

/** Contrato emitido, com o PDF já enviado */
async function issued(who: object = { client_id: 'c_1' }, pdf = true) {
  const { body: p } = await ask('POST', '/proposals', { title: 'Marca pessoal', ...who });
  await ask('PATCH', `/proposals/${p.id}`, { items: [{ title: 'Logo', cents: 500001 }], deadline_days: 60, status: 'aceito' });
  const { body: k } = await ask('POST', `/proposals/${p.id}/contract`);
  await ask('PATCH', `/clients/${k.client_id}/legal`, { legal_name: 'Ana', tax_id: '11222333000181', address: 'Rua B', contact_email: 'a@b.co' });
  expect((await ask('PATCH', `/contracts/${k.id}`, { status: 'enviado' })).status).toBe(200);
  if (pdf) await upload(k.id);
  return k as { id: string; client_id: string };
}

describe('contrato assinado', () => {
  beforeEach(async () => {
    await seedClient();
    vi.useFakeTimers({ now: new Date('2027-01-10T15:00:00Z'), toFake: ['Date'] });
    await ask('PUT', '/business', { contractor: { name: 'F', tax_id: '52998224725', address: 'R', city: 'C' }, pix_key: 'p', entry: { form_id: 'f_1', tasks: [{ title: 'Boas-vindas', days: 2 }, { title: 'Reunião', days: 7 }] } });
  });
  afterEach(() => vi.useRealTimers());

  it('cria projeto, etapas, tarefas, formulário e parcelas, e liga a central', async () => {
    const k = await issued({ contact_name: 'Dra. Ana' });
    expect((await sign(k.id)).body).toMatchObject({ ok: true, started: true });
    expect(await all('SELECT name, start_on, end_on FROM projects WHERE client_id = ?', k.client_id)).toEqual([{ name: 'Marca pessoal', start_on: '2027-01-08', end_on: '2027-03-09' }]);
    expect((await all('SELECT s.name FROM project_stages s JOIN projects p ON p.id = s.project_id WHERE p.client_id = ? ORDER BY s.position', k.client_id)).map((x) => x.name)).toEqual(['Diagnóstico', 'Branding 101', 'Produção', 'Aprovação', 'Lançamento']);
    // meio-dia em Brasília, invisíveis para o cliente
    expect(await all('SELECT title, due_at, client_visible FROM tasks WHERE client_id = ? ORDER BY due_at', k.client_id)).toEqual([
      { title: 'Boas-vindas', due_at: Date.parse('2027-01-10T15:00:00Z') / 1000, client_visible: 0 },
      { title: 'Reunião', due_at: Date.parse('2027-01-15T15:00:00Z') / 1000, client_visible: 0 },
    ]);
    expect(await all('SELECT form_id FROM form_assignments WHERE client_id = ?', k.client_id)).toEqual([{ form_id: 'f_1' }]);
    expect(await parcels()).toEqual([
      { kind: 'assinatura', due_on: '2027-01-08', amount_cents: 250001, received_on: null, linked: 1 },
      { kind: 'entrega', due_on: null, amount_cents: 250000, received_on: null, linked: 1 },
    ]);
    const hub = (await ask('GET', `/clients/${k.client_id}/hub`)).body;
    expect(hub.url).toMatch(/\/c\/[a-f0-9]{40}$/);
    expect(hub.showing).toEqual(expect.arrayContaining(['projeto', 'formularios', 'contrato']));
  });

  it('dois pedidos ao mesmo tempo criam tudo uma vez só', async () => {
    const k = await issued();
    await Promise.all([sign(k.id), sign(k.id)]);
    expect(await all('SELECT id FROM projects')).toHaveLength(1);
    expect(await all('SELECT id FROM project_stages')).toHaveLength(5);
    expect(await parcels()).toHaveLength(2);
    expect(await all("SELECT id FROM tasks WHERE title = 'Boas-vindas'")).toHaveLength(1);
    expect(await all('SELECT id FROM form_assignments')).toHaveLength(1);
  });

  it('cliente com central restrita ganha só as seções novas e mantém o link', async () => {
    await env.DB.prepare(`UPDATE clients SET hub_sections = '["tarefas"]' WHERE id = 'c_1'`).run();
    const before = (await ask('GET', '/clients/c_1/hub')).body.url;
    await sign((await issued()).id);
    const hub = (await ask('GET', '/clients/c_1/hub')).body;
    expect(hub.sections).toEqual(['projeto', 'tarefas', 'formularios', 'contrato']);
    expect(hub.url).toBe(before);
  });

  it('sem o PDF não dá para marcar como assinado', async () => {
    const k = await issued(undefined, false);
    expect((await sign(k.id)).status).toBe(409);
    expect(await parcels()).toEqual([]);
  });

  it('contrato avulso, sem orçamento, só muda de situação', async () => {
    const { body } = await ask('POST', '/clients/c_1/contracts', { title: 'Antigo' });
    expect((await sign(body.id)).status).toBe(200);
    expect(await all('SELECT id FROM projects')).toEqual([]);
    expect(await parcels()).toEqual([]);
  });

  it('desfazer apaga só o que está em aberto; refazer completa sem repetir projeto nem tarefas', async () => {
    const k = await issued();
    await sign(k.id);
    const [first] = await all("SELECT id FROM receivables WHERE kind = 'assinatura'");
    await ask('PATCH', `/receivables/${first.id}`, { received_on: '2027-01-09' });
    await env.DB.prepare("DELETE FROM tasks WHERE title = 'Reunião'").run();
    await ask('PATCH', `/contracts/${k.id}`, { status: 'enviado' });
    expect(await parcels()).toMatchObject([{ kind: 'assinatura', received_on: '2027-01-09' }]);
    expect((await sign(k.id)).body.started).toBe(false);
    expect(await parcels()).toHaveLength(2);
    expect(await all('SELECT id FROM projects')).toHaveLength(1);
    expect(await all("SELECT id FROM tasks WHERE title = 'Reunião'")).toEqual([]);
  });

  it('refazer funciona mesmo se o projeto foi apagado', async () => {
    const k = await issued();
    await sign(k.id);
    await ask('PATCH', `/contracts/${k.id}`, { status: 'enviado' });
    await env.DB.prepare('DELETE FROM projects').run();
    expect((await sign(k.id)).status).toBe(200);
    expect(await parcels()).toMatchObject([{ linked: 0 }, { linked: 0 }]);
  });

  it('corrigir o dia da assinatura muda o vencimento da primeira parcela em aberto', async () => {
    const k = await issued();
    await sign(k.id);
    await ask('PATCH', `/contracts/${k.id}`, { signed_on: '2027-01-12' });
    expect((await parcels())[0].due_on).toBe('2027-01-12');
  });

  it('apagar o contrato leva as parcelas em aberto e deixa o que foi recebido', async () => {
    const k = await issued();
    await sign(k.id);
    const [first] = await all("SELECT id FROM receivables WHERE kind = 'assinatura'");
    await ask('PATCH', `/receivables/${first.id}`, { received_on: '2027-01-09' });
    await ask('DELETE', `/contracts/${k.id}`);
    expect(await parcels()).toMatchObject([{ kind: 'assinatura', received_on: '2027-01-09' }]);
  });

  it('se a automação falhar, o contrato não fica como assinado e dá para tentar de novo', async () => {
    const k = await issued();
    const good = (await all("SELECT value FROM settings WHERE key = 'negocio'"))[0].value;
    await env.DB.prepare("UPDATE settings SET value = '{torto' WHERE key = 'negocio'").run();
    expect((await sign(k.id)).status).toBeGreaterThanOrEqual(400);
    expect(await all('SELECT status FROM contracts')).toEqual([{ status: 'enviado' }]);
    await env.DB.prepare("UPDATE settings SET value = ? WHERE key = 'negocio'").bind(good).run();
    expect((await sign(k.id)).body.started).toBe(true);
    expect(await parcels()).toHaveLength(2);
  });

  it('formulário apagado ou já pendente não atrapalha', async () => {
    await ask('POST', '/clients/c_1/forms', { form_id: 'f_1' });
    await sign((await issued()).id);
    expect(await all('SELECT id FROM form_assignments')).toHaveLength(1);
  });
});
