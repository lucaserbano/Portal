<script lang="ts">
	// Banco de temas do cliente, com as linhas editoriais
	import { api } from '#lib/api.ts';
	import { claude } from '#lib/claude.svelte.ts';
	import { fmtShort, fromInput, plural, toInput } from '#lib/model.ts';
	import Destination from '#lib/components/Destination.svelte';
	import { FORMATS, STATUS, claudeLink, formatColor, formatName, profileText, statusName } from '#lib/components/ScriptPanel.svelte';
	import { byStatus, type Client, type Theme, type Tpl, type View } from './types.ts';

	let {
		cid,
		client,
		themes = $bindable(),
		templates,
		view = $bindable(),
		load,
		say,
		saveClient,
		patchTheme,
		newScript,
		ontask
	}: {
		cid: string;
		client: Client;
		themes: Theme[];
		templates: Tpl[];
		view: View;
		load: () => Promise<void>;
		say: (m: string) => void;
		saveClient: (p: Partial<Client>) => Promise<void>;
		patchTheme: (t: Theme, p: Partial<Theme>) => Promise<void>;
		newScript: (t?: Theme) => Promise<void>;
		ontask: (id: string) => void;
	} = $props();

	// linhas editoriais: as do perfil + as que já aparecem nos temas ("Vendas, Educação" conta nas duas)
	const linesOf = (p: string) => p.split(',').map((x) => x.trim()).filter(Boolean);
	const pillars = $derived(
		[...new Set([...(client?.pillars.split('\n') ?? []).map((x) => x.trim()).filter(Boolean), ...themes.flatMap((t) => linesOf(t.pillar))])].sort((a, b) =>
			a.localeCompare(b, 'pt-BR')
		)
	);
	const hasLine = (t: Theme, l: string) => linesOf(t.pillar).includes(l);

	// editar as linhas editoriais: renomear ou excluir (no perfil e em todos os temas que usam)
	let editLines = $state(false);
	let confirmDrop = $state('');
	async function renameLine(from: string, to: string) {
		to = to.replace(/[,\n]/g, ' ').replace(/\s+/g, ' ').trim();
		if (!client || to === from) return;
		if (!to) return dropLine(from);
		const r = await api<{ pillars: string; themes: number }>(`/clients/${cid}/pillars`, { method: 'POST', body: JSON.stringify({ from, to }) });
		if (view.pillarFilter === from) view.pillarFilter = to;
		await load();
		say(r.themes ? `renomeada em ${r.themes} ${r.themes === 1 ? 'tema' : 'temas'}` : 'renomeada');
	}
	async function dropLine(l: string) {
		if (confirmDrop !== l) {
			confirmDrop = l;
			setTimeout(() => confirmDrop === l && (confirmDrop = ''), 4000);
			return;
		}
		confirmDrop = '';
		const r = await api<{ pillars: string; themes: number }>(`/clients/${cid}/pillars`, { method: 'POST', body: JSON.stringify({ from: l, to: '' }) });
		if (view.pillarFilter === l) view.pillarFilter = '';
		await load();
		say(r.themes ? `excluída (saiu de ${r.themes} ${r.themes === 1 ? 'tema' : 'temas'})` : 'excluída');
	}
	async function addLine(v: string) {
		v = v.replace(/[,\n]/g, ' ').replace(/\s+/g, ' ').trim();
		if (!client || !v || pillars.includes(v)) return;
		await saveClient({ pillars: [...client.pillars.split('\n').map((x) => x.trim()).filter(Boolean), v].join('\n') });
	}

	const STATUS_FILTERS = [['abertos', 'em aberto'], ...STATUS, ['todos', 'todos']] as const;
	// ---------- Temas ----------
	let newTitle = $state('');
	let newFormat = $state('reels');
	let newPillar = $state('');
	let typingPillar = $state<string | null>(null); // onde está digitando uma linha nova
	let bulk = $state(false);
	let bulkText = $state('');
	let bulkFormat = $state(''); // '' = o que vier em cada linha (ou Reels)
	let bulkPillar = $state(''); // '' = o que vier em cada linha
	let taskFor = $state<string | null>(null);

	// os filtros se somam: status + linha editorial + formato
	const themesPF = $derived(themes.filter((t) => (!view.pillarFilter || hasLine(t, view.pillarFilter)) && (!view.formatFilter || t.format === view.formatFilter)));
	const shownThemes = $derived(themesPF.filter((t) => byStatus(t.status, view.themeFilter)));
	const countBy = (k: string) => themesPF.filter((t) => byStatus(t.status, k)).length;

	async function addTheme(e: SubmitEvent) {
		e.preventDefault();
		if (!newTitle.trim()) return;
		const title = newTitle;
		newTitle = '';
		await api(`/clients/${cid}/themes`, { method: 'POST', body: JSON.stringify({ title, format: newFormat, pillar: newPillar.trim() }) });
		await load();
	}

	// "Título | formato | pilar | ideia" (uma linha por tema; só o título é obrigatório)
	const guessFormat = (s: string) => {
		const x = s.toLowerCase();
		if (/carrossel|carousel/.test(x)) return 'carrossel';
		if (/est[aá]tico|post|imagem/.test(x)) return 'estatico';
		if (/stor/.test(x)) return 'stories';
		if (/reel|v[ií]deo/.test(x)) return 'reels';
		return '';
	};
	const bulkItems = $derived(
		bulkText
			.split('\n')
			.map((l) => l.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, '').trim())
			.filter(Boolean)
			.map((l) => {
				const [title, f = '', pillar = '', ...rest] = l.split('|').map((x) => x.trim());
				return { title: title.replace(/\*\*/g, ''), format: bulkFormat || guessFormat(f) || 'reels', pillar: bulkPillar || pillar, notes: rest.join(' | ') };
			})
	);
	async function addBulk() {
		if (!bulkItems.length) return;
		await api(`/clients/${cid}/themes`, { method: 'POST', body: JSON.stringify({ items: bulkItems }) });
		say(`${plural(bulkItems.length, 'tema')} adicionados`);
		bulkText = '';
		bulk = false;
		await load();
	}

	let confirmTheme = $state<string | null>(null);
	async function delTheme(t: Theme) {
		if (confirmTheme !== t.id) {
			confirmTheme = t.id;
			setTimeout(() => (confirmTheme = null), 3000);
			return;
		}
		themes = themes.filter((x) => x.id !== t.id);
		await api(`/themes/${t.id}`, { method: 'DELETE' });
	}
	async function themeTask(t: Theme, dest: { board_id?: string; list_id?: string | null }) {
		const r = await api<{ id: string }>(`/themes/${t.id}/task`, { method: 'POST', body: JSON.stringify(dest) });
		t.task_id = r.id;
		taskFor = null;
		ontask(r.id);
	}

	async function copyText(t: string, msg: string) {
		await navigator.clipboard.writeText(t);
		say(msg);
	}

	// ---------- Claude ----------
	const ideasPrompt = $derived(
		client
			? (
					`Você é estrategista de conteúdo para Instagram. Sugira 10 temas novos para o cliente abaixo, variando formatos e pilares.\n\n${profileText(client)}\n\n` +
						(themes.length ? `Temas que já existem (não repita):\n${themes.slice(0, 60).map((t) => `- ${t.title}`).join('\n')}\n\n` : '') +
						`Responda SÓ com a lista, um tema por linha, neste formato exato (vou colar no meu sistema):\n` +
						`Título do tema | formato (Reels, Carrossel, Post estático ou Stories) | pilar | ideia em uma frase`
				)
			: ''
	);
	const ideasUrl = $derived(claudeLink(ideasPrompt));
