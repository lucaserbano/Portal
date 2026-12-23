// Orçamentos: o dono monta no portal, a pessoa lê e aceita em /p/<código>. Aceito, o conteúdo não muda mais.
import { Hono, type Context } from 'hono';
import type { Env } from './index';
import { business } from './business';
import { signedUrl } from './files';
import { split } from './finance';
import { type Row, day, isLink, line, newId, newLink, now, today } from './lib/base';
import { sendMail } from './mail';
import { humanCheck } from './turnstile';

export type LineItem = { title: string; detail: string; cents: number };
const STATUS = ['rascunho', 'enviado', 'aceito', 'recusado'];

export const itemsOf = (p: Row): LineItem[] => JSON.parse(p.items_json);
export const total = (p: { items: LineItem[]; discount_cents: number }) => Math.max(0, p.items.reduce((a, i) => a + i.cents, 0) - p.discount_cents);
export const totalOf = (p: Row) => total({ items: itemsOf(p), discount_cents: p.discount_cents });
const WHO = "COALESCE(c.name, NULLIF(p.contact_name, ''), 'sem nome')";

/** Marca da Ars: fica só no R2 (site/ars/), nunca no repositório público. Sem os arquivos, a página usa só letras. */
export async function arsArt(env: Env, origin: string) {
  const one = async (key: string) => ((await env.FILES.head(key)) ? signedUrl(env, origin, key) : null);
  const [logo, dark, cover] = await Promise.all([one('site/ars/logo-claro.svg'), one('site/ars/logo-escuro.svg'), one('site/ars/capa.svg')]);
  return { logo, dark, cover };
}

const stateOf = (p: Row) => (p.status === 'aceito' ? 'aceito' : p.status === 'recusado' ? 'encerrado' : p.valid_until && today() > p.valid_until ? 'vencido' : 'aberto');

/** O que a pessoa lê. Campos escolhidos um a um. */
async function view(env: Env, origin: string, p: Row) {
  const sum = totalOf(p);
  return {
    title: p.title as string,
    contact: (p.client ?? p.contact_name) as string,
    intro: p.intro as string,
    items: itemsOf(p),
    discount_cents: p.discount_cents as number,
    total_cents: sum,
    installments: split(sum),
    deadline_days: p.deadline_days as number | null,
    valid_until: p.valid_until as string | null,
    sent_on: (p.sent_on ?? today()) as string,
    version: p.version as number,
    state: stateOf(p),
    city: (await business(env)).contractor.city,
    art: await arsArt(env, origin),
  };
}
const FROM = 'SELECT p.*, c.name AS client FROM proposals p LEFT JOIN clients c ON c.id = p.client_id';

// =====================================================================
// Público
// =====================================================================
export const publicProposals = new Hono<{ Bindings: Env }>();
const byToken = async (c: Context<{ Bindings: Env }>) => {
  const tk = c.req.param('token') ?? '';
  c.header('Cache-Control', 'no-store');
  return isLink(tk) ? await c.env.DB.prepare(`${FROM} WHERE p.token = ? AND p.status != 'rascunho'`).bind(tk).first<Row>() : null;
};
const GONE = { error: 'Este link não está mais ativo.' };

publicProposals.get('/public/p/:token', async (c) => {
  const p = await byToken(c);
  return p ? c.json(await view(c.env, new URL(c.req.url).origin, p)) : c.json(GONE, 404);
});

