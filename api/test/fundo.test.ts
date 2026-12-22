import { env } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { app } from '../src/app';
import { syncTasks } from '../src/caldav';
import { sendMail } from '../src/mail';
import { mcpHandler } from '../src/mcp';
import { pruneActivity } from '../src/activity';
import { APP, CLIENT, TOKEN, call, now, raw, seedClient, session } from './helpers';

afterEach(() => void vi.unstubAllGlobals());

describe('registro de atividade', () => {
  beforeEach(seedClient);
  const log = async (n: number) =>
    vi.waitFor(async () => {
      const r = (await env.DB.prepare('SELECT actor, route, entity, entity_id FROM activity ORDER BY id').all()).results;
      expect(r.length).toBe(n);
      return r;
    });

  it('anota quem fez: dono, Claude ou cliente', async () => {
    const h = await session();
    const { id } = (await (await call('/tasks', { method: 'POST', body: '{"title":"Nova"}', headers: h })).json()) as { id: string };
    await log(1);
    await call(`/tasks/${id}`, { method: 'PATCH', body: '{"title":"Outra"}', headers: h });
    await log(2);
    await raw(`${CLIENT}/api/public/a/${TOKEN('d')}`, { method: 'POST', body: '{"items":{}}' });
    await log(3);
    const ctx = { waitUntil: () => {}, passThroughOnException: () => {} } as unknown as ExecutionContext;
    const req = new Request(`${APP}/mcp`, { method: 'POST', body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'criar_tarefa', arguments: { titulo: 'Do Claude' } } }) });
    await mcpHandler.fetch(req, env, ctx);
    const all = await log(4);
    expect(all.slice(0, 3)).toEqual([
      { actor: 'dono', route: 'POST /tasks', entity: 'tasks', entity_id: id },
      { actor: 'dono', route: 'PATCH /tasks/:id', entity: 'tasks', entity_id: id },
      { actor: 'cliente', route: 'POST /public/a/:token', entity: 'approvals', entity_id: null },
    ]);
    expect(all[3]).toMatchObject({ actor: 'claude', route: 'POST /tasks' });
    expect(JSON.stringify(all)).not.toContain(TOKEN('d'));
  });

  it('não anota leituras, login nem pedidos recusados', async () => {
    const h = await session();
    await call('/boards', { headers: h });
    await call('/clients/c_1/approvals', { method: 'POST', body: '{"theme_ids":[]}', headers: h });
    await call('/auth/logout', { method: 'POST', headers: h });
    await new Promise((r) => setTimeout(r, 50));
    await log(0);
  });

  it('guarda um ano', async () => {
    await env.DB.prepare("INSERT INTO activity (at, actor, route, entity) VALUES (?, 'dono', 'x', 'x'), (?, 'dono', 'y', 'y')").bind(now() - 400 * 86400, now()).run();
    await pruneActivity(env);
    expect((await env.DB.prepare('SELECT route FROM activity').all()).results).toEqual([{ route: 'y' }]);
  });
});

describe('envio ao iCloud', () => {
  it('manda no máximo 15 por rodada, continua depois e não apaga o que faltou conferir', async () => {
    await env.DB.batch([
      env.DB.prepare('DELETE FROM tasks'),
      env.DB.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('caldav_pyle', 'https://caldav.icloud.com/x/')"),
      ...Array.from({ length: 40 }, (_, i) => env.DB.prepare('INSERT INTO tasks (id, title, due_at, created_at, updated_at) VALUES (?, ?, 1800000000, 1, 1)').bind(`t_${i}`, `T${i}`)),
      ...Array.from({ length: 40 }, (_, i) => env.DB.prepare("INSERT OR REPLACE INTO task_sync (task_id, hash, synced_at) VALUES (?, 'antigo', 1)").bind(`t_${i}`)),
    ]);
    const methods: string[] = [];
    vi.stubGlobal('fetch', async (_u: string, i: RequestInit) => (methods.push(i.method!), new Response(null, { status: 201 })));
    const e = { ...env, ICLOUD_EMAIL: 'x', ICLOUD_APP_PASSWORD: 'x' };
    const rounds = [await syncTasks(e, APP), await syncTasks(e, APP), await syncTasks(e, APP), await syncTasks(e, APP)];
    expect(rounds.map((r) => (r as { put: number }).put)).toEqual([15, 15, 10, 0]);
    expect(methods.every((m) => m === 'PUT')).toBe(true);
  });
});

