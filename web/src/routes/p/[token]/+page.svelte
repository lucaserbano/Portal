<script lang="ts">
	// Orçamento que a pessoa recebe: ler, salvar em PDF e aceitar
	import { page } from '$app/state';
	import ProposalDoc, { type Proposal } from '#lib/components/ars/ProposalDoc.svelte';
	import PublicFooter from '#lib/components/PublicFooter.svelte';
	import Turnstile from '#lib/components/Turnstile.svelte';
	import { applyBrand } from '#lib/brand.ts';
	import { ARS, dayText, pub } from '#lib/pub.ts';
	applyBrand(ARS);

	const path = `/p/${encodeURIComponent(page.params.token!)}`;
	let p = $state<Proposal | null>(null);
	let error = $state('');
	let name = $state('');
	let busy = $state(false);
	let sendError = $state('');
	let justNow = $state(false);
	let turnstile = $state('');
	let robot = $state<Turnstile>();
	const load = () => pub<Proposal>(path).then((d) => (p = d));
	load().catch((e) => (error = e.message));

	async function accept(e: SubmitEvent) {
		e.preventDefault();
		if (!p) return;
		busy = true;
		sendError = '';
		try {
			await pub(`${path}/aceitar`, { body: { name, version: p.version, turnstile } });
			justNow = true;
			await load();
		} catch (err) {
			sendError = (err as Error).message;
			robot?.reset();
		} finally {
			busy = false;
		}
	}
</script>

<svelte:head><title>{p ? `Proposta: ${p.title}` : 'Proposta comercial'}</title></svelte:head>

<main>
	{#if p}
		<ProposalDoc {p} />
		<section class="act noprint">
			{#if p.state === 'aceito'}
				<h2 class="title-lg" role="status">{justNow ? 'Proposta aceita. Obrigado!' : 'Esta proposta já foi aceita.'}</h2>
				<p>O próximo passo é o contrato. Vamos pedir os dados que faltam e enviar o arquivo para você assinar pelo gov.br, sem custo.</p>
			{:else if p.state === 'aberto'}
				<h2 class="title-lg">Vamos em frente?</h2>
				<p>Ao aceitar, você confirma o que está incluído, o valor e o prazo. Nada é cobrado agora: o contrato vem em seguida.</p>
				<form onsubmit={accept}>
					<label for="nm">seu nome completo</label>
					<input id="nm" class="field" bind:value={name} autocomplete="name" maxlength="200" required />
					<Turnstile bind:this={robot} bind:token={turnstile} />
					{#if sendError}<p class="err" role="alert">{sendError}</p>{/if}
					<button class="btn go" disabled={busy}>{busy ? 'enviando…' : 'aceitar a proposta'}</button>
				</form>
			{:else}
				<h2 class="title-lg">{p.state === 'vencido' ? `Esta proposta venceu em ${dayText(p.valid_until!)}.` : 'Esta proposta foi encerrada.'}</h2>
				<p>Se ainda tiver interesse, fale com a gente para receber uma nova.</p>
			{/if}
			<button class="btn" onclick={() => print()}>salvar em PDF</button>
		</section>
		<div class="noprint"><PublicFooter /></div>
	{:else if error}<h1 class="title-lg">{error}</h1>{:else}<p>carregando…</p>{/if}
</main>

<style>
	main {
		--grey: color-mix(in srgb, var(--black) 78%, var(--white));
		max-width: 820px;
		margin: 0 auto;
		padding: clamp(0px, 4vw, 40px) clamp(0px, 4vw, 32px) 40px;
	}
	main > :not(:global(article)) {
		padding-inline: clamp(20px, 6vw, 40px);
	}
	/* mesma letra do documento */
	.act {
		font-family: 'Open Sans', system-ui, sans-serif;
		display: grid;
		gap: 16px;
		justify-items: start;
		padding-block: 40px 10px;
		max-width: 62ch;
	}
	.act h2 {
		font-family: 'canto', 'Cormorant Garamond', Georgia, serif;
		letter-spacing: 0;
	}
	form {
		display: grid;
		gap: 10px;
		width: 100%;
		max-width: 420px;
	}
	.go {
		justify-self: start;
		margin-top: 8px;
		padding: 15px 26px;
		background: var(--accent);
		border-color: var(--accent);
		color: var(--on-accent, #fff);
		font-weight: 700;
	}
	.btn {
		min-height: 44px;
	}
	.err {
		font-weight: 700;
	}
	@media print {
		main {
			max-width: none;
			padding: 0;
		}
	}
</style>
