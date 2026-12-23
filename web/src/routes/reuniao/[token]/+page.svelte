<script lang="ts">
	// Página de uma reunião marcada: entrar, remarcar ou cancelar (link da confirmação)
	import { page } from '$app/state';
	import PublicFooter from '#lib/components/PublicFooter.svelte';
	import SlotPicker from '#lib/components/central/SlotPicker.svelte';
	import { applyBrand, type Brand } from '#lib/brand.ts';
	import { ARS, hour, longDay, pub } from '#lib/pub.ts';
	type Meeting = { name: string; start_at: number; end_at: number; status: 'marcada' | 'cancelada'; past: boolean; meet_url: string | null; brand: Brand | null; now: number };
	const path = `/reserva/${encodeURIComponent(page.params.token!)}`;
	let m = $state<Meeting | null>(null);
	let error = $state('');
	let said = $state('');
	let mode = $state<'ver' | 'remarcar' | 'cancelar'>('ver');
	let slots = $state<number[] | null>(null);
	let start = $state<number | null>(null);
	let busy = $state(false);

	const load = () =>
		pub<Meeting>(path)
			.then((d) => {
				m = d;
				applyBrand(d.brand ?? ARS);
			})
			.catch((e) => (error = e.message));
	load();
	const live = $derived(!!m && m.status === 'marcada' && !m.past);
	const started = $derived(!!m && m.start_at <= m.now);

	async function askMove() {
		mode = 'remarcar';
		error = '';
		start = null;
		slots = null;
		try {
			slots = (await pub<{ slots: number[] }>('/agendar')).slots;
		} catch (e) {
			error = (e as Error).message;
			mode = 'ver';
		}
	}
	async function act(what: 'remarcar' | 'cancelar') {
		busy = true;
		error = '';
		try {
			await pub(`${path}/${what}`, { body: what === 'remarcar' ? { start } : {} });
			said = what === 'remarcar' ? 'Reunião remarcada. Enviamos o convite novo por e-mail.' : 'Reunião cancelada. Enviamos um aviso por e-mail.';
			mode = 'ver';
			await load();
		} catch (e) {
			error = (e as Error).message;
			if (what === 'remarcar') {
				start = null;
				slots = await pub<{ slots: number[] }>('/agendar').then((d) => d.slots).catch(() => slots);
			}
		} finally {
			busy = false;
		}
	}
</script>

<svelte:head><title>Sua reunião</title></svelte:head>

<main class="pub">
	{#if m}
		<header>
			{#if m.brand?.logo}<img class="logo" src={m.brand.logo} alt="" />{/if}
			<p class="label">{m.status === 'cancelada' ? 'Reunião cancelada' : m.past ? 'Reunião encerrada' : 'Sua reunião'}</p>
			<h1 class="title-xl" class:off={m.status === 'cancelada'}>{longDay(m.start_at)}, às {hour(m.start_at)}</h1>
			<p>Horário de Brasília. {m.name}, {Math.round((m.end_at - m.start_at) / 60)} minutos.</p>
		</header>
		{#if said}<p class="said" role="status">{said}</p>{/if}
		{#if error}<p class="said" role="alert">{error}</p>{/if}
		{#if live && mode === 'ver'}
			<div class="acts">
				{#if m.meet_url}<a class="btn go" href={m.meet_url} target="_blank" rel="noopener">entrar pelo Google Meet</a>{/if}
				{#if !started}
					<button class="btn" onclick={askMove}>remarcar</button>
					<button class="btn" onclick={() => ((mode = 'cancelar'), (error = ''))}>cancelar</button>
				{/if}
			</div>
		{:else if mode === 'cancelar'}
			<p>Cancelar esta reunião? O horário volta a ficar livre para outras pessoas.</p>
			<div class="acts">
				<button class="btn go" disabled={busy} onclick={() => act('cancelar')}>{busy ? 'cancelando…' : 'cancelar a reunião'}</button>
				<button class="btn" disabled={busy} onclick={() => (mode = 'ver')}>voltar</button>
			</div>
		{:else if mode === 'remarcar'}
			<h2 class="title-lg">Escolha o novo horário</h2>
			{#if !slots}<p>carregando…</p>
			{:else if !slots.length}<p>Nenhum horário livre nas próximas semanas.</p>
			{:else}<SlotPicker {slots} bind:value={start} />{/if}
			<div class="acts">
				<button class="btn go" disabled={busy || !start} onclick={() => act('remarcar')}>{busy ? 'remarcando…' : start ? `mudar para ${longDay(start)}, às ${hour(start)}` : 'mudar'}</button>
				<button class="btn" disabled={busy} onclick={() => (mode = 'ver')}>manter como está</button>
			</div>
		{/if}
	{:else if error}<h1 class="title-lg">{error}</h1>{:else}<p>carregando…</p>{/if}
	<PublicFooter />
</main>

<style>
	.pub {
		--grey: color-mix(in srgb, var(--black) 78%, var(--white));
		max-width: 900px;
		margin: 0 auto;
		padding: calc(var(--gutter) * 2) var(--gutter) calc(var(--gutter) * 3);
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 24px;
	}
	header {
		display: grid;
		gap: 10px;
		border-bottom: var(--rule);
		padding-bottom: 18px;
	}
	.title-xl {
		font-size: clamp(32px, 6vw, 60px);
		line-height: 1;
	}
	.title-xl::first-letter {
		text-transform: uppercase;
	}
	.off {
		text-decoration: line-through;
	}
	.logo {
		max-width: min(100%, 360px);
		max-height: 100px;
		object-fit: contain;
		object-position: left center;
	}
	.said {
		font-weight: 700;
	}
	.acts {
		display: flex;
		flex-wrap: wrap;
		gap: 10px;
	}
	.acts .btn {
		min-height: 48px;
		text-decoration: none;
	}
	.go {
		background: var(--accent);
		border-color: var(--accent);
		color: var(--on-accent, #fff);
		font-weight: 700;
	}
</style>
