<script lang="ts">
	// Conversa com o Claude, acoplada à direita: a tela continua à vista ao lado (no celular, ocupa tudo)
	import { tick } from 'svelte';
	import { api } from '#lib/api.ts';
	import { claude, type Call } from '#lib/claude.svelte.ts';
	import { fmtLong, plural } from '#lib/model.ts';
	import Markdown from './Markdown.svelte';
	import SeriesChart from './SeriesChart.svelte';

	type Item = { id: string; title: string; updated_at: number };
	let history = $state<Item[] | null>(null);
	let status = $state<{ ready: boolean; model: string; cap_usd: number; spent_usd: number; models: { id: string; name: string }[] } | null>(null);
	let log = $state<HTMLElement>();
	let input = $state<HTMLTextAreaElement>();
	let confirmDel = $state('');

	const usd = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'USD' });
	const loadStatus = () => api<NonNullable<typeof status>>('/ai/status').then((s) => (status = s)).catch(() => {});
	$effect(() => {
		if (!claude.busy) loadStatus();
	});
	$effect(() => {
		// no celular o teclado cobriria as sugestões
		if (matchMedia('(hover: hover)').matches) input?.focus();
	});

	// acompanha a resposta enquanto ela chega, sem puxar quem rolou para cima
	let stick = true;
	$effect(() => {
		claude.live;
		claude.tool;
		claude.sent;
		claude.chat;
		claude.error;
		tick().then(() => stick && log && (log.scrollTop = log.scrollHeight));
	});

	// conversa reaberta enquanto o servidor ainda responde: confere até soltar
	$effect(() => {
		const c = claude.chat;
		if (!c?.ocupada || claude.busy) return;
		const t = setTimeout(() => claude.load(c.id), 4000);
		return () => clearTimeout(t);
	});

	const s = $derived(claude.screen);
	const seeing = $derived(
		[s.cliente && `${s.cliente.nome}${s.cliente.aba ? `, ${s.cliente.aba}` : ''}`, s.roteiro && `roteiro “${s.roteiro.nome}”`, s.quadro && `quadro ${s.quadro.nome}`, s.tarefa ? `tarefa “${s.tarefa.nome}”` : s.tarefas?.length && `${plural(s.tarefas.length, 'tarefa')} no pedido`]
			.filter(Boolean)
			.join('; ')
	);
	const ideas = $derived(
		s.roteiro
			? ['Reescreva o gancho deste roteiro em três versões', 'Escreva a legenda e as hashtags deste roteiro', 'Este roteiro segue o tom do cliente?']
			: s.tarefa
				? ['Crie um checklist para esta tarefa', 'Melhore a descrição desta tarefa', 'Divida esta tarefa em tarefas menores, com prazos']
			: s.tarefas?.length
				? ['Crie um checklist para cada tarefa selecionada', 'Melhore a descrição das tarefas selecionadas', 'Distribua os prazos destas tarefas pela semana']
				: s.cliente
					? ['Sugira cinco temas novos para este cliente', 'O que mudou nas métricas nos últimos 30 dias?', 'Escreva o roteiro do próximo tema em aberto']
					: s.quadro
						? ['O que está atrasado neste quadro?', 'Monte um plano para esta semana com este quadro', 'Crie as tarefas para um projeto novo: ']
						: ['O que está atrasado hoje?', 'Organize o meu inbox por prioridade', 'O que tenho na agenda nesta semana?']
	);
	const DOING: Record<string, string> = {
		criar_tarefa: 'escrevendo a tarefa', atualizar_tarefa: 'escrevendo a alteração', criar_temas: 'escrevendo os temas', atualizar_tema: 'escrevendo o tema', criar_roteiro: 'escrevendo o roteiro',
		atualizar_roteiro: 'escrevendo o roteiro', criar_evento: 'escrevendo o evento', ler_metricas: 'lendo as métricas', mostrar_grafico: 'montando o gráfico', ler_cliente: 'lendo o cliente'
	};
	const RICH = new Set(['texto', 'descrição', 'texto atual, que será trocado']); // o resto aparece como foi escrito
	const STATE: Record<Call['estado'], string> = { novo: '', fazendo: 'fazendo…', feito: 'feito', recusado: 'recusado', erro: 'não foi feito' };
	const doing = $derived(claude.tool ? (DOING[claude.tool] ?? 'consultando o portal') : claude.live ? '' : 'pensando');
	const waiting = $derived(claude.chat?.messages.at(-1)?.pedidos?.filter((p) => p.altera && p.estado === 'novo') ?? []);
	const num = (g: NonNullable<Call['grafico']>) => (v: number) =>
		g.unidade === 'dinheiro' ? v.toLocaleString('pt-BR', { style: 'currency', currency: g.moeda || 'BRL' }) : v.toLocaleString('pt-BR');

	function pick(t: string) {
		claude.draft = t;
		input?.focus();
	}
	function onKey(e: KeyboardEvent) {
		// no computador, Enter envia e Shift+Enter quebra a linha; no celular, Enter quebra a linha
		if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && matchMedia('(hover: hover)').matches) {
			e.preventDefault();
			stick = true;
			claude.send();
		}
	}
	async function openHistory() {
		history = history ? null : (await api<{ chats: Item[] }>('/ai/chats')).chats;
	}
	async function del(id: string) {
		if (confirmDel !== id) return void (confirmDel = id);
		await claude.remove(id);
		history = history!.filter((h) => h.id !== id);
	}
	async function confirmAll() {
		for (const p of [...waiting]) {
			const cur = claude.chat?.messages.at(-1)?.pedidos?.find((x) => x.id === p.id);
			if (!cur || claude.error) break;
			await claude.answer(cur, true);
		}
	}
