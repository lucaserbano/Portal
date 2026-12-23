import { env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { clientMarkdown } from '../src/markdown';
import { CLIENT, TOKEN, call, now, raw, seedClient, session } from './helpers';

export const ask = async (method: string, path: string, body?: object) => {
  const r = await call(path, { method, headers: await session(), body: body && JSON.stringify(body) });
  return { status: r.status, body: (await r.json()) as any };
};

describe('texto do roteiro para o cliente', () => {
  it('mantém a formatação e tira menções internas e HTML', () => {
    expect(clientMarkdown('**Gancho** [@Ana](person:pe_1) viu [Tarefa X](task:t_1)<br>e <mark data-color="#ffd1e4">isto</mark> <u>aqui</u>')).toBe('**Gancho** @Ana viu Tarefa X\ne ==isto== aqui');
  });
  it('não engole texto com sinal de menor', () => {
    expect(clientMarkdown('IMC < 25 é o alvo, e eu <3 isso')).toBe('IMC < 25 é o alvo, e eu <3 isso');
  });
});

describe('aprovação de um post pronto', () => {
  beforeEach(seedClient);
  it('leva o texto inteiro do roteiro; o tema sem roteiro não leva nada', async () => {
    const t = now();
    await env.DB.batch([
      env.DB.prepare("INSERT INTO scripts (id, client_id, theme_id, title, body_md, caption, created_at, updated_at) VALUES ('s_1', 'c_1', 'th_1', 'R', '**Cena 1** [@Ana](person:pe_1)', 'legenda', ?, ?)").bind(t, t),
      env.DB.prepare("UPDATE approvals SET items_json = ?").bind(JSON.stringify([{ id: 'th_1', title: 'Tema 1', kind: 'post' }])),
    ]);
    const get = async () => ((await (await raw(`${CLIENT}/api/public/a/${TOKEN('d')}`)).json()) as any).items[0];
    expect(await get()).toMatchObject({ kind: 'post', script: '**Cena 1** @Ana', caption: 'legenda' });
    await env.DB.prepare('UPDATE approvals SET items_json = ?').bind(JSON.stringify([{ id: 'th_1', title: 'Tema 1', kind: 'tema' }])).run();
    expect((await get()).script).toBe('');
  });
});

describe('formulários enviados a um cliente', () => {
  beforeEach(seedClient);
  it('o portal envia, lista e retira', async () => {
    const { body } = await ask('POST', '/clients/c_1/forms', { form_id: 'f_1' });
    expect((await ask('POST', '/clients/c_1/forms', { form_id: 'f_1' })).status).toBe(409); // já está pendente
    expect((await ask('POST', '/clients/c_1/forms', { form_id: 'f_x' })).status).toBe(404);
    expect((await ask('GET', '/clients/c_1/forms')).body.assignments).toEqual([expect.objectContaining({ id: body.id, form_id: 'f_1', title: 'Briefing', answered_at: null })]);
    await ask('DELETE', `/assignments/${body.id}`);
    expect((await ask('GET', '/clients/c_1/forms')).body.assignments).toEqual([]);
  });
});