// { name, version, turnstile }
publicProposals.post('/public/p/:token/aceitar', async (c) => {
  const p = await byToken(c);
  if (!p) return c.json(GONE, 404);
  if (p.status === 'aceito') return c.json({ ok: true });
  const b = await c.req.json<Row>();
  const name = line(b.name, 200);
  if (!name) return c.json({ error: 'Escreva o seu nome completo.' }, 400);
  const state = stateOf(p);
  if (state !== 'aberto') return c.json({ error: state === 'vencido' ? 'Este orçamento venceu. Peça um novo para quem enviou.' : 'Este orçamento foi encerrado.' }, 409);
  const changed = { error: 'O orçamento mudou depois que você abriu a página. Recarregue para ver a versão atual.' };
  if (Number(b.version) !== p.version) return c.json(changed, 409);
  const robot = await humanCheck(c.env, b.turnstile, c.req.header('CF-Connecting-IP'));
  if (robot) return c.json({ error: robot }, 403);
  // as condições vão de novo no UPDATE: dois toques, ou uma edição no meio, não passam
  const r = await c.env.DB.prepare("UPDATE proposals SET status = 'aceito', accepted_at = ?, accepted_name = ?, updated_at = ? WHERE id = ? AND status = 'enviado' AND version = ?").bind(now(), name, now(), p.id, p.version).run();
  if (!r.meta.changes) {
    const cur = await c.env.DB.prepare('SELECT status FROM proposals WHERE id = ?').bind(p.id).first<Row>();
    return cur?.status === 'aceito' ? c.json({ ok: true }) : c.json(changed, 409);
  }
  const text = `${name} aceitou o orçamento “${p.title}” (${p.client ?? p.contact_name}), no valor de ${(totalOf(p) / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}.\n\nPróximo passo: gerar o contrato.\n${c.env.SITE_URL}/orcamentos/${p.id}`;
  c.executionCtx.waitUntil(sendMail(c.env, { subject: `Orçamento aceito: ${p.title}`, text }).catch((e) => console.log('mail', String(e))));
  return c.json({ ok: true });
});

// =====================================================================
// Com login
// =====================================================================
export const proposals = new Hono<{ Bindings: Env }>();
const NOT_FOUND = { error: 'Orçamento não encontrado.' };
const load = (env: Env, id: string) => env.DB.prepare(`${FROM} WHERE p.id = ?`).bind(id).first<Row>();

proposals.get('/proposals', async (c) => {
  const cid = c.req.query('client');
  const rows = (
    await c.env.DB.prepare(`SELECT p.*, ${WHO} AS who, k.id AS contract_id FROM proposals p LEFT JOIN clients c ON c.id = p.client_id LEFT JOIN contracts k ON k.proposal_id = p.id ${cid ? 'WHERE p.client_id = ?' : ''} ORDER BY p.created_at DESC, p.rowid DESC`)
      .bind(...(cid ? [cid] : []))
      .all<Row>()
  ).results;
  return c.json({
    proposals: rows.map((p) => ({ id: p.id, client_id: p.client_id, who: p.who, title: p.title, status: p.status, expired: p.status === 'enviado' && stateOf(p) === 'vencido', valid_until: p.valid_until, total_cents: totalOf(p), contract_id: p.contract_id })),
  });
});

