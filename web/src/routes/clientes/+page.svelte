<script lang="ts">
	import PageBg from '#lib/components/PageBg.svelte';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { api } from '#lib/api.ts';
	import { plural } from '#lib/model.ts';
	import { money, monthLabel, shiftMonth } from '#lib/money.ts';

	type C = { id: string; name: string; handle: string; niche: string; open_themes: number; open_scripts: number };
	let list = $state<C[] | null>(null);
	let error = $state('');
	let adding = $state(false);
	let name = $state('');

	api<{ clients: C[] }>('/clients')
		.then((d) => (list = d.clients))
		.catch((e) => (error = e.message));

	// ---------- Financeiro do mês ----------
	type FinRow = { id: string; fee_cents: number; due_day: number; due_at: number; status: 'pago' | 'atrasado' | 'hoje' | 'a vencer'; paid: { amount_cents: number; paid_at: number } | null };
	type Fin = { month: string; clients: FinRow[]; totals: { expected: number; received: number; pending: number; late: number; late_count: number } };
	let fin = $state<Fin | null>(null);
	let month = $state('');
	async function loadFin(m = month) {
		fin = await api<Fin>(`/finance${m ? `?month=${m}` : ''}`);
		month = fin.month;
	}
	loadFin();
	const finOf = (id: string) => fin?.clients.find((r) => r.id === id);
	const day = (t: number) => new Date(t * 1000).toLocaleDateString('pt-BR', { day: 'numeric', month: 'short' }).replace('.', '');
	async function togglePaid(r: FinRow) {
		if (r.paid) await api(`/clients/${r.id}/payments/${month}`, { method: 'DELETE' });
		else await api(`/clients/${r.id}/payments/${month}`, { method: 'PUT', body: '{}' });
		await loadFin();
	}

	async function create(e: SubmitEvent) {
		e.preventDefault();
		if (!name.trim()) return;
		const { id } = await api<{ id: string }>('/clients', { method: 'POST', body: JSON.stringify({ name }) });
		goto(resolve('/clientes/[id]', { id }) + '?novo=1');
	}
</script>

<PageBg kind="letreiro" />

<section class="grid head">
	<h1 class="title-xl ttl">Clientes</h1>
	<div class="acts">
		<button class="btn dark" onclick={() => (adding = !adding)}>+ cliente</button>
		<a class="btn" href={resolve('/clientes/modelos')}>modelos de roteiro</a>
	</div>
</section>

