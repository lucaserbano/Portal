<script lang="ts">
	// Contrato gerado do orçamento: conferir, emitir, salvar em PDF, assinar no gov.br e guardar o assinado
	import { page } from '$app/state';
	import { resolve } from '$app/paths';
	import { api } from '#lib/api.ts';
	import ContractDoc from '#lib/components/ars/ContractDoc.svelte';
	import type { Art } from '#lib/components/ars/ProposalDoc.svelte';
	import { today } from '#lib/dues.ts';
	import { dayText } from '#lib/pub.ts';

	type Client = { id: string; name: string; legal_name: string; tax_id: string; address: string; contact_email: string };
	type D = {
		contract: { id: string; title: string; status: 'rascunho' | 'enviado' | 'assinado' | 'encerrado'; signed_on: string | null; proposal_id: string; body: string; url: string | null };
		text: string; missing: string[]; signers: string[]; frozen: boolean; reviewed: boolean; art: Art; client: Client;
	};
	const id = page.params.id!;
	let d = $state<D | null>(null);
	let error = $state('');
	let msg = $state('');
	let busy = $state(false);
	let signedOn = $state(today());
	let checked = $state(false);
	const load = () => api<D>(`/contracts/${id}`).then((x) => (d = x));
	load().catch((e) => (error = e.message));

	async function run(what: () => Promise<unknown>, ok = 'salvo') {
		busy = true;
		try {
			await what();
			[msg, error] = [ok, ''];
		} catch (e) {
			[msg, error] = ['', (e as Error).message];
		}
		await load().catch(() => {});
		busy = false;
	}
	const patch = (b: object, ok?: string) => run(() => api(`/contracts/${id}`, { method: 'PATCH', body: JSON.stringify(b) }), ok);
	const legal = (b: Partial<Client>) => run(() => api(`/clients/${d!.client.id}/legal`, { method: 'PATCH', body: JSON.stringify(b) }));
	function upload(f: File | undefined) {
		if (!f) return;
		const fd = new FormData();
		fd.append('file', f);
		run(() => api(`/contracts/${id}/file`, { method: 'POST', body: fd }), 'PDF guardado');
	}
	const st = $derived(d?.contract.status);
</script>

