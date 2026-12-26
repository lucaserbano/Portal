import { env } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { closeDay, openDay } from '../src/day';
import { fireAgents, tick } from '../src/agents';
import { today } from '../src/lib/base';
import { call, now, seedClient, session } from './helpers';

const e = env as any;
const KEYS = ['CARTEIRO', 'SECRETARIO', 'ARQUIVISTA', 'FINANCEIRO', 'CONTEUDISTA'];
let h: Record<string, string>;
let sent: { url: string; auth: string; version: string | null; beta: string | null; body: any }[];
let answer: () => Response | Promise<Response>;

beforeEach(async () => {
  await seedClient();
  h = await session();
  for (const k of KEYS) e[`FIRE_${k}`] = `trig_${k.toLowerCase()} sk-ant-oat01-SEGREDO`;
  sent = [];
  answer = () => Response.json({ type: 'routine_fire', claude_code_session_id: 's', claude_code_session_url: 'https://claude.ai/code/s' });
  vi.stubGlobal('fetch', async (u: string, i: RequestInit) => {
    const hd = new Headers(i.headers);
    sent.push({ url: String(u), auth: hd.get('Authorization') ?? '', version: hd.get('anthropic-version'), beta: hd.get('anthropic-beta'), body: JSON.parse(String(i.body)) });
    return answer();
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  for (const k of KEYS) delete e[`FIRE_${k}`];
});
const post = (p: string, body: unknown = {}) => call(p, { method: 'POST', headers: h, body: JSON.stringify(body) });
const getDay = async () => (await (await call('/day', { headers: h })).json()) as any;
const runs = async () => (await env.DB.prepare('SELECT * FROM agent_runs ORDER BY rowid').all<any>()).results;
const at = (iso: string) => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(iso));
};
const clock = (h: number) => () => { const d = new Date(); d.setUTCHours(h, 0, 0, 0); return d; };
const [at10, at15, at16, at18, at22] = [clock(10), clock(15), clock(16), clock(18), clock(22)];
const item = (id: string, x: Record<string, unknown> = {}) => {
  const r: Record<string, unknown> = { id, run_id: 'r', agent: 'secretario', day: today(), kind: 'acao', title: id, state: 'novo', created_at: now(), updated_at: now(), ...x };
  return env.DB.prepare(`INSERT INTO agent_items (${Object.keys(r).join(',')}) VALUES (${Object.keys(r).map(() => '?').join(',')})`).bind(...Object.values(r)).run();
};

describe('dia de trabalho', () => {
  it('abrir duas vezes é um dia só; fechar guarda o resumo; abrir de novo reabre', async () => {
    await openDay(env, 'botao');
    const first = (await getDay()).started_at;
    await openDay(env, 'horario');
    expect((await getDay()).started_at).toBe(first);
    await env.DB.prepare("INSERT INTO tasks (id, title, done_at, created_at, updated_at) VALUES ('t_ok', 'Enviar logo', ?, 1, 1)").bind(now()).run();
    await item('i1');
    await closeDay(env);
    const d = await getDay();
    expect(d.ended_at).toBeTruthy();
    expect(d.summary).toMatchObject({ done: 1, done_titles: ['Enviar logo'], pending: 1, received_cents: 0 });
    await openDay(env, 'botao');
    expect(await getDay()).toMatchObject({ ended_at: null, started_at: first });
  });

  it('fechar um dia que não abriu não cria nada', async () => {
    await closeDay(env);
    expect((await getDay()).started_at).toBeNull();
  });

  it('mostra o que ficou aberto de dias anteriores e o adiado que venceu; o resto não', async () => {
    const old = new Date(Date.now() - 3 * 86400_000).toISOString().slice(0, 10);
    const ancient = new Date(Date.now() - 30 * 86400_000).toISOString().slice(0, 10);
    await item('aberto', { day: old });
    await item('antigo', { day: ancient });
    await item('info-ontem', { day: old, kind: 'feito' });
    await item('info-hoje', { kind: 'feito' });
    await item('adiado-vencido', { day: old, state: 'adiado', until_day: today() });
    await item('adiado-futuro', { state: 'adiado', until_day: '2999-01-01' });
    await item('descartado', { state: 'descartado', decided_at: now() });
    await item('resolvido-hoje', { day: old, state: 'feito', decided_at: now() });
    expect((await getDay()).items.map((i: any) => i.id).sort()).toEqual(['aberto', 'adiado-vencido', 'info-hoje', 'resolvido-hoje']);
  });
});

