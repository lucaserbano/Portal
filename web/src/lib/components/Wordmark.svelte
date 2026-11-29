<script lang="ts">
	// O wordmark πύλη desenhado pelo usuário (Pyle-wordmark.svg), na cor do texto (máscara sobre currentColor).
	// height: altura do desenho; a largura segue a proporção do arquivo.
	import src from '#lib/assets/pyle-wordmark.svg';
	let { height = '1em' }: { height?: string } = $props();
</script>

<span class="wm" role="img" aria-label="πύλη" lang="el" style:--h={height} style:--src="url({src})"></span>

<style>
	.wm {
		display: inline-block;
		height: var(--h);
		aspect-ratio: 319.04 / 171.36;
		background: currentColor;
		-webkit-mask: var(--src) center / contain no-repeat;
		mask: var(--src) center / contain no-repeat;
		flex: none;
	}
</style>
