// Conexão com a Meta: Instagram orgânico (insights da conta e dos posts) e Meta Ads (investimento e campanhas).
// Um token só, de "usuário do sistema" do Gerenciador de Negócios, no segredo META_TOKEN do Worker.
// Os números ficam guardados em meta_cache por algumas horas, para não estourar o limite da API.
import { Hono } from 'hono';
import type { Env } from './index';
import { brandOf, hmac, signedUrl } from './files';
import { publicProfile } from './editorial';
import { sendMail } from './mail';
import { sameText } from './auth';

const now = () => Math.floor(Date.now() / 1000);
type Row = Record<string, any>;
const DAY = 86400;
const TZ = -3 * 3600; // Brasília (sem horário de verão)
const CACHE_S = 6 * 3600;
const PERIODS = [7, 30, 90];

export const metaReady = (env: Env) => !!env.META_TOKEN;
const graphBase = (env: Env) => env.META_GRAPH || 'https://graph.facebook.com/v23.0';

/** GET na Graph API; erro vira Error com a mensagem da Meta */
async function graph(env: Env, path: string, params: Record<string, string | number> = {}) {
  const u = new URL(`${graphBase(env)}/${path.replace(/^\//, '')}`);
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, String(v));
  const r = await fetch(u, { headers: { Authorization: `Bearer ${env.META_TOKEN}` } });
  const j = (await r.json().catch(() => ({}))) as Row;
  if (!r.ok || j.error) throw new Error(j.error?.error_user_msg || j.error?.message || `Meta respondeu ${r.status}`);
  return j;
}

// ---------- datas (sempre no dia de Brasília) ----------
const ymd = (s: number) => new Date((s + TZ) * 1000).toISOString().slice(0, 10);
/** início do dia (meia-noite em Brasília) em segundos */
const dayStart = (d: string) => Date.parse(`${d}T00:00:00Z`) / 1000 - TZ;
const addDays = (d: string, n: number) => ymd(dayStart(d) + n * DAY + 3600);
const daysBetween = (a: string, b: string) => Math.round((dayStart(b) - dayStart(a)) / DAY) + 1;
export type Period = { since: string; until: string; days: number; label: string };
const MONTHS = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const br = (d: string) => d.split('-').reverse().join('/');

/** últimos N dias completos (até ontem) */
export function lastDays(days: number): Period {
  const until = addDays(ymd(now()), -1);
  const since = addDays(until, -(days - 1));
  return { since, until, days, label: `${br(since)} a ${br(until)}` };
}
/** mês fechado AAAA-MM */
export function monthPeriod(m: string): Period {
  const [y, mo] = m.split('-').map(Number);
  const since = `${m}-01`;
  const until = ymd(Date.UTC(y, mo, 1) / 1000 - TZ - DAY + 3600);
  return { since, until, days: daysBetween(since, until), label: `${MONTHS[mo - 1]} de ${y}` };
}
const prevOf = (p: Period): Period => {
  const until = addDays(p.since, -1);
  const since = addDays(until, -(p.days - 1));
  return { since, until, days: p.days, label: '' };
};
/** pedaços de até 30 dias (limite da API de insights do Instagram) */
function chunks(p: Period) {
  const out: [string, string][] = [];
  for (let a = p.since; a <= p.until; a = addDays(a, 30)) {
    const b = addDays(a, 29);
    out.push([a, b < p.until ? b : p.until]);
  }
  return out;
}
const range = (a: string, b: string) => ({ since: dayStart(a), until: dayStart(b) + DAY });

// ---------- Instagram ----------
const IG_TOTALS = ['reach', 'views', 'total_interactions', 'likes', 'comments', 'saves', 'shares', 'profile_views', 'accounts_engaged'] as const;
type Totals = Record<string, number>;
export type TopPost = {
  id: string;
  caption: string;
  type: string;
  permalink: string;
  thumb: string | null;
  timestamp: string;
  likes: number;
  comments: number;
  saves: number | null;
  shares: number | null;
  reach: number | null;
  views: number | null;
  interactions: number | null;
};
export type IgMetrics = {
  username: string;
  followers: number | null;
  totals: Totals;
  prev: Totals;
  new_followers: number | null;
  new_followers_prev: number | null;
  posts: number;
  series: { reach: { d: string; v: number }[]; followers: { d: string; v: number }[] };
  top: TopPost[];
  error?: string;
};

async function igTotals(env: Env, ig: string, p: Period, fallback: boolean): Promise<Totals> {
  const t: Totals = {};
  const add = (data: Row[]) => {
    for (const m of data ?? []) t[m.name] = (t[m.name] ?? 0) + Number(m.total_value?.value ?? 0);
  };
  for (const [a, b] of chunks(p)) {
    const q = { metric_type: 'total_value', period: 'day', ...range(a, b) };
    try {
      add((await graph(env, `${ig}/insights`, { ...q, metric: IG_TOTALS.join(',') })).data);
    } catch (e) {
      if (!fallback) throw e;
      // conta pequena ou métrica indisponível: pede uma a uma e fica com o que vier
      for (const m of IG_TOTALS) {
        try {
          add((await graph(env, `${ig}/insights`, { ...q, metric: m })).data);
        } catch {}
      }
    }
  }
  return t;
}

