// Shift + roda do mouse rola para o lado (no Mac/Windows nem todo navegador faz isso sozinho)
export function hscroll(el: HTMLElement) {
	function onWheel(e: WheelEvent) {
		if (!e.shiftKey || e.deltaX !== 0 || e.deltaY === 0) return;
		if (el.scrollWidth <= el.clientWidth) return;
		e.preventDefault();
		el.scrollLeft += e.deltaY;
	}
	el.addEventListener('wheel', onWheel, { passive: false });
	return { destroy: () => el.removeEventListener('wheel', onWheel) };
}

/** Barra de abas que rola: a aba escolhida fica sempre à vista */
export function keepInView(el: HTMLElement, on: boolean) {
	const show = (v: boolean) => {
		const box = el.parentElement;
		if (v && box) box.scrollTo({ left: el.offsetLeft - box.offsetLeft - (box.clientWidth - el.clientWidth) / 2 });
	};
	show(on);
	return { update: show };
}