{#if d}
	<div class="cols">
		<section class="edit noprint">
			<p class="sm"><a href="{resolve('/clientes/[id]', { id: d.client.id })}?aba=contrato">← {d.client.name}</a></p>
			<h1 class="title-lg">{d.contract.title}</h1>
			<p class="sm msg" role="status" class:err={!!error}>{error || msg}</p>
			{#if !d.reviewed && st === 'rascunho'}<p class="box note">O texto do contrato ainda não passou por um advogado. Quando passar, marque em <a href={resolve('/ajustes')}>Ajustes</a>.</p>{/if}

			{#if st === 'rascunho'}
				<h2>1. Quem assina pelo cliente</h2>
				<label>nome completo ou razão social<input class="field" value={d.client.legal_name} onchange={(e) => legal({ legal_name: e.currentTarget.value })} /></label>
				<label>CPF ou CNPJ<input class="field" value={d.client.tax_id} onchange={(e) => legal({ tax_id: e.currentTarget.value })} /></label>
				<label>endereço completo<input class="field" value={d.client.address} onchange={(e) => legal({ address: e.currentTarget.value })} /></label>
				<label>e-mail<input class="field" type="email" value={d.client.contact_email} onchange={(e) => legal({ contact_email: e.currentTarget.value })} /></label>
				<h2>2. Texto</h2>
				<details>
					<summary>mudar o texto deste contrato</summary>
					<textarea class="body" rows="22" aria-label="Texto do contrato" value={d.contract.body} onchange={(e) => patch({ body: e.currentTarget.value })}></textarea>
					<p class="sm">Os campos entre chaves são preenchidos sozinhos. O modelo para os próximos contratos fica em Ajustes.</p>
				</details>
				<h2>3. Emitir</h2>
				{#if d.missing.length}<p class="sm">Falta preencher: {d.missing.join(', ')}.</p>{/if}
				<p class="sm">Ao emitir, o texto e os dados ficam travados.</p>
				<button class="btn primary" disabled={busy || d.missing.length > 0} onclick={() => patch({ status: 'enviado' }, 'contrato emitido')}>emitir contrato</button>
			{:else}
				{#if st === 'enviado'}
					<h2>1. Salvar e assinar</h2>
					<ol class="sm">
						<li>Salve o contrato em PDF.</li>
						<li>Assine em <a href="https://assinador.iti.br" target="_blank" rel="noopener">assinador.iti.br</a> com a sua conta gov.br (prata ou ouro).</li>
						<li>Mande o arquivo já assinado para o cliente assinar no mesmo site.</li>
						<li>Confira as duas assinaturas em <a href="https://validar.iti.gov.br" target="_blank" rel="noopener">validar.iti.gov.br</a>.</li>
					</ol>
					<button class="btn" onclick={() => print()}>salvar em PDF</button>
					<h2>2. Guardar o PDF assinado</h2>
				{:else}<h2>{st === 'assinado' ? `Assinado em ${dayText(d.contract.signed_on ?? today(), { day: 'numeric', month: 'long', year: 'numeric' })}` : 'Encerrado'}</h2>{/if}
				<div class="row">
					{#if d.contract.url}<a class="btn" href={d.contract.url} target="_blank" rel="noopener">abrir PDF ↗</a>{/if}
					<label class="btn">{d.contract.url ? 'trocar PDF' : 'enviar PDF'}<input type="file" accept="application/pdf" hidden onchange={(e) => (upload(e.currentTarget.files?.[0]), (e.currentTarget.value = ''))} /></label>
				</div>
				{#if st === 'enviado'}
					<h2>3. Marcar como assinado</h2>
					<p class="sm">Cria o projeto com as etapas, as tarefas de entrada e as duas parcelas, pede o briefing e liga a central do cliente. O que é criado se ajusta em <a href={resolve('/ajustes')}>Ajustes</a>.</p>
					<label class="date">dia da assinatura<input class="field" type="date" bind:value={signedOn} /></label>
					<label class="chk"><input type="checkbox" bind:checked /> o PDF guardado tem as duas assinaturas</label>
					<button class="btn primary" disabled={busy || !checked || !d.contract.url || !signedOn} onclick={() => patch({ status: 'assinado', signed_on: signedOn }, 'contrato assinado: projeto e parcelas criados')}>marcar como assinado</button>
					<button class="link" disabled={busy} onclick={() => patch({ status: 'rascunho' }, 'voltou a rascunho')}>voltar a rascunho para corrigir</button>
				{:else if st === 'assinado'}
					<p class="sm"><a href="{resolve('/clientes/[id]', { id: d.client.id })}?aba=projeto">Ver o projeto</a>, <a href="{resolve('/clientes/[id]', { id: d.client.id })}?aba=contrato">as parcelas</a> ou <a href="{resolve('/clientes/[id]', { id: d.client.id })}?aba=central">a central do cliente</a>.</p>
					<div class="row">
						<button class="link" disabled={busy} onclick={() => patch({ status: 'encerrado' })}>encerrar</button>
						<button class="link" disabled={busy} onclick={() => patch({ status: 'enviado' }, 'assinatura desfeita: parcelas em aberto apagadas')}>marquei por engano</button>
					</div>
				{/if}
			{/if}
		</section>
		<div class="doc"><ContractDoc title={d.contract.title} text={d.text} signers={d.signers} art={d.art} draft={st === 'rascunho'} /></div>
	</div>
{:else if error}<p class="err">{error}</p>{:else}<p class="sm">carregando…</p>{/if}

<style>
	.cols {
		display: grid;
		grid-template-columns: minmax(0, 4fr) minmax(0, 7fr);
		gap: calc(var(--gutter) * 1.5);
		align-items: start;
	}
	.edit {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 14px;
		justify-items: start;
	}
	h2 {
		font-size: var(--t-md);
		font-weight: 700;
		width: 100%;
		border-top: var(--rule);
		padding-top: 10px;
		margin-top: 8px;
	}
	.sm,
	label,
	summary {
		font-size: var(--t-sm);
	}
	summary {
		cursor: pointer;
	}
	label:not(.btn, .chk),
	details {
		width: 100%;
	}
	.date .field {
		display: block;
		width: auto;
	}
	.note {
		padding: 10px 12px;
		font-size: var(--t-sm);
		border-color: var(--accent);
	}
	.field {
		font-size: var(--t-md);
		padding: 8px 0;
	}
	.body {
		width: 100%;
		margin: 10px 0 6px;
		padding: 10px;
		border: var(--rule);
		border-radius: 0;
		background: transparent;
		font: 400 13px / 1.5 var(--mono);
		resize: vertical;
	}
	ol {
		margin: 0;
		padding-left: 20px;
		display: grid;
		gap: 8px;
	}
	.row {
		display: flex;
		flex-wrap: wrap;
		gap: 10px 16px;
	}
	a.btn {
		text-decoration: none;
	}
	.link {
		background: none;
		border: 0;
		padding: 4px 0;
		font-size: var(--t-sm);
		cursor: pointer;
		text-decoration: underline;
		text-underline-offset: 3px;
	}
	.msg:empty {
		display: none;
	}
	.err {
		color: var(--accent);
	}
	.doc {
		border: var(--rule);
	}
	@media (max-width: 900px) {
		.cols {
			grid-template-columns: minmax(0, 1fr);
		}
	}
	@media print {
		.cols {
			display: block;
		}
		.doc {
			border: 0;
		}
	}
</style>
