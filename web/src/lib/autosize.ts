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
	// a largura também muda quando o painel abre ou o layout se ajusta; refaz só nesses casos
	let width = el.clientWidth;
	const ro =
		typeof ResizeObserver !== 'undefined'
			? new ResizeObserver(() => {
					if (el.clientWidth !== width) {
						width = el.clientWidth;
						fit();
					}
				})
			: null;
	ro?.observe(el);
	return {
		destroy: () => {
			removeEventListener('resize', fit);
			ro?.disconnect();
		}
	};
}
