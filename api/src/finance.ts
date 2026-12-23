// Valores a receber: parcelas de contrato, avulsos e mensalidades, tudo na tabela receivables.
// A mensalidade em aberto não tem linha: sai do valor e do dia de vencimento do cliente. Vira linha quando é paga.
import { Hono } from 'hono';
import type { Env } from './index';
import { type Row, day, line, newId, now, today } from './lib/base';

export type Item = {
  id: string; // da linha, ou "m:<cliente>:<mês>" na mensalidade em aberto
  client_id: string;
  client: string;
  contract_id: string | null;
  kind: 'assinatura' | 'entrega' | 'mensal' | 'avulso';
  month: string | null;
  description: string;
  due_on: string | null;
  amount_cents: number;
  received_on: string | null;
  received_cents: number | null;
  /** previsto = parcela de entrega de um projeto que ainda não terminou */
  status: 'pago' | 'atrasado' | 'hoje' | 'a vencer' | 'previsto' | 'sem data';
};

const ym = (y: number, m: number) => `${y}-${String(m).padStart(2, '0')}`;
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const lastDay = (month: string) => new Date(Date.UTC(+month.slice(0, 4), +month.slice(5), 0)).toISOString().slice(0, 10);
/** Dia do vencimento no mês (meses curtos: último dia) */
const dueIn = (month: string, d: number) => [lastDay(month), `${month}-${String(d).padStart(2, '0')}`].sort()[0];
const shift = (month: string, n: number) => new Date(Date.UTC(+month.slice(0, 4), +month.slice(5) - 1 + n, 1)).toISOString().slice(0, 7);
/** Início do dia em Brasília */
const startOf = (d: string) => Date.parse(`${d}T00:00:00-03:00`) / 1000;
const dayOf = (t: number) => new Date((t - 3 * 3600) * 1000).toISOString().slice(0, 10);

