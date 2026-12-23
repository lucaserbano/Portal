<script lang="ts">
	// Visão geral: o projeto, o que está pendente e os próximos passos deste cliente
	import { api } from '#lib/api.ts';
	import Timeline, { type Project } from '#lib/components/central/Timeline.svelte';
	import { fmtShort } from '#lib/model.ts';
	import { hour, longDay } from '#lib/pub.ts';
	import type { Theme } from './types.ts';
	type Go = 'projeto' | 'aprovacoes' | 'formularios' | 'contrato' | 'central' | 'calendario';
	let { cid, themes, onsay, ongo }: { cid: string; themes: Theme[]; onsay: (m: string) => void; ongo: (tab: Go) => void } = $props();
	type Overview = {
		project: Project | null;
		pending: { temas: number; posts: number; formularios: number };
		meetings: { start_at: number; end_at: number; manage: string }[];
		contract: { title: string; status: string; signed_on: string | null } | null;
		url: string | null;
	};
	let d = $state<Overview | null>(null);
	const load = () => api<Overview>(`/clients/${cid}/overview`).then((x) => (d = x)).catch((e) => onsay(e.message));
	load();
	const next = $derived(
		themes
			.filter((t) => t.publish_at && t.publish_at * 1000 >= Date.now() && t.status !== 'descartado')
			.sort((a, b) => a.publish_at! - b.publish_at!)
			.slice(0, 5)
	);
	const waiting = $derived(
		!d ? [] : ([[d.pending.posts, 'post para aprovar', 'posts para aprovar', 'aprovacoes'], [d.pending.temas, 'tema para aprovar', 'temas para aprovar', 'aprovacoes'], [d.pending.formularios, 'formulário para responder', 'formulários para responder', 'formularios']] as [number, string, string, Go][]).filter((x) => x[0])
	);
	const CONTRACT: Record<string, string> = { rascunho: 'em rascunho', enviado: 'enviado, falta assinar', assinado: 'assinado', encerrado: 'encerrado' };
</script>

{#if d}
	{#if d.project}<Timeline project={d.project} />
	{:else}<p class="label">Este cliente ainda não tem projeto. <button class="link" onclick={() => ongo('projeto')}>criar projeto</button></p>{/if}
	<div class="cols">
		<section>
			<h2 class="label">Esperando o cliente</h2>
			{#each waiting as [n, one, many, to] (one)}<button class="line" onclick={() => ongo(to)}>{n} {n === 1 ? one : many}</button>{:else}<p class="meta">nada pendente</p>{/each}
		</section>
		<section>
			<h2 class="label">Próximos posts</h2>
			{#each next as t (t.id)}<button class="line" onclick={() => ongo('calendario')}><span class="meta">{fmtShort(t.publish_at!)}</span> {t.title}</button>{:else}<p class="meta">nenhum post com data</p>{/each}
		</section>
		<section>
			<h2 class="label">Reuniões</h2>
			{#each d.meetings as m (m.manage)}<a class="line" href={m.manage} target="_blank" rel="noopener">{longDay(m.start_at)}, às {hour(m.start_at)}</a>{:else}<p class="meta">nenhuma marcada</p>{/each}
		</section>
		<section>
			<h2 class="label">Contrato</h2>
			{#if d.contract}<button class="line" onclick={() => ongo('contrato')}>{d.contract.title}: {CONTRACT[d.contract.status]}</button>
			{:else}<button class="line" onclick={() => ongo('contrato')}>adicionar contrato</button>{/if}
		</section>
		<section>
			<h2 class="label">Central do cliente</h2>
			{#if d.url}<a class="line" href={d.url} target="_blank" rel="noopener">ver como o cliente ↗</a>{/if}
			<button class="line" onclick={() => ongo('central')}>{d.url ? 'escolher o que aparece' : 'gerar o link'}</button>
		</section>
	</div>
{:else}<p class="meta">carregando…</p>{/if}

<style>
	.cols {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(260px, 1fr));
		gap: 32px var(--gutter);
		margin-top: 36px;
	}
	section {
		border-top: var(--rule);
		padding-top: 8px;
		align-content: start;
		display: grid;
	}
	h2 {
		font-weight: 700;
		margin-bottom: 6px;
	}
	.meta {
		font-size: var(--t-sm);
	}
	.line,
	.link {
		background: none;
		border: 0;
		padding: 0;
		cursor: pointer;
		text-decoration: underline;
		text-underline-offset: 3px;
		color: var(--black);
	}
	.line {
		padding: 8px 0;
		text-align: left;
		text-decoration: none;
		border-bottom: var(--rule-soft);
	}
	.line:hover {
		text-decoration: underline;
		text-decoration-color: var(--accent);
	}
</style>
