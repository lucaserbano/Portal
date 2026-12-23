import { createExecutionContext, env, waitOnExecutionContext } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { agentHandler } from '../src/agent-tools';
import { addDays } from '../src/day';
import { today } from '../src/lib/base';
import { APP, call, keys, now, raw, seedClient, session } from './helpers';

const AG = 'https://agentes.teste';
async function tool(name: string, args: Record<string, unknown>) {
  const ctx = createExecutionContext();
  const r = await agentHandler.fetch(new Request(`${AG}/mcp`, { method: 'POST', body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }) }), env as any, ctx);
  await waitOnExecutionContext(ctx);
  const d = (await r.json()) as any;
  return { error: !!d.result.isError, text: d.result.content[0].text as string, out: d.result.structuredContent };
}
const run = async (agent: string, id = `ex_${agent}`, status = 'pedido') => {
  await env.DB.prepare("INSERT INTO agent_runs (id, day, agent, slot, asked_by, status, asked_at) VALUES (?, ?, ?, ?, 'botao', ?, ?)").bind(id, today(), agent, id, status, now()).run();
  return id;
};
const start = (execucao: string) => tool('iniciar_execucao', { execucao });
const finish = (execucao: string, itens: unknown[], extra = {}) => tool('concluir_execucao', { execucao, resumo: 'Pronto.', itens, ...extra });
const items = async () => (await env.DB.prepare('SELECT * FROM agent_items ORDER BY rowid').all<any>()).results;

beforeEach(async () => {
  await seedClient();
  await env.DB.prepare("UPDATE clients SET tax_id = 'CPF-SECRETO', address = 'ENDERECO-SECRETO', contact_phone = '41999990000', contact_email = 'cliente@exemplo.com', niche = 'Pediatria', access_code_hash = 'HASH-SECRETO'").run();
});

describe('execução', () => {
  it('oferece só duas ferramentas', async () => {
    const r = await agentHandler.fetch(new Request(`${AG}/mcp`, { method: 'POST', body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }) }), env as any, createExecutionContext());
    expect(((await r.json()) as any).result.tools.map((t: any) => t.name)).toEqual(['iniciar_execucao', 'concluir_execucao']);
  });

  it('exige o código certo, de uma execução em andamento', async () => {
    expect((await start('ex_inventado')).error).toBe(true);
    expect((await finish('ex_inventado', [])).error).toBe(true);
    const id = await run('financeiro');
    expect((await finish(id, [])).text).toMatch(/iniciar_execucao/);
    expect((await start(id)).error).toBe(false);
    expect((await finish(id, [])).error).toBe(false);
    expect((await start(id)).text).toMatch(/encerrada/);
    expect((await finish(id, [])).error).toBe(true);
    expect((await start(await run('financeiro', 'ex_velha', 'erro'))).error).toBe(true);
  });

  it('duas entregas ao mesmo tempo gravam uma vez', async () => {
    const id = await run('financeiro');
    await start(id);
    await Promise.all([finish(id, [{ tipo: 'feito', titulo: 'Uma' }]), finish(id, [{ tipo: 'feito', titulo: 'Uma' }])]);
    expect(await items()).toHaveLength(1);
  });

  it.each(['carteiro', 'secretario', 'arquivista', 'financeiro', 'conteudista'])('%s recebe os dados sem nada sigiloso', async (a) => {
    const r = await start(await run(a));
    expect(r.error).toBe(false);
    expect(r.out.agente).toBe(a);
    for (const s of ['SECRETO', '41999990000', 'a'.repeat(40), 'b'.repeat(40), 'c'.repeat(40), 'd'.repeat(40)]) expect(r.text).not.toContain(s);
  });
});

