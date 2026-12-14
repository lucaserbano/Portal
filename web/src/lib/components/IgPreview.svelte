<script lang="ts" module>
	export type IgProfile = {
		name: string;
		bio: string;
		link: string;
		followers: string;
		following: string;
		posts_count: string;
		avatar: string | null;
		pinned: (string | null)[];
		/** fixados escolhidos entre os posts: 'real:<id do Instagram>' ou 'plan:<id do tema>' (null = imagem enviada ou vazio) */
		pinned_refs?: (string | null)[];
		highlights: { title: string; cover: string | null }[];
	};
	export type PreviewPost = { id: string; title: string; format: string; status: string; publish_at: number | null; cover: string | null };
	/** post que já está no Instagram (vem da Meta) */
	export type RealPost = { id: string; format: string; permalink: string; thumb: string | null; timestamp: string };
	/** plano: só os posts do portal · hoje: o feed real · 30d: os posts dos próximos dias (prop days) em cima do feed real */
	export type PreviewMode = 'plano' | 'hoje' | '30d';

	/** Grade do feed: os próximos 9 posts (o mais distante no alto, como o Instagram mostra) e, se faltar, os últimos já publicados */
	export function feedPosts(posts: PreviewPost[], n = 9) {
		const now = Date.now() / 1000;
		const ok = posts.filter((p) => p.publish_at && p.format !== 'stories' && p.status !== 'descartado');
		const next = ok.filter((p) => p.publish_at! >= now).sort((a, b) => a.publish_at! - b.publish_at!).slice(0, n);
		const past = ok.filter((p) => p.publish_at! < now).sort((a, b) => b.publish_at! - a.publish_at!).slice(0, n - next.length);
		return [...next.reverse(), ...past];
	}
</script>

