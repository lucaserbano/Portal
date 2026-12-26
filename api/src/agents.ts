// Agentes do dia. O Worker é o relógio: o cron ou o botão cria a execução e chama a tarefa agendada do Claude,
// que trabalha na assinatura do dono e devolve os cartões pelo conector dos agentes (ver agent-tools.ts).
import { Hono } from 'hono';
import type { Env } from './index';
import { mailboxOn } from './caixa';
import { closeDay, dayItems, isOpen, openDay } from './day';
import { type Row, newId, now, today } from './lib/base';

export const AGENTS = [
  { id: 'carteiro', name: 'Carteiro', does: 'e-mails' },
  { id: 'secretario', name: 'Secretário', does: 'agenda e tarefas' },
  { id: 'arquivista', name: 'Arquivista', does: 'o que está parado' },
  { id: 'financeiro', name: 'Financeiro', does: 'recebimentos e contratos' },
  { id: 'conteudista', name: 'Conteudista', does: 'temas em alta, às segundas' },
] as const;
export type AgentId = (typeof AGENTS)[number]['id'];
const DAILY: AgentId[] = ['carteiro', 'secretario', 'arquivista', 'financeiro'];
const KEY = 'agentes';
const TIMEOUT_S = 40 * 60;

/** Segredo FIRE_<AGENTE>: "trig_… sk-ant-oat01-…" (endereço e chave da tarefa agendada) */
function secret(env: Env, agent: string) {
  const m = /^(trig_\w+)\s+(\S+)$/.exec(String((env as unknown as Row)[`FIRE_${agent.toUpperCase()}`] ?? '').trim());
  return m && { id: m[1], token: m[2] };
}
const paused = async (env: Env) => {
  const s = await env.DB.prepare('SELECT value FROM settings WHERE key = ?').bind(KEY).first<{ value: string }>();
  return !!(s && JSON.parse(s.value).paused);
};

const WHY: Record<number, string> = {
  400: 'A tarefa agendada está pausada no Claude ou recusou o pedido.',
  401: 'A chave deste agente não vale mais. Gere outra no Claude e grave de novo.',
  403: 'A conta do Claude não tem acesso às tarefas agendadas por aqui. Confira o plano e o Claude Code na web.',
  404: 'A tarefa agendada não foi encontrada no Claude.',
  429: 'O Claude chegou ao limite de disparos por hora. Tente mais tarde.',
};