describe('e-mail', () => {
  const sent = (e: object = {}) => {
    const out: any[] = [];
    vi.stubGlobal('fetch', async (_u: string, i: RequestInit) => (out.push(JSON.parse(String(i.body))), Response.json({ id: '1' })));
    return { out, env: { ...env, RESEND_API_KEY: 'k', NOTIFY_EMAIL: 'dono@exemplo.com', ...e } };
  };
  it('aviso para o dono, com o remetente configurado', async () => {
    const m = sent({ MAIL_FROM: 'Ars <contato@exemplo.com>' });
    expect(await sendMail(m.env, { subject: 'Oi', text: 'corpo' })).toBe(true);
    expect(m.out[0]).toEqual({ from: 'Ars <contato@exemplo.com>', to: ['dono@exemplo.com'], subject: 'Oi', text: 'corpo' });
  });
  it('sem remetente próprio, usa o de teste; aceita destinatário, HTML, resposta e anexo', async () => {
    const m = sent();
    await sendMail(m.env, { to: 'ana@exemplo.com', subject: 'Reunião\r\nBcc: x@y.z', text: 't', html: '<p>t</p>', replyTo: 'contato@exemplo.com', attachments: [{ filename: 'convite.ics', content: 'BEGIN:VCALENDAR' }] });
    expect(m.out[0]).toEqual({
      from: 'πύλη <onboarding@resend.dev>', to: ['ana@exemplo.com'], subject: 'Reunião Bcc: x@y.z', text: 't', html: '<p>t</p>', reply_to: 'contato@exemplo.com',
      attachments: [{ filename: 'convite.ics', content: btoa('BEGIN:VCALENDAR') }],
    });
  });
});

describe('e-mail de teste (botão em Ajustes)', () => {
  const ctx = { waitUntil: () => {}, passThroughOnException: () => {} } as unknown as ExecutionContext;
  const press = async (extra: object, resend: () => Response) => {
    const asked: any[] = [];
    const cookie = await session();
    vi.stubGlobal('fetch', async (_u: string, i: RequestInit) => (asked.push(JSON.parse(String(i.body))), resend()));
    const r = await app.fetch(new Request(`${APP}/mail/test`, { method: 'POST', headers: { ...cookie, Origin: APP }, body: JSON.stringify({ to: 'outro@exemplo.com' }) }), { ...env, ...extra } as typeof env, ctx);
    return { r, asked };
  };
  const on = { RESEND_API_KEY: 'k', NOTIFY_EMAIL: 'dono@exemplo.com', MAIL_FROM: 'Ars <contato@exemplo.com>' };
  it('vai só para o dono, mesmo que peçam outro destino', async () => {
    const { r, asked } = await press(on, () => Response.json({ id: '1' }));
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ ok: true, to: 'dono@exemplo.com' });
    expect(asked).toHaveLength(1);
    expect(asked[0]).toMatchObject({ from: 'Ars <contato@exemplo.com>', to: ['dono@exemplo.com'] });
  });
  it('avisa quando o Resend recusa e quando falta configurar', async () => {
    expect((await press(on, () => new Response('{}', { status: 403 }))).r.status).toBe(502);
    const off = await press({ RESEND_API_KEY: '' }, () => Response.json({}));
    expect([off.r.status, off.asked.length]).toEqual([409, 0]);
  });
});

