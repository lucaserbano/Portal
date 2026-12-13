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
	};
</script>

<script lang="ts">
	import { api } from '#lib/api.ts';
	import { fmtShort } from '#lib/model.ts';
	import { formatColor, formatName, statusName } from '#lib/components/ScriptPanel.svelte';

	type Answer = { ok: boolean; note: string };
	type Approval = {
		id: string;
		kind: 'temas' | 'posts';
		title: string;
		intro: string;
		url: string;
		created_at: number;
		responded_at: number | null;
		closed_at: number | null;
		count: number;
		approved: number;
		notes: number;
		items: { id: string; title: string }[];
		response: { items: Record<string, Answer>; general?: string } | null;
	};

	let { cid, themes, onsay = () => {}, onchange = () => {} }: { cid: string; themes: ApTheme[]; onsay?: (m: string) => void; onchange?: () => void } = $props();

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

	// ---------- novo pedido ----------
	const pad = (n: number) => String(n).padStart(2, '0');
	const nx = new Date(new Date().getFullYear(), new Date().getMonth() + 1, 1);
	let kind = $state<'temas' | 'posts'>('temas');
	let month = $state(`${nx.getFullYear()}-${pad(nx.getMonth() + 1)}`);
	let intro = $state('');
	let customTitle = $state('');
	let picked = $state<string[]>([]);
	let showIdeas = $state(false);
	let q = $state('');
	let creating = $state(false);
	let created = $state<string | null>(null);

	const monthName = $derived.by(() => {
		const [y, m] = month.split('-').map(Number);
		return y && m ? new Date(y, m - 1, 1).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' }) : '';
	});
	const autoTitle = $derived(`${kind === 'posts' ? 'Posts' : 'Temas'} de ${monthName}`);
	const inMonth = (t: ApTheme) => {
		if (!t.publish_at) return false;
		const d = new Date(t.publish_at * 1000);
		return `${d.getFullYear()}-${pad(d.getMonth() + 1)}` === month;
	};
	const live = (t: ApTheme) => t.status !== 'descartado' && t.status !== 'postado';
	const dated = $derived(themes.filter((t) => live(t) && inMonth(t)).sort((a, b) => a.publish_at! - b.publish_at!));
	// temas: também as ideias ainda sem data
	const ideas = $derived(
		kind === 'temas' ? themes.filter((t) => live(t) && !t.publish_at && (!q.trim() || t.title.toLowerCase().includes(q.trim().toLowerCase()))) : []
	);
	// ao trocar o tipo ou o mês, já marca tudo o que tem data no mês
	$effect(() => {
		picked = dated.map((t) => t.id);
	});
	const toggle = (id: string) => (picked = picked.includes(id) ? picked.filter((x) => x !== id) : [...picked, id]);

	async function create() {
		creating = true;
		try {
			const r = await api<{ url: string }>(`/clients/${cid}/approvals`, {
				method: 'POST',
				body: JSON.stringify({ kind, title: customTitle.trim() || autoTitle, intro, theme_ids: picked })
			});
			created = r.url;
			customTitle = '';
			intro = '';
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
			{#if kind === 'posts'}
				{#if t.cover}<img src={t.cover} alt="" />{:else}<i class="nocover" title="sem capa"></i>{/if}
			{/if}
			<span class="tt">{t.title}</span>
			<span class="meta"><b class="fname">{formatName(t.format)}</b> {t.publish_at ? fmtShort(t.publish_at) : 'sem data'}, {statusName(t.status)}</span>
		</label>
	</li>
{/snippet}

<div class="ap">
	<section class="new box">
		<h2 class="label">pedir aprovação ao cliente</h2>
		<div class="row">
			<span class="seg">
				<button class:on={kind === 'temas'} onclick={() => (kind = 'temas')}>temas</button>
				<button class:on={kind === 'posts'} onclick={() => (kind = 'posts')}>posts prontos</button>
			</span>
			<label class="meta mon">mês <input type="month" class="field" bind:value={month} /></label>
		</div>
		<p class="meta">
			{kind === 'temas'
				? 'O cliente vê cada tema com a ideia, marca os aprovados e sugere ajustes. Os aprovados passam para “aprovado”.'
				: 'O cliente vê cada post com a capa, as imagens do roteiro e a legenda, além da prévia do feed, e aprova ou pede ajuste.'}
		</p>
		<input class="field" placeholder={autoTitle} bind:value={customTitle} aria-label="Título da página" />
		<textarea class="field" rows="2" placeholder="mensagem para o cliente (opcional)" bind:value={intro}></textarea>

		<ul class="cands">
			{#each dated as t (t.id)}{@render pick(t)}{:else}<li class="meta">Nada com data em {monthName}. {kind === 'temas' ? 'Escolha entre as ideias abaixo ou dê datas no calendário.' : 'Dê datas aos posts no calendário.'}</li>{/each}
		</ul>
		{#if kind === 'temas'}
			<button class="link" onclick={() => (showIdeas = !showIdeas)}>{showIdeas ? 'esconder' : 'incluir'} temas sem data</button>
			{#if showIdeas}
				<input class="field" placeholder="buscar tema" bind:value={q} />
				<ul class="cands">
					{#each ideas.slice(0, 100) as t (t.id)}{@render pick(t)}{/each}
				</ul>
			{/if}
		{/if}
		<div class="row">
			<button class="btn dark" disabled={!picked.length || creating} onclick={create}>{creating ? 'gerando…' : `gerar link (${picked.length})`}</button>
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
									{a.kind === 'posts' ? 'posts' : 'temas'}, {a.count} {a.count === 1 ? 'item' : 'itens'}, criado {fmtShort(a.created_at)}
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
											{titleOf(a, it.id)}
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
	.seg {
		display: flex;
	}
	.seg button {
		border: var(--rule);
		margin-left: -1px;
		background: var(--white);
		padding: 6px 12px;
		font-size: var(--t-sm);
		cursor: pointer;
	}
	.seg button.on {
		background: var(--black);
		color: var(--white);
	}
	.mon {
		display: flex;
		gap: 8px;
		align-items: center;
	}
	.mon .field {
		width: auto;
		padding: 4px 0;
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
	.new > .link {
		justify-self: start;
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
