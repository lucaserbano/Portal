<script lang="ts">
	// Aba calendário do cliente: métricas da Meta (escolher as contas, período, números) e o relatório em PDF/link
	import { api } from '#lib/api.ts';
	import MetricsView from './MetricsView.svelte';
	import type { IgProfile } from './IgPreview.svelte';
	import type { Metrics, Report } from '#lib/metrics.ts';

	let { cid, onprofile, onsay }: { cid: string; onprofile: (p: IgProfile) => void; onsay: (m: string) => void } = $props();

	type Conn = { token: boolean; ig_user_id: string | null; ig_username: string | null; ad_account_id: string | null; ad_account_name: string | null; report_url: string | null };
	type Accounts = { ig: { id: string; username: string; name: string; page: string }[]; ads: { id: string; name: string; currency: string; active: boolean }[] };
	let conn = $state<Conn | null>(null);
	let accounts = $state<Accounts | null>(null);
	let accErr = $state('');
	let choosing = $state(false);
	let days = $state(30);
	let metrics = $state<Metrics | null>(null);
	let loading = $state(false);
	let busy = $state('');

	async function loadConn() {
		conn = await api<Conn>(`/clients/${cid}/meta`);
		if (conn.token && !conn.ig_user_id && !conn.ad_account_id) openChooser();
		else if (conn.token) loadMetrics();
	}
	loadConn();

	async function openChooser() {
		choosing = true;
		if (accounts) return;
		try {
			accounts = await api<Accounts>('/meta/accounts');
		} catch (e) {
			accErr = (e as Error).message;
		}
	}
	async function choose(kind: 'ig' | 'ads', id: string) {
		if (!conn) return;
		let body: Record<string, string | null>;
		if (kind === 'ig') {
			const a = accounts?.ig.find((x) => x.id === id);
			body = { ig_user_id: id || null, ig_username: a?.username ?? null };
			conn.ig_user_id = id || null;
			conn.ig_username = a?.username ?? null;
		} else {
			const a = accounts?.ads.find((x) => x.id === id);
			body = { ad_account_id: id || null, ad_account_name: a?.name ?? null };
			conn.ad_account_id = id || null;
			conn.ad_account_name = a?.name ?? null;
		}
		await api(`/clients/${cid}/meta`, { method: 'PUT', body: JSON.stringify(body) });
		onsay('salvo');
		metrics = null;
		if (conn.ig_user_id || conn.ad_account_id) loadMetrics();
	}

	async function loadMetrics(fresh = false) {
		loading = true;
		try {
			metrics = (await api<{ metrics: Metrics | null }>(`/clients/${cid}/metrics?days=${days}${fresh ? '&fresh=1' : ''}`)).metrics;
		} catch (e) {
			onsay((e as Error).message);
		} finally {
			loading = false;
		}
	}
	function setDays(d: number) {
		days = d;
		loadMetrics();
	}

	async function syncProfile() {
		busy = 'perfil';
		try {
			onprofile(await api<IgProfile>(`/clients/${cid}/instagram/sync`, { method: 'POST' }));
			onsay('prévia atualizada com o perfil do Instagram');
		} catch (e) {
			onsay((e as Error).message);
		} finally {
			busy = '';
		}
	}

	async function pdf() {
		busy = 'pdf';
		try {
			const r = await api<Report>(`/clients/${cid}/report?days=${days}`);
			const x = await import('#lib/export.ts');
			const blob = await x.reportToPDF(r);
			await x.deliver(blob, `${x.fileSlug(`relatorio ${r.client} ${r.period.since} ${r.period.until}`)}.pdf`);
			onsay('PDF baixado');
		} catch (e) {
			onsay((e as Error).message);
		} finally {
			busy = '';
		}
	}
	async function link(enable: boolean) {
		if (!conn) return;
		const r = await api<{ url: string | null }>(`/clients/${cid}/report-link`, { method: 'POST', body: JSON.stringify({ enable }) });
		conn.report_url = r.url;
		if (r.url) {
			await navigator.clipboard?.writeText(r.url).catch(() => {});
			onsay('link copiado');
		} else onsay('link desligado');
	}
	const ago = (s: number) => {
		const m = Math.round((Date.now() / 1000 - s) / 60);
		return m < 2 ? 'agora' : m < 60 ? `há ${m} min` : `há ${Math.round(m / 60)} h`;
	};
</script>

