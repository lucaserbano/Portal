import { env } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { total } from '../src/proposals';
import { CLIENT, TOKEN, call, keys, raw, seedClient, session } from './helpers';

const at = (iso: string) => vi.useFakeTimers({ now: new Date(iso), toFake: ['Date'] });
const ask = async (method: string, path: string, body?: object) => {
  const r = await call(path, { method, headers: await session(), body: body && JSON.stringify(body) });
  return { status: r.status, body: (await r.json()) as any };
};
const pub = async (path: string, body?: object) => {
  const r = await raw(`${CLIENT}/api/public/p/${path}`, { method: body ? 'POST' : 'GET', body: body && JSON.stringify(body), ip: '10.1.1.1' });
  return { status: r.status, body: (await r.json()) as any };
};
const ITEMS = [{ title: 'Posicionamento', detail: 'Diagnóstico', cents: 300000 }, { title: 'Identidade visual', detail: '', cents: 200001 }];
/** Orçamento para um contato novo; devolve o id e o código do link */
async function make(status = 'enviado', extra: object = {}) {
  const { body } = await ask('POST', '/proposals', { title: 'Marca pessoal', contact_name: 'Dra. Nova' });
  await ask('PATCH', `/proposals/${body.id}`, { items: ITEMS, discount_cents: 1, valid_until: '2027-01-31', deadline_days: 60, notes: 'MARGEM-INTERNA', contact_email: 'nova@exemplo.com', status, ...extra });
  const p = (await ask('GET', `/proposals/${body.id}`)).body.proposal;
  return { id: body.id as string, token: p.url.split('/p/')[1] as string, version: p.version as number };
}