/** série diária (reach / follower_count); end_time marca o fim do dia */
async function igSeries(env: Env, ig: string, metric: string, p: Period) {
  const out: { d: string; v: number }[] = [];
  for (const [a, b] of chunks(p)) {
    const j = await graph(env, `${ig}/insights`, { metric, period: 'day', ...range(a, b) });
    for (const v of j.data?.[0]?.values ?? []) out.push({ d: ymd(Date.parse(v.end_time) / 1000 - DAY / 2), v: Number(v.value ?? 0) });
  }
  return out.filter((x) => x.d >= p.since && x.d <= p.until);
}

async function igMetrics(env: Env, ig: string, p: Period): Promise<IgMetrics> {
  const prev = prevOf(p);
  const prof = await graph(env, ig, { fields: 'username,followers_count' });
  const [totals, prevTotals, reach] = await Promise.all([
    igTotals(env, ig, p, true),
    igTotals(env, ig, prev, false).catch(() => ({}) as Totals),
    igSeries(env, ig, 'reach', p).catch(() => []),
  ]);
  // novos seguidores: a Meta só guarda os últimos 30 dias
  const fWin: Period = { ...p, since: p.since > addDays(ymd(now()), -30) ? p.since : addDays(ymd(now()), -30) };
  const followers = fWin.since <= p.until ? await igSeries(env, ig, 'follower_count', fWin).catch(() => []) : [];
  const fPrev: Period = { ...prev, since: prev.since > addDays(ymd(now()), -30) ? prev.since : addDays(ymd(now()), -30) };
  const followersPrev = fPrev.since <= prev.until && p.days <= 15 ? await igSeries(env, ig, 'follower_count', fPrev).catch(() => []) : [];

  // posts do período: os 6 com mais curtidas + comentários ganham os números completos
  const { since, until } = range(p.since, p.until);
  const media = (
    await graph(env, `${ig}/media`, {
      fields: 'id,caption,media_type,media_product_type,permalink,thumbnail_url,media_url,timestamp,like_count,comments_count',
      limit: 100,
      since,
      until,
    }).catch(() => ({ data: [] }))
  ).data as Row[];
  const inP = media.filter((m) => {
    const s = Date.parse(m.timestamp) / 1000;
    return s >= since && s < until;
  });
  const best = [...inP].sort((a, b) => (b.like_count ?? 0) + (b.comments_count ?? 0) - ((a.like_count ?? 0) + (a.comments_count ?? 0))).slice(0, 6);
  const top = await Promise.all(
    best.map(async (m): Promise<TopPost> => {
      const ins: Totals = {};
      for (const metric of ['reach,saved,shares,total_interactions,views', 'reach,saved,total_interactions', 'reach']) {
        try {
          for (const x of (await graph(env, `${m.id}/insights`, { metric })).data ?? []) ins[x.name] = Number(x.values?.[0]?.value ?? x.total_value?.value ?? 0);
          break;
        } catch {}
      }
      return {
        id: m.id,
        caption: String(m.caption ?? '').slice(0, 300),
        type: m.media_product_type === 'REELS' ? 'Reels' : m.media_product_type === 'STORY' ? 'Stories' : m.media_type === 'CAROUSEL_ALBUM' ? 'Carrossel' : m.media_type === 'VIDEO' ? 'Vídeo' : 'Post',
        permalink: m.permalink ?? '',
        thumb: m.thumbnail_url ?? (m.media_type !== 'VIDEO' ? m.media_url : null) ?? null,
        timestamp: m.timestamp,
        likes: m.like_count ?? 0,
        comments: m.comments_count ?? 0,
        saves: ins.saved ?? null,
        shares: ins.shares ?? null,
        reach: ins.reach ?? null,
        views: ins.views ?? null,
        interactions: ins.total_interactions ?? null,
      };
    }),
  );
  const sum = (a: { v: number }[]) => (a.length ? a.reduce((s, x) => s + x.v, 0) : null);
  return {
    username: prof.username ?? '',
    followers: prof.followers_count ?? null,
    totals,
    prev: prevTotals,
    new_followers: sum(followers),
    new_followers_prev: sum(followersPrev),
    posts: inP.length,
    series: { reach, followers },
    top,
  };
}

