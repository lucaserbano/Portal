<script lang="ts">
	// Foto ampliada em tela cheia: arrastar para o lado ou tocar/clicar nas laterais passa de foto;
	// duplo toque/clique, pinça ou rodinha do mouse dá zoom; com zoom, arrastar move a foto.
	// Teclado: ← → passam, Esc fecha.
	import { onMount } from 'svelte';
	import type { Photo } from '#lib/photos.ts';

	let { list, index = $bindable(), onclose }: { list: Photo[]; index: number; onclose: () => void } = $props();

	const MAX = 5;
	let scale = $state(1);
	let tx = $state(0);
	let ty = $state(0);
	let dragX = $state(0); // deslocamento da troca de foto enquanto arrasta (sem zoom)
	let animate = $state(false);
	let stage = $state<HTMLDivElement>()!;
	let img = $state<HTMLImageElement>();

	const photo = $derived(list[index]);

	function reset() {
		scale = 1;
		tx = 0;
		ty = 0;
		dragX = 0;
	}
	function go(d: number) {
		const n = index + d;
		if (n < 0 || n >= list.length) {
			// no fim da lista: só um pequeno "não"
			animate = true;
			dragX = 0;
			return;
		}
		animate = false;
		reset();
		index = n;
	}

	// mantém a foto dentro da tela quando há zoom
	function clamp() {
		if (!img) return;
		const r = stage.getBoundingClientRect();
		const w = img.offsetWidth * scale;
		const h = img.offsetHeight * scale;
		const mx = Math.max(0, (w - r.width) / 2);
		const my = Math.max(0, (h - r.height) / 2);
		tx = Math.max(-mx, Math.min(mx, tx));
		ty = Math.max(-my, Math.min(my, ty));
	}
	// zoom mantendo o ponto (px, py, relativo ao centro da tela) no mesmo lugar
	function zoomAt(next: number, px: number, py: number) {
		next = Math.max(1, Math.min(MAX, next));
		const k = next / scale;
		tx = px - (px - tx) * k;
		ty = py - (py - ty) * k;
		scale = next;
		if (scale === 1) {
			tx = 0;
			ty = 0;
		}
		clamp();
	}
	function rel(e: { clientX: number; clientY: number }) {
		const r = stage.getBoundingClientRect();
		return [e.clientX - r.left - r.width / 2, e.clientY - r.top - r.height / 2];
	}

	// ---------- toque e mouse ----------
	const pts = new Map<number, { x: number; y: number }>();
	let start = { x: 0, y: 0, tx: 0, ty: 0, t: 0, moved: false };
	let pinch = { d: 0, s: 1, cx: 0, cy: 0 };
	let lastTap = 0;
	let tapTimer: ReturnType<typeof setTimeout> | undefined;

	function down(e: PointerEvent) {
		if ((e.target as HTMLElement).closest('button')) return;
		stage.setPointerCapture(e.pointerId);
		pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
		animate = false;
		if (pts.size === 1) start = { x: e.clientX, y: e.clientY, tx, ty, t: performance.now(), moved: false };
		if (pts.size === 2) {
			const [a, b] = [...pts.values()];
			const [cx, cy] = rel({ clientX: (a.x + b.x) / 2, clientY: (a.y + b.y) / 2 });
			pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), s: scale, cx, cy };
			start.moved = true;
			dragX = 0;
		}
	}
	function move(e: PointerEvent) {
		if (!pts.has(e.pointerId)) return;
		pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
		if (pts.size === 2) {
			const [a, b] = [...pts.values()];
			const d = Math.hypot(a.x - b.x, a.y - b.y);
			zoomAt((pinch.s * d) / pinch.d, pinch.cx, pinch.cy);
			return;
		}
		const dx = e.clientX - start.x;
		const dy = e.clientY - start.y;
		if (Math.hypot(dx, dy) > 6) start.moved = true;
		if (scale > 1) {
			tx = start.tx + dx;
			ty = start.ty + dy;
			clamp();
		} else {
			dragX = dx;
		}
	}
	function up(e: PointerEvent) {
		if (!pts.has(e.pointerId)) return;
		pts.delete(e.pointerId);
		if (pts.size > 0) {
			// saiu um dedo da pinça: continua arrastando com o outro
			const [a] = [...pts.values()];
			start = { x: a.x, y: a.y, tx, ty, t: performance.now(), moved: true };
			return;
		}
		if (scale === 1 && start.moved) {
			const w = stage.getBoundingClientRect().width;
			if (Math.abs(dragX) > Math.min(90, w * 0.18)) go(dragX < 0 ? 1 : -1);
			else {
				animate = true;
				dragX = 0;
			}
			return;
		}
		if (start.moved) return;
		// toque/clique: duplo = zoom; simples nas laterais = passa (espera para ver se vem o segundo toque)
		const now = performance.now();
		if (now - lastTap < 300) {
			clearTimeout(tapTimer);
			lastTap = 0;
			animate = true;
			const [px, py] = rel(e);
			zoomAt(scale > 1 ? 1 : 2.5, px, py);
			return;
		}
		lastTap = now;
		const r = stage.getBoundingClientRect();
		const side = (e.clientX - r.left) / r.width;
		tapTimer = setTimeout(() => {
			if (scale > 1) return;
			if (side < 0.3) go(-1);
			else if (side > 0.7) go(1);
		}, 260);
	}
	function wheel(e: WheelEvent) {
		e.preventDefault();
		animate = false;
		const [px, py] = rel(e);
		zoomAt(scale * Math.exp(-e.deltaY * 0.0022), px, py);
	}
	function key(e: KeyboardEvent) {
		if (e.key === 'Escape') onclose();
		else if (e.key === 'ArrowRight') go(1);
		else if (e.key === 'ArrowLeft') go(-1);
	}

	onMount(() => {
		const prev = document.body.style.overflow;
		document.body.style.overflow = 'hidden'; // a página atrás não rola
		stage.focus();
		return () => {
			document.body.style.overflow = prev;
			clearTimeout(tapTimer);
		};
	});
