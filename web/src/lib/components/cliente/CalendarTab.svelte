<script lang="ts">
	// Agenda de posts, prévia do perfil e métricas
	import { api } from '#lib/api.ts';
	import EditorialCalendar from '#lib/components/EditorialCalendar.svelte';
	import IgPreview, { type IgProfile, type RealPost } from '#lib/components/IgPreview.svelte';
	import MetaPanel from '#lib/components/MetaPanel.svelte';
	import { brandPalette } from '#lib/brand.ts';
	import type { Client, Theme } from './types.ts';

	let {
		cid,
		client,
		themes = $bindable(),
		instagram = $bindable(),
		say,
		patchTheme,
		onopen
	}: {
		cid: string;
		client: Client;
		themes: Theme[];
		instagram: IgProfile | null;
		say: (m: string) => void;
		patchTheme: (t: Theme, p: Partial<Theme>) => Promise<void>;
		onopen: (id: string) => void;
	} = $props();
	// feed real do Instagram (só com a conta do cliente conectada na Meta)
	// posts agendados da prévia com as cores da cliente (manual de marca, em perfil)
	const palette = $derived(client ? brandPalette([client.brand_accent, client.brand_section, client.brand_question, client.brand_text, client.brand_bg]) : null);
	let realFeed = $state<RealPost[] | null>(null);
	let aheadDays = $state(30); // "em 7, 14 ou 30 dias"
	// perfil como está hoje no Instagram (separado do perfil editável do "em 30 dias")
	let todayProfile = $state<IgProfile | null>(null);
	type RealProfile = Omit<IgProfile, 'pinned' | 'pinned_refs' | 'highlights'>;
	async function loadFeed(fresh = false) {
		try {
			const d = await api<{ posts: RealPost[] | null; profile: RealProfile | null; pinned?: string[] }>(`/clients/${cid}/instagram/feed${fresh ? '?fresh=1' : ''}`);
			realFeed = d.posts;
			todayProfile = d.profile ? { ...d.profile, highlights: [], pinned: [null, null, null], pinned_refs: d.pinned ?? [] } : null;
			// sem foto enviada, o "em 30 dias" mostra a foto real do perfil
			if (instagram && !instagram.avatar && d.profile?.avatar) instagram.avatar = d.profile.avatar;
		} catch {
			/* fica sem o feed real: a prévia mostra só o planejado */
		}
	}
	loadFeed();
</script>

{#snippet preview(mode: 'plano' | '30d')}
	{#if instagram && client}
		<IgPreview
			bind:profile={instagram}
			handle={client.handle}
			posts={themes}
			{cid}
			real={realFeed}
			{mode}
			{palette}
			days={aheadDays}
			oncover={(id, url) => {
				const t = themes.find((x) => x.id === id);
				if (t) t.cover = url;
			}}
			onsay={say}
		/>
	{/if}
{/snippet}

<EditorialCalendar
	{themes}
	onpatch={(t, p) => patchTheme(t as Theme, p as Partial<Theme>)}
	onopen={(t) => onopen(t.id)}
	onsay={say}
/>
{#if instagram}
	<section class="igwrap">
		{#if realFeed && todayProfile}
			<h2 class="label">perfil hoje × em {aheadDays} dias</h2>
			<p class="meta">
				À esquerda, o perfil real do Instagram; à direita, como fica com os posts agendados para os próximos dias (filete vermelho). Use o alfinete de um post para
				fixá-lo: no "hoje", marque os que já estão fixados no Instagram (a Meta não informa quais são); no da direita, escolha os que vão ficar fixados. Toque num
				post agendado para enviar a capa.
			</p>
			<div class="igpair">
				<div>
					<h3 class="label">hoje</h3>
					<IgPreview profile={todayProfile} handle={client.handle} posts={themes} real={realFeed} {cid} mode="hoje" {palette} onsay={say} />
				</div>
				<div>
					<h3 class="label ahead">
						em
						{#each [7, 14, 30] as d (d)}<button class:on={aheadDays === d} onclick={() => (aheadDays = d)}>{d}</button>{/each}
						dias
					</h3>
					{@render preview('30d')}
				</div>
			</div>
		{:else}
			<h2 class="label">prévia do perfil</h2>
			<p class="meta">Toque na foto, nos destaques, nos fixados ou num post para enviar a imagem. Os números e a bio se editam aqui mesmo.</p>
			{@render preview('plano')}
		{/if}
	</section>
{/if}
<MetaPanel {cid} onprofile={(p) => ((instagram = p), loadFeed(true))} onsay={say} />

<style>
	/* textos de apoio desta página: 13px (o .meta geral é 11px, pequeno demais aqui) */
	.meta {
		font-size: var(--t-sm);
	}
	.igpair {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 420px));
		gap: 32px;
		align-items: start;
	}
	.igpair h3 {
		margin: 0 0 6px;
	}
	.ahead {
		display: flex;
		gap: 8px;
		align-items: baseline;
	}
	.ahead button {
		background: none;
		border: 0;
		padding: 0;
		cursor: pointer;
		color: var(--grey);
		font: inherit;
	}
	.ahead button.on {
		color: var(--black);
		text-decoration: underline;
		text-decoration-color: var(--accent);
		text-decoration-thickness: 2px;
		text-underline-offset: 4px;
	}
	@media (max-width: 900px) {
		.igpair {
			grid-template-columns: minmax(0, 420px);
		}
	}
	.igwrap {
		display: grid;
		gap: 8px;
		margin-top: 34px;
		padding-top: 16px;
		border-top: var(--rule);
	}
</style>
