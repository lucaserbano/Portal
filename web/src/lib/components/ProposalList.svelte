<script lang="ts">
	// Lista de orçamentos com o formulário de criar. Com `cid`, só os do cliente.
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { api } from '#lib/api.ts';
	import { money } from '#lib/money.ts';
	let { cid, clients = [] }: { cid?: string; clients?: { id: string; name: string }[] } = $props();
	type P = { id: string; who: string; title: string; status: string; expired: boolean; total_cents: number };
	let list = $state<P[] | null>(null);
	let title = $state('');
	let who = $state('');
	let error = $state('');
	// svelte-ignore state_referenced_locally
	api<{ proposals: P[] }>(`/proposals${cid ? `?client=${cid}` : ''}`)
		.then((d) => (list = d.proposals))
		.catch((e) => (error = e.message));
	async function add(e: SubmitEvent) {
		e.preventDefault();
		// nome igual ao de um cliente = orçamento desse cliente; senão, contato novo
		const same = clients.find((c) => c.name.trim().toLowerCase() === who.trim().toLowerCase());
		try {
			const { id } = await api<{ id: string }>('/proposals', { method: 'POST', body: JSON.stringify({ title, client_id: cid ?? same?.id, contact_name: same ? '' : who }) });
			goto(resolve('/orcamentos/[id]', { id }));
		} catch (err) {
			error = (err as Error).message;
		}
	}
</script>

{#if error}<p class="err" role="alert">{error}</p>{/if}
<form onsubmit={add}>
	<input class="field" placeholder="+ orçamento (ex.: Marca pessoal)" aria-label="Título do orçamento novo" bind:value={title} />
	{#if !cid}
		<input class="field" placeholder="para quem (cliente ou contato novo)" aria-label="Para quem" list="orc-clientes" bind:value={who} />
		<datalist id="orc-clientes">{#each clients as c (c.id)}<option value={c.name}></option>{/each}</datalist>
	{/if}
	<button class="btn dark" disabled={!title.trim() || (!cid && !who.trim())}>criar</button>
</form>
{#if list?.length}
	<ul>
		{#each list as p (p.id)}
			<li>
				<a href={resolve('/orcamentos/[id]', { id: p.id })}>
					<span>{#if !cid}<b>{p.who}</b> {/if}{p.title}</span>
					<span class="v">{p.total_cents ? money(p.total_cents) : ''}</span>
					<span class="st" class:wait={p.status === 'aceito'}>{p.expired ? 'vencido' : p.status}</span>
				</a>
			</li>
		{/each}
	</ul>
{:else if list}<p class="none">Nenhum orçamento ainda.</p>{/if}

<style>
	form {
		display: flex;
		flex-wrap: wrap;
		gap: 10px 16px;
		align-items: center;
	}
	form .field {
		flex: 1;
		min-width: 200px;
	}
	.btn.dark {
		background: var(--black);
		border-color: var(--black);
		color: var(--white);
	}
	ul {
		list-style: none;
		margin: 14px 0 0;
		padding: 0;
		border-top: var(--rule);
	}
	li {
		border-bottom: var(--rule-soft);
	}
	li a {
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto 90px;
		gap: 4px 20px;
		align-items: baseline;
		padding: 12px 0;
		text-decoration: none;
	}
	li a:hover {
		text-decoration: underline;
		text-decoration-color: var(--accent);
	}
	.v {
		font-variant-numeric: tabular-nums;
	}
	.st {
		font-size: var(--t-sm);
	}
	.st.wait {
		font-weight: 700;
	}
	.none,
	.err {
		font-size: var(--t-sm);
		margin-top: 12px;
	}
	.err {
		color: var(--accent);
	}
	@media (max-width: 560px) {
		li a {
			grid-template-columns: 1fr auto;
		}
		li a span:first-child {
			grid-column: 1 / -1;
		}
	}
</style>
