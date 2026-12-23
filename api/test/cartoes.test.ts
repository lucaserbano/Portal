import { env } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { addDays } from '../src/day';
import { today } from '../src/lib/base';
import { call, now, seedClient, session } from './helpers';

const e = env as any;
let h: Record<string, string>;
let mails: any[];
let mailOk: boolean;
beforeEach(async () => {
  await seedClient();
  h = await session();
  e.RESEND_API_KEY = 'x';
  e.NOTIFY_EMAIL = 'contato@ars.teste';
  mails = [];
  mailOk = true;
  vi.stubGlobal('fetch', async (_u: string, i: RequestInit) => (mails.push(JSON.parse(String(i.body))), new Response('{}', { status: mailOk ? 200 : 500 })));
});
afterEach(() => (vi.unstubAllGlobals(), delete e.RESEND_API_KEY, delete e.NOTIFY_EMAIL));

const card = (action: unknown, x: Record<string, unknown> = {}) => {
  const r: Record<string, unknown> = { id: 'it_abc', run_id: 'r', agent: 'secretario', day: today(), kind: 'acao', title: 'Cartão', action_json: action ? JSON.stringify(action) : null, created_at: now(), updated_at: now(), ...x };
  return env.DB.prepare(`INSERT INTO agent_items (${Object.keys(r).join(',')}) VALUES (${Object.keys(r).map(() => '?').join(',')})`).bind(...Object.values(r)).run();
};
const act = (body: unknown = {}, id = 'it_abc') => call(`/agent-items/${id}/do`, { method: 'POST', headers: h, body: JSON.stringify(body) });
const set = (body: unknown, id = 'it_abc') => call(`/agent-items/${id}`, { method: 'PATCH', headers: h, body: JSON.stringify(body) });
const item = () => env.DB.prepare("SELECT * FROM agent_items WHERE id = 'it_abc'").first<any>();
const count = (t: string, w = '1=1') => env.DB.prepare(`SELECT COUNT(*) AS n FROM ${t} WHERE ${w}`).first<number>('n');

