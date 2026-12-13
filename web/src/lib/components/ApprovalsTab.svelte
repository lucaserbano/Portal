<script lang="ts" module>
	export type ApTheme = {
		id: string;
		title: string;
		format: string;
		status: string;
		publish_at: number | null;
		cover: string | null;
		client_ok: number | null;
		client_note: string;
		client_kind?: string | null;
	};
</script>

<script lang="ts">
	import { api } from '#lib/api.ts';
	import { fmtShort } from '#lib/model.ts';
	import { formatColor, formatName, statusName } from '#lib/components/ScriptPanel.svelte';

	type Answer = { ok: boolean; note: string };
	type Approval = {
		id: string;
		kind: string;
		title: string;
		intro: string;
		url: string;
		created_at: number;
		responded_at: number | null;
		closed_at: number | null;
		count: number;
		approved: number;
		notes: number;
		items: { id: string; title: string; kind: 'tema' | 'post' }[];
		response: { items: Record<string, Answer>; general?: string } | null;
	};

	let {
		cid,
		themes,
		scripted,
		onsay = () => {}
	}: {
		cid: string;
		themes: ApTheme[];
		/** ids dos temas que já têm roteiro (viram "post pronto") */
		scripted: string[];
		onsay?: (m: string) => void;
	} = $props();

	let list = $state<Approval[] | null>(null);
	let emailReady = $state(true);
	let open = $state<string | null>(null);
	let confirmDel = $state<string | null>(null);
	async function load() {
		const d = await api<{ approvals: Approval[]; email_ready: boolean }>(`/clients/${cid}/approvals`);
		list = d.approvals;
		emailReady = d.email_ready;
	}
	load();

	// ---------- novo pedido: tudo o que ainda não foi publicado, sem separar por mês ----------
	let intro = $state('');
	let customTitle = $state('');
	let picked = $state<string[]>([]);
	let q = $state('');
	let onlyPending = $state(false);
	let creating = $state(false);
	let created = $state<string | null>(null);
	const ORDER = ['design', 'roteirizado', 'aprovado', 'ideia'];

	const has = $derived(new Set(scripted));
	const live = (t: ApTheme) => t.status !== 'descartado' && t.status !== 'postado';
	// pendente: o cliente ainda não aprovou nesta fase (tema sem roteiro → aprovação do tema; com roteiro → do post)
	const pending = (t: ApTheme) => !(t.client_ok === 1 && (has.has(t.id) ? t.client_kind === 'posts' : true));
	const match = (t: ApTheme) => (!q.trim() || t.title.toLowerCase().includes(q.trim().toLowerCase())) && (!onlyPending || pending(t));
	// com data primeiro (pela data), depois sem data (pelo andamento)
	const sorted = (ts: ApTheme[]) =>
		[...ts].sort((a, b) => (a.publish_at ?? 9e12) - (b.publish_at ?? 9e12) || ORDER.indexOf(a.status) - ORDER.indexOf(b.status));
	const posts = $derived(sorted(themes.filter((t) => live(t) && has.has(t.id) && match(t))));
	const temas = $derived(sorted(themes.filter((t) => live(t) && !has.has(t.id) && match(t))));
	const toggle = (id: string) => (picked = picked.includes(id) ? picked.filter((x) => x !== id) : [...picked, id]);
	const allOn = (ts: ApTheme[]) => ts.length > 0 && ts.every((t) => picked.includes(t.id));
	const setAll = (ts: ApTheme[], on: boolean) => {
		const ids = new Set(ts.map((t) => t.id));
		picked = on ? [...new Set([...picked, ...ids])] : picked.filter((id) => !ids.has(id));
	};
	const pickedPosts = $derived(picked.filter((id) => has.has(id)).length);

	async function create() {
		creating = true;
		try {
			const r = await api<{ url: string }>(`/clients/${cid}/approvals`, {
				method: 'POST',
				body: JSON.stringify({ title: customTitle.trim(), intro, theme_ids: picked })
			});
			created = r.url;
			customTitle = '';
			intro = '';
			picked = [];
			await load();
		} catch (e) {
			onsay((e as Error).message);
		} finally {
			creating = false;
		}
	}
	async function copy(url: string) {
		await navigator.clipboard.writeText(url);
		onsay('link copiado');
	}
	async function setClosed(a: Approval, closed: boolean) {
		await api(`/approvals/${a.id}`, { method: 'PATCH', body: JSON.stringify({ closed }) });
		a.closed_at = closed ? Math.floor(Date.now() / 1000) : null;
	}
	async function del(a: Approval) {
		if (confirmDel !== a.id) {
			confirmDel = a.id;
			setTimeout(() => (confirmDel = null), 3000);
			return;
		}
		await api(`/approvals/${a.id}`, { method: 'DELETE' });
		list = list?.filter((x) => x.id !== a.id) ?? null;
	}
	const titleOf = (a: Approval, id: string) => themes.find((t) => t.id === id)?.title ?? a.items.find((x) => x.id === id)?.title ?? '';
</script>