<section class="metas">
	<header class="top">
		<h2 class="label">métricas da Meta</h2>
		{#if conn?.token && (conn.ig_user_id || conn.ad_account_id) && !choosing}
			<nav class="filters" aria-label="Período">
				{#each [7, 30, 90] as d (d)}<button class:on={days === d} onclick={() => setDays(d)}>{d} dias</button>{/each}
			</nav>
		{/if}
	</header>

	{#if !conn}
		<p class="meta">carregando…</p>
	{:else if !conn.token}
		<div class="off">
			<p class="label"><b>A Meta ainda não está conectada.</b></p>
			<p class="label">Quando o token da Meta for salvo no portal (o passo a passo está na conversa com o Claude), esta seção mostra aqui o alcance, as interações e os melhores posts do Instagram, e o investimento e os resultados dos anúncios. Nada a fazer nesta tela até lá.</p>
			<p class="meta">O relatório em PDF já funciona sem a Meta, com os posts e as tarefas concluídas do período.</p>
			<div class="row"><button class="btn" onclick={pdf} disabled={busy === 'pdf'}>{busy === 'pdf' ? 'gerando…' : 'relatório em PDF (30 dias)'}</button></div>
		</div>
	{:else}
		{#if choosing}
			<div class="choose">
				<p class="label">Escolha as contas deste cliente. Aparecem as que o token da Meta enxerga.</p>
				{#if accErr}<p class="label err">{accErr}</p>{/if}
				{#if accounts}
					<label class="meta" for="m-ig">Instagram</label>
					<select id="m-ig" value={conn.ig_user_id ?? ''} onchange={(e) => choose('ig', e.currentTarget.value)}>
						<option value="">sem Instagram</option>
						{#each accounts.ig as a (a.id)}<option value={a.id}>@{a.username} ({a.page})</option>{/each}
					</select>
					<label class="meta" for="m-ads">conta de anúncios</label>
					<select id="m-ads" value={conn.ad_account_id ?? ''} onchange={(e) => choose('ads', e.currentTarget.value)}>
						<option value="">sem anúncios</option>
						{#each accounts.ads as a (a.id)}<option value={a.id}>{a.name}{a.active ? '' : ' (inativa)'}</option>{/each}
					</select>
					{#if !accounts.ig.length && !accounts.ads.length}<p class="meta">O token não enxerga nenhuma conta. Confira se o cliente deu acesso ao seu Gerenciador de Negócios.</p>{/if}
				{:else if !accErr}<p class="meta">buscando contas…</p>{/if}
				<div class="row"><button class="btn" onclick={() => (choosing = false)} disabled={!conn.ig_user_id && !conn.ad_account_id}>pronto</button></div>
			</div>
		{:else}
			<p class="meta conn">
				{conn.ig_username ? `@${conn.ig_username}` : 'sem Instagram'} · {conn.ad_account_name || 'sem anúncios'} ·
				<button class="lnk" onclick={openChooser}>trocar contas</button>
				{#if conn.ig_user_id}· <button class="lnk" onclick={syncProfile} disabled={busy === 'perfil'}>{busy === 'perfil' ? 'buscando…' : 'trazer foto, bio e números para a prévia'}</button>{/if}
			</p>
		{/if}

		{#if !choosing && (conn.ig_user_id || conn.ad_account_id)}
			{#if metrics}
				<p class="meta">{metrics.label} · números de {ago(metrics.fetched_at)} · <button class="lnk" onclick={() => loadMetrics(true)} disabled={loading}>{loading ? 'atualizando…' : 'atualizar'}</button></p>
				<div class="view" class:loading><MetricsView {metrics} /></div>
			{:else if loading}<p class="meta">buscando na Meta…</p>{/if}
		{/if}

		<div class="report">
			<h3 class="label">relatório para o cliente</h3>
			<p class="meta">O PDF usa a marca do cliente (cores e logotipo do perfil) e traz os números, os posts e as tarefas concluídas do período escolhido acima. O link abre para o cliente a agenda do mês atual e do próximo, o perfil hoje × nos próximos dias e as métricas dos últimos 30 dias. No dia 1 de cada mês chega por e-mail o link do relatório do mês que fechou.</p>
			<div class="row">
				<button class="btn" onclick={pdf} disabled={busy === 'pdf'}>{busy === 'pdf' ? 'gerando…' : `relatório em PDF (${days} dias)`}</button>
				{#if conn.report_url}
					<button class="btn" onclick={() => link(true)}>copiar link (agenda, perfil e métricas)</button>
					<button class="lnk meta" onclick={() => link(false)}>desligar link</button>
				{:else}<button class="btn" onclick={() => link(true)}>criar link (agenda, perfil e métricas)</button>{/if}
			</div>
		</div>
	{/if}
</section>

<style>
	.metas {
		display: grid;
		gap: 18px;
		margin-top: 48px;
		border-top: var(--rule);
		padding-top: 14px;
		min-width: 0;
	}
	.top {
		display: flex;
		flex-wrap: wrap;
		justify-content: space-between;
		align-items: baseline;
		gap: 8px 20px;
	}
	.top h2 {
		font-weight: 700;
	}
	.filters {
		display: flex;
		gap: 16px;
		font-size: var(--t-sm);
	}
	.filters button {
		background: none;
		border: 0;
		padding: 4px 0;
		cursor: pointer;
		color: var(--grey);
	}
	.filters button.on {
		color: var(--black);
		text-decoration: underline;
		text-decoration-color: var(--accent);
		text-decoration-thickness: 2px;
		text-underline-offset: 4px;
	}
	.off,
	.choose {
		display: grid;
		gap: 10px;
		max-width: 640px;
	}
	.choose select {
		max-width: 420px;
		padding: 8px;
		border: var(--rule);
		background: var(--white);
		border-radius: 0;
	}
	.err {
		color: var(--accent);
	}
	.row {
		display: flex;
		flex-wrap: wrap;
		gap: 10px;
		align-items: center;
	}
	.lnk {
		background: none;
		border: 0;
		padding: 0;
		cursor: pointer;
		color: inherit;
		text-decoration: underline;
		text-underline-offset: 3px;
	}
	.lnk:disabled {
		opacity: 0.5;
		cursor: default;
	}
	.view {
		display: grid;
		gap: 40px;
		transition: opacity 0.2s;
	}
	.view.loading {
		opacity: 0.5;
	}
	.report {
		display: grid;
		gap: 10px;
		border-top: var(--rule-soft);
		padding-top: 14px;
		max-width: 760px;
	}
	.report h3 {
		font-weight: 700;
	}
</style>