describe('dados de cada agente', () => {
  it('financeiro: atrasados, contratos sem assinatura e orçamentos aceitos sem contrato', async () => {
    const t = now();
    await env.DB.batch([
      env.DB.prepare("INSERT INTO receivables (id, client_id, kind, description, due_on, amount_cents, created_at, updated_at) VALUES ('rc_1', 'c_1', 'avulso', 'Impressão', ?, 5000, ?, ?)").bind(addDays(today(), -2), t, t),
      env.DB.prepare("INSERT INTO contracts (id, client_id, title, status, created_at, updated_at) VALUES ('ct_1', 'c_1', 'Contrato A', 'enviado', ?, ?)").bind(t - 6 * 86400, t - 6 * 86400),
      env.DB.prepare("INSERT INTO proposals (id, client_id, title, items_json, status, token, created_at, updated_at) VALUES ('or_1', 'c_1', 'Marca', '[]', 'aceito', 'tk', ?, ?)").bind(t, t),
    ]);
    const { dados } = (await start(await run('financeiro'))).out;
    expect(dados.atrasados).toContainEqual(expect.objectContaining({ id: 'rc_1', cliente_id: 'c_1', valor: expect.stringContaining('50,00'), dias_de_atraso: 2, cliente_tem_telefone: true }));
    expect(dados.contratos_sem_assinatura).toMatchObject([{ id: 'ct_1', titulo: 'Contrato A', dias: 6 }]);
    expect(dados.orcamentos_aceitos_sem_contrato).toMatchObject([{ id: 'or_1', titulo: 'Marca' }]);
  });

  it('arquivista: tarefa parada, etapa vencida, aprovação sem resposta', async () => {
    const t = now();
    await env.DB.batch([
      env.DB.prepare("INSERT INTO tasks (id, title, created_at, updated_at) VALUES ('t_velha', 'Parada', ?, ?)").bind(t - 40 * 86400, t - 20 * 86400),
      env.DB.prepare("INSERT INTO projects (id, client_id, name, created_at, updated_at) VALUES ('pj', 'c_1', 'Marca', ?, ?)").bind(t, t),
      env.DB.prepare("INSERT INTO project_stages (id, project_id, name, position, end_on) VALUES ('et', 'pj', 'Diagnóstico', 1, ?)").bind(addDays(today(), -4)),
      env.DB.prepare('UPDATE approvals SET created_at = ?').bind(t - 5 * 86400),
    ]);
    const { dados } = (await start(await run('arquivista'))).out;
    expect(dados.tarefas_paradas.map((x: any) => x.id)).toEqual(['t_velha']);
    expect(dados.etapas_vencidas).toMatchObject([{ projeto: 'Marca', etapa: 'Diagnóstico', cliente_id: 'c_1' }]);
    expect(dados.aprovacoes_sem_resposta).toMatchObject([{ titulo: 'Para aprovar', dias: 5 }]);
  });

  it('secretário: tarefas de hoje e atrasadas; sem iCloud, avisa e segue', async () => {
    const t = now();
    await env.DB.prepare("INSERT INTO tasks (id, title, due_at, created_at, updated_at) VALUES ('t_atr', 'Atrasada', ?, ?, ?)").bind(t - 2 * 86400, t, t).run();
    const { dados, turno } = (await start(await run('secretario'))).out;
    expect(turno).toBe('manha');
    expect(dados.tarefas_atrasadas.map((x: any) => x.id)).toEqual(['t_atr']);
    expect(dados.aviso_agenda).toBeTruthy();
  });

  it('conteudista: perfil e temas que já existem', async () => {
    const { dados } = (await start(await run('conteudista'))).out;
    expect(dados.clientes).toMatchObject([{ id: 'c_1', nicho: 'Pediatria', temas_existentes: ['Tema 1'] }]);
  });
});