// ---------- Meta Ads ----------
// "resultado": a primeira ação desta lista que aparecer (na ordem do que costuma ser objetivo)
const RESULTS: [string, string][] = [
  ['onsite_conversion.messaging_conversation_started_7d', 'conversas iniciadas'],
  ['lead', 'leads'],
  ['onsite_conversion.lead_grouped', 'leads'],
  ['offsite_conversion.fb_pixel_lead', 'leads'],
  ['purchase', 'compras'],
  ['offsite_conversion.fb_pixel_purchase', 'compras'],
  ['landing_page_view', 'visualizações da página'],
  ['link_click', 'cliques no link'],
  ['video_view', 'visualizações do vídeo'],
  ['post_engagement', 'engajamentos'],
];
function result(actions: Row[] | undefined): { n: number | null; label: string } {
  for (const [k, label] of RESULTS) {
    const a = actions?.find((x) => x.action_type === k);
    if (a) return { n: Number(a.value), label };
  }
  return { n: null, label: '' };
}
export type AdTotals = { spend: number; impressions: number; reach: number; clicks: number; ctr: number; cpc: number; results: number | null; result_label: string };
export type AdMetrics = {
  name: string;
  currency: string;
  totals: AdTotals;
  prev: AdTotals | null;
  series: { d: string; v: number }[];
  campaigns: (AdTotals & { name: string })[];
  error?: string;
};
const adRow = (r: Row | undefined): AdTotals => {
  const res = result(r?.actions);
  return {
    spend: Number(r?.spend ?? 0),
    impressions: Number(r?.impressions ?? 0),
    reach: Number(r?.reach ?? 0),
    clicks: Number(r?.clicks ?? 0),
    ctr: Number(r?.ctr ?? 0),
    cpc: Number(r?.cpc ?? 0),
    results: res.n,
    result_label: res.label,
  };
};
const AD_FIELDS = 'spend,impressions,reach,clicks,ctr,cpc,actions';
const tr = (p: Period) => JSON.stringify({ since: p.since, until: p.until });

async function adMetrics(env: Env, act: string, p: Period): Promise<AdMetrics> {
  const [acc, cur, prev, daily, camps] = await Promise.all([
    graph(env, act, { fields: 'name,currency' }),
    graph(env, `${act}/insights`, { fields: AD_FIELDS, time_range: tr(p), level: 'account' }),
    graph(env, `${act}/insights`, { fields: AD_FIELDS, time_range: tr(prevOf(p)), level: 'account' }).catch(() => null),
    graph(env, `${act}/insights`, { fields: 'spend', time_range: tr(p), time_increment: 1, level: 'account', limit: 100 }).catch(() => ({ data: [] })),
    graph(env, `${act}/insights`, { fields: `campaign_name,${AD_FIELDS}`, time_range: tr(p), level: 'campaign', limit: 50 }).catch(() => ({ data: [] })),
  ]);
  return {
    name: acc.name ?? '',
    currency: acc.currency ?? 'BRL',
    totals: adRow(cur.data?.[0]),
    prev: prev ? adRow(prev.data?.[0]) : null,
    series: (daily.data as Row[]).map((r) => ({ d: r.date_start, v: Number(r.spend ?? 0) })),
    campaigns: (camps.data as Row[]).map((r) => ({ name: r.campaign_name ?? '', ...adRow(r) })).sort((a, b) => b.spend - a.spend),
  };
}

// ---------- juntando tudo, com cache ----------
export type Metrics = { since: string; until: string; days: number; label: string; ig: IgMetrics | null; ads: AdMetrics | null; fetched_at: number };

async function readCache(env: Env, cid: string, key: string) {
  return env.DB.prepare('SELECT json, fetched_at FROM meta_cache WHERE client_id = ? AND key = ?').bind(cid, key).first<{ json: string; fetched_at: number }>();
}
async function writeCache(env: Env, cid: string, key: string, v: unknown) {
  await env.DB.prepare('INSERT OR REPLACE INTO meta_cache (client_id, key, json, fetched_at) VALUES (?, ?, ?, ?)').bind(cid, key, JSON.stringify(v), now()).run();
}

/** Métricas do período. `frozen` = mês fechado: guardado para sempre na 1ª vez que é montado */
export async function metricsFor(env: Env, cl: Row, p: Period, opts: { fresh?: boolean; frozen?: string } = {}): Promise<Metrics | null> {
  if (!metaReady(env) || (!cl.ig_user_id && !cl.ad_account_id)) return null;
  const key = opts.frozen ? `report:${opts.frozen}` : `m:${p.since}:${p.until}:${cl.ig_user_id ?? ''}:${cl.ad_account_id ?? ''}`;
  const hit = await readCache(env, cl.id, key);
  if (hit && (opts.frozen || (!opts.fresh && hit.fetched_at > now() - CACHE_S))) return JSON.parse(hit.json);
  const why = (e: unknown) => String((e as Error).message ?? e).slice(0, 300);
  const [ig, ads] = await Promise.all([
    cl.ig_user_id ? igMetrics(env, cl.ig_user_id, p).catch((e) => ({ error: why(e) }) as IgMetrics) : null,
    cl.ad_account_id ? adMetrics(env, cl.ad_account_id, p).catch((e) => ({ error: why(e) }) as AdMetrics) : null,
  ]);
  const m: Metrics = { ...p, ig, ads, fetched_at: now() };
  // erro não fica guardado (tenta de novo na próxima vez)
  if (!ig?.error && !ads?.error) {
    await writeCache(env, cl.id, key, m);
    await env.DB.prepare("DELETE FROM meta_cache WHERE client_id = ? AND key LIKE 'm:%' AND fetched_at < ?").bind(cl.id, now() - 7 * DAY).run();
  }
  return m;
}

