<script lang="ts">
	// Números da Meta, posts e entregas do período: link /r e central
	import MetricsView from '#lib/components/MetricsView.svelte';
	import type { Report } from '#lib/metrics.ts';
	let { data, heading = false }: { data: Report; heading?: boolean } = $props();
	const fmtDay = (s: number) => new Date(s * 1000).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
	const FORMAT: Record<string, string> = { reels: 'Reels', carrossel: 'Carrossel', estatico: 'Post estático', stories: 'Stories', outro: 'Outro' };
</script>

{#if data.metrics}
	<section class="blk">
		{#if heading}<h2 class="label h">Métricas dos últimos 30 dias</h2>{/if}
		<MetricsView metrics={data.metrics} />
	</section>
{/if}

{#if data.posts.length}
	<section class="blk">
		<h2 class="label h">Posts do período <span class="meta">{data.posts.length}</span></h2>
		<ul class="posts">
			{#each data.posts as p, i (i)}
				<li>
					<span class="cover">{#if p.cover}<img src={p.cover} alt="" loading="lazy" />{/if}</span>
					<span class="meta">{fmtDay(p.publish_at)}</span>
					<span class="label">{p.title}</span>
					<span class="meta">{FORMAT[p.format] ?? p.format}</span>
				</li>
			{/each}
		</ul>
	</section>
{/if}

{#if data.done.length}
	<section class="blk">
		<h2 class="label h">Entregas concluídas <span class="meta">{data.done.length}</span></h2>
		<ul class="done">
			{#each data.done as t, i (i)}<li><span class="meta">{fmtDay(t.done_at)}</span><span class="label">{t.title}</span></li>{/each}
		</ul>
	</section>
{/if}

{#if !data.metrics && !data.posts.length && !data.done.length}<p class="label grey">Nada registrado neste período.</p>{/if}

<style>
	.grey {
		color: var(--grey);
	}
	.blk {
		display: grid;
		gap: 14px;
	}
	.h {
		font-weight: 700;
		display: flex;
		gap: 10px;
		align-items: baseline;
		border-bottom: var(--rule);
		padding-bottom: 6px;
	}
	.posts,
	.done {
		list-style: none;
		margin: 0;
		padding: 0;
	}
	.posts li {
		display: grid;
		grid-template-columns: 40px 48px minmax(0, 1fr) auto;
		gap: 12px;
		align-items: center;
		padding: 6px 0;
		border-bottom: var(--rule-soft);
	}
	.cover {
		width: 40px;
		aspect-ratio: 4 / 5;
		background: var(--grey-light);
		overflow: hidden;
	}
	.cover img {
		width: 100%;
		height: 100%;
		object-fit: cover;
		display: block;
	}
	.done li {
		display: grid;
		grid-template-columns: 48px minmax(0, 1fr);
		gap: 12px;
		padding: 8px 0;
		border-bottom: var(--rule-soft);
	}
</style>
