import { applyD1Migrations, env } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { duesBetween, monthItems, split } from '../src/finance';
import { call, seedClient, session } from './helpers';

const at = (iso: string) => vi.useFakeTimers({ now: new Date(iso), toFake: ['Date'] });
const ask = async (method: string, path: string, body?: object) => {
  const r = await call(path, { method, headers: await session(), body: body && JSON.stringify(body) });
  return { status: r.status, body: (await r.json()) as any };
};
const S = (iso: string) => Date.parse(iso) / 1000;
const add = (r: Record<string, unknown>) => {
  const row = { id: 'rc_x', client_id: 'c_1', kind: 'avulso', description: 'Avulso', amount_cents: 1000, created_at: 0, updated_at: 0, ...r };
  return env.DB.prepare(`INSERT INTO receivables (${Object.keys(row).join(', ')}) VALUES (${Object.keys(row).map(() => '?').join(', ')})`).bind(...Object.values(row)).run();
};
/** Projeto com a última etapa em aberto ou concluída */
const project = async (end_on: string | null, done_on: string | null) => {
  await env.DB.batch([
    env.DB.prepare("INSERT INTO projects (id, client_id, name, end_on, created_at, updated_at) VALUES ('pj_1', 'c_1', 'Marca', ?, 0, 0)").bind(end_on),
    env.DB.prepare("INSERT INTO project_stages (id, project_id, name, position, done_on) VALUES ('et_1', 'pj_1', 'Início', 1, '2027-01-10')"),
    env.DB.prepare("INSERT INTO project_stages (id, project_id, name, position, done_on) VALUES ('et_2', 'pj_1', 'Entrega', 2, ?)").bind(done_on),
  ]);
  await add({ kind: 'entrega', project_id: 'pj_1', description: 'Segunda parcela', amount_cents: 5000 });
};