// Miniaturas do Instagram passam pelo Worker (o CDN deles não deixa o PDF ler a imagem)
const IMG_HOSTS = /(^|\.)(cdninstagram\.com|fbcdn\.net)$/;
async function proxied(env: Env, origin: string, u: string | null) {
  if (!u) return null;
  return `${origin}/api/mimg?u=${encodeURIComponent(u)}&s=${await hmac(env, `mimg:${u}`)}`;
}
async function withImages(env: Env, origin: string, m: Metrics | null) {
  if (!m?.ig?.top) return m;
  return { ...m, ig: { ...m.ig, top: await Promise.all(m.ig.top.map(async (t) => ({ ...t, thumb: await proxied(env, origin, t.thumb) }))) } };
}

// ---------- relatório (portal e página pública /r) ----------
export async function reportData(env: Env, origin: string, cl: Row, p: Period, frozen?: string) {
  const { since, until } = range(p.since, p.until);
  const [metrics, posts, done, months] = await Promise.all([
    metricsFor(env, cl, p, { frozen }).catch(() => null),
    env.DB.prepare(
      `SELECT title, format, status, publish_at, cover_key FROM themes
       WHERE client_id = ? AND publish_at >= ? AND publish_at < ? AND status != 'descartado' ORDER BY publish_at`,
    )
      .bind(cl.id, since, until)
      .all<Row>(),
    env.DB.prepare('SELECT title, done_at FROM tasks WHERE client_id = ? AND client_visible = 1 AND done_at >= ? AND done_at < ? ORDER BY done_at')
      .bind(cl.id, since, until)
      .all<Row>(),
    env.DB.prepare("SELECT substr(key, 8) AS m FROM meta_cache WHERE client_id = ? AND key LIKE 'report:%' ORDER BY key DESC LIMIT 24").bind(cl.id).all<Row>(),
  ]);
  return {
    client: cl.name,
    handle: cl.handle ?? '',
    brand: await brandOf(env, origin, cl),
    period: p,
    month: frozen ?? null,
    months: months.results.map((r) => r.m),
    connected: { meta: metaReady(env), ig: !!cl.ig_user_id, ads: !!cl.ad_account_id },
    metrics: await withImages(env, origin, metrics),
    posts: await Promise.all(
      posts.results.map(async ({ cover_key, ...t }) => ({ ...t, cover: cover_key ? await signedUrl(env, origin, cover_key) : null })),
    ),
    done: done.results,
    now: now(),
  };
}
/** Calendário do mês atual e do próximo + prévia do perfil (o mesmo da aba "agenda e métricas") */
export async function agendaData(env: Env, origin: string, cl: Row) {
  const [y, mo] = ymd(now()).split('-').map(Number);
  const start = dayStart(`${y}-${String(mo).padStart(2, '0')}-01`);
  const end = dayStart(mo >= 11 ? `${y + 1}-${String(mo - 10).padStart(2, '0')}-01` : `${y}-${String(mo + 2).padStart(2, '0')}-01`);
  const [themes, profile, today] = await Promise.all([
    env.DB.prepare(
      `SELECT id, title, format, status, publish_at, cover_key FROM themes
       WHERE client_id = ? AND publish_at >= ? AND publish_at < ? AND status != 'descartado' ORDER BY publish_at`,
    )
      .bind(cl.id, start, end)
      .all<Row>(),
    publicProfile(env, origin, cl.id),
    cl.ig_user_id && metaReady(env) ? realFeed(env, origin, cl.id, cl.ig_user_id).catch(() => null) : null,
  ]);
  return {
    themes: await Promise.all(themes.results.map(async ({ cover_key, ...t }) => ({ ...t, cover: cover_key ? await signedUrl(env, origin, cover_key) : null }))),
    profile,
    today: today?.posts ? today : null,
  };
}
/** mês fechado anterior a hoje (AAAA-MM) */
const lastMonth = () => {
  const d = ymd(now());
  const [y, m] = d.split('-').map(Number);
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
};
export const validMonth = (m: string | undefined) => !!m && /^\d{4}-(0[1-9]|1[0-2])$/.test(m) && m <= lastMonth();
const rtoken = () => crypto.randomUUID().replace(/-/g, '') + crypto.randomUUID().replace(/-/g, '').slice(0, 8);
const reportUrl = (env: Env, t: string | null) => (t ? `${env.CLIENT_URL}/r/${t}` : null);

// =====================================================================
// Com login
// =====================================================================
export const meta = new Hono<{ Bindings: Env }>();

meta.get('/meta/status', (c) => c.json({ token: metaReady(c.env) }));

