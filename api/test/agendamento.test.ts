import { env } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { app } from '../src/app';
import { DEFAULT_RULES, freeSlots } from '../src/slots';
import { CLIENT, TOKEN, call, keys, seedClient, session } from './helpers';

/** hora de Brasília → segundos */
const at = (s: string) => Date.parse(`${s}:00-03:00`) / 1000;
const hm = (t: number) => new Date(t * 1000).toLocaleString('sv-SE', { timeZone: 'America/Sao_Paulo' }).slice(0, 16);
const rules = { ...DEFAULT_RULES, horizon_days: 7 };
// sexta, 1º de janeiro de 2027, 9h
const FRI = at('2027-01-01T09:00');

describe('horários livres', () => {
  const day = (d: string, busy: { start: number; end: number }[] = [], t = FRI) => freeSlots(rules, busy, t).map(hm).filter((x) => x.startsWith(d)).map((x) => x.slice(11));

  it('segue as janelas de cada dia: 2 + 4, e 2 + 3 na quinta; nada no fim de semana', () => {
    expect(day('2027-01-04')).toEqual(['10:00', '10:30', '14:00', '14:30', '15:00', '15:30']);
    expect(day('2027-01-07')).toEqual(['10:00', '10:30', '14:30', '15:00', '15:30']);
    expect(day('2027-01-02')).toEqual([]);
    expect(day('2027-01-03')).toEqual([]);
  });
  it('exige 24 horas de antecedência', () => {
    expect(day('2027-01-05', [], at('2027-01-04T14:30'))).toEqual(['14:30', '15:00', '15:30']);
    expect(day('2027-01-05', [], at('2027-01-04T14:31'))).toEqual(['15:00', '15:30']);
  });
  it('tira o que bate com compromissos, mas não o que só encosta', () => {
    expect(day('2027-01-04', [{ start: at('2027-01-04T10:30'), end: at('2027-01-04T14:15') }])).toEqual(['10:00', '14:30', '15:00', '15:30']);
  });
  it('compromisso de dia inteiro bloqueia o dia', () => {
    expect(day('2027-01-04', [{ start: at('2027-01-04T00:00'), end: at('2027-01-05T00:00') }])).toEqual([]);
    expect(day('2027-01-05', [{ start: at('2027-01-04T00:00'), end: at('2027-01-05T00:00') }])).toHaveLength(6);
  });
  it('respeita o intervalo entre reuniões quando houver', () => {
    const r = { ...rules, gap_min: 15 };
    const got = freeSlots(r, [{ start: at('2027-01-04T14:00'), end: at('2027-01-04T14:30') }], FRI).map(hm).filter((x) => x.startsWith('2027-01-04'));
    expect(got).toEqual(['2027-01-04 10:00', '2027-01-04 14:45', '2027-01-04 15:30']);
  });
  it('não oferece além do horizonte', () => {
    expect(hm(freeSlots(rules, [], FRI).at(-1)!)).toBe('2027-01-08 15:30');
  });
});

// ---------- iCloud e Resend de mentira ----------
const HOME = 'https://caldav.icloud.com/1/calendars/';
const ics = (uid: string, start: string, end: string, extra = '') =>
  `BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nUID:${uid}\r\nDTSTART${start}\r\nDTEND${end}\r\nSUMMARY:X\r\n${extra}END:VEVENT\r\nEND:VCALENDAR`;
