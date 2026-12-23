<script lang="ts">
	// Orçamentos, contratos (PDF assinado e situação) e valores a receber
	import { api } from '#lib/api.ts';
	import { resolve } from '$app/paths';
	import ProposalList from '#lib/components/ProposalList.svelte';
	import { dueText, toggleDue, type Due } from '#lib/dues.ts';
	import { money, monthLabel, parseMoney } from '#lib/money.ts';
	import type { Client } from './types.ts';

	let { cid, client, say, saveClient }: { cid: string; client: Client; say: (m: string) => void; saveClient: (p: Partial<Client>) => Promise<void> } = $props();

	// ---------- Contratos ----------
	type Contract = { id: string; title: string; status: string; signed_on: string | null; size: number; url: string | null; generated: boolean };
	let list = $state<Contract[] | null>(null);
	let hasCode = $state(false);
	let title = $state('');
	let busy = $state('');
	let confirmDel = $state('');
	const STATUS = [['rascunho', 'rascunho (o cliente não vê)'], ['enviado', 'enviado'], ['assinado', 'assinado'], ['encerrado', 'encerrado']];
	const load = () =>
		api<{ contracts: Contract[]; has_code: boolean }>(`/clients/${cid}/contracts`)
			.then((d) => ((list = d.contracts), (hasCode = d.has_code)))
			.catch((e) => say(e.message));
	load();
	async function add(e: SubmitEvent) {
		e.preventDefault();
		await api(`/clients/${cid}/contracts`, { method: 'POST', body: JSON.stringify({ title }) });
		title = '';
		await load();
	}
	async function patch(k: Contract, p: Partial<Contract>) {
		try {
			await api(`/contracts/${k.id}`, { method: 'PATCH', body: JSON.stringify(p) });
			say('salvo');
		} catch (e) {
			say((e as Error).message);
		}
		await load();
	}
	async function upload(k: Contract, f: File | undefined) {
		if (!f) return;
		busy = k.id;
		try {
			const fd = new FormData();
			fd.append('file', f);
			await api(`/contracts/${k.id}/file`, { method: 'POST', body: fd });
			say('PDF salvo');
		} catch (e) {
			say((e as Error).message);
		} finally {
			busy = '';
			await load();
		}
	}
	async function del(k: Contract) {
		if (confirmDel !== k.id) {
			confirmDel = k.id;
			setTimeout(() => (confirmDel = ''), 4000);
			return;
		}
		await api(`/contracts/${k.id}`, { method: 'DELETE' });
		await load();
	}

	// ---------- Recebimentos: parcelas, avulsos e a mensalidade ----------
	let dues = $state<Due[] | null>(null);
	const loadDues = () => api<{ items: Due[] }>(`/clients/${cid}/receivables`).then((d) => (dues = d.items)).catch((e) => say(e.message));
	loadDues();
	async function setFee(v: string) {
		const c = parseMoney(v);
		if (v.trim() && c === null) return say('valor inválido: ex. 1.500,00');
		await saveClient({ fee_cents: c });
		loadDues();
	}
	async function setDueDay(v: string) {
		const d = v.trim() ? Math.floor(Number(v)) : null;
		if (d !== null && !(d >= 1 && d <= 31)) return say('o dia vai de 1 a 31');
		await saveClient({ due_day: d });
		loadDues();
	}
	/** Grava, avisa e recarrega a lista */
	async function run(what: Promise<unknown>, ok: string) {
		await what.then(() => say(ok)).catch((e) => say(e.message));
		await loadDues();
	}
	const edit = (x: Due, b: object) => run(api(`/receivables/${x.id}`, { method: 'PATCH', body: JSON.stringify(b) }), 'salvo');
	function editMoney(x: Due, key: 'amount_cents' | 'received_cents', v: string) {
		const c = parseMoney(v);
		if (c === null) return (say('valor inválido: ex. 1.500,00'), loadDues());
		edit(x, { [key]: c });
	}
	function delDue(x: Due) {
		if (confirmDel !== x.id) {
			confirmDel = x.id;
			setTimeout(() => (confirmDel = ''), 4000);
			return;
		}
		confirmDel = '';
		run(api(`/receivables/${x.id}`, { method: 'DELETE' }), 'apagado');
	}
	let extra = $state({ description: '', amount: '', due_on: '' });
	async function addDue(e: SubmitEvent) {
		e.preventDefault();
		await run(api(`/clients/${cid}/receivables`, { method: 'POST', body: JSON.stringify({ description: extra.description, due_on: extra.due_on, amount_cents: parseMoney(extra.amount) }) }).then(() => (extra = { description: '', amount: '', due_on: '' })), 'adicionado');
	}
