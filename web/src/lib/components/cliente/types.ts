// Dados da página de um cliente no portal, usados pelas abas
import type { ClientProfile } from '#lib/components/ScriptPanel.svelte';

export type BrandKey = 'brand_text' | 'brand_bg' | 'brand_section' | 'brand_question' | 'brand_accent';
export type Client = ClientProfile & { id: string; notes: string; brand_logo: string | null; manual_key: string | null; manual_name: string | null; manual_pages: number | null; manual_url: string | null; manual_summary: string; fee_cents: number | null; due_day: number | null } & Record<BrandKey, string | null>;
export type Theme = {
	id: string;
	title: string;
	notes: string;
	pillar: string;
	format: string;
	status: string;
	task_id: string | null;
	created_at: number;
	publish_at: number | null;
	cover: string | null;
	client_ok: number | null;
	client_note: string;
	client_kind: string | null;
};
export type Script = { id: string; theme_id: string | null; title: string; format: string; status: string; task_id: string | null; updated_at: number; excerpt: string; images: number };
export type Tpl = { id: string; name: string; format: string };

/** Filtros e itens abertos: ficam na página para não se perderem ao trocar de aba */
export type View = { themeFilter: string; pillarFilter: string; formatFilter: string; openTheme: string | null; scriptFilter: string; tplId: string };

export const isOpen = (st: string) => st !== 'postado' && st !== 'descartado';
export const byStatus = (st: string, k: string) => (k === 'todos' ? true : k === 'abertos' ? isOpen(st) : st === k);
