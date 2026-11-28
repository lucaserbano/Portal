<script lang="ts">
	// Fundo de tela inteira de algumas páginas, fixo atrás de tudo. Cada um tem versão dia e noite
	// (troca só pelo CSS, com o tema). Os blocos das páginas ficam com fundo liso por cima.
	//   comprimidos: o túnel de cor visto através de comprimidos de vidro, a luz andando devagar
	//   menta:       creme → menta (dia), preto → menta (noite): a menta sempre embaixo
	//   noite:       branco → creme → vermelho (dia), preto → inferno → brasa → vermelho (noite)
	//   letreiro:    πύλη em comprimidos, aceso em vermelho
	//   tunel:       túnel de cor, inferno no centro abrindo até o creme (dia) ou vermelho no centro até o preto (noite)
	import { onMount } from 'svelte';

	let { kind }: { kind: 'comprimidos' | 'menta' | 'noite' | 'letreiro' | 'tunel' } = $props();

	// ---------- letreiro: a mesma grade do manual (cada letra com 5 de largura e 10 de altura) ----------
	const G: Record<string, string[]> = {
		π: ['.....', '.....', '.....', '#####', '.#.#.', '.#.#.', '.#.#.', '.#..#', '.....', '.....'],
		ύ: ['...#.', '..#..', '.....', '#...#', '#...#', '#...#', '#...#', '.###.', '.....', '.....'],
		λ: ['##...', '..#..', '..#..', '..#..', '.#.#.', '.#.#.', '#...#', '#...#', '.....', '.....'],
		η: ['.....', '.....', '.....', '#.##.', '##..#', '#...#', '#...#', '#...#', '....#', '....#']
	};
	const WORD = [...'πύλη'];
	const WORD_COLS = WORD.length * 5 + (WORD.length - 1); // 23

	let cols = $state(0);
	let rows = $state(0);
	let lit = $state(new Set<number>());

	function layout() {
		const W = innerWidth;
		const H = innerHeight;
		// comprimidos de no máximo 46 px; a palavra ocupa a largura toda no celular
		cols = Math.max(WORD_COLS + 4, Math.ceil(W / 46));
		const p = W / cols;
		rows = Math.ceil(H / p) + 1;
		const x0 = Math.floor((cols - WORD_COLS) / 2);
		// no computador a palavra fica no meio da tela; no celular, no pé, com 2 comprimidos de margem
		// (a página de clientes tem um respiro no fim, no celular, para ela aparecer inteira)
		const visible = Math.floor(H / p);
		const y0 = W <= 600 ? Math.max(0, Math.floor(H / p - 11.5)) : Math.max(0, Math.round((visible - 10) / 2));
		const s = new Set<number>();
		WORD.forEach((ch, i) =>
			G[ch].forEach((row, y) =>
				[...row].forEach((c, x) => {
					if (c === '#') s.add((y0 + y) * cols + x0 + i * 6 + x);
				})
			)
		);
		lit = s;
	}

	// ---------- degradês seguem o mouse: a cor desliza um pouco para o lado do ponteiro ----------
	let el = $state<HTMLDivElement>()!;
	onMount(() => {
		if (kind === 'letreiro') return;
		if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
		let raf = 0;
		const onMove = (e: PointerEvent) => {
			if (e.pointerType !== 'mouse') return; // no toque, só o movimento automático
			cancelAnimationFrame(raf);
			raf = requestAnimationFrame(() => {
				el.style.setProperty('--mx', ((e.clientX / innerWidth) * 2 - 1).toFixed(3));
				el.style.setProperty('--my', ((e.clientY / innerHeight) * 2 - 1).toFixed(3));
			});
		};
		addEventListener('pointermove', onMove, { passive: true });
		return () => {
			cancelAnimationFrame(raf);
			removeEventListener('pointermove', onMove);
		};
	});

	onMount(() => {
		if (kind !== 'letreiro') return;
		layout();
		let w = innerWidth;
		let h = innerHeight;
		const onResize = () => {
			// no iPhone a barra do Safari muda a altura ao rolar: só refaz em mudanças grandes
			if (Math.abs(innerWidth - w) > 40 || Math.abs(innerHeight - h) > 160) {
				w = innerWidth;
				h = innerHeight;
				layout();
			}
		};
		addEventListener('resize', onResize);
		return () => removeEventListener('resize', onResize);
	});
</script>