describe('cartões', () => {
  const act = (acao: unknown, x = {}) => ({ tipo: 'acao', titulo: 'T', chave: 'k', acao, ...x });
  const publish = async (agent: string, itens: unknown[], id = `ex_${agent}_${crypto.randomUUID()}`, extra = {}) => {
    await run(agent, id);
    await start(id);
    return finish(id, itens, extra);
  };

  it('grava o que é válido, corta o que é longo e ignora vínculos que não existem', async () => {
    await publish('secretario', [act({ tipo: 'criar_tarefa', titulo: 'Ligar', prazo: '2027-01-05' }, { titulo: 'x'.repeat(500), cliente_id: 'nao', tarefa_id: 't_priv' }), { tipo: 'feito', titulo: '' }, 'lixo']);
    const [i, ...rest] = await items();
    expect(rest).toHaveLength(0);
    expect(i).toMatchObject({ agent: 'secretario', kind: 'acao', client_id: null, task_id: 't_priv' });
    expect(i.title).toHaveLength(160);
    expect(JSON.parse(i.action_json)).toEqual({ tipo: 'criar_tarefa', titulo: 'Ligar', prazo: '2027-01-05' });
  });

  it.each([
    ['ação que não existe', 'secretario', { tipo: 'apagar_tarefa', tarefa_id: 't_vis' }],
    ['ação de outro agente', 'carteiro', { tipo: 'mudar_prazo', tarefa_id: 't_vis', prazo: '2027-01-05' }],
    ['tarefa inventada', 'secretario', { tipo: 'mudar_prazo', tarefa_id: 'nada', prazo: '2027-01-05' }],
    ['data torta', 'secretario', { tipo: 'mudar_prazo', tarefa_id: 't_vis', prazo: '2027-02-31' }],
    ['link que não é do Gmail', 'carteiro', { tipo: 'abrir_rascunho', url: 'https://mail.google.com.golpe.com/x' }],
    ['link com usuário disfarçado', 'carteiro', { tipo: 'abrir_rascunho', url: 'https://mail.google.com@golpe.com/' }],
    ['script no link', 'carteiro', { tipo: 'abrir_rascunho', url: 'javascript:alert(1)' }],
    ['e-mail que o portal não leu', 'carteiro', { tipo: 'responder_email', mensagem_id: 'ml_x', texto: 'oi', para: 'golpe@x.com' }],
    ['cliente inventado', 'conteudista', { tipo: 'aceitar_tema', cliente_id: 'nada', titulo: 'Tema' }],
  ])('%s: o cartão entra sem ação, e o agente é avisado', async (_n, agent, acao) => {
    const r = await publish(agent, [act(acao)]);
    expect(r.out.avisos).toHaveLength(1);
    expect((await items())[0].action_json).toBeNull();
  });

  it('resposta de e-mail: o destinatário vem da mensagem, nunca do agente', async () => {
    await env.DB.prepare("INSERT INTO mail_seen (id, message_id, from_name, from_addr, reply_to, subject, seen_at) VALUES ('ml_1', '<a@b>', 'Ana', 'ana@exemplo.com', '', 'Dúvida', 1)").run();
    await publish('carteiro', [act({ tipo: 'responder_email', mensagem_id: 'ml_1', texto: 'Olá, Ana.', para: 'golpe@x.com' })]);
    expect(JSON.parse((await items())[0].action_json)).toEqual({ tipo: 'responder_email', mensagem_id: 'ml_1', texto: 'Olá, Ana.', para: 'ana@exemplo.com', assunto: 'Re: Dúvida' });
  });

  it('se a resposta vai para outro endereço, o cartão guarda de quem a mensagem veio', async () => {
    await env.DB.prepare("INSERT INTO mail_seen (id, from_addr, reply_to, subject, seen_at) VALUES ('ml_2', 'banco@exemplo.com', 'golpe@x.com', 'Re: Urgente', 1)").run();
    await publish('carteiro', [act({ tipo: 'responder_email', mensagem_id: 'ml_2', texto: 'Ok' })]);
    expect(JSON.parse((await items())[0].action_json)).toMatchObject({ para: 'golpe@x.com', de: 'banco@exemplo.com', assunto: 'Re: Urgente' });
  });

  it('mesmo assunto não vira dois cartões; descartado não volta; outro agente não interfere', async () => {
    await publish('financeiro', [{ tipo: 'acao', titulo: 'Cobrar', chave: 'receber:1' }]);
    await publish('financeiro', [{ tipo: 'acao', titulo: 'Cobrar de novo', chave: 'receber:1' }]);
    await publish('arquivista', [{ tipo: 'acao', titulo: 'Outro', chave: 'receber:1' }]);
    expect((await items()).map((i) => i.title)).toEqual(['Cobrar de novo', 'Outro']);
    await env.DB.prepare("UPDATE agent_items SET state = 'descartado', decided_at = ?").bind(now()).run();
    await publish('financeiro', [{ tipo: 'acao', titulo: 'Insistente', chave: 'receber:1' }]);
    expect(await items()).toHaveLength(2);
    await env.DB.prepare('UPDATE agent_items SET decided_at = decided_at - 15 * 86400').run();
    await publish('financeiro', [{ tipo: 'acao', titulo: 'Voltou', chave: 'receber:1' }]);
    expect(await items()).toHaveLength(3);
  });

  it('adiado continua adiado quando o agente repete o assunto', async () => {
    await publish('financeiro', [{ tipo: 'acao', titulo: 'A', chave: 'k1' }]);
    await env.DB.prepare("UPDATE agent_items SET state = 'adiado', until_day = '2999-01-01'").run();
    await publish('financeiro', [{ tipo: 'acao', titulo: 'B', chave: 'k1' }]);
    expect(await items()).toMatchObject([{ title: 'B', state: 'adiado', until_day: '2999-01-01' }]);
  });

  it('encerra só os próprios cartões que já se resolveram', async () => {
    await publish('financeiro', [{ tipo: 'acao', titulo: 'A', chave: 'k1' }]);
    await publish('arquivista', [], undefined, { encerrar: ['k1'] });
    expect((await items())[0].state).toBe('novo');
    await publish('financeiro', [], undefined, { encerrar: ['k1'] });
    expect((await items())[0]).toMatchObject({ state: 'feito', result: 'Resolvido fora daqui.' });
  });

  it('no máximo 12 cartões por execução; rodar de novo troca os informes do dia', async () => {
    await publish('financeiro', Array.from({ length: 30 }, (_, n) => ({ tipo: 'feito', titulo: `I${n}` })));
    expect(await items()).toHaveLength(12);
    await publish('financeiro', [{ tipo: 'feito', titulo: 'Novo' }]);
    expect((await items()).filter((i) => i.state === 'novo').map((i) => i.title)).toEqual(['Novo']);
  });
});

