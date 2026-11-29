<script lang="ts">
	// Mosaico em grade de 12 colunas: as fotos "vibe" grandes, as outras pelo formato. Sempre inteiras.
	// "embaralhar": as fotos se juntam num maço no meio da tela, são embaralhadas como cartas e voltam em outra ordem.
	// "estou com sorte": embaralha e puxa a carta do meio do maço, que aparece sozinha.
	import { tick } from 'svelte';
	import { photos, type Photo } from '#lib/photos.ts';
	import Lightbox from '#lib/components/Lightbox.svelte';
	import { playShuffle, prepareCard, riffleOrder } from '#lib/shuffle.ts';

	let all = $state<Photo[]>([]);
	let lucky = $state<Photo | null>(null);
	let open = $state<number | null>(null);
	let busy = $state(false);
	photos(true).then((p) => (all = [...p.filter((x) => x.vibe), ...p.filter((x) => !x.vibe)]));
	const list = $derived(lucky ? [lucky] : all);
	const span = (p: Photo) => (lucky ? 'lucky' : p.vibe ? 'big' : p.w > p.h * 1.15 ? 'wide' : 'tall');

	// ---------- animação de baralho (desenhada num canvas: lib/shuffle.ts) ----------
	const els = new Map<string, HTMLElement>();
	function reg(node: HTMLElement, key: string) {
		els.set(key, node);
		return { destroy: () => els.get(key) === node && els.delete(key) };
	}
	let shuffling = $state(false);
	const reduce = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
	const imgOf = (p: Photo) => els.get(p.url)?.querySelector('img') ?? null;

	// com uma foto só na tela ("estou com sorte"), as outras saem da página: ficam carregadas aqui, em segundo plano,
	// para o próximo "embaralhar" começar na hora (sem esperar o download no meio da animação)
	const held = new Map<string, HTMLImageElement>();
	function hold(p: Photo) {
		let img = held.get(p.url);
		if (!img) {
			img = new Image();
			img.decoding = 'async';
			img.src = p.url;
			held.set(p.url, img);
			img.decode().catch(() => {});
		}
		return img;
	}
	// e, uma de cada vez, já deixa pronta a cópia reduzida que a animação desenha (nada disso acontece no clique)
	$effect(() => {
		// só depois que a animação termina (as cópias usadas nela são descartadas no fim)
		if (!lucky || busy) return;
		const cur = lucky;
		const rest = all.filter((p) => p !== cur);
		let stop = false;
		const idle = () => new Promise<void>((r) => ('requestIdleCallback' in window ? requestIdleCallback(() => r(), { timeout: 400 }) : setTimeout(r, 50)));
		(async () => {
			await idle();
			const shown = imgOf(cur);
			if (shown) await prepareCard(shown);
			for (const p of rest) {
				if (stop) return;
				await idle();
				await prepareCard(hold(p));
			}
		})();
		return () => (stop = true);
	});

	// segura a rolagem enquanto as cartas estão na mesa (as posições são da tela).
	// Sem esconder a barra de rolagem: escondê-la alarga a página e a grade se redimensiona no começo.
	function lockScroll() {
		const stop = (e: Event) => e.preventDefault();
		const keys = (e: KeyboardEvent) => {
			if ([' ', 'PageDown', 'PageUp', 'ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) e.preventDefault();
		};
		addEventListener('wheel', stop, { passive: false });
		addEventListener('touchmove', stop, { passive: false });
		addEventListener('keydown', keys);
		return () => {
			removeEventListener('wheel', stop);
			removeEventListener('touchmove', stop);
			removeEventListener('keydown', keys);
		};
	}

	async function run(wantLucky: boolean) {
		if (busy || !all.length) return;
		busy = true;
		// depois do "estou com sorte" entram todas: as escondidas saem de trás da carta à mostra
		const cur = lucky ? [lucky, ...all.filter((p) => p !== lucky)] : all;
		const order = riffleOrder(cur.length);
		const next = [...order].reverse().map((i) => cur[i]); // a carta de cima vai para o primeiro lugar
		// no "estou com sorte" sai a carta do meio do maço
		const pick = wantLucky ? cur[order[Math.floor(order.length / 2)]] : null;
		if (reduce()) {
			all = next;
			lucky = pick;
			busy = false;
			return;
		}
		const luckyRect = lucky ? (imgOf(lucky)?.getBoundingClientRect() ?? null) : null;
		const cards = cur.map((p) => {
			const shown = imgOf(p);
			if (shown) return { img: shown, from: shown.getBoundingClientRect() };
			// fora da tela: sai de trás da carta à mostra
			return { img: hold(p), from: luckyRect ?? new DOMRect(innerWidth / 2, innerHeight / 2, 1, 1), hidden: true };
		});
		const unlock = lockScroll();
		try {
			const finish = await playShuffle(cards, order, () => (shuffling = true), async () => {
				all = next;
				lucky = pick;
				await tick();
				return cur.map((p) => (pick && p !== pick ? null : (imgOf(p)?.getBoundingClientRect() ?? null)));
			});
			shuffling = false;
			await tick();
			finish();
		} finally {
			shuffling = false;
			unlock();
			busy = false;
		}
	}
	const shuffle = () => run(false);
	const feelingLucky = () => run(true);
	function showAll() {
		lucky = null;
	}
</script>

{#if all.length}
	<div class="tools">
		<button class="btn" onclick={shuffle} disabled={busy}>embaralhar</button>
		<button class="btn primary" onclick={feelingLucky} disabled={busy}>estou com sorte</button>
		{#if lucky}<button class="btn" onclick={showAll} disabled={busy}>ver todas</button>{/if}
	</div>
	<section class="mosaic" class:solo={!!lucky} class:shuffling aria-label="Portais">
		<div class="grid12">
			{#each list as p, i (p.url)}
				<figure class={span(p)} use:reg={p.url}>
					<button class="open" onclick={() => !busy && (open = i)} aria-label="Ampliar foto {i + 1}">
						<img src={p.url} alt="" width={p.w} height={p.h} loading={i < 6 || lucky ? 'eager' : 'lazy'} decoding="async" />
					</button>
				</figure>
			{/each}
		</div>
	</section>
	{#if open !== null}<Lightbox {list} bind:index={open} onclose={() => (open = null)} />{/if}
{/if}

<style>
	.tools {
		display: flex;
		flex-wrap: wrap;
		gap: 10px;
		margin-top: var(--gutter);
	}
	.mosaic {
		margin-top: var(--gutter);
	}
	.grid12 {
		display: grid;
		grid-template-columns: repeat(12, minmax(0, 1fr));
		grid-auto-flow: row dense;
		gap: var(--gutter);
		align-items: start;
	}
	figure {
		margin: 0;
		border-top: var(--rule);
		padding-top: 8px;
	}
	figure.big {
		grid-column: span 6;
	}
	figure.wide {
		grid-column: span 4;
	}
	figure.tall {
		grid-column: span 3;
	}
	/* a carta tirada: sozinha, no meio */
	figure.lucky {
		grid-column: 3 / span 8;
	}
	.solo figure.lucky img {
		max-height: 78dvh;
		width: auto;
		max-width: 100%;
		margin: 0 auto;
	}
	.open {
		display: block;
		width: 100%;
		padding: 0;
		border: 0;
		background: none;
		cursor: zoom-in;
	}
	.open:hover img {
		opacity: 0.88;
	}
	/* durante a animação as fotos da grade somem: quem aparece são as cartas do canvas */
	.shuffling img {
		opacity: 0;
	}
	.solo figure.lucky {
		animation: surge 0.4s ease-out;
	}
	@keyframes surge {
		from {
			opacity: 0;
		}
	}
	img {
		display: block;
		width: 100%;
		height: auto; /* inteira, na proporção original */
		background: var(--code-bg);
	}
	@media (max-width: 720px) {
		.grid12 {
			grid-template-columns: repeat(6, minmax(0, 1fr));
			gap: 12px;
		}
		figure.big,
		figure.wide,
		figure.lucky {
			grid-column: span 6;
		}
		figure.tall {
			grid-column: span 3;
		}
	}
</style>