export const money = (c: number) => (c / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
/** Metade na assinatura, metade na entrega; o centavo que sobra fica na primeira */
export const split = (total: number): [number, number] => [Math.ceil(total / 2), Math.floor(total / 2)];

const statusOf = (due: string | null, received: string | null, expected = false): Item['status'] => {
  if (received) return 'pago';
  if (!due) return 'sem data';
  if (expected) return 'previsto';
  const t = today();
  return due < t ? 'atrasado' : due === t ? 'hoje' : 'a vencer';
};

/** Linhas gravadas. A parcela de entrega sem data própria usa a do projeto: a real, se todas as etapas acabaram; senão a prevista. */
async function stored(env: Env, where: string, binds: unknown[]): Promise<Item[]> {
  const rows = (
    await env.DB.prepare(
      `SELECT r.*, c.name AS client, p.end_on AS planned,
         (SELECT CASE WHEN COUNT(*) > 0 AND COUNT(*) = COUNT(s.done_on) THEN MAX(s.done_on) END FROM project_stages s WHERE s.project_id = r.project_id) AS delivered
       FROM receivables r JOIN clients c ON c.id = r.client_id LEFT JOIN projects p ON p.id = r.project_id WHERE ${where}`,
    )
      .bind(...binds)
      .all<Row>()
  ).results;
  return rows.map((r) => {
    const fixed: string | null = r.due_on ?? (r.kind === 'entrega' ? r.delivered : null);
    const due = fixed ?? (r.kind === 'entrega' ? r.planned : null);
    return {
      id: r.id, client_id: r.client_id, client: r.client, contract_id: r.contract_id, kind: r.kind, month: r.month, description: r.description,
      due_on: due, amount_cents: r.amount_cents, received_on: r.received_on, received_cents: r.received_cents,
      status: statusOf(due, r.received_on, !fixed),
    };
  });
}

/** Mensalidades em aberto entre dois meses (as pagas já têm linha) */
async function openMonths(env: Env, from: string, to: string, client?: string): Promise<Item[]> {
  const [cls, paid] = await env.DB.batch<Row>([
    env.DB.prepare(`SELECT id, name, fee_cents, due_day, created_at FROM clients WHERE fee_cents > 0 AND due_day BETWEEN 1 AND 31 AND ${client ? 'id = ?' : 'archived = 0'} ORDER BY position, name`).bind(...(client ? [client] : [])),
    env.DB.prepare('SELECT client_id, month FROM receivables WHERE month BETWEEN ? AND ?').bind(from, to),
  ]);
  const has = new Set(paid.results.map((p) => p.client_id + p.month));
  const out: Item[] = [];
  for (let m = from; m <= to; m = shift(m, 1)) {
    for (const c of cls.results) {
      // meses antes do cadastro do cliente não cobram
      if (has.has(c.id + m) || lastDay(m) < dayOf(c.created_at)) continue;
      const due = dueIn(m, c.due_day);
      out.push({
        id: `m:${c.id}:${m}`, client_id: c.id, client: c.name, contract_id: null, kind: 'mensal', month: m, description: 'Mensalidade',
        due_on: due, amount_cents: c.fee_cents, received_on: null, received_cents: null, status: statusOf(due, null),
      });
    }
  }
  return out;
}

const byDue = (a: Item, b: Item) => (a.due_on ?? '9').localeCompare(b.due_on ?? '9') || a.client.localeCompare(b.client);

/** Tudo que vence entre dois dias, inclusive (clientes ativos) */
async function between(env: Env, from: string, to: string) {
  const [rows, open] = await Promise.all([
    stored(env, 'c.archived = 0 AND (r.due_on IS NULL OR r.due_on BETWEEN ? AND ?)', [from, to]),
    openMonths(env, from.slice(0, 7), to.slice(0, 7)),
  ]);
  return [...rows, ...open].filter((i) => i.due_on && i.due_on >= from && i.due_on <= to).sort(byDue);
}
export const monthItems = (env: Env, y: number, m: number) => between(env, `${ym(y, m)}-01`, lastDay(ym(y, m)));

/** Vencimentos dentro de um intervalo (Agenda e widget) */
export async function duesBetween(env: Env, from: number, to: number) {
  return (await between(env, dayOf(from), dayOf(to)))
    .map((i) => ({
      id: i.id, client_id: i.client_id, client: i.client, kind: i.kind, description: i.description, status: i.status, amount_cents: i.amount_cents,
      at: startOf(i.due_on!), paid: i.status === 'pago', late: i.status === 'atrasado', expected: i.status === 'previsto',
    }))
    .filter((d) => d.at >= from && d.at < to);
}

export const finance = new Hono<{ Bindings: Env }>();

finance.get('/finance', async (c) => {
  const q = c.req.query('month') ?? '';
  const month = MONTH.test(q) ? q : today().slice(0, 7);
  const [items, undated] = await Promise.all([
    monthItems(c.env, +month.slice(0, 4), +month.slice(5)),
    stored(c.env, 'c.archived = 0 AND r.due_on IS NULL AND r.received_on IS NULL', []),
  ]);
  const open = items.filter((i) => i.status !== 'pago');
  const late = open.filter((i) => i.status === 'atrasado');
  const sum = (l: Item[]) => l.reduce((a, i) => a + i.amount_cents, 0);
  return c.json({
    month,
    items,
    undated: undated.filter((i) => !i.due_on),
    totals: { expected: sum(items), received: items.reduce((a, i) => a + (i.received_cents ?? 0), 0), pending: sum(open), late: sum(late), late_count: late.length },
  });
});

// Tudo de um cliente: parcelas e avulsos, mais os últimos 12 meses de mensalidade
finance.get('/clients/:id/receivables', async (c) => {
  const id = c.req.param('id');
  const cl = await c.env.DB.prepare('SELECT fee_cents, due_day FROM clients WHERE id = ?').bind(id).first<Row>();
  if (!cl) return c.json({ error: 'Cliente não encontrado.' }, 404);
  const month = today().slice(0, 7);
  const from = shift(month, -11);
  const [rows, open] = await Promise.all([
    stored(c.env, 'r.client_id = ? AND (r.month IS NULL OR r.month >= ?)', [id, from]),
    openMonths(c.env, from, month, id),
  ]);
  return c.json({ ...cl, items: [...rows, ...open].sort((a, b) => byDue(b, a)) });
});

const cents = (v: unknown) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Math.round(Number(v)) : null);

