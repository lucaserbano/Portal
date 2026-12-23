<script lang="ts">
	// Projeto do cliente: etapas com datas. A situação (em dia, atrasado, adiantado) sai das datas sozinha.
	import { api } from '#lib/api.ts';
	import { STATUS_TEXT, type Project as Status } from '#lib/components/central/Timeline.svelte';
	let { cid, onsay: say }: { cid: string; onsay: (m: string) => void } = $props();
	type Stage = { id: string; name: string; position: number; start_on: string | null; end_on: string | null; done_on: string | null; note: string };
	type Project = { id: string; name: string; start_on: string | null; end_on: string | null; status: Status['status']; current: number; stages: Stage[] };
	let list = $state<Project[] | null>(null);
	let models = $state<{ id: string; name: string }[]>([]);
	let adding = $state(false);
	let name = $state('');
	let model = $state('ars');
	let confirming = $state('');
	const load = () =>
		api<{ projects: Project[]; models: { id: string; name: string }[] }>(`/clients/${cid}/projects`)
			.then((d) => ((list = d.projects), (models = d.models)))
			.catch((e) => say(e.message));
	load();
	/** Grava e recarrega: a situação do projeto é calculada no servidor */
	async function run(method: string, path: string, body?: object) {
		try {
			await api(path, { method, body: body && JSON.stringify(body) });
			if (method === 'PATCH') say('salvo');
		} catch (e) {
			say((e as Error).message);
		}
		await load();
	}
	async function create(e: SubmitEvent) {
		e.preventDefault();
		await run('POST', `/clients/${cid}/projects`, { name, model });
		name = '';
		adding = false;
	}
	/** Sobe ou desce uma etapa: troca a posição com a vizinha */
	async function move(p: Project, i: number, by: number) {
		const [a, b] = [p.stages[i], p.stages[i + by]];
		if (!b) return;
		await api(`/stages/${a.id}`, { method: 'PATCH', body: JSON.stringify({ position: b.position }) });
		await run('PATCH', `/stages/${b.id}`, { position: a.position });
	}
	function sure(key: string, go: () => void) {
		if (confirming === key) return ((confirming = ''), go());
		confirming = key;
		setTimeout(() => (confirming = confirming === key ? '' : confirming), 4000);
	}
	const today = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' });
</script>

