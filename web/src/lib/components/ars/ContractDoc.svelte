<script lang="ts">
	// Contrato pronto para ler e imprimir em A4. A assinatura é eletrônica (gov.br), feita depois no PDF.
	import Markdown from '#lib/components/Markdown.svelte';
	import Fonts from './Fonts.svelte';
	import type { Art } from './ProposalDoc.svelte';
	let { title, text, signers, art, draft }: { title: string; text: string; signers: string[]; art: Art; draft: boolean } = $props();
</script>

<Fonts />
<article>
	<header>
		{#if art.dark}<img src={art.dark} alt="Ars, branding na saúde" />{:else}<p class="word">Ars</p>{/if}
		<div>
			<h1>Contrato de prestação de serviços</h1>
			<p>{title}</p>
		</div>
	</header>
	{#if draft}<p class="draft">Rascunho, sem valor</p>{/if}
	<Markdown {text} />
	<div class="signs">
		{#each ['Contratante', 'Contratado'] as role, i (role)}<p><b>{signers[i] || role}</b><br />{role}</p>{/each}
	</div>
</article>

<style>
	article {
		--pine: #004137;
		--display: 'canto', 'Cormorant Garamond', Georgia, serif;
		background: #fff;
		color: #1c2b28;
		font: 400 14px / 1.6 'Open Sans', system-ui, sans-serif;
		padding: clamp(20px, 6vw, 64px);
		-webkit-print-color-adjust: exact;
		print-color-adjust: exact;
	}
	header {
		display: flex;
		align-items: center;
		gap: 28px;
		padding-bottom: 20px;
		margin-bottom: 24px;
		border-bottom: 1px solid var(--pine);
		color: var(--pine);
	}
	img {
		width: 96px;
	}
	.word {
		font: 400 52px / 1 var(--display);
	}
	h1 {
		font: 700 28px / 1.1 var(--display);
		margin-bottom: 4px;
	}
	.draft {
		border: 1px solid currentColor;
		padding: 6px 12px;
		margin-bottom: 20px;
		font-weight: 700;
		color: #9e1500;
	}
	article :global(.md) {
		max-width: none;
		gap: 9px;
	}
	article :global(.md .h) {
		font: 700 19px / 1.2 var(--display);
		color: var(--pine);
		margin-top: 14px;
		break-after: avoid;
	}
	.signs {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 40px;
		margin-top: 90px;
		break-inside: avoid;
	}
	.signs p {
		border-top: 1px solid currentColor;
		padding-top: 8px;
	}
	@media print {
		article {
			padding: 0;
			font-size: 10.5pt;
		}
	}
</style>
