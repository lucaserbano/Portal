<script lang="ts">
	// Página pública: relatório do cliente (números da Meta, posts e entregas do período), com a marca dele
	import { page } from '$app/state';
	import { applyBrand } from '#lib/brand.ts';
	import MetricsView from '#lib/components/MetricsView.svelte';
	import { monthName, type Report } from '#lib/metrics.ts';
	const API = import.meta.env.VITE_API_URL as string;
	const token = page.params.token!;
	let data = $state<Report | null>(null);
	let error = $state('');
	let month = $state(page.url.searchParams.get('m') ?? '');
	let busy = $state(false);

	async function load() {
		try {
			const r = await fetch(`${API}/public/r/${encodeURIComponent(token)}${month ? `?m=${encodeURIComponent(month)}` : ''}`);
			const d = await r.json();
			if (!r.ok) throw new Error(d.error ?? 'Link inválido.');
			data = d;
			applyBrand(d.brand);
			document.title = `Relatório · ${d.client}`;
		} catch (e) {
			error = (e as Error).message === 'Failed to fetch' ? 'Sem conexão. Tente recarregar.' : (e as Error).message;
		}
	}
	load();
	function pick(m: string) {
		month = m;
		const u = new URL(location.href);
		if (m) u.searchParams.set('m', m);
		else u.searchParams.delete('m');
		history.replaceState(history.state, '', u);
		load();
	}
	// meses para escolher: os já fechados que existem + o mês passado
	const options = $derived.by(() => {
		if (!data) return [];
		const d = new Date();
		const last = new Date(d.getFullYear(), d.getMonth() - 1, 1);
		const lm = `${last.getFullYear()}-${String(last.getMonth() + 1).padStart(2, '0')}`;
		return [...new Set([lm, ...data.months, ...(data.month ? [data.month] : [])])].sort().reverse();
	});
	async function pdf() {
		if (!data) return;
		busy = true;
		try {
			const x = await import('#lib/export.ts');
			const blob = await x.reportToPDF(data);
			await x.deliver(blob, `${x.fileSlug(`relatorio ${data.client} ${data.month ?? data.period.until}`)}.pdf`, true);
		} finally {
			busy = false;
		}
	}
	const fmtDay = (s: number) => new Date(s * 1000).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
	const FORMAT: Record<string, string> = { reels: 'Reels', carrossel: 'Carrossel', estatico: 'Post estático', stories: 'Stories', outro: 'Outro' };
</script>

<main class="pub">
	{#if data}
		<header>
			{#if data.brand?.logo}<img class="logo" src={data.brand.logo} alt={data.client} />{/if}
			<p class="meta">relatório</p>
			<h1 class="title-xl">{data.client}</h1>
			<p class="label">{data.month ? monthName(data.month) : `últimos ${data.period.days} dias (${data.period.label})`}</p>
			<div class="row">
				<label class="sr-only" for="r-m">período</label>
				<select id="r-m" value={month} onchange={(e) => pick(e.currentTarget.value)}>
					<option value="">últimos 30 dias</option>
					{#each options as m (m)}<option value={m}>{monthName(m)}</option>{/each}
				</select>
				<button class="btn" onclick={pdf} disabled={busy}>{busy ? 'gerando…' : 'baixar PDF'}</button>
			</div>
		</header>

		{#if data.metrics}
			<MetricsView metrics={data.metrics} />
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
	{:else if error}<h1 class="title-lg">{error}</h1>{:else}<p class="meta">carregando…</p>{/if}
	<footer class="meta">πύλη</footer>
</main>

<style>
	.pub {
		max-width: 1000px;
		margin: 0 auto;
		padding: calc(var(--gutter) * 2) var(--gutter) calc(var(--gutter) * 3);
		display: grid;
		gap: 48px;
	}
	header {
		display: grid;
		gap: 10px;
		border-bottom: var(--rule);
		padding-bottom: 18px;
	}
	.title-xl {
		font-size: clamp(40px, 10vw, 96px);
		overflow-wrap: anywhere;
	}
	.logo {
		display: block;
		max-width: 100%;
		max-height: 140px;
		object-fit: contain;
		object-position: left center;
	}
	.row {
		display: flex;
		flex-wrap: wrap;
		gap: 10px;
		align-items: center;
		margin-top: 6px;
	}
	select {
		padding: 9px 8px;
		border: var(--rule);
		background: var(--white);
		border-radius: 0;
		font-size: var(--t-sm);
	}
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
	footer {
		border-top: var(--rule-soft);
		padding-top: 10px;
	}
</style>
