/** Conta as páginas de um PDF no navegador. Devolve 0 se não der para saber. */
export async function pdfPages(f: Blob): Promise<number> {
	const bytes = new Uint8Array(await f.arrayBuffer());
	const text = new TextDecoder('latin1').decode(bytes);
	const count = (s: string) => (s.match(/\/Type\s*\/Page(?![a-zA-Z])/g) ?? []).length;
	let n = count(text);
	// PDFs mais novos guardam as páginas dentro de blocos compactados
	for (const m of text.matchAll(/\/Type\s*\/ObjStm[^]{0,300}?stream\r?\n/g)) {
		const start = m.index + m[0].length;
		const end = text.indexOf('endstream', start);
		if (end < 0) continue;
		// o fim do bloco pode ter uma quebra de linha a mais, que o descompactador recusa: usa o que já saiu
		const reader = new Blob([bytes.subarray(start, end)]).stream().pipeThrough(new DecompressionStream('deflate')).getReader();
		let out = '';
		try {
			for (let r = await reader.read(); !r.done; r = await reader.read()) out += new TextDecoder('latin1').decode(r.value);
		} catch {
			/* sobra no fim do bloco */
		}
		n += count(out);
	}
	return n;
}
