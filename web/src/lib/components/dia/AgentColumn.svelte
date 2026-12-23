<script lang="ts">
	import { api } from '#lib/api.ts';
	import { type Agent, type Item, busy } from '#lib/dia.ts';
	import ItemCard from './ItemCard.svelte';

	let { agent, items, started, onchange, ontask }: { agent: Agent; items: Item[]; started: boolean; onchange: () => void; ontask: (id: string) => void } = $props();

	const todo = $derived(items.filter((i) => i.kind === 'acao' && i.state !== 'feito'));
	const rest = $derived(items.filter((i) => i.kind !== 'acao' || i.state === 'feito'));
	const run = $derived(agent.run);
	let err = $state('');
	let asking = $state(false);

	const hour = (t: number) => new Date(t * 1000).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
	const status = $derived(
		!agent.connected ? 'não ligado' : !run ? (started ? 'não roda hoje' : 'esperando o dia começar') : busy(run) ? 'trabalhando…' : run.status === 'erro' ? 'parou' : `terminou às ${hour(run.finished_at ?? run.asked_at)}`
	);
	async function again() {
		asking = true;
		err = '';
		try {
			await api(`/agents/${agent.id}/run`, { method: 'POST' });
		} catch (e) {
			err = (e as Error).message;
		}
		asking = false;
		onchange();
	}
</script>

<section aria-labelledby="ag-{agent.id}">
	<header>
		<h2 id="ag-{agent.id}">{agent.name}{#if todo.length}<span class="n" aria-label="{todo.length} para decidir">{todo.length}</span>{/if}</h2>
		<p class="meta">{agent.does}</p>
		<p class="meta st" class:live={busy(run)} class:bad={run?.status === 'erro'}>
			<span>{status}</span>
			{#if agent.connected && started && !busy(run)}<button class="link" disabled={asking} onclick={again}>{run ? 'rodar de novo' : 'rodar agora'}</button>{/if}
		</p>
	</header>
	{#if run?.error || err}<p class="err" role="alert">{err || run?.error}</p>{/if}
	{#if run?.status === 'concluido' && run.summary}<p class="sum">{run.summary}</p>{/if}
	{#each todo as i (i.id)}<ItemCard item={i} {onchange} {ontask} />{/each}
	{#each rest as i (i.id)}<ItemCard item={i} {onchange} {ontask} />{/each}
</section>

<style>
	section {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 10px;
		align-content: start;
		min-width: 0;
	}
	header {
		border-top: 2px solid var(--black);
		padding-top: 8px;
		display: grid;
		gap: 3px;
		background: var(--white);
	}
	h2 {
		font-size: 19px;
		font-weight: 700;
		letter-spacing: -0.02em;
		line-height: 1.1;
		display: flex;
		align-items: baseline;
		justify-content: space-between;
	}
	.n {
		font-size: var(--t-sm);
		font-variant-numeric: tabular-nums;
		letter-spacing: 0;
		background: var(--accent);
		color: #fff;
		padding: 2px 6px;
	}
	.meta {
		color: var(--soft);
	}
	.st {
		display: flex;
		justify-content: space-between;
		gap: 10px;
	}
	.st.live span {
		text-decoration: underline;
		text-decoration-color: var(--accent);
		text-decoration-thickness: 2px;
		text-underline-offset: 4px;
	}
	.st.bad span,
	.err {
		color: var(--accent);
	}
	.err,
	.sum {
		font-size: var(--t-sm);
		overflow-wrap: anywhere;
	}
	.link {
		background: none;
		border: 0;
		padding: 0;
		font: inherit;
		cursor: pointer;
		text-decoration: underline;
		text-underline-offset: 3px;
	}
	.link:hover {
		color: var(--accent);
	}
</style>
