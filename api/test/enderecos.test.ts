import { env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { APP, CLIENT, OLD, PASSWORD, TOKEN, call, privateRoutes, raw, seedClient, session } from './helpers';

const loginBody = JSON.stringify({ username: 'pyle', password: PASSWORD });

describe('endereço dos clientes', () => {
  beforeEach(seedClient);

  it('serve as páginas públicas', async () => {
    expect((await raw(`${CLIENT}/api/public/c/${TOKEN('a')}`)).status).toBe(200);
  });

  it('recusa login, conector, widget e toda a API privada, mesmo com sessão válida', async () => {
    const h = await session();
    expect((await raw(`${CLIENT}/api/auth/login`, { method: 'POST', body: loginBody, headers: { Origin: CLIENT } })).status).toBe(404);
    for (const p of ['/mcp', '/authorize', '/oauth/token', '/oauth/register', '/.well-known/oauth-authorization-server', '/api/widget', '/api/public/login-image'])
      expect([p, (await raw(CLIENT + p, { headers: h })).status]).toEqual([p, 404]);
    const open: string[] = [];
    for (const [method, path] of privateRoutes) {
      const res = await raw(`${CLIENT}/api${path}`, { method, headers: { ...h, Origin: CLIENT }, ...(method === 'GET' ? {} : { body: '{}' }) });
      if (res.status !== 404) open.push(`${method} ${path} → ${res.status}`);
    }
    expect(open).toEqual([]);
  });

  it('não dá para escapar do bloqueio com truques no caminho', async () => {
    const h = await session();
    for (const p of ['/api/public/../boards', '/api/public/%2e%2e/boards', '/api//boards', '/api/files/../boards', '/API/boards', '/api/public%2f..%2fboards', '/boards', '/api'])
      expect([p, await (await raw(CLIENT + p, { headers: h })).text()]).toEqual([p, expect.stringMatching(/^(APP|\{"error":"Não encontrado."\})$/)]);
  });
});

describe('portal', () => {
  it('a API só existe sob /api (na raiz moram as páginas do app)', async () => {
    expect(await (await raw(`${APP}/inbox`, { headers: await session() })).text()).toBe('APP');
    expect((await raw(`${APP}/boards`, { method: 'POST', body: '{}', headers: await session() })).status).toBe(404);
    expect((await call('/boards', { headers: await session() })).status).toBe(200);
  });

  it('os links para clientes usam o endereço dos clientes', async () => {
    await seedClient();
    const h = await session();
    const get = async (p: string) => JSON.stringify(await (await call(p, { headers: h })).json());
    expect(await get('/clients/c_1/share')).toContain(`${CLIENT}/c/${TOKEN('a')}`);
    expect(await get('/tasks/t_vis/share')).toContain(`${CLIENT}/t/${TOKEN('c')}`);
    expect(await get('/clients/c_1/approvals')).toContain(`${CLIENT}/a/${TOKEN('d')}`);
    expect(await get('/clients/c_1/meta')).toContain(`${CLIENT}/r/${TOKEN('b')}`);
    expect(await get('/forms/f_1')).toContain(`${CLIENT}/f/briefing`);
  });
});

describe('páginas do app', () => {
  it('qualquer rota abre o app; arquivo que não existe é 404, nunca a página inicial', async () => {
    for (const host of [APP, CLIENT]) {
      expect(await (await raw(`${host}/`)).text()).toBe('APP');
      expect(await (await raw(`${host}/c/${TOKEN('a')}`)).text()).toBe('APP');
      expect(await (await raw(`${host}/icon-192.png`)).text()).toBe('PNG');
      const [has, lacks] = [await raw(`${host}/_app/immutable/novo.js`), await raw(`${host}/_app/immutable/velho.js`)];
      expect([has.status, has.headers.get('Cache-Control')]).toEqual([200, 'public, max-age=31536000, immutable']);
      expect([lacks.status, lacks.headers.get('Cache-Control')]).toEqual([404, 'no-store']);
    }
  });
});

describe('conexão sem criptografia', () => {
  it('http leva para https, sem atender nada', async () => {
    for (const host of [APP, CLIENT]) {
      const r = await raw(`${host.replace('https:', 'http:')}/c/x?m=1`);
      expect([r.status, r.headers.get('Location')]).toEqual([301, `${host}/c/x?m=1`]);
    }
    expect((await raw('http://pyle.teste/api/auth/login', { method: 'POST', body: loginBody })).status).toBe(403);
    expect((await raw('http://localhost:8787/api/health')).status).toBe(200); // desenvolvimento
  });
});

describe('sessão em cookie', () => {
  it('o cookie é invisível a scripts, só trafega em https e só para o próprio portal', async () => {
    const r = await call('/auth/login', { method: 'POST', body: loginBody, ip: '10.2.0.1' });
    const c = r.headers.get('Set-Cookie')!;
    expect(c).toMatch(/^__Host-pyle=/);
    for (const f of ['HttpOnly', 'Secure', 'SameSite=Strict', 'Path=/']) expect(c).toContain(f);
    expect(c).not.toContain('Domain');
    expect(await r.json()).toEqual({ ok: true });
  });

  it('chave no cabeçalho Authorization não vale mais no portal', async () => {
    const token = (await session()).Cookie.split('=')[1];
    expect((await call('/me', { headers: { Authorization: `Bearer ${token}` } })).status).toBe(401);
  });

  it('outro site não consegue alterar nada, nem com o cookie', async () => {
    const h = await session();
    const post = (Origin?: string) => raw(`${APP}/api/boards`, { method: 'POST', body: '{"name":"X"}', headers: { ...h, ...(Origin ? { Origin } : {}) } });
    expect((await post('https://lucaserbano.github.io')).status).toBe(403);
    expect((await post(CLIENT)).status).toBe(403);
    expect((await post('null')).status).toBe(403);
    expect((await post()).status).toBe(403);
    expect((await post(APP)).status).toBe(200);
    expect((await raw(`${APP}/api/auth/login`, { method: 'POST', body: loginBody, headers: { Origin: 'https://mal.exemplo' } })).status).toBe(403);
  });

  it('sair apaga o cookie', async () => {
    const r = await call('/auth/logout', { method: 'POST', headers: await session() });
    expect(r.headers.get('Set-Cookie')).toMatch(/^__Host-pyle=;.*Max-Age=0/);
  });
});

describe('aparelhos conectados', () => {
  beforeEach(async () => void (await env.DB.prepare('DELETE FROM sessions').run()));
  type S = { id: number; user_agent: string; current: boolean; last_seen_at: number };
  const list = async (h: Record<string, string>) => ((await (await call('/sessions', { headers: h })).json()) as { sessions: S[] }).sessions;

  it('lista sem mostrar o hash, marca o aparelho atual e encerra um só', async () => {
    const mac = await session('Mac');
    const phone = await session('iPhone');
    const all = await list(mac);
    expect(all.map((s) => [s.user_agent, s.current]).sort()).toEqual([['Mac', true], ['iPhone', false]]);
    expect(Object.keys(all[0]).sort()).toEqual(['created_at', 'current', 'id', 'last_seen_at', 'user_agent']);
    await call(`/sessions/${all.find((s) => !s.current)!.id}`, { method: 'DELETE', headers: mac });
    expect((await call('/me', { headers: phone })).status).toBe(401);
    expect((await call('/me', { headers: mac })).status).toBe(200);
  });

  it('sai de todos os outros aparelhos de uma vez', async () => {
    const mac = await session('Mac');
    const others = [await session('A'), await session('B')];
    expect((await call('/sessions', { method: 'DELETE', headers: mac })).status).toBe(200);
    for (const h of others) expect((await call('/me', { headers: h })).status).toBe(401);
    expect((await list(mac)).length).toBe(1);
  });
});

describe('endereço antigo do servidor (transição)', () => {
  it('continua atendendo o site antigo, com a chave no cabeçalho', async () => {
    const r = await raw(`${OLD}/auth/login`, { method: 'POST', body: loginBody, ip: '10.3.0.1', headers: { Origin: 'https://lucaserbano.github.io' } });
    expect(r.headers.get('Access-Control-Allow-Origin')).toBe('https://lucaserbano.github.io');
    const { token } = (await r.json()) as { token: string };
    expect((await raw(`${OLD}/boards`, { headers: { Authorization: `Bearer ${token}` } })).status).toBe(200);
    expect((await raw(`${OLD}/boards`)).status).toBe(401);
    expect((await raw(`${OLD}/inbox`)).status).toBe(401); // a API antiga, e não a página do app
    expect(r.headers.get('Set-Cookie')).toBeNull();
  });

  it('nenhum outro site entra: CORS só existe ali e só para o endereço antigo', async () => {
    expect((await raw(`${OLD}/health`, { headers: { Origin: 'http://localhost:5173' } })).headers.get('Access-Control-Allow-Origin')).toBeNull();
    expect((await raw(`${APP}/api/health`, { headers: { Origin: 'https://lucaserbano.github.io' } })).headers.get('Access-Control-Allow-Origin')).toBeNull();
  });
});

describe('cabeçalhos de segurança', () => {
  it('estão em toda resposta do servidor', async () => {
    for (const url of [`${APP}/api/health`, `${APP}/api/boards`, `${CLIENT}/api/boards`, `${APP}/mcp`, `${APP}/nada`]) {
      const h = (await raw(url)).headers;
      expect([url, h.get('X-Content-Type-Options')]).toEqual([url, 'nosniff']);
      expect(h.get('Strict-Transport-Security')).toContain('max-age=31536000');
      expect(h.get('Content-Security-Policy')).toContain("frame-ancestors 'none'");
      expect(h.get('Referrer-Policy')).toBe('strict-origin-when-cross-origin');
    }
  });
  it('dados não ficam guardados em cache', async () => {
    expect((await call('/boards', { headers: await session() })).headers.get('Cache-Control')).toBe('no-store');
  });
});

describe('autorização de aplicativos (conector)', () => {
  const register = (uri: string) =>
    raw(`${APP}/oauth/register`, { method: 'POST', body: JSON.stringify({ client_name: 'App', redirect_uris: [uri], token_endpoint_auth_method: 'none' }) });

  it('só o Claude e programas do próprio computador podem se registrar', async () => {
    expect((await register('https://claude.ai/api/mcp/auth_callback')).status).toBe(201);
    expect((await register('https://claude.com/api/mcp/auth_callback')).status).toBe(201);
    expect((await register('http://localhost:3118/callback')).status).toBe(201);
    for (const bad of ['https://mal.exemplo/cb', 'https://claude.ai.mal.exemplo/cb', 'https://xclaude.ai/cb', 'http://claude.ai/cb']) expect([bad, (await register(bad)).status]).toEqual([bad, 400]);
  });

  it('a página de senha não abre dentro de outro site', async () => {
    const { client_id } = (await (await register('https://claude.ai/api/mcp/auth_callback')).json()) as { client_id: string };
    const q = new URLSearchParams({ response_type: 'code', client_id, redirect_uri: 'https://claude.ai/api/mcp/auth_callback', scope: 'mcp:read', state: 's', code_challenge: 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM', code_challenge_method: 'S256' });
    const r = await raw(`${APP}/authorize?${q}`);
    expect(r.status).toBe(200);
    expect(r.headers.get('Content-Security-Policy')).toContain("frame-ancestors 'none'");
    expect(r.headers.get('X-Frame-Options')).toBe('DENY');
    expect(await r.text()).toContain('quer acessar o seu portal');
  });
});

describe('erros inesperados', () => {
  it('viram uma mensagem simples, sem detalhes internos', async () => {
    const r = await call('/boards', { method: 'POST', body: 'isto não é json', headers: await session() });
    expect(r.status).toBeGreaterThanOrEqual(400);
    const t = await r.text();
    expect(JSON.parse(t).error).toBeTruthy();
    expect(t).not.toMatch(/SyntaxError|Unexpected token|at \w+/);
  });
});
