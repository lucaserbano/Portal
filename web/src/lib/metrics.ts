// Métricas da Meta (Instagram orgânico + Meta Ads): tipos e formatação, usados no portal, na página /r e no PDF
import type { Brand } from '#lib/brand.ts';

export type Pt = { d: string; v: number };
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
	totals: Record<string, number>;
	prev: Record<string, number>;
	new_followers: number | null;
	new_followers_prev: number | null;
	posts: number;
	series: { reach: Pt[]; followers: Pt[] };
	top: TopPost[];
	error?: string;
};
export type AdTotals = { spend: number; impressions: number; reach: number; clicks: number; ctr: number; cpc: number; results: number | null; result_label: string };
export type AdMetrics = {
	name: string;
	currency: string;
	totals: AdTotals;
	prev: AdTotals | null;
	series: Pt[];
	campaigns: (AdTotals & { name: string })[];
	error?: string;
};
export type Metrics = { since: string; until: string; days: number; label: string; ig: IgMetrics | null; ads: AdMetrics | null; fetched_at: number };

export type Report = {
	client: string;
	handle: string;
	brand: Brand | null;
	period: { since: string; until: string; days: number; label: string };
	month: string | null;
	months: string[];
	connected: { meta: boolean; ig: boolean; ads: boolean };
	metrics: Metrics | null;
	posts: { title: string; format: string; status: string; publish_at: number; cover: string | null }[];
	done: { title: string; done_at: number }[];
	now: number;
	/** só no link atual (sem mês fechado): calendário e prévia do perfil */
	agenda?: {
		themes: { id: string; title: string; format: string; status: string; publish_at: number | null; cover: string | null }[];
		profile: import('#lib/components/IgPreview.svelte').IgProfile;
		today: { posts: import('#lib/components/IgPreview.svelte').RealPost[]; profile: Omit<import('#lib/components/IgPreview.svelte').IgProfile, 'pinned' | 'pinned_refs' | 'highlights'>; pinned: string[] } | null;
	};
};

const nf = new Intl.NumberFormat('pt-BR');
/** 12.480 · 1,2 mil · 3,4 mi */
export function num(v: number | null | undefined) {
	if (v === null || v === undefined || Number.isNaN(v)) return '–';
	if (Math.abs(v) >= 1e6) return `${(v / 1e6).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} mi`;
	if (Math.abs(v) >= 1e4) return `${(v / 1e3).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} mil`;
	return nf.format(Math.round(v));
}
export const cash = (v: number | null | undefined, cur = 'BRL') =>
	v === null || v === undefined ? '–' : v.toLocaleString('pt-BR', { style: 'currency', currency: cur || 'BRL' });
export const pct = (v: number | null | undefined) => (v === null || v === undefined ? '–' : `${v.toLocaleString('pt-BR', { maximumFractionDigits: 2 })}%`);

/** variação contra o período anterior: "+12%" / "−4%" / null quando não dá para comparar */
export function delta(cur: number | null | undefined, prev: number | null | undefined) {
	if (cur === null || cur === undefined || !prev) return null;
	const d = ((cur - prev) / prev) * 100;
	if (!Number.isFinite(d)) return null;
	const r = Math.round(d);
	return { text: `${r > 0 ? '+' : r < 0 ? '−' : ''}${Math.abs(r)}%`, up: r > 0, down: r < 0 };
}

export const dayLabel = (d: string) => d.slice(8, 10) + '/' + d.slice(5, 7);
const MONTHS = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
export const monthName = (m: string) => `${MONTHS[Number(m.slice(5, 7)) - 1]} de ${m.slice(0, 4)}`;

export type Tile = { label: string; value: string; delta: ReturnType<typeof delta>; note?: string };

/** cartões do Instagram (os mesmos no portal, na página /r e no PDF) */
export function igTiles(ig: IgMetrics): Tile[] {
	const t = ig.totals, p = ig.prev;
	return [
		{ label: 'seguidores', value: num(ig.followers), delta: null, note: ig.new_followers !== null ? `+${num(ig.new_followers)} novos` : undefined },
		{ label: 'alcance', value: num(t.reach), delta: delta(t.reach, p.reach) },
		{ label: 'visualizações', value: num(t.views), delta: delta(t.views, p.views) },
		{ label: 'interações', value: num(t.total_interactions), delta: delta(t.total_interactions, p.total_interactions) },
		{ label: 'contas engajadas', value: num(t.accounts_engaged), delta: delta(t.accounts_engaged, p.accounts_engaged) },
		{ label: 'visitas ao perfil', value: num(t.profile_views), delta: delta(t.profile_views, p.profile_views) },
		{ label: 'salvamentos', value: num(t.saves), delta: delta(t.saves, p.saves) },
		{ label: 'compartilhamentos', value: num(t.shares), delta: delta(t.shares, p.shares) }
	];
}
export function adTiles(a: AdMetrics): Tile[] {
	const t = a.totals, p = a.prev;
	const cpr = t.results ? t.spend / t.results : null;
	const cprPrev = p?.results ? p.spend / p.results : null;
	return [
		{ label: 'investimento', value: cash(t.spend, a.currency), delta: delta(t.spend, p?.spend) },
		{ label: t.result_label || 'resultados', value: num(t.results), delta: delta(t.results, p?.results) },
		{ label: 'custo por resultado', value: cash(cpr, a.currency), delta: delta(cpr, cprPrev) },
		{ label: 'alcance', value: num(t.reach), delta: delta(t.reach, p?.reach) },
		{ label: 'impressões', value: num(t.impressions), delta: delta(t.impressions, p?.impressions) },
		{ label: 'cliques', value: num(t.clicks), delta: delta(t.clicks, p?.clicks) },
		{ label: 'CTR', value: pct(t.ctr), delta: delta(t.ctr, p?.ctr) },
		{ label: 'CPC', value: cash(t.cpc, a.currency), delta: delta(t.cpc, p?.cpc) }
	];
}
/** subir é bom, menos nos custos */
export const costLabel = (l: string) => /custo|CPC/.test(l);
