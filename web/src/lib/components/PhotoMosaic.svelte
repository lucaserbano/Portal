<script lang="ts">
	// Mosaico em grade de 12 colunas: as fotos "vibe" grandes, as outras pelo formato. Sempre inteiras.
	// "embaralhar": as fotos se juntam num maço no meio da tela, são embaralhadas como cartas e voltam em outra ordem.
	// "estou com sorte": embaralha e tira uma carta só, que aparece sozinha.
	import { tick } from 'svelte';
	import { photos, type Photo } from '#lib/photos.ts';
	import Lightbox from '#lib/components/Lightbox.svelte';

	let all = $state<Photo[]>([]);
	let lucky = $state<Photo | null>(null);
	let open = $state<number | null>(null);
	let busy = $state(false);
	photos().then((p) => (all = [...p.filter((x) => x.vibe), ...p.filter((x) => !x.vibe)]));
	const list = $derived(lucky ? [lucky] : all);
	const span = (p: Photo) => (lucky ? 'lucky' : p.vibe ? 'big' : p.w > p.h * 1.15 ? 'wide' : 'tall');

	// ---------- animação de baralho ----------
	const els = new Map<string, HTMLElement>();
	function reg(node: HTMLElement, key: string) {
		els.set(key, node);
		return { destroy: () => els.get(key) === node && els.delete(key) };
	}
	const reduce = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
	const rnd = (a: number) => (Math.random() - 0.5) * a;
	// onde cada foto fica no maço: no centro da tela, do tamanho de uma carta, levemente torta
	type Deck = Map<HTMLElement, string>;
	function deckOf(): Deck {
		const d: Deck = new Map();
		const cx = innerWidth / 2;
		const cy = innerHeight / 2;
		for (const el of els.values()) {
			const r = el.getBoundingClientRect();
			const s = Math.min(1, 170 / Math.max(1, r.width));
			d.set(el, `translate(${cx - (r.left + r.width / 2)}px, ${cy - (r.top + r.height / 2)}px) rotate(${rnd(16)}deg) scale(${s})`);
		}
		return d;
	}
	function lift(el: HTMLElement, z: number) {
		el.style.position = 'relative';
		el.style.zIndex = String(z);
	}
	// 1. as fotos voam para o maço
	async function gather() {
		const deck = deckOf();
		let i = 0;
		const anims = [...deck].map(([el, t]) => {
			lift(el, 50 + i);
			return el.animate([{ transform: 'none' }, { transform: t }], {
				duration: 520,
				delay: i++ * 9,
				easing: 'cubic-bezier(.55,0,.25,1)',
				fill: 'forwards'
			});
		});
		await Promise.all(anims.map((a) => a.finished));
		return { deck, anims };
	}
	// 2. embaralha: o maço se divide em dois montes que se intercalam, duas vezes
	async function riffle(deck: Deck, anims: Animation[]) {
		const items = [...deck];
		for (let round = 0; round < 2; round++) {
			const rs = items.map(([el, t], i) => {
				const side = i % 2 ? 1 : -1;
				return el.animate(
					[
						{ transform: t },
						{ transform: `translate(${side * 95}px, ${rnd(14)}px) ${t} rotate(${side * 6}deg)`, offset: 0.45 },
						{ transform: t }
					],
					{ duration: 420, delay: (i % 7) * 12, easing: 'ease-in-out', fill: 'forwards' }
				);
			});
			await Promise.all(rs.map((a) => a.finished));
			rs.forEach((a) => a.cancel());
		}
		anims.forEach((a) => a.cancel());
		// segura o maço enquanto a ordem muda
		for (const [el, t] of items) el.style.transform = t;
	}
	// 3. as fotos saem do maço para o novo lugar
	async function deal(flip = false) {
		await tick();
		const cx = innerWidth / 2;
		const cy = innerHeight / 2;
		const out: Animation[] = [];
		let i = 0;
		for (const el of els.values()) {
			el.style.transform = '';
			const r = el.getBoundingClientRect();
			const s = Math.min(1, 170 / Math.max(1, r.width));
			const from = `translate(${cx - (r.left + r.width / 2)}px, ${cy - (r.top + r.height / 2)}px) rotate(${rnd(16)}deg) scale(${s})`;
			lift(el, 200 - i);
			out.push(
				el.animate(
					flip
						? [
								{ transform: `${from} rotateY(180deg)`, opacity: 0.4 },
								{ transform: `translate(0, -30px) rotateY(90deg) scale(.8)`, opacity: 1, offset: 0.5 },
								{ transform: 'none', opacity: 1 }
							]
						: [{ transform: from }, { transform: 'none' }],
					{ duration: flip ? 900 : 640, delay: flip ? 0 : i++ * 14, easing: 'cubic-bezier(.2,.8,.25,1)' }
				)
			);
		}
		await Promise.all(out.map((a) => a.finished));
		for (const el of els.values()) {
			el.style.position = '';
			el.style.zIndex = '';
		}
	}
	function shuffled<T>(a: T[]) {
		const b = [...a];
		for (let i = b.length - 1; i > 0; i--) {
			const j = Math.floor(Math.random() * (i + 1));
			[b[i], b[j]] = [b[j], b[i]];
		}
		return b;
	}

	async function shuffle() {
		if (busy || !all.length) return;
		busy = true;
		try {
			if (reduce()) {
				all = shuffled(all);
				lucky = null;
				return;
			}
			const { deck, anims } = await gather();
			await riffle(deck, anims);
			all = shuffled(all);
			lucky = null;
			await deal();
		} finally {
			busy = false;
		}
	}
	async function feelingLucky() {
		if (busy || !all.length) return;
		busy = true;
		try {
			const pick = all[Math.floor(Math.random() * all.length)];
			if (!reduce()) {
				const { deck, anims } = await gather();
				await riffle(deck, anims);
			}
			all = shuffled(all);
			lucky = pick;
			if (!reduce()) await deal(true);
			window.scrollTo({ top: 0, behavior: reduce() ? 'auto' : 'smooth' });
		} finally {
			busy = false;
		}
	}
	async function showAll() {
		if (busy) return;
		busy = true;
		try {
			lucky = null;
			if (!reduce()) await deal();
		} finally {
			busy = false;
		}
	}
</script>

{#if all.length}
	<div class="tools">
		<button class="btn" onclick={shuffle} disabled={busy}>embaralhar</button>
		<button class="btn primary" onclick={feelingLucky} disabled={busy}>estou com sorte</button>
		{#if lucky}<button class="btn" onclick={showAll} disabled={busy}>ver todas</button>{/if}
	</div>
	<section class="mosaic" class:solo={!!lucky} aria-label="Portais">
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
		perspective: 1400px;
		overflow-x: clip; /* as cartas voando não criam rolagem lateral */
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
		backface-visibility: hidden;
		will-change: transform;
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
