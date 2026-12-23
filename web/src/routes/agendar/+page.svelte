<script lang="ts">
	// Página pública para marcar uma reunião (link do site e da bio)
	import PublicFooter from '#lib/components/PublicFooter.svelte';
	import Booking from '#lib/components/central/Booking.svelte';
	import { applyBrand } from '#lib/brand.ts';
	import { ARS } from '#lib/pub.ts';
	applyBrand(ARS);
</script>

<svelte:head><title>Marcar uma reunião com a Ars</title></svelte:head>

<main class="pub">
	<header>
		<p class="label">Ars</p>
		<h1 class="title-xl">Marcar uma reunião</h1>
	</header>
	<Booking path="/agendar" />
	<PublicFooter />
</main>

<style>
	.pub {
		--grey: color-mix(in srgb, var(--black) 78%, var(--white));
		max-width: 900px;
		margin: 0 auto;
		padding: calc(var(--gutter) * 2) var(--gutter) calc(var(--gutter) * 3);
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 28px;
	}
	header {
		display: grid;
		gap: 8px;
		border-bottom: var(--rule);
		padding-bottom: 18px;
	}
	.title-xl {
		font-size: clamp(38px, 8vw, 76px);
	}
</style>