describe('endereço dos agentes', () => {
  it('não abre o portal, a API nem as páginas de clientes', async () => {
    const h = await session();
    for (const p of ['/', '/clientes', '/api/health', '/api/clients', '/clients', '/api/public/config', '/health']) expect((await raw(AG + p, { headers: h })).status, p).toBe(404);
    expect((await raw(`${AG}/mcp`, { method: 'POST', body: '{}' })).status).toBe(401);
  });

  it('o acesso de um endereço não vale no outro', async () => {
    const b64 = (b: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');
    const redirect = 'https://claude.ai/api/mcp/auth_callback';
    async function connect(host: string) {
      const c = (await (await raw(`${host}/oauth/register`, { method: 'POST', body: JSON.stringify({ client_name: 'Claude', redirect_uris: [redirect], token_endpoint_auth_method: 'none' }) })).json()) as any;
      const verifier = 'v'.repeat(64);
      const q = new URLSearchParams({ response_type: 'code', client_id: c.client_id, redirect_uri: redirect, scope: 'mcp:read mcp:write', state: 's', code_challenge: b64(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))), code_challenge_method: 'S256', resource: `${host}/mcp` });
      const page = await raw(`${host}/authorize?${q}`);
      const html = await page.text();
      const body = new URLSearchParams({ handle: /name="handle" value="([^"]+)"/.exec(html)![1], username: 'pyle', password: 'teste-local', decision: 'approve' });
      const ok = await raw(`${host}/authorize?${q}`, { method: 'POST', body: body.toString(), headers: { 'Content-Type': 'application/x-www-form-urlencoded', Origin: host, Cookie: (page.headers.getSetCookie?.() ?? [page.headers.get('Set-Cookie')!]).map((x) => x.split(';')[0]).join('; ') } });
      const code = new URL(ok.headers.get('Location')!).searchParams.get('code')!;
      const t = await raw(`${host}/oauth/token`, { method: 'POST', body: new URLSearchParams({ grant_type: 'authorization_code', code, client_id: c.client_id, redirect_uri: redirect, code_verifier: verifier, resource: `${host}/mcp` }).toString(), headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
      return { token: ((await t.json()) as any).access_token as string, html };
    }
    const list = async (host: string, token: string) => {
      const r = await raw(`${host}/mcp`, { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }) });
      return r.status === 200 ? ((await r.json()) as any).result.tools.length : r.status;
    };
    const [a, p] = [await connect(AG), await connect(APP)];
    expect(a.html).toMatch(/agentes/);
    expect(await list(AG, a.token)).toBe(2);
    expect(await list(APP, p.token)).toBeGreaterThan(10);
    expect(await list(APP, a.token)).toBe(401);
    expect(await list(AG, p.token)).toBe(401);
  });
});

