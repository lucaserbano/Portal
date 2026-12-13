/**
 * Reduz a imagem para no máximo `max` px no lado maior (JPEG), para as capas não gastarem
 * o espaço gratuito do R2. GIFs e imagens que o navegador não abre seguem como estão.
 */
export async function shrink(file: File, max = 1080): Promise<File> {
	if (file.type === 'image/gif') return file;
	try {
		const bmp = await createImageBitmap(file);
		const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
		if (k === 1 && file.size < 600 * 1024) return file;
		const cv = document.createElement('canvas');
		cv.width = Math.round(bmp.width * k);
		cv.height = Math.round(bmp.height * k);
		cv.getContext('2d')!.drawImage(bmp, 0, 0, cv.width, cv.height);
		const blob = await new Promise<Blob | null>((r) => cv.toBlob(r, 'image/jpeg', 0.86));
		if (!blob || blob.size >= file.size) return file;
		return new File([blob], (file.name || 'imagem').replace(/\.\w+$/, '') + '.jpg', { type: 'image/jpeg' });
	} catch {
		return file;
	}
}

/** Abre o seletor de arquivos e devolve a imagem escolhida (ou null) */
export function pickImage(): Promise<File | null> {
	return new Promise((resolve) => {
		const input = document.createElement('input');
		input.type = 'file';
		input.accept = 'image/*';
		input.onchange = () => resolve(input.files?.[0] ?? null);
		input.addEventListener('cancel', () => resolve(null));
		input.click();
	});
}
