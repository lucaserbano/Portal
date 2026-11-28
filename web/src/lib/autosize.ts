// Campo de texto que cresce com o conteúdo: títulos editáveis quebram linha em vez de cortar no celular
export function autosize(el: HTMLTextAreaElement) {
	const fit = () => {
		el.style.height = 'auto';
		el.style.height = el.scrollHeight + 'px';
	};
	fit();
	document.fonts?.ready.then(fit);
	el.addEventListener('input', fit);
	addEventListener('resize', fit);
	return { destroy: () => removeEventListener('resize', fit) };
}
