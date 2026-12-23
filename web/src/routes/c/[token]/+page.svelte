<script lang="ts">
	// Central do cliente: o projeto, o que espera resposta e uma aba para cada assunto.
	// Cada aba busca os próprios dados ao abrir, para a página aparecer rápido.
	import { untrack } from 'svelte';
	import { page } from '$app/state';
	import { goto } from '$app/navigation';
	import PublicFooter from '#lib/components/PublicFooter.svelte';
	import PublicTask, { type PubTask } from '#lib/components/PublicTask.svelte';
	import ApprovalForm, { type Approval } from '#lib/components/central/ApprovalForm.svelte';
	import Booking from '#lib/components/central/Booking.svelte';
	import HubContract from '#lib/components/central/HubContract.svelte';
	import HubForms from '#lib/components/central/HubForms.svelte';
	import PeriodReport from '#lib/components/central/PeriodReport.svelte';
	import PostsAgenda from '#lib/components/central/PostsAgenda.svelte';
	import Timeline, { type Project } from '#lib/components/central/Timeline.svelte';
	import IgPreview, { type IgProfile, type PreviewPost } from '#lib/components/IgPreview.svelte';
	import { applyBrand, brandPalette, type Brand } from '#lib/brand.ts';
	import { hscroll, keepInView } from '#lib/hscroll.ts';
	import { monthName, type Report } from '#lib/metrics.ts';
	import { hour, longDay, pub } from '#lib/pub.ts';

	type Section = 'projeto' | 'tarefas' | 'aprovar' | 'posts' | 'metricas' | 'formularios' | 'contrato' | 'reuniao';
	type Hub = {
		client: string;
		brand: Brand | null;
		sections: Section[];
		project: Project | null;
		pending: { temas: number; posts: number; formularios: number };
		meeting: { start_at: number; end_at: number; manage: string } | null;
	};
	type Sent = Approval & { id: string };
	const NAMES: Record<Exclude<Section, 'projeto'>, string> = { tarefas: 'tarefas', aprovar: 'aprovar', posts: 'posts', metricas: 'métricas', formularios: 'formulários', contrato: 'contrato', reuniao: 'reunião' };

	const base = `/c/${encodeURIComponent(page.params.token!)}`;
	let hub = $state<Hub | null>(null);
	let error = $state('');
	const load = () =>
		pub<Hub>(base)
			.then((d) => {
				hub = d;
				applyBrand(d.brand);
				document.title = d.client;
			})
			.catch((e) => (hub ? null : (error = e.message)));
	load();

	const tabs = $derived((hub?.sections ?? []).filter((s) => s !== 'projeto') as Exclude<Section, 'projeto'>[]);
	// sem projeto nem pendência não há o que mostrar no início: abre direto na primeira aba
	const waiting = $derived(hub ? hub.pending.temas + hub.pending.posts + hub.pending.formularios : 0);
	const home = $derived(!!hub && (!!hub.project || waiting > 0 || !!hub.meeting));
	const tab = $derived.by(() => {
		const t = page.url.searchParams.get('aba') as Exclude<Section, 'projeto'> | null;
		return t && tabs.includes(t) ? t : home ? 'inicio' : (tabs[0] ?? 'inicio');
	});
	const count = (t: string) => (!hub ? 0 : t === 'aprovar' ? hub.pending.temas + hub.pending.posts : t === 'formularios' ? hub.pending.formularios : 0);
	const go = (t: string) => ((thanks = ''), goto(t === 'inicio' ? page.url.pathname : `?aba=${t}`, { reset: false }));
	const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
	const palette = $derived(hub?.brand ? brandPalette([hub.brand.accent, hub.brand.section, hub.brand.question, hub.brand.text, hub.brand.bg]) : null);

	let tasks = $state<PubTask[] | null>(null);
	let approvals = $state<{ approvals: Sent[]; feed: { profile: IgProfile; handle: string; posts: PreviewPost[] } | null } | null>(null);
	let posts = $state<(NonNullable<Report['agenda']> & { handle: string }) | null>(null);
	let report = $state<Report | null>(null);
	let month = $state('');
	let tabError = $state('');
	let thanks = $state('');
	/** Resposta de aprovação recebida: agradece no alto e atualiza as pendências */
	function sent() {
		thanks = 'Resposta enviada. Obrigado! Se mudar de ideia, abra o pedido em “já respondidas” e envie de novo.';
		load();
		scrollTo({ top: 0, behavior: 'smooth' });
	}
	async function open(t: string) {
		tabError = '';
		try {
			if (t === 'tarefas') tasks = (await pub<{ tasks: PubTask[] }>(`${base}/tarefas`)).tasks;
			else if (t === 'aprovar') approvals = await pub(`${base}/aprovar`);
			else if (t === 'posts') posts = await pub(`${base}/posts`);
			else if (t === 'metricas') report = await pub(`${base}/metricas${month ? `?m=${month}` : ''}`);
		} catch (e) {
			tabError = (e as Error).message;
		}
	}
	$effect(() => {
		const t = tab;
		if (hub) untrack(() => open(t));
	});
	const openTasks = $derived(tasks?.filter((t) => !t.done_at) ?? []);
	const closedTasks = $derived(tasks?.filter((t) => t.done_at) ?? []);
	const toAnswer = $derived(approvals?.approvals.filter((a) => !a.closed && !a.responded_at) ?? []);
	const answered = $derived(approvals?.approvals.filter((a) => a.closed || a.responded_at) ?? []);
