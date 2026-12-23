<script lang="ts">
	// Ajustes: quem assina pela Ars, chave Pix, texto do contrato e o que é criado quando um contrato é assinado
	import { api } from '#lib/api.ts';
	type Settings = {
		contractor: { name: string; tax_id: string; address: string; city: string };
		pix_key: string;
		contract_model: string;
		reviewed: boolean;
		entry: { project_model: string; form_id: string | null; tasks: { title: string; days: number }[] };
	};
	type D = { settings: Settings; default_model: string; fields: Record<string, string>; forms: { id: string; title: string }[]; models: { id: string; name: string }[] };
	let d = $state<D | null>(null);
	let s = $state<Settings | null>(null);
	let tasks = $state('');
	let model = $state('');
	let msg = $state('');
	let bad = $state(false);
	const load = () =>
		api<D>('/business').then((x) => {
			d = x;
			s = x.settings;
			model = x.settings.contract_model || x.default_model;
			tasks = x.settings.entry.tasks.map((t) => `${t.days}: ${t.title}`).join('\n');
		});
	load();
	/** "7: Marcar reunião" → { days: 7, title }. Sem número = no dia da assinatura */
	const parse = (v: string) =>
		v.split('\n').map((l) => {
			const m = /^\s*(\d+)\s*:\s*(.*)$/.exec(l);
			return m ? { days: Number(m[1]), title: m[2] } : { days: 0, title: l };
		});
	async function save(e: SubmitEvent) {
		e.preventDefault();
		if (!s || !d) return;
		try {
			// texto igual ao de partida não é gravado: assim ele acompanha as correções do portal
			await api('/business', { method: 'PUT', body: JSON.stringify({ ...s, contract_model: model.trim() === d.default_model.trim() ? '' : model, entry: { ...s.entry, tasks: parse(tasks) } }) });
			await load();
			[msg, bad] = ['salvo', false];
		} catch (err) {
			[msg, bad] = [(err as Error).message, true];
		}
	}
</script>

{#if d && s}
	<form onsubmit={save}>
		<label>nome completo ou razão social de quem assina<input class="field" autocomplete="off" bind:value={s.contractor.name} /></label>
		<label>CPF ou CNPJ<input class="field" autocomplete="off" bind:value={s.contractor.tax_id} /></label>
		<label>endereço completo<input class="field" autocomplete="off" bind:value={s.contractor.address} /></label>
		<label>cidade (aparece na capa do orçamento e no foro)<input class="field" placeholder="Cidade-UF" autocomplete="off" bind:value={s.contractor.city} /></label>
		<label>chave Pix<input class="field" autocomplete="off" bind:value={s.pix_key} /></label>
		<p class="sm">Contratos já emitidos não mudam quando você altera estes dados.</p>

		<h3>Quando um contrato é assinado</h3>
		<label>etapas do projeto<select bind:value={s.entry.project_model}>{#each d.models as m (m.id)}<option value={m.id}>{m.name}</option>{/each}</select></label>
		<label>formulário de briefing<select bind:value={s.entry.form_id}><option value={null}>nenhum</option>{#each d.forms as f (f.id)}<option value={f.id}>{f.title}</option>{/each}</select></label>
		<label>tarefas, uma por linha (dias depois da assinatura: tarefa)<textarea rows="6" bind:value={tasks}></textarea></label>

		<h3>Texto do contrato</h3>
		<details>
			<summary>ver e mudar o modelo</summary>
			<textarea class="model" rows="24" aria-label="Modelo do contrato" bind:value={model}></textarea>
			<p class="sm">Uma linha com # vira título de cláusula. Campos: {Object.keys(d.fields).map((k) => `{{${k}}}`).join(' ')}</p>
			<button type="button" class="link" onclick={() => (model = d!.default_model)}>voltar ao modelo de partida</button>
		</details>
		<label class="chk"><input type="checkbox" bind:checked={s.reviewed} /> um advogado já revisou este texto</label>
		<div class="row"><button class="btn dark">salvar</button><span class="sm" class:bad role="status">{msg}</span></div>
	</form>
{:else}<p class="sm">carregando…</p>{/if}

<style>
	form {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 14px;
	}
	label,
	.sm,
	summary {
		font-size: var(--t-sm);
	}
	summary {
		cursor: pointer;
	}
	h3 {
		font-weight: 700;
		border-top: var(--rule);
		padding-top: 10px;
		margin-top: 8px;
	}
	.field {
		padding: 7px 0;
		font-size: var(--t-md);
	}
	select {
		display: block;
		width: 100%;
		margin-top: 4px;
		border: var(--rule);
		border-radius: 0;
		background: var(--white);
		padding: 8px;
	}
	textarea {
		display: block;
		width: 100%;
		margin-top: 6px;
		padding: 10px;
		border: var(--rule);
		border-radius: 0;
		background: transparent;
		resize: vertical;
	}
	.model {
		font: 400 13px / 1.5 var(--mono);
	}
	details .sm {
		margin: 6px 0;
		overflow-wrap: anywhere;
	}
	.row {
		display: flex;
		gap: 12px;
		align-items: center;
	}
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
	}
	.bad {
		color: var(--accent);
	}
</style>
