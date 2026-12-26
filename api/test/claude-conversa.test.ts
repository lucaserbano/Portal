import { env } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { monthSpent } from '../src/ai-usage';
import { call, now, seedClient, session } from './helpers';

const e = env as any;
let h: Record<string, string>;
type Block = { type: 'text'; text: string } | { type: 'tool_use'; id: string; name: string; input: unknown } | { type: 'thinking'; thinking: string; signature: string } | Record<string, any>;
type Reply = { content: Block[]; stop?: string; usage?: object } | { status: number; error?: string } | 'cai';
let replies: Reply[] = [];
let sent: any[] = []; // o que foi enviado ao Claude, na ordem

/** Um Claude de mentira que fala o mesmo formato da API */
function sse(r: { content: Block[]; stop?: string; usage?: object }) {
  const ev: any[] = [{ type: 'message_start', message: { id: 'msg_1', type: 'message', role: 'assistant', model: 'claude-sonnet-5-6', content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 1000, output_tokens: 1 } } }];
  r.content.forEach((b: any, index) => {
    const start = b.type === 'text' ? { type: 'text', text: '' } : b.type === 'tool_use' ? { ...b, input: {} } : b.type === 'thinking' ? { type: 'thinking', thinking: '', signature: '' } : b;
    ev.push({ type: 'content_block_start', index, content_block: start });
    if (b.type === 'text') ev.push({ type: 'content_block_delta', index, delta: { type: 'text_delta', text: b.text } });
    if (b.type === 'tool_use') ev.push({ type: 'content_block_delta', index, delta: { type: 'input_json_delta', partial_json: JSON.stringify(b.input) } });
    if (b.type === 'thinking') ev.push({ type: 'content_block_delta', index, delta: { type: 'signature_delta', signature: b.signature } });
    ev.push({ type: 'content_block_stop', index });
  });
  ev.push({ type: 'message_delta', delta: { stop_reason: r.stop ?? (r.content.some((b) => b.type === 'tool_use') ? 'tool_use' : 'end_turn'), stop_sequence: null }, usage: { input_tokens: 1000, output_tokens: 100, ...r.usage } }, { type: 'message_stop' });
  return ev.map((x) => `event: ${x.type}\ndata: ${JSON.stringify(x)}\n\n`).join('');
}
const real = globalThis.fetch;
beforeEach(async () => {
  await seedClient();
  await env.DB.batch(['ai_calls', 'ai_messages', 'ai_chats', 'ai_usage', 'activity'].map((t) => env.DB.prepare(`DELETE FROM ${t}`)));
  await env.DB.prepare("DELETE FROM settings WHERE key = 'claude'").run();
  h = await session();
  e.ANTHROPIC_API_KEY = 'sk-ant-SEGREDO';
  replies = [];
  sent = [];
  vi.stubGlobal('fetch', async (input: any, init?: any) => {
    const url = String(input?.url ?? input);
    if (!url.includes('api.anthropic.com')) return real(input, init);
    sent.push(JSON.parse(init?.body ?? (await input.text())));
    const r = replies.shift();
    if (!r) throw new Error('chamada inesperada ao Claude');
    if (r === 'cai') return new Response(sse({ content: [{ type: 'text', text: 'come' }] }).split('event: content_block_stop')[0], { headers: { 'Content-Type': 'text/event-stream' } });
    if ('status' in r) return Response.json({ type: 'error', error: { type: 'x', message: r.error ?? 'falhou' } }, { status: r.status, headers: { 'x-should-retry': 'false' } });
    return new Response(sse(r), { headers: { 'Content-Type': 'text/event-stream' } });
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  delete e.ANTHROPIC_API_KEY;
});

const text = (t: string): Block => ({ type: 'text', text: t });
const use = (id: string, name: string, input: unknown): Block => ({ type: 'tool_use', id, name, input });
const post = (p: string, b: object = {}) => call(p, { method: 'POST', headers: h, body: JSON.stringify(b) });
const start = async (t = 'Oi', ctx = {}) => ((await (await post('/ai/chats', { texto: t, contexto: ctx })).json()) as any).chat.id as string;
async function step(id: string) {
  const r = await post(`/ai/chats/${id}/step`);
  if (r.status !== 200) return { status: r.status, error: ((await r.json()) as any).error, lines: [] as any[], end: undefined as any };
  const lines = (await r.text()).trim().split('\n').map((l) => JSON.parse(l));
  return { status: 200, lines, end: lines.at(-1) };
}
const view = async (id: string) => ((await (await call(`/ai/chats/${id}`, { headers: h })).json()) as any).chat;
const tasks = async () => (await env.DB.prepare("SELECT title FROM tasks WHERE title LIKE 'Nova%'").all<any>()).results.map((t) => t.title);
const criar = (id = 'tu_1', titulo = 'Nova tarefa') => use(id, 'criar_tarefa', { titulo });

describe('conversa com o Claude', () => {
  it('responde em partes, guarda e conta o gasto', async () => {
    replies = [{ content: [{ type: 'thinking', thinking: '', signature: 'sig' }, text('Olá, Lucas.')] }];
    const id = await start('Oi', { cliente_id: 'c_1', aba: 'temas', tarefas: ['t_vis'] });
    const r = await step(id);
    expect(r.lines.filter((l) => l.t === 'texto').map((l) => l.v).join('')).toBe('Olá, Lucas.');
    expect(r.end).toMatchObject({ t: 'fim', chat: { next: 'fim', messages: [{ quem: 'eu', texto: 'Oi' }, { quem: 'claude', texto: 'Olá, Lucas.' }] } });
    expect(sent[0]).toMatchObject({ model: 'claude-sonnet-5-6', stream: true, fallbacks: 'default', thinking: { type: 'adaptive' }, output_config: { effort: 'medium' }, cache_control: { type: 'ephemeral' } });
    // o que está na tela vai na mensagem, com nomes; as instruções ficam iguais (cache)
    const ctx = JSON.stringify(sent[0].messages[0]);
    for (const x of ['Cliente Teste', 'c_1', 'temas', 'Tarefa visível', 't_vis']) expect(ctx).toContain(x);
    expect(JSON.stringify(sent[0].system)).not.toContain('Cliente Teste');
    expect(await monthSpent(env)).toBe(3000); // 1000 de entrada e 100 de saída
    // o registro de atividade não vira histórico das conversas
    expect(await env.DB.prepare('SELECT COUNT(*) AS n FROM activity').first('n')).toBe(0);
  });

  it('leitura roda sozinha e volta na chamada seguinte; o histórico só cresce', async () => {
    replies = [{ content: [{ type: 'thinking', thinking: '', signature: 's1' }, use('tu_1', 'listar_clientes', {}), use('tu_2', 'ler_cliente', { id: 'nao-existe' })] }, { content: [text('Pronto')] }, { content: [text('De nada')] }];
    const id = await start();
    expect((await step(id)).end.chat.next).toBe('passo');
    expect((await step(id)).end.chat.next).toBe('fim');
    const results = sent[1].messages[2].content;
    expect(results.map((b: any) => [b.type, b.tool_use_id, !!b.is_error])).toEqual([['tool_result', 'tu_1', false], ['tool_result', 'tu_2', true]]);
    expect(results[0].content).toContain('Cliente Teste');
    await post(`/ai/chats/${id}/messages`, { texto: 'Obrigado', contexto: {} });
    await step(id);
    for (let i = 1; i < sent.length; i++) {
      expect(sent[i].messages.slice(0, sent[i - 1].messages.length)).toEqual(sent[i - 1].messages);
      expect([sent[i].system, sent[i].tools]).toEqual([sent[i - 1].system, sent[i - 1].tools]);
    }
    expect(sent[1].messages[1].content[0]).toMatchObject({ type: 'thinking', signature: 's1' });
  });

  it('escrita só roda depois do toque, uma vez, mesmo com dois toques juntos', async () => {
    replies = [{ content: [text('Vou criar.'), criar()] }, { content: [text('Criada')] }];
    const id = await start();
    const c = (await step(id)).end.chat;
    expect(c.next).toBe('confirmar');
    const p = c.messages.at(-1).pedidos[0];
    expect(p).toMatchObject({ estado: 'novo', altera: true, previa: { titulo: 'Criar a tarefa “Nova tarefa”' } });
    expect(await tasks()).toEqual([]);
    // insistir no passo não executa nada nem chama o Claude
    expect((await step(id)).status).toBe(409);
    expect([await tasks(), sent.length]).toEqual([[], 1]);
    const r = await Promise.all([post(`/ai/calls/${p.id}`, { ok: true }), post(`/ai/calls/${p.id}`, { ok: true })]);
    expect(r.map((x) => x.status).sort()).toEqual([200, 409]);
    expect(await tasks()).toEqual(['Nova tarefa']);
    expect((await step(id)).end.chat.next).toBe('fim');
    expect(sent[1].messages[2].content[0]).toMatchObject({ type: 'tool_result', tool_use_id: 'tu_1' });
    expect(await env.DB.prepare("SELECT actor FROM activity WHERE entity = 'tasks'").first('actor')).toBe('claude');
  });

  it('recusar avisa o Claude e não faz nada; várias propostas esperam todas', async () => {
    replies = [{ content: [criar('tu_1', 'Nova A'), criar('tu_2', 'Nova B')] }, { content: [text('Certo')] }];
    const id = await start();
    const [a, b] = (await step(id)).end.chat.messages.at(-1).pedidos;
    expect(((await (await post(`/ai/calls/${a.id}`, { ok: false })).json()) as any).chat.next).toBe('confirmar');
    expect(((await (await post(`/ai/calls/${b.id}`, { ok: true })).json()) as any).chat.next).toBe('passo');
    await step(id);
    expect(await tasks()).toEqual(['Nova B']);
    expect(sent[1].messages[2].content.map((x: any) => !!x.is_error)).toEqual([true, false]);
    expect(sent[1].messages[2].content[0].content).toMatch(/não quis/);
  });

  it('mensagem nova com proposta parada: a proposta conta como recusada', async () => {
    replies = [{ content: [criar()] }, { content: [text('Ok')] }];
    const id = await start();
    const p = (await step(id)).end.chat.messages.at(-1).pedidos[0];
    expect((await post(`/ai/chats/${id}/messages`, { texto: 'Deixa', contexto: {} })).status).toBe(200);
    expect((await post(`/ai/calls/${p.id}`, { ok: true })).status).toBe(409);
    await step(id);
    expect(await tasks()).toEqual([]);
    const last = sent[1].messages.at(-1);
    expect(last.role).toBe('user');
    expect(last.content[0]).toMatchObject({ type: 'tool_result', tool_use_id: 'tu_1', is_error: true });
    expect(last.content.at(-1).text).toBe('Deixa');
  });

  it('resposta cortada não executa nada e a conversa continua', async () => {
    replies = [{ content: [text('Parte'), criar(), use('tu_2', 'listar_clientes', {})], stop: 'max_tokens' }, { content: [text('Segue')] }];
    const id = await start();
    const r = await step(id);
    expect(r.end.chat.next).toBe('fim');
    expect(r.end.aviso).toMatch(/cortada/);
    expect(r.end.chat.messages.at(-1).pedidos.every((p: any) => p.estado === 'erro')).toBe(true);
    await post(`/ai/chats/${id}/messages`, { texto: 'Continue', contexto: {} });
    await step(id);
    expect(sent[1].messages.at(-1).content.filter((b: any) => b.type === 'tool_result' && b.is_error)).toHaveLength(2);
    expect(await tasks()).toEqual([]);
  });

  it('recusa do Claude: avisa e não guarda a resposta', async () => {
    replies = [{ content: [text('Não'), criar()], stop: 'refusal' }];
    const id = await start();
    const r = await step(id);
    expect(r.end).toMatchObject({ t: 'erro' });
    expect(r.end.v).toMatch(/recusou/);
    expect((await view(id)).messages).toHaveLength(1);
  });

  it('troca de modelo no meio: o que veio antes não roda nem volta, e cada tentativa é cobrada', async () => {
    const n = { cache_creation_input_tokens: 0, cache_read_input_tokens: 0, cache_creation: null };
    replies = [
      { content: [{ type: 'thinking', thinking: '', signature: 'a' }, criar('tu_velho'), { type: 'fallback', from: { model: 'claude-sonnet-5-6' }, to: { model: 'claude-sonnet-5' } }, text('Oi')], stop: 'end_turn', usage: { iterations: [{ type: 'message', model: 'claude-sonnet-5-6', input_tokens: 1000, output_tokens: 50, ...n }, { type: 'fallback_message', model: 'claude-sonnet-5', input_tokens: 1000, output_tokens: 100, ...n }] } },
    ];
    const id = await start();
    const r = await step(id);
    expect(r.end.chat).toMatchObject({ next: 'fim', messages: [{}, { texto: 'Oi', pedidos: [] }] });
    const saved = JSON.parse((await env.DB.prepare("SELECT content_json FROM ai_messages WHERE role = 'assistant'").first<string>('content_json'))!);
    expect(saved.map((b: any) => b.type)).toEqual(['fallback', 'text']);
    expect(await monthSpent(env)).toBe(2500 + 3000);
  });

  it('conexão que cai no meio: gasto contado e dá para tentar de novo', async () => {
    replies = ['cai', { content: [text('Agora foi')] }];
    const id = await start();
    const r = await step(id);
    expect(r.end.t).toBe('erro');
    expect(await monthSpent(env)).toBeGreaterThan(100_000); // a reserva fica
    expect((await view(id)).next).toBe('passo');
    expect((await step(id)).end.chat.messages.at(-1).texto).toBe('Agora foi');
  });

  it('erros da API viram aviso claro, sem a chave e sem gasto', async () => {
    const id = await start();
    for (const [status, re] of [[401, /chave/i], [429, /limite/i], [529, /sobrecarregad/i], [400, /recusou o pedido/i]] as const) {
      replies = [{ status, error: 'x-api-key sk-ant-SEGREDO' }];
      const r = await step(id);
      expect(r.end.v, String(status)).toMatch(re);
      expect(JSON.stringify(r.lines)).not.toContain('SEGREDO');
    }
    replies = [{ status: 400, error: 'Your credit balance is too low' }];
    expect((await step(id)).end.v).toMatch(/crédito/);
    expect(await monthSpent(env)).toBe(0);
  });

  it('teto do mês, falta de chave e conversa de outra versão param antes de chamar', async () => {
    const id = await start();
    await env.DB.prepare("INSERT INTO ai_usage (at, month, kind, model, cost) VALUES (1, ?, 'conversa', 'm', 9990000)").bind(new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 7)).run();
    expect((await step(id)).end.v).toMatch(/US\$ 10/);
    await env.DB.prepare('DELETE FROM ai_usage').run();
    await env.DB.prepare("UPDATE ai_chats SET version = 'antiga'").run();
    expect(await step(id)).toMatchObject({ status: 409, error: expect.stringMatching(/outra conversa/) });
    delete e.ANTHROPIC_API_KEY;
    expect((await post('/ai/chats', { texto: 'Oi', contexto: {} })).status).toBe(409);
    expect(sent).toHaveLength(0);
  });

  it('entrada fora do formato e ferramenta inventada voltam como erro, sem rodar', async () => {
    replies = [{ content: [use('tu_1', 'criar_tarefa', { titulo: 5 }), use('tu_2', 'apagar_tudo', {}), use('tu_3', 'constructor', {})] }, { content: [text('Desculpe')] }];
    const id = await start();
    expect((await step(id)).end.chat.next).toBe('passo');
    await step(id);
    expect(sent[1].messages[2].content.every((b: any) => b.is_error)).toBe(true);
  });

  it('para depois de 8 passos seguidos', async () => {
    replies = Array.from({ length: 9 }, (_, i) => ({ content: [use(`tu_${i}`, 'listar_clientes', {})] }));
    const id = await start();
    let r;
    for (let i = 0; i < 8; i++) r = await step(id);
    expect(r!.end.chat.next).toBe('fim');
    expect(r!.end.aviso).toMatch(/8 passos/);
    expect((await step(id)).status).toBe(409);
    expect(sent).toHaveLength(8);
    await post(`/ai/chats/${id}/messages`, { texto: 'continue', contexto: {} });
    await step(id);
    expect(sent[8].messages.at(-1).content[0]).toMatchObject({ type: 'tool_result', tool_use_id: 'tu_7' });
  });

  it('um passo de cada vez', async () => {
    replies = [{ content: [text('Uma')] }];
    const id = await start();
    const r = await Promise.all([step(id), step(id)]);
    expect(r.map((x) => x.status).sort()).toEqual([200, 409]);
    expect(sent).toHaveLength(1);
  });

  it('escrita interrompida no meio não repete: avisa que é preciso conferir', async () => {
    replies = [{ content: [criar()] }, { content: [text('Vou conferir')] }];
    const id = await start();
    await step(id);
    await env.DB.prepare("UPDATE ai_calls SET state = 'fazendo', started_at = ?").bind(now()).run();
    expect((await post(`/ai/chats/${id}/messages`, { texto: 'e aí', contexto: {} })).status).toBe(409);
    await env.DB.prepare("UPDATE ai_calls SET started_at = ?").bind(now() - 120).run();
    expect((await view(id)).next).toBe('passo');
    await step(id);
    expect(sent[1].messages[2].content[0]).toMatchObject({ is_error: true, content: expect.stringMatching(/confira/i) });
    expect(await tasks()).toEqual([]);
  });

  it('lista, apaga e recusa mensagem vazia ou enorme', async () => {
    const id = await start('Planejar a semana');
    expect(((await (await call('/ai/chats', { headers: h })).json()) as any).chats).toMatchObject([{ id, title: 'Planejar a semana' }]);
    for (const t of ['', '  ', 'x'.repeat(20_001)]) expect((await post('/ai/chats', { texto: t, contexto: {} })).status).toBe(400);
    expect((await call(`/ai/chats/${id}`, { method: 'DELETE', headers: h })).status).toBe(200);
    expect((await call(`/ai/chats/${id}`, { headers: h })).status).toBe(404);
    expect(await env.DB.prepare('SELECT COUNT(*) AS n FROM ai_messages').first('n')).toBe(0);
  });
});
