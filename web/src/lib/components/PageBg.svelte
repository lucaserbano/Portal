<script lang="ts">
	// Fundo de tela inteira de algumas páginas, fixo atrás de tudo. Cada um tem versão dia e noite
	// (troca só pelo CSS, com o tema). Os blocos das páginas ficam com fundo liso por cima.
	//   comprimidos: o túnel de cor visto através de comprimidos de vidro, a luz andando devagar
	//   menta:       creme → menta (dia), preto → menta (noite): a menta sempre embaixo
	//   noite:       branco → creme → vermelho (dia), preto → inferno → brasa → vermelho (noite)
	//   letreiro:    Πύλη em comprimidos, aceso em vermelho
	// Em todos, a palavra Πύλη aparece acendendo alguns dos comprimidos de vidro.
	//   tunel:       túnel de cor, inferno no centro abrindo até o creme (dia) ou vermelho no centro até o preto (noite)
	import { onMount } from 'svelte';

	let { kind }: { kind: 'comprimidos' | 'menta' | 'noite' | 'letreiro' | 'tunel' } = $props();

	// ---------- letreiro: a mesma grade do manual (cada letra com 5 de largura e 10 de altura) ----------
	// Π maiúsculo (esboço de 29/11/2026): barra em cima e as duas pernas retas
	const G: Record<string, string[]> = {
		Π: ['.....', '.....', '#####', '#...#', '#...#', '#...#', '#...#', '#...#', '.....', '.....'],
		ύ: ['...#.', '..#..', '.....', '#...#', '#...#', '#...#', '#...#', '.###.', '.....', '.....'],
		λ: ['##...', '..#..', '..#..', '..#..', '.#.#.', '.#.#.', '#...#', '#...#', '.....', '.....'],
		η: ['.....', '.....', '.....', '#.##.', '##..#', '#...#', '#...#', '#...#', '....#', '....#']
	};
	const WORD = [...'Πύλη'];
	const WORD_COLS = WORD.length * 5 + (WORD.length - 1); // 23

	// as casas acesas da palavra, a partir da coluna x0 e da linha y0
	function cells(x0: number, y0: number) {
		const out: [number, number][] = [];
		WORD.forEach((ch, i) =>
			G[ch].forEach((row, y) =>
				[...row].forEach((c, x) => {
					if (c === '#') out.push([x0 + i * 6 + x, y0 + y]);
				})
			)
		);
		return out;
	}
	// linha de cima da palavra: no meio da tela no computador; no pé, com 2 comprimidos de margem, no celular
	// (e sempre no pé na agenda, onde o fundo só aparece no fim da página)
	// Quadros e Inbox também no pé no computador: os quadros e a lista cobrem o meio da tela
	const atFoot = (W: number) => W <= 600 || kind === 'tunel' || kind === 'comprimidos' || kind === 'menta';
	const top = (H: number, p: number, W: number) =>
		atFoot(W) ? Math.max(0, Math.floor(H / p - 11.5)) : Math.max(0, Math.round((Math.floor(H / p) - 10) / 2));

	let cols = $state(0);
	let rows = $state(0);
	let lit = $state(new Set<number>());
	// nas outras páginas a palavra acende alguns dos comprimidos de vidro (que cobrem a tela)
	let pill = $state(0);
	let offX = $state(0);
	let on = $state<[number, number][]>([]);

	function layout() {
		const W = innerWidth;
		const H = innerHeight;
		// o tamanho de sempre dos comprimidos (30 a 54 px), menor no celular para a palavra caber inteira
		const p = Math.min(Math.max(30, Math.min(54, W * 0.074)), W / (WORD_COLS + 4));
		const left = (W - WORD_COLS * p) / 2;
		if (kind === 'letreiro') {
			// a mesma medida e o mesmo alinhamento das outras páginas: a palavra no centro, a grade a partir dela
			const c0 = Math.ceil(left / p);
			pill = p;
			offX = left - c0 * p;
			cols = Math.ceil((W - offX) / p);
			rows = Math.ceil(H / p) + 1;
			const s = new Set<number>();
			for (const [x, y] of cells(c0, top(H, p, W))) s.add(y * cols + x);
			lit = s;
			return;
		}
		pill = p;
		offX = left - Math.floor(left / p) * p; // a grade de vidro alinhada com a palavra, no centro
		on = cells(0, top(H, p, W)).map(([x, y]) => [left + x * p, y * p]);
		// com a palavra no pé, um espaço no fim da página para ela aparecer inteira
		// (a agenda já tem o dela, e a página de clientes, o respiro próprio)
		document.body.style.paddingBottom = atFoot(W) && kind !== 'tunel' ? Math.round(p * 11.5) + 'px' : '';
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
		return () => {
			removeEventListener('resize', onResize);
			document.body.style.paddingBottom = '';
		};
	});
</script>