// { title, client_id? , contact_name? }
proposals.post('/proposals', async (c) => {
  const b = await c.req.json<Row>();
  const title = line(b.title, 200);
  if (!title) return c.json({ error: 'Dê um título ao orçamento.' }, 400);
  const cl = b.client_id ? await c.env.DB.prepare('SELECT id FROM clients WHERE id = ?').bind(String(b.client_id)).first<Row>() : null;
  if (b.client_id && !cl) return c.json({ error: 'Cliente não encontrado.' }, 404);
  const id = newId('or');
  const valid = new Date(Date.parse(`${today()}T00:00:00Z`) + 15 * 86400_000).toISOString().slice(0, 10);
  await c.env.DB.prepare('INSERT INTO proposals (id, client_id, contact_name, title, valid_until, token, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(id, cl?.id ?? null, line(b.contact_name, 200), title, valid, newLink(), now(), now())
    .run();
  return c.json({ id });
});

proposals.get('/proposals/:id', async (c) => {
  const p = await load(c.env, c.req.param('id'));
  if (!p) return c.json(NOT_FOUND, 404);
  const contract = await c.env.DB.prepare('SELECT id, status FROM contracts WHERE proposal_id = ?').bind(p.id).first<Row>();
  const { items_json, token, client, ...rest } = p;
  return c.json({ proposal: { ...rest, client, items: itemsOf(p), url: `${c.env.CLIENT_URL}/p/${token}` }, contract, preview: await view(c.env, new URL(c.req.url).origin, p) });
});

const cents = (v: unknown) => Math.max(0, Math.round(Number(v)) || 0);
const cleanItems = (v: unknown): LineItem[] =>
  (Array.isArray(v) ? (v as Row[]) : [])
    .map((i) => ({ title: line(i?.title, 200), detail: String(i?.detail ?? '').trim().slice(0, 2000), cents: cents(i?.cents) }))
    .filter((i) => i.title)
    .slice(0, 50);

proposals.patch('/proposals/:id', async (c) => {
  const p = await load(c.env, c.req.param('id'));
  if (!p) return c.json(NOT_FOUND, 404);
  const b = await c.req.json<Row>();
  const set: Row = {}; // o que a pessoa lê: muda a versão
  if (line(b.title, 200)) set.title = line(b.title, 200);
  if (b.intro !== undefined) set.intro = String(b.intro ?? '').trim().slice(0, 5000);
  if (b.items !== undefined) set.items_json = JSON.stringify(cleanItems(b.items));
  if (b.discount_cents !== undefined) set.discount_cents = cents(b.discount_cents);
  if (b.deadline_days !== undefined) set.deadline_days = Math.min(1000, cents(b.deadline_days)) || null;
  if (b.valid_until !== undefined) {
    set.valid_until = day(b.valid_until);
    if (set.valid_until === undefined) return c.json({ error: 'Data inválida.' }, 400);
  }
  if (b.contact_name !== undefined) set.contact_name = line(b.contact_name, 200);
  if (b.client_id !== undefined) {
    if (b.client_id && !(await c.env.DB.prepare('SELECT id FROM clients WHERE id = ?').bind(String(b.client_id)).first())) return c.json({ error: 'Cliente não encontrado.' }, 404);
    set.client_id = b.client_id || null;
  }
  if (Object.keys(set).length) {
    if (p.status === 'aceito') return c.json({ error: 'Este orçamento já foi aceito e não muda mais. Faça um novo.' }, 409);
    set.version = p.version + 1;
  }
  const extra: Row = { updated_at: now() }; // só o dono vê
  if (b.notes !== undefined) extra.notes = String(b.notes ?? '').slice(0, 10_000);
  if (b.contact_email !== undefined) extra.contact_email = line(b.contact_email, 200);
  if (b.contact_phone !== undefined) extra.contact_phone = line(b.contact_phone, 40);
  if (b.status !== undefined && b.status !== p.status) {
    if (!STATUS.includes(b.status)) return c.json({ error: 'Situação inválida.' }, 400);
    if (b.status !== 'rascunho' && b.status !== 'recusado' && !totalOf({ ...p, ...set })) return c.json({ error: 'Coloque os itens e os valores antes de enviar.' }, 409);
    if (p.status === 'aceito' && (await c.env.DB.prepare('SELECT id FROM contracts WHERE proposal_id = ?').bind(p.id).first())) return c.json({ error: 'Já existe um contrato deste orçamento.' }, 409);
    extra.status = b.status;
    if (b.status === 'enviado') extra.sent_on = today();
    extra.accepted_at = b.status === 'aceito' ? now() : null;
    extra.accepted_name = '';
  }
  const all = { ...set, ...extra };
  // a situação lida entra na condição: se a pessoa aceitou enquanto o dono editava, a edição não passa
  const r = await c.env.DB.prepare(`UPDATE proposals SET ${Object.keys(all).map((k) => `${k} = ?`).join(', ')} WHERE id = ? AND status = ?`).bind(...Object.values(all), p.id, p.status).run();
  return r.meta.changes ? c.json({ ok: true }) : c.json({ error: 'O orçamento acabou de mudar de situação. Recarregue a página.' }, 409);
});

proposals.delete('/proposals/:id', async (c) => {
  const r = await c.env.DB.prepare("DELETE FROM proposals WHERE id = ? AND status != 'aceito'").bind(c.req.param('id')).run();
  return r.meta.changes ? c.json({ ok: true }) : c.json({ error: 'Orçamento aceito não pode ser apagado.' }, 409);
});
