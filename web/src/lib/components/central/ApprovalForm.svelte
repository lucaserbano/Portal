<script lang="ts" module>
	export type ApprovalItem = {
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
		script?: string;
		images?: { url: string; caption: string }[];
	};
	type Answer = { ok: boolean; note: string };
	export type Approval = {
		title: string;
		intro: string;
		closed: boolean;
		responded_at: number | null;
		response: { items: Record<string, Answer>; general?: string } | null;
		items: ApprovalItem[];
	};
</script>

<script lang="ts">
	// Itens para o cliente aprovar e o envio da resposta: usado no link /a e na central (/c)
	import { untrack } from 'svelte';
	import Markdown from '#lib/components/Markdown.svelte';
	import Turnstile from '#lib/components/Turnstile.svelte';
	import { formatName } from '#lib/components/ScriptPanel.svelte';
	import { pub } from '#lib/pub.ts';

	let { data, path, onsent = () => {} }: { data: Approval; /** para onde a resposta vai, depois de /public */ path: string; onsent?: () => void } = $props();
	type Item = ApprovalItem;
	const uid = $props.id();
	const start = untrack(() => data);
	let answers = $state<Record<string, Answer>>(Object.fromEntries(start.items.filter((i) => !i.gone).map((i) => [i.id, start.response?.items[i.id] ?? { ok: false, note: '' }])));
	let general = $state(start.response?.general ?? '');
	let website = $state(''); // isca para robôs
	let turnstile = $state('');
	let robot = $state<Turnstile>();
	let sending = $state(false);
	let sentAt = $state<number | null>(start.responded_at);
	let sendError = $state('');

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
			const d = await pub<{ responded_at?: number }>(path, { body: { items: answers, general, website, turnstile } });
			sentAt = d.responded_at ?? Math.floor(Date.now() / 1000);
			onsent();
		} catch (e) {
			sendError = (e as Error).message;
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
			{#if it.script}
				<details class="script">
					<summary>ler o roteiro</summary>
					<Markdown text={it.script} />
				</details>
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

<div class="approval">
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
			<label class="label" for="g-{uid}">comentário geral (opcional)</label>
			<textarea id="g-{uid}" class="field" rows="3" bind:value={general}></textarea>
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
</div>

<style>
	.approval {
		display: grid;
		gap: 36px;
	}
	.script {
		border: var(--rule-soft);
		padding: 10px 14px;
	}
	.script summary {
		cursor: pointer;
		font-weight: 700;
	}
	.script[open] summary {
		margin-bottom: 12px;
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
