<script lang="ts">
	// Números da Meta de um período: Instagram (orgânico) e anúncios. Usado no portal e na página /r do cliente.
	import SeriesChart from './SeriesChart.svelte';
	import { adTiles, cash, igTiles, num, pct, type Metrics, type Tile } from '#lib/metrics.ts';
	let { metrics }: { metrics: Metrics } = $props();
	const ig = $derived(metrics.ig);
	const ads = $derived(metrics.ads);
	const when = (iso: string) => new Date(iso).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
</script>

{#snippet tiles(list: Tile[])}
	<dl class="tiles">
		{#each list as t (t.label)}
			<div class="tile">
				<dt class="meta">{t.label}</dt>
				<dd class="num-fino">{t.value}</dd>
				{#if t.delta}<dd class="meta d">{t.delta.up ? '↑' : t.delta.down ? '↓' : '='} {t.delta.text} <span>vs. período anterior</span></dd>
				{:else if t.note}<dd class="meta d">{t.note}</dd>{/if}
			</div>
		{/each}
	</dl>
{/snippet}

{#if ig}
	<section class="blk">
		<h3 class="label h">Instagram {#if ig.username}<span class="meta">@{ig.username}</span>{/if}</h3>
		{#if ig.error}
			<p class="err label">Não deu para ler o Instagram: {ig.error}</p>
		{:else}
			{@render tiles(igTiles(ig))}
			<div class="charts">
				<SeriesChart title="alcance por dia" data={ig.series.reach} fmt={num} />
				{#if ig.series.followers.length}<SeriesChart title="novos seguidores por dia" kind="bar" data={ig.series.followers} fmt={num} />{/if}
			</div>
			{#if ig.top.length}
				<h4 class="meta sub">posts do período com mais curtidas e comentários ({ig.posts} publicados)</h4>
				<ol class="top">
					{#each ig.top as p (p.id)}
						<li>
							<a href={p.permalink} target="_blank" rel="noopener noreferrer" class="thumb">
								{#if p.thumb}<img src={p.thumb} alt="" loading="lazy" />{/if}
							</a>
							<div class="pinfo">
								<p class="meta">{p.type} · {when(p.timestamp)}</p>
								<p class="cap label">{p.caption || 'sem legenda'}</p>
								<p class="meta nums">
									<span>{num(p.likes)} curtidas</span><span>{num(p.comments)} comentários</span>
									{#if p.saves !== null}<span>{num(p.saves)} salvamentos</span>{/if}
									{#if p.shares !== null}<span>{num(p.shares)} compartilhamentos</span>{/if}
									{#if p.reach !== null}<span>alcance {num(p.reach)}</span>{/if}
								</p>
							</div>
						</li>
					{/each}
				</ol>
			{/if}
		{/if}
	</section>
{/if}

{#if ads}
	<section class="blk">
		<h3 class="label h">Anúncios {#if ads.name}<span class="meta">{ads.name}</span>{/if}</h3>
		{#if ads.error}
			<p class="err label">Não deu para ler os anúncios: {ads.error}</p>
		{:else}
			{@render tiles(adTiles(ads))}
			<div class="charts one">
				<SeriesChart title="investimento por dia" kind="bar" data={ads.series} fmt={(v) => cash(v, ads.currency)} />
			</div>
			{#if ads.campaigns.length}
				<div class="tablewrap">
					<table class="camps">
						<thead>
							<tr><th>campanha</th><th>investido</th><th>resultados</th><th>custo/resultado</th><th>alcance</th><th>cliques</th><th>CTR</th></tr>
						</thead>
						<tbody>
							{#each ads.campaigns as k (k.name)}
								<tr>
									<td>{k.name}</td>
									<td>{cash(k.spend, ads.currency)}</td>
									<td>{num(k.results)} <span class="meta">{k.result_label}</span></td>
									<td>{k.results ? cash(k.spend / k.results, ads.currency) : '–'}</td>
									<td>{num(k.reach)}</td>
									<td>{num(k.clicks)}</td>
									<td>{pct(k.ctr)}</td>
								</tr>
							{/each}
						</tbody>
					</table>
				</div>
			{/if}
		{/if}
	</section>
{/if}

<style>
	.blk {
		display: grid;
		gap: 18px;
		min-width: 0;
	}
	.h {
		font-weight: 700;
		display: flex;
		gap: 10px;
		align-items: baseline;
		border-bottom: var(--rule);
		padding-bottom: 6px;
	}
	.h .meta {
		font-weight: 400;
	}
	.err {
		color: var(--accent);
	}
	.tiles {
		display: grid;
		grid-template-columns: repeat(4, minmax(0, 1fr));
		margin: 0;
		border-top: var(--rule-soft);
		border-left: var(--rule-soft);
	}
	.tile {
		padding: 10px 12px 12px;
		border-right: var(--rule-soft);
		border-bottom: var(--rule-soft);
		min-width: 0;
	}
	.tile dd {
		margin: 0;
	}
	.tile .num-fino {
		font-size: clamp(24px, 3vw, 36px);
		line-height: 1.1;
		overflow-wrap: anywhere;
	}
	.d span {
		opacity: 0.7;
	}
	.charts {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: var(--gutter);
	}
	.charts.one {
		grid-template-columns: minmax(0, 1fr);
	}
	.sub {
		margin-bottom: -8px;
	}
	.top {
		list-style: none;
		margin: 0;
		padding: 0;
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 14px var(--gutter);
	}
	.top li {
		display: grid;
		grid-template-columns: 72px minmax(0, 1fr);
		gap: 12px;
		align-items: start;
	}
	.thumb {
		display: block;
		aspect-ratio: 4 / 5;
		background: var(--grey-light);
		overflow: hidden;
	}
	.thumb img {
		width: 100%;
		height: 100%;
		object-fit: cover;
		display: block;
	}
	.pinfo {
		display: grid;
		gap: 4px;
		min-width: 0;
	}
	.cap {
		display: -webkit-box;
		-webkit-line-clamp: 2;
		line-clamp: 2;
		-webkit-box-orient: vertical;
		overflow: hidden;
	}
	.nums {
		display: flex;
		flex-wrap: wrap;
		gap: 2px 10px;
	}
	.tablewrap {
		overflow-x: auto;
	}
	.camps {
		width: 100%;
		border-collapse: collapse;
		font-size: var(--t-sm);
		font-variant-numeric: tabular-nums;
	}
	.camps th {
		text-align: left;
		font: 400 var(--t-xs) / 1.3 var(--sans);
		color: var(--grey);
		padding: 6px 10px 6px 0;
		border-bottom: var(--rule);
		white-space: nowrap;
	}
	.camps td {
		padding: 8px 10px 8px 0;
		border-bottom: var(--rule-soft);
		white-space: nowrap;
	}
	.camps td:first-child {
		white-space: normal;
		min-width: 160px;
	}
	@media (max-width: 700px) {
		.tiles {
			grid-template-columns: repeat(2, minmax(0, 1fr));
		}
		.charts,
		.top {
			grid-template-columns: minmax(0, 1fr);
		}
	}
</style>