<script lang="ts">
	import { api } from '#lib/api.ts';
	import { pickImage, shrink } from '#lib/image.ts';
	import { formatName } from '#lib/components/ScriptPanel.svelte';
	import { formatTint } from '#lib/brand.ts';
	import { autosize } from '#lib/autosize.ts';

	let {
		profile = $bindable(),
		handle,
		posts,
		cid = null,
		real = null,
		mode = 'plano',
		palette = null,
		days = 30,
		oncover = () => {},
		onsay = () => {}
	}: {
		profile: IgProfile;
		handle: string;
		posts: PreviewPost[];
		/** com o id do cliente, a prévia fica editável (envio de imagens, textos e números) */
		cid?: string | null;
		real?: RealPost[] | null;
		mode?: PreviewMode;
		/** cores da cliente para os posts agendados (uma por formato); sem elas, a paleta do πύλη */
		palette?: string[] | null;
		/** no modo "futuro": quantos dias à frente entram (7, 14 ou 30) */
		days?: number;
		oncover?: (id: string, url: string | null) => void;
		onsay?: (m: string) => void;
	} = $props();

	// no "hoje" o perfil é o real: só dá para marcar os fixados (a Meta não informa quais são)
	const edit = $derived(!!cid && mode !== 'hoje');
	const user = $derived(handle.replace(/^@/, '').trim() || 'perfil');
	type Tile = { kind: 'plan'; p: PreviewPost } | { kind: 'real'; r: RealPost } | { kind: 'upload'; url: string; i: number };
	const refOf = (t: Tile) => (t.kind === 'plan' ? `plan:${t.p.id}` : t.kind === 'real' ? `real:${t.r.id}` : `upload:${t.i}`);
	// fixados: um post escolhido (do feed real ou agendado) ou uma imagem enviada antes
	const pins = $derived.by((): Tile[] => {
		const out: Tile[] = [];
		profile.pinned.forEach((url, i) => {
			const ref = profile.pinned_refs?.[i];
			if (ref) {
				const [k, id] = [ref.slice(0, 4), ref.slice(5)];
				const r = k === 'real' ? (real?.find((x) => x.id === id) ?? extra.find((x) => x.id === id)) : null;
				const p = k === 'plan' ? posts.find((x) => x.id === id) : null;
				if (r) out.push({ kind: 'real', r });
				else if (p) out.push({ kind: 'plan', p });
			} else if (url) out.push({ kind: 'upload', url, i });
		});
		return out;
	});
	const pinnedRefs = $derived(new Set(pins.map(refOf)));
	const allTiles = $derived.by((): Tile[] => {
		if (mode === 'hoje') return (real ?? []).slice(0, 12).map((r) => ({ kind: 'real', r }));
		if (mode === '30d' && real) {
			const now = Date.now() / 1000;
			// o que vai ao ar nos próximos 30 dias (o mais distante no alto), em cima do que já está no perfil
			const next = posts
				.filter((p) => p.publish_at && p.publish_at >= now && p.publish_at <= now + days * 86400 && p.format !== 'stories' && p.status !== 'descartado')
				.sort((a, b) => b.publish_at! - a.publish_at!);
			return [...next.map((p): Tile => ({ kind: 'plan', p })), ...real.slice(0, Math.max(6, 12 - next.length)).map((r): Tile => ({ kind: 'real', r }))];
		}
		return feedPosts(posts).map((p): Tile => ({ kind: 'plan', p }));
	});
	// a grade termina numa linha completa de 3 (corta só posts reais do fim, nunca os agendados)
	const grid = $derived.by(() => {
		const g = allTiles.filter((t) => !pinnedRefs.has(refOf(t)));
		while ((pins.length + g.length) % 3 && g.length && g[g.length - 1].kind === 'real') g.pop();
		return g;
	});
	// stories não entram na grade do feed: aparecem como aro na foto e numa linha à parte
	const stories = $derived(
		(mode === 'hoje' ? [] : posts)
			.filter((p) => p.format === 'stories' && p.publish_at && p.publish_at >= Date.now() / 1000 && p.status !== 'descartado')
			.sort((a, b) => a.publish_at! - b.publish_at!)
	);
	const canPin = $derived(!!cid);
	// escolher um fixado entre todas as publicações (inclusive as mais antigas), de 30 em 30
	let extra = $state<RealPost[]>([]);
	// collab: posts de outros perfis em colaboração com a conta (lista à parte na Meta)
	let picker = $state<{ posts: RealPost[]; next: string | null; loading: boolean; collab: boolean } | null>(null);
	function openPicker(collab: boolean) {
		picker = { posts: [], next: null, loading: false, collab };
		morePosts();
	}
	async function morePosts() {
		if (!picker) picker = { posts: [], next: null, loading: false, collab: false };
		picker.loading = true;
		try {
			const q = new URLSearchParams();
			if (picker.collab) q.set('collab', '1');
			if (picker.next) q.set('after', picker.next);
			const r = await api<{ posts: RealPost[]; next: string | null }>(`/clients/${cid}/instagram/media?${q}`);
			picker.posts = [...picker.posts, ...r.posts];
			picker.next = r.next;
		} catch (e) {
			onsay((e as Error).message);
		} finally {
			if (picker) picker.loading = false;
		}
	}
	async function pickOld(r: RealPost) {
		if (!real?.some((x) => x.id === r.id) && !extra.some((x) => x.id === r.id)) extra.push(r);
		await pin(`real:${r.id}`);
		picker = null;
	}
	function tint(format: string) {
		const t = formatTint(format, palette);
		return t ? `--fc: ${t.bg}; --fc-ink: ${t.ink}` : undefined;
	}
	async function pin(ref: string) {
		try {
			if (mode === 'hoje') {
				const r = await api<{ pinned_refs: string[] }>(`/clients/${cid}/instagram`, { method: 'PATCH', body: JSON.stringify({ pin_today: ref }) });
				profile = { ...profile, pinned: [null, null, null], pinned_refs: r.pinned_refs };
			} else profile = await api<IgProfile>(`/clients/${cid}/instagram`, { method: 'PATCH', body: JSON.stringify({ pin: ref }) });
		} catch (e) {
			onsay((e as Error).message);
		}
	}
	let busy = $state<string | null>(null);

	const day = (t: number | null) => (t ? new Date(t * 1000).toLocaleDateString('pt-BR', { day: 'numeric', month: 'short' }).replace('.', '') : '');

	async function slotImage(slot: string, title = '') {
		const f = await pickImage();
		if (!f) return;
		busy = slot;
		try {
			const fd = new FormData();
			const img = await shrink(f, slot === 'avatar' || slot.startsWith('highlight') ? 400 : 1080);
			fd.append('file', img, img.name);
			profile = await api<IgProfile>(`/clients/${cid}/instagram/image?slot=${encodeURIComponent(slot)}&title=${encodeURIComponent(title)}`, { method: 'POST', body: fd });
		} catch (e) {
			onsay((e as Error).message);
		} finally {
			busy = null;
		}
	}
	async function removeSlot(slot: string) {
		profile = await api<IgProfile>(`/clients/${cid}/instagram/image?slot=${encodeURIComponent(slot)}`, { method: 'DELETE' });
	}
	async function save(p: Partial<IgProfile> & { highlight_titles?: string[] }) {
		const { highlight_titles, ...rest } = p;
		Object.assign(profile, rest);
		if (highlight_titles) profile.highlights = profile.highlights.map((h, j) => ({ ...h, title: highlight_titles[j] ?? h.title }));
		await api(`/clients/${cid}/instagram`, { method: 'PATCH', body: JSON.stringify(p) });
		onsay('salvo');
	}
	async function cover(p: PreviewPost) {
		const f = await pickImage();
		if (!f) return;
		busy = p.id;
		try {
			const fd = new FormData();
			const img = await shrink(f);
			fd.append('file', img, img.name);
			const r = await api<{ url: string }>(`/themes/${p.id}/cover`, { method: 'POST', body: fd });
			oncover(p.id, r.url);
		} catch (e) {
			onsay((e as Error).message);
		} finally {
			busy = null;
		}
	}
	async function removeCover(p: PreviewPost) {
		await api(`/themes/${p.id}/cover`, { method: 'DELETE' });
		oncover(p.id, null);
	}
