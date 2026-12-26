import { env } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cost, monthSpent, pruneChats, reserve, settle } from '../src/ai-usage';
import { call, now, seedClient, session } from './helpers';

const e = env as any;
let h: Record<string, string>;
beforeEach(async () => {
  await seedClient();
  await env.DB.batch(['ai_calls', 'ai_messages', 'ai_chats', 'ai_usage'].map((t) => env.DB.prepare(`DELETE FROM ${t}`)));
  h = await session();
});
afterEach(() => {
  vi.useRealTimers();
  delete e.ANTHROPIC_API_KEY;
});
const usage = (x: object = {}) => ({ input_tokens: 0, output_tokens: 0, cache_creation_input_tokens: 0, cache_read_input_tokens: 0, ...x });
const status = async () => (await (await call('/ai/status', { headers: h })).json()) as any;
const put = (b: object) => call('/ai/settings', { method: 'PUT', headers: h, body: JSON.stringify(b) });

describe('gasto do Claude', () => {
  it('cada tipo de token tem o seu preço', () => {
    const m = 1_000_000;
    expect(cost('claude-sonnet-5-6', usage({ input_tokens: m }))).toBe(2_000_000);
    expect(cost('claude-sonnet-5-6', usage({ output_tokens: m }))).toBe(10_000_000);
    expect(cost('claude-sonnet-5-6', usage({ cache_creation_input_tokens: m }))).toBe(2_500_000);
    expect(cost('claude-sonnet-5-6', usage({ cache_read_input_tokens: m }))).toBe(100_000);
    expect(cost('claude-opus-5-6', usage({ input_tokens: m, output_tokens: m, cache_read_input_tokens: m }))).toBe(24_200_000);
    // modelo desconhecido (substituto escolhido pela Anthropic) conta pelo preço mais alto
    expect(cost('claude-novo', usage({ output_tokens: m }))).toBe(20_000_000);
  });

  it('a reserva vira o gasto real; a que ficou no meio continua contando', async () => {
    const a = (await reserve(env, 'claude-sonnet-5-6', 'conversa', 10_000))!;
    const held = await monthSpent(env);
    expect(held).toBeGreaterThanOrEqual(cost('claude-sonnet-5-6', usage({ cache_creation_input_tokens: 10_000, output_tokens: 16_000 })));
    await settle(env, a, 'claude-sonnet-5-6', usage({ input_tokens: 1000, output_tokens: 100 }));
    expect(await monthSpent(env)).toBe(3000);
    await reserve(env, 'claude-sonnet-5-6', 'conversa', 10_000);
    expect(await monthSpent(env)).toBe(3000 + held);
  });

  it('passou do teto, não chama; dois pedidos juntos não furam', async () => {
    await put({ cap_usd: 1 });
    const id = (await reserve(env, 'claude-sonnet-5-6', 'conversa', 1000))!;
    await settle(env, id, 'claude-sonnet-5-6', usage({ output_tokens: 80_000 })); // US$ 0,80
    const r = await Promise.all([1, 2, 3].map(() => reserve(env, 'claude-sonnet-5-6', 'conversa', 1000)));
    expect(r.filter((x) => x !== null)).toHaveLength(1);
    expect(await monthSpent(env)).toBeLessThanOrEqual(1_000_000);
  });

  it('o mês vira à meia-noite de Brasília', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2027-02-01T02:30:00Z')); // 31/01, 23h30
    const id = (await reserve(env, 'claude-sonnet-5-6', 'conversa', 0))!;
    await settle(env, id, 'claude-sonnet-5-6', usage({ output_tokens: 1000 }));
    expect(await monthSpent(env)).toBe(10_000);
    vi.setSystemTime(new Date('2027-02-01T03:30:00Z'));
    expect(await monthSpent(env)).toBe(0);
  });

  it('ajustes: padrão, mudança e recusas', async () => {
    expect(await status()).toMatchObject({ ready: false, model: 'claude-sonnet-5-6', cap_usd: 10, spent_usd: 0 });
    e.ANTHROPIC_API_KEY = 'sk-ant-SEGREDO';
    expect((await put({ model: 'claude-opus-5-6', cap_usd: 25 })).status).toBe(200);
    const s = await status();
    expect(s).toMatchObject({ ready: true, model: 'claude-opus-5-6', cap_usd: 25 });
    expect(JSON.stringify(s)).not.toContain('SEGREDO');
    for (const b of [{ model: 'gpt' }, { cap_usd: 0 }, { cap_usd: 201 }, { cap_usd: 'x' }]) expect((await put(b)).status, JSON.stringify(b)).toBe(400);
    expect(await status()).toMatchObject({ model: 'claude-opus-5-6', cap_usd: 25 });
  });

  it('conversa parada há 30 dias some inteira; o gasto fica', async () => {
    const add = (id: string, at: number) =>
      env.DB.batch([
        env.DB.prepare("INSERT INTO ai_chats (id, title, model, version, created_at, updated_at) VALUES (?, 't', 'm', 'v', ?, ?)").bind(id, at, at),
        env.DB.prepare("INSERT INTO ai_messages (chat_id, role, content_json, created_at) VALUES (?, 'user', '[]', ?)").bind(id, at),
        env.DB.prepare("INSERT INTO ai_calls (id, chat_id, message_id, tool_use_id, name, input_json, writes, state, created_at) VALUES (?, ?, 1, 'tu', 'x', '{}', 1, 'novo', ?)").bind(`k${id}`, id, at),
      ]);
    await add('velha', now() - 31 * 86400);
    await add('nova', now() - 29 * 86400);
    await reserve(env, 'claude-sonnet-5-6', 'conversa', 0);
    await pruneChats(env);
    for (const t of ['ai_chats', 'ai_messages', 'ai_calls', 'ai_usage']) expect(await env.DB.prepare(`SELECT COUNT(*) AS n FROM ${t}`).first('n'), t).toBe(1);
  });
});