</script>

<section>
	<h2 class="title-lg">Orçamentos</h2>
	<ProposalList {cid} />
</section>

<section>
	<h2 class="title-lg">Contratos</h2>
	<p class="label">O cliente só vê o contrato que já tem PDF e não está em rascunho, e só depois de digitar o código de acesso.{' '}{#if list?.length && !hasCode}<b>Este cliente ainda não tem código: crie na aba “central do cliente”.</b>{/if}</p>
	{#each list ?? [] as k (k.id)}
		<div class="ct">
			<input class="field" value={k.title} aria-label="Título do contrato" onchange={(e) => patch(k, { title: e.currentTarget.value })} />
			{#if k.generated}
				<div class="row"><a class="btn" href={resolve('/contratos/[id]', { id: k.id })}>abrir o contrato</a><span class="meta">{k.status}{k.signed_on ? ` em ${k.signed_on.split('-').reverse().join('/')}` : ''}</span></div>
			{:else}
			<div class="row">
				<select value={k.status} aria-label="Situação" onchange={(e) => patch(k, { status: e.currentTarget.value })}>
					{#each STATUS as [v, n] (v)}<option value={v}>{n}</option>{/each}
				</select>
				<label class="meta">assinado em <input type="date" class="field date" value={k.signed_on ?? ''} onchange={(e) => patch(k, { signed_on: e.currentTarget.value || null })} /></label>
			</div>
			{/if}
			<div class="row">
				{#if k.url}<a class="btn" href={k.url} target="_blank" rel="noopener">abrir PDF ↗</a>{/if}
				<label class="btn">{busy === k.id ? 'enviando…' : k.url ? 'trocar PDF' : 'enviar PDF'}<input type="file" accept="application/pdf" hidden onchange={(e) => (upload(k, e.currentTarget.files?.[0]), (e.currentTarget.value = ''))} /></label>
				<button class="link danger" onclick={() => del(k)}>{confirmDel === k.id ? k.generated ? 'toque de novo: apaga o PDF e as parcelas em aberto' : 'toque de novo para apagar o contrato e o PDF' : 'apagar'}</button>
			</div>
		</div>
	{:else}{#if list}<p class="meta">Nenhum contrato ainda.</p>{/if}{/each}
	<form class="row" onsubmit={add}>
		<input class="field new" placeholder="+ contrato feito fora do portal" aria-label="Título do contrato novo" bind:value={title} />
		<button class="btn dark" disabled={!title.trim()}>adicionar</button>
	</form>
</section>

<section>
	<h2 class="title-lg">Recebimentos</h2>
	{#if dues?.length}
		<ul class="pays">
			{#each dues as x (x.id)}
				<li class:late={x.status === 'atrasado' || x.status === 'hoje'}>
					<span>{x.kind === 'mensal' ? `Mensalidade de ${monthLabel(x.month!)}` : x.description}</span>
					<b>{money(x.amount_cents)}</b>
					<span class="meta">{dueText(x)}</span>
					<button class="link" onclick={() => run(toggleDue(x), x.received_on ? 'em aberto de novo' : 'marcado como recebido')}>{x.received_on ? 'desfazer' : 'marcar pago'}</button>
					{#if x.kind !== 'mensal'}
						<details>
							<summary class="meta">corrigir</summary>
							<div class="row">
								<label class="meta">valor <input class="field val" inputmode="decimal" value={money(x.amount_cents)} onchange={(e) => editMoney(x, 'amount_cents', e.currentTarget.value)} /></label>
								{#if x.received_on}
									<label class="meta">recebido <input class="field val" inputmode="decimal" value={money(x.received_cents)} onchange={(e) => editMoney(x, 'received_cents', e.currentTarget.value)} /></label>
									<label class="meta">em <input class="field date" type="date" value={x.received_on} onchange={(e) => e.currentTarget.value && edit(x, { received_on: e.currentTarget.value })} /></label>
								{:else}
									<label class="meta">vence em <input class="field date" type="date" value={x.due_on ?? ''} onchange={(e) => edit(x, { due_on: e.currentTarget.value || null })} /></label>
									{#if x.kind === 'entrega'}<span class="meta">Sem data própria, vale a entrega do projeto: apague a data para voltar a ela.</span>{/if}
								{/if}
								<button class="link danger" onclick={() => delDue(x)}>{confirmDel === x.id ? 'toque de novo para apagar' : 'apagar'}</button>
							</div>
						</details>
					{/if}
				</li>
			{/each}
		</ul>
	{:else if dues}<p class="meta">Nada a receber. As parcelas aparecem quando o contrato é assinado.</p>{/if}
	<form class="row" onsubmit={addDue}>
		<input class="field new" placeholder="+ cobrança avulsa" aria-label="Descrição da cobrança" bind:value={extra.description} />
		<input class="field val" inputmode="decimal" placeholder="R$ 0,00" aria-label="Valor" bind:value={extra.amount} />
		<input class="field date" type="date" aria-label="Vencimento" bind:value={extra.due_on} />
		<button class="btn dark" disabled={!extra.description.trim() || !extra.amount || !extra.due_on}>adicionar</button>
	</form>
	<h3 class="label">Mensalidade</h3>
	<div class="frow">
		<label class="label"
			>valor mensal
			<input class="field" inputmode="decimal" placeholder="R$ 0,00" value={money(client.fee_cents)} onchange={(e) => setFee(e.currentTarget.value)} />
		</label>
		<label class="label"
			>vence todo dia
			<input class="field day" type="number" min="1" max="31" placeholder="10" value={client.due_day ?? ''} onchange={(e) => setDueDay(e.currentTarget.value)} />
		</label>
	</div>
	<p class="meta">Os vencimentos aparecem na Agenda e no widget. Em meses mais curtos, vale o último dia do mês.</p>
</section>

<style>
	.btn.dark {
		background: var(--black);
		border-color: var(--black);
		color: var(--white);
	}
	a.btn {
		text-decoration: none;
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
	.link.danger:hover {
		color: var(--accent);
	}
	.meta {
		font-size: var(--t-sm);
	}
	.row {
		display: flex;
		gap: 10px 14px;
		align-items: center;
		flex-wrap: wrap;
	}
	section {
		display: grid;
		gap: 12px;
		max-width: 860px;
	}
	section + section {
		margin-top: 36px;
		border-top: var(--rule);
		padding-top: 14px;
	}
	.ct {
		display: grid;
		gap: 10px;
		border-top: var(--rule-soft);
		padding: 8px 0 14px;
	}
	select {
		border: var(--rule);
		border-radius: 0;
		background: var(--white);
		padding: 8px;
	}
	.date {
		width: auto;
		padding: 6px 0;
	}
	.new {
		flex: 1;
		min-width: 200px;
	}
	.frow {
		display: flex;
		gap: 24px;
		flex-wrap: wrap;
	}
	.frow label {
		display: grid;
		gap: 2px;
	}
	.frow .field {
		width: 180px;
	}
	.frow .day {
		width: 80px;
	}
	.pays {
		list-style: none;
		margin: 0;
		padding: 0;
		border-top: var(--rule-soft);
	}
	.pays li {
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto 250px 90px;
		gap: 2px 18px;
		align-items: baseline;
		padding: 9px 0;
		border-bottom: var(--rule-soft);
		font-size: var(--t-sm);
	}
	.pays b {
		font-variant-numeric: tabular-nums;
	}
	.pays li.late > .meta {
		color: var(--accent);
		font-weight: 700;
	}
	.pays .link {
		justify-self: end;
	}
	.pays details {
		grid-column: 1 / -1;
	}
	summary {
		cursor: pointer;
	}
	.val {
		width: 120px;
		padding: 6px 0;
	}
	h3 {
		font-weight: 700;
		margin-top: 10px;
	}
	@media (max-width: 720px) {
		.pays li {
			grid-template-columns: minmax(0, 1fr) auto;
		}
	}
</style>
