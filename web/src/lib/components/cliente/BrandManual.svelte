<script lang="ts">
	// Manual de marca em PDF: o Claude lê uma vez e o resumo, que dá para editar, acompanha as conversas sobre o cliente
	import { api, streamApi } from '#lib/api.ts';
	import { pdfPages } from '#lib/pdf-pages.ts';
	import type { Client } from './types.ts';
	let { cid, client = $bindable(), say, saveClient }: { cid: string; client: Client; say: (m: string) => void; saveClient: (p: Partial<Client>) => Promise<void> } = $props();
	let busy = $state<'' | 'enviando' | 'lendo'>('');
	let err = $state('');
	let draft = $state<string | null>(null); // resumo novo, ainda não salvo
	async function reload() {
		const c = (await api<{ client: Client }>(`/clients/${cid}`)).client;
		Object.assign(client, { manual_key: c.manual_key, manual_name: c.manual_name, manual_pages: c.manual_pages, manual_url: c.manual_url });
	}
	async function run(what: 'enviando' | 'lendo', f: () => Promise<void>) {
		busy = what;
		err = '';
		try {
			await f();
		} catch (e) {
			err = (e as Error).message;
		} finally {
			busy = '';
		}
	}
	const upload = (f?: File) =>
		f &&
		run('enviando', async () => {
			if (f.size > 20 * 1024 * 1024) throw new Error('O PDF passa de 20 MB.');
			const fd = new FormData();
			fd.append('file', f, f.name || 'manual.pdf');
			fd.append('paginas', String(await pdfPages(f).catch(() => 0)));
			await api(`/clients/${cid}/manual`, { method: 'POST', body: fd });
			await reload();
			say('manual enviado');
		});
	const read = () => run('lendo', async () => void (draft = (await streamApi<{ resumo: string }>(`/ai/manual/${cid}`)).resumo));
	let confirmDel = $state(false);
	const remove = () => (confirmDel ? run('enviando', async () => {
		await api(`/clients/${cid}/manual`, { method: 'DELETE' });
		await reload();
		confirmDel = false;
	}) : void (confirmDel = true));
</script>

<div class="manual">
	<p class="meta">O Claude lê o PDF uma vez e escreve um resumo. É o resumo que ele usa nas conversas, então corrija o que faltar.</p>
	{#if client.manual_key}
		<p class="label"><a href={client.manual_url} target="_blank" rel="noopener">{client.manual_name}</a>{client.manual_pages ? `, ${client.manual_pages} ${client.manual_pages === 1 ? 'página' : 'páginas'}` : ''}</p>
	{/if}
	<div class="row">
		<label class="btn" class:off={!!busy}>{busy === 'enviando' ? 'enviando…' : client.manual_key ? 'trocar o PDF' : 'enviar o manual em PDF'}<input type="file" accept="application/pdf" hidden disabled={!!busy} onchange={(e) => (upload(e.currentTarget.files?.[0]), (e.currentTarget.value = ''))} /></label>
		{#if client.manual_key}
			<button class="btn" onclick={read} disabled={!!busy}>{busy === 'lendo' ? 'lendo, leva até um minuto…' : client.manual_summary ? 'ler de novo' : 'ler com o claude'}</button>
			<button class="link danger" onclick={remove} disabled={!!busy}>{confirmDel ? 'toque de novo para remover' : 'remover o PDF'}</button>
		{/if}
	</div>
	{#if err}<p class="err" role="alert">{err}</p>{/if}
	{#if draft !== null}
		<div class="new">
			<p class="label"><b>Resumo novo.</b> Confira e salve{client.manual_summary ? '. Ele troca o resumo atual, que está logo abaixo' : ''}.</p>
			<textarea class="field" rows="14" bind:value={draft} aria-label="Resumo novo do manual"></textarea>
			<div class="row">
				<button class="btn primary" onclick={async () => (await saveClient({ manual_summary: draft! }), (draft = null))}>salvar o resumo</button>
				<button class="link" onclick={() => (draft = null)}>descartar</button>
			</div>
		</div>
	{/if}
	{#if client.manual_summary || client.manual_key}
		<textarea class="field" rows={client.manual_summary ? 8 : 3} maxlength="8000" value={client.manual_summary} placeholder="resumo do manual: tom de voz, palavras, cores, fontes" aria-label="Resumo do manual"
			onchange={(e) => saveClient({ manual_summary: e.currentTarget.value })}></textarea>
	{/if}
</div>

<style>
	.manual,
	.new {
		display: grid;
		gap: 10px;
	}
	.new {
		border: var(--rule);
		padding: 14px;
	}
	.row {
		display: flex;
		flex-wrap: wrap;
		gap: 10px 14px;
		align-items: center;
	}
	.off {
		opacity: 0.4;
	}
	b {
		font-weight: 600;
	}
	.link {
		background: none;
		border: 0;
		padding: 0;
		font-size: var(--t-sm);
		text-decoration: underline;
		cursor: pointer;
	}
	.danger,
	.err {
		color: var(--accent);
	}
	.err {
		font-size: var(--t-sm);
	}
</style>
