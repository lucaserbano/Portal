<script lang="ts">
	// Roteiros do cliente, as próximas postagens primeiro
	import { resolve } from '$app/paths';
	import { fmtShort } from '#lib/model.ts';
	import { STATUS, formatName, statusName } from '#lib/components/ScriptPanel.svelte';
	import { byStatus, type Script, type Theme, type Tpl, type View } from './types.ts';

	let {
		themes,
		scripts,
		templates,
		view = $bindable(),
		newScript,
		onopen
	}: { themes: Theme[]; scripts: Script[]; templates: Tpl[]; view: View; newScript: (t?: Theme) => Promise<void>; onopen: (id: string) => void } = $props();
	const STATUS_FILTERS = [['abertos', 'em aberto'], ...STATUS, ['todos', 'todos']] as const;
	// data de postagem do roteiro = a do tema dele (a mesma do calendário)
	const pubOf = (s: Script) => themes.find((t) => t.id === s.theme_id)?.publish_at ?? null;
	// ordem: próximas postagens primeiro (a mais próxima no topo), depois sem data, depois as que já passaram
	const shownScripts = $derived.by(() => {
		const today = new Date().setHours(0, 0, 0, 0) / 1000;
		const rank = (s: Script) => {
			const p = pubOf(s);
			return p === null ? 1 : p >= today ? 0 : 2;
		};
		return scripts
			.filter((s) => byStatus(s.status, view.scriptFilter))
			.sort((a, b) => {
				const ra = rank(a);
				const rb = rank(b);
				if (ra !== rb) return ra - rb;
				if (ra === 0) return pubOf(a)! - pubOf(b)!;
				if (ra === 2) return pubOf(b)! - pubOf(a)!;
				return b.updated_at - a.updated_at;
			});
	});
	const themeTitle = (id: string | null) => themes.find((t) => t.id === id)?.title;
</script>

<div class="add">
	<select bind:value={view.tplId} aria-label="Modelo">
		<option value="">sem modelo</option>
		{#each templates as m (m.id)}<option value={m.id}>{m.name}</option>{/each}
	</select>
	<button class="btn dark" onclick={() => newScript()}>+ roteiro</button>
	<a class="link" href={resolve('/clientes/modelos')}>editar modelos</a>
</div>
<div class="filters">
	{#each STATUS_FILTERS as [k, n] (k)}
		<button class:on={view.scriptFilter === k} onclick={() => (view.scriptFilter = k)}>{n} <span class="meta">{scripts.filter((x) => byStatus(x.status, k)).length}</span></button>
	{/each}
</div>
<ul class="scripts">
	{#each shownScripts as s (s.id)}
		<li>
			<button class="scard" onclick={() => onopen(s.id)} data-f={s.format}>
				<span class="meta"><b class="ftag">{formatName(s.format)}</b> <span class="st-{s.status}">{statusName(s.status)}</span></span>
				<span class="tt">{s.title}</span>
				{#if themeTitle(s.theme_id) && themeTitle(s.theme_id) !== s.title}<span class="meta">tema: {themeTitle(s.theme_id)}</span>{/if}
				<span class="ex">{s.excerpt}</span>
				<span class="pub" class:none={!pubOf(s)}>{pubOf(s) ? `postagem: ${new Date(pubOf(s)! * 1000).toLocaleDateString('pt-BR', { weekday: 'short', day: 'numeric', month: 'short' }).replace(/\./g, '')}, ${new Date(pubOf(s)! * 1000).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}` : 'sem data de postagem'}</span>
				<span class="meta">editado {fmtShort(s.updated_at)}{s.images ? `, ${s.images} ${s.images === 1 ? 'imagem' : 'imagens'}` : ''}</span>
			</button>
		</li>
	{:else}
		<li class="meta empty">nenhum roteiro aqui. Crie um aqui ou a partir de um tema.</li>
	{/each}
</ul>

<style>
	/* mesmo tamanho e peso dos títulos das páginas (title-xl); altura de linha 1 para o campo não cortar a letra */
	.name {
		line-height: 1;
		display: block;
		resize: none;
		overflow: hidden;
		border: 0;
		outline: none;
		background: none;
		padding: 0;
		width: 100%;
	}
	.name:focus {
		box-shadow: 0 2px 0 var(--accent);
	}
	.add {
		display: flex;
		gap: 8px;
		align-items: center;
		flex-wrap: wrap;
		max-width: 860px;
	}
	select {
		border: var(--rule);
		border-radius: 0;
		background: var(--white);
		padding: 8px;
		font-size: var(--t-sm);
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
		color: var(--black);
	}
	/* textos de apoio desta página: 13px (o .meta geral é 11px, pequeno demais aqui) */
	.meta {
		font-size: var(--t-sm);
	}
	.filters {
		display: flex;
		flex-wrap: wrap;
		gap: 6px 18px;
		margin: 8px 0 12px;
		font-size: var(--t-md);
	}
	.filters button {
		background: none;
		border: 0;
		padding: 4px 0;
		cursor: pointer;
		color: var(--grey);
	}
	.filters button.on {
		color: var(--black);
		text-decoration: underline;
		text-decoration-color: var(--accent);
		text-decoration-thickness: 2px;
		text-underline-offset: 4px;
	}
	.scripts {
		list-style: none;
		margin: 0;
		padding: 0;
		max-width: 860px;
	}
	.filters .meta {
		color: inherit;
		opacity: 0.7;
	}
	.tt {
		font-size: var(--t-md);
		overflow-wrap: anywhere;
	}
	.st-aprovado {
		color: var(--black);
	}
	.st-ideia {
		color: var(--grey);
	}
	.st-roteirizado {
		color: var(--accent);
	}
	.st-design {
		color: var(--accent);
		font-weight: 600;
	}
	.scripts {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(260px, 1fr));
		border-top: var(--rule);
		border-left: var(--rule);
	}
	.scard {
		width: 100%;
		height: 100%;
		display: grid;
		align-content: start;
		gap: 6px;
		padding: 14px;
		background: var(--white);
		border: 0;
		border-right: var(--rule);
		border-bottom: var(--rule);
		text-align: left;
		cursor: pointer;
		min-height: 150px;
	}
	.scard .tt {
		font-size: var(--t-lg);
		line-height: 1.1;
	}
	.ex {
		font-size: var(--t-sm);
		color: var(--grey);
		display: -webkit-box;
		-webkit-line-clamp: 3;
		line-clamp: 3;
		-webkit-box-orient: vertical;
		overflow: hidden;
	}
	@media (hover: hover) {
		.scard:hover {
			background: var(--black);
			color: var(--white);
		}
	}
	.empty {
		padding: 14px 0;
	}
	.scripts .empty {
		padding: 14px;
		border-right: var(--rule);
		border-bottom: var(--rule);
	}
	.scard .pub {
		font-size: var(--t-sm);
		font-weight: 700;
	}
	.scard .pub.none {
		font-weight: 400;
		color: var(--grey);
	}
	@media (max-width: 720px) {
		.name {
			font-size: clamp(40px, 12vw, 64px);
		}
	}
</style>