describe('orçamento', () => {
  beforeEach(async () => {
    await seedClient();
    at('2027-01-10T15:00:00Z');
  });
  afterEach(() => (vi.useRealTimers(), vi.restoreAllMocks()));

  it('soma os itens e nunca fica negativo com o desconto', () => {
    expect(total({ items: ITEMS, discount_cents: 1 })).toBe(500000);
    expect(total({ items: ITEMS, discount_cents: 900000 })).toBe(0);
  });

  it('a página mostra só o que o cliente pode ver', async () => {
    const { token } = await make();
    const { status, body } = await pub(token);
    expect(status).toBe(200);
    expect(keys(body)).toEqual(['art', 'city', 'contact', 'deadline_days', 'discount_cents', 'installments', 'intro', 'items', 'sent_on', 'state', 'title', 'total_cents', 'valid_until', 'version']);
    expect(body).toMatchObject({ contact: 'Dra. Nova', total_cents: 500000, installments: [250000, 250000], state: 'aberto', sent_on: '2027-01-10' });
    expect(JSON.stringify(body)).not.toMatch(/MARGEM-INTERNA|nova@exemplo|client_id|token/);
  });

  it('rascunho e link errado não abrem', async () => {
    const { token } = await make('rascunho');
    expect((await pub(token)).status).toBe(404);
    expect((await pub(`${token}/aceitar`, { name: 'x', version: 1 })).status).toBe(404);
    expect((await pub(TOKEN('f'))).status).toBe(404);
    expect((await pub('curto')).status).toBe(404);
  });

  it('aceitar vale uma vez, guarda o nome e avisa o dono', async () => {
    const { id, token, version } = await make();
    const mail = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json({ id: 'x' }));
    Object.assign(env, { RESEND_API_KEY: 'x', NOTIFY_EMAIL: 'dono@teste' });
    try {
      expect((await pub(`${token}/aceitar`, { name: '', version })).status).toBe(400);
      expect((await pub(`${token}/aceitar`, { name: 'Dra. Nova Silva', version })).status).toBe(200);
      // tocar de novo não dá erro nem troca o nome nem manda outro aviso
      expect((await pub(`${token}/aceitar`, { name: 'Outra', version })).status).toBe(200);
    } finally {
      Object.assign(env, { RESEND_API_KEY: undefined, NOTIFY_EMAIL: undefined });
    }
    expect((await ask('GET', `/proposals/${id}`)).body.proposal).toMatchObject({ status: 'aceito', accepted_name: 'Dra. Nova Silva' });
    expect((await pub(token)).body.state).toBe('aceito');
    const sent = mail.mock.calls.filter(([u]) => String(u).includes('resend'));
    expect(sent).toHaveLength(1);
    expect(JSON.parse(sent[0][1]!.body as string)).toMatchObject({ to: ['dono@teste'], subject: expect.stringContaining('Marca pessoal') });
  });

  it('quem leu uma versão antiga precisa recarregar antes de aceitar', async () => {
    const { id, token, version } = await make();
    await ask('PATCH', `/proposals/${id}`, { discount_cents: 0 });
    expect((await pub(`${token}/aceitar`, { name: 'Dra. Nova', version })).status).toBe(409);
    expect((await pub(token)).body.state).toBe('aberto');
    // anotação interna não muda a versão
    const v = (await pub(token)).body.version;
    await ask('PATCH', `/proposals/${id}`, { notes: 'ligar amanhã' });
    expect((await pub(token)).body.version).toBe(v);
  });

  it('vale até o fim do último dia, em Brasília; depois não dá para aceitar', async () => {
    const { token, version } = await make();
    at('2027-02-01T02:59:00Z');
    expect((await pub(token)).body.state).toBe('aberto');
    at('2027-02-01T03:01:00Z');
    expect((await pub(token)).body.state).toBe('vencido');
    expect((await pub(`${token}/aceitar`, { name: 'Dra. Nova', version })).status).toBe(409);
  });

  it('recusado fecha o aceite', async () => {
    const { id, token, version } = await make();
    await ask('PATCH', `/proposals/${id}`, { status: 'recusado' });
    expect((await pub(token)).body.state).toBe('encerrado');
    expect((await pub(`${token}/aceitar`, { name: 'Dra. Nova', version })).status).toBe(409);
  });

  it('aceito não muda de conteúdo; só a anotação', async () => {
    const { id } = await make('aceito');
    expect((await ask('PATCH', `/proposals/${id}`, { discount_cents: 5 })).status).toBe(409);
    expect((await ask('PATCH', `/proposals/${id}`, { notes: 'ok' })).status).toBe(200);
    // voltar atrás é possível enquanto não há contrato
    expect((await ask('PATCH', `/proposals/${id}`, { status: 'enviado' })).status).toBe(200);
  });

  it('não envia orçamento sem itens ou de valor zero', async () => {
    const { body } = await ask('POST', '/proposals', { title: 'Vazio', contact_name: 'X' });
    expect((await ask('PATCH', `/proposals/${body.id}`, { status: 'enviado' })).status).toBe(409);
    await ask('PATCH', `/proposals/${body.id}`, { items: ITEMS, discount_cents: 900000 });
    expect((await ask('PATCH', `/proposals/${body.id}`, { status: 'enviado' })).status).toBe(409);
  });

  it('limpa os itens e recusa datas e clientes que não existem', async () => {
    const { id } = await make('rascunho', { items: [{ title: ' A ', detail: 3, cents: '10.4' }, { title: '', cents: 5 }, { title: 'B', cents: -5 }] });
    expect((await ask('GET', `/proposals/${id}`)).body.proposal.items).toEqual([{ title: 'A', detail: '3', cents: 10 }, { title: 'B', detail: '', cents: 0 }]);
    expect((await ask('PATCH', `/proposals/${id}`, { valid_until: '2027-02-30' })).status).toBe(400);
    expect((await ask('PATCH', `/proposals/${id}`, { client_id: 'nada' })).status).toBe(404);
    expect((await ask('POST', '/proposals', { title: '' })).status).toBe(400);
  });

  it('do cliente: usa o nome dele e aparece na lista dele', async () => {
    const { body } = await ask('POST', '/proposals', { title: 'Site', client_id: 'c_1' });
    const { proposals } = (await ask('GET', '/proposals?client=c_1')).body;
    expect(proposals).toMatchObject([{ id: body.id, who: 'Cliente Teste', status: 'rascunho', total_cents: 0 }]);
    await make();
    expect((await ask('GET', '/proposals')).body.proposals).toHaveLength(2);
    expect((await ask('GET', '/proposals?client=c_1')).body.proposals).toHaveLength(1);
  });

  it('as imagens da marca vêm do R2; sem elas a página abre igual', async () => {
    const { token } = await make();
    expect((await pub(token)).body.art).toEqual({ logo: null, dark: null, cover: null });
    await env.FILES.put('site/ars/logo-claro.svg', '<svg/>');
    const { art } = (await pub(token)).body;
    expect(art.logo).toContain('/api/files/');
    expect(art.cover).toBeNull();
    await env.FILES.delete('site/ars/logo-claro.svg');
  });

  it('apaga rascunho, mas não um aceito', async () => {
    const a = await make('rascunho');
    expect((await ask('DELETE', `/proposals/${a.id}`)).status).toBe(200);
    const b = await make('aceito');
    expect((await ask('DELETE', `/proposals/${b.id}`)).status).toBe(409);
  });
});