</script>

{#snippet stat(key: 'posts_count' | 'followers' | 'following', label: string)}
	<div class="stat">
		{#if edit}
			<input class="num" value={profile[key]} placeholder="0" aria-label={label} onchange={(e) => save({ [key]: e.currentTarget.value.trim() })} />
		{:else}
			<b class="num">{profile[key] || '0'}</b>
		{/if}
		<span>{label}</span>
	</div>
{/snippet}

<div class="ig" class:edit>
	<header class="top"><b>{user}</b></header>

	<div class="who">
		<button class="avatar" class:story={stories.length > 0} disabled={!edit} onclick={() => slotImage('avatar')} aria-label="Foto do perfil">
			{#if profile.avatar}<img src={profile.avatar} alt="" />{:else}<span class="ph">{edit ? '+ foto' : ''}</span>{/if}
			{#if busy === 'avatar'}<span class="busy">…</span>{/if}
		</button>
		<div class="stats">
			{@render stat('posts_count', 'posts')}
			{@render stat('followers', 'seguidores')}
			{@render stat('following', 'seguindo')}
		</div>
	</div>

	<div class="bio">
		{#if edit}
			<input class="name" value={profile.name} placeholder="nome do perfil" onchange={(e) => save({ name: e.currentTarget.value })} />
			<textarea rows="2" use:autosize value={profile.bio} placeholder="bio (até 150 caracteres)" maxlength="300" onchange={(e) => save({ bio: e.currentTarget.value })}></textarea>
			<input class="link" value={profile.link} placeholder="link na bio" onchange={(e) => save({ link: e.currentTarget.value })} />
			{#if profile.bio.length > 150}<span class="over">{profile.bio.length}/150: o Instagram corta o resto</span>{/if}
		{:else}
			{#if profile.name}<b>{profile.name}</b>{/if}
			{#if profile.bio}<p>{profile.bio}</p>{/if}
			{#if profile.link}<p class="link">{profile.link.replace(/^https?:\/\//, '')}</p>{/if}
		{/if}
	</div>

	{#if profile.highlights.length || edit}
		<div class="hls">
			{#each profile.highlights as h, i (i)}
				<div class="hl">
					<button class="ring" disabled={!edit} onclick={() => slotImage(`highlight:${i}`)} aria-label="Capa do destaque {h.title}">
						{#if h.cover}<img src={h.cover} alt="" />{/if}
						{#if busy === `highlight:${i}`}<span class="busy">…</span>{/if}
					</button>
					{#if edit}
						<input
							value={h.title}
							aria-label="Título do destaque"
							maxlength="30"
							onchange={(e) => save({ highlight_titles: profile.highlights.map((x, j) => (j === i ? e.currentTarget.value : x.title)) })}
						/>
						<button class="x" onclick={() => removeSlot(`highlight:${i}`)} aria-label="Apagar destaque">×</button>
					{:else}
						<span>{h.title}</span>
					{/if}
				</div>
			{/each}
			{#if edit}
				<div class="hl">
					<button class="ring new" onclick={() => slotImage('highlight:new', 'destaque')} aria-label="Novo destaque">{busy === 'highlight:new' ? '…' : '+'}</button>
					<span>novo</span>
				</div>
			{/if}
		</div>
	{/if}

	{#if stories.length}
		<p class="stories">
			<b>{stories.length} {stories.length === 1 ? 'story agendado' : 'stories agendados'}</b> (não aparecem no feed):
			{stories.slice(0, 6).map((p) => `${day(p.publish_at)} ${p.title}`).join(' · ')}{stories.length > 6 ? ' …' : ''}
		</p>
	{/if}

	<nav class="ptabs" aria-hidden="true">
		<span class="on"><svg viewBox="0 0 24 24"><path d="M3 3h18v18H3zM9 3v18M15 3v18M3 9h18M3 15h18" /></svg></span>
		<span><svg viewBox="0 0 24 24"><rect x="3" y="3" width="18" height="18" rx="4" /><path d="M10 9l5 3-5 3z" /></svg></span>
		<span><svg viewBox="0 0 24 24"><circle cx="12" cy="9" r="4" /><path d="M4 21c1-4 4-6 8-6s7 2 8 6" /></svg></span>
	</nav>

	<div class="grid">
		{#each pins as t (refOf(t))}
			{@render tile(t, true)}
		{/each}
		{#each grid as t (refOf(t))}
			{@render tile(t, false)}
		{/each}
		{#if !grid.length && !pins.length}
			<p class="empty">{mode === 'hoje' ? 'Nenhum post no Instagram ainda.' : edit ? 'Dê uma data aos temas no calendário: os próximos 9 posts aparecem aqui. Toque num post para enviar a capa.' : 'Nenhum post agendado.'}</p>
		{/if}
	</div>
	{#if canPin && real}
		<div class="older">
			{#if !picker}
				<button class="link" disabled={pins.length >= 3} onclick={() => openPicker(false)}>{pins.length >= 3 ? 'já são 3 fixados' : 'fixar um post mais antigo'}</button>
			{:else}
				<div class="ohead">
					<span class="otabs">
						<button class="link" class:on={!picker.collab} onclick={() => openPicker(false)}>posts do perfil</button>
						<button class="link" class:on={picker.collab} onclick={() => openPicker(true)}>colaborações</button>
					</span>
					<button class="link" onclick={() => (picker = null)}>fechar</button>
				</div>
				<div class="ogrid">
					{#each picker.posts as r (r.id)}
						{@const on = pinnedRefs.has(`real:${r.id}`)}
						<button class="opick" class:on disabled={on} onclick={() => pickOld(r)} title={new Date(r.timestamp).toLocaleDateString('pt-BR')}>
							{#if r.thumb}<img src={r.thumb} alt="" loading="lazy" />{/if}
							<span>{new Date(r.timestamp).toLocaleDateString('pt-BR', { day: 'numeric', month: 'short', year: '2-digit' })}</span>
						</button>
					{/each}
				</div>
				{#if !picker.loading && !picker.posts.length}<p class="ohint">{picker.collab ? 'Nenhuma colaboração aceita encontrada (ou a Meta não liberou essa lista para a conta).' : 'Nenhum post.'}</p>{/if}
				{#if picker.loading}<p class="ohint">carregando…</p>{:else if picker.next}<button class="link" onclick={morePosts}>carregar mais antigos</button>{/if}
			{/if}
		</div>
	{/if}
</div>

{#snippet icon(format: string)}
	{#if format === 'reels'}
		<svg class="ico" viewBox="0 0 24 24" aria-label="reels"><rect x="3" y="3" width="18" height="18" rx="4" /><path d="M10 9l5 3-5 3z" /></svg>
	{:else if format === 'carrossel'}
		<svg class="ico" viewBox="0 0 24 24" aria-label="carrossel"><rect x="7" y="3" width="14" height="14" /><path d="M3 7v14h14" /></svg>
	{/if}
{/snippet}

{#snippet tile(t: Tile, fixed: boolean)}
	<div class="cell" class:novo={mode === '30d' && t.kind === 'plan'}>
		{#if t.kind === 'upload'}
			<span class="tile"><img src={t.url} alt="" /></span>
		{:else if t.kind === 'real'}
			<a class="tile" href={t.r.permalink} target="_blank" rel="noopener" aria-label="Abrir post no Instagram">
				{#if t.r.thumb}<img src={t.r.thumb} alt="" loading="lazy" />{:else}<span class="ph">post</span>{/if}
			</a>
		{:else}
			<button class="tile" disabled={!edit} onclick={() => cover(t.p)} data-f={t.p.format} style={tint(t.p.format)} aria-label="Capa de {t.p.title}">
				{#if t.p.cover}
					<img src={t.p.cover} alt="" />
				{:else}
					<span class="ph post"><b>{formatName(t.p.format)}</b>{t.p.title}</span>
				{/if}
				{#if busy === t.p.id}<span class="busy">…</span>{/if}
			</button>
			{#if edit || mode === '30d'}<span class="when">{day(t.p.publish_at)}</span>{/if}
		{/if}
		{#if fixed}
			<svg class="ico pin" viewBox="0 0 24 24" aria-label="fixado"><path d="M14 3l7 7-3 1-4 4 1 5-2 1-4-4-5 5-1-1 5-5-4-4 1-2 5 1 4-4z" /></svg>
		{:else}
			{@render icon(t.kind === 'plan' ? t.p.format : t.kind === 'real' ? t.r.format : '')}
		{/if}
		{#if canPin && fixed}
			<button class="x" onclick={() => (t.kind === 'upload' ? removeSlot(`pinned:${t.i}`) : pin(refOf(t)))} aria-label="Desafixar">×</button>
		{:else if canPin && pins.length < 3}
			<button class="pinb" onclick={() => pin(refOf(t))} aria-label="Fixar no perfil" title="fixar no perfil"
				><svg viewBox="0 0 24 24"><path d="M14 3l7 7-3 1-4 4 1 5-2 1-4-4-5 5-1-1 5-5-4-4 1-2 5 1 4-4z" /></svg></button
			>
		{:else if edit && t.kind === 'plan' && t.p.cover}
			<button class="x" onclick={() => removeCover(t.p)} aria-label="Tirar capa">×</button>
		{/if}
	</div>
{/snippet}

<style>
	/* imitação simples do perfil (fonte do sistema, como no app), dentro da moldura do portal */
	.ig {
		width: 100%;
		max-width: 420px;
		overflow: hidden;
		border: var(--rule);
		background: var(--white);
		color: var(--black);
		font: 400 13px/1.35 -apple-system, BlinkMacSystemFont, 'Helvetica Neue', Arial, sans-serif;
	}
	.top {
		padding: 10px 14px;
		font-size: 16px;
	}
	.who {
		display: grid;
		grid-template-columns: 86px 1fr;
		gap: 18px;
		align-items: center;
		padding: 4px 14px 8px;
	}
	.avatar,
	.ring {
		position: relative;
		border-radius: 50%;
		overflow: hidden;
		padding: 0;
		border: 1px solid var(--grey-light);
		background: var(--grey-light);
		cursor: pointer;
		display: grid;
		place-items: center;
		color: var(--grey);
	}
	.avatar {
		width: 86px;
		height: 86px;
	}
	.avatar.story {
		box-shadow:
			0 0 0 2px var(--white),
			0 0 0 4px #d62976;
	}
	.stories {
		margin: 0;
		padding: 0 14px 10px;
		font-size: 12px;
		color: var(--grey);
	}
	.stories b {
		color: #d62976;
	}
	button:disabled {
		cursor: default;
		color: inherit;
	}
	.avatar img,
	.ring img,
	.tile img {
		width: 100%;
		height: 100%;
		object-fit: cover;
		display: block;
	}
	.stats {
		display: flex;
		justify-content: space-around;
		text-align: center;
	}
	.stat {
		display: grid;
		justify-items: center;
	}
	.num {
		font-weight: 700;
		font-size: 16px;
	}
	input.num {
		width: 72px;
		text-align: center;
		border: 0;
		border-bottom: 1px dashed var(--grey);
		background: none;
		padding: 0;
		font-family: inherit;
		color: inherit;
	}
	.bio {
		padding: 0 14px 10px;
		display: grid;
		gap: 2px;
	}
	.bio p {
		margin: 0;
		white-space: pre-wrap;
	}
	.bio .link {
		color: #4a6bd6;
		font-weight: 600;
	}
	.bio input,
	.bio textarea {
		border: 0;
		border-bottom: 1px dashed var(--grey);
		background: none;
		padding: 3px 0;
		font: inherit;
		color: inherit;
		resize: none;
		overflow: hidden; /* cresce com o texto (autosize), sem rolagem */
	}
	.bio .name {
		font-weight: 700;
	}
	.over {
		color: var(--accent);
		font-size: 11px;
	}
	.hls {
		display: flex;
		gap: 14px;
		padding: 6px 14px 12px;
		overflow-x: auto;
	}
	.hl {
		position: relative;
		display: grid;
		justify-items: center;
		gap: 4px;
		width: 66px;
		flex: none;
		font-size: 12px;
	}
	.hl span {
		max-width: 66px;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.ring {
		width: 62px;
		height: 62px;
		box-shadow:
			0 0 0 2px var(--white),
			0 0 0 3px var(--grey-light);
	}
	.ring.new {
		font-size: 24px;
		background: none;
		border: 1px solid var(--grey);
	}
	.hl input {
		width: 66px;
		text-align: center;
		border: 0;
		background: none;
		font: inherit;
		color: inherit;
		padding: 0;
	}
	.ptabs {
		display: grid;
		grid-template-columns: repeat(3, minmax(0, 1fr));
		border-top: 1px solid var(--grey-light);
	}
	.ptabs span {
		display: grid;
		place-items: center;
		padding: 8px 0;
		color: var(--grey);
	}
	.ptabs span.on {
		color: var(--black);
		box-shadow: inset 0 -1px 0 var(--black);
	}
	.ptabs svg,
	.ico {
		width: 20px;
		height: 20px;
		fill: none;
		stroke: currentColor;
		stroke-width: 1.8;
	}
	.grid {
		display: grid;
		grid-template-columns: repeat(3, minmax(0, 1fr));
		gap: 2px;
	}
	.cell {
		position: relative;
		aspect-ratio: 3 / 4; /* a grade do Instagram é retangular desde 2025 */
	}
	.tile {
		display: block;
		width: 100%;
		height: 100%;
		padding: 0;
		border: 0;
		background: var(--grey-light);
		cursor: pointer;
		position: relative;
		overflow: hidden;
	}
	.ph {
		font-size: 11px;
		color: var(--grey);
	}
	.ph.post {
		position: absolute;
		inset: 0;
		display: flex;
		flex-direction: column;
		justify-content: flex-end;
		gap: 2px;
		padding: 8px;
		text-align: left;
		background: var(--fc);
		color: var(--fc-ink);
		font-size: 12px;
		line-height: 1.2;
		overflow: hidden;
	}
	.ph.post b {
		font-size: 10px;
		text-transform: uppercase;
		letter-spacing: 0.04em;
		opacity: 0.85;
	}
	.ico {
		position: absolute;
		top: 6px;
		right: 6px;
		color: #fff;
		filter: drop-shadow(0 0 2px rgb(0 0 0 / 0.5));
		pointer-events: none;
	}
	.ico.pin {
		fill: #fff;
		stroke: none;
	}
	/* no "em 30 dias", os posts novos ganham um filete vermelho embaixo */
	.cell.novo::after {
		content: '';
		position: absolute;
		left: 0;
		right: 0;
		bottom: 0;
		height: 3px;
		background: var(--accent);
		pointer-events: none;
	}
	.when {
		position: absolute;
		left: 4px;
		top: 4px;
		background: rgb(0 0 0 / 0.6);
		color: #fff;
		font-size: 10px;
		padding: 1px 5px;
		pointer-events: none;
	}
	.x {
		position: absolute;
		bottom: 4px;
		right: 4px;
		width: 22px;
		height: 22px;
		border: 0;
		background: rgb(0 0 0 / 0.65);
		color: #fff;
		cursor: pointer;
		font-size: 14px;
		line-height: 1;
	}
	.older {
		padding: 10px 14px 14px;
		border-top: 1px solid var(--grey-light);
		display: grid;
		gap: 8px;
		justify-items: start;
	}
	.older .link {
		background: none;
		border: 0;
		padding: 0;
		color: inherit;
		text-decoration: underline;
		text-underline-offset: 3px;
		cursor: pointer;
		font: inherit;
	}
	.older .link:disabled {
		color: var(--grey);
		text-decoration: none;
		cursor: default;
	}
	.otabs {
		display: flex;
		gap: 14px;
	}
	.otabs .link:not(.on) {
		color: var(--grey);
		text-decoration: none;
	}
	.ohead {
		display: flex;
		justify-content: space-between;
		width: 100%;
	}
	.ogrid {
		width: 100%;
		display: grid;
		grid-template-columns: repeat(4, minmax(0, 1fr));
		gap: 2px;
		max-height: 420px;
		overflow-y: auto;
	}
	.opick {
		position: relative;
		aspect-ratio: 3 / 4;
		padding: 0;
		border: 0;
		background: var(--grey-light);
		cursor: pointer;
		overflow: hidden;
	}
	.opick img {
		width: 100%;
		height: 100%;
		object-fit: cover;
		display: block;
	}
	.opick span {
		position: absolute;
		left: 2px;
		bottom: 2px;
		background: rgb(0 0 0 / 0.6);
		color: #fff;
		font-size: 10px;
		padding: 0 4px;
	}
	.opick:hover {
		outline: 2px solid var(--accent);
		outline-offset: -2px;
	}
	.opick.on {
		opacity: 0.35;
		cursor: default;
	}
	.ohint {
		margin: 0;
		color: var(--grey);
	}
	.pinb {
		position: absolute;
		bottom: 4px;
		left: 4px;
		width: 26px;
		height: 26px;
		padding: 5px;
		border: 0;
		background: rgb(0 0 0 / 0.65);
		cursor: pointer;
	}
	.pinb svg {
		display: block;
		width: 100%;
		height: 100%;
		fill: #fff;
	}
	.pinb:hover {
		background: var(--accent);
	}
	.hl .x {
		top: 0;
		right: 0;
		bottom: auto;
		width: 18px;
		height: 18px;
		font-size: 12px;
		border-radius: 50%;
	}
	@media (hover: hover) {
		.x {
			opacity: 0;
		}
		.pinb {
			opacity: 0;
		}
		.cell:hover .x,
		.cell:hover .pinb,
		.hl:hover .x {
			opacity: 1;
		}
		.edit .tile:hover {
			outline: 2px solid var(--accent);
			outline-offset: -2px;
		}
	}
	.busy {
		position: absolute;
		inset: 0;
		display: grid;
		place-items: center;
		background: rgb(0 0 0 / 0.45);
		color: #fff;
		font-size: 18px;
	}
	.empty {
		grid-column: 1 / -1;
		padding: 16px 14px;
		color: var(--grey);
		margin: 0;
	}
</style>
