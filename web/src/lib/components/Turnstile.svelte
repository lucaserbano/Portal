<script lang="ts">
	// Verificação contra robôs (Turnstile, da Cloudflare). Quase sempre invisível: só aparece se ela
	// quiser confirmar algo. Sem chave configurada no servidor, não carrega nada.
	import { onMount } from 'svelte';
	import { API } from '#lib/api.ts';

	type Widget = { render: (el: HTMLElement, o: object) => string; reset: (id: string) => void; remove: (id: string) => void };
	const SRC = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
	let { token = $bindable('') }: { token?: string } = $props();
	let box: HTMLElement;
	let id = '';
	const widget = () => (window as unknown as { turnstile?: Widget }).turnstile;

	/** Cada verificação vale para um envio: chamar depois de cada tentativa */
	export function reset() {
		token = '';
		if (id) widget()?.reset(id);
	}

	onMount(() => {
		let gone = false;
		const start = async () => {
			const { turnstile: sitekey } = await fetch(`${API}/public/config`).then((r) => r.json());
			if (!sitekey || gone) return;
			if (!widget())
				await new Promise((ok, fail) => {
					const s = document.createElement('script');
					Object.assign(s, { src: SRC, async: true, onload: ok, onerror: fail });
					document.head.append(s);
				});
			if (gone) return;
			id = widget()!.render(box, {
				sitekey,
				language: 'pt-br',
				appearance: 'interaction-only',
				callback: (t: string) => (token = t),
				'expired-callback': () => (token = '')
			});
		};
		start().catch(() => {}); // sem a verificação, o servidor explica o erro no envio
		return () => {
			gone = true;
			if (id) widget()?.remove(id);
		};
	});
</script>

<div bind:this={box}></div>