// O que a chave da Meta permite fazer (conferência de segurança). Devolve só os nomes das permissões, nunca a chave.
meta.get('/meta/permissions', async (c) => {
  if (!metaReady(c.env)) return c.json({ error: 'A Meta ainda não está conectada (falta o META_TOKEN).' }, 400);
  const [mine, debug] = await Promise.allSettled([graph(c.env, 'me/permissions'), graph(c.env, 'debug_token', { input_token: c.env.META_TOKEN! })]);
  if (mine.status === 'rejected' && debug.status === 'rejected') return c.json({ error: 'A Meta não informou as permissões desta chave.' }, 502);
  const granted = mine.status === 'fulfilled' ? (mine.value.data as Row[]).filter((p) => p.status === 'granted').map((p) => p.permission as string) : [];
  const info: Row = debug.status === 'fulfilled' ? debug.value.data : {};
  const ends = info.expires_at;
  return c.json({
    permissoes: [...new Set([...granted, ...((info.scopes ?? []) as string[])])].sort(),
    vence_em: ends === 0 ? 'nunca' : ends ? br(ymd(ends)) : 'não informado',
  });
});

// Instagrams e contas de anúncio que o token enxerga (para escolher no cliente)
meta.get('/meta/accounts', async (c) => {
  if (!metaReady(c.env)) return c.json({ error: 'A Meta ainda não está conectada (falta o META_TOKEN).' }, 400);
  try {
    const [pages, ads] = await Promise.all([
      graph(c.env, 'me/accounts', { fields: 'name,instagram_business_account{id,username,name}', limit: 200 }),
      graph(c.env, 'me/adaccounts', { fields: 'name,account_id,account_status,currency', limit: 200 }),
    ]);
    return c.json({
      ig: (pages.data as Row[])
        .filter((p) => p.instagram_business_account)
        .map((p) => ({ id: p.instagram_business_account.id, username: p.instagram_business_account.username ?? '', name: p.instagram_business_account.name ?? p.name, page: p.name })),
      ads: (ads.data as Row[]).map((a) => ({ id: a.id, name: a.name, currency: a.currency, active: a.account_status === 1 })),
    });
  } catch (e) {
    return c.json({ error: `A Meta recusou: ${(e as Error).message}` }, 502);
  }
});

meta.get('/clients/:id/meta', async (c) => {
  const cl = await c.env.DB.prepare('SELECT ig_user_id, ig_username, ad_account_id, ad_account_name, report_token FROM clients WHERE id = ?').bind(c.req.param('id')).first<Row>();
  if (!cl) return c.json({ error: 'Cliente não encontrado.' }, 404);
  const { report_token, ...rest } = cl;
  return c.json({ token: metaReady(c.env), ...rest, report_url: reportUrl(c.env, report_token) });
});

// { ig_user_id?, ig_username?, ad_account_id?, ad_account_name? } (null desliga)
meta.put('/clients/:id/meta', async (c) => {
  const id = c.req.param('id');
  const b = await c.req.json<Row>();
  const sets: string[] = [];
  const vals: unknown[] = [];
  const t = (v: unknown, re: RegExp) => (v && re.test(String(v)) ? String(v) : null);
  if (b.ig_user_id !== undefined) sets.push('ig_user_id = ?', 'ig_username = ?'), vals.push(t(b.ig_user_id, /^\d{5,30}$/), b.ig_user_id ? String(b.ig_username ?? '').slice(0, 60) : null);
  if (b.ad_account_id !== undefined) sets.push('ad_account_id = ?', 'ad_account_name = ?'), vals.push(t(b.ad_account_id, /^act_\d{3,30}$/), b.ad_account_id ? String(b.ad_account_name ?? '').slice(0, 120) : null);
  if (sets.length) await c.env.DB.prepare(`UPDATE clients SET ${sets.join(', ')}, updated_at = ? WHERE id = ?`).bind(...vals, now(), id).run();
  return c.json({ ok: true });
});

meta.get('/clients/:id/metrics', async (c) => {
  const cl = await c.env.DB.prepare('SELECT * FROM clients WHERE id = ?').bind(c.req.param('id')).first<Row>();
  if (!cl) return c.json({ error: 'Cliente não encontrado.' }, 404);
  const days = Number(c.req.query('days'));
  const p = lastDays(PERIODS.includes(days) ? days : 30);
  const m = await metricsFor(c.env, cl, p, { fresh: c.req.query('fresh') === '1' });
  return c.json({ metrics: await withImages(c.env, new URL(c.req.url).origin, m) });
});

// Traz da Meta: nome, bio, números e foto do perfil para a prévia
meta.post('/clients/:id/instagram/sync', async (c) => {
  const id = c.req.param('id');
  const cl = await c.env.DB.prepare('SELECT ig_user_id FROM clients WHERE id = ?').bind(id).first<Row>();
  if (!cl?.ig_user_id || !metaReady(c.env)) return c.json({ error: 'Escolha a conta do Instagram do cliente primeiro.' }, 400);
  try {
    await syncProfile(c.env, id, cl.ig_user_id, true);
  } catch (e) {
    return c.json({ error: `A Meta recusou: ${(e as Error).message}` }, 502);
  }
  return c.json(await publicProfile(c.env, new URL(c.req.url).origin, id));
});

