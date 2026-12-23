<script lang="ts" module>
	export type Project = {
		name: string;
		start_on: string | null;
		end_on: string | null;
		status: 'atrasado' | 'adiantado' | 'em dia' | 'concluido';
		current: number;
		stages: { name: string; start_on: string | null; end_on: string | null; done_on: string | null; note: string }[];
	};
	export const STATUS_TEXT = { atrasado: 'atrasado', adiantado: 'adiantado', 'em dia': 'em dia', concluido: 'concluído' };
</script>

<script lang="ts">
	// Linha do tempo do projeto, como o cliente vê
	import { dayText } from '#lib/pub.ts';
	let { project }: { project: Project } = $props();
	const short = (d: string) => dayText(d, { day: 'numeric', month: 'short' });
	const span = (s: Project['stages'][number]) =>
		s.done_on ? `concluída em ${short(s.done_on)}` : s.start_on && s.end_on ? `${short(s.start_on)} a ${short(s.end_on)}` : s.end_on ? `até ${short(s.end_on)}` : s.start_on ? `a partir de ${short(s.start_on)}` : 'data a definir';
</script>

<section class="tl">
	<header>
		<h2 class="title-lg">{project.name}</h2>
		<span class="status" class:late={project.status === 'atrasado'}>{STATUS_TEXT[project.status]}</span>
	</header>
	{#if project.end_on && project.status !== 'concluido'}<p class="label">Previsão de entrega: {dayText(project.end_on)}</p>{/if}
	{#if project.stages.length}
		<ol>
			{#each project.stages as s, i (i)}
				<li class:done={!!s.done_on} class:now={i === project.current} aria-current={i === project.current ? 'step' : undefined}>
					<span class="dot" aria-hidden="true">{s.done_on ? '✓' : i + 1}</span>
					<div>
						<b>{s.name}</b>
						<p class="when">{span(s)}</p>
						{#if s.note}<p class="note">{s.note}</p>{/if}
					</div>
				</li>
			{/each}
		</ol>
	{/if}
</section>

<style>
	.tl {
		display: grid;
		gap: 12px;
	}
	header {
		display: flex;
		flex-wrap: wrap;
		gap: 8px 14px;
		align-items: center;
	}
	.status {
		border: 1px solid currentColor;
		padding: 3px 8px;
		font-size: var(--t-sm);
	}
	.status.late {
		background: var(--black);
		color: var(--white);
	}
	ol {
		list-style: none;
		margin: 6px 0 0;
		padding: 0;
		display: grid;
		grid-auto-flow: column;
		grid-auto-columns: minmax(0, 1fr);
	}
	li {
		display: grid;
		gap: 10px;
		align-content: start;
		padding-right: 14px;
		position: relative;
	}
	li::before {
		content: '';
		position: absolute;
		top: 14px;
		left: 0;
		right: 0;
		border-top: 1px solid var(--black);
	}
	li:last-child::before {
		right: auto;
		width: 28px;
	}
	.dot {
		position: relative;
		width: 28px;
		height: 28px;
		display: grid;
		place-items: center;
		border: var(--rule);
		background: var(--white);
		font-size: var(--t-sm);
		font-weight: 700;
	}
	.done .dot {
		background: var(--black);
		color: var(--white);
	}
	.now .dot {
		background: var(--accent);
		border-color: var(--accent);
		color: var(--on-accent, #fff);
	}
	.when,
	.note {
		font-size: var(--t-sm);
	}
	.when {
		color: var(--grey);
	}
	.note {
		white-space: pre-wrap;
		margin-top: 4px;
	}
	@media (max-width: 720px) {
		ol {
			grid-auto-flow: row;
		}
		li {
			grid-template-columns: 28px 1fr;
			gap: 14px;
			padding: 0 0 18px;
		}
		li::before {
			top: 0;
			bottom: 0;
			left: 14px;
			right: auto;
			border-top: 0;
			border-left: 1px solid var(--black);
		}
		li:last-child::before {
			display: none;
		}
	}
</style>
