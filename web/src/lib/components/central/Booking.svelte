<script lang="ts">
	// Marcar uma reunião: usado em /agendar (qualquer pessoa) e na central do cliente
	import Turnstile from '#lib/components/Turnstile.svelte';
	import SlotPicker from '#lib/components/central/SlotPicker.svelte';
	import { hour, longDay, pub } from '#lib/pub.ts';

	let { path, onbooked = () => {} }: { path: string; onbooked?: () => void } = $props();
	type Open = { open: boolean; minutes: number; slots: number[] };
	const uid = $props.id();
	let info = $state<Open | null>(null);
	let start = $state<number | null>(null);
	let name = $state('');
	let email = $state('');
	let phone = $state('');
	let note = $state('');
	let website = $state(''); // isca para robôs
	let turnstile = $state('');
	let robot = $state<Turnstile>();
	let busy = $state(false);
	let error = $state('');
	let done = $state<{ start_at: number; manage: string } | null>(null);
	let box: HTMLElement;

	async function load() {
		try {
			info = await pub<Open>(path);
		} catch (e) {
			error = (e as Error).message;
		}
	}
	$effect(() => void load());

	async function submit(e: SubmitEvent) {
		e.preventDefault();
		if (!start) return;
		busy = true;
		error = '';
		try {
			done = await pub(path, { body: { name, email, phone, note, start, website, turnstile } });
			box.scrollIntoView({ block: 'start' });
			onbooked();
		} catch (err) {
			error = (err as Error).message;
			start = null;
			load(); // o horário pode ter sido ocupado: atualiza a lista
		} finally {
			busy = false;
			robot?.reset();
		}
	}
</script>

<div class="booking" bind:this={box}>
	{#if done}
		<div class="ok" role="status">
			<h2 class="title-lg">Reunião marcada</h2>
			<p class="when">{longDay(done.start_at)}, às {hour(done.start_at)}</p>
			<p>Horário de Brasília. Enviamos a confirmação para {email}, com o link do Google Meet e o convite para a sua agenda.</p>
			<p><a href={done.manage}>Ver, remarcar ou cancelar</a></p>
		</div>
	{:else if !info}
		<p>{error || 'carregando…'}</p>
		{#if error}<button class="btn" onclick={() => ((error = ''), load())}>tentar de novo</button>{/if}
	{:else if !info.open}
		<p>O agendamento está fechado no momento.</p>
	{:else if !info.slots.length}
		<p>Nenhum horário livre nas próximas semanas. Tente de novo amanhã.</p>
	{:else}
		<p>Reunião de {info.minutes} minutos pelo Google Meet.</p>
		<SlotPicker slots={info.slots} bind:value={start} />
		{#if error}<p class="err" role="alert">{error}</p>{/if}
		{#if start}
			<form onsubmit={submit}>
				<p class="when">{longDay(start)}, às {hour(start)}</p>
				<label for="n-{uid}">nome</label>
				<input id="n-{uid}" class="field" bind:value={name} required maxlength="80" autocomplete="name" />
				<label for="e-{uid}">e-mail</label>
				<input id="e-{uid}" class="field" type="email" bind:value={email} required maxlength="200" autocomplete="email" />
				<label for="p-{uid}">telefone (opcional)</label>
				<input id="p-{uid}" class="field" type="tel" bind:value={phone} maxlength="40" autocomplete="tel" />
				<label for="a-{uid}">sobre o que vamos falar (opcional)</label>
				<textarea id="a-{uid}" class="field" rows="3" bind:value={note} maxlength="1000"></textarea>
				<input class="hp" tabindex="-1" autocomplete="off" aria-hidden="true" bind:value={website} />
				<Turnstile bind:this={robot} bind:token={turnstile} />
				<button class="btn go" disabled={busy}>{busy ? 'marcando…' : 'marcar reunião'}</button>
			</form>
		{/if}
	{/if}
</div>

<style>
	.booking,
	.ok {
		display: grid;
		gap: 20px;
		scroll-margin-top: 20px;
	}
	.ok {
		gap: 10px;
	}
	.when {
		font-size: var(--t-lg);
		font-weight: 700;
		line-height: 1.15;
	}
	.when::first-letter {
		text-transform: uppercase;
	}
	form {
		display: grid;
		gap: 4px;
		max-width: 560px;
		border-top: var(--rule);
		padding-top: 20px;
	}
	label {
		margin-top: 14px;
		font-size: var(--t-sm);
		font-weight: 700;
	}
	textarea {
		resize: vertical;
	}
	.go {
		justify-self: start;
		margin-top: 20px;
		padding: 14px 28px;
		font-weight: 700;
		background: var(--accent);
		border-color: var(--accent);
		color: var(--on-accent, #fff);
	}
	.err {
		font-weight: 700;
	}
	.hp {
		position: absolute;
		left: -9999px;
		width: 1px;
		height: 1px;
		opacity: 0;
	}
</style>
