<script lang="ts">
	// Montar o orçamento, com a prévia do que a pessoa vai ver ao lado
	import { page } from '$app/state';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { api } from '#lib/api.ts';
	import ProposalDoc, { type Proposal } from '#lib/components/ars/ProposalDoc.svelte';
	import { money, parseMoney } from '#lib/money.ts';

	type Item = { title: string; detail: string; cents: number };
	type P = {
		client_id: string | null; client: string | null; contact_name: string; contact_email: string; contact_phone: string; title: string; intro: string;
		items: Item[]; discount_cents: number; deadline_days: number | null; valid_until: string | null; notes: string;
		status: 'rascunho' | 'enviado' | 'aceito' | 'recusado'; accepted_at: number | null; accepted_name: string; url: string;
	};
	const id = page.params.id!;
	let p = $state<P | null>(null);
	let contract = $state<{ id: string; status: string } | null>(null);
	let preview = $state<Proposal | null>(null);
	let error = $state('');
	let msg = $state('');
	let confirming = $state(false);
	type Full = { proposal: P; contract: typeof contract; preview: Proposal };
	const read = () => api<Full>(`/proposals/${id}`);
	const load = () =>
		read().then((d) => {
			p = d.proposal;
			blankRow();
			contract = d.contract;
			preview = d.preview;
		});
	/** Linha em branco no fim para escrever o próximo item */
	function blankRow() {
		if (p && p.status !== 'aceito' && p.items.at(-1)?.title !== '') p.items.push({ title: '', detail: '', cents: 0 });
	}
	load().catch((e) => (error = e.message));

	const locked = $derived(p?.status === 'aceito');
	// uma gravação por vez, na ordem
	let queue: Promise<unknown> = Promise.resolve();
	function save(b: Partial<P>, ok = 'salvo') {
		const body = JSON.stringify(b);
		if (p && !b.items) Object.assign(p, b);
		queue = queue.then(async () => {
			try {
				await api(`/proposals/${id}`, { method: 'PATCH', body });
				[msg, error] = [ok, ''];
				if (b.status) return await load();
				// só a prévia volta do servidor: os campos ficam como estão, porque a pessoa pode estar digitando
				preview = (await read()).preview;
			} catch (e) {
				[msg, error] = ['', (e as Error).message];
				await load().catch(() => {});
			}
		});
	}
	function saveItems() {
		if (!p) return;
		save({ items: p.items.filter((i) => i.title.trim()) });
		blankRow();
	}
	/** Título vazio não vale: volta o que estava */
	const saveTitle = (el: HTMLInputElement) => (el.value.trim() ? save({ title: el.value.trim() }) : (el.value = p!.title));
	/** Lê o valor escrito. Vazio = zero; inválido = avisa e volta o que estava */
	function readMoney(el: HTMLInputElement, before: number) {
		const c = el.value.trim() ? parseMoney(el.value) : 0;
		if (c === null) [msg, error] = ['', 'valor inválido: ex. 1.500,00'];
		el.value = (c ?? before) ? money(c ?? before) : '';
		return c;
	}
	function setCents(i: Item, el: HTMLInputElement) {
		const c = readMoney(el, i.cents);
		if (c === null) return;
		i.cents = c;
		saveItems();
	}
	function setDiscount(el: HTMLInputElement) {
		const c = readMoney(el, p!.discount_cents);
		if (c !== null) save({ discount_cents: c });
	}
	async function makeContract() {
		try {
			const k = await api<{ id: string }>(`/proposals/${id}/contract`, { method: 'POST' });
			goto(resolve('/contratos/[id]', { id: k.id }));
		} catch (e) {
			error = (e as Error).message;
		}
	}
	async function copy() {
		await navigator.clipboard.writeText(p!.url);
		msg = 'link copiado';
	}
	async function del() {
		if (!confirming) {
			confirming = true;
			setTimeout(() => (confirming = false), 4000);
			return;
		}
		await api(`/proposals/${id}`, { method: 'DELETE' }).then(() => goto(resolve('/orcamentos'))).catch((e) => (error = e.message));
	}
</script>

