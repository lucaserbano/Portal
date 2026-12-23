<script lang="ts">
	// Um cartão de agente. O que sai para fora (e-mail, mensagem) abre primeiro para leitura; só o segundo toque envia.
	import { resolve } from '$app/paths';
	import { api } from '#lib/api.ts';
	import { type Item, br, isGmail, whatsapp } from '#lib/dia.ts';

	let { item, onchange, ontask }: { item: Item; onchange: () => void; ontask: (id: string) => void } = $props();

	const a = $derived(item.action);
	const writes = $derived(a?.tipo === 'responder_email' || a?.tipo === 'mensagem_cliente');
	let open = $state(false);
	// svelte-ignore state_referenced_locally (o texto editado não pode mudar embaixo de quem escreve)
	let texto = $state(item.action?.texto ?? '');
	let saving = $state(false);
	let err = $state('');
	/** decidido agora há pouco: fica no lugar, com "desfazer" */
	let gone = $state('');

	const LABEL: Record<string, string> = { criar_tarefa: 'criar tarefa', aceitar_tema: 'aceitar tema', responder_email: 'responder', mensagem_cliente: 'ver mensagem', abrir_rascunho: 'abrir rascunho' };
	const label = $derived(a?.tipo === 'mudar_prazo' ? `mudar prazo para ${br(a.prazo)}` : (LABEL[a?.tipo ?? ''] ?? ''));

	async function run(f: () => Promise<unknown>) {
		if (saving) return false;
		saving = true;
		err = '';
		try {
			await f();
			return true;
		} catch (e) {
			err = (e as Error).message;
			return false;
		} finally {
			saving = false;
		}
	}
	async function act() {
		if (await run(() => api(`/agent-items/${item.id}/do`, { method: 'POST', body: JSON.stringify(writes ? { texto } : {}) }))) onchange();
	}
	async function set(state: 'feito' | 'adiado' | 'descartado' | 'novo', said = '') {
		if (!(await run(() => api(`/agent-items/${item.id}`, { method: 'PATCH', body: JSON.stringify({ state }) })))) return;
		gone = said;
		if (state === 'feito') onchange();
	}
	async function copy() {
		if (await run(() => navigator.clipboard.writeText(texto))) act();
	}
</script>

<article class:done={item.state === 'feito' || gone} class:info={item.kind === 'feito'}>
	<h3>{item.title}</h3>
	{#if gone}
		<p class="meta">{gone} <button class="link" onclick={() => set('novo')}>desfazer</button></p>
	{:else if item.state === 'feito'}
		<p class="meta">{item.result ?? 'Feito.'}</p>
	{:else}
		{#if item.text}<p class="text">{item.text}</p>{/if}
		{#if a?.tipo === 'aceitar_tema'}
			<p class="text"><b>{a.titulo}</b>{#if a.ideia}<br />{a.ideia}{/if}</p>
			<p class="meta tags"><span>{a.formato}</span>{#if a.linha}<span>{a.linha}</span>{/if}</p>
		{:else if a?.tipo === 'criar_tarefa' && (a.titulo !== item.title || a.prazo)}
			<p class="meta tags"><span>Tarefa: {a.titulo}</span>{#if a.prazo}<span>até {br(a.prazo)}</span>{/if}</p>
		{/if}
		{#if item.client_id || item.task_id}
			<p class="meta tags">
				{#if item.client_id}<a href={resolve('/clientes/[id]', { id: item.client_id })}>{item.client ?? 'cliente'}</a>{/if}
				{#if item.task_id}<button class="link" onclick={() => ontask(item.task_id!)}>abrir tarefa</button>{/if}
			</p>
		{/if}

		{#if open && a}
			<div class="write">
				{#if a.para}<p class="meta">Para: <b>{a.para}</b><br />Assunto: {a.assunto}</p>{/if}
				{#if a.de}<p class="err">Atenção: a mensagem veio de <b>{a.de}</b>, mas pede resposta em outro endereço. Confira antes de enviar.</p>{/if}
				<textarea rows="6" aria-label="Texto da mensagem" bind:value={texto}></textarea>
			</div>
		{/if}
		{#if err}<p class="err" role="alert">{err}</p>{/if}

		{#if item.kind === 'acao'}
			<div class="acts">
				{#if writes && !open}
					<button class="btn dark" onclick={() => (open = true)}>{label}</button>
				{:else if a?.tipo === 'responder_email'}
					<button class="btn primary" disabled={saving || !texto.trim()} onclick={act}>{saving ? 'enviando…' : 'enviar e-mail'}</button>
				{:else if a?.tipo === 'mensagem_cliente' && item.phone}
					<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -->
					<a class="btn dark" href={whatsapp(item.phone, texto)} target="_blank" rel="noopener noreferrer" onclick={act}>abrir no WhatsApp</a>
				{:else if a?.tipo === 'mensagem_cliente'}
					<button class="btn dark" disabled={saving} onclick={copy}>copiar mensagem</button>
				{:else if a?.tipo === 'abrir_rascunho'}
					<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -->
					{#if isGmail(a.url)}<a class="btn dark" href={a.url} target="_blank" rel="noopener noreferrer" onclick={act}>{label}</a>{/if}
				{:else if a}
					<button class="btn dark" disabled={saving} onclick={act}>{saving ? 'um instante…' : label}</button>
				{:else}
					<button class="btn" disabled={saving} onclick={() => set('feito')}>feito</button>
				{/if}
				<span class="minor">
					<button class="link" disabled={saving} onclick={() => set('adiado', 'Volta amanhã.')}>adiar</button>
					<button class="link" disabled={saving} onclick={() => set('descartado', 'Descartado.')}>descartar</button>
				</span>
			</div>
		{/if}
	{/if}
</article>

<style>
	article {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 8px;
		border: var(--rule);
		background: var(--white);
		padding: 12px;
		overflow-wrap: anywhere;
	}
	article.info,
	article.done {
		border-color: var(--grey-light);
	}
	h3 {
		font-size: var(--t-md);
		font-weight: 700;
		line-height: 1.25;
	}
	.info h3,
	.done h3 {
		font-weight: 400;
	}
	.text {
		font-size: var(--t-sm);
		color: var(--soft);
		white-space: pre-line;
	}
	.tags {
		display: flex;
		flex-wrap: wrap;
		gap: 4px 14px;
	}
	.meta {
		color: var(--soft);
	}
	.acts {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 8px 14px;
		margin-top: 2px;
	}
	.acts .btn {
		text-decoration: none;
		padding: 9px 12px;
	}
	.btn.dark {
		background: var(--black);
		border-color: var(--black);
		color: var(--white);
	}
	.minor {
		display: flex;
		gap: 14px;
	}
	.link {
		background: none;
		border: 0;
		padding: 6px 0;
		font: inherit;
		font-size: var(--t-sm);
		cursor: pointer;
		text-decoration: underline;
		text-underline-offset: 3px;
	}
	.meta .link {
		font-size: inherit;
		padding: 0;
	}
	.link:hover {
		color: var(--accent);
	}
	textarea {
		display: block;
		width: 100%;
		margin-top: 6px;
		padding: 10px;
		border: var(--rule);
		border-radius: 0;
		background: transparent;
		resize: vertical;
	}
	.err {
		color: var(--accent);
		font-size: var(--t-sm);
	}
</style>
