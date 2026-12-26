import { env } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { runBackup } from '../src/backup';
import { toSql } from '../scripts/restaurar.mjs';
import { TOKEN, seedClient } from './helpers';

/** GitHub de mentira: guarda o último commit e conta as chamadas */
function fakeGithub(o: { private?: boolean } = {}) {
  const files: Record<string, { sha: string; content: string }> = {};
  const calls: string[] = [];
  let pending: { path: string; content: string }[] = [];
  const sha = async (c: string) => {
    const b = new TextEncoder().encode(c);
    const d = await crypto.subtle.digest('SHA-1', new Uint8Array([...new TextEncoder().encode(`blob ${b.length}\0`), ...b]));
    return [...new Uint8Array(d)].map((x) => x.toString(16).padStart(2, '0')).join('');
  };
  vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
    const path = url.replace('https://api.github.com/repos/teste/teste', '');
    const method = init.method ?? 'GET';
    calls.push(`${method} ${path}`);
    const body = init.body ? JSON.parse(String(init.body)) : null;
    if (path === '') return Response.json({ private: o.private ?? true, default_branch: 'main' });
    if (path === '/git/ref/heads/main') return Response.json({ object: { sha: 'commit0' } });
    if (path === '/git/commits/commit0') return Response.json({ tree: { sha: 'tree0' } });
    if (path.startsWith('/git/trees/tree0')) return Response.json({ truncated: false, tree: Object.entries(files).map(([p, f]) => ({ path: p, type: 'blob', sha: f.sha })) });
    if (method === 'POST' && path === '/git/trees') return (pending = body.tree), Response.json({ sha: 'tree1' });
    if (method === 'POST' && path === '/git/commits') return Response.json({ sha: 'commit1' });
    if (method === 'PATCH' && path === '/git/refs/heads/main') {
      for (const f of pending) files[f.path] = { sha: await sha(f.content), content: f.content };
      return Response.json({});
    }
    return new Response('?', { status: 404 });
  });
  return { files, calls };
}
const run = () => runBackup({ ...env, GITHUB_TOKEN: 'x' });
const tables = (files: Record<string, { content: string }>) =>
  Object.fromEntries(Object.entries(files).filter(([p]) => p.startsWith('dados/tabelas/')).map(([p, f]) => [p.slice(14, -5), JSON.parse(f.content)]));

describe('backup', () => {
  beforeEach(seedClient);
  afterEach(() => void vi.unstubAllGlobals());

  it('leva todas as tabelas, menos as de acesso, e a lista de arquivos', async () => {
    await env.FILES.put('clients/c_1/logo', 'imagem');
    const gh = fakeGithub();
    expect((await run()).ok).toBe(true);
    const all = (await env.DB.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%'").all<{ name: string }>()).results.map((r) => r.name);
    expect(Object.keys(tables(gh.files)).sort()).toEqual(all.filter((n) => !['sessions', 'login_attempts', 'unlock_attempts', 'd1_migrations', 'mail_seen', 'ai_chats', 'ai_messages', 'ai_calls'].includes(n)).sort());
    expect(tables(gh.files).clients[0]).toMatchObject({ id: 'c_1', fee_cents: 123456, share_token: TOKEN('a') });
    expect(JSON.parse(gh.files['dados/arquivos.json'].content)).toEqual([expect.objectContaining({ key: 'clients/c_1/logo', size: 6 })]);
    expect(gh.files['inbox.md'].content).toContain('TAREFA-INTERNA');
  });

  it('cabe no limite do plano grátis e só grava o que mudou', async () => {
    const gh = fakeGithub();
    await run();
    expect(gh.calls.length).toBeLessThanOrEqual(8);
    const second = await run();
    expect(second.written).toBeLessThanOrEqual(1); // só o LEIA-ME, que tem a data
  });

  it('lê todas as tabelas numa ida só ao banco: tabela nova não gasta o limite de consultas', async () => {
    fakeGithub();
    let trips = 0;
    const stmt = (st: D1PreparedStatement): D1PreparedStatement =>
      new Proxy(st, { get: (t, k) => (['all', 'first', 'run', 'raw'].includes(String(k)) ? (...a: never[]) => (trips++, (t as any)[k](...a)) : k === 'bind' ? (...a: never[]) => stmt((t as any).bind(...a)) : (t as any)[k]) });
    const DB = { prepare: (q: string) => stmt(env.DB.prepare(q)), batch: (b: D1PreparedStatement[]) => (trips++, env.DB.batch(b)) } as unknown as D1Database;
    expect((await runBackup({ ...env, DB, GITHUB_TOKEN: 'x' })).ok).toBe(true);
    expect(trips).toBeLessThanOrEqual(20);
  });

  it('nunca grava num repositório público', async () => {
    const gh = fakeGithub({ private: false });
    expect((await run()).ok).toBe(false);
    expect(gh.calls).toEqual(['GET ']);
  });

  it('restaura: apagar tudo e aplicar o backup devolve o banco idêntico', async () => {
    const long = "aspas ' e quebra\nde linha; ponto e vírgula — " + 'ç'.repeat(150_000); // passa do limite de 100 KB por comando
    await env.DB.prepare("INSERT INTO mindmaps (id, title, data_json, created_at, updated_at) VALUES ('m_1', 'Mapa', ?, 1, 1)").bind(long).run();
    const gh = fakeGithub();
    await run();
    const before = tables(gh.files);
    const sql: string[] = toSql(before);
    expect(Math.max(...sql.map((s) => new TextEncoder().encode(s).length))).toBeLessThan(100_000);
    for (const t of Object.keys(before)) await env.DB.prepare(`DELETE FROM "${t}"`).run().catch(() => {});
    await env.DB.batch(sql.map((s) => env.DB.prepare(s)));
    const again = fakeGithub();
    await run();
    expect(tables(again.files)).toEqual(before);
  });
});