{#if p && preview}
	<div class="cols">
		<section class="edit noprint">
			<p class="sm"><a href={resolve('/orcamentos')}>← orçamentos</a></p>
			<h1 class="title-lg">{p.client ?? (p.contact_name || 'sem nome')}</h1>

			<div class="box state">
				{#if p.status === 'rascunho'}
					<p><b>Rascunho.</b> O link só abre depois que você enviar.</p>
					<button class="btn primary" onclick={() => save({ status: 'enviado' }, 'link aberto')}>abrir o link para o cliente</button>
				{:else if p.status === 'enviado'}
					<p><b>{preview.state === 'vencido' ? 'Vencido.' : 'Enviado.'}</b> {preview.state === 'vencido' ? 'Mude a validade para reabrir o aceite.' : 'Mande o link; o aceite chega por e-mail.'}</p>
					<p class="url sm">{p.url}</p>
					<div class="row">
						<button class="btn primary" onclick={copy}>copiar link</button>
						<a class="btn" href={p.url} target="_blank" rel="noopener">ver como o cliente ↗</a>
					</div>
					<div class="row">
						<button class="link" onclick={() => save({ status: 'aceito' })}>aceitou por fora</button>
						<button class="link" onclick={() => save({ status: 'recusado' })}>recusou</button>
						<button class="link" onclick={() => save({ status: 'rascunho' })}>voltar a rascunho</button>
					</div>
				{:else if p.status === 'aceito'}
					<p><b>Aceito</b>{p.accepted_name ? ` por ${p.accepted_name}` : ''}{p.accepted_at ? ` em ${new Date(p.accepted_at * 1000).toLocaleDateString('pt-BR')}` : ''}. O conteúdo não muda mais.</p>
					{#if contract}<a class="btn primary" href={resolve('/contratos/[id]', { id: contract.id })}>abrir o contrato</a>
					{:else}
						<button class="btn primary" onclick={makeContract}>gerar contrato</button>
						{#if !p.client_id}<p class="sm">{p.contact_name || p.accepted_name} passa a ser cliente.</p>{/if}
						<button class="link" onclick={() => save({ status: 'enviado' })}>desfazer o aceite</button>
					{/if}
				{:else}
					<p><b>Recusado.</b></p>
					<button class="link" onclick={() => save({ status: 'enviado' })}>reabrir</button>
				{/if}
				<p class="sm" role="status" class:err={!!error}>{error || msg}</p>
			</div>

			<fieldset disabled={locked}>
				<label>título<input class="field" value={p.title} onchange={(e) => saveTitle(e.currentTarget)} /></label>
				{#if !p.client_id}<label>para quem<input class="field" value={p.contact_name} onchange={(e) => save({ contact_name: e.currentTarget.value })} /></label>{/if}
				<label>abertura (opcional)<textarea class="field" rows="3" value={p.intro} onchange={(e) => save({ intro: e.currentTarget.value })}></textarea></label>
				<div class="items">
					<span>o que está incluído</span>
					{#each p.items as i, k (k)}
						<div class="item">
							<input class="field" placeholder="+ item" aria-label="Item {k + 1}" bind:value={i.title} onchange={saveItems} />
							<input class="field cents" inputmode="decimal" placeholder="R$ 0,00" aria-label="Valor do item {k + 1}" value={i.cents ? money(i.cents) : ''} onchange={(e) => setCents(i, e.currentTarget)} />
							{#if i.title}<textarea class="field det" rows="2" placeholder="detalhes" aria-label="Detalhes do item {k + 1}" bind:value={i.detail} onchange={saveItems}></textarea>{/if}
						</div>
					{/each}
				</div>
				<div class="nums">
					<label>desconto<input class="field" inputmode="decimal" placeholder="R$ 0,00" value={p.discount_cents ? money(p.discount_cents) : ''} onchange={(e) => setDiscount(e.currentTarget)} /></label>
					<label>prazo (dias corridos)<input class="field" type="number" min="1" max="1000" value={p.deadline_days ?? ''} onchange={(e) => save({ deadline_days: Number(e.currentTarget.value) || null })} /></label>
					<label>vale até<input class="field" type="date" value={p.valid_until ?? ''} onchange={(e) => save({ valid_until: e.currentTarget.value || null })} /></label>
				</div>
			</fieldset>
			<p class="sum"><span>total</span> <b>{money(preview.total_cents)}</b></p>
			{#if !p.client_id}
				<div class="nums">
					<label>e-mail do contato<input class="field" type="email" value={p.contact_email} onchange={(e) => save({ contact_email: e.currentTarget.value })} /></label>
					<label>telefone<input class="field" type="tel" value={p.contact_phone} onchange={(e) => save({ contact_phone: e.currentTarget.value })} /></label>
				</div>
			{/if}
			<label>anotações (só você vê)<textarea class="field" rows="2" value={p.notes} onchange={(e) => save({ notes: e.currentTarget.value })}></textarea></label>
			<div class="row">
				<button class="btn" onclick={() => print()}>salvar em PDF</button>
				{#if !locked}<button class="link" onclick={del}>{confirming ? 'toque de novo para apagar' : 'apagar'}</button>{/if}
			</div>
		</section>
		<div class="doc"><ProposalDoc p={preview} /></div>
	</div>
{:else if error}<p class="err">{error}</p>{:else}<p class="sm">carregando…</p>{/if}

<style>
	.cols {
		display: grid;
		grid-template-columns: minmax(0, 5fr) minmax(0, 6fr);
		gap: calc(var(--gutter) * 1.5);
		align-items: start;
	}
	.edit,
	fieldset {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 18px;
	}
	fieldset {
		border: 0;
		margin: 0;
		padding: 0;
		min-width: 0;
	}
	fieldset:disabled {
		opacity: 0.6;
	}
	.sm,
	label,
	.items > span {
		font-size: var(--t-sm);
	}
	.state {
		padding: 14px;
		display: grid;
		gap: 10px;
		justify-items: start;
	}
	.url {
		overflow-wrap: anywhere;
	}
	.row {
		display: flex;
		flex-wrap: wrap;
		gap: 10px 16px;
		align-items: center;
	}
	a.btn {
		text-decoration: none;
	}
	.link {
		background: none;
		border: 0;
		padding: 4px 0;
		font-size: var(--t-sm);
		cursor: pointer;
		text-decoration: underline;
		text-underline-offset: 3px;
	}
	.field {
		font-size: var(--t-md);
		padding: 8px 0;
	}
	textarea {
		resize: vertical;
		display: block;
	}
	.item {
		display: grid;
		grid-template-columns: minmax(0, 1fr) 120px;
		gap: 0 16px;
		margin-bottom: 10px;
	}
	.cents {
		text-align: right;
	}
	.det {
		grid-column: 1 / -1;
		border-bottom: var(--rule-soft);
		font-size: var(--t-sm);
	}
	.nums {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(130px, 1fr));
		gap: 16px;
		align-items: start;
	}
	.sum b {
		font-size: var(--t-lg);
		font-weight: 300;
		margin-left: 8px;
	}
	.doc {
		border: var(--rule);
	}
	.err {
		color: var(--accent);
	}
	@media (max-width: 900px) {
		.cols {
			grid-template-columns: minmax(0, 1fr);
		}
	}
	@media print {
		.cols {
			display: block;
		}
		.doc {
			border: 0;
		}
	}
</style>
