<script lang="ts">
	import PageBg from '#lib/components/PageBg.svelte';
	import { resolve } from '$app/paths';
	import { api } from '#lib/api.ts';
	import Doodle from '#lib/components/Doodle.svelte';
	import { plural } from '#lib/model.ts';
	import BoardChecklists from '#lib/components/BoardChecklists.svelte';
	import TaskPanel from '#lib/components/TaskPanel.svelte';

	type Board = { id: string; name: string; lists: number; open_tasks: number; late_tasks: number };

	let data = $state(api<{ boards: Board[]; inbox: number }>('/boards'));
	let newBoard = $state('');
	// "checklists": os checklists de todos os quadros de uma vez (como no quadro, mas de todos)
	let view = $state<'quadros' | 'checklists'>('quadros');
	let openTask = $state<string | null>(null);
	let reload = $state(0);

	async function createBoard(e: SubmitEvent) {
		e.preventDefault();
		if (!newBoard.trim()) return;
		await api('/boards', { method: 'POST', body: JSON.stringify({ name: newBoard }) });
		newBoard = '';
		data = api<{ boards: Board[]; inbox: number }>('/boards');
	}

	const today = new Date().toLocaleDateString('pt-BR', {
		weekday: 'long',
		day: 'numeric',
		month: 'long'
	});
</script>

<PageBg kind="comprimidos" />

<section class="grid head">
	<h1 class="title-xl">Quadros</h1>
	<p class="meta date">
		<span>{today}</span>
		<button class="link" onclick={() => (view = view === 'quadros' ? 'checklists' : 'quadros')} aria-pressed={view === 'checklists'}
			>{view === 'quadros' ? 'checklists' : 'quadros'}</button
		>
	</p>
</section>

{#if view === 'checklists'}
	<section class="cl">
		{#key reload}<BoardChecklists onopen={(tid) => (openTask = tid)} />{/key}
	</section>
	{#if openTask}
		<TaskPanel id={openTask} onclose={() => (openTask = null)} onchange={() => reload++} />
	{/if}
{:else}
{#await data}
	<p class="meta">carregando…</p>
{:then { boards, inbox }}
	<section class="grid boards">
		<a class="box inbox" href={resolve('/inbox')}>
			<Doodle name="inbox" />
			<span class="name">Inbox</span>
			<span class="meta">{inbox} {inbox === 1 ? 'tarefa' : 'tarefas'} sem destino</span>
		</a>
		{#each boards as b (b.id)}
			<a class="box board" href={resolve('/b/[id]', { id: b.id })}>
				<span class="name">{b.name}</span>
				<span class="meta counts">
					<span>{b.lists} cards</span>
					<span class="open">{plural(b.open_tasks, 'aberta')}</span>
					<span class:late={b.late_tasks > 0}>{plural(b.late_tasks, 'atrasada')}</span>
				</span>
			</a>
		{/each}
		<form class="box newboard" onsubmit={createBoard}>
			<input class="field" placeholder="+ novo quadro" bind:value={newBoard} aria-label="Nome do novo quadro" />
			{#if newBoard.trim()}<button class="btn">criar</button>{/if}
		</form>
	</section>
{:catch err}
	<p class="err" role="alert">{err.message}</p>
{/await}
{/if}

<style>
	.head {
		align-items: end;
		padding-bottom: 14px;
		border-bottom: var(--rule);
		margin-bottom: var(--gutter);
	}
	.head h1 {
		grid-column: 1 / span 8;
	}
	.date {
		color: var(--black); /* sobre os comprimidos o cinza some */
		grid-column: 9 / span 4;
		justify-self: end;
		display: flex;
		gap: 16px;
		align-items: baseline;
	}
	.link {
		background: none;
		border: 0;
		padding: 0;
		font: inherit;
		color: var(--black);
		cursor: pointer;
		text-decoration: underline;
		text-underline-offset: 3px;
	}
	.link:hover {
		color: var(--accent);
	}
	/* sobre os comprimidos: fundo liso para o texto dos checklists ficar legível */
	.cl {
		background: var(--white);
		padding: 14px 16px 18px;
	}
	.board {
		min-height: 150px;
	}
	.box {
		grid-column: span 4;
		display: flex;
		flex-direction: column;
		justify-content: space-between;
		gap: 24px;
		padding: 16px;
		text-decoration: none;
		transition: background 0.12s;
	}
	/* inverter ao passar o mouse só onde há mouse: no celular o último quadro tocado ficava invertido */
	@media (hover: hover) {
		.box:hover {
			background: var(--black);
			color: var(--white);
		}
		.box:hover .meta {
			color: var(--white);
		}
		.inbox:hover {
			background: var(--white);
			color: var(--black);
		}
		.inbox:hover .meta {
			color: var(--black);
		}
	}
	/* a Inbox ao contrário dos quadros: escura de dia, clara à noite */
	.inbox {
		background: var(--black);
		color: var(--white);
		border-color: var(--black);
	}
	.inbox .meta {
		color: var(--white);
		opacity: 0.75;
	}
	.inbox {
		grid-column: span 12;
		flex-direction: row;
		align-items: center;
		justify-content: flex-start;
		min-height: 0;
		gap: 16px;
	}
	.inbox .meta {
		margin-left: auto;
	}
	.name {
		font-size: var(--t-lg);
		letter-spacing: -0.01em;
	}
	.counts {
		display: flex;
		gap: 16px;
		flex-wrap: wrap;
	}
	.open {
		font-weight: 700;
	}
	.late {
		color: var(--accent);
	}
	@media (hover: hover) {
		.box:hover .late {
			color: var(--accent);
		}
	}
	.newboard {
		min-height: 150px;
		border-style: dashed;
		border-color: var(--grey);
		justify-content: flex-start;
	}
	@media (hover: hover) {
		.newboard:hover {
			background: var(--white);
			color: var(--black);
		}
	}
	.newboard .btn {
		align-self: flex-start;
	}
	.err {
		color: var(--accent);
	}
	@media (max-width: 1000px) {
		.box {
			grid-column: span 6;
		}
	}
	@media (max-width: 600px) {
		.box,
		.inbox {
			grid-column: span 12;
		}
		.date {
			grid-column: 1 / -1;
			justify-self: start;
		}
	}
	@media (max-width: 600px) {
		.title-xl {
			font-size: clamp(40px, 12vw, 64px);
		}
	}
</style>