<div class="bg {kind}" aria-hidden="true" bind:this={el}>
	{#if kind === 'comprimidos'}
		<div class="segue"><div class="luz"></div></div>
		<div class="vidro"></div>
	{:else if kind === 'menta' || kind === 'noite'}
		<div class="segue"><div class="grad"></div></div>
		<div class="grao"></div>
	{:else if kind === 'tunel'}
		<div class="segue"><div class="grad"></div></div>
	{:else if kind === 'letreiro' && cols}
		<div class="letreiro" style:--lc={cols}>
			{#each { length: cols * rows } as _, i (i)}<span class:on={lit.has(i)}></span>{/each}
		</div>
	{/if}
</div>


{#if kind !== 'tunel'}
	<!-- véu liso sob o menu (depois do fundo, para ficar por cima dele): melhora a legibilidade; rola junto com a página -->
	<div class="topo" aria-hidden="true"></div>
{/if}

<style>
	.bg {
		position: fixed;
		inset: 0;
		z-index: -1;
		overflow: hidden;
		pointer-events: none;
		background: var(--white);
		--mx: 0;
		--my: 0;
	}
	.topo {
		position: absolute;
		top: 0;
		left: 0;
		right: 0;
		height: 240px;
		z-index: -1;
		pointer-events: none;
		background: linear-gradient(
			180deg,
			color-mix(in srgb, var(--white) 82%, transparent) 0,
			color-mix(in srgb, var(--white) 70%, transparent) 30%,
			color-mix(in srgb, var(--white) 40%, transparent) 60%,
			color-mix(in srgb, var(--white) 14%, transparent) 82%,
			transparent
		);
	}
	@media (max-width: 720px) {
		.topo {
			height: 300px;
		}
	}
	/* camada que acompanha o mouse (desliza devagar até a posição) */
	.segue {
		position: absolute;
		inset: 0;
		transform: translate(calc(var(--mx) * 6%), calc(var(--my) * 6%));
		transition: transform 1.2s cubic-bezier(0.22, 1, 0.36, 1);
	}
	.grad {
		position: absolute;
		inset: -10%;
	}
	/* ruído fino por cima do degradê (grão de filme, leve) */
	.grao {
		position: absolute;
		inset: 0;
		opacity: 0.75;
		mix-blend-mode: overlay;
		background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='180' height='180'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.95' numOctaves='2' stitchTiles='stitch'/%3E%3CfeColorMatrix type='saturate' values='0'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E");
		background-size: 180px 180px;
	}

	/* ---------- comprimidos ---------- */
	/* a luz: um túnel de cor bem maior que a tela, que anda devagar (só transform, leve no iPhone) */
	.luz {
		position: absolute;
		inset: -30%;
		background: radial-gradient(
			circle at 50% 50%,
			#9e1500 0 7%,
			#c22000 15%,
			#ff0006 29%,
			#fff9cc 58%,
			#ffffff 72%
		);
	}
	:global([data-theme='dark']) .luz {
		/* a mesma ordem do dia (inferno no centro, o vermelho num anel por fora); por fora do anel escurece até o preto */
		background: radial-gradient(circle at 50% 50%, #9e1500 0 7%, #c22000 15%, #ff0006 29%, #5a0c00 46%, #160200 60%, #000 72%);
	}
	@media (prefers-reduced-motion: no-preference) {
		.luz {
			animation: luz 16s ease-in-out infinite alternate;
		}
		@keyframes luz {
			0% {
				transform: translate(-7%, -5%);
			}
			50% {
				transform: translate(6%, 5%);
			}
			100% {
				transform: translate(-2%, 8%);
			}
		}
	}
	/* o vidro: comprimidos quase encostados, um padrão só por cima da luz (sem desfoque por comprimido) */
	.vidro {
		--p: clamp(30px, 7.4vw, 54px);
		position: absolute;
		inset: 0;
		background-size: var(--p) var(--p);
		background-image:
			radial-gradient(circle closest-side, rgb(255 255 255 / 0.1) 0, rgb(255 255 255 / 0) 55%, transparent 100%),
			radial-gradient(
				circle closest-side,
				rgb(255 255 255 / 0.05) 0 84%,
				rgb(255 60 50 / 0.5) 92%,
				rgb(110 12 4 / 0.18) 97%,
				transparent 100%
			);
	}
	:global([data-theme='dark']) .vidro {
		background-image:
			radial-gradient(circle closest-side, rgb(255 255 255 / 0.06) 0, rgb(255 255 255 / 0) 55%, transparent 100%),
			radial-gradient(
				circle closest-side,
				rgb(255 255 255 / 0.03) 0 84%,
				rgb(255 60 50 / 0.3) 92%,
				rgb(0 0 0 / 0.4) 97%,
				transparent 100%
			);
	}

	/* ---------- degradês ---------- */
	.menta .grad {
		background: linear-gradient(in oklab 180deg, #fff9cc, #02d7a4);
	}
	:global([data-theme='dark']) .menta .grad {
		background: linear-gradient(in oklab 180deg, #000 0%, #000 12%, #02d7a4 100%);
	}
	.noite .grad {
		background: linear-gradient(180deg, #fff 0%, #fff9cc 40%, #ff0006 100%);
	}
	:global([data-theme='dark']) .noite .grad {
		background: linear-gradient(180deg, #000 0%, #9e1500 55%, #c22000 80%, #ff0006 100%);
	}

	.tunel .grad {
		background: radial-gradient(ellipse at 50% 50%, #9e1500 0 12%, #c22000 26%, #ff0006 44%, #fff9cc 92%);
	}
	:global([data-theme='dark']) .tunel .grad {
		background: radial-gradient(ellipse at 50% 50%, #ff0006 0 8%, #c22000 24%, #9e1500 40%, #3a0800 62%, #000 88%);
	}

	/* ---------- letreiro ---------- */
	.letreiro {
		display: grid;
		grid-template-columns: repeat(var(--lc), 1fr);
		gap: 1px;
	}
	.letreiro span {
		aspect-ratio: 1;
		border-radius: 50%;
		background: rgb(110 12 4 / 0.035);
		box-shadow: inset 0 0 2px 1px rgb(110 12 4 / 0.08);
	}
	:global([data-theme='dark']) .letreiro span {
		background: rgb(255 255 255 / 0.035);
		box-shadow: inset 0 0 2px 1px rgb(255 0 6 / 0.1);
	}
	.letreiro span.on,
	:global([data-theme='dark']) .letreiro span.on {
		background: #ff0006;
		box-shadow:
			inset 0 0 2px 1px rgb(255 150 140 / 0.55),
			inset -1px -1px 3px rgb(110 12 4 / 0.25);
	}
</style>
