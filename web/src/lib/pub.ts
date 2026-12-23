// Páginas que o cliente abre: chamadas sem login e datas sempre no horário de Brasília
import { API } from '#lib/api.ts';
import type { Brand } from '#lib/brand.ts';

export const TZ = 'America/Sao_Paulo';

export async function pub<T>(path: string, init: { method?: string; body?: unknown; headers?: Record<string, string> } = {}): Promise<T> {
	let r: Response;
	try {
		r = await fetch(`${API}/public${path}`, {
			method: init.method ?? (init.body === undefined ? 'GET' : 'POST'),
			headers: { ...(init.body === undefined ? {} : { 'Content-Type': 'application/json' }), ...init.headers },
			body: init.body === undefined ? undefined : JSON.stringify(init.body)
		});
	} catch {
		throw new Error('Sem conexão. Tente de novo.');
	}
	const d = await r.json().catch(() => ({}));
	if (!r.ok) throw new Error(d.error ?? 'Não foi possível concluir. Tente de novo.');
	return d as T;
}

/** AAAA-MM-DD do instante, em Brasília */
export const dayKey = (t: number) => new Date(t * 1000).toLocaleDateString('sv-SE', { timeZone: TZ });
export const hour = (t: number, timeZone: string | undefined = TZ) => new Date(t * 1000).toLocaleTimeString('pt-BR', { timeZone, hour: '2-digit', minute: '2-digit' });
export const longDay = (t: number) => new Date(t * 1000).toLocaleDateString('pt-BR', { timeZone: TZ, weekday: 'long', day: 'numeric', month: 'long' });
/** dia escrito (AAAA-MM-DD) → "5 de janeiro" */
export const dayText = (d: string, o: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'long' }) => new Date(`${d}T12:00:00Z`).toLocaleDateString('pt-BR', { timeZone: 'UTC', ...o });

/** Cores do site da Ars, para as páginas que não são de um cliente específico */
export const ARS: Brand = { text: '#004137', bg: '#F1DECF', accent: '#004137', section: null, question: null, logo: null };
