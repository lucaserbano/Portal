<script lang="ts">
	// Gráfico de uma série por dia (linha ou barras), em SVG, com a linha-guia e o valor ao passar o dedo/mouse
	import { dayLabel, type Pt } from '#lib/metrics.ts';
	let { data, kind = 'line', fmt, title }: { data: Pt[]; kind?: 'line' | 'bar'; fmt: (v: number) => string; title: string } = $props();

	let w = $state(600);
	const H = 170;
	const pad = { t: 12, r: 8, b: 22, l: 8 };
	const max = $derived(Math.max(1, ...data.map((p) => p.v)));
	// teto "redondo" para as linhas de grade
	const top = $derived.by(() => {
		const e = 10 ** Math.floor(Math.log10(max));
		return Math.ceil(max / e) * e;
	});
	const iw = $derived(Math.max(10, w - pad.l - pad.r));
	const ih = H - pad.t - pad.b;
	const step = $derived(data.length > 1 ? iw / (kind === 'bar' ? data.length : data.length - 1) : iw);
	const x = (i: number) => pad.l + (kind === 'bar' ? step * i + step / 2 : step * i);
	const y = (v: number) => pad.t + ih - (v / top) * ih;
	const path = $derived(data.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.v).toFixed(1)}`).join(''));
	const ticks = $derived([0.5, 1].map((f) => top * f));
	const xl = $derived(data.length ? [0, Math.floor((data.length - 1) / 2), data.length - 1] : []);

	let hover = $state<number | null>(null);
	function move(e: PointerEvent) {
		const r = (e.currentTarget as SVGElement).getBoundingClientRect();
		const px = e.clientX - r.left - pad.l;
		const i = kind === 'bar' ? Math.floor(px / step) : Math.round(px / step);
		hover = data.length ? Math.max(0, Math.min(data.length - 1, i)) : null;
	}
</script>

<figure class="chart" bind:clientWidth={w}>
	<figcaption class="meta">{title}</figcaption>
	{#if data.length}
		<svg width={w} height={H} role="img" aria-label={title} onpointermove={move} onpointerleave={() => (hover = null)} onpointerdown={move}>
			{#each ticks as t (t)}
				<line class="grid" x1={pad.l} x2={w - pad.r} y1={y(t)} y2={y(t)} />
				<text class="tick" x={w - pad.r} y={y(t) - 4} text-anchor="end">{fmt(t)}</text>
			{/each}
			<line class="base" x1={pad.l} x2={w - pad.r} y1={y(0)} y2={y(0)} />
			{#if kind === 'bar'}
				{#each data as p, i (p.d)}
					<rect class="bar" class:dim={hover !== null && hover !== i} x={x(i) - Math.max(1, step - 2) / 2} width={Math.max(1, step - 2)} y={y(p.v)} height={Math.max(0, y(0) - y(p.v))} />
				{/each}
			{:else}
				<path class="line" d={path} />
			{/if}
			{#if hover !== null}
				<line class="cross" x1={x(hover)} x2={x(hover)} y1={pad.t} y2={y(0)} />
				{#if kind === 'line'}<circle class="dot" cx={x(hover)} cy={y(data[hover].v)} r="4" />{/if}
			{/if}
			{#each xl as i (i)}
				<text class="tick" x={x(i)} y={H - 6} text-anchor={i === 0 ? 'start' : i === data.length - 1 ? 'end' : 'middle'}>{dayLabel(data[i].d)}</text>
			{/each}
		</svg>
		{#if hover !== null}
			<div class="tip" style:left="{Math.min(Math.max(x(hover), 50), w - 50)}px">
				<b>{fmt(data[hover].v)}</b> <span class="meta">{dayLabel(data[hover].d)}</span>
			</div>
		{/if}
		<!-- tabela ignora a altura de 1px: a caixa em volta é que esconde, senão estica quem rola -->
		<div class="sr-only"><table>
			<caption>{title}</caption>
			<tbody>{#each data as p (p.d)}<tr><th>{dayLabel(p.d)}</th><td>{fmt(p.v)}</td></tr>{/each}</tbody>
		</table></div>
	{:else}
		<p class="meta">sem dados no período</p>
	{/if}
</figure>

<style>
	.chart {
		position: relative;
		margin: 0;
		min-width: 0;
	}
	figcaption {
		margin-bottom: 6px;
	}
	svg {
		display: block;
		touch-action: pan-y;
		overflow: visible;
	}
	.grid {
		stroke: var(--grey-light);
		stroke-width: 1;
	}
	.base {
		stroke: var(--black);
		stroke-width: 1;
	}
	.tick {
		font-size: 10px;
		fill: var(--grey);
		font-variant-numeric: tabular-nums;
		/* contorno da cor do fundo: o rótulo continua legível em cima da linha ou das barras */
		paint-order: stroke;
		stroke: var(--white);
		stroke-width: 3px;
		stroke-linejoin: round;
	}
	.line {
		fill: none;
		stroke: var(--accent);
		stroke-width: 2;
		stroke-linejoin: round;
	}
	.bar {
		fill: var(--accent);
	}
	.bar.dim {
		opacity: 0.45;
	}
	.cross {
		stroke: var(--black);
		stroke-width: 1;
		stroke-dasharray: 2 3;
	}
	.dot {
		fill: var(--accent);
		stroke: var(--white);
		stroke-width: 2;
	}
	.tip {
		position: absolute;
		top: 18px;
		transform: translateX(-50%);
		background: var(--black);
		color: var(--white);
		padding: 4px 8px;
		font-size: var(--t-sm);
		white-space: nowrap;
		pointer-events: none;
	}
	.tip .meta {
		color: inherit;
		opacity: 0.7;
	}
</style>
