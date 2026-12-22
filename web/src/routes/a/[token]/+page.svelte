<script lang="ts">
	// Página pública: o cliente aprova os temas do mês ou os posts prontos
	import { page } from '$app/state';
	import { API } from '#lib/api.ts';
	import PublicFooter from '#lib/components/PublicFooter.svelte';
	import Turnstile from '#lib/components/Turnstile.svelte';
	import { applyBrand, brandPalette, type Brand } from '#lib/brand.ts';
	import { formatName } from '#lib/components/ScriptPanel.svelte';
	import IgPreview, { type IgProfile, type PreviewPost } from '#lib/components/IgPreview.svelte';

	type Item = {
		id: string;
		title: string;
		kind: 'tema' | 'post';
		gone?: boolean;
		format?: string;
		pillar?: string;
		notes?: string;
		publish_at?: number | null;
		cover?: string | null;
		caption?: string;
		hashtags?: string;
		images?: { url: string; caption: string }[];
	};
	type Answer = { ok: boolean; note: string };
	type Data = {
		client: string;
		kind: string;
		title: string;
		intro: string;
		closed: boolean;
		responded_at: number | null;
		response: { items: Record<string, Answer>; general?: string } | null;
		items: Item[];
		feed: { profile: IgProfile; handle: string; posts: PreviewPost[] } | null;
		brand: Brand | null;
	};
	const tk = page.params.token!;
	let data = $state<Data | null>(null);
	let error = $state('');
	let answers = $state<Record<string, Answer>>({});
	let general = $state('');
	let website = $state(''); // isca para robôs
	let turnstile = $state('');
	let robot = $state<Turnstile>();
	let sending = $state(false);
	let sentAt = $state<number | null>(null);
	let sendError = $state('');

	fetch(`${API}/public/a/${encodeURIComponent(tk)}`)
		.then(async (r) => {
			const d = await r.json();
			if (!r.ok) throw new Error(d.error ?? 'Link inválido.');
			data = d;
			answers = Object.fromEntries(d.items.filter((i: Item) => !i.gone).map((i: Item) => [i.id, d.response?.items[i.id] ?? { ok: false, note: '' }]));
			general = d.response?.general ?? '';
			sentAt = d.responded_at;
			applyBrand(d.brand);
			document.title = `${d.title} · ${d.client}`;
		})
		.catch((e) => (error = e.message === 'Failed to fetch' ? 'Sem conexão. Tente recarregar.' : e.message));

	const items = $derived(data?.items.filter((i) => !i.gone) ?? []);
	const posts = $derived(items.filter((i) => i.kind === 'post'));
	const temas = $derived(items.filter((i) => i.kind === 'tema'));
	// temas agrupados por linha editorial (em ordem alfabética; os sem linha no fim), numeração contínua
	const temaGroups = $derived.by(() => {
		const map = new Map<string, Item[]>();
		for (const it of temas) {
			const k = (it.pillar ?? '').trim();
			map.set(k, [...(map.get(k) ?? []), it]);
		}
		let n = 0;
		return [...map.entries()]
			.sort(([a], [b]) => (!a ? 1 : !b ? -1 : a.localeCompare(b, 'pt-BR')))
			.map(([name, list]) => ({ name, list: list.map((it) => ({ it, n: n++ })) }));
	});
	const grouped = $derived(temaGroups.some((g) => g.name));
	const okCount = $derived(Object.values(answers).filter((a) => a.ok).length);
	const when = (t: number | null | undefined) =>
		t ? new Date(t * 1000).toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' }) + ', ' + new Date(t * 1000).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : 'sem data';
	const sentText = (t: number) => new Date(t * 1000).toLocaleString('pt-BR', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });

	async function send() {
		sending = true;
		sendError = '';
		try {
			const r = await fetch(`${API}/public/a/${encodeURIComponent(tk)}`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ items: answers, general, website, turnstile })
			});
			const d = await r.json();
			if (!r.ok) throw new Error(d.error ?? 'Não foi possível enviar.');
			sentAt = d.responded_at ?? Math.floor(Date.now() / 1000);
			scrollTo({ top: document.body.scrollHeight, behavior: 'smooth' });
		} catch (e) {
			sendError = (e as Error).message === 'Failed to fetch' ? 'Sem conexão. Tente de novo.' : (e as Error).message;
		} finally {
			sending = false;
			robot?.reset();
		}
	}
</script>

