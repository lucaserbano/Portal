<script lang="ts">
	// Contratos (PDF assinado e situação) e financeiro (valor mensal, vencimento e meses pagos)
	import { api } from '#lib/api.ts';
	import { money, monthLabel, parseMoney } from '#lib/money.ts';
	import type { Client } from './types.ts';

	let { cid, client, say, saveClient }: { cid: string; client: Client; say: (m: string) => void; saveClient: (p: Partial<Client>) => Promise<void> } = $props();

	// ---------- Contratos ----------
	type Contract = { id: string; title: string; status: string; signed_on: string | null; size: number; url: string | null };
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

	// ---------- Financeiro: valor mensal, vencimento e meses pagos ----------
	type PayMonth = { month: string; due_at: number | null; paid: { amount_cents: number; paid_at: number } | null };
	let pays = $state<PayMonth[] | null>(null);
	const loadPays = () => api<{ months: PayMonth[] }>(`/clients/${cid}/payments`).then((d) => (pays = d.months));
	loadPays();
	async function setFee(v: string) {
		const c = parseMoney(v);
		if (v.trim() && c === null) return say('valor inválido: ex. 1.500,00');
		await saveClient({ fee_cents: c });
		loadPays();
	}
	async function setDueDay(v: string) {
		const d = v.trim() ? Math.floor(Number(v)) : null;
		if (d !== null && !(d >= 1 && d <= 31)) return say('o dia vai de 1 a 31');
		await saveClient({ due_day: d });
		loadPays();
	}
	async function togglePaid(p: PayMonth) {
		if (p.paid) await api(`/clients/${cid}/payments/${p.month}`, { method: 'DELETE' });
		else await api(`/clients/${cid}/payments/${p.month}`, { method: 'PUT', body: '{}' });
		await loadPays();
		say(p.paid ? 'marcado como em aberto' : 'marcado como pago');
	}
	const nowS = () => Date.now() / 1000;
</script>

<section>
	<h2 class="title-lg">Contratos</h2>
	<p class="label">O cliente só vê o contrato que já tem PDF e não está em rascunho, e só depois de digitar o código de acesso.{#if list?.length && !hasCode} <b>Este cliente ainda não tem código: crie na aba “central do cliente”.</b>{/if}</p>
	{#each list ?? [] as k (k.id)}
		<div class="ct">
			<input class="field" value={k.title} aria-label="Título do contrato" onchange={(e) => patch(k, { title: e.currentTarget.value })} />
			<div class="row">
				<select value={k.status} aria-label="Situação" onchange={(e) => patch(k, { status: e.currentTarget.value })}>
					{#each STATUS as [v, n] (v)}<option value={v}>{n}</option>{/each}
				</select>
				<label class="meta">assinado em <input type="date" class="field date" value={k.signed_on ?? ''} onchange={(e) => patch(k, { signed_on: e.currentTarget.value || null })} /></label>
			</div>
			<div class="row">
				{#if k.url}<a class="btn" href={k.url} target="_blank" rel="noopener">abrir PDF ↗</a>{/if}
				<label class="btn">{busy === k.id ? 'enviando…' : k.url ? 'trocar PDF' : 'enviar PDF'}<input type="file" accept="application/pdf" hidden onchange={(e) => (upload(k, e.currentTarget.files?.[0]), (e.currentTarget.value = ''))} /></label>
				<button class="link danger" onclick={() => del(k)}>{confirmDel === k.id ? 'toque de novo para apagar o contrato e o PDF' : 'apagar'}</button>
			</div>
		</div>
	{:else}{#if list}<p class="meta">Nenhum contrato ainda.</p>{/if}{/each}
	<form class="row" onsubmit={add}>
		<input class="field new" placeholder="+ contrato (ex.: Contrato 2027)" aria-label="Título do contrato novo" bind:value={title} />
		<button class="btn dark" disabled={!title.trim()}>adicionar</button>
	</form>
</section>

<section>
	<h2 class="title-lg">Financeiro</h2>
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
	<p class="meta">O vencimento aparece na Agenda e no widget. Em meses mais curtos, vale o último dia do mês.</p>
	{#if client.fee_cents && client.due_day && pays}
		<ul class="pays">
			{#each pays as p (p.month)}
				{@const late = !p.paid && p.due_at && nowS() > p.due_at + 86400}
				<li class:late>
					<span>{monthLabel(p.month)}</span>
					<span class="meta">
						{#if p.paid}pago em {new Date(p.paid.paid_at * 1000).toLocaleDateString('pt-BR')}, {money(p.paid.amount_cents)}
						{:else if late}atrasado
						{:else if p.due_at}vence {new Date(p.due_at * 1000).toLocaleDateString('pt-BR', { day: 'numeric', month: 'short' })}{/if}
					</span>
					<button class="link" onclick={() => togglePaid(p)}>{p.paid ? 'desfazer' : 'marcar pago'}</button>
				</li>
			{/each}
		</ul>
	{/if}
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
		margin: 6px 0 0;
		padding: 0;
		border-top: var(--rule-soft);
		max-width: 520px;
	}
	.pays li {
		display: grid;
		grid-template-columns: 140px 1fr auto;
		gap: 10px;
		align-items: baseline;
		padding: 6px 0;
		border-bottom: var(--rule-soft);
		font-size: var(--t-sm);
	}
	.pays li.late .meta {
		color: var(--accent);
		font-weight: 700;
	}
	@media (max-width: 560px) {
		.pays li {
			grid-template-columns: 1fr auto;
		}
	}
</style>
