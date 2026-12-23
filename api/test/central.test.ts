import { env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { clientMarkdown } from '../src/markdown';
import { app } from '../src/app';
import { mcpHandler } from '../src/mcp';
import { CLIENT, TOKEN, call, keys, now, raw, seedClient, session } from './helpers';

const ask = async (method: string, path: string, body?: object) => {
  const r = await call(path, { method, headers: await session(), body: body && JSON.stringify(body) });
  return { status: r.status, body: (await r.json()) as any };
};

describe('texto do roteiro para o cliente', () => {
  it('mantém a formatação e tira menções internas e HTML', () => {
    expect(clientMarkdown('**Gancho** [@Ana](person:pe_1) viu [Tarefa X](task:t_1)<br>e <mark data-color="#ffd1e4">isto</mark> <u>aqui</u>')).toBe('**Gancho** @Ana viu Tarefa X\ne ==isto== aqui');
  });
  it('não engole texto com sinal de menor', () => {
    expect(clientMarkdown('IMC < 25 é o alvo, e eu <3 isso')).toBe('IMC < 25 é o alvo, e eu <3 isso');
  });
});

describe('aprovação de um post pronto', () => {
  beforeEach(seedClient);
  it('leva o texto inteiro do roteiro; o tema sem roteiro não leva nada', async () => {
    const t = now();
    await env.DB.batch([
      env.DB.prepare("INSERT INTO scripts (id, client_id, theme_id, title, body_md, caption, created_at, updated_at) VALUES ('s_1', 'c_1', 'th_1', 'R', '**Cena 1** [@Ana](person:pe_1)', 'legenda', ?, ?)").bind(t, t),
      env.DB.prepare("UPDATE approvals SET items_json = ?").bind(JSON.stringify([{ id: 'th_1', title: 'Tema 1', kind: 'post' }])),
    ]);
    const get = async () => ((await (await raw(`${CLIENT}/api/public/a/${TOKEN('d')}`)).json()) as any).items[0];
    expect(await get()).toMatchObject({ kind: 'post', script: '**Cena 1** @Ana', caption: 'legenda' });
    await env.DB.prepare('UPDATE approvals SET items_json = ?').bind(JSON.stringify([{ id: 'th_1', title: 'Tema 1', kind: 'tema' }])).run();
    expect((await get()).script).toBe('');
  });
});

describe('formulários enviados a um cliente', () => {
  beforeEach(seedClient);
  it('o portal envia, lista e retira', async () => {
    const { body } = await ask('POST', '/clients/c_1/forms', { form_id: 'f_1' });
    expect((await ask('POST', '/clients/c_1/forms', { form_id: 'f_1' })).status).toBe(409); // já está pendente
    expect((await ask('POST', '/clients/c_1/forms', { form_id: 'f_x' })).status).toBe(404);
    expect((await ask('GET', '/clients/c_1/forms')).body.assignments).toEqual([expect.objectContaining({ id: body.id, form_id: 'f_1', title: 'Briefing', answered_at: null })]);
    await ask('DELETE', `/assignments/${body.id}`);
    expect((await ask('GET', '/clients/c_1/forms')).body.assignments).toEqual([]);
  });
});

describe('central do cliente', () => {
  const hub = async (path = '', init: { method?: string; body?: object; permit?: string; token?: string } = {}) => {
    const r = await raw(`${CLIENT}/api/public/c/${init.token ?? TOKEN('a')}${path}`, {
      method: init.method, body: init.body && JSON.stringify(init.body), headers: init.permit ? { 'X-Acesso': init.permit } : {},
    });
    return { status: r.status, text: await r.clone().text(), body: (await r.json()) as any };
  };
  const SECRETS = ['ANOTACAO-INTERNA', '123456', 'fee_cents', 'TAREFA-INTERNA', 'DESCRICAO-OCULTA', 'share_token', 'report_token', 'access_code', 'r2_key', 'dono@cliente.com'];
  const ALL = ['tarefas', 'aprovar', 'posts', 'metricas', 'formularios', 'contrato', 'reuniao'];
  /** segundo cliente, com tudo que o primeiro não pode alcançar */
  const other = () => env.DB.batch([
    env.DB.prepare("INSERT INTO clients (id, name, share_token, created_at, updated_at) VALUES ('c_2', 'Outro', ?, 1, 1)").bind(TOKEN('e')),
    env.DB.prepare("INSERT INTO themes (id, client_id, title, created_at, updated_at) VALUES ('th_2', 'c_2', 'T2', 1, 1)"),
    env.DB.prepare("INSERT INTO approvals (id, client_id, token, kind, title, items_json, created_at) VALUES ('ap_2', 'c_2', ?, 'misto', 'Do outro', ?, 1)").bind(TOKEN('9'), JSON.stringify([{ id: 'th_2', title: 'T2', kind: 'tema' }])),
    env.DB.prepare("INSERT INTO form_assignments (id, form_id, client_id, sent_at) VALUES ('fa_2', 'f_1', 'c_2', 1)"),
  ]);
  const assign = () => env.DB.prepare("INSERT INTO form_assignments (id, form_id, client_id, sent_at) VALUES ('fa_1', 'f_1', 'c_1', 1)").run();
  beforeEach(async () => {
    await seedClient();
    await env.DB.prepare("UPDATE clients SET contact_email = 'dono@cliente.com' WHERE id = 'c_1'").run();
  });

  it('abre com o esqueleto: só as seções que têm conteúdo, e as pendências', async () => {
    const a = await hub();
    expect(keys(a.body)).toEqual(['brand', 'client', 'meeting', 'now', 'pending', 'project', 'sections']);
    expect(a.body.sections).toEqual(['tarefas', 'aprovar', 'posts']);
    expect(a.body.pending).toEqual({ temas: 1, posts: 0, formularios: 0 });
    expect(a.body.project).toBeNull();
    await ask('POST', '/clients/c_1/projects', { name: 'P', model: 'ars' });
    await assign();
    await env.DB.prepare("INSERT INTO contracts (id, client_id, title, status, r2_key, created_at, updated_at) VALUES ('ct_1', 'c_1', 'C', 'assinado', 'contracts/x', 1, 1)").run();
    const b = await hub();
    expect(b.body.sections).toEqual(['projeto', 'tarefas', 'aprovar', 'posts', 'formularios', 'contrato']);
    expect(b.body.pending.formularios).toBe(1);
    expect(b.body.project).toMatchObject({ name: 'P', status: 'em dia', current: 0 });
  });

  it('nenhuma seção devolve dado interno', async () => {
    await assign();
    for (const p of ['', ...ALL.map((s) => `/${s}`)]) {
      const r = await hub(p);
      expect([p, r.status]).toEqual([p, 200]);
      expect([p, SECRETS.filter((s) => r.text.includes(s))]).toEqual([p, []]);
    }
  });

  it('tarefas: só as visíveis, com o andamento', async () => {
    await env.DB.prepare("INSERT INTO checklist_items (id, task_id, text, done, position, created_at) VALUES ('i1', 't_vis', 'feito', 1, 1, 1), ('i2', 't_vis', 'falta', 0, 2, 1), ('i3', 't_priv', 'SEGREDO', 0, 1, 1)").run();
    const { body } = await hub('/tarefas');
    expect(body.tasks).toHaveLength(1);
    expect(body.tasks[0]).toMatchObject({ title: 'Tarefa visível', progress: { done: 1, total: 2, pct: 50 }, checklist: [{ text: 'feito', done: true }, { text: 'falta', done: false }] });
  });

  it('posts: calendário, perfil e o @ da conta', async () => {
    const { body } = await hub('/posts');
    expect(keys(body)).toEqual(['handle', 'now', 'profile', 'themes', 'today']);
    expect(body).toMatchObject({ handle: 'teste', themes: [{ title: 'Tema 1' }] });
  });

  it('seção desligada some do esqueleto e o endereço dela também recusa', async () => {
    expect((await ask('PATCH', '/clients/c_1/hub', { sections: ['tarefas', 'invencao'] })).status).toBe(200);
    const a = await hub();
    expect(a.body.sections).toEqual(['tarefas']);
    expect(a.body.pending).toEqual({ temas: 0, posts: 0, formularios: 0 });
    for (const s of ALL.filter((x) => x !== 'tarefas')) expect([s, (await hub(`/${s}`)).status]).toEqual([s, 404]);
    expect((await hub('/aprovar/ap_1', { method: 'POST', body: { items: { th_1: { ok: true } } } })).status).toBe(404);
    expect((await hub('/desbloquear', { method: 'POST', body: { code: '1' } })).status).toBe(404);
    expect((await hub('/reuniao', { method: 'POST', body: {} })).status).toBe(404);
  });

  it('aprova pela central, igual ao link antigo', async () => {
    const list = (await hub('/aprovar')).body.approvals;
    expect(list.map((a: any) => [a.id, a.title])).toEqual([['ap_1', 'Para aprovar']]);
    expect((await hub('/aprovar/ap_1', { method: 'POST', body: { items: { th_1: { ok: true, note: 'ótimo' } } } })).status).toBe(200);
    expect(await env.DB.prepare("SELECT client_ok, client_note, status FROM themes WHERE id = 'th_1'").first()).toEqual({ client_ok: 1, client_note: 'ótimo', status: 'aprovado' });
    expect((await hub()).body.pending.temas).toBe(0);
  });

  it('um link não alcança nada de outro cliente', async () => {
    await other();
    expect((await hub('/aprovar/ap_2', { method: 'POST', body: { items: { th_2: { ok: true } } } })).status).toBe(404);
    expect((await hub('/formularios/fa_2', { method: 'POST', body: { answers: { q1: 'x' } } })).status).toBe(404);
    expect((await hub('/aprovar')).text).not.toContain('Do outro');
    expect(await env.DB.prepare("SELECT client_ok FROM themes WHERE id = 'th_2'").first()).toEqual({ client_ok: null });
  });

  it('formulário: responde uma vez, mesmo com dois envios juntos; apagar a resposta reabre', async () => {
    await assign();
    const f = (await hub('/formularios')).body;
    expect(f.pending).toEqual([expect.objectContaining({ id: 'fa_1', title: 'Briefing', fields: [expect.objectContaining({ id: 'q1' })] })]);
    expect((await hub('/formularios/fa_1', { method: 'POST', body: { answers: {} } })).status).toBe(400);
    const send = () => hub('/formularios/fa_1', { method: 'POST', body: { answers: { q1: 'Ana' } } });
    expect((await Promise.all([send(), send()])).map((r) => r.status).sort()).toEqual([200, 409]);
    const saved = (await env.DB.prepare('SELECT id, client_id FROM form_responses').all<any>()).results;
    expect(saved).toEqual([{ id: expect.any(String), client_id: 'c_1' }]);
    expect((await hub('/formularios')).body).toMatchObject({ pending: [], answered: [{ title: 'Briefing', answers: [{ label: 'Nome', value: 'Ana' }] }] });
    await ask('DELETE', `/responses/${saved[0].id}`);
    expect((await hub('/formularios')).body.pending).toHaveLength(1);
  });

  it('contrato: trancado sem o código; abre com ele e só o deste cliente', async () => {
    await env.DB.prepare("INSERT INTO contracts (id, client_id, title, status, r2_key, created_at, updated_at) VALUES ('ct_1', 'c_1', 'TITULO-DO-CONTRATO', 'assinado', 'contracts/x', 1, 1)").run();
    const { code } = (await ask('POST', '/clients/c_1/access-code')).body;
    const shut = await hub('/contrato');
    expect(shut.body).toEqual({ locked: true });
    expect((await hub('/contrato', { permit: '9999999999.falsa' })).body).toEqual({ locked: true });
    expect((await hub('/desbloquear', { method: 'POST', body: { code: 'abc' } })).status).toBe(403);
    const { permit } = (await hub('/desbloquear', { method: 'POST', body: { code } })).body;
    const open = await hub('/contrato', { permit });
    expect(open.body.locked).toBe(false);
    expect(open.body.contracts[0]).toMatchObject({ title: 'TITULO-DO-CONTRATO', status: 'assinado' });
    await other();
    expect((await hub('/contrato', { permit, token: TOKEN('e') })).body).toEqual({ locked: true });
  });

  it('cliente com muita coisa não estoura as 50 consultas por acesso do plano grátis', async () => {
    for (let i = 0; i < 30; i++) {
      await env.DB.batch([
        env.DB.prepare("INSERT INTO tasks (id, title, client_id, client_visible, created_at, updated_at) VALUES (?, 'T', 'c_1', 1, 1, 1)").bind(`t_${i}`),
        env.DB.prepare("INSERT INTO approvals (id, client_id, token, kind, title, items_json, created_at) VALUES (?, 'c_1', ?, 'misto', 'A', ?, 1)").bind(`ap_x${i}`, String(i).padStart(40, '0'), JSON.stringify([{ id: 'th_1', title: 'T', kind: 'tema' }])),
      ]);
    }
    const ctx = { waitUntil: () => {}, passThroughOnException: () => {} } as unknown as ExecutionContext;
    for (const p of ['', '/tarefas', '/aprovar']) {
      let n = 0;
      const DB = { prepare: (q: string) => (n++, env.DB.prepare(q)), batch: (b: D1PreparedStatement[]) => env.DB.batch(b) } as unknown as D1Database;
      const r = await app.fetch(new Request(`${CLIENT}/public/c/${TOKEN('a')}${p}`), { ...env, DB }, ctx);
      expect([p, r.status, n < 45]).toEqual([p, 200, true]);
    }
  });

  it('link errado ou cliente arquivado: 404 em tudo', async () => {
    expect((await hub('/tarefas', { token: TOKEN('f') })).status).toBe(404);
    expect((await hub('/tarefas', { token: 'curto' })).status).toBe(404);
    await env.DB.prepare('UPDATE clients SET archived = 1').run();
    for (const p of ['', '/tarefas', '/contrato']) expect((await hub(p)).status).toBe(404);
  });

  it('o portal vê o resumo e ajusta a central', async () => {
    await assign();
    const o = (await ask('GET', '/clients/c_1/overview')).body;
    expect(o).toMatchObject({ project: null, pending: { temas: 1, posts: 0, formularios: 1 }, meetings: [], url: `${CLIENT}/c/${TOKEN('a')}` });
    await ask('PATCH', '/clients/c_1/hub', { contact_phone: '41 9', contact_email: 'novo@cliente.com' });
    expect((await ask('GET', '/clients/c_1/hub')).body).toMatchObject({ contact_email: 'novo@cliente.com', contact_phone: '41 9', has_code: false, sections: expect.arrayContaining(['projeto', 'reuniao']) });
  });
});

describe('conector do Claude: ferramentas da fase 1', () => {
  beforeEach(seedClient);
  const tool = async (name: string, args: object = {}) => {
    const ctx = { waitUntil: () => {}, passThroughOnException: () => {} } as unknown as ExecutionContext;
    const r = await mcpHandler.fetch(new Request('https://pyle.teste/mcp', { method: 'POST', body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }) }), env, ctx);
    return ((await r.json()) as any).result;
  };
  it('ler_projeto mostra etapas e situação', async () => {
    await ask('POST', '/clients/c_1/projects', { name: 'Branding', model: 'ars' });
    const r = await tool('ler_projeto', { cliente_id: 'c_1' });
    expect(r.structuredContent.itens[0]).toMatchObject({ projeto: 'Branding', situacao: 'em dia', etapa_atual: 'Diagnóstico' });
  });
  it('listar_reservas mostra as próximas reuniões, sem o link de gerenciar', async () => {
    const t = now();
    await env.DB.prepare("INSERT INTO bookings (id, client_id, name, email, start_at, end_at, token, created_at, updated_at) VALUES ('re_1', 'c_1', 'Ana', 'ana@exemplo.com', ?, ?, ?, 1, 1)").bind(t + 86400, t + 88200, TOKEN('7')).run();
    const r = await tool('listar_reservas');
    expect(r.structuredContent.itens[0]).toMatchObject({ nome: 'Ana', cliente: 'Cliente Teste' });
    expect(JSON.stringify(r)).not.toContain(TOKEN('7'));
  });
});