/** Chama a tarefa no Claude (API experimental, sem SDK: platform.claude.com/docs/en/api/claude-code/routines-fire). Devolve o endereço da sessão ou o motivo da falha (nunca o texto da resposta: pode ter a chave). */
async function fire(env: Env, s: { id: string; token: string }, run: string): Promise<{ url?: string; error?: string }> {
  try {
    const r = await fetch(`${env.CLAUDE_BASE || 'https://api.anthropic.com'}/v1/claude_code/routines/${s.id}/fire`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${s.token}`, 'anthropic-version': '2026-10-21', 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: `execucao: ${run}` }),
      signal: AbortSignal.timeout(15_000),
    });
    if (!r.ok) return { error: WHY[r.status] ?? `O Claude não atendeu (erro ${r.status}). Tente de novo.` };
    const url = ((await r.json().catch(() => ({}))) as Row).claude_code_session_url;
    return { url: typeof url === 'string' && url.startsWith('https://claude.ai/') ? url : undefined };
  } catch {
    return { error: 'Não deu para falar com o Claude. Tente de novo.' };
  }
}

/** Um disparo por agente e turno. Quem já rodou no turno é pulado; quem falhou ou não respondeu tenta de novo. */
export async function fireAgents(env: Env, slot: string, ids: readonly AgentId[], by: 'horario' | 'botao') {
  const one = async (agent: AgentId) => {
    const s = secret(env, agent);
    if (!s) return false;
    const t = now();
    const run = await env.DB.prepare(
      `INSERT INTO agent_runs (id, day, agent, slot, asked_by, status, asked_at) VALUES (?, ?, ?, ?, ?, 'pedido', ?)
       ON CONFLICT(day, agent, slot) DO UPDATE SET status = 'pedido', error = NULL, asked_at = excluded.asked_at, started_at = NULL
       WHERE agent_runs.status = 'erro' OR (agent_runs.status IN ('pedido', 'rodando') AND agent_runs.asked_at < ?) RETURNING id`,
    )
      .bind(newId('ex'), today(), agent, slot, by, t, t - TIMEOUT_S)
      .first<{ id: string }>();
    if (!run) return false;
    const { url, error } = await fire(env, s, run.id);
    // só mexe se o agente ainda não começou: ele pode ser mais rápido que a resposta do disparo
    if (error) await env.DB.prepare("UPDATE agent_runs SET status = 'erro', error = ? WHERE id = ? AND status = 'pedido'").bind(error, run.id).run();
    else await env.DB.prepare('UPDATE agent_runs SET session_url = ? WHERE id = ?').bind(url ?? null, run.id).run();
    return !error;
  };
  return { fired: (await Promise.all(ids.map(one))).filter(Boolean).length };
}

/** Quem roda de manhã: às segundas entra o conteudista */
const morning = (): AgentId[] => (new Date(`${today()}T12:00:00Z`).getUTCDay() === 1 ? [...DAILY, 'conteudista'] : DAILY);

/** O carteiro volta ao longo do dia (hora UTC → turno); às 7h ele roda com os outros */
const MAIL: Record<number, string> = { 15: 'correio-12', 18: 'correio-15', 22: 'correio-19' };

/** Horários do dia. O cron é um só (em UTC: 10h, 15h, 16h, 18h e 22h = 7h, 12h, 13h, 15h e 19h em Brasília); os dias da semana são decididos aqui. */
export async function tick(env: Env, when: Date) {
  const hour = when.getUTCHours();
  await turn(env, when, hour);
  if (hour === 22) await closeDay(env);
}
async function turn(env: Env, when: Date, hour: number) {
  const weekend = [0, 6].includes(when.getUTCDay()); // nestes horários o dia é o mesmo em UTC e em Brasília
  if (weekend || (await paused(env))) return;
  if (hour === 10) await openDay(env, 'horario');
  // dia que o dono já finalizou continua finalizado
  if (!(await isOpen(env))) return;
  if (hour === 10) await fireAgents(env, 'manha', morning(), 'horario');
  if (hour === 16) await fireAgents(env, 'tarde', ['secretario'], 'horario');
  if (MAIL[hour]) await fireAgents(env, MAIL[hour], ['carteiro'], 'horario');
}

const view = (r: Row) => {
  const lost = ['pedido', 'rodando'].includes(r.status) && r.asked_at < now() - TIMEOUT_S;
  return { status: lost ? 'erro' : r.status, error: lost ? 'O agente não respondeu. Rode de novo.' : r.error, summary: r.summary, session_url: r.session_url, asked_at: r.asked_at, finished_at: r.finished_at };
};
const lastRun = async (env: Env, agent: string) => {
  const r = await env.DB.prepare('SELECT * FROM agent_runs WHERE day = ? AND agent = ? ORDER BY asked_at DESC, rowid DESC LIMIT 1').bind(today(), agent).first<Row>();
  return r && view(r);
};

export const agents = new Hono<{ Bindings: Env }>();

agents.get('/day', async (c) => {
  const [w, items, off, ...runs] = await Promise.all([
    c.env.DB.prepare('SELECT * FROM workdays WHERE day = ?').bind(today()).first<Row>(),
    dayItems(c.env),
    paused(c.env),
    ...AGENTS.map((a) => lastRun(c.env, a.id)),
  ]);
  return c.json({
    day: today(),
    started_at: w?.started_at ?? null,
    ended_at: w?.ended_at ?? null,
    summary: w?.summary_json ? JSON.parse(w.summary_json) : null,
    paused: off,
    agents: AGENTS.map((a, i) => ({ ...a, connected: !!secret(c.env, a.id), run: runs[i] })),
    items,
  });
});

agents.post('/day/start', async (c) => {
  await openDay(c.env, 'botao');
  return c.json(await fireAgents(c.env, 'manha', morning(), 'botao'));
});
agents.post('/day/end', async (c) => {
  await closeDay(c.env);
  return c.json({ ok: true });
});

// Rodar um agente de novo, fora do turno
agents.post('/agents/:agent/run', async (c) => {
  const a = AGENTS.find((x) => x.id === c.req.param('agent'));
  if (!a) return c.json({ error: 'Agente não encontrado.' }, 404);
  if (!secret(c.env, a.id)) return c.json({ error: `${a.name} ainda não está ligado. Veja em Ajustes.` }, 409);
  const last = await lastRun(c.env, a.id);
  if (last && ['pedido', 'rodando'].includes(last.status)) return c.json({ error: `${a.name} já está trabalhando.` }, 409);
  return c.json(await fireAgents(c.env, `x:${now()}`, [a.id], 'botao'));
});

agents.get('/agents/settings', async (c) => c.json({ paused: await paused(c.env), mailbox: await mailboxOn(c.env), url: `${c.env.AGENTS_URL ?? c.env.SITE_URL}/mcp`, agents: AGENTS.map((a) => ({ ...a, connected: !!secret(c.env, a.id) })) }));
agents.put('/agents/settings', async (c) => {
  const b = await c.req.json<Row>();
  await c.env.DB.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)').bind(KEY, JSON.stringify({ paused: !!b.paused })).run();
  return c.json({ ok: true });
});
