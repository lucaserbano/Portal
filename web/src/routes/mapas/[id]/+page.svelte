<script lang="ts">
	import { page } from '$app/state';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { api } from '#lib/api.ts';
	import { fromJSON, mergeMaps, toJSON, toMarkdown, type MapData } from '#lib/mindmap.ts';
	import MindMap from '#lib/components/MindMap.svelte';

	const id = $derived(page.params.id!);
	let title = $state('');
	let data = $state<MapData | null>(null);
	let error = $state('');
	let status = $state('');
	let confirmDel = $state(false);
	let editor = $state<{ replaceData: (d: MapData) => void }>();
	// junta um ou mais .json dentro deste mapa (⌘Z desfaz)
	async function mergeFiles(fs: File[]) {
		if (!fs.length || !data) return;
		try {
			let d = $state.snapshot(data) as MapData;
			for (const f of fs) d = mergeMaps(d, fromJSON(await f.text()).data);
			editor?.replaceData(d);
			status = `${fs.length === 1 ? 'arquivo juntado' : `${fs.length} arquivos juntados`} (⌘Z desfaz)`;
		} catch (e) {
			status = (e as Error).message;
		}
	}

	api<{ title: string; data: MapData }>(`/mindmaps/${page.params.id}`)
		.then((d) => {
			title = d.title;
			data = d.data;
			document.title = d.title;
		})
		.catch((e) => (error = e.message));

	// salva sozinho, um pouco depois da última mudança
	let timer: ReturnType<typeof setTimeout>;
	function changed() {
		status = 'salvando…';
		clearTimeout(timer);
		timer = setTimeout(save, 700);
	}
	async function save() {
		if (!data) return;
		try {
			await api(`/mindmaps/${id}`, { method: 'PATCH', body: JSON.stringify({ data: $state.snapshot(data) }) });
			status = 'salvo';
		} catch (e) {
			status = (e as Error).message;
		}
	}
	async function saveTitle(v: string) {
		title = v.trim() || 'Mapa sem título';
		document.title = title;
		await api(`/mindmaps/${id}`, { method: 'PATCH', body: JSON.stringify({ title }) });
		status = 'salvo';
	}
	// não perde o que acabou de digitar ao sair da página
	$effect(() => {
		const flush = () => {
			if (status === 'salvando…') {
				clearTimeout(timer);
				save();
			}
		};
		addEventListener('pagehide', flush);
		return () => (removeEventListener('pagehide', flush), flush());
	});

	const slug = (s: string) =>
		s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'mapa';
	async function download(kind: 'md' | 'json') {
		if (!data) return;
		const d = $state.snapshot(data) as MapData;
		const text = kind === 'md' ? toMarkdown(title, d) : toJSON(title, d);
		const { deliver } = await import('#lib/export.ts');
		await deliver(new Blob([text], { type: kind === 'md' ? 'text/markdown' : 'application/json' }), `${slug(title)}.${kind}`);
	}
	async function importFile(f: File | undefined) {
		if (!f) return;
		try {
			const m = fromJSON(await f.text());
			const r = await api<{ id: string }>('/mindmaps', { method: 'POST', body: JSON.stringify(m) });
			location.href = resolve('/mapas/[id]', { id: r.id }); // recarrega o editor com o mapa novo
		} catch (e) {
			status = (e as Error).message;
		}
	}
	async function del() {
		if (!confirmDel) {
			confirmDel = true;
			setTimeout(() => (confirmDel = false), 4000);
			return;
		}
		await api(`/mindmaps/${id}`, { method: 'DELETE' });
		goto(resolve('/mapas'));
	}
</script>

<p class="back meta"><a href={resolve('/mapas')}>← mapas</a></p>

{#if error}
	<p class="err">{error}</p>
{:else if data}
	<section class="head">
		<input
			class="title"
			value={title}
			aria-label="Título do mapa"
			onchange={(e) => saveTitle(e.currentTarget.value)}
			onkeydown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
		/>
		<div class="acts">
			{#if status}<span class="meta">{status}</span>{/if}
			<button class="link" onclick={() => download('md')}>exportar .md</button>
			<button class="link" onclick={() => download('json')}>exportar .json</button>
			<label class="link">juntar .json<input type="file" accept=".json,application/json" multiple hidden onchange={(e) => (mergeFiles([...(e.currentTarget.files ?? [])]), (e.currentTarget.value = ''))} /></label>
			<label class="link">importar como novo<input type="file" accept=".json,application/json" hidden onchange={(e) => (importFile(e.currentTarget.files?.[0]), (e.currentTarget.value = ''))} /></label>
			<button class="link danger" onclick={del}>{confirmDel ? 'toque de novo para apagar' : 'apagar mapa'}</button>
		</div>
	</section>
	<div class="canvas">
		<MindMap bind:this={editor} bind:data onchange={changed} />
	</div>
{:else}
	<p class="meta">carregando…</p>
{/if}

<style>
	.back {
		margin-bottom: 8px;
	}
	.back a {
		text-decoration: none;
	}
	.head {
		display: flex;
		justify-content: space-between;
		align-items: end;
		gap: 10px 20px;
		flex-wrap: wrap;
		margin-bottom: 10px;
	}
	.title {
		font: 900 var(--t-lg) / 1.1 var(--sans);
		border: 0;
		background: none;
		color: var(--black);
		padding: 0;
		min-width: 0;
		flex: 1 1 280px;
		outline: none;
	}
	.title:focus {
		box-shadow: 0 2px 0 var(--accent);
	}
	.acts {
		display: flex;
		gap: 16px;
		align-items: baseline;
		flex-wrap: wrap;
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
	.canvas {
		height: max(460px, calc(100dvh - 230px));
	}
	.err {
		color: var(--accent);
	}
</style>