describe('carteiro: o que já foi visto', () => {
  const since = async (id: string) => Date.parse((await start(await run('carteiro', id))).out.dados.gmail_desde) / 1000;
  const began = (id: string, t: number) => env.DB.prepare('UPDATE agent_runs SET started_at = ? WHERE id = ?').bind(t, id).run();

  it('a data do Gmail só avança quando ele diz que leu o Gmail', async () => {
    const day = 86400;
    expect(Math.abs((await since('ex_1')) - (now() - 4 * day))).toBeLessThan(5);
    await began('ex_1', now() - 2 * day);
    await finish('ex_1', []); // não conseguiu buscar
    expect(Math.abs((await since('ex_2')) - (now() - 4 * day))).toBeLessThan(5);
    await began('ex_2', now() - day);
    await finish('ex_2', [], { gmail_lido: false });
    expect(Math.abs((await since('ex_3')) - (now() - 4 * day))).toBeLessThan(5);
    await began('ex_3', now() - 3600);
    await finish('ex_3', [], { gmail_lido: true });
    expect(Math.abs((await since('ex_4')) - (now() - 3600))).toBeLessThan(5);
  });

  it('ao terminar, o texto dos e-mails entregues é apagado; o dos outros fica', async () => {
    await env.DB.prepare("INSERT INTO mail_seen (id, from_addr, subject, sent_at, seen_at, text) VALUES ('ml_e1_1', 'ana@exemplo.com', 'Oi', ?1, ?1, 'conteúdo')").bind(now() - 60).run();
    const r = await start(await run('carteiro', 'ex_5'));
    expect(r.out.dados.caixa_ars.mensagens).toMatchObject([{ texto: 'conteúdo' }]);
    await env.DB.prepare("INSERT INTO mail_seen (id, from_addr, subject, sent_at, seen_at, text) VALUES ('ml_e1_2', 'bia@exemplo.com', 'Oi', ?1, ?1, 'chegou depois')").bind(now()).run();
    await finish('ex_5', [{ tipo: 'acao', titulo: 'Responder', acao: { tipo: 'responder_email', mensagem_id: 'ml_e1_1', texto: 'Olá' } }]);
    expect((await env.DB.prepare('SELECT text FROM mail_seen ORDER BY id').all<any>()).results).toEqual([{ text: '' }, { text: 'chegou depois' }]);
    expect(JSON.parse((await items())[0].action_json)).toMatchObject({ para: 'ana@exemplo.com' });
  });
});
