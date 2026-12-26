<script lang="ts">
	import { page } from '$app/state';
	import { resolve } from '$app/paths';
	import { api } from '#lib/api.ts';
	import { claude } from '#lib/claude.svelte.ts';
	import { autosize } from '#lib/autosize.ts';
	import { hscroll, keepInView } from '#lib/hscroll.ts';
	import ApprovalsTab from '#lib/components/ApprovalsTab.svelte';
	import ScriptPanel from '#lib/components/ScriptPanel.svelte';
	import TaskPanel from '#lib/components/TaskPanel.svelte';
	import CalendarTab from '#lib/components/cliente/CalendarTab.svelte';
	import FinanceTab from '#lib/components/cliente/FinanceTab.svelte';
	import FormsTab from '#lib/components/cliente/FormsTab.svelte';
	import HubTab from '#lib/components/cliente/HubTab.svelte';
	import OverviewTab from '#lib/components/cliente/OverviewTab.svelte';
	import ProfileTab from '#lib/components/cliente/ProfileTab.svelte';
	import ProjectTab from '#lib/components/cliente/ProjectTab.svelte';
	import ScriptsTab from '#lib/components/cliente/ScriptsTab.svelte';
	import ThemesTab from '#lib/components/cliente/ThemesTab.svelte';
	import { isOpen, type Client, type Script, type Theme, type Tpl, type View } from '#lib/components/cliente/types.ts';
	import type { IgProfile } from '#lib/components/IgPreview.svelte';

	const cid = $derived(page.params.id!);
	let client = $state<Client | null>(null);
	let themes = $state<Theme[]>([]);
	let scripts = $state<Script[]>([]);
	let templates = $state<Tpl[]>([]);
	let error = $state('');
	const TABS = ['visao', 'temas', 'calendario', 'roteiros', 'aprovacoes', 'formularios', 'projeto', 'contrato', 'central', 'perfil'] as const;
	type Tab = (typeof TABS)[number];
	const q = page.url.searchParams;
	const aba = q.get('aba') as Tab;
	let tab = $state<Tab>(q.get('novo') ? 'perfil' : q.get('roteiro') ? 'roteiros' : TABS.includes(aba) ? aba : 'visao');
	let view = $state<View>({ themeFilter: 'abertos', pillarFilter: '', formatFilter: '', openTheme: null, scriptFilter: 'abertos', tplId: '' });
	let instagram = $state<IgProfile | null>(null);
	let openScript = $state<string | null>(page.url.searchParams.get('roteiro')); // link do lembrete abre o roteiro
	let openTask = $state<string | null>(null);
	let flash = $state('');

	async function load() {
		try {
			const d = await api<{ client: Client; themes: Theme[]; scripts: Script[]; instagram: IgProfile }>(`/clients/${cid}`);
			client = d.client;
			themes = d.themes;
			scripts = d.scripts;
			instagram = d.instagram;
		} catch (e) {
			error = (e as Error).message;
		}
	}
	// recarrega quando uma proposta do Claude é confirmada
	$effect(() => {
		claude.changed;
		load();
	});
	const NAMES: Partial<Record<Tab, string>> = { visao: 'visão geral', calendario: 'agenda e métricas', aprovacoes: 'aprovações', formularios: 'formulários', contrato: 'contrato e financeiro', central: 'central do cliente' };
	$effect(() => (client && !openScript ? claude.show({ cliente: { id: cid, nome: client.name, aba: NAMES[tab] ?? tab } }) : undefined));
	api<{ templates: Tpl[] }>('/script-templates').then((d) => (templates = d.templates));

	function say(m: string) {
		flash = m;
		setTimeout(() => (flash = ''), 2500);
	}

	async function saveClient(p: Partial<Client>) {
		if (!client) return;
		Object.assign(client, p);
		await api(`/clients/${cid}`, { method: 'PATCH', body: JSON.stringify(p) });
		say('salvo');
	}
	async function patchTheme(t: Theme, p: Partial<Theme>) {
		Object.assign(t, p);
		await api(`/themes/${t.id}`, { method: 'PATCH', body: JSON.stringify(p) });
	}
	async function newScript(theme?: Theme) {
		const { id } = await api<{ id: string }>(`/clients/${cid}/scripts`, {
			method: 'POST',
			body: JSON.stringify({ theme_id: theme?.id, template_id: view.tplId || undefined, title: theme ? undefined : 'Novo roteiro' })
		});
		await load();
		openScript = id;
	}
</script>

<p class="back meta"><a href={resolve('/clientes')}>← clientes</a></p>

