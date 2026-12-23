// Dados de quem assina pela Ars, chave Pix, modelo de contrato e o que acontece quando um contrato é assinado.
// Tudo mora em settings (o repositório é público): aqui só ficam os valores de partida, sem nada pessoal.
import { Hono } from 'hono';
import type { Env } from './index';
import { CONTRACT_MODEL, FIELDS, taxId } from './legal';
import { type Row, line } from './lib/base';
import { MODELS } from './projects';

const KEY = 'negocio';
export type Business = {
  contractor: { name: string; tax_id: string; address: string; city: string };
  pix_key: string;
  /** vazio = o texto de partida (CONTRACT_MODEL) */
  contract_model: string;
  /** o advogado já revisou o texto */
  reviewed: boolean;
  entry: { project_model: string; form_id: string | null; tasks: { title: string; days: number }[] };
};
const DEFAULTS: Business = {
  contractor: { name: '', tax_id: '', address: '', city: '' },
  pix_key: '',
  contract_model: '',
  reviewed: false,
  entry: {
    project_model: 'ars',
    form_id: null,
    tasks: [
      { title: 'Conferir o recebimento da primeira parcela', days: 1 },
      { title: 'Enviar o link da central e o código de acesso', days: 1 },
      { title: 'Preencher as datas das etapas do projeto', days: 2 },
      { title: 'Ler as respostas do briefing', days: 7 },
      { title: 'Marcar a reunião de diagnóstico', days: 7 },
    ],
  },
};

export async function business(env: Env): Promise<Business> {
  const s = await env.DB.prepare('SELECT value FROM settings WHERE key = ?').bind(KEY).first<{ value: string }>();
  const v = (s ? JSON.parse(s.value) : {}) as Partial<Business>;
  return { ...DEFAULTS, ...v, contractor: { ...DEFAULTS.contractor, ...v.contractor }, entry: { ...DEFAULTS.entry, ...v.entry } };
}

export const businessRoutes = new Hono<{ Bindings: Env }>();

businessRoutes.get('/business', async (c) => {
  const forms = await c.env.DB.prepare('SELECT id, title FROM forms WHERE archived = 0 AND open = 1 ORDER BY title').all();
  return c.json({ settings: await business(c.env), default_model: CONTRACT_MODEL, fields: FIELDS, forms: forms.results, models: MODELS.map(({ id, name }) => ({ id, name })) });
});

// Aceita só os pedaços que mudaram
businessRoutes.put('/business', async (c) => {
  const b = await c.req.json<Row>();
  const next = await business(c.env);
  const who = b.contractor ?? {};
  for (const k of ['name', 'address', 'city'] as const) if (who[k] !== undefined) next.contractor[k] = line(who[k], 300);
  if (who.tax_id !== undefined) {
    const id = taxId(who.tax_id);
    if (!id && line(who.tax_id, 40)) return c.json({ error: 'CPF ou CNPJ inválido. Confira os números.' }, 400);
    next.contractor.tax_id = id?.text ?? '';
  }
  if (b.pix_key !== undefined) next.pix_key = line(b.pix_key, 200);
  if (b.contract_model !== undefined) next.contract_model = String(b.contract_model ?? '').trim().slice(0, 60_000);
  if (b.reviewed !== undefined) next.reviewed = !!b.reviewed;
  const e = b.entry ?? {};
  if (e.project_model !== undefined) {
    if (!MODELS.some((m) => m.id === e.project_model)) return c.json({ error: 'Modelo de projeto inválido.' }, 400);
    next.entry.project_model = e.project_model;
  }
  if (e.form_id !== undefined) {
    if (e.form_id && !(await c.env.DB.prepare('SELECT id FROM forms WHERE id = ? AND archived = 0').bind(String(e.form_id)).first())) return c.json({ error: 'Formulário não encontrado.' }, 400);
    next.entry.form_id = e.form_id || null;
  }
  if (Array.isArray(e.tasks)) {
    next.entry.tasks = (e.tasks as Row[])
      .map((t) => ({ title: line(t?.title, 300), days: Math.min(365, Math.max(0, Math.floor(Number(t?.days)) || 0)) }))
      .filter((t) => t.title)
      .slice(0, 20);
  }
  await c.env.DB.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)').bind(KEY, JSON.stringify(next)).run();
  return c.json({ ok: true });
});