</script>

{#snippet pillarPick(key: string, value: string, set: (v: string) => void, none = 'sem linha editorial')}
	{#if typingPillar === key}
		<input
			class="field pick"
			placeholder="nova linha editorial"
			autofocus
			onkeydown={(e) => {
				if (e.key === 'Enter') (e.preventDefault(), e.currentTarget.blur());
				if (e.key === 'Escape') typingPillar = null;
			}}
			onblur={(e) => {
				const v = e.currentTarget.value.trim();
				if (v) set(v);
				typingPillar = null;
			}}
		/>
	{:else}
		<select
			class="pick"
			{value}
			aria-label="Linha editorial"
			onchange={(e) => {
				const v = e.currentTarget.value;
				if (v === '__new') {
					e.currentTarget.value = value;
					typingPillar = key;
				} else set(v);
			}}
		>
			<option value="">{none}</option>
			{#if value && !pillars.includes(value)}<option {value}>{value}</option>{/if}
			{#each pillars as p (p)}<option value={p}>{p}</option>{/each}
			<option value="__new">+ nova linha…</option>
		</select>
	{/if}
{/snippet}

<form class="add" onsubmit={addTheme}>
	<input class="field" placeholder="+ tema novo" bind:value={newTitle} />
	<select bind:value={newFormat} aria-label="Formato">
		{#each FORMATS as [v, n] (v)}<option value={v}>{n}</option>{/each}
	</select>
	{@render pillarPick('novo', newPillar, (v) => (newPillar = v))}
	<button class="btn dark" disabled={!newTitle.trim()}>adicionar</button>
</form>
<div class="tools">
	<button class="link" onclick={() => (bulk = !bulk)}>{bulk ? 'fechar' : 'colar vários'}</button>
	<button class="link" onclick={() => claude.ask('Sugira cinco temas novos para este cliente')}>pedir temas ao claude</button>
	<a class="link" href={ideasUrl} target="_blank" rel="noopener">no app do Claude ↗</a>
	<button class="link" onclick={() => copyText(ideasPrompt, 'pedido copiado: cole no Claude')}>copiar pedido</button>
</div>

{#if bulk}
	<div class="box bulk">
		<p class="label">
			Um tema por linha. Opcional: <span class="meta">Título | formato | pilar | ideia</span>. Dica: peça temas ao Claude pelo link acima e cole a resposta aqui.
		</p>
		<textarea class="field" rows="6" bind:value={bulkText} placeholder="Mitos sobre botox | Carrossel | educativo | 5 mitos e verdades"></textarea>
		<div class="row bulkall">
			<span class="meta">para todos</span>
			<select bind:value={bulkFormat} aria-label="Formato de todos os temas colados">
				<option value="">formato de cada linha</option>
				{#each FORMATS as [v, n] (v)}<option value={v}>{n}</option>{/each}
			</select>
			{@render pillarPick('bulk', bulkPillar, (v) => (bulkPillar = v), 'linha editorial de cada linha')}
		</div>
		<div class="row">
			<button class="btn dark" disabled={!bulkItems.length} onclick={addBulk}>adicionar {plural(bulkItems.length, 'tema')}</button>
		</div>
	</div>
{/if}

<div class="filters">
	{#each STATUS_FILTERS as [k, n] (k)}
		<button class:on={view.themeFilter === k} onclick={() => (view.themeFilter = k)}>{n} <span class="meta">{countBy(k)}</span></button>
	{/each}
</div>
<div class="filters fmt">
	{#each FORMATS as [v, n] (v)}
		<button class:on={view.formatFilter === v} onclick={() => (view.formatFilter = view.formatFilter === v ? '' : v)}
			><i class="fsq" style:background={formatColor(v)}></i>{n} <span class="meta">{themes.filter((t) => t.format === v).length}</span></button
		>
	{/each}
</div>
{#if pillars.length}
	<!-- linhas editoriais: quadro com fundo próprio, em ordem alfabética, uma por célula com filete entre elas -->
	<div class="linebox">
		<div class="lhead">
			<span class="label">linha editorial</span>
			<button class="editlines" class:on={editLines} onclick={() => (editLines = !editLines)}>{editLines ? 'fechar' : 'editar'}</button>
		</div>
		<div class="lgrid">
			<button class:on={!view.pillarFilter} onclick={() => (view.pillarFilter = '')}><span class="ln">todas</span><span class="n">{themes.length}</span></button>
			{#each pillars as p (p)}
				{@const [main, ...rest] = p.split(' - ')}
				<button class:on={view.pillarFilter === p} onclick={() => (view.pillarFilter = view.pillarFilter === p ? '' : p)}
					><span class="ln">{main.replaceAll('/', '/\u200b')}{#if rest.length}<small>{rest.join(' - ')}</small>{/if}</span><span class="n">{themes.filter((t) => hasLine(t, p)).length}</span></button
				>
			{/each}
		</div>
	</div>
	{#if editLines}
		<ul class="lineedit">
			{#each pillars as p (p)}
				{@const n = themes.filter((t) => hasLine(t, p)).length}
				<li>
					<input
						class="field"
						value={p}
						aria-label="Renomear linha editorial {p}"
						onkeydown={(e) => {
							if (e.key === 'Enter') (e.preventDefault(), e.currentTarget.blur());
							if (e.key === 'Escape') ((e.currentTarget.value = p), e.currentTarget.blur());
						}}
						onblur={(e) => renameLine(p, e.currentTarget.value)}
					/>
					<span class="meta">{n} {n === 1 ? 'tema' : 'temas'}</span>
					<button class="drop" class:sure={confirmDrop === p} onclick={() => dropLine(p)}
						>{confirmDrop === p ? (n ? `excluir e tirar de ${n}?` : 'confirmar?') : 'excluir'}</button
					>
				</li>
			{/each}
			<li>
				<input
					class="field"
					placeholder="+ nova linha editorial"
					aria-label="Nova linha editorial"
					onkeydown={(e) => {
						if (e.key === 'Enter') {
							e.preventDefault();
							addLine(e.currentTarget.value);
							e.currentTarget.value = '';
						}
					}}
					onblur={(e) => (addLine(e.currentTarget.value), (e.currentTarget.value = ''))}
				/>
			</li>
		</ul>
	{/if}
{/if}

<ul class="themes">
	{#each shownThemes as t (t.id)}
		<li class="theme" class:open={view.openTheme === t.id} class:off={t.status === 'descartado' || t.status === 'postado'} data-f={t.format}>
			<button class="trow" onclick={() => (view.openTheme = view.openTheme === t.id ? null : t.id)}>
				<span class="tt">{t.title}</span>
				<span class="meta"><b class="ftag">{formatName(t.format)}</b>{t.pillar ? ` ${t.pillar}` : ''}{t.publish_at ? ` ${fmtShort(t.publish_at)}` : ''}</span>
				<span class="st meta st-{t.status}"
					>{#if t.client_ok === 1}<b class="cok" title="aprovado pelo cliente">✓ cliente</b>{:else if t.client_note}<b class="cadj" title="o cliente pediu ajuste">ajuste</b>{/if}
					{statusName(t.status)}</span
				>
			</button>
			{#if view.openTheme === t.id}
				<div class="tedit">
					{#if t.client_ok !== null || t.client_note}
						<p class="cresp" class:ok={t.client_ok === 1}>
							<b>{t.client_ok === 1 ? 'O cliente aprovou' : 'O cliente não aprovou'}{t.client_kind === 'posts' ? ' o post' : ' o tema'}.</b>
							{#if t.client_note}Ajuste pedido: {t.client_note}{/if}
						</p>
					{/if}
					<input class="field" value={t.title} onchange={(e) => e.currentTarget.value.trim() && patchTheme(t, { title: e.currentTarget.value.trim() })} aria-label="Título" />
					<textarea class="field" rows="2" placeholder="ideia / observações" value={t.notes} onchange={(e) => patchTheme(t, { notes: e.currentTarget.value })}></textarea>
					<div class="row">
						<select value={t.format} onchange={(e) => patchTheme(t, { format: e.currentTarget.value })} aria-label="Formato">
							{#each FORMATS as [v, n] (v)}<option value={v}>{n}</option>{/each}
						</select>
						{@render pillarPick(t.id, t.pillar, (v) => patchTheme(t, { pillar: v }))}
						<label class="meta when"
							>publicar em
							<input type="datetime-local" class="field" value={toInput(t.publish_at)} onchange={(e) => patchTheme(t, { publish_at: fromInput(e.currentTarget.value) })} />
						</label>
					</div>
					<div class="seg">
						{#each STATUS as [v, n] (v)}<button class:on={t.status === v} onclick={() => patchTheme(t, { status: v })}>{n}</button>{/each}
					</div>
					<div class="tact">
						<select bind:value={view.tplId} aria-label="Modelo do roteiro">
							<option value="">roteiro sem modelo</option>
							{#each templates as m (m.id)}<option value={m.id}>{m.name}</option>{/each}
						</select>
						<button class="btn dark" onclick={() => newScript(t)}>criar roteiro</button>
						{#if t.task_id}
							<button class="btn" onclick={() => ontask(t.task_id!)}>ver tarefa</button>
						{:else}
							<button class="btn" onclick={() => (taskFor = taskFor === t.id ? null : t.id)}>virar tarefa</button>
						{/if}
						<button class="link danger" onclick={() => delTheme(t)}>{confirmTheme === t.id ? 'confirmar' : 'apagar'}</button>
					</div>
					{#if taskFor === t.id}
						<div class="box dest">
							<button class="btn" onclick={() => themeTask(t, {})}>no inbox</button>
							<span class="meta">ou</span>
							<Destination label="criar aqui" onconfirm={(d) => themeTask(t, d)} oncancel={() => (taskFor = null)} />
						</div>
					{/if}
				</div>
			{/if}
		</li>
	{:else}
		<li class="meta empty">nenhum tema aqui</li>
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
	.add .field {
		flex: 1;
		min-width: 180px;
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
	.tools {
		display: flex;
		gap: 18px;
		margin: 10px 0 14px;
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
	.bulk {
		padding: 12px;
		display: grid;
		gap: 10px;
		max-width: 860px;
		margin-bottom: 14px;
	}
	.bulkall {
		display: flex;
		flex-wrap: wrap;
		gap: 8px 12px;
		align-items: center;
	}
	.bulk textarea {
		resize: vertical;
		font-size: var(--t-sm);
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
	.themes {
		list-style: none;
		margin: 0;
		padding: 0;
		max-width: 860px;
	}
	.themes {
		border-top: var(--rule);
	}
	.theme {
		border-bottom: var(--rule-soft);
	}
	.fsq {
		display: inline-block;
		width: 10px;
		height: 10px;
		margin-right: 6px;
		vertical-align: -1px;
	}
	.filters .meta {
		color: inherit;
		opacity: 0.7;
	}
	.linebox {
		background: var(--code-bg);
		border: var(--rule);
		margin: 4px 0 14px;
		max-width: 860px;
		overflow: hidden;
	}
	.lhead {
		display: flex;
		justify-content: space-between;
		align-items: baseline;
		padding: 8px 12px;
		border-bottom: var(--rule);
	}
	.lhead .label {
		margin: 0;
	}
	.editlines {
		background: none;
		border: 0;
		padding: 0;
		cursor: pointer;
		color: var(--black);
		font-size: var(--t-sm);
		text-decoration: underline;
		text-underline-offset: 4px;
	}
	/* grade: cada linha editorial numa célula; os filetes separam as células */
	.lgrid {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(200px, 1fr));
		/* cada célula desenha o filete da direita e de baixo; os da borda somem sob a moldura */
		margin: 0 -1px -1px 0;
	}
	.lgrid button {
		display: flex;
		justify-content: space-between;
		align-items: baseline;
		gap: 10px;
		text-align: left;
		background: var(--code-bg);
		border: 0;
		box-shadow: inset -1px -1px 0 var(--inactive);
		padding: 9px 12px;
		cursor: pointer;
		color: var(--black);
		font-size: var(--t-md);
		line-height: 1.25;
	}
	@media (max-width: 560px) {
		.lgrid {
			grid-template-columns: 1fr 1fr;
		}
	}
	.lgrid button:hover {
		background: var(--grey-light);
	}
	.lgrid button.on {
		background: var(--black);
		color: var(--white);
	}
	.lgrid .ln {
		min-width: 0;
		overflow-wrap: break-word;
	}
	.lgrid .ln small {
		display: block;
		font-size: var(--t-sm);
		color: var(--grey);
	}
	.lgrid .on .ln small {
		color: inherit;
		opacity: 0.75;
	}
	.lgrid .n {
		font-size: var(--t-sm);
		color: var(--grey);
		font-variant-numeric: tabular-nums;
	}
	.lgrid .on .n {
		color: inherit;
		opacity: 0.75;
	}
	.lineedit {
		list-style: none;
		margin: 0 0 14px;
		padding: 0;
		max-width: 520px;
		border-top: var(--rule);
	}
	.lineedit li {
		display: flex;
		align-items: baseline;
		gap: 12px;
		border-bottom: var(--rule-soft);
	}
	.lineedit input {
		flex: 1;
		min-width: 0;
		padding: 8px 0;
		border: 0;
		background: none;
	}
	.lineedit .meta {
		font-size: var(--t-sm);
		white-space: nowrap;
	}
	.lineedit .drop {
		background: none;
		border: 0;
		padding: 8px 0;
		cursor: pointer;
		color: var(--grey);
		font-size: var(--t-sm);
		white-space: nowrap;
	}
	.lineedit .drop:hover,
	.lineedit .drop.sure {
		color: var(--accent);
	}
	.pick {
		max-width: 220px;
	}
	input.pick {
		width: 200px;
		padding: 6px 0;
	}
	.theme.open {
		border-bottom: var(--rule);
		background: var(--white);
	}
	.theme.off .tt {
		color: var(--grey);
	}
	.trow {
		width: 100%;
		display: grid;
		grid-template-columns: 1fr auto auto;
		gap: 4px 14px;
		align-items: baseline;
		background: none;
		border: 0;
		padding: 11px 0;
		text-align: left;
		cursor: pointer;
	}
	/* tema aberto: o título fica em destaque invertido (branco no escuro, preto no claro) */
	.theme.open .trow {
		background: var(--black);
		color: var(--white);
		padding: 11px 12px;
	}
	.theme.open .trow .tt {
		color: var(--white);
		font-weight: 600;
	}
	.theme.open .trow .meta,
	.theme.open .trow .st {
		color: var(--white);
		opacity: 0.75;
	}
	.tt {
		font-size: var(--t-md);
		overflow-wrap: anywhere;
	}
	.st {
		min-width: 74px;
		text-align: right;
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
	.tedit {
		display: grid;
		gap: 10px;
		padding: 4px 0 16px;
	}
	.tedit textarea {
		resize: vertical;
		font-size: var(--t-sm);
	}
	.row {
		display: flex;
		gap: 10px;
		align-items: center;
		flex-wrap: wrap;
	}
	.seg {
		display: flex;
		flex-wrap: wrap;
	}
	.seg button {
		border: var(--rule);
		margin-left: -1px;
		background: var(--white);
		padding: 6px 10px;
		font-size: var(--t-sm);
		cursor: pointer;
	}
	.seg button:first-child {
		margin-left: 0;
	}
	.seg button.on {
		background: var(--black);
		color: var(--white);
	}
	.tact {
		display: flex;
		gap: 8px;
		flex-wrap: wrap;
		align-items: center;
	}
	.tact .link {
		margin-left: auto;
	}
	.dest {
		padding: 10px;
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
		align-items: center;
	}
	.empty {
		padding: 14px 0;
	}
	.cok {
		color: var(--accent);
		margin-right: 6px;
	}
	.cadj {
		background: var(--accent);
		color: #fff;
		padding: 0 4px;
		margin-right: 6px;
		font-weight: 600;
	}
	.cresp {
		font-size: var(--t-sm);
		border-left: 3px solid var(--accent);
		padding: 4px 0 4px 10px;
		white-space: pre-wrap;
	}
	.when {
		display: flex;
		gap: 8px;
		align-items: center;
	}
	.when .field {
		width: auto;
		padding: 6px 0;
	}
	.btn.danger:hover {
		background: var(--accent);
		border-color: var(--accent);
		color: #fff;
	}
	@media (max-width: 720px) {
		.name {
			font-size: clamp(40px, 12vw, 64px);
		}
		.trow {
			grid-template-columns: 1fr auto;
		}
		.trow .tt {
			grid-column: 1 / -1;
		}
		.st {
			min-width: 0;
		}
	}
</style>