function world(o: { events?: string[]; failCal?: boolean; failPut?: boolean } = {}) {
  const w = { puts: [] as { url: string; body: string }[], deletes: [] as string[], mails: [] as any[], failCal: o.failCal, failPut: o.failPut, events: o.events ?? [] };
  vi.stubGlobal('fetch', async (u: string | URL, i: RequestInit = {}) => {
    const url = String(u);
    if (url.includes('api.resend.com')) return w.mails.push(JSON.parse(String(i.body))), Response.json({ id: '1' });
    if (i.method === 'REPORT') {
      if (w.failCal && url.includes('/trabalho/')) return new Response('', { status: 503 });
      if (!url.includes('/trabalho/')) return new Response('<multistatus/>', { status: 207 });
      return new Response(`<d:multistatus>${w.events.map((e, k) => `<d:response><d:href>/1/calendars/trabalho/${k}.ics</d:href><c:calendar-data>${e}</c:calendar-data></d:response>`).join('')}</d:multistatus>`, { status: 207 });
    }
    if (i.method === 'PUT') return w.failPut ? new Response('', { status: 500 }) : (w.puts.push({ url, body: String(i.body) }), new Response(null, { status: 201 }));
    if (i.method === 'DELETE') return w.deletes.push(url), new Response(null, { status: 204 });
    throw new Error(`chamada inesperada: ${i.method} ${url}`);
  });
  return w;
}
const E = { ...env, ICLOUD_EMAIL: 'x', ICLOUD_APP_PASSWORD: 'x', RESEND_API_KEY: 'k', NOTIFY_EMAIL: 'dono@exemplo.com', MAIL_FROM: 'Ars <contato@exemplo.com>' } as typeof env;
const later: Promise<unknown>[] = [];
const ctx = { waitUntil: (p: Promise<unknown>) => later.push(p), passThroughOnException: () => {} } as unknown as ExecutionContext;
const hit = async (method: string, path: string, body?: object, ip = '10.0.0.7') => {
  const r = await app.fetch(new Request(`${CLIENT}${path}`, { method, headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': ip }, body: body && JSON.stringify(body) }), E, ctx);
  const out = { status: r.status, text: await r.clone().text(), body: (await r.json()) as any };
  await Promise.all(later.splice(0));
  return out;
};
const put = (k: string, v: unknown) => env.DB.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)').bind(k, typeof v === 'string' ? v : JSON.stringify(v));
const MEET = 'https://meet.google.com/aaa-bbbb-ccc';
const ana = { name: 'Ana Souza', email: 'ana@exemplo.com', phone: '41 99999-0000' };

describe('marcar reunião', () => {
  beforeEach(async () => {
    await seedClient();
    vi.useFakeTimers({ now: FRI * 1000, toFake: ['Date'] });
    await env.DB.batch([
      env.DB.prepare('DELETE FROM bookings'),
      env.DB.prepare('DELETE FROM settings'),
      put('agendamento', { meet_url: MEET }),
      put('caldav_home', HOME),
      put('caldav_pyle', `${HOME}pyle/`),
      put('caldav_cals', { at: FRI + 86400 * 30, list: [{ href: `${HOME}pyle/`, name: 'πύλη', color: '#f00', pyle: true }, { href: `${HOME}trabalho/`, name: 'Trabalho', color: '#00f', pyle: false }] }),
    ]);
  });
  afterEach(() => (vi.useRealTimers(), vi.unstubAllGlobals()));
  const mon10 = at('2027-01-04T10:00');

  it('mostra os horários sem contar nada sobre os compromissos', async () => {
    world({ events: [ics('SEGREDO', ':20270104T130000Z', ':20270104T133000Z')] });
    const r = await hit('GET', '/public/agendar');
    expect(keys(r.body)).toEqual(['minutes', 'now', 'open', 'slots']);
    expect(r.body.open).toBe(true);
    expect(r.body.slots).not.toContain(mon10);
    expect(r.body.slots).toContain(mon10 + 1800);
    expect(r.text).not.toContain('SEGREDO');
    expect(r.text).not.toContain('meet.google');
  });

  it('evento "livre", cancelado ou de dia inteiro livre não bloqueia; dia inteiro ocupado bloqueia', async () => {
    const free = 'TRANSP:TRANSPARENT\r\n';
    world({ events: [ics('a', ':20270104T130000Z', ':20270104T133000Z', free), ics('b', ';VALUE=DATE:20270105', ';VALUE=DATE:20270106', free), ics('c', ':20270104T133000Z', ':20270104T140000Z', 'STATUS:CANCELLED\r\n'), ics('d', ';VALUE=DATE:20270106', ';VALUE=DATE:20270107')] });
    const days = (await hit('GET', '/public/agendar')).body.slots.map((t: number) => hm(t).slice(0, 10));
    const n = (d: string) => days.filter((x: string) => x === d).length;
    expect([n('2027-01-04'), n('2027-01-05'), n('2027-01-06')]).toEqual([6, 6, 0]);
  });

  it('fica desligado sem o link do Meet', async () => {
    world();
    await env.DB.prepare("DELETE FROM settings WHERE key = 'agendamento'").run();
    expect((await hit('GET', '/public/agendar')).body).toMatchObject({ open: false, slots: [] });
    expect((await hit('POST', '/public/agendar', { ...ana, start: mon10 })).status).toBe(409);
  });

  it('com um calendário do iCloud fora do ar, não oferece nem marca horário', async () => {
    const w = world({ failCal: true });
    expect((await hit('GET', '/public/agendar')).status).toBe(503);
    expect((await hit('POST', '/public/agendar', { ...ana, start: mon10 })).status).toBe(503);
    expect(w.puts).toEqual([]);
  });

  it('lista de calendários indisponível também não vira "tudo livre"', async () => {
    world();
    await put('caldav_cals', { at: 0, list: [] }).run();
    const ok = globalThis.fetch;
    vi.stubGlobal('fetch', async (u: string, i: RequestInit) => (i?.method === 'PROPFIND' ? new Response('', { status: 503 }) : ok(u, i)));
    expect((await hit('GET', '/public/agendar')).status).toBe(503);
  });

  it('marca: evento no iCloud, confirmação com convite para a pessoa e aviso para o dono', async () => {
    const w = world();
    const r = await hit('POST', '/public/agendar', { ...ana, start: mon10, note: 'Quero falar da marca' });
    expect(r.status).toBe(200);
    expect(keys(r.body)).toEqual(['end_at', 'manage', 'ok', 'start_at']);
    expect(w.puts).toHaveLength(1);
    expect(w.puts[0].url).toContain('/pyle/');
    expect(w.puts[0].body).toContain('SUMMARY:Reunião com Ana Souza');
    expect(w.puts[0].body).toContain('DTSTART:20270104T130000Z');
    const toAna = w.mails.find((m) => m.to[0] === 'ana@exemplo.com');
    const toOwner = w.mails.find((m) => m.to[0] === 'dono@exemplo.com');
    expect(toAna.text).toContain(MEET);
    expect(toAna.text).toContain(r.body.manage);
    expect(toAna.text).toContain('10:00');
    const invite = new TextDecoder().decode(Uint8Array.from(atob(toAna.attachments[0].content), (c) => c.charCodeAt(0))).replace(/\r\n /g, '');
    expect(invite).toContain('METHOD:REQUEST');
    expect(invite).toContain('ORGANIZER');
    expect(invite).toContain('ATTENDEE');
    expect(toAna.attachments[0].content_type).toContain('text/calendar');
    expect(toOwner.text).toContain('Quero falar da marca');
    expect(toOwner.reply_to).toBe('ana@exemplo.com');
  });

  it('o mesmo horário não é marcado duas vezes, nem ao mesmo tempo', async () => {
    const w = world();
    const rs = await Promise.all([hit('POST', '/public/agendar', { ...ana, start: mon10 }, '1'), hit('POST', '/public/agendar', { ...ana, email: 'bia@exemplo.com', start: mon10 }, '2')]);
    expect(rs.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(w.puts).toHaveLength(1);
    expect((await hit('GET', '/public/agendar')).body.slots).not.toContain(mon10);
  });

  it('recusa horário fora das janelas, dados tortos e robô', async () => {
    const w = world();
    for (const bad of [{ start: at('2027-01-04T12:00') }, { start: at('2027-01-01T14:00') }, { start: 'x' }, { email: 'ana' }, { name: ' ' }]) expect((await hit('POST', '/public/agendar', { ...ana, start: mon10, ...bad })).status).toBeGreaterThanOrEqual(400);
    expect((await hit('POST', '/public/agendar', { ...ana, start: mon10, website: 'x' })).status).toBe(200);
    expect([w.puts.length, w.mails.length]).toEqual([0, 0]);
  });

  it('não vira disparo de spam: tira links do nome e limita por aparelho e por e-mail', async () => {
    const w = world();
    const slots = (await hit('GET', '/public/agendar')).body.slots as number[];
    expect((await hit('POST', '/public/agendar', { ...ana, name: 'Ganhe https://golpe.com agora\r\nBcc: x', start: slots[0] })).status).toBe(200);
    expect(JSON.stringify(w.mails.filter((m) => m.to[0] === 'ana@exemplo.com'))).not.toContain('golpe.com');
    expect((await hit('POST', '/public/agendar', { ...ana, start: slots[1] }, '10.0.0.8')).status).toBe(200);
    expect((await hit('POST', '/public/agendar', { ...ana, start: slots[2] }, '10.0.0.9')).status).toBe(429);
    for (const [k, s] of [[1, 200], [2, 200], [3, 429]]) expect((await hit('POST', '/public/agendar', { ...ana, email: `p${k}@exemplo.com`, start: slots[2 + k] })).status).toBe(s);
  });

  it('a página aberta aceita no máximo 20 reuniões novas por dia; a central do cliente continua', async () => {
    world();
    await env.DB.batch(Array.from({ length: 20 }, (_, i) => env.DB.prepare("INSERT INTO bookings (id, name, email, start_at, end_at, status, token, origin, ip_hash, created_at, updated_at) VALUES (?, 'x', ?, 1, 2, 'cancelada', ?, 'site', ?, ?, 1)").bind(`re_${i}`, `x${i}@x.com`, `t${i}`, `ip${i}`, FRI - 60)));
    expect((await hit('POST', '/public/agendar', { ...ana, start: mon10 })).status).toBe(429);
    expect((await hit('POST', `/public/c/${TOKEN('a')}/reuniao`, { ...ana, start: mon10 })).status).toBe(200);
    expect(await env.DB.prepare("SELECT client_id, origin FROM bookings WHERE status = 'marcada'").first()).toEqual({ client_id: 'c_1', origin: 'central' });
  });

  it('se o iCloud recusar o evento, o horário volta a ficar livre e ninguém recebe e-mail', async () => {
    const w = world({ failPut: true });
    expect((await hit('POST', '/public/agendar', { ...ana, start: mon10 })).status).toBe(502);
    expect(w.mails).toEqual([]);
    w.failPut = false;
    expect((await hit('POST', '/public/agendar', { ...ana, start: mon10 })).status).toBe(200);
  });

  describe('com a reunião marcada', () => {
    const book = async () => new URL((await hit('POST', '/public/agendar', { ...ana, start: mon10 })).body.manage).pathname.split('/').pop()!;

    it('a página da reunião mostra só o necessário', async () => {
      world();
      const r = await hit('GET', `/public/reserva/${await book()}`);
      expect(keys(r.body)).toEqual(['brand', 'end_at', 'meet_url', 'name', 'now', 'past', 'start_at', 'status']);
      expect((await hit('GET', `/public/reserva/${'f'.repeat(40)}`)).status).toBe(404);
    });

    it('remarca: muda o mesmo evento, manda o convite novo e libera o horário antigo', async () => {
      const w = world();
      const tk = await book();
      w.mails.length = 0;
      expect((await hit('POST', `/public/reserva/${tk}/remarcar`, { start: mon10 + 1800 })).status).toBe(200);
      expect(w.puts).toHaveLength(2);
      expect(w.puts[1].url).toBe(w.puts[0].url);
      expect(w.puts[1].body).toContain('DTSTART:20270104T133000Z');
      const inv = new TextDecoder().decode(Uint8Array.from(atob(w.mails.find((m) => m.to[0] === 'ana@exemplo.com').attachments[0].content), (c) => c.charCodeAt(0)));
      expect(inv).toContain('SEQUENCE:1');
      const slots = (await hit('GET', '/public/agendar')).body.slots;
      expect([slots.includes(mon10), slots.includes(mon10 + 1800)]).toEqual([true, false]);
      expect((await hit('POST', `/public/reserva/${tk}/remarcar`, { start: at('2027-01-04T12:00') })).status).toBe(409);
    });

    it('se o iCloud falhar ao remarcar, fica como estava', async () => {
      const w = world();
      const tk = await book();
      w.failPut = true;
      expect((await hit('POST', `/public/reserva/${tk}/remarcar`, { start: mon10 + 1800 })).status).toBe(502);
      expect((await hit('GET', `/public/reserva/${tk}`)).body.start_at).toBe(mon10);
    });

    it('cancela uma vez: apaga o evento, avisa os dois e libera o horário', async () => {
      const w = world();
      const tk = await book();
      w.mails.length = 0;
      expect((await hit('POST', `/public/reserva/${tk}/cancelar`)).status).toBe(200);
      expect(w.deletes).toEqual([w.puts[0].url]);
      expect(w.mails).toHaveLength(2);
      expect((await hit('GET', '/public/agendar')).body.slots).toContain(mon10);
      expect((await hit('POST', `/public/reserva/${tk}/cancelar`)).status).toBe(409);
      expect((await hit('POST', `/public/reserva/${tk}/remarcar`, { start: mon10 })).status).toBe(409);
    });

    it('depois que começou, não dá mais para mexer', async () => {
      world();
      const tk = await book();
      vi.setSystemTime((mon10 + 60) * 1000);
      expect((await hit('POST', `/public/reserva/${tk}/cancelar`)).status).toBe(409);
    });
  });
});

describe('ajustes do agendamento', () => {
  beforeEach(async () => (await seedClient(), await env.DB.prepare('DELETE FROM settings').run()));
  const save = async (body: object) => call('/booking/settings', { method: 'PUT', headers: await session(), body: JSON.stringify(body) });

  it('começa com as janelas combinadas e sem link', async () => {
    const r = (await (await call('/booking/settings', { headers: await session() })).json()) as any;
    expect(r.rules).toMatchObject({ meet_url: '', minutes: 30, notice_h: 24, gap_min: 0 });
    expect(r.rules.windows['4']).toEqual([['10:00', '11:00'], ['14:30', '16:00']]);
    expect(r.page).toBe('https://cliente.teste/agendar');
  });
  it('valida o que grava', async () => {
    expect((await save({ meet_url: 'javascript:alert(1)' })).status).toBe(400);
    expect((await save({ meet_url: 'https://golpe.com/x' })).status).toBe(400);
    expect((await save({ windows: { 1: [['16:00', '14:00']] } })).status).toBe(400);
    expect((await save({ windows: { 1: [['25:00', '26:00']] } })).status).toBe(400);
    expect((await save({ meet_url: MEET, windows: { 1: [['09:00', '10:00']] }, notice_h: 48 })).status).toBe(200);
    const r = (await (await call('/booking/settings', { headers: await session() })).json()) as any;
    expect(r.rules).toMatchObject({ meet_url: MEET, notice_h: 48, windows: { 1: [['09:00', '10:00']] } });
  });
});
