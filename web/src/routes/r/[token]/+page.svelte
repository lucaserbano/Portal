<script lang="ts">
	// Página pública: relatório do cliente (números da Meta, posts e entregas do período), com a marca dele
	import { page } from '$app/state';
	import { applyBrand, brandPalette } from '#lib/brand.ts';
	import IgPreview from '#lib/components/IgPreview.svelte';
	import MonthCalendar from '#lib/components/MonthCalendar.svelte';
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
			document.title = `${d.month ? 'Relatório' : 'Agenda e métricas'} · ${d.client}`;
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
	const palette = $derived(data?.brand ? brandPalette([data.brand.accent, data.brand.section, data.brand.question, data.brand.text, data.brand.bg]) : null);
	let aheadDays = $state(30);
	const months = (() => {
		const d = new Date();
		return [new Date(d.getFullYear(), d.getMonth(), 1), new Date(d.getFullYear(), d.getMonth() + 1, 1)];
	})();
	const fmtDay = (s: number) => new Date(s * 1000).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
	const FORMAT: Record<string, string> = { reels: 'Reels', carrossel: 'Carrossel', estatico: 'Post estático', stories: 'Stories', outro: 'Outro' };
</script>

<main class="pub">
	{#if data}
		<header>
			{#if data.brand?.logo}<img class="logo" src={data.brand.logo} alt={data.client} />{/if}
			<p class="meta">{data.month ? 'relatório' : 'agenda e métricas'}</p>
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

		{#if data.agenda && !data.month}
			{@const ag = data.agenda}
			<section class="blk">
				<h2 class="label h">Agenda</h2>
				<div class="cals">
					{#each months as m (m.getTime())}<MonthCalendar month={m} posts={ag.themes} {palette} />{/each}
				</div>
			</section>
			<section class="blk">
				<h2 class="label h">
					Perfil {ag.today ? 'hoje × ' : ''}em
					<span class="ahead">{#each [7, 14, 30] as d (d)}<button class:on={aheadDays === d} onclick={() => (aheadDays = d)}>{d}</button>{/each}</span>
					dias
				</h2>
				<div class="igpair" class:one={!ag.today}>
					{#if ag.today}
						<div>
							<h3 class="label">hoje</h3>
							<IgPreview
								profile={{ ...ag.today.profile, highlights: [], pinned: [null, null, null], pinned_refs: ag.today.pinned }}
								handle={data.handle}
								posts={ag.themes}
								real={ag.today.posts}
								mode="hoje"
								{palette}
							/>
						</div>
					{/if}
					<div>
						<h3 class="label">em {aheadDays} dias</h3>
						<IgPreview
							profile={{ ...ag.profile, avatar: ag.profile.avatar ?? ag.today?.profile.avatar ?? null }}
							handle={data.handle}
							posts={ag.themes}
							real={ag.today?.posts ?? null}
							mode={ag.today ? '30d' : 'plano'}
							days={aheadDays}
							{palette}
						/>
					</div>
				</div>
			</section>
		{/if}

		{#if data.metrics}
			<section class="blk">
				{#if data.agenda && !data.month}<h2 class="label h">Métricas dos últimos 30 dias</h2>{/if}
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
	.cals {
		display: grid;
		gap: 28px;
	}
	.igpair {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 420px));
		gap: 32px;
		align-items: start;
	}
	.igpair h3 {
		margin: 0 0 6px;
	}
	@media (max-width: 900px) {
		.igpair {
			grid-template-columns: minmax(0, 420px);
		}
	}
	.ahead {
		display: inline-flex;
		gap: 8px;
	}
	.ahead button {
		background: none;
		border: 0;
		padding: 0;
		cursor: pointer;
		color: var(--grey);
		font: inherit;
	}
	.ahead button.on {
		color: var(--black);
		text-decoration: underline;
		text-decoration-color: var(--accent);
		text-decoration-thickness: 2px;
		text-underline-offset: 4px;
	}
	footer {
		border-top: var(--rule-soft);
		padding-top: 10px;
	}
</style>
