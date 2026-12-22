import { env } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';
import { api } from '../src/app';
import { PASSWORD, call, login, session } from './helpers';

describe('login', () => {
  it('entra com login e senha certos', async () => {
    const r = await login('pyle', PASSWORD);
    expect(r.status).toBe(200);
    expect((await call('/me', { headers: await session() })).status).toBe(200);
  });

  it('recusa senha errada e login errado com a mesma mensagem', async () => {
    const a = await login('pyle', 'errada', '10.0.0.2');
    const b = await login('outro', PASSWORD, '10.0.0.3');
    expect([a.status, b.status]).toEqual([401, 401]);
    expect(await a.text()).toBe(await b.text());
  });

  it('bloqueia o IP depois de 5 erros, mesmo com a senha certa', async () => {
    for (let i = 0; i < 5; i++) expect((await login('pyle', 'errada', '10.0.0.4')).status).toBe(401);
    expect((await login('pyle', PASSWORD, '10.0.0.4')).status).toBe(429);
    expect((await login('pyle', PASSWORD, '10.0.0.5')).status).toBe(200);
  });

  it('guarda só o hash da sessão', async () => {
    const h = await session();
    const secret = Object.values(h)[0].replace(/^Bearer |^[^=]+=/, '');
    const rows = (await env.DB.prepare('SELECT * FROM sessions').all()).results;
    expect(rows.length).toBeGreaterThan(0);
    expect(JSON.stringify(rows)).not.toContain(secret);
  });

  it('sair encerra a sessão, e sessão vencida não vale', async () => {
    const h = await session();
    expect((await call('/auth/logout', { method: 'POST', headers: h })).status).toBe(200);
    expect((await call('/me', { headers: h })).status).toBe(401);
    const h2 = await session();
    await env.DB.prepare('UPDATE sessions SET expires_at = 1').run();
    expect((await call('/me', { headers: h2 })).status).toBe(401);
  });
});

describe('rotas privadas', () => {
  const routes = [...new Set(api.routes.filter((r) => r.method !== 'ALL').map((r) => `${r.method} ${r.path}`))];

  it('a lista de rotas foi lida do próprio app', () => expect(routes.length).toBeGreaterThan(100));

  it('todas devolvem 401 sem sessão', async () => {
    const open: string[] = [];
    for (const r of routes) {
      const [method, path] = r.split(' ');
      const res = await call(path.replace(/:[a-z]+(\{[^}]*\})?/gi, 'x'), { method, ...(method === 'GET' ? {} : { body: '{}' }) });
      if (res.status !== 401) open.push(`${r} → ${res.status}`);
    }
    expect(open).toEqual([]);
  });
});
