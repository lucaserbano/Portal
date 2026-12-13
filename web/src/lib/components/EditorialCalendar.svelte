<script lang="ts" module>
	export type CalTheme = {
		id: string;
		title: string;
		notes: string;
		pillar: string;
		format: string;
		status: string;
		publish_at: number | null;
		cover: string | null;
		client_ok?: number | null;
		client_note?: string;
	};
</script>

<script lang="ts">
	import { api } from '#lib/api.ts';
	import { fromInput, toInput } from '#lib/model.ts';
	import { pickImage, shrink } from '#lib/image.ts';
	import { FORMATS, STATUS, formatColor, formatName, statusName } from '#lib/components/ScriptPanel.svelte';

	let {
		themes,
		onpatch,
		onopen,
		onsay = () => {}
	}: {
		themes: CalTheme[];
		onpatch: (t: CalTheme, p: Partial<CalTheme>) => Promise<void> | void;
		onopen: (t: CalTheme) => void;
		onsay?: (m: string) => void;
	} = $props();

	const WEEKDAYS = ['seg', 'ter', 'qua', 'qui', 'sex', 'sáb', 'dom'];
	const MONTHS = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
	const DEFAULT_HOUR = 18; // horário padrão ao pôr um tema num dia

	const dayStart = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
	const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
	const weekStart = (d: Date) => addDays(dayStart(d), -((d.getDay() + 6) % 7));
	const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString();
	const pad = (n: number) => String(n).padStart(2, '0');
	const hm = (t: number) => {
		const d = new Date(t * 1000);
		return `${d.getHours()}h${d.getMinutes() ? pad(d.getMinutes()) : ''}`;
	};
	const todayD = dayStart(new Date());

	let view = $state<'mes' | 'lista'>((localStorage.getItem('pyle.editorial.view') as 'mes' | 'lista') ?? 'mes');
	$effect(() => localStorage.setItem('pyle.editorial.view', view));
	let cursor = $state(new Date(todayD.getFullYear(), todayD.getMonth(), 1));
	let selected = $state<string | null>(null); // post aberto no painel
	let placing = $state<string | null>(null); // tema escolhido para pôr num dia (toque, no celular)
	let dragging = $state<string | null>(null);
	let over = $state<number | null>(null);
	let showIdeas = $state(false);
	let q = $state('');

	const live = $derived(themes.filter((t) => t.status !== 'descartado'));
	const dated = $derived(live.filter((t) => t.publish_at).sort((a, b) => a.publish_at! - b.publish_at!));
	// sem data: primeiro o que já andou (aprovado, roteirizado, design), as ideias ficam recolhidas
	const ORDER = ['design', 'roteirizado', 'aprovado', 'ideia'];
	const undated = $derived(
		live
			.filter((t) => !t.publish_at && t.status !== 'postado')
			.filter((t) => !q.trim() || t.title.toLowerCase().includes(q.trim().toLowerCase()))
			.sort((a, b) => ORDER.indexOf(a.status) - ORDER.indexOf(b.status))
	);
	const ready = $derived(undated.filter((t) => t.status !== 'ideia'));
	const ideas = $derived(undated.filter((t) => t.status === 'ideia'));

	const weeks = $derived.by(() => {
		const first = weekStart(cursor);
		const last = weekStart(new Date(cursor.getFullYear(), cursor.getMonth() + 1, 0));
		const out: Date[][] = [];
		for (let w = first; w <= last; w = addDays(w, 7)) out.push([0, 1, 2, 3, 4, 5, 6].map((i) => addDays(w, i)));
		return out;
	});
	const onDay = (d: Date) => dated.filter((t) => sameDay(new Date(t.publish_at! * 1000), d));
	const monthCount = $derived(dated.filter((t) => new Date(t.publish_at! * 1000).getMonth() === cursor.getMonth() && new Date(t.publish_at! * 1000).getFullYear() === cursor.getFullYear()).length);
	const upcoming = $derived(dated.filter((t) => t.publish_at! >= todayD.getTime() / 1000));
	const groups = $derived.by(() => {
		const m = new Map<string, CalTheme[]>();
		for (const t of upcoming) {
			const k = new Date(t.publish_at! * 1000).toDateString();
			m.set(k, [...(m.get(k) ?? []), t]);
		}
		return [...m.entries()].map(([k, ts]) => ({ d: new Date(k), ts }));
	});
	const sel = $derived(themes.find((t) => t.id === selected) ?? null);

	/** Põe o tema no dia, mantendo o horário que ele já tinha */
	async function place(id: string, d: Date) {
		const t = themes.find((x) => x.id === id);
		if (!t) return;
		const old = t.publish_at ? new Date(t.publish_at * 1000) : null;
		const at = new Date(d.getFullYear(), d.getMonth(), d.getDate(), old ? old.getHours() : DEFAULT_HOUR, old ? old.getMinutes() : 0);
		placing = null;
		await onpatch(t, { publish_at: Math.floor(at.getTime() / 1000) });
		selected = id;
	}
	function dayClick(d: Date) {
		if (placing) place(placing, d);
	}
	function move(n: number) {
		cursor = new Date(cursor.getFullYear(), cursor.getMonth() + n, 1);
	}

	async function cover(t: CalTheme) {
		const f = await pickImage();
		if (!f) return;
		try {
			const img = await shrink(f);
			const fd = new FormData();
			fd.append('file', img, img.name);
			const r = await api<{ url: string }>(`/themes/${t.id}/cover`, { method: 'POST', body: fd });
			t.cover = r.url;
			onsay('capa salva');
		} catch (e) {
			onsay((e as Error).message);
		}
	}
	async function removeCover(t: CalTheme) {
		await api(`/themes/${t.id}/cover`, { method: 'DELETE' });
		t.cover = null;
	}
