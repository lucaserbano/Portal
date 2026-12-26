<script lang="ts">
	// Ajustes: quais agentes estão ligados, pausa dos horários e como ligar o conector deles
	import { api } from '#lib/api.ts';
	type S = { paused: boolean; mailbox: boolean; url: string; agents: { id: string; name: string; does: string; connected: boolean }[] };
	let s = $state<S | null>(null);
	let msg = $state('');
	let copied = $state(false);
	const load = () => api<S>('/agents/settings').then((x) => (s = x));
	load().catch((e) => (msg = (e as Error).message));
	async function toggle() {
		if (!s) return;
		msg = '';
		try {
			await api('/agents/settings', { method: 'PUT', body: JSON.stringify({ paused: !s.paused }) });
			await load();
		} catch (e) {
			msg = (e as Error).message;
		}
	}
	async function copy() {
		await navigator.clipboard.writeText(s!.url);
		copied = true;
		setTimeout(() => (copied = false), 1800);
	}
</script>

{#if s}
	<ul>
		{#each s.agents as a (a.id)}
			<li><b>{a.name}</b><span>{a.does}</span><span class:off={!a.connected}>{a.connected ? 'ligado' : 'não ligado'}</span></li>
		{/each}
		<li><b>Caixa da Ars</b><span>lida pelo Carteiro</span><span class:off={!s.mailbox}>{s.mailbox ? 'ligada' : 'não ligada'}</span></li>
	</ul>
	<p class="label">{s.paused ? 'Horários pausados. Os agentes só rodam quando você toca em “iniciar o dia”.' : 'Rodam sozinhos de segunda a sexta: todos às 7h, o Carteiro de novo às 12h, 15h e 19h, o Secretário às 13h, o Conteudista só às segundas. O dia fecha às 19h.'}</p>
	<button class="btn" onclick={toggle}>{s.paused ? 'voltar aos horários' : 'pausar os horários (férias, feriado)'}</button>
	<details>
		<summary>como ligar um agente</summary>
		<ol>
			<li>No <b>claude.ai</b>, em <b>Conectores</b>, adicione um conector personalizado com o nome <b>Pyle agentes</b> e este endereço:<span class="url">{s.url}</span><button class="btn" onclick={copy}>{copied ? 'copiado ✓' : 'copiar endereço'}</button></li>
			<li>Em <b>claude.ai/code/routines</b>, crie a tarefa com o texto do arquivo do agente e deixe só os conectores que o arquivo pede.</li>
			<li>Em gatilho, escolha <b>API</b> e gere o token. Ele aparece uma vez só.</li>
			<li>Grave o código da tarefa e o token como segredo no Cloudflare. O passo a passo está no LEIA-ME dos agentes. Não cole o token aqui nem em conversas.</li>
		</ol>
	</details>
{:else if !msg}<p class="meta">carregando…</p>{/if}
{#if msg}<p class="err" role="alert">{msg}</p>{/if}

<style>
	ul {
		list-style: none;
		margin: 0;
		padding: 0;
		font-size: var(--t-sm);
	}
	li b {
		font-weight: 600;
	}
	ul li {
		display: grid;
		grid-template-columns: 1fr 1.4fr 72px;
		gap: 10px;
		border-bottom: var(--rule-soft);
		padding: 8px 0;
	}
	ul li span:last-child {
		text-align: right;
	}
	.off {
		color: var(--grey);
	}
	.btn {
		justify-self: start;
	}
	summary {
		font-size: var(--t-sm);
		cursor: pointer;
	}
	ol {
		margin: 12px 0 0;
		padding-left: 22px;
		display: grid;
		gap: 12px;
		font-size: var(--t-sm);
	}
	.url {
		display: block;
		margin: 6px 0;
		overflow-wrap: anywhere;
	}
	.err {
		color: var(--accent);
		font-size: var(--t-sm);
	}
</style>
