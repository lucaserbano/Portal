<script lang="ts">
	// Página do dia: cada agente entrega cartões numa coluna; nada acontece sem um toque daqui
	import { resolve } from '$app/paths';
	import { api } from '#lib/api.ts';
	import { type Day, busy } from '#lib/dia.ts';
	import { money } from '#lib/money.ts';
	import AgentColumn from '#lib/components/dia/AgentColumn.svelte';
	import TaskPanel from '#lib/components/TaskPanel.svelte';

	let d = $state<Day | null>(null);
	let err = $state('');
	let saving = $state(false);
	let openTask = $state<string | null>(null);

	async function load() {
		try {
			d = await api<Day>('/day');
			err = '';
		} catch (e) {
			err = (e as Error).message;
		}
	}
	load();

	async function go(path: '/day/start' | '/day/end') {
		if (saving) return;
		saving = true;
		try {
			await api(path, { method: 'POST' });
			await load();
		} catch (e) {
			err = (e as Error).message;
		}
		saving = false;
	}

	// enquanto alguém trabalha, confere a cada 15 s; ao voltar para a aba, confere na hora
	const working = $derived(!!d?.agents.some((a) => busy(a.run)));
	$effect(() => {
		if (!working) return;
		const t = setInterval(() => document.visibilityState === 'visible' && load(), 15_000);
		return () => clearInterval(t);
	});

	const isOpen = $derived(!!d?.started_at && !d.ended_at);
	const todo = $derived(d?.items.filter((i) => i.kind === 'acao' && i.state !== 'feito').length ?? 0);
	const none = $derived(!!d && !d.agents.some((a) => a.connected));
	const date = $derived(new Date(`${d?.day ?? ''}T12:00:00`).toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' }));
	const time = (t: number) => new Date(t * 1000).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
</script>

<svelte:head><title>Pyle</title></svelte:head>
<svelte:document onvisibilitychange={() => document.visibilityState === 'visible' && load()} />

{#if d}
	<section class="head">
		<div>
			<h1 class="title-xl">Pyle</h1>
			<p class="label day">
				<span class="date">{date}</span>
				{#if d.ended_at}<span>encerrado às {time(d.ended_at)}</span>{:else if d.started_at}<span>começou às {time(d.started_at)}</span>{:else if d.paused}<span>horários pausados</span>{/if}
				{#if todo}<b>{todo} {todo === 1 ? 'cartão precisa' : 'cartões precisam'} de você</b>{/if}
			</p>
		</div>
		{#if isOpen}
			<button class="btn big" disabled={saving} onclick={() => go('/day/end')}>finalizar o dia</button>
		{:else}
			<button class="btn big" class:primary={!d.ended_at} disabled={saving} onclick={() => go('/day/start')}>{saving ? 'chamando os agentes…' : d.ended_at ? 'reabrir o dia' : 'iniciar o dia'}</button>
		{/if}
	</section>
	{#if err}<p class="err" role="alert">{err}</p>{/if}
	{#if none}<p class="label none">Nenhum agente está ligado ainda. <a href={resolve('/ajustes')}>Veja como ligar em Ajustes.</a></p>{/if}

	{#if d.ended_at && d.summary}
		{@const s = d.summary}
		<section class="sum" aria-label="Resumo do dia">
			<dl>
				<div><dt>tarefas concluídas</dt><dd class="num-fino">{s.done}</dd></div>
				<div><dt>cartões resolvidos</dt><dd class="num-fino">{s.acted}</dd></div>
				<div><dt>ficaram para depois</dt><dd class="num-fino">{s.pending}</dd></div>
				<div><dt>recebido hoje</dt><dd class="num-fino">{money(s.received_cents)}</dd></div>
			</dl>
			<div class="lists">
				{#if s.done_titles.length}<div><h2>Concluído</h2><ul>{#each s.done_titles as t, i (i)}<li>{t}</li>{/each}</ul></div>{/if}
				{#if s.tomorrow.length}<div><h2>Amanhã</h2><ul>{#each s.tomorrow as t, i (i)}<li>{t.title}</li>{/each}</ul></div>{/if}
			</div>
		</section>
	{/if}

	<div class="cols">
		{#each d.agents as a (a.id)}
			<AgentColumn agent={a} items={d.items.filter((i) => i.agent === a.id)} started={!!d.started_at} onchange={load} ontask={(id) => (openTask = id)} />
		{/each}
	</div>
{:else if err}
	<p class="err" role="alert">{err} <button class="btn" onclick={load}>tentar de novo</button></p>
{:else}
	<p class="meta">carregando…</p>
{/if}

{#if openTask}<TaskPanel id={openTask} onclose={() => (openTask = null)} onchange={load} />{/if}

<style>
	.head {
		display: flex;
		align-items: end;
		justify-content: space-between;
		flex-wrap: wrap;
		gap: 16px;
		padding-bottom: 14px;
		border-bottom: var(--rule);
		margin-bottom: var(--gutter);
	}
	.day {
		display: flex;
		flex-wrap: wrap;
		gap: 2px 18px;
		margin-top: clamp(14px, 1.8vw, 24px);
	}
	.date::first-letter {
		text-transform: uppercase;
	}
	.date {
		display: inline-block;
	}
	.big {
		padding: 14px 22px;
		font-size: var(--t-md);
	}
	.none,
	.err {
		margin-bottom: var(--gutter);
	}
	.err {
		color: var(--accent);
	}
	.cols {
		display: grid;
		grid-template-columns: repeat(5, minmax(0, 1fr));
		gap: var(--gutter) clamp(12px, 1.4vw, 22px);
		align-items: start;
	}
	.sum {
		margin-bottom: calc(var(--gutter) * 1.5);
	}
	dl {
		display: grid;
		grid-template-columns: repeat(3, minmax(0, 1fr)) minmax(max-content, 1.4fr); /* o dinheiro é o mais largo */
		gap: var(--gutter);
		margin: 0;
	}
	dl div {
		display: flex;
		flex-direction: column-reverse;
		justify-content: flex-end;
	}
	dt {
		font-size: var(--t-sm);
	}
	dd {
		margin: 0;
		font-size: clamp(34px, 4.6vw, 64px);
		line-height: 1;
	}
	.lists {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: var(--gutter);
		margin-top: 18px;
	}
	.lists h2 {
		font-size: var(--t-sm);
		font-weight: 700;
	}
	ul {
		margin: 4px 0 0;
		padding: 0;
		list-style: none;
		font-size: var(--t-sm);
	}
	li {
		border-top: var(--rule-soft);
		padding: 6px 0;
		overflow-wrap: anywhere;
	}
	@media (max-width: 1100px) {
		.cols {
			grid-template-columns: repeat(2, minmax(0, 1fr));
		}
	}
	@media (max-width: 640px) {
		.cols,
		.lists {
			grid-template-columns: minmax(0, 1fr);
		}
		dl {
			grid-template-columns: repeat(3, minmax(0, 1fr));
		}
		dl div:last-child {
			grid-column: 1 / -1;
		}
		.big {
			width: 100%;
			justify-content: center;
		}
	}
</style>
