// Texto em markdown → pedaços que a página desenha com elementos próprios. Nada vira HTML: o que não for
// reconhecido aparece como texto.
export type Inline = { t: 'text'; v: string } | { t: 'b'; v: Inline[] } | { t: 'i'; v: Inline[] } | { t: 's'; v: Inline[] } | { t: 'mark'; v: Inline[] } | { t: 'code'; v: Inline[] } | { t: 'a'; href: string; v: Inline[] };
export type ListItem = { text: string; depth: number; done: boolean | null };
export type Block =
	| { t: 'h'; level: number; text: string }
	| { t: 'p'; text: string }
	| { t: 'quote'; text: string }
	| { t: 'code'; text: string }
	| { t: 'ul'; items: ListItem[] }
	| { t: 'ol'; items: ListItem[] }
	| { t: 'hr' };

const LIST = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/;

export function blocks(md: string): Block[] {
	const out: Block[] = [];
	const lines = md.replace(/\r/g, '').split('\n');
	const last = () => out.at(-1);
	let gap = true; // houve linha em branco (ou começo): o próximo texto abre um parágrafo
	for (let i = 0; i < lines.length; i++) {
		const l = lines[i];
		if (!l.trim()) {
			gap = true;
			continue;
		}
		const h = /^(#{1,6})\s+(.*?)\s*#*$/.exec(l);
		const li = LIST.exec(l);
		const prev = last();
		if (/^\s*```/.test(l)) {
			const body: string[] = [];
			while (++i < lines.length && !/^\s*```/.test(lines[i])) body.push(lines[i]);
			out.push({ t: 'code', text: body.join('\n') });
		} else if (h) out.push({ t: 'h', level: h[1].length, text: h[2] });
		else if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(l)) out.push({ t: 'hr' });
		else if (li) {
			const t = /\d/.test(li[2]) ? 'ol' : 'ul';
			const box = /^\[([ xX])\]\s+(.*)$/.exec(li[3]);
			const item: ListItem = { text: box ? box[2] : li[3], depth: Math.min(3, Math.floor(li[1].replace(/\t/g, '  ').length / 2)), done: box ? box[1] !== ' ' : null };
			// item recuado continua a lista de cima, mesmo que seja de outro tipo
			if (prev && (prev.t === 'ul' || prev.t === 'ol') && (prev.t === t || item.depth > 0)) prev.items.push(item);
			else out.push({ t, items: [item] });
		} else if (/^\s*>/.test(l)) {
			const text = l.replace(/^\s*>\s?/, '');
			if (prev?.t === 'quote' && !gap) prev.text += `\n${text}`;
			else out.push({ t: 'quote', text });
		} else if (prev?.t === 'p' && !gap) prev.text += `\n${l.trim()}`;
		else if (prev && (prev.t === 'ul' || prev.t === 'ol') && !gap) prev.items.at(-1)!.text += `\n${l.trim()}`;
		else out.push({ t: 'p', text: l.trim() });
		gap = false;
	}
	return out;
}

// na ordem em que valem; sublinhado só conta nas bordas de palavra (snake_case fica como está)
const RULES: [Exclude<Inline['t'], 'text'>, RegExp][] = [
	['code', /`([^`]+)`/],
	['a', /\[([^\]]+)\]\((https?:\/\/[^\s)]+|mailto:[^\s)]+)\)/],
	['b', /\*\*(?=\S)([\s\S]*?\S\*?)\*\*(?!\*)/],
	['b', /(?<![\w\\])__(?=\S)([\s\S]*?\S)__(?!\w)/],
	['mark', /==(?=\S)([\s\S]*?\S)==/],
	['s', /~~(?=\S)([\s\S]*?\S)~~/],
	['i', /(?<![*\\])\*(?=[^\s*])([\s\S]*?[^\s\\])\*(?!\*)/],
	['i', /(?<![\w\\])_(?=[^\s_])([\s\S]*?\S)_(?!\w)/]
];
const plain = (v: string): Inline => ({ t: 'text', v: v.replace(/\\([\\`*_{}[\]()#+\-.!>~=|<])/g, '$1') });

export function inline(s: string): Inline[] {
	let best: { at: number; len: number; node: Inline } | null = null;
	for (const [t, re] of RULES) {
		const m = re.exec(s);
		if (!m || (best && m.index >= best.at)) continue;
		const node: Inline =
			t === 'code' ? { t, v: [{ t: 'text', v: m[1] }] } : t === 'a' ? { t, href: m[2], v: inline(m[1]) } : { t, v: inline(m[1]) };
		best = { at: m.index, len: m[0].length, node };
	}
	if (!best) return s ? [plain(s)] : [];
	return [...(best.at ? [plain(s.slice(0, best.at))] : []), best.node, ...inline(s.slice(best.at + best.len))];
}