describe('fazer o que o cartão sugere', () => {
  it('cria a tarefa uma vez só, mesmo com dois toques', async () => {
    await card({ tipo: 'criar_tarefa', titulo: 'Ligar para Ana', descricao: 'Sobre o logo', prazo: '2027-01-05' }, { client_id: 'c_1' });
    const r = await Promise.all([act(), act()]);
    expect(r.map((x) => x.status).sort()).toEqual([200, 409]);
    expect(await env.DB.prepare("SELECT * FROM tasks WHERE title = 'Ligar para Ana'").first<any>()).toMatchObject({ description_md: 'Sobre o logo', client_id: 'c_1', due_at: Date.parse('2027-01-05T12:00:00-03:00') / 1000 });
    expect(await count('tasks', "title = 'Ligar para Ana'")).toBe(1);
    expect(await item()).toMatchObject({ state: 'feito', result: 'Tarefa criada no Inbox.' });
    expect((await act()).status).toBe(409);
  });

  it('dá para ajustar o texto antes', async () => {
    await card({ tipo: 'criar_tarefa', titulo: 'A' });
    await act({ titulo: 'Título melhor' });
    expect(await count('tasks', "title = 'Título melhor'")).toBe(1);
  });

  it('muda o prazo e guarda no histórico; tarefa apagada avisa', async () => {
    await card({ tipo: 'mudar_prazo', tarefa_id: 't_priv', prazo: '2027-01-05' });
    expect((await act()).status).toBe(200);
    expect(await env.DB.prepare("SELECT due_at FROM tasks WHERE id = 't_priv'").first('due_at')).toBe(Date.parse('2027-01-05T12:00:00-03:00') / 1000);
    expect(await count('task_history', "task_id = 't_priv' AND field = 'due_at'")).toBe(1);
    await card({ tipo: 'mudar_prazo', tarefa_id: 'sumiu', prazo: '2027-01-05' }, { id: 'it_x' });
    expect((await act({}, 'it_x')).status).toBe(409);
    expect(await env.DB.prepare("SELECT state FROM agent_items WHERE id = 'it_x'").first('state')).toBe('novo');
  });

  it('aceita o tema, marcado como sugestão do conteudista', async () => {
    await card({ tipo: 'aceitar_tema', cliente_id: 'c_1', titulo: 'Febre', formato: 'carrossel', linha: 'Educativo', ideia: 'Quando ir ao PS' }, { agent: 'conteudista' });
    expect((await act()).status).toBe(200);
    expect(await env.DB.prepare("SELECT * FROM themes WHERE title = 'Febre'").first<any>()).toMatchObject({ client_id: 'c_1', format: 'carrossel', pillar: 'Educativo', notes: 'Quando ir ao PS', status: 'ideia', source: 'conteudista' });
  });

  it('responde o e-mail para quem escreveu, na mesma conversa, com cópia para a caixa', async () => {
    await env.DB.prepare("INSERT INTO mail_seen (id, message_id, from_addr, subject, seen_at) VALUES ('ml_1', '<a@b>', 'ana@exemplo.com', 'Dúvida', 1)").run();
    await card({ tipo: 'responder_email', mensagem_id: 'ml_1', texto: 'Olá', para: 'ana@exemplo.com', assunto: 'Re: Dúvida' }, { agent: 'carteiro' });
    mailOk = false;
    expect((await act()).status).toBe(502);
    expect(await item()).toMatchObject({ state: 'novo' });
    mailOk = true;
    // o corpo do pedido não troca o destinatário
    expect((await act({ texto: 'Olá, Ana!', para: 'golpe@x.com' })).status).toBe(200);
    expect(mails.at(-1)).toMatchObject({ to: ['ana@exemplo.com'], bcc: ['contato@ars.teste'], subject: 'Re: Dúvida', text: 'Olá, Ana!', headers: { 'In-Reply-To': '<a@b>', References: '<a@b>' } });
    expect(await env.DB.prepare('SELECT replied_at FROM mail_seen').first('replied_at')).toBeTruthy();
  });

  it('duas respostas ao mesmo tempo enviam um e-mail', async () => {
    await env.DB.prepare("INSERT INTO mail_seen (id, message_id, from_addr, subject, seen_at) VALUES ('ml_1', '', 'ana@exemplo.com', 'Dúvida', 1)").run();
    await card({ tipo: 'responder_email', mensagem_id: 'ml_1', texto: 'Olá', para: 'ana@exemplo.com', assunto: 'Re: Dúvida' });
    await Promise.all([act(), act()]);
    expect(mails).toHaveLength(1);
    expect(mails[0].headers).toBeUndefined();
  });

  it('mensagem para o cliente: só abre a conversa, nada é enviado', async () => {
    await env.DB.prepare("UPDATE clients SET contact_phone = '(41) 99999-0000'").run();
    await card({ tipo: 'mensagem_cliente', cliente_id: 'c_1', texto: 'Oi! Tudo bem?' }, { client_id: 'c_1' });
    const day = (await (await call('/day', { headers: h })).json()) as any;
    expect(day.items[0]).toMatchObject({ phone: '5541999990000' });
    expect((await act()).status).toBe(200);
    expect(mails).toHaveLength(0);
    expect(await item()).toMatchObject({ state: 'feito' });
  });

  it('um cartão que ficou preso no meio pode ser tocado de novo depois de 2 minutos', async () => {
    await card({ tipo: 'criar_tarefa', titulo: 'Presa' }, { state: 'fazendo' });
    expect((await act()).status).toBe(409);
    await env.DB.prepare('UPDATE agent_items SET updated_at = updated_at - 200').run();
    expect((await act()).status).toBe(200);
  });
});

describe('decidir sem fazer', () => {
  it('adia para amanhã ou outro dia, descarta, conclui e desfaz', async () => {
    await card(null);
    await set({ state: 'adiado' });
    expect(await item()).toMatchObject({ state: 'adiado', until_day: addDays(today(), 1) });
    await set({ state: 'adiado', until: '2999-01-01' });
    expect((await item()).until_day).toBe('2999-01-01');
    await set({ state: 'descartado' });
    expect((await item()).state).toBe('descartado');
    await set({ state: 'novo' });
    expect(await item()).toMatchObject({ state: 'novo', until_day: null, decided_at: null });
    await set({ state: 'feito' });
    expect((await item()).state).toBe('feito');
  });

  it('o que já foi feito não volta; valores estranhos são recusados', async () => {
    await card({ tipo: 'criar_tarefa', titulo: 'A' });
    expect((await set({ state: 'fazendo' })).status).toBe(400);
    expect((await set({ state: 'adiado', until: '2027-02-31' })).status).toBe(400);
    expect((await set({ state: 'novo' }, 'nada')).status).toBe(409);
    await act();
    expect((await set({ state: 'novo' })).status).toBe(409);
    expect((await act({}, 'nada')).status).toBe(409);
  });
});