<div class="bg {kind}" aria-hidden="true" bind:this={el}>
	{#if kind === 'comprimidos'}
		<div class="segue"><div class="luz"></div></div>
	{:else if kind === 'menta' || kind === 'noite'}
		<div class="segue"><div class="grad"></div></div>
		<div class="grao"></div>
	{:else if kind === 'tunel'}
		<div class="segue"><div class="grad"></div></div>
	{/if}
	{#if kind !== 'letreiro' && pill}
		<div class="vidro" style:--p="{pill}px" style:--ox="{offX}px"></div>
		{#each on as [x, y], i (i)}<i class="aceso" style:left="{x}px" style:top="{y}px" style:--p="{pill}px"></i>{/each}
	{:else if kind === 'letreiro' && cols}
		<div class="letreiro" style:--lc={cols} style:--p="{pill}px" style:margin-left="{offX}px">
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
	/* no celular o menu ocupa duas linhas: fica todo sobre o véu liso (nada do degradê atrás das letras),
	   e o véu só se desfaz abaixo dele */
	@media (max-width: 720px) {
		.topo {
			--menu: calc(max(18px, env(safe-area-inset-top, 0px) + 14px + var(--top-extra)) + 92px);
			height: calc(var(--menu) + 220px);
			background: linear-gradient(
				180deg,
				var(--white) 0,
				var(--white) var(--menu),
				color-mix(in srgb, var(--white) 70%, transparent) calc(var(--menu) + 50px),
				color-mix(in srgb, var(--white) 30%, transparent) calc(var(--menu) + 130px),
				transparent
			);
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
		position: absolute;
		inset: 0;
		background-size: var(--p) var(--p);
		background-position: var(--ox) 0;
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
	/* inbox e formulários de dia: o aro de cada comprimido tem a cor do degradê logo atrás dele
	   (claro em cima, menta ou vermelho embaixo). O aro é um degradê de cima a baixo da tela,
	   recortado pelo desenho dos anéis (máscara), e o miolo do vidro fica por cima, como antes */
	:global(:root:not([data-theme='dark'])) .menta .vidro,
	:global(:root:not([data-theme='dark'])) .noite .vidro {
		background-image:
			radial-gradient(circle closest-side, rgb(255 255 255 / 0.12) 0, rgb(255 255 255 / 0) 55%, transparent 100%),
			radial-gradient(circle closest-side, rgb(255 255 255 / 0.06) 0 84%, transparent 85%);
	}
	:global(:root:not([data-theme='dark'])) .menta .vidro::after,
	:global(:root:not([data-theme='dark'])) .noite .vidro::after {
		content: '';
		position: absolute;
		inset: 0;
		-webkit-mask: radial-gradient(circle closest-side, transparent 0 84%, #000 92%, rgb(0 0 0 / 0.4) 97%, transparent 100%) var(--ox) 0 /
			var(--p) var(--p);
		mask: radial-gradient(circle closest-side, transparent 0 84%, #000 92%, rgb(0 0 0 / 0.4) 97%, transparent 100%) var(--ox) 0 / var(--p)
			var(--p);
	}
	/* inbox: creme em cima → menta embaixo (um tom mais fundo que o fundo, para o aro aparecer) */
	:global(:root:not([data-theme='dark'])) .menta .vidro::after {
		background: linear-gradient(in oklab 180deg, rgb(205 190 90 / 0.5), rgb(0 140 105 / 0.55));
	}
	/* formulários: branco → creme → vermelho, como o degradê */
	:global(:root:not([data-theme='dark'])) .noite .vidro::after {
		background: linear-gradient(
			180deg,
			rgb(200 196 186 / 0.45) 0%,
			rgb(215 195 110 / 0.5) 40%,
			rgb(230 60 40 / 0.55) 75%,
			rgb(170 10 4 / 0.6) 100%
		);
	}
	:global([data-theme='dark']) .menta .vidro {
		background-image:
			radial-gradient(circle closest-side, rgb(255 255 255 / 0.06) 0, rgb(255 255 255 / 0) 55%, transparent 100%),
			radial-gradient(
				circle closest-side,
				rgb(255 255 255 / 0.03) 0 84%,
				rgb(2 215 164 / 0.3) 92%,
				rgb(0 0 0 / 0.4) 97%,
				transparent 100%
			);
	}

	/* a palavra: comprimidos acesos, na mesma grade do vidro */
	.aceso {
		position: absolute;
		width: var(--p);
		height: var(--p);
		padding: 0.5px;
		background: #ff0006;
		background-clip: content-box;
		border-radius: 50%;
		box-shadow:
			inset 0 0 3px 1.5px rgb(255 150 140 / 0.55),
			inset -1px -1px 4px rgb(110 12 4 / 0.3);
	}

	/* quadros, inbox e agenda: lâmpada creme com aro vermelho de dia; à noite, o miolo preto com o mesmo aro.
	   formulários: miolo preto nos dois modos */
	.comprimidos .aceso,
	.menta .aceso,
	.tunel .aceso,
	.noite .aceso {
		background-color: #fff9cc;
		box-shadow:
			inset 0 0 0 2px #ff0006,
			inset 0 0 5px 3px rgb(255 0 6 / 0.35);
	}
	/* na inbox o aro acompanha o degradê: menta, não vermelho */
	.menta .aceso {
		box-shadow:
			inset 0 0 0 2px #02d7a4,
			inset 0 0 5px 3px rgb(2 215 164 / 0.4);
	}
	.noite .aceso,
	:global([data-theme='dark']) .comprimidos .aceso,
	:global([data-theme='dark']) .menta .aceso,
	:global([data-theme='dark']) .tunel .aceso {
		background-color: #000;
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
		grid-template-columns: repeat(var(--lc), var(--p));
	}
	.letreiro span {
		margin: 0.5px;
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
