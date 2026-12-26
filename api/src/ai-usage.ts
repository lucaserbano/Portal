// Gasto do Claude dentro do site: preço de cada chamada, teto do mês e ajustes. A API é paga por uso, à parte da assinatura.
import { Hono } from 'hono';
import type { Env } from './index';
import { type Row, now, today } from './lib/base';

/** Dólares por milhão de tokens (platform.claude.com, conferido em 26/12/2026) */
export const MODELS = [
  { id: 'claude-sonnet-5-6', name: 'Sonnet 5.6', input: 2, write: 2.5, read: 0.1, output: 10 },
  { id: 'claude-opus-5-6', name: 'Opus 5.6', input: 4, write: 5, read: 0.2, output: 20 },
] as const;
export const MAX_TOKENS = 16_000;
const KEY = 'claude';
const DAYS = 30;

export type Usage = { input_tokens: number; output_tokens: number; cache_creation_input_tokens?: number | null; cache_read_input_tokens?: number | null };
/** Quando a Anthropic troca de modelo no meio (recusa), cada tentativa vem separada em `iterations`, e é isso que ela cobra */
export type Billed = Usage & { iterations?: (Usage & { model?: string })[] | null };
/** Milionésimos de dólar. Outro Sonnet (substituto numa recusa) custa o mesmo; modelo desconhecido conta pelo mais caro. */
export function cost(model: string, u: Usage) {
  const p = MODELS.find((m) => m.id === model) ?? MODELS[/^claude-sonnet-5/.test(model) ? 0 : 1];
  return Math.ceil(u.input_tokens * p.input + (u.cache_creation_input_tokens ?? 0) * p.write + (u.cache_read_input_tokens ?? 0) * p.read + u.output_tokens * p.output);
}

const month = () => today().slice(0, 7);
export async function aiSettings(env: Env): Promise<{ model: string; cap_usd: number }> {
  const s = await env.DB.prepare('SELECT value FROM settings WHERE key = ?').bind(KEY).first<{ value: string }>();
  return { model: MODELS[0].id, cap_usd: 10, ...(s && JSON.parse(s.value)) };
}
export const monthSpent = async (env: Env) => (await env.DB.prepare('SELECT COALESCE(SUM(cost), 0) AS n FROM ai_usage WHERE month = ?').bind(month()).first<{ n: number }>())!.n;

/** Separa o pior caso antes de chamar o Claude. null = passaria do teto. Se a chamada cair no meio, a reserva fica: erra para mais. */
export async function reserve(env: Env, model: string, kind: 'conversa' | 'manual' | 'cfm', tokensIn: number, tokensOut = MAX_TOKENS) {
  const { cap_usd } = await aiSettings(env);
  const worst = cost(model, { input_tokens: 0, cache_creation_input_tokens: tokensIn, output_tokens: tokensOut });
  // soma e gravação num comando só: dois pedidos juntos não furam o teto
  const r = await env.DB.prepare(
    `INSERT INTO ai_usage (at, month, kind, model, cost) SELECT ?1, ?2, ?3, ?4, ?5
     WHERE (SELECT COALESCE(SUM(cost), 0) FROM ai_usage WHERE month = ?2) + ?5 <= ?6 RETURNING id`,
  )
    .bind(now(), month(), kind, model, worst, cap_usd * 1e6)
    .first<{ id: number }>();
  return r?.id ?? null;
}
export const settle = (env: Env, id: number, model: string, u: Billed) =>
  env.DB.prepare('UPDATE ai_usage SET model = ?, input = ?, cache_write = ?, cache_read = ?, output = ?, cost = ?, settled = 1 WHERE id = ?')
    .bind(model, u.input_tokens, u.cache_creation_input_tokens ?? 0, u.cache_read_input_tokens ?? 0, u.output_tokens, u.iterations?.length ? u.iterations.reduce((n, i) => n + cost(i.model ?? model, i), 0) : cost(model, u), id)
    .run();
/** O Claude recusou o pedido antes de começar: nada foi cobrado */
export const release = (env: Env, id: number) => env.DB.prepare('DELETE FROM ai_usage WHERE id = ? AND settled = 0').bind(id).run();

/** Conversas paradas há 30 dias saem do banco (cron). O gasto, que é só número, fica. */
export async function pruneChats(env: Env) {
  const old = 'SELECT id FROM ai_chats WHERE updated_at < ?1';
  const at = now() - DAYS * 86400;
  await env.DB.batch([`DELETE FROM ai_calls WHERE chat_id IN (${old})`, `DELETE FROM ai_messages WHERE chat_id IN (${old})`, 'DELETE FROM ai_chats WHERE updated_at < ?1'].map((q) => env.DB.prepare(q).bind(at)));
}

export const aiUsage = new Hono<{ Bindings: Env }>();
aiUsage.get('/ai/status', async (c) => {
  const [s, spent] = await Promise.all([aiSettings(c.env), monthSpent(c.env)]);
  return c.json({ ready: !!c.env.ANTHROPIC_API_KEY, ...s, spent_usd: spent / 1e6, models: MODELS.map(({ id, name }) => ({ id, name })) });
});
aiUsage.put('/ai/settings', async (c) => {
  const b = await c.req.json<Row>();
  const next = await aiSettings(c.env);
  if (b.model !== undefined) {
    if (!MODELS.some((m) => m.id === b.model)) return c.json({ error: 'Modelo inválido.' }, 400);
    next.model = b.model;
  }
  if (b.cap_usd !== undefined) {
    const v = Number(b.cap_usd);
    if (!(v >= 1 && v <= 200)) return c.json({ error: 'O teto precisa ficar entre US$ 1 e US$ 200.' }, 400);
    next.cap_usd = v;
  }
  await c.env.DB.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)').bind(KEY, JSON.stringify(next)).run();
  return c.json({ ok: true });
});
