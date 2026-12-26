<script lang="ts">
	// Confere o roteiro com a Resolução CFM nº 2.336/2023. Só avisa: não muda nem trava nada.
	import { streamApi } from '#lib/api.ts';
	import { claude } from '#lib/claude.svelte.ts';
	let { id }: { id: string } = $props();
	type Found = { trecho: string; artigo: number; regra: string; risco: 'alto' | 'medio' | 'baixo'; motivo: string; sugestao: string };
	let busy = $state(false);
	let err = $state('');
	let out = $state<{ resumo: string; achados: Found[] } | null>(null);
	const RISK = { alto: 'risco alto', medio: 'risco médio', baixo: 'risco baixo' };
	const ORDER = { alto: 0, medio: 1, baixo: 2 };
	export async function check() {
		if (busy) return;
		busy = true;
		err = '';
		out = null;
		try {
			const r = await streamApi<{ resumo: string; achados: Found[] }>(`/ai/cfm/${id}`);
			out = { ...r, achados: r.achados.toSorted((a, b) => ORDER[a.risco] - ORDER[b.risco]) };
		} catch (e) {
			err = (e as Error).message;
		} finally {
			busy = false;
		}
	}
</script>

{#if busy || err || out}
	<section class="cfm" aria-label="Verificação CFM" aria-live="polite">
		{#if busy}<p class="label">Conferindo com a Resolução CFM nº 2.336/2023. Leva até um minuto.</p>{/if}
		{#if err}<p class="label red">{err}</p>{/if}
		{#if out}
			<div class="top"><h3>{out.achados.length ? (out.achados.length === 1 ? '1 ponto para rever' : `${out.achados.length} pontos para rever`) : 'Nenhum risco apontado'}</h3><button class="link" onclick={() => (out = null)}>fechar</button></div>
			<p class="label">{out.resumo}</p>
			{#each out.achados as a, i (i)}
				<article>
					<p class="label"><b class:red={a.risco === 'alto'}>{RISK[a.risco]}</b>, art. {a.artigo}{a.artigo < 10 ? 'º' : ''}</p>
					{#if a.trecho}<blockquote>“{a.trecho}”</blockquote>{/if}
					<p>{a.motivo}</p>
					{#if a.sugestao}<p><b>Sugestão:</b> {a.sugestao}</p>{/if}
					{#if a.regra}<details><summary>o que diz a norma</summary><p class="label">{a.regra}</p></details>{/if}
				</article>
			{/each}
			{#if out.achados.length}
				<button class="btn" onclick={() => claude.ask(`Corrija este roteiro nestes pontos da Resolução CFM 2.336/2023, sem mudar o resto:\n${out!.achados.map((a) => `- ${a.trecho ? `“${a.trecho}”: ` : ''}${a.motivo} Sugestão: ${a.sugestao}`).join('\n')}`)}>pedir a correção ao claude</button>
			{/if}
			<p class="meta">É uma leitura automática e pode errar. Confira na norma antes de publicar. <a href="https://sistemas.cfm.org.br/normas/visualizar/resolucoes/BR/2023/2336" target="_blank" rel="noopener">texto oficial</a></p>
		{/if}
	</section>
{/if}

<style>
	.cfm {
		border: var(--rule);
		padding: 14px 16px;
		display: grid;
		gap: 12px;
	}
	.top {
		display: flex;
		justify-content: space-between;
		align-items: baseline;
	}
	h3 {
		font-weight: 700;
		font-size: 17px;
	}
	article {
		border-top: var(--rule-soft);
		padding-top: 12px;
		display: grid;
		gap: 6px;
		overflow-wrap: anywhere;
	}
	b {
		font-weight: 600;
	}
	blockquote {
		margin: 0;
		padding-left: 12px;
		border-left: 2px solid var(--accent);
	}
	.red {
		color: var(--accent);
	}
	summary {
		font-size: var(--t-sm);
		cursor: pointer;
	}
	.link {
		background: none;
		border: 0;
		padding: 0;
		font-size: var(--t-sm);
		text-decoration: underline;
		cursor: pointer;
	}
	.btn {
		justify-self: start;
	}
</style>
