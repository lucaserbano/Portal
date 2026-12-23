// Entrada automática: contrato assinado cria o projeto com as etapas, as tarefas, o pedido do briefing e as
// parcelas, e liga a central do cliente. Só vale para contrato gerado de orçamento e só acontece uma vez.
import type { Env } from './index';
import { business } from './business';
import { split } from './finance';
import { type Row, newLink, now } from './lib/base';
import { MODELS } from './projects';
import { totalOf } from './proposals';

const NEW_SECTIONS = ['projeto', 'formularios', 'contrato'];
const plus = (d: string, days: number) => new Date(Date.parse(`${d}T00:00:00Z`) + days * 86400_000).toISOString().slice(0, 10);

/** Grava a assinatura. Os ids saem do id do contrato: dois pedidos ao mesmo tempo não criam nada em dobro. */
export async function signContract(env: Env, k: Row, signedOn: string, fieldsJson: string): Promise<{ started: boolean }> {
  const h = String(k.id).slice(3);
  const db = env.DB;
  const [{ entry }, p] = await Promise.all([business(env), db.prepare('SELECT * FROM proposals WHERE id = ?').bind(k.proposal_id).first<Row>()]);
  const first = !k.started_at;
  const pid: string = k.project_id ?? `pj_${h}`;
  const t = now();
  const stmts: D1PreparedStatement[] = [];
  if (first) {
    if (!k.project_id) {
      const stages = MODELS.find((m) => m.id === entry.project_model)?.stages ?? [];
      stmts.push(
        db.prepare('INSERT OR IGNORE INTO projects (id, client_id, name, start_on, end_on, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)').bind(pid, k.client_id, k.title, signedOn, p?.deadline_days ? plus(signedOn, p.deadline_days) : null, t, t),
        ...stages.map((s, i) => db.prepare('INSERT OR IGNORE INTO project_stages (id, project_id, name, position) VALUES (?, ?, ?, ?)').bind(`et_${h}_${i}`, pid, s, i + 1)),
      );
    }
    stmts.push(
      // prazo ao meio-dia de Brasília; a tarefa nasce no Inbox, ligada ao cliente
      ...entry.tasks.map((x, i) =>
        db.prepare('INSERT OR IGNORE INTO tasks (id, title, due_at, client_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)').bind(`t_${h}_${i}`, x.title, Date.parse(`${plus(signedOn, x.days)}T12:00:00-03:00`) / 1000, k.client_id, t, t),
      ),
      db
        .prepare(
          `INSERT OR IGNORE INTO form_assignments (id, form_id, client_id, sent_at) SELECT ?1, f.id, ?2, ?3 FROM forms f
           WHERE f.id = ?4 AND f.archived = 0 AND NOT EXISTS (SELECT 1 FROM form_assignments a WHERE a.form_id = f.id AND a.client_id = ?2 AND a.answered_at IS NULL)`,
        )
        .bind(`fa_${h}`, k.client_id, t, entry.form_id),
      db.prepare('UPDATE clients SET share_token = COALESCE(share_token, ?) WHERE id = ?').bind(newLink(), k.client_id),
      // lista vazia = tudo ligado; se o dono escolheu seções, acrescenta só as que o projeto precisa
      ...NEW_SECTIONS.map((s) =>
        db.prepare(`UPDATE clients SET hub_sections = json_insert(hub_sections, '$[#]', ?1) WHERE id = ?2 AND hub_sections IS NOT NULL AND NOT EXISTS (SELECT 1 FROM json_each(hub_sections) WHERE value = ?1)`).bind(s, k.client_id),
      ),
    );
  }
  const [a, b] = split(p ? totalOf(p) : 0);
  const parcel = (n: number, kind: string, description: string, due: string | null, amount: number) =>
    db
      .prepare('INSERT OR IGNORE INTO receivables (id, client_id, contract_id, project_id, kind, description, due_on, amount_cents, created_at, updated_at) SELECT ?, ?, ?, (SELECT id FROM projects WHERE id = ?), ?, ?, ?, ?, ?, ?')
      .bind(`rc_${h}_${n}`, k.client_id, k.id, pid, kind, `${k.title}: ${description}`, due, amount, t, t);
  if (a) stmts.push(parcel(1, 'assinatura', 'primeira parcela', signedOn, a));
  if (b) stmts.push(parcel(2, 'entrega', 'segunda parcela', null, b));
  stmts.push(
    db.prepare("UPDATE contracts SET status = 'assinado', signed_on = ?, fields_json = ?, project_id = (SELECT id FROM projects WHERE id = ?), started_at = COALESCE(started_at, ?), updated_at = ? WHERE id = ?").bind(signedOn, fieldsJson, pid, t, t, k.id),
  );
  await db.batch(stmts);
  return { started: first };
}

/** Parcelas do contrato que ainda não foram pagas (contrato apagado ou assinatura desfeita) */
export const dropOpenParcels = (env: Env, contractId: string) =>
  env.DB.prepare("DELETE FROM receivables WHERE contract_id = ? AND received_on IS NULL AND kind IN ('assinatura', 'entrega')").bind(contractId);