// Perfil e feed reais do Instagram, como estão hoje (sem as edições da prévia), para o "hoje" × "em 30 dias"
export type FeedPost = { id: string; format: 'reels' | 'carrossel' | 'post'; permalink: string; thumb: string | null; timestamp: string; collab?: boolean };
const MEDIA_FIELDS = 'id,media_type,media_product_type,permalink,thumbnail_url,media_url,timestamp,is_shared_to_feed';
const toFeed = (m: Row): FeedPost => ({
  id: m.id,
  format: m.media_product_type === 'REELS' ? 'reels' : m.media_type === 'CAROUSEL_ALBUM' ? 'carrossel' : 'post',
  permalink: m.permalink ?? '',
  thumb: m.thumbnail_url ?? (m.media_type !== 'VIDEO' ? m.media_url : null) ?? null,
  timestamp: m.timestamp,
});
// reels que não foram para o feed não aparecem na grade
const feedOf = (data: unknown) => ((data ?? []) as Row[]).filter((m) => m.media_product_type !== 'STORY' && m.is_shared_to_feed !== false).map(toFeed);
/** Posts de outros perfis em que a conta é colaboradora aceita (aparecem no perfil dela).
 *  Alguns campos podem não valer nessa lista: tenta de novo com o básico. Sem acesso, volta vazio. */
async function collabMedia(env: Env, ig: string, params: Record<string, string | number> = {}) {
  for (const fields of [MEDIA_FIELDS, 'id,media_type,media_product_type,permalink,thumbnail_url,media_url,timestamp']) {
    try {
      const j = await graph(env, `${ig}/collaborative_media`, { fields, limit: 30, ...params });
      return { posts: feedOf(j.data).map((p) => ({ ...p, collab: true })), next: j.paging?.next ? ((j.paging?.cursors?.after as string) ?? null) : null };
    } catch {}
  }
  return { posts: [] as FeedPost[], next: null };
}
type RealProfile = { name: string; bio: string; link: string; followers: string; following: string; posts_count: string; avatar: string | null };
meta.get('/clients/:id/instagram/feed', async (c) => {
  const id = c.req.param('id');
  const cl = await c.env.DB.prepare('SELECT ig_user_id FROM clients WHERE id = ?').bind(id).first<Row>();
  if (!cl?.ig_user_id || !metaReady(c.env)) return c.json({ posts: null, profile: null });
  return c.json(await realFeed(c.env, new URL(c.req.url).origin, id, cl.ig_user_id, c.req.query('fresh') === '1'));
});

/** Perfil e últimos posts reais (com as colaborações e os fixados mais antigos), guardados por 1 h. Usado no portal e no link da cliente. */
export async function realFeed(env: Env, o: string, id: string, ig: string, fresh = false) {
  const key = `feed:${ig}`;
  const hit = await readCache(env, id, key);
  let d: { posts: FeedPost[]; profile: RealProfile } | null = hit ? JSON.parse(hit.json) : null;
  if (!d?.profile || fresh || hit!.fetched_at < now() - 3600) {
    try {
      const n = (v: unknown) => (v === undefined || v === null ? '' : String(v));
      const [j, pr, co] = await Promise.all([
        graph(env, `${ig}/media`, { fields: MEDIA_FIELDS, limit: 30 }),
        graph(env, ig, { fields: 'name,biography,website,followers_count,follows_count,media_count,profile_picture_url' }),
        collabMedia(env, ig),
      ]);
      d = {
        // os dela e as colaborações, do mais novo ao mais antigo (como no perfil)
        posts: [...feedOf(j.data), ...co.posts].sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp)).slice(0, 30),
        profile: {
          name: n(pr.name),
          bio: n(pr.biography),
          link: n(pr.website),
          followers: n(pr.followers_count),
          following: n(pr.follows_count),
          posts_count: n(pr.media_count),
          avatar: pr.profile_picture_url ?? null,
        },
      };
      await writeCache(env, id, key, d);
    } catch (e) {
      return { posts: null, profile: null, pinned: [] as string[], error: `A Meta recusou: ${(e as Error).message}` };
    }
  }
  const pins = await env.DB.prepare('SELECT today_pins, pinned_json FROM ig_profiles WHERE client_id = ?').bind(id).first<Row>();
  // fixados mais antigos que os últimos 30 posts: busca cada um (guardado por 1 h) e põe no fim da lista
  const refs = [
    ...(JSON.parse(pins?.today_pins || '[]') as string[]),
    ...(JSON.parse(pins?.pinned_json || '[]') as Row[]).map((x) => (x && typeof x.ref === 'string' ? x.ref : '')),
  ].filter((r) => r.startsWith('real:'));
  const missing = [...new Set(refs.map((r) => r.slice(5)))].filter((mid) => !d!.posts.some((p) => p.id === mid)).slice(0, 6);
  const extra = (
    await Promise.all(
      missing.map(async (mid) => {
        const k = `media:${mid}`;
        const h = await readCache(env, id, k);
        if (h && h.fetched_at > now() - 3600) return JSON.parse(h.json) as FeedPost;
        try {
          const m = toFeed(await graph(env, mid, { fields: MEDIA_FIELDS }));
          await writeCache(env, id, k, m);
          return m;
        } catch {
          // colaboração de outro perfil: procura na lista de colaborações (até 3 páginas)
          let after: string | null = null;
          for (let i = 0; i < 3; i++) {
            const r = await collabMedia(env, ig, after ? { after } : {});
            const m = r.posts.find((p) => p.id === mid);
            if (m) {
              await writeCache(env, id, k, m);
              return m;
            }
            if (!(after = r.next)) break;
          }
          return null;
        }
      }),
    )
  ).filter((x): x is FeedPost => !!x);
  return {
    pinned: JSON.parse(pins?.today_pins || '[]') as string[],
    posts: await Promise.all([...d.posts, ...extra].map(async (p) => ({ ...p, thumb: await proxied(env, o, p.thumb) }))),
    profile: { ...d.profile, avatar: await proxied(env, o, d.profile.avatar) },
  };
}