{#snippet pick(t: ApTheme)}
	<li>
		<label class="cand" style:--fc={formatColor(t.format)}>
			<input type="checkbox" checked={picked.includes(t.id)} onchange={() => toggle(t.id)} />
			{#if has.has(t.id)}
				{#if t.cover}<img src={t.cover} alt="" />{:else}<i class="nocover" title="sem capa"></i>{/if}
			{/if}
			<span class="tt"
				>{t.title}
				{#if !pending(t)}<b class="cok">✓ cliente</b>{:else if t.client_note}<b class="cadj">ajuste pedido</b>{/if}</span
			>
			<span class="meta"><b class="fname">{formatName(t.format)}</b> {t.publish_at ? fmtShort(t.publish_at) : 'sem data'}, {statusName(t.status)}</span>
		</label>
	</li>
{/snippet}

<div class="ap">
	<section class="new box">
		<h2 class="label">pedir aprovação ao cliente</h2>
		<p class="meta">
			Escolha o que o cliente vai ver, de qualquer mês. Temas sem roteiro: ele aprova a ideia antes de você escrever (os aprovados passam para “aprovado”). Temas com roteiro: ele vê o post pronto (capa, imagens e legenda) e a prévia do feed.
		</p>
		<input class="field" placeholder="título (opcional)" bind:value={customTitle} aria-label="Título da página" />
		<textarea class="field" rows="2" placeholder="mensagem para o cliente (opcional)" bind:value={intro}></textarea>
		<div class="row">
			<input class="field grow" placeholder="buscar" bind:value={q} />
			<label class="meta opt"><input type="checkbox" bind:checked={onlyPending} /> só o que o cliente ainda não aprovou</label>
		</div>

		<div class="grp">
			<h3 class="label">roteiros prontos: aprovar a postagem <span class="meta">{posts.length}</span></h3>
			{#if posts.length}<button class="link" onclick={() => setAll(posts, !allOn(posts))}>{allOn(posts) ? 'desmarcar todos' : 'marcar todos'}</button>{/if}
		</div>
		<ul class="cands">
			{#each posts as t (t.id)}{@render pick(t)}{:else}<li class="meta">Nenhum tema com roteiro ainda não publicado.</li>{/each}
		</ul>

		<div class="grp">
			<h3 class="label">temas: aprovar antes do roteiro <span class="meta">{temas.length}</span></h3>
			{#if temas.length}<button class="link" onclick={() => setAll(temas, !allOn(temas))}>{allOn(temas) ? 'desmarcar todos' : 'marcar todos'}</button>{/if}
		</div>
		<ul class="cands">
			{#each temas.slice(0, 200) as t (t.id)}{@render pick(t)}{:else}<li class="meta">Nenhum tema sem roteiro.</li>{/each}
			{#if temas.length > 200}<li class="meta">+{temas.length - 200}: use a busca</li>{/if}
		</ul>

		<div class="row">
			<button class="btn dark" disabled={!picked.length || creating} onclick={create}>{creating ? 'gerando…' : `gerar link (${picked.length}: ${pickedPosts} ${pickedPosts === 1 ? 'post' : 'posts'}, ${picked.length - pickedPosts} ${picked.length - pickedPosts === 1 ? 'tema' : 'temas'})`}</button>
			{#if created}
				<button class="link" onclick={() => copy(created!)}>copiar link</button>
				<a class="link" href={created} target="_blank" rel="noopener">ver como o cliente ↗</a>
			{/if}
		</div>
		{#if !emailReady}<p class="meta">O aviso por e-mail não está configurado: as respostas aparecem só aqui.</p>{/if}
	</section>

	<section>
		<h2 class="label">pedidos enviados</h2>
		{#if list === null}
			<p class="meta">carregando…</p>
		{:else}
			<ul class="sent">
				{#each list as a (a.id)}
					<li class:closed={!!a.closed_at}>
						<div class="shead">
							<button class="stitle" onclick={() => (open = open === a.id ? null : a.id)}>
								<span class="tt">{a.title}</span>
								<span class="meta">
									{a.items.filter((x) => x.kind === 'post').length} posts, {a.items.filter((x) => x.kind === 'tema').length} temas, criado {fmtShort(a.created_at)}
								</span>
							</button>
							<span class="state" class:done={!!a.responded_at}>
								{#if a.responded_at}
									{a.approved}/{a.count} aprovados{a.notes ? `, ${a.notes} ${a.notes === 1 ? 'ajuste' : 'ajustes'}` : ''}
								{:else}aguardando{/if}
							</span>
						</div>
						<div class="sact">
							<button class="link" onclick={() => copy(a.url)}>copiar link</button>
							<a class="link" href={a.url} target="_blank" rel="noopener">abrir ↗</a>
							<button class="link" onclick={() => setClosed(a, !a.closed_at)}>{a.closed_at ? 'reabrir' : 'encerrar'}</button>
							<button class="link danger" onclick={() => del(a)}>{confirmDel === a.id ? 'confirmar' : 'apagar'}</button>
							{#if a.responded_at}<span class="meta">respondido {fmtShort(a.responded_at)}</span>{/if}
							{#if a.closed_at}<span class="meta">encerrado: o cliente só vê</span>{/if}
						</div>
						{#if open === a.id}
							<ol class="answers">
								{#each a.items as it (it.id)}
									{@const r = a.response?.items[it.id]}
									<li class:ok={r?.ok}>
										<span class="sig">{r ? (r.ok ? '✓' : '×') : '·'}</span>
										<span>
											<span class="kind">{it.kind}</span> {titleOf(a, it.id)}
											{#if r?.note?.trim()}<span class="note">ajuste: {r.note}</span>{/if}
										</span>
									</li>
								{/each}
							</ol>
							{#if a.response?.general?.trim()}<p class="general"><span class="label">comentário geral</span>{a.response.general}</p>{/if}
							{#if !a.responded_at}<p class="meta">Sem resposta ainda.</p>{/if}
						{/if}
					</li>
				{:else}
					<li class="meta">Nenhum pedido ainda.</li>
				{/each}
			</ul>
		{/if}
	</section>
</div>

<style>
	.ap {
		display: grid;
		gap: 28px;
		max-width: 860px;
	}
	.new {
		display: grid;
		gap: 10px;
		padding: 14px;
	}
	.row {
		display: flex;
		gap: 12px;
		align-items: center;
		flex-wrap: wrap;
	}
	textarea {
		resize: vertical;
		font-size: var(--t-sm);
	}
	.cands {
		list-style: none;
		margin: 0;
		padding: 0;
		border-top: var(--rule-soft);
		max-height: 420px;
		overflow: auto;
	}
	.cand {
		display: grid;
		grid-template-columns: auto auto 1fr auto;
		gap: 10px;
		align-items: center;
		padding: 7px 0 7px 8px;
		border-bottom: var(--rule-soft);
		border-left: 3px solid var(--fc);
		cursor: pointer;
		font-size: var(--t-sm);
	}
	.cand img,
	.nocover {
		width: 30px;
		aspect-ratio: 3 / 4;
		object-fit: cover;
		display: block;
	}
	.nocover {
		border: 1px dashed var(--grey);
	}
	.cand:not(:has(img, .nocover)) {
		grid-template-columns: auto 1fr auto;
	}
	.fname {
		color: var(--fc);
		font-weight: 600;
	}
	.btn.dark {
		background: var(--black);
		border-color: var(--black);
		color: var(--white);
	}
	.link {
		background: none;
		border: 0;
		padding: 0;
		font-size: var(--t-sm);
		cursor: pointer;
		text-decoration: underline;
		text-underline-offset: 3px;
		color: var(--black);
	}
	.grp {
		display: flex;
		justify-content: space-between;
		align-items: baseline;
		margin-top: 8px;
	}
	.grow {
		flex: 1;
		min-width: 180px;
	}
	.opt {
		display: flex;
		gap: 6px;
		align-items: center;
	}
	.cok {
		color: var(--accent);
		font-size: var(--t-xs);
		margin-left: 6px;
	}
	.cadj {
		background: var(--accent);
		color: #fff;
		font-size: var(--t-xs);
		padding: 0 4px;
		margin-left: 6px;
	}
	.kind {
		font-size: var(--t-xs);
		color: var(--grey);
		text-transform: uppercase;
		letter-spacing: 0.04em;
	}
	.link.danger:hover {
		color: var(--accent);
	}
	.sent {
		list-style: none;
		margin: 8px 0 0;
		padding: 0;
		border-top: var(--rule);
	}
	.sent > li {
		border-bottom: var(--rule-soft);
		padding: 10px 0;
		display: grid;
		gap: 6px;
	}
	.sent > li.closed .tt {
		color: var(--grey);
	}
	.shead {
		display: flex;
		justify-content: space-between;
		gap: 10px;
		align-items: baseline;
	}
	.stitle {
		display: grid;
		gap: 2px;
		background: none;
		border: 0;
		padding: 0;
		text-align: left;
		cursor: pointer;
		color: var(--black);
	}
	.stitle .tt {
		font-size: var(--t-md);
	}
	.state {
		font-size: var(--t-sm);
		color: var(--grey);
		white-space: nowrap;
	}
	.state.done {
		color: var(--black);
		font-weight: 700;
	}
	.sact {
		display: flex;
		gap: 14px;
		flex-wrap: wrap;
		align-items: baseline;
	}
	.answers {
		list-style: none;
		margin: 4px 0 0;
		padding: 0;
		display: grid;
		gap: 6px;
		font-size: var(--t-sm);
	}
	.answers li {
		display: grid;
		grid-template-columns: 18px 1fr;
		gap: 6px;
	}
	.sig {
		color: var(--grey);
	}
	.answers li.ok .sig {
		color: var(--accent);
		font-weight: 700;
	}
	.note {
		display: block;
		color: var(--accent);
	}
	.general {
		display: grid;
		gap: 2px;
		font-size: var(--t-sm);
		white-space: pre-wrap;
	}
	@media (max-width: 600px) {
		.cand {
			grid-template-columns: auto auto 1fr;
		}
		.cand .meta {
			grid-column: 2 / -1;
		}
		.shead {
			flex-direction: column;
		}
	}
</style>
