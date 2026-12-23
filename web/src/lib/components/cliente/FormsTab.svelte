<script lang="ts">
	// Formulários que este cliente precisa preencher: aparecem na central dele
	import { resolve } from '$app/paths';
	import { api } from '#lib/api.ts';
	let { cid, onsay: say }: { cid: string; onsay: (m: string) => void } = $props();
	type Sent = { id: string; form_id: string; title: string; open: number; sent_at: number; answered_at: number | null };
	let sent = $state<Sent[] | null>(null);
	let forms = $state<{ id: string; title: string }[]>([]);
	let pick = $state('');
	const load = () =>
		api<{ assignments: Sent[]; forms: { id: string; title: string }[] }>(`/clients/${cid}/forms`)
			.then((d) => ((sent = d.assignments), (forms = d.forms)))
			.catch((e) => say(e.message));
	load();
	async function send() {
		try {
			await api(`/clients/${cid}/forms`, { method: 'POST', body: JSON.stringify({ form_id: pick }) });
			pick = '';
			say('já aparece na central do cliente');
		} catch (e) {
			say((e as Error).message);
		}
		await load();
	}
	async function drop(id: string) {
		await api(`/assignments/${id}`, { method: 'DELETE' });
		await load();
	}
	const date = (t: number) => new Date(t * 1000).toLocaleDateString('pt-BR');
</script>

<section>
	<p class="label">Escolha um formulário para este cliente responder. Ele aparece na central, em “formulários”, e a resposta chega por e-mail e em Formulários.</p>
	<div class="row">
		<select bind:value={pick} aria-label="Formulário">
			<option value="">escolha um formulário…</option>
			{#each forms as f (f.id)}<option value={f.id}>{f.title}</option>{/each}
		</select>
		<button class="btn dark" disabled={!pick} onclick={send}>pedir resposta</button>
	</div>
	<ul>
		{#each sent ?? [] as a (a.id)}
			<li>
				<a href={resolve('/formularios/[id]', { id: a.form_id })}>{a.title}</a>
				<span class="meta">{a.answered_at ? `respondido em ${date(a.answered_at)}` : `esperando desde ${date(a.sent_at)}${a.open ? '' : ' (formulário fechado: o cliente não vê)'}`}</span>
				<button class="link danger" onclick={() => drop(a.id)}>{a.answered_at ? 'tirar da lista' : 'cancelar'}</button>
			</li>
		{:else}{#if sent}<li class="meta">Nenhum formulário pedido a este cliente.</li>{/if}{/each}
	</ul>
</section>

<style>
	.btn.dark {
		background: var(--black);
		border-color: var(--black);
		color: var(--white);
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
	select {
		border: var(--rule);
		border-radius: 0;
		background: var(--white);
		padding: 9px 8px;
		max-width: 100%;
	}
	ul {
		list-style: none;
		margin: 8px 0 0;
		padding: 0;
		border-top: var(--rule);
	}
	li {
		display: grid;
		grid-template-columns: 1fr auto auto;
		gap: 4px 16px;
		align-items: baseline;
		padding: 10px 0;
		border-bottom: var(--rule-soft);
	}
	@media (max-width: 600px) {
		li {
			grid-template-columns: 1fr auto;
		}
		li a {
			grid-column: 1 / -1;
		}
	}
</style>
