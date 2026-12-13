// Financeiro por cliente: valor mensal, vencimento e "pago" mês a mês (datas no fuso de Brasília)
import { Hono } from 'hono';
import type { Env } from './index';
import { TZ, zoned } from './caldav';

const now = () => Math.floor(Date.now() / 1000);
type Row = Record<string, any>;
const DAY = 86400;

/** Ano e mês de hoje em Brasília */
export function thisMonth() {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' })
      .formatToParts(new Date())
      .map((x) => [x.type, x.value]),
  );
  return { y: +p.year, m: +p.month, d: +p.day };
}
const ym = (y: number, m: number) => `${y}-${String(m).padStart(2, '0')}`;
const parseMonth = (s: string | undefined) => {
  const r = /^(\d{4})-(\d{2})$/.exec(s ?? '');
  if (r && +r[2] >= 1 && +r[2] <= 12) return { y: +r[1], m: +r[2] };
  const t = thisMonth();
  return { y: t.y, m: t.m };
};
/** Início do dia do vencimento (meses curtos: último dia do mês) */
export function dueAt(y: number, m: number, day: number) {
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return zoned(y, m, Math.min(day, last), 0, 0, 0, TZ);
}
export const money = (c: number) => (c / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

/** Situação de cada cliente com contrato num mês */
export async function monthStatus(env: Env, y: number, m: number) {
  const month = ym(y, m);
  const [cls, pays] = await Promise.all([
    env.DB.prepare('SELECT id, name, fee_cents, due_day, created_at FROM clients WHERE archived = 0 AND fee_cents > 0 AND due_day BETWEEN 1 AND 31 ORDER BY position, name').all<Row>(),
    env.DB.prepare('SELECT * FROM payments WHERE month = ?').bind(month).all<Row>(),
  ]);
  const paid = new Map(pays.results.map((p) => [p.client_id, p]));
  const t = now();
  // meses antes do cadastro do cliente não cobram (só se já houver pagamento registrado)
  const monthEnd = dueAt(y, m, 31) + DAY;
  return cls.results.filter((c) => paid.has(c.id) || monthEnd > c.created_at).map((c) => {
    const at = dueAt(y, m, c.due_day);
    const p = paid.get(c.id);
    const status = p ? 'pago' : t >= at + DAY ? 'atrasado' : t >= at ? 'hoje' : 'a vencer';
    return {
      id: c.id,
      name: c.name,
      fee_cents: c.fee_cents,
      due_day: c.due_day,
      due_at: at,
      status,
      paid: p ? { amount_cents: p.amount_cents, paid_at: p.paid_at } : null,
    };
  });
}

export const finance = new Hono<{ Bindings: Env }>();

finance.get('/finance', async (c) => {
  const { y, m } = parseMonth(c.req.query('month'));
  const rows = await monthStatus(c.env, y, m);
  const sum = (f: (r: (typeof rows)[number]) => number) => rows.reduce((a, r) => a + f(r), 0);
  return c.json({
    month: ym(y, m),
    clients: rows,
    totals: {
      expected: sum((r) => r.fee_cents),
      received: sum((r) => r.paid?.amount_cents ?? 0),
      pending: sum((r) => (r.paid ? 0 : r.fee_cents)),
      late: sum((r) => (r.status === 'atrasado' ? r.fee_cents : 0)),
      late_count: rows.filter((r) => r.status === 'atrasado').length,
    },
  });
});

// Histórico de um cliente: os últimos 12 meses (a partir do mês em que começou a ter valor)
finance.get('/clients/:id/payments', async (c) => {
  const cl = await c.env.DB.prepare('SELECT fee_cents, due_day, created_at FROM clients WHERE id = ?').bind(c.req.param('id')).first<Row>();
  if (!cl) return c.json({ error: 'Cliente não encontrado.' }, 404);
  const pays = new Map(
    (await c.env.DB.prepare('SELECT * FROM payments WHERE client_id = ?').bind(c.req.param('id')).all<Row>()).results.map((p) => [p.month, p]),
  );
  const t = thisMonth();
  const months = [];
  for (let i = 0; i < 12; i++) {
    const d = new Date(Date.UTC(t.y, t.m - 1 - i, 1));
    const y = d.getUTCFullYear();
    const m = d.getUTCMonth() + 1;
    const p = pays.get(ym(y, m));
    // antes do cadastro do cliente só aparecem meses que têm pagamento registrado
    if (!p && dueAt(y, m, 31) < cl.created_at) continue;
    months.push({ month: ym(y, m), due_at: cl.due_day ? dueAt(y, m, cl.due_day) : null, paid: p ? { amount_cents: p.amount_cents, paid_at: p.paid_at } : null });
  }
  return c.json({ fee_cents: cl.fee_cents, due_day: cl.due_day, months });
});

// Marca o mês como pago { amount_cents? } (sem valor = o valor mensal)
finance.put('/clients/:id/payments/:month', async (c) => {
  const { id, month } = c.req.param();
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return c.json({ error: 'Mês inválido.' }, 400);
  const cl = await c.env.DB.prepare('SELECT fee_cents FROM clients WHERE id = ?').bind(id).first<Row>();
  if (!cl) return c.json({ error: 'Cliente não encontrado.' }, 404);
  const b = await c.req.json<Row>().catch(() => ({}) as Row);
  const amount = Number.isFinite(Number(b.amount_cents)) && Number(b.amount_cents) > 0 ? Math.round(Number(b.amount_cents)) : (cl.fee_cents ?? 0);
  await c.env.DB.prepare(
    'INSERT INTO payments (client_id, month, amount_cents, paid_at) VALUES (?, ?, ?, ?) ON CONFLICT(client_id, month) DO UPDATE SET amount_cents = excluded.amount_cents, paid_at = excluded.paid_at',
  )
    .bind(id, month, amount, now())
    .run();
  return c.json({ ok: true });
});

finance.delete('/clients/:id/payments/:month', async (c) => {
  await c.env.DB.prepare('DELETE FROM payments WHERE client_id = ? AND month = ?').bind(c.req.param('id'), c.req.param('month')).run();
  return c.json({ ok: true });
});

/** Vencimentos dentro de um intervalo (Agenda e widget) */
export async function duesBetween(env: Env, from: number, to: number) {
  const out: { client_id: string; client: string; at: number; month: string; amount_cents: number; paid: boolean; late: boolean }[] = [];
  const a = new Date((from - 3 * 3600) * 1000);
  const b = new Date((to - 3 * 3600) * 1000);
  for (let d = new Date(Date.UTC(a.getUTCFullYear(), a.getUTCMonth(), 1)); d <= b; d = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1))) {
    const y = d.getUTCFullYear();
    const m = d.getUTCMonth() + 1;
    for (const r of await monthStatus(env, y, m)) {
      if (r.due_at < from || r.due_at >= to) continue;
      out.push({ client_id: r.id, client: r.name, at: r.due_at, month: ym(y, m), amount_cents: r.fee_cents, paid: !!r.paid, late: r.status === 'atrasado' });
    }
  }
  return out.sort((x, y) => x.at - y.at);
}
