<script lang="ts">
	// O que o cliente vê na central: link, seções ligadas, código de acesso, contato e tarefas visíveis
	import { api } from '#lib/api.ts';
	let { cid, onsay: say, ontask }: { cid: string; onsay: (m: string) => void; ontask: (id: string) => void } = $props();
	type Hub = { url: string | null; sections: string[]; showing: string[]; contact_email: string; contact_phone: string; has_code: boolean };
	type ShareTask = { id: string; title: string; client_visible: number; done_at: number | null; due_at: number | null };
	const SECTIONS: [string, string, string][] = [
		['projeto', 'projeto', 'crie na aba “projeto”'],
		['tarefas', 'tarefas', 'marque tarefas visíveis abaixo'],
		['aprovar', 'aprovar', 'crie um pedido na aba “aprovações”'],
		['posts', 'posts', 'dê data a um tema'],
		['metricas', 'métricas', 'conecte o Instagram ou os anúncios em “agenda e métricas”'],
		['formularios', 'formulários', 'peça uma resposta na aba “formulários”'],
		['contrato', 'contrato', 'envie o PDF na aba “contrato e financeiro”'],
		['reuniao', 'marcar reunião', 'cole o link do Meet em Ajustes']
	];
	let hub = $state<Hub | null>(null);
	let tasks = $state<ShareTask[]>([]);
	let code = $state('');
	let confirming = $state('');
	const load = () => api<Hub>(`/clients/${cid}/hub`).then((d) => (hub = d)).catch((e) => say(e.message));
	load();
	const loadTasks = () => api<{ tasks: ShareTask[] }>(`/clients/${cid}/share`).then((d) => (tasks = d.tasks));
	loadTasks();

	async function setPage(enable: boolean) {
		await api(`/clients/${cid}/share`, { method: 'PATCH', body: JSON.stringify({ enable }) });
		await load();
	}
	async function save(p: Partial<Hub>) {
		await api(`/clients/${cid}/hub`, { method: 'PATCH', body: JSON.stringify(p) });
		say('salvo');
		await load();
	}
	const toggle = (s: string, on: boolean) => save({ sections: on ? [...hub!.sections, s] : hub!.sections.filter((x) => x !== s) });
	async function makeCode() {
		code = (await api<{ code: string }>(`/clients/${cid}/access-code`, { method: 'POST' })).code;
		await load();
	}
	function sure(key: string, go: () => void) {
		if (confirming === key) return ((confirming = ''), go());
		confirming = key;
		setTimeout(() => (confirming = ''), 4000);
	}
	async function setVisible(t: ShareTask, v: boolean) {
		t.client_visible = v ? 1 : 0;
		await api(`/tasks/${t.id}/share`, { method: 'PATCH', body: JSON.stringify({ client_visible: v }) });
		await load();
	}
	async function copy(t: string, msg: string) {
		await navigator.clipboard.writeText(t);
		say(msg);
	}
</script>

{#if hub}
	<section>
		<h2 class="title-lg">Link</h2>
		{#if hub.url}
			<p class="meta url">{hub.url}</p>
			<div class="row">
				<button class="btn dark" onclick={() => copy(hub!.url!, 'link copiado')}>copiar link</button>
				<a class="btn" href={hub.url} target="_blank" rel="noopener">ver como o cliente ↗</a>
				<button class="link danger" onclick={() => sure('link', () => setPage(false))}>{confirming === 'link' ? 'toque de novo: o link atual para de funcionar' : 'desligar'}</button>
			</div>
		{:else}
			<p class="label">Um endereço só deste cliente, sem senha, com tudo que você ligar abaixo.</p>
			<div class="row"><button class="btn dark" onclick={() => setPage(true)}>gerar link</button></div>
		{/if}
	</section>

	<section>
		<h2 class="title-lg">O que aparece</h2>
		<p class="label">Uma seção ligada só aparece quando tem conteúdo.</p>
		<ul>
			{#each SECTIONS as [k, n, how] (k)}
				{@const on = hub.sections.includes(k)}
				<li>
					<label><input type="checkbox" checked={on} onchange={(e) => toggle(k, e.currentTarget.checked)} /> {n}</label>
					<span class="meta">{!on ? 'desligada' : hub.showing.includes(k) ? 'aparece agora' : `vazia: ${how}`}</span>
				</li>
			{/each}
		</ul>
	</section>

	<section>
		<h2 class="title-lg">Código de acesso</h2>
		<p class="label">O cliente digita este código para abrir o contrato. Ele só aparece aqui no momento em que é criado: anote ou envie na hora, de preferência por um canal diferente do link.</p>
		{#if code}
			<p class="code" aria-live="polite">{code.slice(0, 3)} {code.slice(3)}</p>
			<div class="row"><button class="btn dark" onclick={() => copy(code, 'código copiado')}>copiar código</button></div>
		{/if}
		<div class="row">
			{#if hub.has_code}
				{#if !code}<span class="meta">Já existe um código.</span>{/if}
				<button class="link" onclick={() => sure('code', makeCode)}>{confirming === 'code' ? 'toque de novo: o código atual para de valer' : 'criar outro'}</button>
			{:else}<button class="btn dark" onclick={makeCode}>criar código</button>{/if}
		</div>
	</section>

	<section>
		<h2 class="title-lg">Contato</h2>
		<label class="label">e-mail <input class="field" type="email" value={hub.contact_email} onchange={(e) => save({ contact_email: e.currentTarget.value })} /></label>
		<label class="label">telefone <input class="field" type="tel" value={hub.contact_phone} onchange={(e) => save({ contact_phone: e.currentTarget.value })} /></label>
	</section>

	<section>
		<h2 class="title-lg">Tarefas visíveis</h2>
		<p class="label">Para ligar uma tarefa a este cliente, abra a tarefa e escolha “cliente”.</p>
		<ul>
			{#each tasks as t (t.id)}
				<li>
					<label><input type="checkbox" checked={!!t.client_visible} onchange={(e) => setVisible(t, e.currentTarget.checked)} /> <span class:done={!!t.done_at}>{t.title}</span></label>
					<button class="link" onclick={() => ontask(t.id)}>abrir</button>
				</li>
			{:else}<li class="meta">Nenhuma tarefa ligada a este cliente ainda.</li>{/each}
		</ul>
	</section>
{:else}<p class="meta">carregando…</p>{/if}

<style>
	.btn.dark {
		background: var(--black);
		border-color: var(--black);
		color: var(--white);
	}
	a.btn {
		text-decoration: none;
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
	.url {
		overflow-wrap: anywhere;
	}
	ul {
		list-style: none;
		margin: 0;
		padding: 0;
		border-top: var(--rule);
	}
	li {
		display: flex;
		justify-content: space-between;
		flex-wrap: wrap;
		gap: 4px 16px;
		align-items: baseline;
		padding: 9px 0;
		border-bottom: var(--rule-soft);
	}
	input[type='checkbox'] {
		width: 18px;
		height: 18px;
		vertical-align: -4px;
		margin: 0 6px 0 0;
		accent-color: var(--accent);
	}
	.code {
		font-size: 44px;
		font-weight: 100;
		letter-spacing: 0.04em;
		font-variant-numeric: tabular-nums;
		line-height: 1;
	}
	.done {
		text-decoration: line-through;
		color: var(--grey);
	}
</style>
