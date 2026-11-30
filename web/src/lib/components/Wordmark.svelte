<script lang="ts">
	// O wordmark desenhado pelo usuário, na cor do texto (máscara sobre currentColor).
	// lang 'el': Πύλη (Π maiúsculo, Pyle-wordmark-certo.svg); lang 'pt': PYLE (Pyle-wordmark-PT.svg).
	// height: altura do desenho; a largura segue a proporção do arquivo.
	import el from '#lib/assets/pyle-wordmark.svg';
	import pt from '#lib/assets/pyle-wordmark-pt.svg';
	let { height = '1em', lang = 'el' }: { height?: string; lang?: 'el' | 'pt' } = $props();
	// proporções = viewBox de cada arquivo (Πύλη 272.37 × 141.8; PYLE 270.19 × 126.47)
	const W = { el: { src: el, ratio: 272.37 / 141.8, label: 'Πύλη' }, pt: { src: pt, ratio: 270.19 / 126.47, label: 'Pyle' } };
	let w = $derived(W[lang]);
</script>

<span class="wm" role="img" aria-label={w.label} lang={lang} style:--h={height} style:--src={`url("${w.src}")`} style:aspect-ratio={w.ratio}></span>

<style>
	.wm {
		display: inline-block;
		height: var(--h);
		background: currentColor;
		-webkit-mask: var(--src) center / contain no-repeat;
		mask: var(--src) center / contain no-repeat;
		flex: none;
	}
</style>
