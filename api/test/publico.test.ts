import { env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { signedUrl } from '../src/files';
import { CLIENT, TOKEN, call, keys, raw, seedClient } from './helpers';

// como o cliente abre: pelo endereço dos clientes
const json = async (path: string) => {
  const r = await raw(`${CLIENT}/api${path}`);
  return { status: r.status, text: await r.clone().text(), body: (await r.json()) as any };
};
const TASK = ['checklist', 'description', 'done_at', 'due_at', 'progress', 'stage', 'title', 'updated_at'];
/** nada disto pode aparecer em página de cliente */
const SECRETS = ['ANOTACAO-INTERNA', '123456', 'fee_cents', 'due_day', 'TAREFA-INTERNA', 'DESCRICAO-OCULTA', 'share_token', 'report_token'];
const clean = (text: string) => SECRETS.filter((s) => text.includes(s));

describe('páginas do cliente: só os campos combinados', () => {
  beforeEach(seedClient);

  it('/c lista só as tarefas visíveis', async () => {
    const r = await json(`/public/c/${TOKEN('a')}`);
    expect(keys(r.body)).toEqual(['brand', 'client', 'now', 'tasks']);
    expect(r.body.tasks.map((t: any) => t.title)).toEqual(['Tarefa visível']);
    expect(keys(r.body.tasks[0])).toEqual(TASK);
    expect(clean(r.text)).toEqual([]);
  });

  it('/t mostra uma tarefa, sem a descrição quando ela não foi liberada', async () => {
    const r = await json(`/public/t/${TOKEN('c')}`);
    expect(keys(r.body)).toEqual(['brand', 'now', 'task']);
    expect(keys(r.body.task)).toEqual(TASK);
    expect(clean(r.text)).toEqual([]);
  });

  it('/a mostra a aprovação', async () => {
    const r = await json(`/public/a/${TOKEN('d')}`);
    expect(keys(r.body)).toEqual(['brand', 'client', 'closed', 'feed', 'intro', 'items', 'kind', 'responded_at', 'response', 'title']);
    expect(keys(r.body.items[0])).toEqual(['caption', 'cover', 'format', 'hashtags', 'id', 'images', 'kind', 'notes', 'pillar', 'publish_at', 'script', 'status', 'title']);
    expect(clean(r.text)).toEqual([]);
  });

  it('/r mostra agenda e métricas', async () => {
    const r = await json(`/public/r/${TOKEN('b')}`);
    expect(keys(r.body)).toEqual(['agenda', 'brand', 'client', 'connected', 'done', 'handle', 'metrics', 'month', 'months', 'now', 'period', 'posts']);
    expect(keys(r.body.agenda)).toEqual(['profile', 'themes', 'today']);
    expect(clean(r.text)).toEqual([]);
  });

  it('/f mostra o formulário', async () => {
    const r = await json('/public/forms/briefing');
    expect(keys(r.body)).toEqual(['brand', 'form']);
    expect(keys(r.body.form)).toEqual(['description', 'fields', 'open', 'thanks', 'title']);
    expect(clean(r.text)).toEqual([]);
  });

  it('links errados, malformados ou de cliente arquivado dão 404', async () => {
    for (const p of ['c', 't', 'a', 'r']) {
      expect((await call(`/public/${p}/${TOKEN('f')}`)).status).toBe(404);
      expect((await call(`/public/${p}/curto`)).status).toBe(404);
    }
    await env.DB.prepare('UPDATE clients SET archived = 1').run();
    for (const [p, t] of [['c', 'a'], ['a', 'd'], ['r', 'b']]) expect((await call(`/public/${p}/${TOKEN(t)}`)).status).toBe(404);
  });

  it('aprovar um tema atualiza só os itens do pedido', async () => {
    const r = await call(`/public/a/${TOKEN('d')}`, { method: 'POST', body: JSON.stringify({ items: { th_1: { ok: true, note: '' }, th_outro: { ok: true } } }) });
    expect(r.status).toBe(200);
    expect(await env.DB.prepare("SELECT client_ok, status FROM themes WHERE id = 'th_1'").first()).toEqual({ client_ok: 1, status: 'aprovado' });
  });

  it('formulário valida, grava e limita envios seguidos', async () => {
    const send = (answers: unknown) => call('/public/forms/briefing', { method: 'POST', body: JSON.stringify({ answers }), ip: '10.1.1.1' });
    expect((await send({})).status).toBe(400);
    for (let i = 0; i < 10; i++) expect((await send({ q1: 'Ana' })).status).toBe(200);
    expect((await send({ q1: 'Ana' })).status).toBe(429);
  });
});

describe('arquivos com link assinado', () => {
  const open = (url: string) => raw(url);

  it('abre com a assinatura certa, isolado e sem adivinhar tipo', async () => {
    await env.FILES.put('tasks/a/b', 'conteudo', { httpMetadata: { contentType: 'text/html' } });
    const r = await open(await signedUrl(env, CLIENT, 'tasks/a/b'));
    expect(r.status).toBe(200);
    expect(await r.text()).toBe('conteudo');
    expect(r.headers.get('Content-Security-Policy')).toContain('sandbox');
    expect(r.headers.get('X-Content-Type-Options')).toBe('nosniff');
  });

  it('recusa assinatura trocada, vencida, ausente ou de outro arquivo', async () => {
    await env.FILES.put('tasks/a/b', 'conteudo');
    const good = new URL(await signedUrl(env, CLIENT, 'tasks/a/b'));
    const bad = (f: (u: URL) => void) => {
      const u = new URL(good);
      f(u);
      return open(u.toString());
    };
    expect((await bad((u) => u.searchParams.set('s', 'x'))).status).toBe(403);
    expect((await bad((u) => u.searchParams.delete('s'))).status).toBe(403);
    expect((await bad((u) => u.searchParams.set('e', '1'))).status).toBe(403);
    expect((await bad((u) => (u.pathname = u.pathname.replace(encodeURIComponent('tasks/a/b'), encodeURIComponent('tasks/a/c'))))).status).toBe(403);
  });
});
