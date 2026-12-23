// Dia de trabalho: abre às 7h ou no botão, fecha às 19h ou no botão. O resumo é uma conta do portal, sem gastar o Claude.
import type { Env } from './index';
import { type Row, now, today } from './lib/base';

const KEEP = 14; // dias que um cartão sem resposta continua na tela
export const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86400_000).toISOString().slice(0, 10);
/** Início do dia em Brasília, em segundos */
export const dayStart = (d: string) => Date.parse(`${d}T00:00:00-03:00`) / 1000;

/** Só o botão reabre um dia já finalizado */
export const openDay = (env: Env, by: 'horario' | 'botao') =>
  env.DB.prepare(`INSERT INTO workdays (day, started_at, started_by) VALUES (?, ?, ?) ON CONFLICT(day) DO ${by === 'botao' ? 'UPDATE SET ended_at = NULL, summary_json = NULL' : 'NOTHING'}`).bind(today(), now(), by).run();

export const isOpen = async (env: Env) => !!(await env.DB.prepare('SELECT 1 FROM workdays WHERE day = ? AND ended_at IS NULL').bind(today()).first());

export async function closeDay(env: Env) {
  const d = today();
  if (!(await isOpen(env))) return;
  const t0 = dayStart(d);
  const [done, acted, pending, received, next] = await env.DB.batch<Row>([
    env.DB.prepare('SELECT title FROM tasks WHERE done_at >= ? AND done_at < ? ORDER BY done_at').bind(t0, t0 + 86400),
    env.DB.prepare("SELECT COUNT(*) AS n FROM agent_items WHERE kind = 'acao' AND state = 'feito' AND decided_at >= ?").bind(t0),
    env.DB.prepare("SELECT COUNT(*) AS n FROM agent_items WHERE kind = 'acao' AND state = 'novo' AND day > ?").bind(addDays(d, -KEEP)),
    env.DB.prepare('SELECT COALESCE(SUM(received_cents), 0) AS n FROM receivables WHERE received_on = ?').bind(d),
    env.DB.prepare('SELECT title, due_at FROM tasks WHERE done_at IS NULL AND due_at >= ? AND due_at < ? ORDER BY due_at LIMIT 10').bind(t0 + 86400, t0 + 2 * 86400),
  ]);
  const summary = {
    done: done.results.length,
    done_titles: done.results.slice(0, 10).map((r) => r.title),
    acted: acted.results[0].n,
    pending: pending.results[0].n,
    received_cents: received.results[0].n,
    tomorrow: next.results,
  };
  await env.DB.prepare('UPDATE workdays SET ended_at = ?, summary_json = ? WHERE day = ? AND ended_at IS NULL').bind(now(), JSON.stringify(summary), d).run();
}

/** Número para abrir a conversa no WhatsApp (com o 55 do Brasil) */
const phone = (v: unknown) => {
  const n = String(v ?? '').replace(/\D/g, '').replace(/^0+/, '');
  return n.length === 10 || n.length === 11 ? `55${n}` : n.length >= 12 && n.length <= 15 ? n : null;
};

/** Cartões da tela: ações em aberto, adiados que venceram e o que foi informado ou resolvido hoje */
export async function dayItems(env: Env) {
  const d = today();
  const rows = (
    await env.DB.prepare(
      `SELECT i.id, i.agent, i.day, i.kind, i.title, i.text, i.action_json, i.client_id, i.task_id, i.state, i.result, c.name AS client, c.contact_phone
       FROM agent_items i LEFT JOIN clients c ON c.id = i.client_id
       WHERE (i.kind = 'acao' AND i.state IN ('novo', 'fazendo') AND i.day > ?1)
          OR (i.state = 'adiado' AND i.until_day <= ?2)
          OR (i.kind = 'feito' AND i.state = 'novo' AND i.day = ?2)
          OR (i.state = 'feito' AND i.decided_at >= ?3)
       ORDER BY i.state = 'feito', i.day DESC, i.rowid`,
    )
      .bind(addDays(d, -KEEP), d, dayStart(d))
      .all<Row>()
  ).results;
  return rows.map(({ action_json, contact_phone, ...i }) => ({ ...i, phone: phone(contact_phone), state: i.state === 'adiado' ? 'novo' : i.state, action: action_json ? JSON.parse(action_json) : null }));
}