{#snippet item(it: Item, n: number)}
	{@const a = answers[it.id]}
	<li class="item" class:ok={a?.ok} data-f={it.format ?? 'outro'}>
		<div class="ihead">
			<span class="num">{n + 1}</span>
			<b class="ftag">{formatName(it.format ?? 'outro')}</b>
			<span class="meta">{when(it.publish_at)}</span>
		</div>
		<h3 class="title-lg">{it.title}</h3>
		{#if it.kind === 'tema'}
			{#if it.notes}<p class="notes">{it.notes}</p>{/if}
			{#if it.pillar && !grouped}<p class="pillar"><span>linha editorial</span> {it.pillar}</p>{/if}
		{:else}
			{@const media = [...(it.cover ? [{ url: it.cover, caption: 'capa' }] : []), ...(it.images ?? [])]}
			{#if media.length}
				<div class="media">
					{#each media as m, k (k)}
						<a href={m.url} target="_blank" rel="noopener"><img src={m.url} alt={m.caption || `imagem ${k + 1}`} /></a>
					{/each}
				</div>
			{/if}
			{#if it.caption || it.hashtags}
				<div class="caption">
					{#if it.caption}<p>{it.caption}</p>{/if}
					{#if it.hashtags}<p class="tags">{it.hashtags}</p>{/if}
				</div>
			{:else}
				<p class="meta">Legenda ainda não escrita.</p>
			{/if}
		{/if}
		{#if a}
			<label class="okbox">
				<input type="checkbox" bind:checked={a.ok} disabled={data?.closed} />
				<span>{a.ok ? 'aprovado' : 'aprovar'}</span>
			</label>
			<textarea class="field" rows="2" placeholder="sugerir ajuste (opcional)" bind:value={a.note} disabled={data?.closed}></textarea>
		{/if}
	</li>
{/snippet}

<main class="pub">
	{#if data}
		<header>
			{#if data.brand?.logo}<img class="logo" src={data.brand.logo} alt={data.client} />{/if}
			<p class="meta">{data.client}, aprovação</p>
			<h1 class="title-xl">{data.title}</h1>
			<p class="lead">
				{#if data.intro}{data.intro}{:else}Marque “aprovado” no que pode seguir e escreva embaixo de cada item o que quer mudar. No fim, toque em “enviar”.{/if}
			</p>
			{#if data.closed}<p class="closed">Esta aprovação foi encerrada. Você ainda pode ver, mas não enviar de novo.</p>{/if}
		</header>

		{#if data.feed}
			<section class="feed">
				<h2 class="label">como o feed vai ficar</h2>
				<IgPreview
					profile={data.feed.profile}
					handle={data.feed.handle}
					posts={data.feed.posts}
					palette={data.brand ? brandPalette([data.brand.accent, data.brand.section, data.brand.question, data.brand.text, data.brand.bg]) : null}
				/>
			</section>
		{/if}

		{#if posts.length}
			<section class="group">
				<h2 class="gtitle">Posts prontos <span class="meta">{posts.length}</span></h2>
				<p class="desc">Capa, imagens e legenda de cada post. Aprove para publicar ou peça ajuste.</p>
				<ol class="items">
					{#each posts as it, n (it.id)}{@render item(it, n)}{/each}
				</ol>
			</section>
		{/if}
		{#if temas.length}
			<section class="group">
				<h2 class="gtitle">Temas <span class="meta">{temas.length}</span></h2>
				<p class="desc">Ideias para os próximos conteúdos. Aprove as que podem virar roteiro ou sugira mudanças.</p>
				{#each temaGroups as g (g.name)}
					{#if grouped}<h3 class="pgroup">{g.name || 'sem linha editorial'} <span class="meta">{g.list.length}</span></h3>{/if}
					<ol class="items">
						{#each g.list as { it, n } (it.id)}{@render item(it, n)}{/each}
					</ol>
				{/each}
			</section>
		{/if}

		{#if !data.closed}
			<section class="end">
				<label class="label" for="general">comentário geral (opcional)</label>
				<textarea id="general" class="field" rows="3" bind:value={general}></textarea>
				<input class="hp" tabindex="-1" autocomplete="off" aria-hidden="true" bind:value={website} />
				<Turnstile bind:this={robot} bind:token={turnstile} />
				<div class="send">
					<span class="meta">{okCount} de {items.length} aprovados</span>
					{#if okCount < items.length}<button class="link" onclick={() => Object.values(answers).forEach((x) => (x.ok = true))}>aprovar todos</button>{/if}
					<button class="btn go" disabled={sending} onclick={send}>{sending ? 'enviando…' : sentAt ? 'enviar de novo' : 'enviar'}</button>
				</div>
				{#if sendError}<p class="err">{sendError}</p>{/if}
				{#if sentAt}<p class="thanks">Recebido em {sentText(sentAt)}. Obrigado! Se mudar de ideia, é só alterar e enviar de novo.</p>{/if}
			</section>
		{/if}
	{:else if error}<h1 class="title-lg">{error}</h1>{:else}<p class="meta">carregando…</p>{/if}
	<PublicFooter />
</main>

<style>
	.pub {
		max-width: 900px;
		margin: 0 auto;
		padding: calc(var(--gutter) * 2) var(--gutter) calc(var(--gutter) * 3);
		display: grid;
		gap: 36px;
	}
	header {
		display: grid;
		gap: 12px;
		border-bottom: var(--rule);
		padding-bottom: 18px;
	}
	.title-xl {
		font-size: clamp(38px, 9vw, 88px);
		overflow-wrap: anywhere;
	}
	.lead {
		max-width: 62ch;
	}
	.logo {
		display: block;
		max-width: 100%;
		max-height: 140px;
		object-fit: contain;
		object-position: left center;
	}
	.closed {
		color: var(--accent);
		font-weight: 700;
	}
	.feed {
		display: grid;
		gap: 10px;
		justify-items: start;
	}
	.group {
		display: grid;
		gap: 10px;
	}
	.gtitle {
		font-size: var(--t-lg);
		font-weight: 900;
		border-bottom: var(--rule);
		padding-bottom: 6px;
	}
	.pgroup {
		margin-top: 18px;
		font-size: var(--t-md);
		font-weight: 900;
		text-transform: uppercase;
		letter-spacing: 0.04em;
	}
	.items {
		margin-top: 8px;
		list-style: none;
		margin: 0;
		padding: 0;
		display: grid;
		gap: 22px;
	}
	.item {
		display: grid;
		gap: 12px;
		background: var(--q-bg, transparent);
		color: var(--q-text, inherit);
		padding: var(--q-pad, 0) var(--q-pad, 0) var(--q-pad, 18px);
		border-top: var(--rule);
		padding-top: 14px;
		border-bottom: var(--rule-soft);
	}
	.ihead {
		display: flex;
		gap: 12px;
		align-items: baseline;
		flex-wrap: wrap;
	}
	.num {
		font-weight: 900;
		font-variant-numeric: tabular-nums;
	}
	.title-lg {
		font-size: var(--t-lg);
		font-weight: 700;
		line-height: 1.1;
	}
	.notes {
		white-space: pre-wrap;
		max-width: 62ch;
	}
	.media {
		display: flex;
		gap: 8px;
		overflow-x: auto;
		scroll-snap-type: x mandatory;
		padding-bottom: 4px;
	}
	.media a {
		flex: none;
		scroll-snap-align: start;
	}
	.media img {
		height: 260px;
		max-width: 80vw;
		object-fit: contain;
		background: var(--code-bg);
		display: block;
	}
	.caption {
		display: grid;
		gap: 8px;
		max-width: 62ch;
	}
	/* textos de apoio: 13px (o .meta geral é 11px); descrições e linha editorial no tamanho do texto */
	.meta {
		font-size: var(--t-sm);
	}
	.desc {
		color: var(--grey);
		max-width: 62ch;
	}
	.pillar {
		margin: 0;
	}
	.pillar span {
		color: var(--grey);
		margin-right: 4px;
	}
	.caption p {
		white-space: pre-wrap;
		margin: 0;
	}
	.tags {
		color: var(--grey);
	}
	.okbox {
		display: inline-flex;
		align-items: center;
		gap: 10px;
		justify-self: start;
		border: var(--rule);
		padding: 8px 14px;
		cursor: pointer;
		font-weight: 700;
		user-select: none;
	}
	.okbox input {
		width: 20px;
		height: 20px;
		accent-color: var(--accent);
		margin: 0;
	}
	.item.ok .okbox {
		background: var(--accent);
		border-color: var(--accent);
		color: var(--on-accent, #fff);
	}
	.item.ok .okbox input {
		accent-color: var(--on-accent, #fff);
	}
	textarea {
		resize: vertical;
	}
	.end {
		display: grid;
		gap: 10px;
	}
	.hp {
		position: absolute;
		left: -9999px;
		width: 1px;
		height: 1px;
		opacity: 0;
	}
	.send {
		display: flex;
		gap: 16px;
		align-items: center;
		justify-content: flex-end;
		flex-wrap: wrap;
		position: sticky;
		bottom: 0;
		background: var(--white);
		padding: 12px 0;
		border-top: var(--rule);
	}
	.link {
		background: none;
		border: 0;
		padding: 0;
		cursor: pointer;
		text-decoration: underline;
		text-underline-offset: 3px;
		color: var(--black);
	}
	.go {
		background: var(--accent);
		border-color: var(--accent);
		color: var(--on-accent, #fff);
		padding: 10px 26px;
		font-weight: 700;
	}
	.err {
		color: var(--accent);
	}
	.thanks {
		font-weight: 700;
	}
</style>
