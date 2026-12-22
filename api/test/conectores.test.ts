import { describe, expect, it } from 'vitest';
import { call, session } from './helpers';

describe('widget', () => {
  it('só abre com o token atual', async () => {
    expect((await call('/widget')).status).toBe(401);
    expect((await call('/widget?k=errado')).status).toBe(401);
    const h = await session();
    const make = async () => ((await (await call('/widget/token', { method: 'POST', headers: h, body: '{}' })).json()) as { url: string }).url;
    const first = new URL(await make());
    expect((await call(first.pathname + first.search)).status).toBe(200);
    const second = new URL(await make());
    expect((await call(first.pathname + first.search)).status).toBe(401);
    expect((await call(second.pathname + second.search)).status).toBe(200);
  });
});

describe('conector do Claude', () => {
  it('/mcp exige OAuth: nem sessão do portal nem token inventado servem', async () => {
    const body = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' });
    expect((await call('/mcp', { method: 'POST', body })).status).toBe(401);
    expect((await call('/mcp', { method: 'POST', body, headers: await session() })).status).toBe(401);
    expect((await call('/mcp', { method: 'POST', body, headers: { Authorization: 'Bearer inventado' } })).status).toBe(401);
  });
});
