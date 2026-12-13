<script lang="ts">
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { api } from '#lib/api.ts';
	import { fmtShort } from '#lib/model.ts';
	import { fromJSON, mergeMaps } from '#lib/mindmap.ts';

	type M = { id: string; title: string; nodes: number; preview: string[]; updated_at: number };
	let maps = $state<M[] | null>(null);
	let error = $state('');
	let adding = $state(false);
	let title = $state('');

	api<{ maps: M[] }>('/mindmaps')
		.then((d) => (maps = d.maps))
		.catch((e) => (error = e.message));

	async function create(e: SubmitEvent) {
		e.preventDefault();
		const { id } = await api<{ id: string }>('/mindmaps', { method: 'POST', body: JSON.stringify({ title }) });
		goto(resolve('/mapas/[id]', { id }));
	}
	// vários arquivos de uma vez: viram um mapa só (caixas iguais no mesmo lugar se fundem)
	async function importFiles(fs: File[]) {
		if (!fs.length) return;
		try {
			const all = await Promise.all(fs.map(async (f) => fromJSON(await f.text())));
			const m = all.slice(1).reduce((acc, x) => ({ title: acc.title, data: mergeMaps(acc.data, x.data) }), all[0]);
			const { id } = await api<{ id: string }>('/mindmaps', { method: 'POST', body: JSON.stringify(m) });
			goto(resolve('/mapas/[id]', { id }));
		} catch (e) {
			error = (e as Error).message;
		}
	}
</script>

<section class="grid head">
	<h1 class="title-xl ttl">Mapas</h1>
	<div class="acts">
		<button class="btn dark" onclick={() => (adding = !adding)}>+ mapa</button>
		<label class="btn" title="escolha um ou vários: vários viram um mapa só">importar .json<input type="file" accept=".json,application/json" multiple hidden onchange={(e) => (importFiles([...(e.currentTarget.files ?? [])]), (e.currentTarget.value = ''))} /></label>
	</div>
</section>

{#if adding}
	<form class="box panel" onsubmit={create}>
		<!-- svelte-ignore a11y_autofocus -->
		<input class="field" placeholder="assunto central do mapa" bind:value={title} autofocus />
		<button class="btn dark">criar</button>
	</form>
{/if}

{#if error}<p class="err">{error}</p>{/if}

{#if maps}
	{#if maps.length}
		<ul class="maps">
			{#each maps as m (m.id)}
				<li>
					<a class="card" href={resolve('/mapas/[id]', { id: m.id })}>
						<span class="t">{m.title}</span>
						{#if m.preview.length}<span class="pv">{m.preview.filter(Boolean).join(', ')}</span>{/if}
						<span class="meta foot">{m.nodes} {m.nodes === 1 ? 'caixa' : 'caixas'}, editado {fmtShort(m.updated_at)}</span>
					</a>
				</li>
			{/each}
		</ul>
	{:else}
		<p class="label grey">Nenhum mapa ainda. Crie um para organizar ideias: Tab cria um filho, Enter cria um irmão.</p>
	{/if}
{:else if !error}
	<p class="meta">carregando…</p>
{/if}

<style>
	.head {
		align-items: end;
		padding-bottom: 14px;
		border-bottom: var(--rule);
		margin-bottom: 18px;
	}
	.ttl {
		grid-column: 1 / span 7;
	}
	.acts {
		grid-column: 8 / -1;
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
		justify-content: flex-end;
	}
	.btn.dark {
		background: var(--black);
		border-color: var(--black);
		color: var(--white);
	}
	label.btn {
		cursor: pointer;
	}
	.panel {
		padding: 14px;
		display: flex;
		gap: 10px;
		align-items: center;
		margin-bottom: 18px;
	}
	.panel .field {
		flex: 1;
	}
	.maps {
		list-style: none;
		margin: 0;
		padding: 0;
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(260px, 1fr));
		border-top: var(--rule);
		border-left: var(--rule);
	}
	.card {
		display: grid;
		align-content: start;
		gap: 8px;
		padding: 16px;
		min-height: 150px;
		height: 100%;
		background: var(--white);
		border-right: var(--rule);
		border-bottom: var(--rule);
		text-decoration: none;
	}
	@media (hover: hover) {
		.card:hover {
			background: var(--black);
			color: var(--white);
		}
	}
	.t {
		font-size: var(--t-lg);
		line-height: 1.1;
		font-weight: 700;
	}
	.pv {
		font-size: var(--t-sm);
		color: var(--grey);
		display: -webkit-box;
		-webkit-line-clamp: 3;
		line-clamp: 3;
		-webkit-box-orient: vertical;
		overflow: hidden;
	}
	.foot {
		margin-top: auto;
	}
	.grey {
		color: var(--grey);
		max-width: 60ch;
	}
	.err {
		color: var(--accent);
	}
	@media (max-width: 720px) {
		.ttl,
		.acts {
			grid-column: 1 / -1;
			justify-content: flex-start;
		}
		.title-xl {
			font-size: clamp(40px, 12vw, 64px);
		}
	}
</style>