describe('valores a receber', () => {
  beforeEach(async () => {
    await seedClient();
    // valor mensal de R$ 1.234,56 no dia 10, cliente desde novembro de 2026
    await env.DB.prepare('UPDATE clients SET created_at = ?').bind(S('2026-11-05T12:00:00Z')).run();
    at('2027-02-15T15:00:00Z');
  });
  afterEach(() => vi.useRealTimers());

  it('divide em duas parcelas sem perder centavo', () => {
    expect(split(1000)).toEqual([500, 500]);
    expect(split(1001)).toEqual([501, 500]);
    expect(split(0)).toEqual([0, 0]);
  });

  it('mostra a mensalidade do mês com a situação, e nada antes do cadastro', async () => {
    expect(await monthItems(env, 2027, 2)).toMatchObject([{ client_id: 'c_1', client: 'Cliente Teste', kind: 'mensal', month: '2027-02', amount_cents: 123456, due_on: '2027-02-10', status: 'atrasado', received_on: null }]);
    expect(await monthItems(env, 2027, 3)).toMatchObject([{ status: 'a vencer' }]);
    expect(await monthItems(env, 2026, 10)).toEqual([]);
    at('2027-02-10T15:00:00Z');
    expect(await monthItems(env, 2027, 2)).toMatchObject([{ status: 'hoje' }]);
  });

  it('vencimento no dia 31 cai no último dia dos meses curtos', async () => {
    await env.DB.prepare('UPDATE clients SET due_day = 31').run();
    expect(await monthItems(env, 2027, 2)).toMatchObject([{ due_on: '2027-02-28' }]);
  });

  it('marcar e desmarcar a mensalidade', async () => {
    expect((await ask('PUT', '/clients/c_1/payments/2027-02', { amount_cents: 100000 })).status).toBe(200);
    await env.DB.prepare('UPDATE clients SET fee_cents = 200000').run();
    // o que já foi pago fica como foi, mesmo que o valor mensal mude
    expect(await monthItems(env, 2027, 2)).toMatchObject([{ status: 'pago', amount_cents: 123456, received_cents: 100000, received_on: '2027-02-15' }]);
    await ask('DELETE', '/clients/c_1/payments/2027-02');
    expect(await monthItems(env, 2027, 2)).toMatchObject([{ status: 'atrasado', amount_cents: 200000 }]);
    expect((await ask('PUT', '/clients/c_1/payments/2027-13', {})).status).toBe(400);
  });

  it('mensalidade e parcela no mesmo mês aparecem as duas e somam', async () => {
    await add({ due_on: '2027-02-20', amount_cents: 5000 });
    const { body } = await ask('GET', '/finance?month=2027-02');
    expect(body.items).toHaveLength(2);
    expect(body.totals).toEqual({ expected: 128456, received: 0, pending: 128456, late: 123456, late_count: 1 });
  });

  it('recebido a menos conta o que entrou, e o total esperado não muda', async () => {
    await add({ due_on: '2027-02-01', amount_cents: 5000, received_on: '2027-02-02', received_cents: 4000 });
    const { body } = await ask('GET', '/finance?month=2027-02');
    expect(body.totals).toMatchObject({ expected: 128456, received: 4000, pending: 123456 });
  });

  it('parcela de entrega é só previsão até o projeto terminar, mesmo com a data vencida', async () => {
    await project('2027-02-01', null);
    const [d] = (await duesBetween(env, S('2027-02-01T00:00:00-03:00'), S('2027-02-09T00:00:00-03:00')));
    expect(d).toMatchObject({ kind: 'entrega', status: 'previsto', late: false, expected: true, amount_cents: 5000 });
  });

  it('parcela de entrega vence no dia em que a última etapa termina', async () => {
    await project('2027-03-01', '2027-02-12');
    const items = await monthItems(env, 2027, 2);
    expect(items.find((i) => i.kind === 'entrega')).toMatchObject({ due_on: '2027-02-12', status: 'atrasado' });
    expect((await monthItems(env, 2027, 3)).some((i) => i.kind === 'entrega')).toBe(false);
  });

  it('parcela sem data nenhuma não some: fica numa lista à parte', async () => {
    await project(null, null);
    const { body } = await ask('GET', '/finance?month=2027-02');
    expect(body.undated).toMatchObject([{ kind: 'entrega', due_on: null, status: 'sem data' }]);
  });

  it('cliente arquivado não entra no mês nem na agenda', async () => {
    await add({ due_on: '2027-02-20' });
    await env.DB.prepare('UPDATE clients SET archived = 1').run();
    expect(await monthItems(env, 2027, 2)).toEqual([]);
  });

  it('a agenda recebe vencimentos dentro do intervalo, na ordem', async () => {
    await add({ due_on: '2027-02-05' });
    const d = await duesBetween(env, S('2027-01-20T00:00:00-03:00'), S('2027-03-11T00:00:00-03:00'));
    expect(d.map((x) => [x.kind, x.late])).toEqual([['avulso', true], ['mensal', true], ['mensal', false]]);
    expect(d[0].at).toBe(S('2027-02-05T00:00:00-03:00'));
    expect(new Set(d.map((x) => x.id)).size).toBe(3);
  });

  it('o widget não mostra previsão que já passou nem o que foi pago', async () => {
    await project('2027-02-01', null);
    for (const m of ['2027-01', '2027-02']) await ask('PUT', `/clients/c_1/payments/${m}`, {});
    const { url } = (await ask('POST', '/widget/token')).body;
    const token = new URL(url).searchParams.toString();
    const r = await call(`/widget?${token}&eventos=0`);
    const agenda = ((await r.json()) as any).agenda as { step?: string; title: string }[];
    expect(agenda.filter((x) => /^venc/.test(x.step ?? ''))).toEqual([]);
  });

  it('avulso: criar, corrigir, receber, desfazer e apagar', async () => {
    const { body } = await ask('POST', '/clients/c_1/receivables', { description: 'Ensaio', due_on: '2027-02-20', amount_cents: 30000 });
    await ask('PATCH', `/receivables/${body.id}`, { received_on: '2027-02-18' });
    const list = async () => (await ask('GET', '/clients/c_1/receivables')).body.items.filter((i: any) => i.kind === 'avulso');
    expect(await list()).toMatchObject([{ status: 'pago', received_cents: 30000, received_on: '2027-02-18' }]);
    await ask('PATCH', `/receivables/${body.id}`, { received_on: null });
    expect(await list()).toMatchObject([{ status: 'a vencer', received_cents: null }]);
    await ask('DELETE', `/receivables/${body.id}`);
    expect(await list()).toEqual([]);
  });

  it('recusa valor zerado, data torta e cliente que não existe', async () => {
    expect((await ask('POST', '/clients/c_1/receivables', { description: 'x', due_on: '2027-02-30', amount_cents: 1 })).status).toBe(400);
    expect((await ask('POST', '/clients/c_1/receivables', { description: 'x', due_on: '2027-02-20', amount_cents: 0 })).status).toBe(400);
    expect((await ask('POST', '/clients/nada/receivables', { description: 'x', due_on: '2027-02-20', amount_cents: 1 })).status).toBe(404);
  });
});

it('a migração leva os pagamentos marcados antes, com o dia certo', async () => {
  const i = env.TEST_MIGRATIONS.findIndex((m) => m.name.startsWith('0018'));
  await applyD1Migrations(env.OLD_DB, env.TEST_MIGRATIONS.slice(0, i));
  await env.OLD_DB.batch([
    env.OLD_DB.prepare("INSERT INTO clients (id, name, fee_cents, due_day, created_at, updated_at) VALUES ('a', 'A', 1000, 31, 0, 0), ('b', 'B', NULL, NULL, 0, 0)"),
    // 1h da manhã em UTC ainda é o dia anterior em Brasília
    env.OLD_DB.prepare("INSERT INTO payments (client_id, month, amount_cents, paid_at) VALUES ('a', '2027-02', 900, ?), ('b', '2027-01', 500, ?)").bind(S('2027-02-10T01:00:00Z'), S('2027-01-10T12:00:00Z')),
  ]);
  await applyD1Migrations(env.OLD_DB, env.TEST_MIGRATIONS);
  const rows = (await env.OLD_DB.prepare('SELECT client_id, kind, month, due_on, amount_cents, received_cents, received_on FROM receivables ORDER BY client_id').all()).results;
  expect(rows).toEqual([
    { client_id: 'a', kind: 'mensal', month: '2027-02', due_on: '2027-02-28', amount_cents: 900, received_cents: 900, received_on: '2027-02-09' },
    { client_id: 'b', kind: 'mensal', month: '2027-01', due_on: '2027-01-31', amount_cents: 500, received_cents: 500, received_on: '2027-01-10' },
  ]);
  expect((await env.OLD_DB.prepare('SELECT COUNT(*) AS n FROM payments').first<{ n: number }>())!.n).toBe(2);
});
