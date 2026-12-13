// Mapa mental: formato, exportação (.md / .json) e importação (.json)
export type MNode = { id: string; text: string; parent: string | null; order: number; x?: number; y?: number };
export type MComment = { id: string; text: string; node: string | null; x: number; y: number };
export type MLink = { id: string; from: string; to: string };
export type MapData = { v: 1; nodes: MNode[]; comments: MComment[]; links: MLink[] };

export const uid = (p = 'n') => `${p}_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;

export function childrenOf(d: MapData, id: string | null) {
	return d.nodes.filter((n) => n.parent === id).sort((a, b) => a.order - b.order);
}

/** Mapa → markdown: lista indentada, comentários como citação e as ligações no fim */
export function toMarkdown(title: string, d: MapData) {
	const text = (n: MNode) => n.text.trim().replace(/\n+/g, ' ') || '(sem texto)';
	let md = `# ${title}\n\n`;
	const walk = (n: MNode, depth: number) => {
		const pad = '  '.repeat(depth);
		md += `${pad}- ${text(n)}\n`;
		for (const c of d.comments.filter((c) => c.node === n.id)) md += `${pad}  > ${c.text.trim().replace(/\n+/g, ' ')}\n`;
		for (const k of childrenOf(d, n.id)) walk(k, depth + 1);
	};
	for (const r of childrenOf(d, null)) walk(r, 0);
	const loose = d.comments.filter((c) => !c.node && c.text.trim());
	if (loose.length) md += `\n## Comentários soltos\n\n` + loose.map((c) => `> ${c.text.trim().replace(/\n+/g, ' ')}`).join('\n\n') + '\n';
	if (d.links.length) {
		const t = new Map(d.nodes.map((n) => [n.id, text(n)]));
		md += `\n## Ligações\n\n` + d.links.map((l) => `- ${t.get(l.from)} → ${t.get(l.to)}`).join('\n') + '\n';
	}
	return md;
}

export const toJSON = (title: string, d: MapData) => JSON.stringify({ title, ...d }, null, 2);

type Nested = { text?: string; title?: string; name?: string; topic?: string; label?: string; children?: Nested[]; filhos?: Nested[]; comment?: string; comentario?: string };

/**
 * .json → mapa. Aceita:
 *  - o formato do πύλη ({ title, nodes, comments, links });
 *  - uma árvore simples ({ text, children: [...] }, também "filhos", "topic", "name"), ou uma lista delas.
 */
export function fromJSON(raw: string): { title: string; data: MapData } {
	let j: any;
	try {
		j = JSON.parse(raw);
	} catch {
		throw new Error('O arquivo não é um JSON válido.');
	}
	if (j && Array.isArray(j.nodes)) {
		const title = String(j.title ?? '').trim() || 'Mapa importado';
		return { title, data: { v: 1, nodes: j.nodes, comments: j.comments ?? [], links: j.links ?? [] } };
	}
	const roots: Nested[] = Array.isArray(j) ? j : j?.root ? [j.root] : j ? [j] : [];
	if (!roots.length) throw new Error('Nada para importar nesse arquivo.');
	const label = (n: Nested) => String(n.text ?? n.topic ?? n.name ?? n.label ?? n.title ?? '').trim();
	const d: MapData = { v: 1, nodes: [], comments: [], links: [] };
	let y = 0;
	const add = (n: Nested, parent: string | null, order: number, depth: number) => {
		const id = uid();
		const node: MNode = { id, text: label(n), parent, order };
		if (!parent) (node.x = 0), (node.y = y), (y += 400);
		d.nodes.push(node);
		const cm = n.comment ?? n.comentario;
		if (cm) d.comments.push({ id: uid('c'), text: String(cm), node: id, x: 0, y: 0 });
		(n.children ?? n.filhos ?? []).forEach((k, i) => add(k, id, i + 1, depth + 1));
	};
	roots.forEach((r, i) => add(r, null, i + 1, 0));
	if (!d.nodes.length) throw new Error('Nada para importar nesse arquivo.');
	const title = String(j?.title && Array.isArray(j?.children) ? label(j) : (j?.mapa ?? j?.title ?? label(roots[0]))).trim() || 'Mapa importado';
	return { title, data: d };
}
