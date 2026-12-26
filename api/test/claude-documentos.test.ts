import { env } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { monthSpent } from '../src/ai-usage';
import { CFM_2336 } from '../src/cfm-2336';
import { type Block, sse } from './claude-falso';
import { call, seedClient, session } from './helpers';

const e = env as any;
const real = globalThis.fetch;
let h: Record<string, string>;
let reply: { content: Block[]; stop?: string } | number;
let log: string[]; // chamadas à API, na ordem
let body: any;
beforeEach(async () => {
  await seedClient();
  await env.DB.batch(['ai_usage', 'scripts', 'activity'].map((t) => env.DB.prepare(`DELETE FROM ${t}`)));
  h = await session();
  e.ANTHROPIC_API_KEY = 'sk-ant-SEGREDO';
  log = [];
  body = null;
  vi.stubGlobal('fetch', async (input: any, init?: any) => {
    const url = new URL(String(input?.url ?? input));
    if (url.host !== 'api.anthropic.com') return real(input, init);
    const method = init?.method ?? input.method;
    log.push(`${method} ${url.pathname}`);
    if (url.pathname === '/v1/files') return Response.json({ id: 'file_1', type: 'file', filename: 'manual.pdf', mime_type: 'application/pdf', size_bytes: 9, created_at: '2026-12-26T00:00:00Z' });
    if (url.pathname.startsWith('/v1/files/')) return Response.json({ id: 'file_1', type: 'file_deleted' });
    body = JSON.parse(init.body);
    if (typeof reply === 'number') return Response.json({ type: 'error', error: { type: 'x', message: 'x' } }, { status: reply, headers: { 'x-should-retry': 'false' } });
    return new Response(sse(reply), { headers: { 'Content-Type': 'text/event-stream' } });
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  delete e.ANTHROPIC_API_KEY;
});
const last = async (r: Response) => JSON.parse((await r.text()).trim().split('\n').at(-1)!);
const upload = (content: string, pages = '12', name = 'Manual da marca.pdf') => {
  const fd = new FormData();
  fd.append('file', new File([content], name, { type: 'application/pdf' }));
  fd.append('paginas', pages);
  return call('/clients/c_1/manual', { method: 'POST', headers: h, body: fd });
};
const client = () => env.DB.prepare("SELECT manual_key, manual_name, manual_size, manual_pages, manual_summary FROM clients WHERE id = 'c_1'").first<any>();
const read = async () => last(await call('/ai/manual/c_1', { method: 'POST', headers: h }));

describe('manual de marca', () => {
  it('guarda só PDF de verdade, troca o anterior e apaga', async () => {
    expect((await upload('<html>')).status).toBe(415);
    expect((await upload('%PDF-1.7 a', '200')).status).toBe(413);
    expect((await upload('%PDF-1.7 a')).status).toBe(200);
    const a = await client();
    expect(a).toMatchObject({ manual_name: 'Manual da marca.pdf', manual_size: 10, manual_pages: 12 });
    await upload('%PDF-1.7 bb');
    const b = await client();
    expect(await env.FILES.head(a.manual_key)).toBeNull();
    expect(await env.FILES.head(b.manual_key)).not.toBeNull();
    const c = ((await (await call('/clients/c_1', { headers: h })).json()) as any).client;
    expect(c).toMatchObject({ manual_name: 'Manual da marca.pdf' });
    expect(c.manual_url).toContain('/files/');
    expect((await call('/clients/c_1/manual', { method: 'DELETE', headers: h })).status).toBe(200);
    expect(await env.FILES.head(b.manual_key)).toBeNull();
    expect(await client()).toMatchObject({ manual_key: null, manual_size: 0 });
  });

  it('o resumo volta como rascunho, sem gravar, e o arquivo sai da Anthropic', async () => {
    await upload('%PDF-1.7 a');
    reply = { content: [{ type: 'text', text: '**Tom:** sóbrio' }] };
    expect(await read()).toMatchObject({ t: 'fim', resumo: '**Tom:** sóbrio' });
    expect((await client()).manual_summary).toBe('');
    expect(log).toEqual(['POST /v1/files', 'POST /v1/messages', 'DELETE /v1/files/file_1']);
    expect(body.messages[0].content[0]).toMatchObject({ type: 'document', source: { type: 'file', file_id: 'file_1' } });
    expect(await monthSpent(env)).toBe(3000);
    expect((await call('/clients/c_1', { method: 'PATCH', headers: h, body: JSON.stringify({ manual_summary: 'Tom sóbrio' }) })).status).toBe(200);
    expect((await client()).manual_summary).toBe('Tom sóbrio');
  });

  it('o arquivo sai da Anthropic mesmo quando a leitura falha ou é recusada', async () => {
    await upload('%PDF-1.7 a');
    for (const r of [400, 529, { content: [{ type: 'text', text: 'x' }], stop: 'refusal' }, { content: [{ type: 'text', text: 'x' }], stop: 'max_tokens' }] as const) {
      log = [];
      reply = r as any;
      expect((await read()).t).toBe('erro');
      expect(log.at(-1)).toBe('DELETE /v1/files/file_1');
    }
  });

  it('sem manual, sem chave ou acima do teto: não chama', async () => {
    expect((await call('/ai/manual/c_1', { method: 'POST', headers: h })).status).toBe(404);
    await upload('%PDF-1.7 a');
    await env.DB.prepare("INSERT INTO ai_usage (at, month, kind, model, cost) VALUES (1, ?, 'conversa', 'm', 9990000)").bind(new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 7)).run();
    expect((await read()).v).toMatch(/teto/);
    delete e.ANTHROPIC_API_KEY;
    expect((await call('/ai/manual/c_1', { method: 'POST', headers: h })).status).toBe(409);
    expect(log).toEqual([]);
  });
});

describe('verificador CFM', () => {
  const REGRA = 'revelar resultados comprováveis de tratamentos e procedimentos desde que não identifique pacientes';
  beforeEach(() =>
    env.DB.prepare("INSERT INTO scripts (id, client_id, title, format, body_md, caption, hashtags, created_at, updated_at) VALUES ('s_1', 'c_1', 'Roteiro', 'reels', '**Gancho**\nO *melhor* tratamento,\ncom resultado garantido.', 'Legenda aqui', '#saude', 1, 1)").run(),
  );
  const check = async () => last(await call('/ai/cfm/s_1', { method: 'POST', headers: h }));
  const json = (o: unknown) => ({ content: [{ type: 'text', text: JSON.stringify(o) }] });
  const f = (x: object) => ({ trecho: '', artigo: 9, regra: '', risco: 'alto', motivo: 'm', sugestao: 's', ...x });

  it('a norma oficial vai inteira nas instruções, e o roteiro como texto a analisar', async () => {
    reply = json({ resumo: 'Tudo certo', achados: [] });
    expect(await check()).toMatchObject({ t: 'fim', resumo: 'Tudo certo', achados: [] });
    expect(CFM_2336.match(/^Art\. \d+/gm)).toHaveLength(14);
    expect(body.system[0].text).toContain(CFM_2336);
    expect(JSON.stringify(body.messages)).toContain('resultado garantido');
    expect(body.output_config.format).toMatchObject({ type: 'json_schema', schema: { additionalProperties: false } });
    // só avisa: nada muda no roteiro
    expect(await env.DB.prepare("SELECT status, updated_at FROM scripts WHERE id = 's_1'").first()).toMatchObject({ updated_at: 1 });
  });

  it('trecho e regra só aparecem entre aspas se existirem de verdade', async () => {
    reply = json({
      resumo: 'r',
      achados: [f({ trecho: 'O melhor tratamento, com resultado garantido', regra: REGRA }), f({ trecho: 'frase que não está no roteiro', regra: 'regra inventada pelo modelo' }), f({ trecho: 'Legenda aqui' })],
    });
    const { achados } = await check();
    expect(achados.map((a: any) => [a.trecho, a.regra])).toEqual([
      ['O melhor tratamento, com resultado garantido', REGRA],
      ['', ''],
      ['Legenda aqui', ''],
    ]);
  });

  it('resposta com defeito, cortada ou recusada vira aviso, nunca "sem problemas"', async () => {
    for (const r of [{ ...json({}), stop: 'schema_enforcement_failed' }, { content: [{ type: 'text', text: '{"resumo":' }], stop: 'max_tokens' }, { content: [{ type: 'text', text: 'oi' }] }, { ...json({}), stop: 'refusal' }, json({ resumo: 'x' })]) {
      reply = r as any;
      const x = await check();
      expect(x.t).toBe('erro');
      expect(x.achados).toBeUndefined();
    }
  });

  it('roteiro vazio ou inexistente não gasta', async () => {
    await env.DB.prepare("UPDATE scripts SET body_md = '', caption = ''").run();
    expect((await call('/ai/cfm/s_1', { method: 'POST', headers: h })).status).toBe(400);
    expect((await call('/ai/cfm/nada', { method: 'POST', headers: h })).status).toBe(404);
    expect(log).toEqual([]);
  });
});