</script>

<main class="pub">
	{#if hub}
		<header class="top">
			{#if hub.brand?.logo}<img class="logo" src={hub.brand.logo} alt={hub.client} />{/if}
			<h1 class="title-xl" class:sr-only={!!hub.brand?.logo}>{hub.client}</h1>
		</header>

		{#if tabs.length + (home ? 1 : 0) > 1}
			<nav aria-label="seções" use:hscroll>
				{#if home}<button use:keepInView={tab === 'inicio'} class:on={tab === 'inicio'} aria-current={tab === 'inicio' ? 'page' : undefined} onclick={() => go('inicio')}>início</button>{/if}
				{#each tabs as t (t)}
					<button use:keepInView={tab === t} class:on={tab === t} aria-current={tab === t ? 'page' : undefined} onclick={() => go(t)}>{NAMES[t]}{#if count(t)}<span class="n">{count(t)}</span>{/if}</button>
				{/each}
			</nav>
		{/if}

		<div class="body">
			{#if tab === 'inicio'}
				{#if waiting}
					<section class="wait">
						<h2 class="title-lg">Esperando você</h2>
						{#if count('aprovar')}
							<button class="todo" onclick={() => go('aprovar')}>
								<span>{[hub.pending.posts && plural(hub.pending.posts, 'post', 'posts'), hub.pending.temas && plural(hub.pending.temas, 'tema', 'temas')].filter(Boolean).join(' e ')} para aprovar</span><span aria-hidden="true">→</span>
							</button>
						{/if}
						{#if hub.pending.formularios}
							<button class="todo" onclick={() => go('formularios')}><span>{plural(hub.pending.formularios, 'formulário', 'formulários')} para responder</span><span aria-hidden="true">→</span></button>
						{/if}
					</section>
				{/if}
				{#if hub.meeting}
					<section class="meet">
						<h2 class="label">Próxima reunião</h2>
						<p class="when">{longDay(hub.meeting.start_at)}, às {hour(hub.meeting.start_at)}</p>
						<a href={hub.meeting.manage}>Entrar, remarcar ou cancelar</a>
					</section>
				{/if}
				{#if hub.project}<Timeline project={hub.project} />{/if}
				{#if !home}<p>Ainda não há nada por aqui.</p>{/if}
			{:else if tab === 'tarefas' && tasks}
				{#each openTasks as t, k (k)}<PublicTask task={t} />{/each}
				{#if closedTasks.length}
					<h2 class="label sec">concluídas</h2>
					{#each closedTasks as t, k (k)}<PublicTask task={t} />{/each}
				{/if}
			{:else if tab === 'aprovar' && approvals}
				{#if thanks}<p class="thanks" role="status">{thanks}</p>{/if}
				{#if approvals.feed}
					<section class="feed">
						<h2 class="label">como o feed vai ficar</h2>
						<IgPreview profile={approvals.feed.profile} handle={approvals.feed.handle} posts={approvals.feed.posts} {palette} />
					</section>
				{/if}
				{#each toAnswer as a (a.id)}
					<section class="ap">
						<h2 class="title-lg">{a.title}</h2>
						<p class="lead">{a.intro || 'Marque “aprovado” no que pode seguir e escreva embaixo de cada item o que quer mudar. No fim, toque em “enviar”.'}</p>
						<ApprovalForm data={a} path="{base}/aprovar/{a.id}" onsent={sent} />
					</section>
				{/each}
				{#if !toAnswer.length}<p>Nada esperando a sua aprovação.</p>{/if}
				{#if answered.length}
					<h2 class="label sec">já respondidas</h2>
					{#each answered as a (a.id)}
						<details class="ap">
							<summary>{a.title}{a.closed ? ' (encerrada)' : ''}</summary>
							<ApprovalForm data={a} path="{base}/aprovar/{a.id}" onsent={sent} />
						</details>
					{/each}
				{/if}
			{:else if tab === 'posts' && posts}
				<PostsAgenda agenda={posts} handle={posts.handle} {palette} />
			{:else if tab === 'metricas' && report}
				<label class="period">
					período
					<select bind:value={month} onchange={() => open('metricas')}>
						<option value="">últimos 30 dias</option>
						{#each report.months as m (m)}<option value={m}>{monthName(m)}</option>{/each}
					</select>
				</label>
				<PeriodReport data={report} />
			{:else if tab === 'formularios'}<HubForms path="{base}/formularios" onchange={load} />
			{:else if tab === 'contrato'}<HubContract {base} />
			{:else if tab === 'reuniao'}
				{#if hub.meeting}<p>Você já tem uma reunião marcada para {longDay(hub.meeting.start_at)}, às {hour(hub.meeting.start_at)}. <a href={hub.meeting.manage}>Remarcar ou cancelar</a></p>{/if}
				<Booking path="{base}/reuniao" onbooked={load} />
			{:else if tabError}
				<p role="alert">{tabError}</p>
				<button class="btn retry" onclick={() => open(tab)}>tentar de novo</button>
			{:else}<p class="meta">carregando…</p>{/if}
		</div>
	{:else if error}<h1 class="title-lg">{error}</h1>{:else}<p class="meta">carregando…</p>{/if}
	<PublicFooter />
</main>

<style>
	.pub {
		--grey: color-mix(in srgb, var(--black) 68%, var(--white));
		max-width: 1000px;
		margin: 0 auto;
		padding: calc(var(--gutter) * 1.5) var(--gutter) calc(var(--gutter) * 3);
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 28px;
	}
	.title-xl {
		font-size: clamp(36px, 8vw, 72px);
		overflow-wrap: anywhere;
	}
	.logo {
		display: block;
		max-width: min(100%, 420px);
		max-height: 110px;
		object-fit: contain;
		object-position: left center;
	}
	nav {
		display: flex;
		overflow-x: auto;
		scrollbar-width: none;
		border-top: var(--rule);
		border-bottom: var(--rule);
		position: sticky;
		top: 0;
		z-index: 5;
		background: var(--white);
	}
	nav button {
		flex: none;
		min-height: 48px;
		padding: 0 14px;
		background: none;
		border: 0;
		cursor: pointer;
	}
	nav button:first-child {
		padding-left: 0;
	}
	nav button.on {
		font-weight: 700;
		text-decoration: underline;
		text-decoration-color: var(--accent);
		text-decoration-thickness: 3px;
		text-underline-offset: 8px;
	}
	.n {
		margin-left: 6px;
		padding: 1px 6px;
		background: var(--accent);
		color: var(--on-accent, #fff);
		font-size: var(--t-sm);
		font-weight: 700;
		display: inline-block;
	}
	.body {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 36px;
		min-height: 40vh;
		align-content: start;
	}
	.wait {
		display: grid;
		gap: 10px;
	}
	.todo {
		display: flex;
		justify-content: space-between;
		gap: 16px;
		min-height: 52px;
		align-items: center;
		padding: 12px 16px;
		border: 0;
		background: var(--accent);
		color: var(--on-accent, #fff);
		font-weight: 700;
		text-align: left;
		cursor: pointer;
	}
	.meet {
		display: grid;
		gap: 6px;
		border-top: var(--rule);
		padding-top: 12px;
	}
	.when {
		font-size: var(--t-lg);
		font-weight: 700;
	}
	.when::first-letter {
		text-transform: uppercase;
	}
	.thanks {
		font-weight: 700;
	}
	.sec {
		font-weight: 700;
	}
	.feed {
		display: grid;
		gap: 10px;
		justify-items: start;
	}
	.ap {
		display: grid;
		gap: 16px;
		border-top: var(--rule);
		padding-top: 14px;
	}
	.ap summary {
		cursor: pointer;
		font-weight: 700;
		min-height: 32px;
	}
	.ap[open] summary {
		margin-bottom: 14px;
	}
	.lead {
		max-width: 62ch;
	}
	.period {
		display: flex;
		gap: 10px;
		align-items: center;
		font-size: var(--t-sm);
	}
	select {
		padding: 10px 8px;
		border: var(--rule);
		background: var(--white);
		border-radius: 0;
	}
	.retry {
		justify-self: start;
	}
</style>
