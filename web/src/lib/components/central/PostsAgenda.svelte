<script lang="ts">
	// Calendário dos posts (este mês e o próximo) e o perfil hoje e daqui a alguns dias: link /r e central
	import IgPreview from '#lib/components/IgPreview.svelte';
	import MonthCalendar from '#lib/components/MonthCalendar.svelte';
	import type { Report } from '#lib/metrics.ts';
	let { agenda: ag, handle, palette }: { agenda: NonNullable<Report['agenda']>; handle: string; palette: string[] | null } = $props();
	let aheadDays = $state(30);
	const months = (() => {
		const d = new Date();
		return [new Date(d.getFullYear(), d.getMonth(), 1), new Date(d.getFullYear(), d.getMonth() + 1, 1)];
	})();
</script>

<section class="blk">
	<h2 class="label h">Agenda</h2>
	<div class="cals">
		{#each months as m (m.getTime())}<MonthCalendar month={m} posts={ag.themes} {palette} />{/each}
	</div>
</section>
<section class="blk">
	<h2 class="label h">
		Perfil {ag.today ? 'hoje × ' : ''}em
		<span class="ahead">{#each [7, 14, 30] as d (d)}<button class:on={aheadDays === d} onclick={() => (aheadDays = d)}>{d}</button>{/each}</span>
		dias
	</h2>
	<div class="igpair" class:one={!ag.today}>
		{#if ag.today}
			<div>
				<h3 class="label">hoje</h3>
				<IgPreview
					profile={{ ...ag.today.profile, highlights: [], pinned: [null, null, null], pinned_refs: ag.today.pinned }}
					handle={handle}
					posts={ag.themes}
					real={ag.today.posts}
					mode="hoje"
					{palette}
				/>
			</div>
		{/if}
		<div>
			<h3 class="label">em {aheadDays} dias</h3>
			<IgPreview
				profile={{ ...ag.profile, avatar: ag.profile.avatar ?? ag.today?.profile.avatar ?? null }}
				handle={handle}
				posts={ag.themes}
				real={ag.today?.posts ?? null}
				mode={ag.today ? '30d' : 'plano'}
				days={aheadDays}
				{palette}
			/>
		</div>
	</div>
</section>

<style>
	.blk {
		display: grid;
		gap: 14px;
	}
	.h {
		font-weight: 700;
		display: flex;
		gap: 10px;
		align-items: baseline;
		border-bottom: var(--rule);
		padding-bottom: 6px;
	}
	.cals {
		display: grid;
		gap: 28px;
	}
	.igpair {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 420px));
		gap: 32px;
		align-items: start;
	}
	.igpair h3 {
		margin: 0 0 6px;
	}
	@media (max-width: 900px) {
		.igpair {
			grid-template-columns: minmax(0, 420px);
		}
	}
	.ahead {
		display: inline-flex;
		gap: 8px;
	}
	.ahead button {
		background: none;
		border: 0;
		padding: 0;
		cursor: pointer;
		color: var(--grey);
		font: inherit;
	}
	.ahead button.on {
		color: var(--black);
		text-decoration: underline;
		text-decoration-color: var(--accent);
		text-decoration-thickness: 2px;
		text-underline-offset: 4px;
	}
</style>