// Todas as publicações, de 30 em 30 (para escolher um fixado mais antigo): ?after=<cursor>
meta.get('/clients/:id/instagram/media', async (c) => {
  const cl = await c.env.DB.prepare('SELECT ig_user_id FROM clients WHERE id = ?').bind(c.req.param('id')).first<Row>();
  if (!cl?.ig_user_id || !metaReady(c.env)) return c.json({ error: 'Escolha a conta do Instagram do cliente primeiro.' }, 400);
  const after = c.req.query('after');
  if (c.req.query('collab') === '1') {
    const r = await collabMedia(c.env, cl.ig_user_id, after ? { after } : {});
    const o = new URL(c.req.url).origin;
    return c.json({ posts: await Promise.all(r.posts.map(async (p) => ({ ...p, thumb: await proxied(c.env, o, p.thumb) }))), next: r.next });
  }
  try {
    const j = await graph(c.env, `${cl.ig_user_id}/media`, { fields: MEDIA_FIELDS, limit: 30, ...(after ? { after } : {}) });
    const o = new URL(c.req.url).origin;
    return c.json({
      posts: await Promise.all(feedOf(j.data).map(async (p) => ({ ...p, thumb: await proxied(c.env, o, p.thumb) }))),
      next: j.paging?.next ? (j.paging?.cursors?.after ?? null) : null,
    });
  } catch (e) {
    return c.json({ error: `A Meta recusou: ${(e as Error).message}` }, 502);
  }
});

export async function syncProfile(env: Env, cid: string, ig: string, withAvatar: boolean) {
  const j = await graph(env, ig, { fields: 'username,name,biography,website,followers_count,follows_count,media_count,profile_picture_url' });
  const n = (v: unknown) => (v === undefined || v === null ? null : String(v));
  await env.DB.prepare(
    `INSERT INTO ig_profiles (client_id, name, bio, link, followers, following, posts_count, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(client_id) DO UPDATE SET name = excluded.name, bio = excluded.bio, link = CASE WHEN excluded.link != '' THEN excluded.link ELSE link END,
       followers = excluded.followers, following = excluded.following, posts_count = excluded.posts_count, updated_at = excluded.updated_at`,
  )
    .bind(cid, j.name ?? '', j.biography ?? '', j.website ?? '', n(j.followers_count) ?? '', n(j.follows_count) ?? '', n(j.media_count) ?? '', now())
    .run();
  if (withAvatar && j.profile_picture_url) {
    const r = await fetch(j.profile_picture_url);
    if (r.ok) {
      const buf = await r.arrayBuffer();
      if (buf.byteLength < 2 * 1024 * 1024) {
        const old = await env.DB.prepare('SELECT avatar_key FROM ig_profiles WHERE client_id = ?').bind(cid).first<Row>();
        const key = `clients/${cid}/ig/avatar-${crypto.randomUUID().slice(0, 8)}`;
        await env.FILES.put(key, buf, { httpMetadata: { contentType: r.headers.get('Content-Type') ?? 'image/jpeg' } });
        await env.DB.prepare('UPDATE ig_profiles SET avatar_key = ?, avatar_size = ? WHERE client_id = ?').bind(key, buf.byteLength, cid).run();
        if (old?.avatar_key) await env.FILES.delete(old.avatar_key);
      }
    }
  }
}

