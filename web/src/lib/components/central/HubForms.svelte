<script lang="ts">
	// Formulários na central: os que esperam resposta e os já respondidos
	import FormFields, { type Field } from '#lib/components/FormFields.svelte';
	import Turnstile from '#lib/components/Turnstile.svelte';
	import { pub } from '#lib/pub.ts';
	type Pending = { id: string; title: string; description: string; fields: Field[] };
	type Done = { id: string; title: string; answered_at: number; answers: { label: string; value: string | string[] }[] };
	let { path, onchange = () => {} }: { path: string; onchange?: () => void } = $props();
	let data = $state<{ pending: Pending[]; answered: Done[] } | null>(null);
	let openId = $state('');
	let values = $state<Record<string, string | string[]>>({});
	let website = $state('');
	let turnstile = $state('');
	let robot = $state<Turnstile>();
	let busy = $state(false);
	let error = $state('');
	let thanks = $state('');

	const load = () =>
		pub<NonNullable<typeof data>>(path)
			.then((d) => {
				data = d;
				openId = d.pending.length === 1 ? d.pending[0].id : '';
			})
			.catch((e) => (error = e.message));
	$effect(() => void load());
	function toggle(id: string) {
		openId = openId === id ? '' : id;
		values = {};
		error = '';
	}
	async function submit(e: SubmitEvent, f: Pending) {
		e.preventDefault();
		const missing = f.fields.find((x) => x.required && x.type === 'checks' && !((values[x.id] as string[]) ?? []).length);
		if (missing) return (error = `Responda: ${missing.label}`);
		busy = true;
		error = '';
		try {
			const r = await pub<{ thanks?: string }>(`${path}/${f.id}`, { body: { answers: values, website, turnstile } });
			thanks = r.thanks || 'Resposta enviada. Obrigado!';
			values = {};
			await load();
			onchange();
			scrollTo({ top: 0 });
		} catch (err) {
			error = (err as Error).message;
		} finally {
			busy = false;
			robot?.reset();
		}
	}
	const date = (t: number) => new Date(t * 1000).toLocaleDateString('pt-BR', { day: 'numeric', month: 'long', year: 'numeric' });
</script>

{#if thanks}<p class="thanks" role="status">{thanks}</p>{/if}
{#if !data}<p>{error || 'carregando…'}</p>
{:else}
	{#each data.pending as f (f.id)}
		<section class="f">
			<h2><button class="head" aria-expanded={openId === f.id} onclick={() => toggle(f.id)}><span class="title-lg">{f.title}</span><span class="act">{openId === f.id ? 'fechar' : 'responder'}</span></button></h2>
			{#if openId === f.id}
				{#if f.description}<p class="desc">{f.description}</p>{/if}
				<form onsubmit={(e) => submit(e, f)}>
					<FormFields fields={f.fields} bind:values />
					<input class="hp" tabindex="-1" autocomplete="off" aria-hidden="true" bind:value={website} />
					<Turnstile bind:this={robot} bind:token={turnstile} />
					{#if error}<p class="err" role="alert">{error}</p>{/if}
					<button class="btn go" disabled={busy}>{busy ? 'enviando…' : 'enviar'}</button>
				</form>
			{/if}
		</section>
	{/each}
	{#if !data.pending.length && !thanks}<p>Nenhum formulário esperando resposta.</p>{/if}
	{#if data.answered.length}
		<h2 class="label done">respondidos</h2>
		{#each data.answered as f (f.id)}
			<details class="f">
				<summary><b>{f.title}</b> <span class="meta">{date(f.answered_at)}</span></summary>
				<dl>
					{#each f.answers as a, i (i)}<dt>{a.label}</dt><dd>{Array.isArray(a.value) ? a.value.join(', ') : a.value || 'sem resposta'}</dd>{/each}
				</dl>
			</details>
		{/each}
	{/if}
{/if}

<style>
	.f {
		border-top: var(--rule);
		padding-top: 12px;
		display: grid;
		gap: 18px;
	}
	.head {
		width: 100%;
		min-height: 44px;
		display: flex;
		justify-content: space-between;
		gap: 16px;
		align-items: baseline;
		background: none;
		border: 0;
		padding: 0;
		cursor: pointer;
		text-align: left;
	}
	.act {
		text-decoration: underline;
		text-underline-offset: 3px;
	}
	.desc {
		white-space: pre-wrap;
		max-width: 62ch;
	}
	form {
		display: grid;
		gap: 28px;
		max-width: 680px;
	}
	.go {
		justify-self: start;
		padding: 14px 32px;
		background: var(--accent);
		border-color: var(--accent);
		color: var(--on-accent, #fff);
		font-weight: 700;
	}
	.thanks {
		font-size: var(--t-lg);
		font-weight: 700;
	}
	.err {
		font-weight: 700;
	}
	.done {
		font-weight: 700;
		margin-top: 20px;
	}
	summary {
		cursor: pointer;
		min-height: 32px;
	}
	dl {
		margin: 12px 0 0;
		max-width: 65ch;
	}
	dt {
		font-size: var(--t-sm);
		color: var(--grey);
	}
	dd {
		margin: 2px 0 14px;
		white-space: pre-wrap;
		overflow-wrap: anywhere;
	}
	.hp {
		position: absolute;
		left: -9999px;
		width: 1px;
		height: 1px;
		opacity: 0;
	}
</style>
