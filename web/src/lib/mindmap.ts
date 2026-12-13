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

type Nested = { text?: string; title?: string; name?: string; topic?: string; label?: string; children?: Nested[]; filhos?: Nested[]; comment?: string; comentario?: string; note?: string; id?: string };

/**
 * .json → mapa. Aceita:
 *  - o formato do πύλη ({ title, nodes, comments, links });
 *  - o formato "mindmapflow" de outros apps ({ format, doc: { title, root, links } });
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
	// a árvore pode estar dentro de "doc", "data" ou "map" (formatos de outros apps)
	const box = j?.doc ?? j?.data ?? j?.map ?? j;
	const roots: Nested[] = Array.isArray(box) ? box : box?.root ? (Array.isArray(box.root) ? box.root : [box.root]) : box ? [box] : [];
	const label = (n: Nested) => String(n.text ?? n.topic ?? n.name ?? n.label ?? n.title ?? '').trim();
	const d: MapData = { v: 1, nodes: [], comments: [], links: [] };
	const ids = new Map<string, string>(); // id do arquivo → id novo (para as ligações)
	let y = 0;
	const add = (n: Nested, parent: string | null, order: number) => {
		const id = uid();
		if (n.id) ids.set(String(n.id), id);
		const node: MNode = { id, text: label(n), parent, order };
		if (!parent) (node.x = 0), (node.y = y), (y += 600);
		d.nodes.push(node);
		const cm = n.comment ?? n.comentario ?? n.note;
		if (cm) d.comments.push({ id: uid('c'), text: String(cm), node: id, x: 0, y: 0 });
		(n.children ?? n.filhos ?? []).forEach((k, i) => add(k, id, i + 1));
	};
	roots.forEach((r, i) => add(r, null, i + 1));
	if (!d.nodes.length || d.nodes.every((n) => !n.text)) throw new Error('Não encontrei caixas nesse arquivo.');
	for (const l of Array.isArray(box?.links) ? box.links : []) {
		const a = ids.get(String(l.from ?? l.source ?? l.a ?? ''));
		const b = ids.get(String(l.to ?? l.target ?? l.b ?? ''));
		if (a && b && a !== b) d.links.push({ id: uid('l'), from: a, to: b });
	}
	const title = String(box?.title ?? j?.title ?? label(roots[0]) ?? '').trim() || 'Mapa importado';
	return { title, data: d };
}

/**
 * Junta o mapa "add" dentro de "base". Caixas com o mesmo texto no mesmo lugar viram uma só
 * (ex.: duas raízes "Jornadas"); o resto entra como ramos novos. Comentários e setas vêm junto.
 */
export function mergeMaps(base: MapData, add: MapData): MapData {
	const out: MapData = JSON.parse(JSON.stringify(base));
	const norm = (t: string) => t.trim().toLowerCase().replace(/\s+/g, ' ');
	const map = new Map<string, string>(); // id em "add" → id em "out"
	const kidsOut = (pid: string | null) => out.nodes.filter((n) => n.parent === pid).sort((a, b) => a.order - b.order);
	const kidsAdd = (pid: string | null) => add.nodes.filter((n) => n.parent === pid).sort((a, b) => a.order - b.order);
	const place = (n: MNode, parent: string) => {
		const same = kidsOut(parent).find((k) => norm(k.text) === norm(n.text) && n.text.trim());
		let id = same?.id;
		if (!id) {
			id = uid();
			out.nodes.push({ id, text: n.text, parent, order: (kidsOut(parent).at(-1)?.order ?? 0) + 1 });
		}
		map.set(n.id, id);
		for (const k of kidsAdd(n.id)) place(k, id);
	};
	const roots = kidsOut(null);
	let bottom = Math.max(0, ...roots.map((r) => r.y ?? 0));
	for (const r of kidsAdd(null)) {
		const same = roots.find((b) => norm(b.text) === norm(r.text));
		if (same) {
			map.set(r.id, same.id);
			for (const k of kidsAdd(r.id)) place(k, same.id);
		} else if (roots.length === 1) place(r, roots[0].id); // vira um ramo do mapa aberto
		else {
			const id = uid();
			bottom += 600;
			out.nodes.push({ id, text: r.text, parent: null, order: roots.length + 1, x: roots[0]?.x ?? 0, y: bottom });
			map.set(r.id, id);
			for (const k of kidsAdd(r.id)) place(k, id);
		}
	}
	for (const c of add.comments) out.comments.push({ ...c, id: uid('c'), node: c.node ? (map.get(c.node) ?? null) : null });
	for (const l of add.links) {
		const a = map.get(l.from);
		const b = map.get(l.to);
		if (a && b && a !== b && !out.links.some((x) => x.from === a && x.to === b)) out.links.push({ id: uid('l'), from: a, to: b });
	}
	return out;
}