describe('permissões da chave da Meta', () => {
  const ctx = { waitUntil: () => {}, passThroughOnException: () => {} } as unknown as ExecutionContext;
  const ask = async (meta: (u: URL) => Response, extra: object = { META_TOKEN: 'CHAVE-SECRETA' }) => {
    const cookie = await session();
    vi.stubGlobal('fetch', async (u: string | URL) => meta(new URL(String(u))));
    const r = await app.fetch(new Request(`${APP}/meta/permissions`, { headers: cookie }), { ...env, ...extra } as typeof env, ctx);
    return { status: r.status, body: await r.text() };
  };
  it('lista só as concedidas e nunca devolve a chave', async () => {
    const r = await ask((u) =>
      u.pathname.endsWith('/me/permissions')
        ? Response.json({ data: [{ permission: 'ads_read', status: 'granted' }, { permission: 'ads_management', status: 'declined' }] })
        : Response.json({ data: { scopes: ['instagram_basic', 'ads_read'], expires_at: 0, app_id: '9' } }),
    );
    expect(r.status).toBe(200);
    expect(JSON.parse(r.body)).toEqual({ permissoes: ['ads_read', 'instagram_basic'], vence_em: 'nunca' });
    expect(r.body).not.toContain('CHAVE-SECRETA');
  });
  it('responde com o que conseguir se uma das consultas falhar, e avisa se as duas falharem', async () => {
    const no = () => Response.json({ error: { message: 'negado: CHAVE-SECRETA' } }, { status: 400 });
    const one = await ask((u) => (u.pathname.endsWith('/me/permissions') ? Response.json({ data: [{ permission: 'ads_read', status: 'granted' }] }) : no()));
    expect(JSON.parse(one.body)).toEqual({ permissoes: ['ads_read'], vence_em: 'não informado' });
    const none = await ask(no);
    expect(none.status).toBe(502);
    expect(none.body).not.toContain('CHAVE-SECRETA');
  });
});

describe('verificação contra robôs (Turnstile)', () => {
  beforeEach(seedClient);
  const ctx = { waitUntil: () => {}, passThroughOnException: () => {} } as unknown as ExecutionContext;
  const send = (path: string, body: object, extra: object = {}) =>
    app.fetch(new Request(`${CLIENT}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }), { ...env, ...extra } as typeof env, ctx);
  const on = { TURNSTILE_SECRET: 'segredo', TURNSTILE_SITE_KEY: 'chave-publica' };
  const cloudflare = (success: boolean) => {
    const asked: any[] = [];
    vi.stubGlobal('fetch', async (_u: string, i: RequestInit) => (asked.push(JSON.parse(String(i.body))), Response.json({ success })));
    return asked;
  };
  const form = { answers: { q1: 'Ana' } };

  it('desligada enquanto não há chave configurada', async () => {
    expect((await send('/public/forms/briefing', form)).status).toBe(200);
    expect(await (await raw(`${CLIENT}/api/public/config`)).json()).toEqual({ turnstile: null });
  });
  it('com só uma das duas chaves, continua desligada (não tranca os clientes para fora)', async () => {
    for (const meia of [{ TURNSTILE_SECRET: 'segredo' }, { TURNSTILE_SITE_KEY: 'chave-publica' }])
      expect((await send('/public/forms/briefing', form, meia)).status).toBe(200);
  });
  it('ligada: formulário e aprovação só passam com a verificação feita', async () => {
    const asked = cloudflare(true);
    expect((await send('/public/forms/briefing', form, on)).status).toBe(403);
    expect((await send(`/public/a/${TOKEN('d')}`, { items: {} }, on)).status).toBe(403);
    expect(asked).toEqual([]);
    expect((await send('/public/forms/briefing', { ...form, turnstile: 'ok' }, on)).status).toBe(200);
    expect((await send(`/public/a/${TOKEN('d')}`, { items: {}, turnstile: 'ok' }, on)).status).toBe(200);
    expect(asked[0]).toMatchObject({ secret: 'segredo', response: 'ok' });
  });
  it('ligada: verificação falsa é recusada', async () => {
    cloudflare(false);
    expect((await send('/public/forms/briefing', { ...form, turnstile: 'falso' }, on)).status).toBe(403);
  });
});
