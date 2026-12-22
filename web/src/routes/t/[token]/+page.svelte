<script lang="ts">
	// Página pública: o cliente acompanha UMA tarefa
	import { page } from '$app/state';
	import { API } from '#lib/api.ts';
	import PublicFooter from '#lib/components/PublicFooter.svelte';
	import PublicTask, { type PubTask } from '#lib/components/PublicTask.svelte';
	import { applyBrand, type Brand } from '#lib/brand.ts';
	let task = $state<PubTask | null>(null);
	let brand = $state<Brand | null>(null);
	let error = $state('');
	fetch(`${API}/public/t/${encodeURIComponent(page.params.token!)}`)
		.then(async (r) => {
			const d = await r.json();
			if (!r.ok) throw new Error(d.error ?? 'Link inválido.');
			task = d.task;
			brand = d.brand;
			applyBrand(brand);
			document.title = d.task.title;
		})
		.catch((e) => (error = e.message === 'Failed to fetch' ? 'Sem conexão. Tente recarregar.' : e.message));
</script>

<main class="pub">
	{#if brand?.logo}<img class="logo" src={brand.logo} alt="" />{/if}
	{#if task}<PublicTask {task} big />{:else if error}<h1 class="title-lg">{error}</h1>{:else}<p class="meta">carregando…</p>{/if}
	<PublicFooter />
</main>

<style>
	.pub {
		max-width: 900px;
		margin: 0 auto;
		padding: calc(var(--gutter) * 2) var(--gutter) calc(var(--gutter) * 3);
		display: grid;
		gap: 32px;
	}
	.logo {
		display: block;
		max-width: 100%;
		max-height: 140px;
		object-fit: contain;
		object-position: left center;
	}
</style>
