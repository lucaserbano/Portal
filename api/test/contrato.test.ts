import { env } from 'cloudflare:test';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { hasPermit, newCode, unlock } from '../src/access';
import { visibleContracts } from '../src/contracts';
import { CLIENT, call, keys, raw, seedClient, session } from './helpers';

const client = async () => (await env.DB.prepare("SELECT * FROM clients WHERE id = 'c_1'").first<any>())!;
const ask = async (method: string, path: string, body?: object) => {
  const r = await call(path, { method, headers: await session(), body: body && JSON.stringify(body) });
  return { status: r.status, body: (await r.json()) as any };
};
const upload = async (id: string, content: BlobPart, type = 'application/pdf') => {
  const fd = new FormData();
  fd.append('file', new File([content], 'c.pdf', { type }));
  return call(`/contracts/${id}/file`, { method: 'POST', headers: await session(), body: fd });
};
const make = async (status = 'assinado') => {
  const { body } = await ask('POST', '/clients/c_1/contracts', { title: 'Contrato 2027' });
  expect((await upload(body.id, '%PDF-1.7 conteudo')).status).toBe(200);
  await ask('PATCH', `/contracts/${body.id}`, { status, signed_on: '2027-01-05' });
  return body.id as string;
};

describe('contratos', () => {
  beforeEach(seedClient);

  it('só aceita PDF de verdade, até 20 MB', async () => {
    const { body } = await ask('POST', '/clients/c_1/contracts', { title: 'C' });
    expect((await upload(body.id, '<html>')).status).toBe(415);
    expect((await upload(body.id, new Uint8Array(20 * 1024 * 1024 + 1))).status).toBe(413);
    expect((await upload('ct_x', '%PDF-1.7')).status).toBe(404);
  });

  it('rascunho e contrato sem arquivo nunca aparecem para o cliente', async () => {
    await make('rascunho');
    await ask('POST', '/clients/c_1/contracts', { title: 'Sem arquivo' });
    expect(await visibleContracts(env, CLIENT, 'c_1')).toEqual([]);
    await make('assinado');
    const list = await visibleContracts(env, CLIENT, 'c_1');
    expect(list).toHaveLength(1);
    expect(keys(list[0])).toEqual(['signed_on', 'status', 'title', 'url']);
  });

  it('o link do arquivo dura poucos minutos e não fica guardado no navegador', async () => {
    await make();
    const [{ url }] = await visibleContracts(env, CLIENT, 'c_1');
    const left = Number(new URL(url).searchParams.get('e')) - Date.now() / 1000;
    expect(left).toBeGreaterThan(60);
    expect(left).toBeLessThanOrEqual(600);
    const r = await raw(url);
    expect(r.status).toBe(200);
    expect(r.headers.get('Content-Type')).toBe('application/pdf');
    expect(r.headers.get('Cache-Control')).toContain('no-store');
    // com "sandbox", o Safari não desenha o PDF; o tipo é conferido no envio e o nosniff impede virar página
    expect(r.headers.get('Content-Security-Policy')).not.toContain('sandbox');
    expect(r.headers.get('X-Content-Type-Options')).toBe('nosniff');
    vi.useFakeTimers({ now: Date.now() + 11 * 60_000, toFake: ['Date'] });
    try {
      expect((await raw(url)).status).toBe(403);
    } finally {
      vi.useRealTimers();
    }
  });

  it('trocar ou apagar o contrato apaga o arquivo antigo', async () => {
    const id = await make();
    const files = async () => (await env.FILES.list({ prefix: 'contracts/' })).objects.length;
    const before = await files();
    await upload(id, '%PDF-1.7 novo');
    expect(await files()).toBe(before);
    await ask('DELETE', `/contracts/${id}`);
    expect(await files()).toBe(before - 1);
  });
});

describe('código de acesso', () => {
  beforeEach(seedClient);

  it('nasce com 6 números, aparece uma vez e não fica guardado às claras', async () => {
    const { body } = await ask('POST', '/clients/c_1/access-code');
    expect(body.code).toMatch(/^\d{6}$/);
    expect(JSON.stringify(await client())).not.toContain(body.code);
  });

  it('o código certo abre; a permissão vence em 30 minutos e cai quando o código muda', async () => {
    const code = await newCode(env, 'c_1');
    const cl = await client();
    const r = await unlock(env, cl, ` ${code.slice(0, 3)} ${code.slice(3)} `, 'ip');
    if ('error' in r) throw new Error(r.error);
    expect(await hasPermit(env, cl, r.permit)).toBe(true);
    expect(await hasPermit(env, { ...cl, id: 'c_2' }, r.permit)).toBe(false);
    expect(await hasPermit(env, cl, r.permit + 'x')).toBe(false);
    expect(await hasPermit(env, cl, undefined)).toBe(false);
    vi.useFakeTimers({ now: Date.now() + 31 * 60_000, toFake: ['Date'] });
    expect(await hasPermit(env, cl, r.permit)).toBe(false);
    vi.useRealTimers();
    await newCode(env, 'c_1');
    expect(await hasPermit(env, await client(), r.permit)).toBe(false);
  });

  it('erra 5 vezes e espera, mesmo que depois acerte; outro aparelho continua podendo', async () => {
    const code = await newCode(env, 'c_1');
    const wrong = code === '000000' ? '111111' : '000000';
    const cl = await client();
    for (let i = 0; i < 5; i++) expect(await unlock(env, cl, wrong, 'ip-a')).toMatchObject({ status: 403 });
    expect(await unlock(env, cl, code, 'ip-a')).toMatchObject({ status: 429 });
    expect(await unlock(env, cl, code, 'ip-b')).toHaveProperty('permit');
  });

  it('trocando de IP, o link inteiro trava depois de 30 erros no dia', async () => {
    const code = await newCode(env, 'c_1');
    const wrong = code === '000000' ? '111111' : '000000';
    const cl = await client();
    for (let i = 0; i < 30; i++) await unlock(env, cl, wrong, `ip-${i}`);
    expect(await unlock(env, cl, code, 'ip-novo')).toMatchObject({ status: 429 });
  });

  it('sem código criado, nada abre', async () => {
    expect(await unlock(env, await client(), '', 'ip')).toMatchObject({ status: 409 });
  });
});
