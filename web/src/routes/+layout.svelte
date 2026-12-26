<script lang="ts">
	import '../app.css';
	import favicon from '#lib/assets/favicon.svg';
	import { page } from '$app/state';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { api } from '#lib/api.ts';
	import { auth, isClientHost } from '#lib/session.svelte.ts';
	import type { LayoutProps } from './$types';
	import { claude } from '#lib/claude.svelte.ts';
	import ClaudePanel from '#lib/components/ClaudePanel.svelte';
	import Intro from '#lib/components/Intro.svelte';
	import Symbol from '#lib/components/Symbol.svelte';
	import Wordmark from '#lib/components/Wordmark.svelte';
	import { theme, setTheme } from '#lib/theme.svelte.ts';

	let { children }: LayoutProps = $props();

	const nav = [
		{ href: '/', label: 'hoje' },
		{ href: '/quadros', label: 'quadros' },
		{ href: '/inbox', label: 'inbox' },
		{ href: '/agenda', label: 'agenda' },
		{ href: '/formularios', label: 'formulários' },
		{ href: '/clientes', label: 'clientes' },
		{ href: '/mapas', label: 'mapas' }
	] as const;

	const isLogin = $derived(page.route.id === '/login');
	// formulário público (/f/slug): sem login e sem o menu do portal
	const isPublic = $derived(/^\/(f|t|c|a|r|p|agendar|reuniao|privacidade)(\/|$)/.test(page.route.id ?? ''));
	// no endereço dos clientes, o portal não existe: nem a tela de login aparece
	const isWrongPlace = $derived(isClientHost && !isPublic);

	$effect(() => {
		if (isLogin || isPublic || isWrongPlace || auth.in) return;
		auth.check().then((ok) => {
			if (!ok) goto(resolve('/login'));
		});
	});

	function active(href: string) {
		const id = page.route.id ?? '';
		return href === '/' ? id === '/' : id.startsWith(href) || (href === '/quadros' && id.startsWith('/b/'));
	}

	// Abertura: toda vez que se chega à página principal (login, recarregar, voltar para "hoje")
	let showIntro = $state(false);
	let introKey = $state(0);
	let lastRoute = '';
	$effect(() => {
		const id = page.route.id ?? '';
		if (id === '/' && lastRoute !== '/' && auth.in) {
			showIntro = true;
			introKey++;
		}
		lastRoute = id;
	});

	// menus "quadros" e "clientes": abrem a lista para ir direto a um quadro ou cliente
	// as listas são carregadas antes (ao entrar) e atualizadas em segundo plano: o menu abre inteiro de uma vez
	type Menu = 'quadros' | 'clientes';
	type Item = { id: string; name: string };
	let menuOpen = $state<Menu | null>(null);
	let lists = $state<Record<Menu, Item[] | null>>({ quadros: null, clientes: null });
	async function loadList(m: Menu) {
		try {
			lists[m] =
				m === 'quadros'
					? (await api<{ boards: Item[] }>('/boards')).boards
					: (await api<{ clients: Item[] }>('/clients')).clients;
		} catch {
			/* fica com a lista anterior */
		}
	}
	$effect(() => {
		if (auth.in && !isLogin && !isPublic) (loadList('quadros'), loadList('clientes'));
	});
	function openMenu(m: Menu) {
		menuOpen = m;
		loadList(m);
	}
	function toggleMenu(m: Menu) {
		if (menuOpen === m) menuOpen = null;
		else openMenu(m);
	}
	// no computador, passar o mouse abre; ao sair, fecha depois de um instante (dá tempo de chegar ao submenu)
	let hoverTimer: ReturnType<typeof setTimeout> | undefined;
	function hoverIn(e: PointerEvent, m: Menu) {
		if (e.pointerType !== 'mouse') return;
		clearTimeout(hoverTimer);
		if (menuOpen !== m) openMenu(m);
	}
	function hoverOut(e: PointerEvent) {
		if (e.pointerType !== 'mouse') return;
		clearTimeout(hoverTimer);
		hoverTimer = setTimeout(() => (menuOpen = null), 220);
	}
	function closeMenus(e: MouseEvent) {
		if (menuOpen && !(e.target as HTMLElement).closest('.qwrap')) menuOpen = null;
	}
	const MENU = {
		quadros: { all: 'todos os quadros', href: '/quadros' as const, item: (id: string) => resolve('/b/[id]', { id }) },
		clientes: { all: 'todos os clientes', href: '/clientes' as const, item: (id: string) => resolve('/clientes/[id]', { id }) }
	};
	const curId = $derived(page.route.id === '/b/[id]' || page.route.id === '/clientes/[id]' ? page.params.id : '');

	// prazo: ao abrir um campo de data e hora vazio, ele já vem com hoje ao meio-dia (12:00)
	// se a pessoa sair sem mudar nada, a data sugerida fica valendo; Esc desfaz
	$effect(() => {
		const pad = (n: number) => String(n).padStart(2, '0');
		const noon = () => {
			const d = new Date();
			return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T12:00`;
		};
		let filled: HTMLInputElement | null = null;
		const onFocus = (e: FocusEvent) => {
			const el = e.target as HTMLInputElement;
			if (el?.type !== 'datetime-local' || el.value || el.dataset.noon === 'off' || el.disabled || el.readOnly) return;
			el.value = noon();
			filled = el;
		};
		const onChange = (e: Event) => {
			if (e.target === filled) filled = null;
		};
		const onKey = (e: KeyboardEvent) => {
			if (e.key === 'Escape' && e.target === filled) (filled!.value = ''), (filled = null);
		};
		const onBlur = (e: FocusEvent) => {
			if (e.target !== filled) return;
			const el = filled!;
			filled = null;
			el.dispatchEvent(new Event('input', { bubbles: true }));
			el.dispatchEvent(new Event('change', { bubbles: true }));
		};
		document.addEventListener('focusin', onFocus, true);
		document.addEventListener('change', onChange, true);
		document.addEventListener('keydown', onKey, true);
		document.addEventListener('focusout', onBlur, true);
		return () => {
			document.removeEventListener('focusin', onFocus, true);
			document.removeEventListener('change', onChange, true);
			document.removeEventListener('keydown', onKey, true);
			document.removeEventListener('focusout', onBlur, true);
		};
	});

	// o painel do Claude empurra a tela para o lado em vez de cobrir (no celular, cobre)
	$effect(() => {
		document.documentElement.classList.toggle('docked', claude.open && auth.in && !isLogin && !isPublic);
	});

	const toggleTheme = () => setTheme(theme.v === 'dark' ? 'light' : 'dark');
	$effect(() => {
		document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme.v === 'dark' ? '#000000' : '#ffffff');
	});

	async function logout() {
		await api('/auth/logout', { method: 'POST' }).catch(() => {});
		auth.clear();
		claude.open = false;
		claude.reset();
		goto(resolve('/login'));
	}
</script>

<svelte:head>
	<link rel="icon" href={favicon} />
</svelte:head>

<svelte:window onclick={closeMenus} onkeydown={(e) => e.key === 'Escape' && (menuOpen = null)} />

{#if isWrongPlace}
	<main class="page wrong">
		<h1 class="title-lg">Link inválido.</h1>
		<p class="label">Confira o endereço com quem enviou.</p>
	</main>
{:else if isLogin || isPublic}
	{@render children()}
{:else if auth.in}
	<header class="page top noprint">
		<div class="bar grid">
			<a class="brand" href={resolve('/')} aria-label="Πύλη, hoje"><Symbol size={22} /><Wordmark height="30px" /></a>
			<nav aria-label="Principal">
				{#each nav as item (item.href)}
					{#if item.href === '/quadros' || item.href === '/clientes'}
						{@const m = item.label as Menu}
						<!-- "quadros" e "clientes" abrem a lista para ir direto a um quadro ou cliente -->
						<span class="qwrap" role="presentation" onpointerenter={(e) => hoverIn(e, m)} onpointerleave={hoverOut}>
							<button class="qbtn" class:on={active(item.href)} aria-expanded={menuOpen === m} aria-haspopup="menu" onclick={() => toggleMenu(m)}
								><span class="caret">{menuOpen === m ? '▴' : '▾'}</span> {item.label}</button
							>
							{#if menuOpen === m && lists[m]}
								<div class="qmenu" role="menu">
									{#each lists[m] as b (b.id)}
										<a role="menuitem" href={MENU[m].item(b.id)} class:cur={active(item.href) && curId === b.id} onclick={() => (menuOpen = null)}>{b.name}</a>
									{/each}
									<a role="menuitem" class="sub" href={resolve(MENU[m].href)} onclick={() => (menuOpen = null)}>{MENU[m].all}</a>
								</div>
							{/if}
						</span>
					{:else}
						<a href={resolve(item.href)} class:on={active(item.href)} aria-current={active(item.href) ? 'page' : undefined}>{item.label}</a>
					{/if}
				{/each}
			</nav>
			<span class="right">
				<button class="out" class:on={claude.open} aria-expanded={claude.open} onclick={() => (claude.open = !claude.open)}>claude</button>
				<a class="out" href={resolve('/galeria')} class:on={active('/galeria')}>galeria</a>
				<a class="out" href={resolve('/ajustes')} class:on={active('/ajustes')}>ajustes</a>
				<button class="out" onclick={toggleTheme} aria-label="Alternar modo noturno">{theme.v === 'dark' ? 'dia' : 'noite'}</button>
				<button class="out" onclick={logout}>sair</button>
			</span>
		</div>
	</header>
	<main class="page">
		{@render children()}
	</main>
	{#if claude.open}<ClaudePanel />{/if}
	{#if showIntro}
		{#key introKey}<Intro ondone={() => (showIntro = false)} />{/key}
	{/if}
{/if}

<style>
	.wrong {
		display: grid;
		gap: 8px;
		padding-top: calc(var(--gutter) * 2);
	}
	.top {
		padding-bottom: 0;
	}
	.bar {
		align-items: baseline;
		/* no app do iPhone a página vai até debaixo da barra de status, onde o iOS põe um degradê:
		   o menu começa abaixo dessa área */
		padding: max(18px, calc(env(safe-area-inset-top, 0px) + 14px + var(--top-extra))) 0 14px;
		border-bottom: var(--rule);
		margin-bottom: calc(var(--gutter) * 1.5);
	}
	.brand {
		grid-column: 1 / span 2;
		display: inline-flex;
		align-items: center;
		gap: 9px;
		align-self: center;
		font-size: 22px;
		font-weight: 900;
		letter-spacing: -0.03em;
		line-height: 1;
		text-decoration: none;
	}
	nav {
		grid-column: 3 / span 6;
		display: flex;
		flex-wrap: wrap;
		gap: 4px 28px;
		font-size: var(--t-sm);
	}
	nav a {
		text-decoration: none;
	}
	.qwrap {
		position: relative;
	}
	.qbtn {
		background: none;
		border: 0;
		padding: 0;
		font: inherit;
		color: inherit;
		cursor: pointer;
	}
	.qbtn.on,
	.qbtn:hover {
		text-decoration: underline;
		text-decoration-color: var(--accent);
		text-decoration-thickness: 2px;
		text-underline-offset: 5px;
	}
	.caret {
		font-size: 10px;
		color: var(--grey);
	}
	/* faixa invisível entre a palavra e o submenu: o mouse passa por ela sem fechar o menu */
	.qmenu::before {
		content: '';
		position: absolute;
		left: 0;
		right: 0;
		bottom: 100%;
		height: 12px;
	}
	.qmenu {
		position: absolute;
		top: calc(100% + 10px);
		left: -12px;
		z-index: 30;
		min-width: 220px;
		background: var(--white);
		border: var(--rule);
		display: grid;
	}
	.qmenu a {
		padding: 11px 14px;
		border-bottom: var(--rule-soft);
		font-size: var(--t-md);
	}
	.qmenu a:hover,
	.qmenu a.cur {
		background: var(--black);
		color: var(--white);
		text-decoration: none;
	}
	.qmenu a.sub {
		font-size: var(--t-sm);
		color: var(--grey);
	}
	.qmenu a.sub:last-child {
		border-bottom: 0;
	}
	nav a:hover,
	nav a.on {
		text-decoration: underline;
		text-decoration-color: var(--accent);
		text-decoration-thickness: 2px;
		text-underline-offset: 5px;
	}
	.right {
		grid-column: 9 / span 4;
		justify-self: end;
		display: flex;
		gap: 18px;
	}
	.out {
		background: none;
		border: 0;
		padding: 0;
		font-size: var(--t-sm);
		cursor: pointer;
	}
	.out:hover,
	.out.on {
		color: var(--accent);
	}
	a.out {
		text-decoration: none;
	}
	/* no computador: itens à esquerda, logo no centro, e o resto no canto direito */
	@media (min-width: 721px) {
		.bar {
			grid-template-columns: 1fr auto 1fr;
			align-items: center;
			gap: 0 40px;
		}
		nav {
			grid-column: 1;
			grid-row: 1;
		}
		.brand {
			grid-column: 2;
			grid-row: 1;
			justify-self: center;
		}
		.right {
			grid-column: 3;
			grid-row: 1;
		}
	}
	@media (max-width: 720px) {
		.brand {
			grid-column: 1 / span 6;
		}
		.right {
			grid-column: 7 / span 6;
		}
		nav {
			grid-row: 2;
			grid-column: 1 / -1;
			gap: 4px 18px;
		}
	}
</style>
