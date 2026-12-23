<script lang="ts">
	// Escolher um horário: primeiro o dia, depois a hora. Sempre no horário de Brasília.
	import { dayKey, dayText, hour } from '#lib/pub.ts';
	let { slots, value = $bindable(null) }: { slots: number[]; value?: number | null } = $props();

	const byDay = $derived.by(() => {
		const m = new Map<string, number[]>();
		for (const s of slots) m.set(dayKey(s), [...(m.get(dayKey(s)) ?? []), s]);
		return m;
	});
	const months = $derived([...new Set([...byDay.keys()].map((d) => d.slice(0, 7)))]);
	let picked = $state('');
	const day = $derived(byDay.has(picked) ? picked : '');
	let asked = $state('');
	const month = $derived(months.includes(asked) ? asked : (months[0] ?? ''));
	const at = $derived(months.indexOf(month));
	// semanas de segunda a domingo que cobrem o mês
	const cells = $derived.by(() => {
		if (!month) return [];
		const [y, m] = month.split('-').map(Number);
		const pad = (new Date(Date.UTC(y, m - 1, 1)).getUTCDay() + 6) % 7;
		const count = new Date(Date.UTC(y, m, 0)).getUTCDate();
		return [...Array(pad).fill(null), ...Array.from({ length: count }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`)] as (string | null)[];
	});
	const away = Intl.DateTimeFormat().resolvedOptions().timeZone;
	const elsewhere = $derived(!!slots.length && hour(slots[0]) !== hour(slots[0], away));
	function choose(d: string) {
		picked = d;
		value = null;
	}
</script>

<div class="pick">
	<div class="cal">
		<div class="mh">
			<b>{month ? dayText(`${month}-15`, { month: 'long', year: 'numeric' }) : ''}</b>
			{#if months.length > 1}
				<span>
					<button type="button" class="nav" aria-label="mês anterior" disabled={at <= 0} onclick={() => (asked = months[at - 1])}>←</button>
					<button type="button" class="nav" aria-label="próximo mês" disabled={at >= months.length - 1} onclick={() => (asked = months[at + 1])}>→</button>
				</span>
			{/if}
		</div>
		<div class="days">
			{#each ['seg', 'ter', 'qua', 'qui', 'sex', 'sáb', 'dom'] as w (w)}<span class="wd">{w}</span>{/each}
			{#each cells as d, i (d ?? `x${i}`)}
				{#if !d}<span></span>
				{:else if byDay.has(d)}
					<button type="button" class="d" class:on={d === day} aria-pressed={d === day} aria-label={dayText(d, { weekday: 'long', day: 'numeric', month: 'long' })} onclick={() => choose(d)}>{+d.slice(8)}</button>
				{:else}<span class="d off">{+d.slice(8)}</span>{/if}
			{/each}
		</div>
	</div>
	<div class="times">
		{#if day}
			<b class="first">{dayText(day, { weekday: 'long', day: 'numeric', month: 'long' })}</b>
			<div class="ts">
				{#each byDay.get(day) ?? [] as s (s)}
					<button type="button" class="t" class:on={value === s} aria-pressed={value === s} onclick={() => (value = s)}>
						{hour(s)}{#if elsewhere}<small>{hour(s, away)} aí</small>{/if}
					</button>
				{/each}
			</div>
		{:else}<p>Escolha um dia para ver os horários.</p>{/if}
		<p class="tz">Horário de Brasília{elsewhere ? `. Ao lado, a hora no fuso do seu aparelho (${away.split('/').pop()?.replace(/_/g, ' ')})` : ''}.</p>
	</div>
</div>

<style>
	.pick {
		display: grid;
		grid-template-columns: minmax(0, 420px) minmax(0, 1fr);
		gap: 28px;
	}
	.mh {
		display: flex;
		justify-content: space-between;
		align-items: center;
		min-height: 44px;
	}
	b::first-letter {
		text-transform: uppercase;
	}
	.nav {
		width: 44px;
		height: 44px;
		background: none;
		border: 0;
		cursor: pointer;
		font-size: 18px;
	}
	.nav:disabled {
		opacity: 0.25;
		cursor: default;
	}
	.days {
		display: grid;
		grid-template-columns: repeat(7, minmax(0, 1fr));
		gap: 2px;
	}
	.wd {
		text-align: center;
		font-size: var(--t-xs);
		padding: 4px 0;
	}
	.d {
		height: 44px;
		display: grid;
		place-items: center;
		border: var(--rule);
		background: none;
		cursor: pointer;
		font-weight: 700;
		font-variant-numeric: tabular-nums;
		padding: 0;
	}
	.d.off {
		border-color: transparent;
		font-weight: 400;
		opacity: 0.4;
		cursor: default;
	}
	.on {
		background: var(--accent);
		border-color: var(--accent);
		color: var(--on-accent, #fff);
	}
	.times {
		display: grid;
		gap: 12px;
		align-content: start;
	}
	.first {
		min-height: 44px;
		display: block;
		line-height: 44px;
	}
	.ts {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(104px, 1fr));
		gap: 8px;
	}
	.t {
		min-height: 48px;
		border: var(--rule);
		background: none;
		cursor: pointer;
		font-weight: 700;
		font-variant-numeric: tabular-nums;
	}
	.t.on {
		background: var(--accent);
	}
	small {
		display: block;
		font-weight: 400;
	}
	.tz {
		font-size: var(--t-sm);
		color: var(--grey);
	}
	@media (max-width: 720px) {
		.pick {
			grid-template-columns: minmax(0, 1fr);
			gap: 14px;
		}
	}
</style>