// Link /r/<token> do relatório: { enable: boolean }
meta.post('/clients/:id/report-link', async (c) => {
  const id = c.req.param('id');
  const { enable } = await c.req.json<{ enable: boolean }>();
  if (enable) await c.env.DB.prepare('UPDATE clients SET report_token = COALESCE(report_token, ?) WHERE id = ?').bind(rtoken(), id).run();
  else await c.env.DB.prepare('UPDATE clients SET report_token = NULL WHERE id = ?').bind(id).run();
  const cl = await c.env.DB.prepare('SELECT report_token FROM clients WHERE id = ?').bind(id).first<Row>();
  return c.json({ url: reportUrl(c.env, cl?.report_token ?? null) });
});

// Dados do relatório para o PDF no portal: ?days=7|30|90 ou ?m=AAAA-MM
meta.get('/clients/:id/report', async (c) => {
  const cl = await c.env.DB.prepare('SELECT * FROM clients WHERE id = ?').bind(c.req.param('id')).first<Row>();
  if (!cl) return c.json({ error: 'Cliente não encontrado.' }, 404);
  const m = c.req.query('m');
  const days = Number(c.req.query('days'));
  const o = new URL(c.req.url).origin;
  return c.json(validMonth(m) ? await reportData(c.env, o, cl, monthPeriod(m!), m) : await reportData(c.env, o, cl, lastDays(PERIODS.includes(days) ? days : 30)));
});

// =====================================================================
// Público: /r/<token> e as miniaturas
// =====================================================================
export const publicMeta = new Hono<{ Bindings: Env }>();

publicMeta.get('/public/r/:token', async (c) => {
  const tk = c.req.param('token');
  if (!/^[a-f0-9]{40}$/.test(tk)) return c.json({ error: 'Link inválido.' }, 404);
  const cl = await c.env.DB.prepare('SELECT * FROM clients WHERE report_token = ? AND archived = 0').bind(tk).first<Row>();
  if (!cl) return c.json({ error: 'Este link não está mais ativo.' }, 404);
  const m = c.req.query('m');
  const o = new URL(c.req.url).origin;
  c.header('Cache-Control', 'no-store');
  if (validMonth(m)) return c.json(await reportData(c.env, o, cl, monthPeriod(m!), m));
  // link "agenda e métricas": além dos números, o calendário (mês atual e o próximo) e o perfil hoje × em 30 dias
  const [rep, agenda] = await Promise.all([reportData(c.env, o, cl, lastDays(30)), agendaData(c.env, o, cl)]);
  return c.json({ ...rep, agenda });
});

publicMeta.get('/mimg', async (c) => {
  const u = c.req.query('u') ?? '';
  let host = '';
  try {
    const url = new URL(u);
    host = url.protocol === 'https:' ? url.hostname : '';
  } catch {}
  if ((!IMG_HOSTS.test(host) && !c.env.META_GRAPH) || !sameText(c.req.query('s') ?? '', await hmac(c.env, `mimg:${u}`))) return c.text('Link inválido.', 403);
  const r = await fetch(u);
  if (!r.ok || !/^image\//.test(r.headers.get('Content-Type') ?? '')) return c.text('Imagem indisponível.', 404);
  return new Response(r.body, {
    headers: { 'Content-Type': r.headers.get('Content-Type')!, 'Cache-Control': 'public, max-age=86400', 'Access-Control-Allow-Origin': '*', 'X-Content-Type-Options': 'nosniff' },
  });
});

// =====================================================================
// Cron: números do perfil todo dia; no dia 1, e-mail com os links do relatório do mês que fechou
// =====================================================================
export async function metaDaily(env: Env) {
  if (!metaReady(env)) return { skipped: true };
  const cls = (await env.DB.prepare('SELECT * FROM clients WHERE archived = 0 AND (ig_user_id IS NOT NULL OR ad_account_id IS NOT NULL) ORDER BY position').all<Row>()).results;
  let synced = 0;
  for (const cl of cls) {
    if (!cl.ig_user_id) continue;
    try {
      await syncProfile(env, cl.id, cl.ig_user_id, false);
      synced++;
    } catch (e) {
      console.log('meta sync', cl.name, String(e));
    }
  }
  let mailed = false;
  if (ymd(now()).endsWith('-01') && cls.length) {
    const m = lastMonth();
    const lines: string[] = [];
    for (const cl of cls) {
      let t = cl.report_token as string | null;
      if (!t) {
        t = rtoken();
        await env.DB.prepare('UPDATE clients SET report_token = ? WHERE id = ?').bind(t, cl.id).run();
      }
      lines.push(`${cl.name}\n${reportUrl(env, t)}?m=${m}\n`);
    }
    // o relatório é montado (e congelado) na 1ª vez que o link abre: o cron não gasta o limite da API
    mailed = await sendMail(env, {
      subject: `Relatórios de ${monthPeriod(m).label}`,
      text: `Os relatórios de ${monthPeriod(m).label} estão prontos. Cada link abre a página do relatório com a marca do cliente, com o botão para baixar o PDF:\n\n${lines.join('\n')}\nπύλη`,
    });
  }
  return { synced, mailed };
}