// { description, due_on, amount_cents }
finance.post('/clients/:id/receivables', async (c) => {
  const cid = c.req.param('id');
  const b = await c.req.json<Row>();
  const due = day(b.due_on);
  const amount = cents(b.amount_cents);
  if (!due) return c.json({ error: 'Escolha o vencimento.' }, 400);
  if (!amount) return c.json({ error: 'Confira o valor.' }, 400);
  if (!(await c.env.DB.prepare('SELECT id FROM clients WHERE id = ?').bind(cid).first())) return c.json({ error: 'Cliente não encontrado.' }, 404);
  const id = newId('rc');
  await c.env.DB.prepare("INSERT INTO receivables (id, client_id, kind, description, due_on, amount_cents, created_at, updated_at) VALUES (?, ?, 'avulso', ?, ?, ?, ?, ?)")
    .bind(id, cid, line(b.description, 200) || 'Avulso', due, amount, now(), now())
    .run();
  return c.json({ id });
});

// { description?, due_on?, amount_cents?, received_on?, received_cents? }  received_on: null = em aberto de novo
finance.patch('/receivables/:id', async (c) => {
  const b = await c.req.json<Row>();
  const cur = await c.env.DB.prepare("SELECT * FROM receivables WHERE id = ? AND kind != 'mensal'").bind(c.req.param('id')).first<Row>();
  if (!cur) return c.json({ error: 'Lançamento não encontrado.' }, 404);
  const set: Row = { updated_at: now() };
  if (line(b.description, 200)) set.description = line(b.description, 200);
  if (b.amount_cents !== undefined) {
    set.amount_cents = cents(b.amount_cents);
    if (!set.amount_cents) return c.json({ error: 'Confira o valor.' }, 400);
  }
  for (const k of ['due_on', 'received_on']) {
    if (b[k] === undefined) continue;
    set[k] = day(b[k]);
    if (set[k] === undefined) return c.json({ error: 'Data inválida.' }, 400);
  }
  // só a parcela de entrega pode ficar sem data própria (vale a do projeto)
  if (set.due_on === null && cur.kind !== 'entrega') return c.json({ error: 'Escolha o vencimento.' }, 400);
  if (set.received_on === null) set.received_cents = null;
  else if (set.received_on || b.received_cents !== undefined) {
    if (!set.received_on && !cur.received_on) return c.json({ error: 'Diga o dia do recebimento.' }, 400);
    set.received_cents = cents(b.received_cents) ?? cur.received_cents ?? set.amount_cents ?? cur.amount_cents;
  }
  await c.env.DB.prepare(`UPDATE receivables SET ${Object.keys(set).map((k) => `${k} = ?`).join(', ')} WHERE id = ?`).bind(...Object.values(set), cur.id).run();
  return c.json({ ok: true });
});

finance.delete('/receivables/:id', async (c) => {
  await c.env.DB.prepare("DELETE FROM receivables WHERE id = ? AND kind != 'mensal'").bind(c.req.param('id')).run();
  return c.json({ ok: true });
});

// Marca a mensalidade como paga { amount_cents? } (sem valor = o valor mensal)
finance.put('/clients/:id/payments/:month', async (c) => {
  const { id, month } = c.req.param();
  if (!MONTH.test(month)) return c.json({ error: 'Mês inválido.' }, 400);
  const cl = await c.env.DB.prepare('SELECT fee_cents, due_day FROM clients WHERE id = ?').bind(id).first<Row>();
  if (!cl) return c.json({ error: 'Cliente não encontrado.' }, 404);
  const b = await c.req.json<Row>().catch(() => ({}) as Row);
  const got = cents(b.amount_cents) ?? cl.fee_cents ?? 0;
  await c.env.DB.prepare(
    `INSERT INTO receivables (id, client_id, kind, month, description, due_on, amount_cents, received_on, received_cents, created_at, updated_at)
     VALUES (?, ?, 'mensal', ?, 'Mensalidade', ?, ?, ?, ?, ?, ?)
     ON CONFLICT(client_id, month) WHERE month IS NOT NULL DO UPDATE SET received_on = excluded.received_on, received_cents = excluded.received_cents, updated_at = excluded.updated_at`,
  )
    .bind(newId('rc'), id, month, dueIn(month, cl.due_day ?? 31), cl.fee_cents ?? got, today(), got, now(), now())
    .run();
  return c.json({ ok: true });
});

finance.delete('/clients/:id/payments/:month', async (c) => {
  await c.env.DB.prepare('DELETE FROM receivables WHERE client_id = ? AND month = ?').bind(c.req.param('id'), c.req.param('month')).run();
  return c.json({ ok: true });
});
