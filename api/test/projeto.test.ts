import { env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { currentProject, projectStatus } from '../src/projects';
import { call, keys, seedClient, session } from './helpers';

const st = (start_on: string | null, end_on: string | null, done_on: string | null = null) => ({ start_on, end_on, done_on });

describe('situação do projeto', () => {
  const plan = (d1: string | null) => [st('2027-01-04', '2027-01-08', d1), st('2027-01-11', '2027-01-15'), st('2027-01-18', '2027-01-22')];

  it('em dia: dentro do prazo da etapa atual, inclusive no último dia', () => {
    expect(projectStatus(plan(null), '2027-01-06')).toEqual({ status: 'em dia', current: 0 });
    expect(projectStatus(plan(null), '2027-01-08')).toEqual({ status: 'em dia', current: 0 });
  });
  it('atrasado: passou do fim previsto da etapa atual', () => {
    expect(projectStatus(plan(null), '2027-01-09')).toEqual({ status: 'atrasado', current: 0 });
  });
  it('adiantado: a etapa atual começou antes do previsto', () => {
    expect(projectStatus(plan('2027-01-06'), '2027-01-07')).toEqual({ status: 'adiantado', current: 1 });
  });
  it('terminar a etapa no dia previsto é "em dia", não "adiantado"', () => {
    expect(projectStatus(plan('2027-01-08'), '2027-01-08')).toEqual({ status: 'em dia', current: 1 });
  });
  it('começou antes, mas já passou do fim previsto: atrasado', () => {
    expect(projectStatus(plan('2027-01-06'), '2027-01-20')).toEqual({ status: 'atrasado', current: 1 });
  });
  it('sem datas fica em dia; sem etapas não há etapa atual; tudo feito é concluído', () => {
    expect(projectStatus([st(null, null), st(null, null)], '2027-01-09')).toEqual({ status: 'em dia', current: 0 });
    expect(projectStatus([], '2027-01-09')).toEqual({ status: 'em dia', current: -1 });
    expect(projectStatus([st('2027-01-04', '2027-01-08', '2027-01-20')], '2027-02-09')).toEqual({ status: 'concluido', current: 1 });
  });
});

describe('cadastro do projeto', () => {
  beforeEach(seedClient);
  const ask = async (method: string, path: string, body?: object) => {
    const r = await call(path, { method, headers: await session(), body: body && JSON.stringify(body) });
    return { status: r.status, body: (await r.json()) as any };
  };

  it('nasce com as etapas do modelo da Ars', async () => {
    const { body } = await ask('POST', '/clients/c_1/projects', { name: 'Branding', model: 'ars', start_on: '2027-01-04', end_on: '2027-03-01' });
    const list = (await ask('GET', '/clients/c_1/projects')).body;
    expect(list.projects).toHaveLength(1);
    expect(list.projects[0]).toMatchObject({ id: body.id, name: 'Branding', start_on: '2027-01-04', end_on: '2027-03-01', status: 'em dia', current: 0 });
    expect(list.projects[0].stages.map((s: any) => s.name)).toEqual(['Diagnóstico', 'Branding 101', 'Produção', 'Aprovação', 'Lançamento']);
    expect(list.models.map((m: any) => m.id)).toContain('ars');
  });

  it('edita, reordena, conclui e apaga etapas', async () => {
    const { body } = await ask('POST', '/clients/c_1/projects', { name: 'P', model: 'vazio' });
    const a = (await ask('POST', `/projects/${body.id}/stages`, { name: 'Um' })).body.id;
    const b = (await ask('POST', `/projects/${body.id}/stages`, { name: 'Dois' })).body.id;
    await ask('PATCH', `/stages/${b}`, { position: 0, start_on: '2027-01-04', end_on: '2027-01-08', note: 'nota', done_on: '2027-01-07' });
    const p = (await ask('GET', '/clients/c_1/projects')).body.projects[0];
    expect(p.stages.map((s: any) => s.id)).toEqual([b, a]);
    expect(p.stages[0]).toMatchObject({ start_on: '2027-01-04', end_on: '2027-01-08', done_on: '2027-01-07', note: 'nota' });
    expect(p.current).toBe(1);
    await ask('DELETE', `/stages/${b}`);
    expect((await ask('GET', '/clients/c_1/projects')).body.projects[0].stages).toHaveLength(1);
  });

  it('recusa nome vazio, data torta, fim antes do início e cliente que não existe', async () => {
    expect((await ask('POST', '/clients/c_1/projects', { name: ' ' })).status).toBe(400);
    expect((await ask('POST', '/clients/c_9/projects', { name: 'P' })).status).toBe(404);
    const { body } = await ask('POST', '/clients/c_1/projects', { name: 'P', model: 'ars' });
    const s = (await ask('GET', '/clients/c_1/projects')).body.projects[0].stages[0].id;
    expect((await ask('PATCH', `/stages/${s}`, { start_on: '31/01/2027' })).status).toBe(400);
    expect((await ask('PATCH', `/stages/${s}`, { start_on: '2027-02-31' })).status).toBe(400);
    expect((await ask('PATCH', `/stages/${s}`, { start_on: '2027-01-10', end_on: '2027-01-09' })).status).toBe(400);
    expect((await ask('PATCH', `/projects/${body.id}`, { end_on: 'x' })).status).toBe(400);
  });

  it('o cliente vê só o projeto ativo mais recente, sem ids internos', async () => {
    expect(await currentProject(env, 'c_1')).toBeNull();
    const old = (await ask('POST', '/clients/c_1/projects', { name: 'Antigo', model: 'ars' })).body.id;
    await ask('POST', '/clients/c_1/projects', { name: 'Novo', model: 'ars' });
    const p = (await currentProject(env, 'c_1'))!;
    expect(p.name).toBe('Novo');
    expect(keys(p)).toEqual(['current', 'end_on', 'name', 'stages', 'start_on', 'status']);
    expect(keys(p.stages[0])).toEqual(['done_on', 'end_on', 'name', 'note', 'start_on']);
    await env.DB.prepare('UPDATE projects SET archived = 1 WHERE id != ?').bind(old).run();
    expect((await currentProject(env, 'c_1'))!.name).toBe('Antigo');
  });

  it('o perfil do cliente no portal não devolve o código de acesso guardado', async () => {
    await env.DB.prepare("UPDATE clients SET access_code_hash = 'HASH-DO-CODIGO'").run();
    const r = await call('/clients/c_1', { headers: await session() });
    expect(await r.text()).not.toContain('HASH-DO-CODIGO');
  });
});
