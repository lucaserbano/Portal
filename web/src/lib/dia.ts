// Página do dia: o que a API devolve em /day
export type Action = { tipo: string; titulo?: string; descricao?: string; prazo?: string; texto?: string; para?: string; de?: string; assunto?: string; url?: string; formato?: string; linha?: string; ideia?: string };
export type Item = {
	id: string;
	agent: string;
	kind: 'acao' | 'feito';
	title: string;
	text: string;
	action: Action | null;
	client_id: string | null;
	client: string | null;
	phone: string | null;
	task_id: string | null;
	state: 'novo' | 'fazendo' | 'feito';
	result: string | null;
};
export type Run = { status: 'pedido' | 'rodando' | 'concluido' | 'erro'; error: string | null; summary: string; session_url: string | null; asked_at: number; finished_at: number | null };
export type Agent = { id: string; name: string; does: string; connected: boolean; run: Run | null };
export type Summary = { done: number; done_titles: string[]; acted: number; pending: number; received_cents: number; tomorrow: { title: string; due_at: number }[] };
export type Day = { day: string; started_at: number | null; ended_at: number | null; summary: Summary | null; paused: boolean; agents: Agent[]; items: Item[] };

export const busy = (r: Run | null) => !!r && (r.status === 'pedido' || r.status === 'rodando');
/** Só número de telefone e endereços conhecidos viram link */
export const whatsapp = (phone: string, text: string) => `https://wa.me/${phone.replace(/\D/g, '')}?text=${encodeURIComponent(text)}`;
export const isGmail = (url = '') => url.startsWith('https://mail.google.com/');
export const br = (d = '') => d.split('-').reverse().join('/');
