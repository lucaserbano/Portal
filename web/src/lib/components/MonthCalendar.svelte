<script lang="ts">
	// Calendário só para ver (link da cliente): os posts de um mês, dia a dia, com a cor do formato
	import { formatTint } from '#lib/brand.ts';
	import { formatColor, formatName } from '#lib/components/ScriptPanel.svelte';

	type Post = { id: string; title: string; format: string; publish_at: number | null; cover: string | null };
	let { month, posts, palette = null }: { month: Date; posts: Post[]; palette?: string[] | null } = $props();

	const WEEKDAYS = ['seg', 'ter', 'qua', 'qui', 'sex', 'sáb', 'dom'];
	// semanas completas (seg a dom) que cobrem o mês
	const days = $derived.by(() => {
		const y = month.getFullYear(), m = month.getMonth();
		const offset = (new Date(y, m, 1).getDay() + 6) % 7;
		const count = Math.ceil((offset + new Date(y, m + 1, 0).getDate()) / 7) * 7;
		return Array.from({ length: count }, (_, i) => new Date(y, m, 1 - offset + i));
	});
	const same = (a: Date, b: Date) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
	const onDay = (d: Date) => posts.filter((p) => p.publish_at && same(new Date(p.publish_at * 1000), d));
	const hm = (t: number) => new Date(t * 1000).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
	const today = new Date();
	function style(f: string) {
		const t = formatTint(f, palette);
		return t ? `background: ${t.bg}; color: ${t.ink}` : `background: ${formatColor(f)}; color: #fff`;
	}
</script>

<div class="cal">
	<h3 class="label">{month.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' })}</h3>
	<div class="mgrid">
		{#each WEEKDAYS as w (w)}<span class="wd meta">{w}</span>{/each}
		{#each days as d (d.getTime())}
			<div class="day" class:out={d.getMonth() !== month.getMonth()} class:today={same(d, today)}>
				<span class="n">{d.getDate()}</span>
				{#if d.getMonth() === month.getMonth()}
					{#each onDay(d) as p (p.id)}
						<span class="post" style={style(p.format)} title="{formatName(p.format)}: {p.title}"><b>{hm(p.publish_at!)}</b> {p.title}</span>
					{/each}
				{/if}
			</div>
		{/each}
	</div>
</div>

<style>
	.cal {
		display: grid;
		gap: 8px;
	}
	.cal h3 {
		margin: 0;
		font-weight: 700;
	}
	.cal h3::first-letter {
		text-transform: uppercase;
	}
	.mgrid {
		display: grid;
		grid-template-columns: repeat(7, minmax(0, 1fr));
		border-top: var(--rule);
		border-left: var(--rule);
	}
	.wd {
		padding: 4px 6px;
		border-right: var(--rule);
		border-bottom: var(--rule);
	}
	.day {
		min-height: 84px;
		padding: 4px;
		border-right: var(--rule);
		border-bottom: var(--rule);
		display: flex;
		flex-direction: column;
		gap: 3px;
		min-width: 0;
	}
	.day.out {
		background: var(--grey-light);
		opacity: 0.5;
	}
	.n {
		font-size: var(--t-sm);
	}
	.today .n {
		background: var(--accent);
		color: var(--on-accent, #fff);
		padding: 0 4px;
		align-self: start;
	}
	.post {
		font-size: 11px;
		line-height: 1.25;
		padding: 2px 4px;
		overflow: hidden;
		display: -webkit-box;
		-webkit-line-clamp: 3;
		line-clamp: 3;
		-webkit-box-orient: vertical;
		overflow-wrap: anywhere;
	}
	@media (max-width: 640px) {
		.day {
			min-height: 56px;
			padding: 2px;
		}
		.post {
			font-size: 9px;
			-webkit-line-clamp: 2;
			line-clamp: 2;
		}
		.post b {
			display: none;
		}
	}
</style>
