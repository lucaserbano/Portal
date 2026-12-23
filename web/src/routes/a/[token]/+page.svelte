<script lang="ts">
	// Página pública: o cliente aprova os temas do mês ou os posts prontos
	import { page } from '$app/state';
	import PublicFooter from '#lib/components/PublicFooter.svelte';
	import ApprovalForm, { type Approval } from '#lib/components/central/ApprovalForm.svelte';
	import { applyBrand, brandPalette, type Brand } from '#lib/brand.ts';
	import IgPreview, { type IgProfile, type PreviewPost } from '#lib/components/IgPreview.svelte';
	import { pub } from '#lib/pub.ts';

	type Data = Approval & {
		client: string;
		feed: { profile: IgProfile; handle: string; posts: PreviewPost[] } | null;
		brand: Brand | null;
	};
	const path = `/a/${encodeURIComponent(page.params.token!)}`;
	let data = $state<Data | null>(null);
	let error = $state('');

	pub<Data>(path)
		.then((d) => {
			data = d;
			applyBrand(d.brand);
			document.title = `${d.title}, ${d.client}`;
		})
		.catch((e) => (error = e.message));
</script>

<main class="pub">
	{#if data}
		<header>
			{#if data.brand?.logo}<img class="logo" src={data.brand.logo} alt={data.client} />{/if}
			<p class="meta">{data.client}, aprovação</p>
			<h1 class="title-xl">{data.title}</h1>
			<p class="lead">
				{#if data.intro}{data.intro}{:else}Marque “aprovado” no que pode seguir e escreva embaixo de cada item o que quer mudar. No fim, toque em “enviar”.{/if}
			</p>
			{#if data.closed}<p class="closed">Esta aprovação foi encerrada. Você ainda pode ver, mas não enviar de novo.</p>{/if}
		</header>

		{#if data.feed}
			<section class="feed">
				<h2 class="label">como o feed vai ficar</h2>
				<IgPreview
					profile={data.feed.profile}
					handle={data.feed.handle}
					posts={data.feed.posts}
					palette={data.brand ? brandPalette([data.brand.accent, data.brand.section, data.brand.question, data.brand.text, data.brand.bg]) : null}
				/>
			</section>
		{/if}

		<ApprovalForm {data} {path} />
	{:else if error}<h1 class="title-lg">{error}</h1>{:else}<p class="meta">carregando…</p>{/if}
	<PublicFooter />
</main>

<style>
	.pub {
		max-width: 900px;
		margin: 0 auto;
		padding: calc(var(--gutter) * 2) var(--gutter) calc(var(--gutter) * 3);
		display: grid;
		gap: 36px;
	}
	header {
		display: grid;
		gap: 12px;
		border-bottom: var(--rule);
		padding-bottom: 18px;
	}
	.title-xl {
		font-size: clamp(38px, 9vw, 88px);
		overflow-wrap: anywhere;
	}
	.lead {
		max-width: 62ch;
	}
	.logo {
		display: block;
		max-width: 100%;
		max-height: 140px;
		object-fit: contain;
		object-position: left center;
	}
	.closed {
		color: var(--accent);
		font-weight: 700;
	}
	.feed {
		display: grid;
		gap: 10px;
		justify-items: start;
	}
	/* textos de apoio: 13px (o .meta geral é 11px); descrições e linha editorial no tamanho do texto */
	.meta {
		font-size: var(--t-sm);
	}
</style>
