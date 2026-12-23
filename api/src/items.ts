// Cartões dos agentes: o dono faz, adia, descarta ou desfaz. É aqui, e só aqui, que uma sugestão vira ação.
import { Hono } from 'hono';
import type { Env } from './index';
import { addDays } from './day';
import { type Row, day, line, now, today } from './lib/base';
import { sendMail } from './mail';

const noon = (d: string) => Date.parse(`${d}T12:00:00-03:00`) / 1000;
class Refused extends Error {
  constructor(
    message: string,
    public status: 409 | 502 = 409,
  ) {
    super(message);
  }
}

/** Executa e devolve o que aconteceu. Os ids saem do id do cartão: repetir não cria em dobro. */
async function perform(env: Env, i: Row, edit: Row): Promise<string> {
  const a = JSON.parse(i.action_json) as Row;
  const db = env.DB;
  const h = String(i.id).slice(3);
  const t = now();
  const titulo = line(edit.titulo, 300) || a.titulo;
  const texto = String(edit.texto ?? '').trim().slice(0, 5000) || a.texto;
  switch (a.tipo) {
    case 'criar_tarefa':
      await db.prepare('INSERT OR IGNORE INTO tasks (id, title, description_md, due_at, client_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)').bind(`t_${h}`, titulo, a.descricao ?? '', a.prazo ? noon(a.prazo) : null, i.client_id, t, t).run();
      return 'Tarefa criada no Inbox.';
    case 'mudar_prazo': {
      const cur = await db.prepare('SELECT due_at FROM tasks WHERE id = ? AND done_at IS NULL').bind(a.tarefa_id).first<Row>();
      if (!cur) throw new Refused('Esta tarefa já foi concluída ou apagada.');
      const due = noon(a.prazo);
      await db.batch([
        db.prepare('UPDATE tasks SET due_at = ?, updated_at = ? WHERE id = ?').bind(due, t, a.tarefa_id),
        db.prepare("INSERT INTO task_history (task_id, at, field, old_value, new_value) VALUES (?, ?, 'due_at', ?, ?)").bind(a.tarefa_id, t, cur.due_at === null ? null : String(cur.due_at), String(due)),
      ]);
      return `Prazo mudado para ${a.prazo.split('-').reverse().join('/')}.`;
    }
    case 'aceitar_tema': {
      const r = await db
        .prepare("INSERT OR IGNORE INTO themes (id, client_id, title, notes, pillar, format, source, position, created_at, updated_at) SELECT ?1, c.id, ?2, ?3, ?4, ?5, 'conteudista', (SELECT COALESCE(MAX(position), 0) + 1 FROM themes WHERE client_id = c.id), ?6, ?6 FROM clients c WHERE c.id = ?7")
        .bind(`th_${h}`, titulo, a.ideia ?? '', a.linha ?? '', a.formato, t, a.cliente_id)
        .run();
      if (!r.meta.changes) throw new Refused('Este cliente não existe mais.');
      return 'Tema no banco do cliente.';
    }
    case 'responder_email': {
      // marca antes de enviar: nunca manda duas vezes
      const m = await db.prepare('UPDATE mail_seen SET replied_at = ? WHERE id = ? AND replied_at IS NULL RETURNING message_id').bind(t, a.mensagem_id).first<Row>();
      if (!m) throw new Refused('Esta mensagem já foi respondida ou saiu da lista.');
      const ref = /^<[^<>\s]+>$/.test(m.message_id) ? { 'In-Reply-To': m.message_id, References: m.message_id } : undefined;
      const ok = await sendMail(env, { to: a.para, bcc: env.ARS_IMAP_USER || env.NOTIFY_EMAIL, subject: a.assunto, text: texto, headers: ref }).catch(() => false);
      if (!ok) {
        await db.prepare('UPDATE mail_seen SET replied_at = NULL WHERE id = ?').bind(a.mensagem_id).run();
        throw new Refused('O serviço de e-mail recusou o envio. Tente de novo.', 502);
      }
      return `Resposta enviada para ${a.para}.`;
    }
    // a conversa abre no aparelho do dono; o portal não envia nada
    case 'mensagem_cliente':
      return 'Mensagem aberta para você enviar.';
    case 'abrir_rascunho':
      return 'Rascunho aberto no Gmail.';
    default:
      throw new Refused('Ação desconhecida.');
  }
}

export const items = new Hono<{ Bindings: Env }>();

// { titulo?, texto? }  (ajustes feitos na tela)
items.post('/agent-items/:id/do', async (c) => {
  const id = c.req.param('id');
  const t = now();
  const i = await c.env.DB.prepare("UPDATE agent_items SET state = 'fazendo', updated_at = ? WHERE id = ? AND action_json IS NOT NULL AND (state IN ('novo', 'adiado') OR (state = 'fazendo' AND updated_at < ?)) RETURNING *").bind(t, id, t - 120).first<Row>();
  if (!i) return c.json({ error: 'Este cartão já foi resolvido.' }, 409);
  try {
    const result = await perform(c.env, i, await c.req.json<Row>().catch(() => ({})));
    await c.env.DB.prepare("UPDATE agent_items SET state = 'feito', result = ?, decided_at = ?, updated_at = ? WHERE id = ?").bind(result, now(), now(), id).run();
    return c.json({ ok: true, result });
  } catch (e) {
    await c.env.DB.prepare("UPDATE agent_items SET state = 'novo', until_day = NULL WHERE id = ?").bind(id).run();
    if (e instanceof Refused) return c.json({ error: e.message }, e.status);
    throw e;
  }
});

// { state: 'feito' | 'descartado' | 'adiado' | 'novo', until? }
items.patch('/agent-items/:id', async (c) => {
  const b = await c.req.json<Row>();
  if (!['feito', 'descartado', 'adiado', 'novo'].includes(b.state)) return c.json({ error: 'Situação inválida.' }, 400);
  const until = b.state === 'adiado' ? (b.until ? day(b.until) : addDays(today(), 1)) : null;
  if (until === undefined) return c.json({ error: 'Data inválida.' }, 400);
  // com resultado = a ação já aconteceu, não dá para desfazer daqui
  const r = await c.env.DB.prepare("UPDATE agent_items SET state = ?, until_day = ?, decided_at = ?, updated_at = ? WHERE id = ? AND result IS NULL AND state != 'fazendo'")
    .bind(b.state, until, ['feito', 'descartado'].includes(b.state) ? now() : null, now(), c.req.param('id'))
    .run();
  return r.meta.changes ? c.json({ ok: true }) : c.json({ error: 'Este cartão já foi resolvido.' }, 409);
});