</script>

{#snippet chip(t: CalTheme, compact = false)}
	<button
		class="post"
		class:sel={selected === t.id}
		class:done={t.status === 'postado'}
		style:--fc={formatColor(t.format)}
		draggable="true"
		ondragstart={(e) => ((dragging = t.id), e.dataTransfer?.setData('text/plain', t.id))}
		ondragend={() => ((dragging = null), (over = null))}
		onclick={(e) => {
			e.stopPropagation();
			// escolhendo um tema para pôr num dia: tocar num post do dia também vale como tocar no dia
			if (placing) place(placing, new Date(t.publish_at! * 1000));
			else selected = selected === t.id ? null : t.id;
		}}
		title="{t.title} ({formatName(t.format)}, {statusName(t.status)})"
	>
		{#if !compact && t.cover}<img src={t.cover} alt="" />{/if}
		<span class="tm">{hm(t.publish_at!)}</span>
		<span class="tt">{t.title}</span>
	</button>
{/snippet}

<div class="ed">
	<div class="bar">
		<h2 class="title-lg">{view === 'mes' ? `${MONTHS[cursor.getMonth()]} ${cursor.getFullYear()}` : 'próximas publicações'}</h2>
		<div class="ctrl">
			{#if view === 'mes'}
				<span class="meta">{monthCount} {monthCount === 1 ? 'post' : 'posts'}</span>
				<button class="arrow" onclick={() => move(-1)} aria-label="Mês anterior">←</button>
				<button class="link" onclick={() => (cursor = new Date(todayD.getFullYear(), todayD.getMonth(), 1))}>hoje</button>
				<button class="arrow" onclick={() => move(1)} aria-label="Próximo mês">→</button>
			{/if}
			<span class="seg">
				<button class:on={view === 'mes'} onclick={() => (view = 'mes')}>mês</button>
				<button class:on={view === 'lista'} onclick={() => (view = 'lista')}>lista</button>
			</span>
		</div>
	</div>

	{#if placing}
		{@const p = themes.find((t) => t.id === placing)}
		<p class="placing">Toque no dia para publicar “{p?.title}”. <button class="link" onclick={() => (placing = null)}>cancelar</button></p>
	{/if}

	<div class="layout">
		<div class="main">
			{#if view === 'mes'}
				<div class="month" class:placing={!!placing}>
					{#each WEEKDAYS as w (w)}<span class="wd meta">{w}</span>{/each}
					{#each weeks as week (week[0].getTime())}
						{#each week as d (d.getTime())}
							{@const ps = onDay(d)}
							<div
								class="day"
								class:out={d.getMonth() !== cursor.getMonth()}
								class:today={sameDay(d, todayD)}
								class:over={over === d.getTime()}
								role="button"
								tabindex="-1"
								onclick={() => dayClick(d)}
								onkeydown={(e) => e.key === 'Enter' && dayClick(d)}
								ondragover={(e) => (e.preventDefault(), (over = d.getTime()))}
								ondragleave={() => over === d.getTime() && (over = null)}
								ondrop={(e) => {
									e.preventDefault();
									over = null;
									const id = e.dataTransfer?.getData('text/plain') || dragging;
									if (id) place(id, d);
								}}
							>
								<span class="num">{d.getDate()}</span>
								{#each ps as t (t.id)}{@render chip(t)}{/each}
							</div>
						{/each}
					{/each}
				</div>
			{:else}
				<ul class="list">
					{#each groups as g (g.d.getTime())}
						<li>
							<h3 class="label">{g.d.toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' })}</h3>
							{#each g.ts as t (t.id)}
								<button class="lrow" class:sel={selected === t.id} style:--fc={formatColor(t.format)} onclick={() => (selected = selected === t.id ? null : t.id)}>
									{#if t.cover}<img src={t.cover} alt="" />{:else}<i class="sq"></i>{/if}
									<span class="meta">{hm(t.publish_at!)}</span>
									<span class="tt">{t.title}</span>
									<span class="meta"><b class="fname">{formatName(t.format)}</b> {statusName(t.status)}</span>
								</button>
							{/each}
						</li>
					{:else}
						<li class="meta empty">Nada agendado daqui para a frente. Arraste um tema da coluna “sem data” para um dia do calendário.</li>
					{/each}
				</ul>
			{/if}

			{#if sel}
				<div class="panel" style:--fc={formatColor(sel.format)}>
					<div class="ph">
						<button class="cover" onclick={() => cover(sel)} aria-label="Capa do post">
							{#if sel.cover}<img src={sel.cover} alt="" />{:else}<span>+ capa</span>{/if}
						</button>
						{#if sel.cover}<button class="link" onclick={() => removeCover(sel)}>tirar capa</button>{/if}
					</div>
					<div class="pf">
						<p class="tt">{sel.title}</p>
						{#if sel.notes}<p class="meta notes">{sel.notes}</p>{/if}
						{#if sel.client_ok === 1 || sel.client_note}
							<p class="cresp"><b>{sel.client_ok === 1 ? '✓ aprovado pelo cliente' : 'o cliente pediu ajuste'}</b>{#if sel.client_note}: {sel.client_note}{/if}</p>
						{/if}
						<label class="label"
							>publicar em
							<input
								type="datetime-local"
								class="field"
								value={toInput(sel.publish_at)}
								onchange={(e) => {
									const v = fromInput(e.currentTarget.value);
									if (v) onpatch(sel, { publish_at: v });
								}}
							/>
						</label>
						<div class="row">
							<select value={sel.format} onchange={(e) => onpatch(sel, { format: e.currentTarget.value })} aria-label="Formato">
								{#each FORMATS as [v, n] (v)}<option value={v}>{n}</option>{/each}
							</select>
							<select value={sel.status} onchange={(e) => onpatch(sel, { status: e.currentTarget.value })} aria-label="Status">
								{#each STATUS as [v, n] (v)}<option value={v}>{n}</option>{/each}
							</select>
						</div>
						<div class="row">
							<button class="btn" onclick={() => onopen(sel)}>abrir o tema</button>
							{#if sel.publish_at}<button class="link danger" onclick={() => (onpatch(sel, { publish_at: null }), (selected = null))}>tirar do calendário</button>{/if}
							<button class="link" onclick={() => (selected = null)}>fechar</button>
						</div>
					</div>
				</div>
			{/if}
		</div>

		<aside class="side">
			<h3 class="label">sem data <span class="meta">{undated.length}</span></h3>
			<p class="meta hint">Arraste para um dia, ou toque no tema e depois no dia.</p>
			<input class="field" placeholder="buscar tema" bind:value={q} />
			<ul class="undated">
				{#each ready as t (t.id)}
					<li>
						<button
							class="u"
							class:on={placing === t.id}
							style:--fc={formatColor(t.format)}
							draggable="true"
							ondragstart={(e) => ((dragging = t.id), e.dataTransfer?.setData('text/plain', t.id))}
							ondragend={() => ((dragging = null), (over = null))}
							onclick={() => (placing = placing === t.id ? null : t.id)}
						>
							<span class="tt">{t.title}</span>
							<span class="meta"><b class="fname">{formatName(t.format)}</b> {statusName(t.status)}</span>
						</button>
					</li>
				{/each}
				{#if ideas.length}
					<li><button class="link more" onclick={() => (showIdeas = !showIdeas)}>{showIdeas ? 'esconder' : 'mostrar'} ideias ({ideas.length})</button></li>
					{#if showIdeas}
						{#each ideas.slice(0, 80) as t (t.id)}
							<li>
								<button
									class="u idea"
									class:on={placing === t.id}
									style:--fc={formatColor(t.format)}
									draggable="true"
									ondragstart={(e) => ((dragging = t.id), e.dataTransfer?.setData('text/plain', t.id))}
									ondragend={() => ((dragging = null), (over = null))}
									onclick={() => (placing = placing === t.id ? null : t.id)}
								>
									<span class="tt">{t.title}</span>
									<span class="meta"><b class="fname">{formatName(t.format)}</b></span>
								</button>
							</li>
						{/each}
						{#if ideas.length > 80}<li class="meta">+{ideas.length - 80}: use a busca</li>{/if}
					{/if}
				{/if}
				{#if !undated.length}<li class="meta">Todos os temas já têm data.</li>{/if}
			</ul>
		</aside>
	</div>
</div>

<style>
	.ed {
		display: grid;
		gap: 12px;
	}
	.bar {
		display: flex;
		justify-content: space-between;
		align-items: end;
		gap: 10px;
		flex-wrap: wrap;
	}
	.title-lg {
		font-size: var(--t-lg);
		font-weight: 700;
		line-height: 1;
	}
	.ctrl {
		display: flex;
		gap: 10px;
		align-items: center;
		flex-wrap: wrap;
	}
	.arrow {
		background: none;
		border: var(--rule);
		width: 34px;
		height: 30px;
		cursor: pointer;
		font-size: 15px;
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
	.seg {
		display: flex;
	}
	.seg button {
		border: var(--rule);
		margin-left: -1px;
		background: var(--white);
		padding: 5px 10px;
		font-size: var(--t-sm);
		cursor: pointer;
	}
	.seg button.on {
		background: var(--black);
		color: var(--white);
	}
	.placing {
		background: var(--black);
		color: var(--white);
		padding: 8px 12px;
		font-size: var(--t-sm);
	}
	.placing .link {
		color: var(--white);
	}
	.layout {
		display: grid;
		grid-template-columns: minmax(0, 1fr) 260px;
		gap: 18px;
		align-items: start;
	}
	.main {
		display: grid;
		gap: 14px;
		min-width: 0;
	}
	.month {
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
		min-height: 96px;
		padding: 4px;
		border-right: var(--rule);
		border-bottom: var(--rule);
		display: flex;
		flex-direction: column;
		gap: 3px;
		min-width: 0;
		background: var(--white);
	}
	.day.out {
		background: var(--code-bg);
	}
	.day.out .num {
		color: var(--grey);
	}
	.day.today .num {
		background: var(--accent);
		color: #fff;
		padding: 0 4px;
	}
	.day.over {
		outline: 2px solid var(--accent);
		outline-offset: -2px;
	}
	.month.placing .day {
		cursor: copy;
	}
	@media (hover: hover) {
		.month.placing .day:hover {
			outline: 2px solid var(--accent);
			outline-offset: -2px;
		}
	}
	.num {
		font-size: var(--t-xs);
		align-self: flex-start;
		font-variant-numeric: tabular-nums;
	}
	.post {
		display: grid;
		grid-template-columns: auto 1fr;
		align-items: center;
		gap: 0 4px;
		width: 100%;
		text-align: left;
		background: color-mix(in srgb, var(--fc) 14%, var(--white));
		border: 0;
		border-left: 3px solid var(--fc);
		padding: 2px 4px;
		font-size: 11px;
		line-height: 1.2;
		cursor: grab;
		color: var(--black);
		min-width: 0;
	}
	.post img {
		grid-column: 1 / -1;
		width: 100%;
		aspect-ratio: 3 / 4;
		object-fit: cover;
		margin-bottom: 2px;
		max-height: 70px;
	}
	.post .tm {
		font-weight: 700;
		font-variant-numeric: tabular-nums;
	}
	.post .tt {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.post.sel {
		background: var(--fc);
		color: #fff;
	}
	.post.done .tt {
		text-decoration: line-through;
	}
	.panel {
		display: grid;
		grid-template-columns: 120px 1fr;
		gap: 14px;
		border: var(--rule);
		border-top: 4px solid var(--fc);
		padding: 12px;
		background: var(--white);
	}
	.ph {
		display: grid;
		gap: 6px;
		align-content: start;
	}
	.cover {
		width: 120px;
		aspect-ratio: 3 / 4;
		padding: 0;
		border: 1px dashed var(--grey);
		background: var(--code-bg);
		cursor: pointer;
		color: var(--grey);
		overflow: hidden;
	}
	.cover img {
		width: 100%;
		height: 100%;
		object-fit: cover;
		display: block;
	}
	.pf {
		display: grid;
		gap: 10px;
		align-content: start;
		min-width: 0;
	}
	.pf .tt {
		font-size: var(--t-md);
		font-weight: 700;
	}
	.notes {
		white-space: pre-wrap;
	}
	.cresp {
		font-size: var(--t-sm);
		border-left: 3px solid var(--accent);
		padding-left: 8px;
		white-space: pre-wrap;
	}
	.pf label {
		display: grid;
		gap: 4px;
	}
	.row {
		display: flex;
		gap: 10px;
		align-items: center;
		flex-wrap: wrap;
	}
	select {
		border: var(--rule);
		border-radius: 0;
		background: var(--white);
		padding: 7px;
		font-size: var(--t-sm);
	}
	.list {
		list-style: none;
		margin: 0;
		padding: 0;
		display: grid;
		gap: 14px;
	}
	.list h3 {
		margin-bottom: 4px;
	}
	.lrow {
		display: grid;
		grid-template-columns: 36px 44px 1fr auto;
		gap: 10px;
		align-items: center;
		width: 100%;
		padding: 6px 0;
		background: none;
		border: 0;
		border-bottom: var(--rule-soft);
		text-align: left;
		cursor: pointer;
		color: var(--black);
	}
	.lrow img,
	.lrow .sq {
		width: 36px;
		aspect-ratio: 3 / 4;
		object-fit: cover;
		display: block;
		background: var(--fc);
	}
	.lrow.sel .tt {
		text-decoration: underline;
		text-decoration-color: var(--accent);
	}
	.fname {
		color: var(--fc);
		font-weight: 600;
	}
	.side {
		display: grid;
		gap: 8px;
		border-left: var(--rule);
		padding-left: 14px;
		max-height: 760px;
		overflow: auto;
	}
	.hint {
		font-size: var(--t-xs);
	}
	.undated {
		list-style: none;
		margin: 0;
		padding: 0;
		display: grid;
		gap: 4px;
	}
	.u {
		display: grid;
		gap: 2px;
		width: 100%;
		text-align: left;
		padding: 6px 8px;
		background: var(--white);
		border: var(--rule-soft);
		border-left: 3px solid var(--fc);
		cursor: grab;
		color: var(--black);
		font-size: var(--t-sm);
	}
	.u.on {
		background: var(--black);
		color: var(--white);
	}
	.u.idea {
		opacity: 0.85;
	}
	.more {
		margin: 6px 0;
	}
	.empty {
		padding: 10px 0;
	}
	@media (max-width: 900px) {
		.layout {
			grid-template-columns: 1fr;
		}
		.side {
			border-left: 0;
			padding-left: 0;
			border-top: var(--rule);
			padding-top: 12px;
			max-height: 420px;
		}
	}
	@media (max-width: 600px) {
		.day {
			min-height: 64px;
			padding: 2px;
		}
		.post {
			grid-template-columns: 1fr;
			padding: 2px;
			font-size: 10px;
		}
		.post .tm {
			display: none;
		}
		.post img {
			display: none;
		}
		.panel {
			grid-template-columns: 90px 1fr;
		}
		.cover {
			width: 90px;
		}
		.lrow {
			grid-template-columns: 36px 40px 1fr;
		}
		.lrow > :last-child {
			grid-column: 3;
		}
	}
</style>
