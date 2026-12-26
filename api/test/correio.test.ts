import { env } from 'cloudflare:test';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { askReading, pruneMail, readMailbox } from '../src/caixa';
import worker from '../src/index';
import { call, now, seedClient, session } from './helpers';

const e = env as any;
const b64 = (b: ArrayBuffer | Uint8Array | string) => btoa(String.fromCharCode(...new Uint8Array(typeof b === 'string' ? new TextEncoder().encode(b) : b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const alg = { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' };
let good: CryptoKeyPair;
let other: CryptoKeyPair;
let jwk: any;
beforeAll(async () => {
  good = (await crypto.subtle.generateKey(alg, true, ['sign', 'verify'])) as CryptoKeyPair;
  other = (await crypto.subtle.generateKey(alg, true, ['sign', 'verify'])) as CryptoKeyPair;
  jwk = await crypto.subtle.exportKey('jwk', good.publicKey);
});

// o certificado que o GitHub dá a cada execução
const CLAIMS = () => ({
  iss: 'https://token.actions.githubusercontent.com',
  aud: 'https://pyle.teste',
  repository: 'teste/teste',
  repository_visibility: 'private',
  ref: 'refs/heads/main',
  workflow_ref: 'teste/teste/.github/workflows/caixa.yml@refs/heads/main',
  nbf: now() - 10,
  exp: now() + 300,
});
async function token(claims: object = {}, key = good.privateKey, head: object = {}) {
  const s = `${b64(JSON.stringify({ alg: 'RS256', typ: 'JWT', kid: 'k1', ...head }))}.${b64(JSON.stringify({ ...CLAIMS(), ...claims }))}`;
  return `${s}.${b64(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(s)))}`;
}
const msg = (uid: number, x: object = {}) => ({ id: `ml_e77_${uid}`, de_nome: 'Ana', de: `p${uid}@exemplo.com`, responder_para: '', assunto: `M${uid}`, message_id: `<${uid}@x>`, enviado_em: now() - 3600 + uid, spam: false, texto: `Texto ${uid}`, ...x });
const send = async (body: unknown, t?: string) => call('/caixa-ars', { method: 'POST', headers: { Authorization: `Bearer ${t ?? (await token())}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
const run = (id: string, status = 'rodando') =>
  env.DB.prepare("INSERT OR REPLACE INTO agent_runs (id, day, agent, slot, asked_by, status, asked_at) VALUES (?, '2027-01-01', 'carteiro', ?, 'botao', ?, 1)").bind(id, id, status).run();
const count = () => env.DB.prepare('SELECT COUNT(*) AS n FROM mail_seen').first('n');

beforeEach(async () => {
  await seedClient();
  await env.DB.batch(['mail_seen', 'agent_runs', "settings WHERE key = 'caixa_ars'"].map((t) => env.DB.prepare(`DELETE FROM ${t}`)));
  Object.assign(e, { ARS_IMAP_USER: 'contato@ars.teste', NOTIFY_EMAIL: 'lucas@ars.teste' });
  vi.stubGlobal('fetch', async (u: string) => {
    if (String(u) !== 'https://token.actions.githubusercontent.com/.well-known/jwks') throw new Error(`chamada inesperada: ${u}`);
    return Response.json({ keys: [{ ...jwk, kid: 'k1', alg: 'RS256', use: 'sig' }] });
  });
  await run('ex_1');
});
afterEach(() => {
  vi.unstubAllGlobals();
  for (const k of ['ARS_IMAP_USER', 'NOTIFY_EMAIL']) delete e[k];
});

describe('quem pode entregar a caixa da Ars', () => {
  it('só a rotina caixa.yml do repositório de dados', async () => {
    expect((await send({ mensagens: [msg(1)] })).status).toBe(200);
    expect(await count()).toBe(1);
  });

  it.each([
    ['outro repositório', { repository: 'golpe/teste' }],
    ['outra rotina do mesmo repositório', { workflow_ref: 'teste/teste/.github/workflows/outra.yml@refs/heads/main' }],
    ['outro ramo', { ref: 'refs/heads/x', workflow_ref: 'teste/teste/.github/workflows/caixa.yml@refs/heads/x' }],
    ['feito para outro site', { aud: 'https://outro.teste' }],
    ['outro emissor', { iss: 'https://golpe.teste' }],
    ['vencido', { exp: 1 }],
    ['sem validade', { exp: undefined }],
    ['repositório que ficou público', { repository_visibility: 'public' }],
  ])('recusa certificado: %s', async (_n, claims) => {
    expect((await send({ mensagens: [msg(1)] }, await token(claims))).status).toBe(401);
    expect(await count()).toBe(0);
  });

  it('recusa assinatura de outra chave, algoritmo trocado e lixo', async () => {
    const none = (await token({}, good.privateKey, { alg: 'none' })).replace(/[^.]+$/, '');
    for (const t of [await token({}, other.privateKey), await token({}, good.privateKey, { kid: 'k2' }), await token({}, good.privateKey, { alg: 'HS256' }), none, 'a.b.c', 'x', '']) {
      expect((await send({ mensagens: [msg(1)] }, t)).status).toBe(401);
    }
    expect(await count()).toBe(0);
  });

  it('a sessão do dono não serve, e no endereço dos clientes a rota não existe', async () => {
    expect((await call('/caixa-ars', { method: 'POST', headers: await session(), body: '{}' })).status).toBe(401);
    const { exports } = (await import('cloudflare:workers')) as any;
    expect((await exports.default.fetch('https://cliente.teste/api/caixa-ars', { method: 'POST', headers: { Authorization: `Bearer ${await token()}` }, body: '{}' })).status).toBe(404);
  });
});

describe('caixa da Ars', () => {
  it('o carteiro recebe entrada e spam, sem as mensagens do próprio dono', async () => {
    await send({ mensagens: [msg(1, { responder_para: 'pessoal@exemplo.com' }), msg(2, { id: 'ml_s9_2', spam: true, de_nome: '' }), msg(3, { de: 'contato@ars.teste' }), msg(4, { de: 'lucas@ars.teste' })] });
    const r = await readMailbox(env, 'ex_1');
    expect(r.aviso).toBeUndefined();
    expect(r.mensagens).toMatchObject([
      { id: 'ml_e77_1', de: 'Ana <p1@exemplo.com>', responder_para: 'pessoal@exemplo.com', assunto: 'M1', texto: 'Texto 1' },
      { id: 'ml_s9_2', de: 'p2@exemplo.com', spam: true },
    ]);
    expect(r.mensagens).toHaveLength(2);
  });

  it('a mesma mensagem lida de hora em hora não duplica nem volta depois de entregue', async () => {
    await send({ mensagens: [msg(1)] });
    await send({ mensagens: [msg(1), msg(2)] });
    expect((await readMailbox(env, 'ex_1')).mensagens).toHaveLength(2);
    await run('ex_1', 'concluido');
    await send({ mensagens: [msg(1), msg(2), msg(3)] });
    await run('ex_2');
    expect((await readMailbox(env, 'ex_2')).mensagens.map((m: any) => m.assunto)).toEqual(['M3']);
  });

  it('se o agente parou no meio, a mensagem volta com o texto', async () => {
    await send({ mensagens: [msg(1)] });
    await readMailbox(env, 'ex_1');
    await run('ex_1', 'erro');
    await run('ex_2');
    expect((await readMailbox(env, 'ex_2')).mensagens).toMatchObject([{ assunto: 'M1', texto: 'Texto 1' }]);
  });

  it('no máximo 20, as mais novas, com lugar para o spam e aviso do que ficou', async () => {
    await send({ mensagens: [...Array.from({ length: 40 }, (_, i) => msg(i)), msg(90, { id: 'ml_s9_90', spam: true })] });
    const r = await readMailbox(env, 'ex_1');
    expect(r.mensagens).toHaveLength(20);
    expect(r.mensagens.map((m: any) => m.assunto)).toEqual(expect.arrayContaining(['M39', 'M90']));
    expect(r.aviso).toMatch(/mais 21/);
  });

  it('mensagens com mais de 4 dias não entram', async () => {
    await send({ mensagens: [msg(1, { enviado_em: now() - 5 * 86400 })] });
    expect((await readMailbox(env, 'ex_1')).mensagens).toEqual([]);
  });

  it('campos tortos: descarta o que não tem id válido, limpa endereços e corta tamanhos', async () => {
    const r = await send({ mensagens: [null, 'x', msg(1, { id: "x' OR 1" }), msg(2, { de: 'a b@c', responder_para: 'x>\r\nBcc: y@z.com', message_id: '<a>\r\nX: 1', assunto: 'a\r\nb', texto: 'a'.repeat(9000), enviado_em: 'ontem' }), msg(3, { de: { a: 1 }, assunto: null })] });
    expect(r.status).toBe(200);
    const rows = (await env.DB.prepare('SELECT * FROM mail_seen ORDER BY id').all<any>()).results;
    expect(rows.map((x) => x.id)).toEqual(['ml_e77_2', 'ml_e77_3']);
    expect(rows[0]).toMatchObject({ from_addr: '', reply_to: '', message_id: '', subject: 'a b' });
    expect(rows[0].text.length).toBeLessThanOrEqual(4001);
    expect(rows[1]).toMatchObject({ from_addr: '', subject: '' });
  });

  it('pedido grande demais ou sem lista é recusado', async () => {
    expect((await send({ mensagens: [msg(1, { texto: 'a'.repeat(1_100_000) })] })).status).toBe(413);
    expect((await send({})).status).toBe(400);
  });
});

describe('avisos sobre a leitura', () => {
  const settings = (hours: number) => env.DB.prepare("UPDATE settings SET value = json_set(value, '$.at', ?) WHERE key = 'caixa_ars'").bind(now() - hours * 3600).run();
  it('nunca lida; senha recusada; servidor fora do ar', async () => {
    expect(await readMailbox(env, 'ex_1')).toMatchObject({ mensagens: [], aviso: expect.stringMatching(/não está ligada/) });
    await send({ mensagens: [msg(1)] });
    expect((await send({ erro: 'senha' })).status).toBe(200);
    // o que já tinha chegado continua valendo
    expect(await readMailbox(env, 'ex_1')).toMatchObject({ mensagens: [{ assunto: 'M1' }], aviso: expect.stringMatching(/recusou a senha/) });
    await send({ erro: 'servidor' });
    expect((await readMailbox(env, 'ex_1')).aviso).toMatch(/não respondeu/);
    await send({ mensagens: [] });
    expect((await readMailbox(env, 'ex_1')).aviso).toBeUndefined();
  });

  it('leitura velha: diz de quando é', async () => {
    await send({ mensagens: [] });
    await settings(2);
    expect((await readMailbox(env, 'ex_1')).aviso).toBeUndefined();
    await settings(5);
    expect((await readMailbox(env, 'ex_1')).aviso).toMatch(/última leitura/);
  });

  it('em Ajustes aparece ligada só quando a leitura funciona', async () => {
    const h = await session();
    const on = async () => ((await (await call('/agents/settings', { headers: h })).json()) as any).mailbox;
    expect(await on()).toBe(false);
    await send({ mensagens: [] });
    expect(await on()).toBe(true);
    await send({ erro: 'senha' });
    expect(await on()).toBe(false);
  });
});

describe('pedido de leitura ao GitHub', () => {
  let asked: { url: string; init: RequestInit }[];
  let answer: () => Response | Promise<Response>;
  beforeEach(() => {
    asked = [];
    answer = () => new Response(null, { status: 204 });
    e.GITHUB_TOKEN = 'ghp_SEGREDO';
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      asked.push({ url: String(url), init });
      return answer();
    });
  });
  afterEach(() => {
    delete e.GITHUB_TOKEN;
  });

  it('chama só a rotina da caixa, com a chave do backup', async () => {
    expect(await askReading(env)).toBe(true);
    expect(asked).toHaveLength(1);
    expect(asked[0].url).toBe('https://api.github.com/repos/teste/teste/dispatches');
    expect(asked[0].init.method).toBe('POST');
    expect(new Headers(asked[0].init.headers).get('Authorization')).toBe('Bearer ghp_SEGREDO');
    expect(JSON.parse(String(asked[0].init.body))).toEqual({ event_type: 'ler-caixa' });
  });

  it('GitHub fora do ar, recusa ou chave ausente: não derruba nada nem mostra a chave', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    answer = () => Response.json({ message: 'ghp_SEGREDO' }, { status: 403 });
    expect(await askReading(env)).toBe(false);
    answer = () => Promise.reject(new Error('rede'));
    expect(await askReading(env)).toBe(false);
    delete e.GITHUB_TOKEN;
    expect(await askReading(env)).toBe(false);
    expect(asked).toHaveLength(2);
    expect(JSON.stringify(log.mock.calls)).not.toContain('SEGREDO');
    log.mockRestore();
  });

  it('o gatilho dos 10 minutos antes só pede a leitura', async () => {
    const waits: Promise<unknown>[] = [];
    await worker.scheduled({ cron: '50 9,14,17,21 * * *', scheduledTime: Date.now() } as any, env as any, { waitUntil: (p: Promise<unknown>) => waits.push(p) } as any);
    await Promise.all(waits);
    expect(asked.map((a) => a.url)).toEqual(['https://api.github.com/repos/teste/teste/dispatches']);
  });
});

describe('o que fica guardado', () => {
  it('o texto some em 5 dias; o resto, em 60', async () => {
    await send({ mensagens: [msg(1), msg(2), msg(3)] });
    await env.DB.prepare('UPDATE mail_seen SET seen_at = ? WHERE id = ?').bind(now() - 6 * 86400, 'ml_e77_1').run();
    await env.DB.prepare('UPDATE mail_seen SET seen_at = ? WHERE id = ?').bind(now() - 61 * 86400, 'ml_e77_2').run();
    await pruneMail(env);
    expect((await env.DB.prepare('SELECT id, text FROM mail_seen ORDER BY id').all()).results).toEqual([{ id: 'ml_e77_1', text: '' }, { id: 'ml_e77_3', text: 'Texto 3' }]);
  });
});
