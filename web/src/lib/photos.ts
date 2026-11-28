// Fotos do site (privadas: links assinados da API). Carregadas uma vez por sessão.
import { api } from './api.ts';

export type Photo = { url: string; w: number; h: number; vibe: boolean };
let cache: Promise<Photo[]> | null = null;

// fresh: busca de novo (a galeria sempre busca, para fotos novas aparecerem na hora).
// O "?l=2" muda o endereço da lista: aparelhos que guardaram a lista antiga (cache de 1 h) pegam a nova.
export function photos(fresh = false) {
	if (fresh) cache = null;
	cache ??= api<{ photos: Photo[] }>('/site-images?l=2')
		.then((d) => d.photos)
		.catch(() => ((cache = null), []));
	return cache;
}
