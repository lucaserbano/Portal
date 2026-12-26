import { goto } from '$app/navigation';
import { resolve } from '$app/paths';
import { auth } from './session.svelte.ts';

/** O app e a API moram no mesmo endereço */
export const API = '/api';

export class ApiError extends Error {
	constructor(
		public status: number,
		message: string
	) {
		super(message);
	}
}

export async function api<T = unknown>(path: string, init: RequestInit = {}): Promise<T> {
	const headers = new Headers(init.headers);
	if (typeof init.body === 'string' && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');

	let res: Response;
	try {
		res = await fetch(API + path, { ...init, headers });
	} catch {
		throw new ApiError(0, 'Sem conexão com o servidor.');
	}
	const data = await res.json().catch(() => ({}));
	if (res.status === 401 && path !== '/auth/login') {
		auth.clear();
		goto(resolve('/login'));
	}
	if (!res.ok) throw new ApiError(res.status, data.error ?? `Erro ${res.status}`);
	return data as T;
}

type Line = { t: string; v?: unknown };
/** Resposta em linhas de JSON: avisa a cada linha e devolve a última. Linha de erro vira exceção. */
export async function streamApi<T>(path: string, on: (l: Line) => void = () => {}): Promise<T> {
	let res: Response;
	try {
		res = await fetch(API + path, { method: 'POST' });
	} catch {
		throw new ApiError(0, 'Sem conexão com o servidor.');
	}
	if (!res.ok || !res.body) {
		const data = await res.json().catch(() => ({}));
		if (res.status === 401) {
			auth.clear();
			goto(resolve('/login'));
		}
		throw new ApiError(res.status, data.error ?? `Erro ${res.status}`);
	}
	const reader = res.body.pipeThrough(new TextDecoderStream() as unknown as ReadableWritablePair<string, Uint8Array>).getReader();
	let buf = '';
	try {
		for (;;) {
			const { value, done } = await reader.read();
			if (done) break;
			buf += value;
			const lines = buf.split('\n');
			buf = lines.pop()!;
			for (const s of lines) {
				const l = JSON.parse(s) as Line;
				if (l.t === 'erro') throw new ApiError(0, String(l.v));
				if (l.t === 'fim') return l as T;
				on(l);
			}
		}
	} catch (e) {
		if (e instanceof ApiError) throw e;
	}
	throw new ApiError(0, 'A conexão caiu no meio da resposta. Tente de novo.');
}