{#if adding}
	<form class="box panel" onsubmit={create}>
		<!-- svelte-ignore a11y_autofocus -->
		<input class="field" placeholder="nome do cliente" bind:value={name} autofocus />
		<button class="btn dark" disabled={!name.trim()}>criar</button>
	</form>
{/if}

{#if error}<p class="err">{error}</p>{/if}

{#if list}
	{#if list.length}
		<ul class="clients">
			{#each list as c (c.id)}
				<li>
					<a class="card" href={resolve('/clientes/[id]', { id: c.id })}>
						<span class="t">{c.name}</span>
						{#if c.handle}<span class="meta">{c.handle}</span>{/if}
						{#if c.niche}<span class="niche">{c.niche}</span>{/if}
						<span class="meta foot">{plural(c.open_themes, 'tema')} na fila, {plural(c.open_scripts, 'roteiro')} em aberto</span>
					</a>
					{#if finOf(c.id)}
						{@const f = finOf(c.id)!}
						<div class="pay st-{f.status.replace(' ', '-')}">
							<span>
								<b>{money(f.fee_cents)}</b>
								{#if f.paid}pago em {day(f.paid.paid_at)}{:else if f.status === 'atrasado'}atrasado, venceu {day(f.due_at)}{:else if f.status === 'hoje'}vence hoje{:else}vence {day(f.due_at)}{/if}
							</span>
							<button class="link" onclick={() => togglePaid(f)}>{f.paid ? 'desfazer' : 'marcar pago'}</button>
						</div>
					{/if}
				</li>
			{/each}
		</ul>
	{:else}
		<p class="label grey">Nenhum cliente ainda. Cada cliente guarda o perfil (tom de voz, pilares, o que evitar), um banco de temas e os roteiros.</p>
	{/if}
{:else if !error}
	<p class="meta">carregando…</p>
{/if}

<!-- financeiro do mês: embaixo dos clientes -->
{#if fin && fin.clients.length}
	<section class="fin">
		<div class="fhead">
			<h2 class="label">financeiro de {monthLabel(fin.month)}</h2>
			<span class="nav">
				<button class="arrow" onclick={() => loadFin(shiftMonth(month, -1))} aria-label="Mês anterior">←</button>
				<button class="arrow" onclick={() => loadFin(shiftMonth(month, 1))} aria-label="Próximo mês">→</button>
			</span>
		</div>
		<dl class="sums">
			<div><dt class="meta">recebido</dt><dd>{money(fin.totals.received)}</dd><dd class="meta">de {money(fin.totals.expected)}</dd></div>
			<div><dt class="meta">a receber</dt><dd>{money(fin.totals.pending)}</dd></div>
			<div class:late={fin.totals.late_count > 0}>
				<dt class="meta">atrasado</dt><dd>{money(fin.totals.late)}</dd>
				{#if fin.totals.late_count}<dd class="meta">{plural(fin.totals.late_count, 'cliente')}</dd>{/if}
			</div>
		</dl>
	</section>
{/if}

<!-- no celular o letreiro do fundo fica no pé da tela: espaço no fim para ele aparecer inteiro -->
<div class="respiro" aria-hidden="true"></div>

<style>
	.head {
		align-items: end;
		padding-bottom: 14px;
		border-bottom: var(--rule);
		margin-bottom: 18px;
	}
	.ttl {
		grid-column: 1 / span 7;
	}
	.acts {
		grid-column: 8 / -1;
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
		justify-content: flex-end;
	}
	a.btn {
		text-decoration: none;
	}
	.btn.dark {
		background: var(--black);
		border-color: var(--black);
		color: var(--white);
	}
	.panel {
		padding: 14px;
		display: flex;
		gap: 10px;
		align-items: center;
		margin-bottom: 18px;
	}
	.clients {
		list-style: none;
		margin: 0;
		padding: 0;
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(260px, 1fr));
		border-top: var(--rule);
		border-left: var(--rule);
	}
	.clients li {
		display: flex;
		flex-direction: column;
		background: var(--white); /* liso sobre o fundo da página */
		border-right: var(--rule);
		border-bottom: var(--rule);
	}
	.card {
		display: grid;
		align-content: start;
		gap: 6px;
		padding: 16px;
		min-height: 150px;
		flex: 1;
		text-decoration: none;
	}
	.pay {
		display: flex;
		justify-content: space-between;
		align-items: baseline;
		gap: 10px;
		padding: 9px 16px;
		border-top: var(--rule-soft);
		font-size: var(--t-sm);
	}
	.pay.st-pago {
		color: var(--grey);
	}
	.pay.st-atrasado,
	.pay.st-hoje {
		background: var(--accent);
		color: #fff;
	}
	.pay.st-atrasado .link,
	.pay.st-hoje .link {
		color: #fff;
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
	/* financeiro do mês: números grandes e finos num bloco (identidade) */
	.fin {
		background: var(--white);
		border: var(--rule);
		padding: 14px 16px 16px;
		margin-top: 28px;
		display: grid;
		gap: 10px;
	}
	.fhead {
		display: flex;
		justify-content: space-between;
		align-items: center;
	}
	.nav {
		display: flex;
		gap: 6px;
	}
	.arrow {
		background: none;
		border: var(--rule);
		width: 34px;
		height: 28px;
		cursor: pointer;
	}
	.sums {
		display: grid;
		grid-template-columns: repeat(3, minmax(0, 1fr));
		margin: 0;
	}
	.sums > div {
		display: grid;
		align-content: start;
		gap: 2px;
		padding-right: 12px;
	}
	.sums > div + div {
		border-left: var(--rule-soft);
		padding-left: 16px;
	}
	.sums dd {
		margin: 0;
	}
	.sums dd:not(.meta) {
		font-size: clamp(24px, 4vw, 44px);
		font-weight: 300;
		font-variant-numeric: tabular-nums;
		line-height: 1.05;
	}
	.sums .late dd:not(.meta) {
		color: var(--accent);
		font-weight: 400;
	}
	.card:hover {
		/* hover só no bloco do cliente, não na linha do pagamento */
		background: var(--black);
		color: var(--white);
	}
	.t {
		font-size: var(--t-lg);
		line-height: 1.1;
	}
	.niche {
		font-size: var(--t-sm);
		color: var(--grey);
	}
	.foot {
		margin-top: 10px;
	}
	.grey {
		color: var(--grey);
		max-width: 60ch;
	}
	.err {
		color: var(--accent);
	}
	@media (max-width: 720px) {
		.ttl,
		.acts {
			grid-column: 1 / -1;
			justify-content: flex-start;
		}
		.title-xl {
			font-size: clamp(40px, 12vw, 64px);
		}
	}
	@media (max-width: 600px) {
		.sums {
			grid-template-columns: 1fr;
			gap: 10px;
		}
		.sums > div {
			display: flex;
			flex-wrap: wrap;
			align-items: baseline;
			gap: 0 10px;
		}
		.sums > div + div {
			border-left: 0;
			padding-left: 0;
			border-top: var(--rule-soft);
			padding-top: 8px;
		}
		.sums dt {
			width: 100%;
		}
		.sums dd:not(.meta) {
			font-size: 30px;
		}
	}
	.respiro {
		display: none;
	}
	@media (max-width: 600px) {
		.respiro {
			display: block;
			height: 46vw;
		}
	}
</style>
