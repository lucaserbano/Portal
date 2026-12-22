<script lang="ts">
	// Ajustes: confere se os avisos por e-mail estão chegando
	import { api } from '#lib/api.ts';

	let sending = $state(false);
	let to = $state('');
	let error = $state('');

	async function send() {
		sending = true;
		to = error = '';
		await api<{ to: string }>('/mail/test', { method: 'POST' })
			.then((d) => (to = d.to))
			.catch((e) => (error = e.message));
		sending = false;
	}
</script>

<button class="btn dark" onclick={send} disabled={sending}>{sending ? 'enviando…' : 'enviar e-mail de teste'}</button>
<div aria-live="polite">
	{#if to}<p class="meta">Enviado para <b>{to}</b>. Se não chegar em alguns minutos, olhe o spam.</p>{/if}
	{#if error}<p class="err">{error}</p>{/if}
</div>

<style>
	.btn.dark {
		background: var(--black);
		border-color: var(--black);
		color: var(--white);
		justify-self: start;
	}
	b {
		font-weight: 600;
	}
	.err {
		color: var(--accent);
	}
</style>