{#if error}
	<p class="err">{error}</p>
{:else if client}
	<section class="head">
		<textarea
			class="title-xl name"
			rows="1"
			use:autosize
			value={client.name}
			aria-label="Nome do cliente"
			onchange={(e) => {
				const v = e.currentTarget.value.replace(/\s+/g, ' ').trim();
				if (v) saveClient({ name: v });
			}}
			onkeydown={(e) => {
				if (e.key === 'Enter') {
					e.preventDefault();
					e.currentTarget.blur();
				}
			}}
		></textarea>
		<p class="meta">{client.handle || 'sem @'}{client.niche ? `, ${client.niche}` : ''}</p>
	</section>

	<nav class="tabs" use:hscroll>
		{#snippet t(key: Tab, name: string, n?: number)}
			<button use:keepInView={tab === key} class:on={tab === key} aria-current={tab === key ? 'page' : undefined} onclick={() => (tab = key)}>{name}{#if n !== undefined}&nbsp;<span class="meta">{n}</span>{/if}</button>
		{/snippet}
		{@render t('visao', 'visão geral')}
		{@render t('temas', 'temas', themes.filter((x) => isOpen(x.status)).length)}
		{@render t('calendario', 'agenda e métricas', themes.filter((x) => x.publish_at && x.publish_at * 1000 >= Date.now() && x.status !== 'descartado').length)}
		{@render t('roteiros', 'roteiros', scripts.length)}
		{@render t('aprovacoes', 'aprovações')}
		{@render t('formularios', 'formulários')}
		{@render t('projeto', 'projeto')}
		{@render t('contrato', 'contrato e financeiro')}
		{@render t('central', 'central do cliente')}
		{@render t('perfil', 'perfil')}
	</nav>

	{#if tab === 'visao'}<OverviewTab {cid} {themes} onsay={say} ongo={(k) => (tab = k)} />
	{:else if tab === 'temas'}
		<ThemesTab {cid} {client} bind:themes {templates} bind:view {load} {say} {saveClient} {patchTheme} {newScript} ontask={(id) => (openTask = id)} />
	{:else if tab === 'calendario'}
		<CalendarTab
			{cid}
			{client}
			bind:themes
			bind:instagram
			{say}
			{patchTheme}
			onopen={(id) => ((tab = 'temas'), Object.assign(view, { themeFilter: 'todos', pillarFilter: '', formatFilter: '', openTheme: id }))}
		/>
	{:else if tab === 'roteiros'}<ScriptsTab {themes} {scripts} {templates} bind:view {newScript} onopen={(id) => (openScript = id)} />
	{:else if tab === 'aprovacoes'}
		<ApprovalsTab {cid} {themes} scripted={scripts.map((x) => x.theme_id).filter((x): x is string => !!x)} onsay={say} />
	{:else if tab === 'formularios'}<FormsTab {cid} onsay={say} />
	{:else if tab === 'projeto'}<ProjectTab {cid} onsay={say} />
	{:else if tab === 'contrato'}<FinanceTab {cid} {client} {say} {saveClient} />
	{:else if tab === 'central'}<HubTab {cid} onsay={say} ontask={(id) => (openTask = id)} />
	{:else}<ProfileTab {cid} bind:client {say} {saveClient} />{/if}
{:else}
	<p class="meta">carregando…</p>
{/if}

{#if flash}<p class="flash" role="status">{flash}</p>{/if}

{#if openScript && client}
	<ScriptPanel id={openScript} {client} onclose={() => (openScript = null)} onchange={load} onopentask={(tid) => ((openScript = null), (openTask = tid))} />
{/if}
{#if openTask}
	<TaskPanel id={openTask} onclose={() => (openTask = null)} onchange={load} />
{/if}

<style>
	.back {
		margin-bottom: 10px;
	}
	.back a {
		text-decoration: none;
	}
	.head {
		display: grid;
		gap: 6px;
		padding-bottom: 14px;
		border-bottom: var(--rule);
	}
	/* mesmo tamanho e peso dos títulos das páginas (title-xl); altura de linha 1 para o campo não cortar a letra */
	.name {
		line-height: 1;
		display: block;
		resize: none;
		overflow: hidden;
		border: 0;
		outline: none;
		background: none;
		padding: 0;
		width: 100%;
	}
	.name:focus {
		box-shadow: 0 2px 0 var(--accent);
	}
	.tabs {
		display: flex;
		gap: 22px;
		margin: 16px 0 18px;
		border-bottom: var(--rule-soft);
		overflow-x: auto;
		scrollbar-width: none;
	}
	.tabs button {
		background: none;
		border: 0;
		padding: 8px 0;
		font-size: var(--t-md);
		cursor: pointer;
		border-bottom: 2px solid transparent;
		flex: none;
	}
	.tabs button.on {
		border-bottom-color: var(--accent);
	}
	/* textos de apoio desta página: 13px (o .meta geral é 11px, pequeno demais aqui) */
	.meta {
		font-size: var(--t-sm);
	}
	.err {
		color: var(--accent);
	}
	.flash {
		position: fixed;
		bottom: 20px;
		left: 50%;
		transform: translateX(-50%);
		background: var(--black);
		color: var(--white);
		padding: 10px 16px;
		font-size: var(--t-sm);
		z-index: 20;
	}
	@media (max-width: 720px) {
		.name {
			font-size: clamp(40px, 12vw, 64px);
		}
	}
</style>