</script>

<aside class="claude noprint" aria-label="Claude">
	<header>
		<h2>Claude</h2>
		<nav>
			<button class="link" onclick={openHistory} aria-expanded={!!history}>conversas</button>
			{#if claude.chat}<button class="link" onclick={() => (claude.reset(), (history = null), input?.focus())} disabled={claude.busy}>nova</button>{/if}
			<button class="link" onclick={() => (claude.open = false)}>fechar</button>
		</nav>
	</header>

	<div class="log" bind:this={log} onscroll={() => log && (stick = log.scrollHeight - log.scrollTop - log.clientHeight < 60)}>
		{#if history}
			<p class="meta">Guardadas por 30 dias depois da última mensagem.</p>
			<ul class="hist">
				{#each history as h (h.id)}
					<li>
						<button class="open" onclick={() => (claude.load(h.id), (history = null))} disabled={claude.busy}><span>{h.title}</span><span class="meta">{fmtLong(h.updated_at)}</span></button>
						<button class="link" class:danger={confirmDel === h.id} onclick={() => del(h.id)} disabled={claude.busy}>{confirmDel === h.id ? 'apagar mesmo?' : 'apagar'}</button>
					</li>
				{:else}<li class="label">Nenhuma conversa ainda.</li>{/each}
			</ul>
		{:else}
			{#if !claude.chat && !claude.sent}
				{#if status && !status.ready}
					<p class="label">Falta a chave da API no servidor. Sem ela, a conversa não funciona.</p>
				{:else}
					<ul class="ideas">
						{#each ideas as i (i)}<li><button onclick={() => pick(i)}>{i}</button></li>{/each}
					</ul>
				{/if}
			{/if}
			{#each claude.chat?.messages ?? [] as m (m.id)}
				{#if m.quem === 'eu'}
					<p class="me" class:plain={m.texto.length > 160}>{m.texto}</p>
				{:else}
					<div class="it">
						{#if m.texto}<Markdown text={m.texto} />{/if}
						{#each m.pedidos ?? [] as p (p.id)}
							{#if p.grafico}
								<SeriesChart data={p.grafico.pontos} kind={p.grafico.serie === 'investimento' ? 'bar' : 'line'} fmt={num(p.grafico)} title={p.grafico.titulo} />
							{:else if p.altera}
								<section class="prop" class:open={p.estado === 'novo'} aria-label="Proposta">
									<h3>{p.previa?.titulo ?? 'Alteração incompleta'}{#if STATE[p.estado]}<span class="meta">{STATE[p.estado]}</span>{/if}</h3>
									{#if p.erro}<p class="err">{p.erro}</p>{/if}
									{#if p.previa?.linhas.length}
										{#snippet rows()}
											<dl>
												{#each p.previa!.linhas as [k, v], i (i)}
													<dt>{k}</dt>
													<dd class:long={v.length > 400}>{#if RICH.has(k)}<Markdown text={v} />{:else}{v}{/if}</dd>
												{/each}
											</dl>
										{/snippet}
										{#if p.estado === 'novo' || p.estado === 'fazendo'}{@render rows()}
										{:else}<details><summary>ver o conteúdo</summary>{@render rows()}</details>{/if}
									{/if}
									{#if p.estado === 'novo'}
										<div class="acts">
											<button class="btn primary" onclick={() => claude.answer(p, true)} disabled={claude.busy}>confirmar</button>
											<button class="btn" onclick={() => claude.answer(p, false)} disabled={claude.busy}>recusar</button>
										</div>
									{/if}
								</section>
							{/if}
						{/each}
					</div>
				{/if}
			{/each}
			{#if waiting.length > 1}<button class="btn all" onclick={confirmAll} disabled={claude.busy}>confirmar as {waiting.length}</button>{/if}
			{#if claude.sent}<p class="me" class:plain={claude.sent.length > 160}>{claude.sent}</p>{/if}
			{#if claude.live}<div class="it"><Markdown text={claude.live} /></div>{/if}
			<div role="status">
				{#if claude.busy && doing}<p class="meta doing">{doing}<span class="dots" aria-hidden="true"></span></p>
				{:else if claude.chat?.ocupada && !claude.busy}<p class="meta doing">terminando a resposta<span class="dots" aria-hidden="true"></span></p>{/if}
				{#if claude.notice}<p class="label note">{claude.notice}</p>{/if}
			</div>
			{#if claude.error}<p class="err" role="alert">{claude.error}</p>{/if}
			{#if claude.chat?.next === 'passo' && !claude.busy && !claude.chat.ocupada}
				<button class="btn all" onclick={() => claude.run()}>{claude.error ? 'tentar de novo' : 'continuar'}</button>
			{/if}
		{/if}
	</div>

	<form onsubmit={(e) => (e.preventDefault(), (stick = true), claude.send())}>
		{#if seeing}<p class="meta">Na tela: {seeing}</p>{/if}
		<textarea bind:this={input} bind:value={claude.draft} onkeydown={onKey} rows="2" maxlength="20000" placeholder={waiting.length ? 'Confirme acima ou peça outra coisa' : 'Peça ou pergunte'} aria-label="Mensagem para o Claude"></textarea>
		<div class="foot">
			<span class="meta">{#if status}{usd(status.spent_usd)} de {usd(status.cap_usd)} no mês{/if}</span>
			{#if claude.busy && claude.chat}
				<button type="button" class="btn" onclick={() => (claude.stopping = true)} disabled={claude.stopping}>{claude.stopping ? 'parando…' : 'parar'}</button>
			{:else}
				<button class="btn dark" disabled={!claude.draft.trim() || claude.busy || status?.ready === false}>enviar</button>
			{/if}
		</div>
	</form>
</aside>

<style>
	.claude {
		position: fixed;
		inset: 0 0 0 auto;
		width: min(420px, 100vw);
		z-index: 40;
		background: var(--white);
		border-left: var(--rule);
		display: grid;
		grid-template-rows: auto minmax(0, 1fr) auto;
	}
	header {
		display: flex;
		justify-content: space-between;
		align-items: baseline;
		padding: max(18px, calc(env(safe-area-inset-top, 0px) + 14px + var(--top-extra))) 20px 12px;
		border-bottom: var(--rule);
	}
	h2 {
		font-size: 17px;
		font-weight: 700;
		letter-spacing: -0.01em;
	}
	nav {
		display: flex;
		gap: 18px;
	}
	.link {
		background: none;
		border: 0;
		padding: 4px 0;
		font-size: var(--t-sm);
		cursor: pointer;
	}
	.link:hover:not(:disabled),
	.danger {
		color: var(--accent);
	}
	.link:disabled {
		color: var(--inactive);
		cursor: default;
	}
	.log {
		overflow-y: auto;
		overscroll-behavior: contain;
		padding: 20px;
		display: grid;
		align-content: start;
		gap: 20px;
	}
	/* a pergunta fica em negrito, sem balão: a conversa se lê como um texto com títulos */
	.me {
		font-weight: 700;
		white-space: pre-line;
		overflow-wrap: anywhere;
	}
	.me.plain {
		font-weight: 400;
	}
	.me:not(:first-child) {
		border-top: var(--rule-soft);
		padding-top: 20px;
	}
	.it {
		display: grid;
		gap: 16px;
		min-width: 0;
	}
	.ideas,
	.hist {
		list-style: none;
		margin: 0;
		padding: 0;
	}
	.ideas li,
	.hist li {
		border-bottom: var(--rule-soft);
	}
	.ideas button,
	.open {
		width: 100%;
		text-align: left;
		background: none;
		border: 0;
		padding: 13px 0;
		cursor: pointer;
	}
	.ideas button:hover,
	.open:hover:not(:disabled) {
		text-decoration: underline;
		text-decoration-color: var(--accent);
		text-decoration-thickness: 2px;
		text-underline-offset: 4px;
	}
	.hist li {
		display: flex;
		gap: 14px;
		align-items: center;
	}
	.open {
		display: grid;
		gap: 3px;
		min-width: 0;
	}
	.open span:first-child {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.hist .link {
		flex: none;
	}
	.prop {
		border: var(--rule-soft);
		padding: 12px 14px;
		display: grid;
		gap: 10px;
		min-width: 0;
	}
	.prop.open {
		border: 1px solid var(--black);
	}
	h3 {
		font-size: var(--t-md);
		font-weight: 600;
		line-height: 1.3;
		display: flex;
		justify-content: space-between;
		align-items: baseline;
		gap: 12px;
		overflow-wrap: anywhere;
	}
	h3 .meta {
		flex: none;
	}
	dl {
		margin: 0;
		display: grid;
		gap: 2px;
	}
	dt {
		font-size: var(--t-xs);
		color: var(--grey);
	}
	dt:not(:first-child) {
		margin-top: 8px;
	}
	dd {
		margin: 0;
		font-size: var(--t-sm);
		white-space: pre-wrap;
		overflow-wrap: anywhere;
	}
	dd.long {
		max-height: 320px;
		overflow-y: auto;
		border-bottom: var(--rule-soft);
	}
	summary {
		font-size: var(--t-sm);
		cursor: pointer;
		margin-bottom: 6px;
	}
	.acts {
		display: flex;
		gap: 10px;
	}
	.all {
		justify-self: start;
	}
	.doing {
		font-size: var(--t-sm);
	}
	.dots::after {
		content: '…';
		animation: blink 1.2s steps(2) infinite;
	}
	@keyframes blink {
		50% {
			opacity: 0;
		}
	}
	.err {
		color: var(--accent);
		font-size: var(--t-sm);
	}
	form {
		border-top: var(--rule);
		padding: 12px 20px max(14px, env(safe-area-inset-bottom, 0px));
		display: grid;
		gap: 8px;
	}
	textarea {
		width: 100%;
		border: 0;
		background: none;
		resize: none;
		field-sizing: content;
		min-height: 44px;
		max-height: 30vh;
		padding: 4px 0;
		font-size: 16px; /* menor que isso, o iPhone dá zoom ao tocar */
		outline: none;
	}
	form:focus-within {
		box-shadow: inset 0 2px 0 var(--accent);
	}
	.foot {
		display: flex;
		justify-content: space-between;
		align-items: center;
	}
	.btn.dark {
		background: var(--black);
		border-color: var(--black);
		color: var(--white);
	}
	@media (max-width: 720px) {
		.claude {
			width: 100vw;
			border-left: 0;
		}
		.link {
			padding: 10px 0;
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.dots::after {
			animation: none;
		}
	}
</style>
