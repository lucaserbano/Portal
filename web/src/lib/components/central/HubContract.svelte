<script lang="ts">
	// Contrato: abre com o código de 6 números. A permissão vale 30 minutos e fica só na memória desta página.
	import { dayText, pub } from '#lib/pub.ts';
	type Contract = { title: string; status: 'enviado' | 'assinado' | 'encerrado'; signed_on: string | null; url: string };
	/** base: /c/<código do link> */
	let { base }: { base: string } = $props();
	let code = $state('');
	let permit = $state('');
	let list = $state<Contract[] | null>(null);
	let busy = $state(false);
	let error = $state('');
	const STATUS = { enviado: 'para assinar', assinado: 'assinado', encerrado: 'encerrado' };

	async function load() {
		const d = await pub<{ locked: boolean; contracts?: Contract[] }>(`${base}/contrato`, { headers: { 'X-Acesso': permit } });
		list = d.locked ? null : d.contracts!;
		if (d.locked) error = 'O acesso venceu. Digite o código de novo.';
	}
	async function unlock(e: SubmitEvent) {
		e.preventDefault();
		busy = true;
		error = '';
		try {
			permit = (await pub<{ permit: string }>(`${base}/desbloquear`, { body: { code } })).permit;
			await load();
		} catch (err) {
			error = (err as Error).message;
		} finally {
			code = '';
			busy = false;
		}
	}
	// o endereço do arquivo dura 10 minutos: troca antes de vencer, enquanto a página estiver aberta
	$effect(() => {
		if (!list) return;
		const t = setInterval(() => load().catch(() => {}), 8 * 60_000);
		return () => clearInterval(t);
	});
</script>

{#if list}
	{#each list as c, i (i)}
		<section>
			<h2 class="title-lg">{c.title}</h2>
			<p>{STATUS[c.status]}{c.status !== 'enviado' && c.signed_on ? `, assinado em ${dayText(c.signed_on, { day: 'numeric', month: 'long', year: 'numeric' })}` : ''}</p>
			<a class="btn go" href={c.url} target="_blank" rel="noopener">abrir o contrato (PDF)</a>
		</section>
	{/each}
{:else}
	<form onsubmit={unlock}>
		<label for="code">Para abrir o contrato, digite o código de 6 números que você recebeu.</label>
		<input id="code" class="code" bind:value={code} inputmode="numeric" autocomplete="one-time-code" maxlength="9" required aria-describedby={error ? 'code-err' : undefined} />
		{#if error}<p id="code-err" class="err" role="alert">{error}</p>{/if}
		<button class="btn go" disabled={busy}>{busy ? 'abrindo…' : 'abrir'}</button>
		<p class="help">Não tem o código? Peça para quem enviou este link.</p>
	</form>
{/if}

<style>
	section {
		border-top: var(--rule);
		padding-top: 14px;
		display: grid;
		gap: 10px;
		justify-items: start;
	}
	form {
		display: grid;
		gap: 14px;
		justify-items: start;
		max-width: 480px;
	}
	.code {
		width: 9ch;
		font-size: 28px !important;
		letter-spacing: 0.12em;
		font-variant-numeric: tabular-nums;
		border: var(--rule);
		border-radius: 0;
		background: transparent;
		padding: 10px 12px;
	}
	.go {
		padding: 14px 24px;
		background: var(--accent);
		border-color: var(--accent);
		color: var(--on-accent, #fff);
		font-weight: 700;
		text-decoration: none;
	}
	.err {
		font-weight: 700;
	}
	.help {
		font-size: var(--t-sm);
		color: var(--grey);
	}
</style>
