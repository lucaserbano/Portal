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