{#each list ?? [] as p, n (p.id)}
	<section>
		<div class="row">
			<input class="title-lg name" value={p.name} aria-label="Nome do projeto" onchange={(e) => run('PATCH', `/projects/${p.id}`, { name: e.currentTarget.value })} />
			<b class="status" class:late={p.status === 'atrasado'}>{STATUS_TEXT[p.status]}</b>
		</div>
		{#if n > 0}<p class="meta">Projeto anterior: a central mostra só o mais recente.</p>{/if}
		<div class="row meta">
			<label>início <input type="date" class="field date" value={p.start_on ?? ''} onchange={(e) => run('PATCH', `/projects/${p.id}`, { start_on: e.currentTarget.value || null })} /></label>
			<label>entrega prevista <input type="date" class="field date" value={p.end_on ?? ''} onchange={(e) => run('PATCH', `/projects/${p.id}`, { end_on: e.currentTarget.value || null })} /></label>
		</div>
		<ol>
			{#each p.stages as s, i (s.id)}
				<li class:now={i === p.current}>
					<div class="row">
						<label class="chk"><input type="checkbox" checked={!!s.done_on} onchange={(e) => run('PATCH', `/stages/${s.id}`, { done_on: e.currentTarget.checked ? today() : null })} aria-label="Concluída: {s.name}" /></label>
						<input class="field sname" value={s.name} aria-label="Nome da etapa" onchange={(e) => run('PATCH', `/stages/${s.id}`, { name: e.currentTarget.value })} />
						<button class="link" aria-label="subir {s.name}" disabled={i === 0} onclick={() => move(p, i, -1)}>↑</button>
						<button class="link" aria-label="descer {s.name}" disabled={i === p.stages.length - 1} onclick={() => move(p, i, 1)}>↓</button>
						<button class="link danger" onclick={() => sure(s.id, () => run('DELETE', `/stages/${s.id}`))}>{confirming === s.id ? 'confirmar' : 'apagar'}</button>
					</div>
					<div class="row meta dates">
						<label>de <input type="date" class="field date" value={s.start_on ?? ''} onchange={(e) => run('PATCH', `/stages/${s.id}`, { start_on: e.currentTarget.value || null })} /></label>
						<label>até <input type="date" class="field date" value={s.end_on ?? ''} onchange={(e) => run('PATCH', `/stages/${s.id}`, { end_on: e.currentTarget.value || null })} /></label>
						{#if s.done_on}<label>concluída em <input type="date" class="field date" value={s.done_on} onchange={(e) => run('PATCH', `/stages/${s.id}`, { done_on: e.currentTarget.value || null })} /></label>{/if}
					</div>
					<textarea class="field note" rows="1" placeholder="recado para o cliente sobre esta etapa (opcional)" value={s.note} onchange={(e) => run('PATCH', `/stages/${s.id}`, { note: e.currentTarget.value })}></textarea>
				</li>
			{/each}
		</ol>
		<input
			class="field"
			placeholder="+ etapa"
			aria-label="Etapa nova"
			onkeydown={(e) => {
				if (e.key !== 'Enter' || !e.currentTarget.value.trim()) return;
				run('POST', `/projects/${p.id}/stages`, { name: e.currentTarget.value });
				e.currentTarget.value = '';
			}}
		/>
		<div class="row"><button class="link danger" onclick={() => sure(p.id, () => run('PATCH', `/projects/${p.id}`, { archived: true }))}>{confirming === p.id ? 'toque de novo para arquivar' : 'arquivar projeto'}</button></div>
	</section>
{/each}
{#if list}
	<section>
		{#if list.length && !adding}<div class="row"><button class="btn" onclick={() => (adding = true)}>+ outro projeto</button></div>
		{:else}
			{#if !list.length}<p class="label">Crie o projeto a partir de um modelo de etapas; depois ajuste nomes e datas. O cliente acompanha pela central.</p>{/if}
			<form class="row" onsubmit={create}>
				<input class="field pname" placeholder="nome do projeto" aria-label="Nome do projeto novo" bind:value={name} />
				<select bind:value={model} aria-label="Modelo de etapas">
					{#each models as m (m.id)}<option value={m.id}>{m.name}</option>{/each}
				</select>
				<button class="btn dark" disabled={!name.trim()}>criar projeto</button>
			</form>
		{/if}
	</section>
{/if}

<style>
	.btn.dark {
		background: var(--black);
		border-color: var(--black);
		color: var(--white);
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
	.meta {
		font-size: var(--t-sm);
	}
	.row {
		display: flex;
		gap: 10px 14px;
		align-items: center;
		flex-wrap: wrap;
	}
	section {
		display: grid;
		gap: 12px;
		max-width: 860px;
	}
	section + section {
		margin-top: 36px;
		border-top: var(--rule);
		padding-top: 14px;
	}
	.link:disabled {
		opacity: 0.25;
		cursor: default;
	}
	.name {
		flex: 1;
		min-width: 200px;
		border: 0;
		background: none;
		padding: 0;
		line-height: 1.3;
	}
	.status {
		border: var(--rule);
		padding: 3px 8px;
		font-size: var(--t-sm);
	}
	.status.late {
		background: var(--accent);
		border-color: var(--accent);
		color: #fff;
	}
	.date {
		width: auto;
		padding: 4px 0;
	}
	ol {
		list-style: none;
		margin: 0;
		padding: 0;
		border-top: var(--rule);
	}
	li {
		display: grid;
		gap: 4px;
		padding: 10px 0;
		border-bottom: var(--rule-soft);
	}
	li.now .sname {
		font-weight: 700;
	}
	.sname {
		flex: 1;
		min-width: 120px;
		padding: 6px 0;
		border-bottom-color: transparent;
	}
	.chk input {
		width: 20px;
		height: 20px;
		accent-color: var(--accent);
	}
	.dates,
	.note {
		margin-left: 34px;
		width: auto;
	}
	.note {
		padding: 4px 0;
		border-bottom-color: transparent;
		resize: vertical;
		font-size: var(--t-sm);
	}
	.pname {
		flex: 1;
		min-width: 200px;
	}
	select {
		border: var(--rule);
		border-radius: 0;
		background: var(--white);
		padding: 9px 8px;
	}
</style>