</script>

<svelte:window onkeydown={key} />

<div
	class="lb"
	role="dialog"
	aria-modal="true"
	aria-label="Foto {index + 1} de {list.length}"
	tabindex="-1"
	bind:this={stage}
	onpointerdown={down}
	onpointermove={move}
	onpointerup={up}
	onpointercancel={up}
	onwheel={wheel}
>
	<img
		bind:this={img}
		src={photo.url}
		alt=""
		draggable="false"
		class:animate
		style:transform="translate({tx + dragX}px, {ty}px) scale({scale})"
	/>
	<!-- as vizinhas já carregadas, para a troca ser instantânea -->
	{#if list[index + 1]}<link rel="preload" as="image" href={list[index + 1].url} />{/if}
	{#if list[index - 1]}<link rel="preload" as="image" href={list[index - 1].url} />{/if}

	<span class="count meta">{index + 1} / {list.length}</span>
	<button class="close" onclick={onclose} aria-label="Fechar">fechar</button>
	{#if index > 0}<button class="nav prev" onclick={() => go(-1)} aria-label="Foto anterior">←</button>{/if}
	{#if index < list.length - 1}<button class="nav next" onclick={() => go(1)} aria-label="Próxima foto">→</button>{/if}
</div>

<style>
	/* sempre escuro, nos dois modos: a foto aparece melhor sobre o preto */
	.lb {
		position: fixed;
		inset: 0;
		z-index: 900;
		background: #000;
		display: grid;
		place-items: center;
		overflow: hidden;
		touch-action: none;
		user-select: none;
		-webkit-user-select: none;
		outline: none;
		cursor: zoom-in;
	}
	img {
		max-width: 100vw;
		max-height: 100dvh;
		object-fit: contain;
		display: block;
		will-change: transform;
		pointer-events: none;
		-webkit-user-drag: none;
	}
	img.animate {
		transition: transform 0.28s cubic-bezier(0.22, 1, 0.36, 1);
	}
	.count {
		position: absolute;
		top: max(16px, calc(env(safe-area-inset-top) + var(--top-extra)));
		left: 16px;
		color: rgb(255 255 255 / 0.75);
	}
	button {
		position: absolute;
		background: rgb(0 0 0 / 0.45);
		color: #fff;
		border: 1px solid rgb(255 255 255 / 0.35);
		font-size: var(--t-sm);
		cursor: pointer;
	}
	button:hover {
		background: #ff0006;
		border-color: #ff0006;
	}
	.close {
		top: max(12px, calc(env(safe-area-inset-top) + var(--top-extra)));
		right: 12px;
		padding: 8px 14px;
	}
	.nav {
		top: 50%;
		transform: translateY(-50%);
		width: 48px;
		height: 48px;
		font-size: 20px;
	}
	.prev {
		left: 12px;
	}
	.next {
		right: 12px;
	}
	/* no celular as setas somem: passa arrastando ou tocando nas laterais */
	@media (pointer: coarse) {
		.nav {
			display: none;
		}
	}
</style>