describe('disparo', () => {
  it('"iniciar" duas vezes, ou antes do horário, roda cada agente uma vez', async () => {
    at('2026-12-22T09:30:00Z'); // terça, 6h30
    h = await session();
    await Promise.all([post('/day/start'), post('/day/start')]);
    await tick(env, at10());
    expect(sent.map((s) => s.url.split('/').at(-2)).sort()).toEqual(['trig_arquivista', 'trig_carteiro', 'trig_financeiro', 'trig_secretario']);
    expect(sent[0].url).toMatch(/^https:\/\/api\.anthropic\.com\/v1\/claude_code\/routines\/trig_[a-z]+\/fire$/);
    expect(sent[0]).toMatchObject({ auth: 'Bearer sk-ant-oat01-SEGREDO', version: '2026-10-21', beta: null });
    const list = await runs();
    expect(list).toHaveLength(4);
    // cada disparo leva o código da própria execução
    for (const r of list) expect(sent.find((s) => s.url.includes(r.agent))!.body.text).toBe(`execucao: ${r.id}`);
    expect(list.every((r) => r.status === 'pedido' && r.session_url === 'https://claude.ai/code/s')).toBe(true);
  });

  it('segunda inclui o conteudista; às 13h só o secretário; às 19h fecha', async () => {
    at('2026-12-21T10:00:30Z');
    await tick(env, at10());
    expect(sent).toHaveLength(5);
    at('2026-12-21T16:00:30Z');
    await tick(env, at16());
    expect(sent).toHaveLength(6);
    expect((await runs()).at(-1)).toMatchObject({ agent: 'secretario', slot: 'tarde' });
    at('2026-12-21T22:00:30Z');
    await tick(env, at22());
    expect(await env.DB.prepare('SELECT ended_at FROM workdays').first('ended_at')).toBeTruthy();
  });

  it('o carteiro roda às 7h, 12h, 15h e 19h, uma vez em cada, e o dia fecha depois da última', async () => {
    for (const [iso, tk] of [['10', at10], ['15', at15], ['18', at18], ['22', at22]] as const) {
      at(`2026-12-22T${iso}:00:30Z`);
      await tick(env, tk());
      await tick(env, tk()); // o mesmo horário entregue duas vezes não roda em dobro
    }
    expect((await runs()).filter((r) => r.agent === 'carteiro').map((r) => r.slot)).toEqual(['manha', 'correio-12', 'correio-15', 'correio-19']);
    expect(sent.filter((s) => !s.url.includes('trig_carteiro'))).toHaveLength(3);
    expect(await env.DB.prepare('SELECT ended_at FROM workdays').first('ended_at')).toBeTruthy();
  });

  it('dia finalizado antes das 19h, ou fim de semana aberto pelo botão: o carteiro não volta e o dia fecha', async () => {
    at('2026-12-22T10:00:30Z');
    await tick(env, at10());
    await closeDay(env);
    for (const tk of [at15, at18, at22]) await tick(env, tk());
    expect(sent).toHaveLength(4);
    at('2026-12-26T12:00:30Z'); // sábado
    await openDay(env, 'botao');
    for (const tk of [at15, at18, at22]) await tick(env, tk());
    expect(sent).toHaveLength(4);
    expect(await env.DB.prepare("SELECT ended_at FROM workdays WHERE day = '2026-12-26'").first('ended_at')).toBeTruthy();
  });

  it('pausado às 19h: o carteiro não roda, mas o dia fecha', async () => {
    at('2026-12-22T22:00:30Z');
    h = await session();
    await openDay(env, 'botao');
    await call('/agents/settings', { method: 'PUT', headers: h, body: JSON.stringify({ paused: true }) });
    await tick(env, at22());
    expect(sent).toHaveLength(0);
    expect(await env.DB.prepare('SELECT ended_at FROM workdays').first('ended_at')).toBeTruthy();
  });

  it('pausado: nada roda sozinho, mas o botão funciona', async () => {
    at('2026-12-22T10:00:30Z');
    h = await session();
    expect((await call('/agents/settings', { method: 'PUT', headers: h, body: JSON.stringify({ paused: true }) })).status).toBe(200);
    await tick(env, at10());
    await tick(env, at16());
    expect(sent).toHaveLength(0);
    expect((await getDay()).started_at).toBeNull();
    await post('/day/start');
    expect(sent).toHaveLength(4);
  });

  it('dia começado e finalizado antes das 7h não é reaberto pelo horário', async () => {
    at('2026-12-22T09:30:00Z');
    await openDay(env, 'botao');
    await closeDay(env);
    await tick(env, at10());
    expect(sent).toHaveLength(0);
    expect(await env.DB.prepare('SELECT ended_at FROM workdays').first('ended_at')).toBeTruthy();
  });

  it('dia encerrado antes das 13h: o secretário não volta', async () => {
    at('2026-12-22T10:00:30Z');
    await tick(env, at10());
    await closeDay(env);
    await tick(env, at16());
    expect(sent).toHaveLength(4);
  });

  it.each([[401, /chave/], [403, /conta/], [404, /não foi encontrada/], [429, /por hora/], [400, /pausada/], [500, /Claude/], [503, /Claude/]])('recusa %i vira aviso claro, sem mostrar a chave', async (status, text) => {
    answer = () => Response.json({ error: { message: 'sk-ant-oat01-SEGREDO' } }, { status });
    await post('/day/start');
    const d = await getDay();
    expect(d.agents.find((a: any) => a.id === 'carteiro').run).toMatchObject({ status: 'erro' });
    expect(d.agents[0].run.error).toMatch(text);
    expect(JSON.stringify(d)).not.toContain('SEGREDO');
  });

  it('depois de um erro, "iniciar" tenta de novo na mesma execução', async () => {
    answer = () => Promise.reject(new Error('rede'));
    await post('/day/start');
    answer = () => Response.json({ claude_code_session_url: 'https://claude.ai/code/s2' });
    await post('/day/start');
    const list = await runs();
    expect(list).toHaveLength(4);
    expect(list.every((r) => r.status === 'pedido' && r.error === null)).toBe(true);
  });

  it('agente sem chave aparece como não ligado e não impede os outros', async () => {
    delete e.FIRE_CARTEIRO;
    e.FIRE_FINANCEIRO = 'torto';
    await post('/day/start');
    expect(sent).toHaveLength(2);
    const d = await getDay();
    expect(Object.fromEntries(d.agents.map((a: any) => [a.id, a.connected]))).toEqual({ carteiro: false, secretario: true, arquivista: true, financeiro: false, conteudista: true });
    expect((await post('/agents/carteiro/run')).status).toBe(409);
    expect((await post('/agents/inventado/run')).status).toBe(404);
  });

  it('"rodar de novo" cria outra execução, mas não enquanto uma está em andamento', async () => {
    await post('/day/start');
    expect((await post('/agents/carteiro/run')).status).toBe(409);
    await env.DB.prepare("UPDATE agent_runs SET status = 'concluido' WHERE agent = 'carteiro'").run();
    expect((await post('/agents/carteiro/run')).status).toBe(200);
    expect((await runs()).filter((r) => r.agent === 'carteiro')).toHaveLength(2);
  });

  it('sem resposta em 40 minutos: aparece como erro e pode rodar de novo', async () => {
    await post('/day/start');
    await env.DB.prepare('UPDATE agent_runs SET asked_at = asked_at - 2500').run();
    expect((await getDay()).agents[0].run).toMatchObject({ status: 'erro', error: expect.stringMatching(/não respondeu/) });
    expect((await post('/agents/carteiro/run')).status).toBe(200);
  });

  it('o fim de semana só roda pelo botão', async () => {
    at('2026-12-26T10:00:30Z'); // sábado
    await tick(env, at10());
    await tick(env, at16());
    expect(sent).toHaveLength(0);
    expect(await env.DB.prepare('SELECT COUNT(*) AS n FROM workdays').first('n')).toBe(0);
    expect((await fireAgents(env, 'manha', ['secretario'], 'botao')).fired).toBe(1);
  });
});
