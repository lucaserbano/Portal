// Exportação de quadros e tarefas: .md, .csv, .xlsx, .docx, .pdf
// As bibliotecas pesadas (xlsx, docx, pdf) só são baixadas quando usadas.
import { PRIORITY_LABEL, fmtLong } from './model.ts';

export type ExTask = {
	id: string;
	title: string;
	list: string | null;
	description_md: string;
	priority: 'bom' | 'preocupante' | 'critico' | null;
	start_at: number | null;
	due_at: number | null;
	done_at: number | null;
	created_at: number;
	labels: string[];
	members: string[];
	checklist: { text: string; weight: number | null; done: number; person: string | null }[];
	progress: { done: number; total: number; pct: number } | null;
	attachments: { kind: 'link' | 'file'; name: string; url: string | null }[];
};

export const FIELDS = [
	{ key: 'list', label: 'card' },
	{ key: 'priority', label: 'prioridade' },
	{ key: 'start', label: 'início' },
	{ key: 'due', label: 'prazo' },
	{ key: 'done', label: 'concluída' },
	{ key: 'labels', label: 'labels' },
	{ key: 'members', label: 'membros' },
	{ key: 'description', label: 'descrição' },
	{ key: 'checklist', label: 'checklist' },
	{ key: 'progress', label: 'progresso' },
	{ key: 'attachments', label: 'anexos' }
] as const;
export type FieldKey = (typeof FIELDS)[number]['key'];

/** markdown → texto simples (para csv, xlsx, docx e pdf) */
export function plain(md: string) {
	return md
		.replace(/\\([\[\]*_#>`~-])/g, '$1') // escapes do markdown (\[imagem 1\] → [imagem 1])
		.replace(/\[([^\]]+)\]\((?:person|task):[^)]+\)/g, '$1')
		.replace(/\[([^\]]+)\]\((https?:[^)]+)\)/g, '$1 ($2)')
		.replace(/<\/?(u|mark)[^>]*>/g, '')
		.replace(/==([^=]+)==/g, '$1')
		.replace(/\*\*([^*]+)\*\*/g, '$1')
		.replace(/(^|[^*])\*([^*\n]+)\*/g, '$1$2')
		.replace(/~~([^~]+)~~/g, '$1')
		.replace(/^```\w*\n?|```$/gm, '')
		.replace(/^\s*[-*] /gm, '• ')
		.replace(/^> ?/gm, '│ ')
		.trim();
}

const prio = (p: ExTask['priority']) => (p ? PRIORITY_LABEL[p] : '');
const checkLine = (c: ExTask['checklist'][number]) =>
	`${c.text}${c.weight === 2 || c.weight === 3 ? ` (×${c.weight})` : ''}${c.person ? ` — ${c.person}` : ''}`;

/** Linhas de metadados na ordem escolhida */
function meta(t: ExTask, f: Set<FieldKey>) {
	const out: [string, string][] = [];
	if (f.has('list') && t.list) out.push(['card', t.list]);
	if (f.has('priority') && t.priority) out.push(['prioridade', prio(t.priority)]);
	if (f.has('start') && t.start_at) out.push(['início', fmtLong(t.start_at)]);
	if (f.has('due') && t.due_at) out.push(['prazo', fmtLong(t.due_at)]);
	if (f.has('done') && t.done_at) out.push(['concluída', fmtLong(t.done_at)]);
	if (f.has('labels') && t.labels.length) out.push(['labels', t.labels.join(', ')]);
	if (f.has('members') && t.members.length) out.push(['membros', t.members.join(', ')]);
	if (f.has('progress') && t.progress) out.push(['progresso', `${t.progress.pct}% (${t.progress.done}/${t.progress.total})`]);
	return out;
}

// ---------- .md (compatível com a importação) ----------
export function toMarkdown(title: string, groups: { name: string; tasks: ExTask[] }[], f: Set<FieldKey>) {
	let md = `# ${title}\n\n`;
	for (const g of groups) {
		md += `## ${g.name}\n\n`;
		for (const t of g.tasks) {
			md += `### ${t.done_at ? '[x]' : '[ ]'} ${t.title}\n\n`;
			const m = meta(t, new Set([...f].filter((k) => k !== 'list')));
			if (m.length) md += `_${m.map(([k, v]) => `${k}: ${v}`).join('; ')}_\n\n`;
			if (f.has('description') && t.description_md.trim()) md += `${t.description_md.trim()}\n\n`;
			if (f.has('checklist') && t.checklist.length) md += t.checklist.map((c) => `- [${c.done ? 'x' : ' '}] ${checkLine(c)}`).join('\n') + '\n\n';
			if (f.has('attachments') && t.attachments.length)
				md += 'Anexos:\n' + t.attachments.map((a) => (a.url ? `- [${a.name}](${a.url})` : `- ${a.name}`)).join('\n') + '\n\n';
		}
	}
	return md;
}

// ---------- tabela (csv / xlsx) ----------
function table(tasks: ExTask[], f: Set<FieldKey>) {
	const cols: { h: string; v: (t: ExTask) => string | number | Date | null }[] = [{ h: 'tarefa', v: (t) => t.title }];
	if (f.has('list')) cols.push({ h: 'card', v: (t) => t.list ?? '' });
	if (f.has('priority')) cols.push({ h: 'prioridade', v: (t) => prio(t.priority) });
	if (f.has('start')) cols.push({ h: 'início', v: (t) => (t.start_at ? new Date(t.start_at * 1000) : null) });
	if (f.has('due')) cols.push({ h: 'prazo', v: (t) => (t.due_at ? new Date(t.due_at * 1000) : null) });
	if (f.has('done')) cols.push({ h: 'concluída', v: (t) => (t.done_at ? new Date(t.done_at * 1000) : null) });
	if (f.has('labels')) cols.push({ h: 'labels', v: (t) => t.labels.join(', ') });
	if (f.has('members')) cols.push({ h: 'membros', v: (t) => t.members.join(', ') });
	if (f.has('progress')) cols.push({ h: 'progresso %', v: (t) => (t.progress ? t.progress.pct : null) });
	if (f.has('checklist')) cols.push({ h: 'checklist', v: (t) => t.checklist.map((c) => `${c.done ? '[x]' : '[ ]'} ${checkLine(c)}`).join('\n') });
	if (f.has('description')) cols.push({ h: 'descrição', v: (t) => plain(t.description_md) });
	if (f.has('attachments')) cols.push({ h: 'anexos', v: (t) => t.attachments.map((a) => a.url ?? a.name).join('\n') });
	return cols;
}

export function toCSV(tasks: ExTask[], f: Set<FieldKey>) {
	const cols = table(tasks, f);
	const cell = (v: string | number | Date | null) => {
		const s = v instanceof Date ? fmtLong(v.getTime() / 1000) : v == null ? '' : String(v);
		return /[;"\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
	};
	const rows = [cols.map((c) => c.h), ...tasks.map((t) => cols.map((c) => c.v(t)))];
	// ; e BOM: o Excel em português abre direto, com acentos
	return '﻿' + rows.map((r) => r.map(cell).join(';')).join('\r\n');
}

export async function toXLSX(tasks: ExTask[], f: Set<FieldKey>) {
	const { default: writeExcelFile } = await import('write-excel-file/browser');
	const cols = table(tasks, f);
	const head = cols.map((c) => ({ value: c.h, fontWeight: 'bold' as const }));
	const body = tasks.map((t) =>
		cols.map((c) => {
			const v = c.v(t);
			if (v instanceof Date) return { value: v, type: Date, format: 'dd/mm/yyyy hh:mm' };
			if (typeof v === 'number') return { value: v, type: Number };
			return { value: v ?? '', type: String, wrap: true };
		})
	);
	// eslint-disable-next-line @typescript-eslint/no-explicit-any
	return writeExcelFile([head, ...body] as any).toBlob();
}

/** Uma linha da descrição em markdown → marcador (lista/citação), texto e se é título */
function mdLine(raw: string) {
	const line = raw.trimEnd();
	if (!line.trim() || /^\s*```/.test(line)) return { kind: 'blank' as const, prefix: '', md: '', heading: false };
	if (/^\s*(?:(?:-\s*){3,}|(?:\*\s*){3,}|(?:_\s*){3,})$/.test(line)) return { kind: 'rule' as const, prefix: '', md: '', heading: false };
	const h = /^#{1,6}\s+(.+)$/.exec(line.trim());
	if (h) return { kind: 'text' as const, prefix: '', md: h[1], heading: true };
	const li = /^(\s*)(?:[-*+]|(\d+[.)]))\s+(?:\[([ xX])\]\s+)?(.*)$/.exec(line);
	if (li) {
		const mark = li[3] ? (li[3] === ' ' ? '[  ]' : '[x]') : li[2] ?? '•';
		return { kind: 'text' as const, prefix: ' '.repeat(Math.min(li[1].length, 8)) + mark + '  ', md: li[4], heading: false };
	}
	const q = /^>\s?(.*)$/.exec(line.trim());
	if (q) return { kind: 'text' as const, prefix: '| ', md: q[1], heading: false };
	return { kind: 'text' as const, prefix: '', md: line, heading: false };
}

// ---------- .docx ----------
export async function toDOCX(title: string, groups: { name: string; tasks: ExTask[] }[], f: Set<FieldKey>) {
	const d = await import('docx');
	const P = (text: string, opts: Record<string, unknown> = {}) => new d.Paragraph({ children: [new d.TextRun({ text, ...opts })] });
	const children: InstanceType<typeof d.Paragraph>[] = [new d.Paragraph({ text: title, heading: d.HeadingLevel.TITLE })];
	for (const g of groups) {
		children.push(new d.Paragraph({ text: g.name, heading: d.HeadingLevel.HEADING_1 }));
		for (const t of g.tasks) {
			children.push(new d.Paragraph({ text: (t.done_at ? '✓ ' : '') + t.title, heading: d.HeadingLevel.HEADING_2 }));
			for (const [k, v] of meta(t, new Set([...f].filter((x) => x !== 'list')))) {
				children.push(new d.Paragraph({ children: [new d.TextRun({ text: `${k}: `, color: '808080' }), new d.TextRun(v)] }));
			}
			if (f.has('description') && t.description_md.trim()) {
				// negrito e marca-texto (com a cor do portal) continuam no Word
				for (const raw of t.description_md.trim().replace(/\r/g, '').split('\n')) {
					const l = mdLine(raw);
					if (l.kind === 'rule') continue;
					const rs = richRuns(l.md, l.heading);
					children.push(
						new d.Paragraph({
							children: [
								...(l.prefix ? [new d.TextRun(l.prefix)] : []),
								...rs.map(
									(r) =>
										new d.TextRun({
											text: r.t,
											bold: r.bold,
											color: r.red ? 'FF0006' : undefined,
											shading: r.bg ? { type: d.ShadingType.CLEAR, color: 'auto', fill: r.bg.slice(1).toUpperCase() } : undefined
										})
								)
							]
						})
					);
				}
			}
			if (f.has('checklist') && t.checklist.length) {
				for (const c of t.checklist) children.push(P(`${c.done ? '☑' : '☐'} ${checkLine(c)}`));
			}
			if (f.has('attachments') && t.attachments.length) {
				for (const a of t.attachments) children.push(P(`↗ ${a.name}${a.url ? ` — ${a.url}` : ''}`, { color: '555555' }));
			}
		}
	}
	const doc = new d.Document({
		styles: { default: { document: { run: { font: 'Helvetica', size: 22 } } } },
		sections: [{ children }]
	});
	return d.Packer.toBlob(doc);
}

// ---------- .pdf ----------
// Fonte padrão do PDF (Helvetica) só tem caracteres latinos: troca o que não cabe.
const pdfSafe = (s: string) =>
	s
		.replace(/πύλη/g, 'pyle')
		.replace(/›/g, '>')
		.replace(/[“”]/g, '"')
		.replace(/[‘’]/g, "'")
		.replace(/[–—]/g, '-')
		.replace(/│/g, '|')
		.replace(/…/g, '...')
		.replace(/[^\x00-\xFF•]/g, '');

export async function toPDF(title: string, subtitle: string, groups: { name: string; tasks: ExTask[] }[], f: Set<FieldKey>) {
	const { jsPDF } = await import('jspdf');
	const doc = new jsPDF({ unit: 'pt', format: 'a4' });
	const W = doc.internal.pageSize.getWidth();
	const H = doc.internal.pageSize.getHeight();
	const M = 48;
	const maxW = W - M * 2;
	let y = M;

	const need = (h: number) => {
		if (y + h > H - M) {
			doc.addPage();
			y = M;
		}
	};
	const text = (s: string, size: number, opts: { color?: [number, number, number]; bold?: boolean; indent?: number; gap?: number } = {}) => {
		doc.setFont('helvetica', opts.bold ? 'bold' : 'normal');
		doc.setFontSize(size);
		doc.setTextColor(...(opts.color ?? [0, 0, 0]));
		const lines = doc.splitTextToSize(pdfSafe(s), maxW - (opts.indent ?? 0)) as string[];
		for (const l of lines) {
			need(size * 1.35);
			doc.text(l, M + (opts.indent ?? 0), y + size);
			y += size * 1.35;
		}
		y += opts.gap ?? 0;
	};
	const desc = richWriter(doc, { M, maxW, size: 10, lead: 13.5, font: (b) => doc.setFont('helvetica', b ? 'bold' : 'normal') });
	const rule = (color: [number, number, number] = [0, 0, 0], w = 1) => {
		need(10);
		doc.setDrawColor(...color);
		doc.setLineWidth(w);
		doc.line(M, y, W - M, y);
		y += 10;
	};

	text(subtitle, 9, { color: [128, 128, 128], gap: 4 });
	text(title, 24, { gap: 6 });
	rule([255, 0, 111], 2);

	// PDF de uma tarefa só: o título já está no cabeçalho
	const single = groups.length === 1 && !groups[0].name && groups[0].tasks.length === 1;
	for (const g of groups) {
		if (groups.length > 1 || g.name) {
			y += 6;
			text(g.name, 14, { bold: true, gap: 2 });
			rule();
		}
		for (const t of g.tasks) {
			need(60);
			if (!single) text((t.done_at ? '[x] ' : '') + t.title, 13, { gap: 2 });
			else if (t.done_at) text('concluída', 9, { color: [255, 0, 111], gap: 2 });
			const m = meta(t, new Set([...f].filter((k) => k !== 'list')));
			if (m.length) text(m.map(([k, v]) => `${k}: ${v}`).join('      '), 8.5, { color: [128, 128, 128], gap: 4 });
			if (f.has('description') && t.description_md.trim()) {
				// negrito e marca-texto continuam no PDF
				for (const raw of t.description_md.trim().replace(/\r/g, '').split('\n')) {
					const l = mdLine(raw);
					if (l.kind !== 'text') {
						y += 6;
						continue;
					}
					doc.setFont('helvetica', 'normal');
					doc.setFontSize(10);
					const pre = l.prefix.trimStart();
					const ind = (l.prefix.length - pre.length) * 3;
					const hang = pre ? doc.getTextWidth(pdfSafe(pre)) : 0;
					y = desc([...(pre ? [{ t: pdfSafe(pre), bold: false, red: false }] : []), ...richRuns(l.md, l.heading, pdfSafe)], y, ind, hang);
				}
				y += 6;
			}
			if (f.has('checklist') && t.checklist.length) {
				for (const c of t.checklist) text(`${c.done ? '[x]' : '[  ]'}  ${checkLine(c)}`, 10, { indent: 8, color: c.done ? [128, 128, 128] : [0, 0, 0] });
				y += 6;
			}
			if (f.has('attachments') && t.attachments.length) {
				for (const a of t.attachments) text(`anexo: ${a.name}${a.url ? ` — ${a.url}` : ''}`, 9, { color: [85, 85, 85] });
				y += 4;
			}
			y += 6;
			doc.setDrawColor(220, 220, 220);
			doc.setLineWidth(0.5);
			need(8);
			doc.line(M, y, W - M, y);
			y += 12;
		}
	}

	const pages = doc.getNumberOfPages();
	for (let i = 1; i <= pages; i++) {
		doc.setPage(i);
		doc.setFont('helvetica', 'normal');
		doc.setFontSize(8);
		doc.setTextColor(128, 128, 128);
		doc.text(`${pdfSafe(title)}    ${i}/${pages}`, W - M, H - 24, { align: 'right' });
	}
	return doc.output('blob');
}

// ---------- PDF do roteiro (para o designer) ----------
export type ScriptPdf = {
	client: string;
	title: string;
	format: string;
	status: string;
	body_md: string;
	/** legenda + hashtags do post (vai depois do texto) */
	caption?: string;
	images: { url: string; caption: string }[];
};

/** Imagem (qualquer formato que o navegador abra) → JPEG para o PDF */
async function toJpeg(url: string, bg = '#fff') {
	const blob = await (await fetch(url)).blob();
	const bmp = await createImageBitmap(blob);
	const c = document.createElement('canvas');
	const scale = Math.min(1, 2000 / Math.max(bmp.width, bmp.height));
	c.width = Math.round(bmp.width * scale);
	c.height = Math.round(bmp.height * scale);
	const ctx = c.getContext('2d')!;
	ctx.fillStyle = bg; // PNG transparente: fundo da página
	ctx.fillRect(0, 0, c.width, c.height);
	ctx.drawImage(bmp, 0, 0, c.width, c.height);
	return { data: c.toDataURL('image/jpeg', 0.88), w: c.width, h: c.height };
}

// Commissioner, a fonte do πύλη, embutida no PDF (400 texto, 700 negrito, 900 título)
const FONT_URLS = {
	400: new URL('./assets/fonts/commissioner-400.ttf', import.meta.url).href,
	700: new URL('./assets/fonts/commissioner-700.ttf', import.meta.url).href,
	900: new URL('./assets/fonts/commissioner-900.ttf', import.meta.url).href
};
async function fontB64(url: string) {
	const bytes = new Uint8Array(await (await fetch(url)).arrayBuffer());
	let bin = '';
	for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
	return btoa(bin);
}

/** Commissioner 400/700 (família "Commissioner") e 900 ("CommissionerBlack") no PDF */
async function addFonts(doc: import('jspdf').jsPDF) {
	const [f400, f700, f900] = await Promise.all([FONT_URLS[400], FONT_URLS[700], FONT_URLS[900]].map(fontB64));
	doc.addFileToVFS('commissioner-400.ttf', f400);
	doc.addFont('commissioner-400.ttf', 'Commissioner', 'normal');
	doc.addFileToVFS('commissioner-700.ttf', f700);
	doc.addFont('commissioner-700.ttf', 'Commissioner', 'bold');
	doc.addFileToVFS('commissioner-900.ttf', f900);
	doc.addFont('commissioner-900.ttf', 'CommissionerBlack', 'normal');
}

// marca-texto: <mark data-color="#…">…</mark> ou ==…== (sem cor: o amarelo do portal)
const HL_OPEN = '\u0001', HL_MID = '\u0002', HL_CLOSE = '\u0003';
const HL_DEFAULT = '#fff0a6';

/** Markdown de uma linha → texto, mantendo **negrito** e o marca-texto (o resto da marcação sai) */
const inlineMd = (md: string) =>
	md
		.replace(/\\([\[\]*_#>`~-])/g, '$1')
		.replace(/\[([^\]]+)\]\((?:person|task):[^)]+\)/g, '$1')
		.replace(/\[([^\]]+)\]\((https?:[^)]+)\)/g, '$1 ($2)')
		.replace(/<mark data-color="(#[0-9a-fA-F]{6})">([\s\S]*?)<\/mark>/g, `${HL_OPEN}$1${HL_MID}$2${HL_CLOSE}`)
		.replace(/<mark[^>]*>([\s\S]*?)<\/mark>/g, `${HL_OPEN}${HL_DEFAULT}${HL_MID}$1${HL_CLOSE}`)
		.replace(/==(?!\s)([^=]*[^=\s])==/g, `${HL_OPEN}${HL_DEFAULT}${HL_MID}$1${HL_CLOSE}`)
		.replace(/<\/?u[^>]*>/g, '')
		.replace(/__([^_]+)__/g, '**$1**')
		.replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, '$1$2')
		.replace(/~~([^~]+)~~/g, '$1')
		.replace(/`([^`]+)`/g, '$1')
		// emojis e símbolos que a Commissioner não tem
		.replace(/[\u{1F000}-\u{1FFFF}\u{2600}-\u{27BF}\u{FE0F}\u{200D}]/gu, '');
/** só o texto, sem negrito nem marca-texto (título e legenda) */
const bare = (md: string) =>
	inlineMd(md)
		.replace(/\*\*/g, '')
		.replace(/\u0001#[0-9a-fA-F]{6}\u0002/g, '')
		.replace(/\u0003/g, '');

// ---------- texto com negrito, marca-texto e [imagem N] para o jsPDF ----------
type RichRun = { t: string; bold: boolean; red: boolean; bg?: string };
const PDF_RED: [number, number, number] = [255, 0, 6]; // o vermelho do símbolo (--accent)

/** Uma linha de markdown → trechos com estilo. `safe` limpa o texto para a fonte usada */
function richRuns(md: string, allBold = false, safe: (s: string) => string = (s) => s): RichRun[] {
	const out: RichRun[] = [];
	let bold = false;
	let bg: string | undefined;
	for (const p of inlineMd(md).split(/(\*\*|\u0001#[0-9a-fA-F]{6}\u0002|\u0003|\[imagem \d+\])/i)) {
		if (!p) continue;
		if (p === '**') bold = !bold;
		else if (p.startsWith(HL_OPEN)) bg = p.slice(1, 8);
		else if (p === HL_CLOSE) bg = undefined;
		else {
			const img = /^\[imagem (\d+)\]$/i.exec(p);
			if (img) out.push({ t: `[IMAGEM ${img[1]}]`, bold: true, red: true, bg });
			else out.push({ t: safe(p), bold: allBold || bold, red: false, bg });
		}
	}
	return out;
}

/** Parágrafo quebrado em linhas pela largura real de cada trecho; recebe e devolve o y */
function richWriter(
	doc: import('jspdf').jsPDF,
	o: { M: number; maxW: number; size: number; lead: number; font: (bold: boolean) => void; color?: [number, number, number] }
) {
	const H = doc.internal.pageSize.getHeight();
	const setRun = (r: RichRun) => {
		o.font(r.bold);
		doc.setFontSize(o.size);
		doc.setTextColor(...(r.red ? PDF_RED : (o.color ?? [0, 0, 0])));
	};
	return (rs: RichRun[], y: number, indent = 0, hang = 0) => {
		const width = o.maxW - indent;
		type Seg = RichRun & { w: number };
		const lines: Seg[][] = [[]];
		let used = 0;
		for (const r of rs) {
			setRun(r);
			for (const piece of r.t.split(/(\s+)/).filter(Boolean)) {
				const line = lines[lines.length - 1];
				const lim = width - (lines.length > 1 ? hang : 0);
				if (/^\s+$/.test(piece)) {
					if (line.length) {
						const sw = doc.getTextWidth(' ');
						line.push({ ...r, t: ' ', w: sw });
						used += sw;
					}
					continue;
				}
				if (used + doc.getTextWidth(piece) > lim && line.length) {
					while (line.length && line[line.length - 1].t === ' ') line.pop();
					lines.push([]);
					used = 0;
				}
				// palavra maior que a linha (link longo): corta por caractere
				let rest = piece;
				while (doc.getTextWidth(rest) > lim - used && rest.length > 1) {
					let n = rest.length - 1;
					while (n > 1 && doc.getTextWidth(rest.slice(0, n)) > lim - used) n--;
					lines[lines.length - 1].push({ ...r, t: rest.slice(0, n), w: doc.getTextWidth(rest.slice(0, n)) });
					lines.push([]);
					used = 0;
					rest = rest.slice(n);
				}
				const w = doc.getTextWidth(rest);
				lines[lines.length - 1].push({ ...r, t: rest, w });
				used += w;
			}
		}
		lines.forEach((line, i) => {
			if (y + o.lead > H - o.M) {
				doc.addPage();
				y = o.M;
			}
			let x = o.M + indent + (i > 0 ? hang : 0);
			for (const s of line) {
				if (s.bg) {
					// fundo do marca-texto atrás do trecho (os espaços entre palavras grifadas também)
					doc.setFillColor(s.bg);
					doc.rect(x, y + o.lead / 2 - o.size * 0.68, s.w, o.size * 1.36, 'F');
				}
				setRun(s);
				doc.text(s.t, x, y + o.size);
				x += s.w;
			}
			y += o.lead;
		});
		return y;
	};
}

export async function scriptToPDF(sc: ScriptPdf) {
	const { jsPDF } = await import('jspdf');
	const doc = new jsPDF({ unit: 'pt', format: 'a4' });
	await addFonts(doc);

	const W = doc.internal.pageSize.getWidth();
	const H = doc.internal.pageSize.getHeight();
	const M = 56;
	const maxW = W - M * 2;
	const RED = PDF_RED;
	const BLACK: [number, number, number] = [0, 0, 0];
	const GREY: [number, number, number] = [142, 133, 130]; // --grey
	const SIZE = 10.5; // um tamanho só para o texto todo
	const LEAD = SIZE * 1.5;
	let y = M;

	const need = (h: number) => {
		if (y + h > H - M) {
			doc.addPage();
			y = M;
		}
	};
	const rule = () => {
		need(24);
		y += 10;
		doc.setDrawColor(208, 202, 200);
		doc.setLineWidth(0.4);
		doc.line(M, y, W - M, y);
		y += 14;
	};

	const write = richWriter(doc, { M, maxW, size: SIZE, lead: LEAD, font: (b) => doc.setFont('Commissioner', b ? 'bold' : 'normal') });
	const para = (rs: RichRun[], indent = 0, hang = 0) => {
		y = write(rs, y, indent, hang);
	};
	const runs = (md: string, allBold = false) => richRuns(md, allBold);

	// ---- cabeçalho: título grande (Commissioner Black) à esquerda, símbolo vermelho à direita ----
	const T = 30;
	// símbolo do portal: a figura (90% do quadro) vai do alto das maiúsculas da 1ª linha à base da 2ª
	const S = (T * 0.7 + T * 1.02) / 0.9;
	const gap = 28;
	doc.setFont('CommissionerBlack', 'normal');
	doc.setFontSize(T);
	doc.setCharSpace(-0.01 * T);
	doc.setTextColor(...BLACK);
	const titleLines = doc.splitTextToSize(bare(sc.title), maxW - S - gap) as string[];
	const capTop = y; // alto das maiúsculas da 1ª linha alinhado ao topo do símbolo
	const capH = T * 0.7;
	titleLines.forEach((l, i) => doc.text(l, M, capTop + capH + i * T * 1.02));
	doc.setCharSpace(0);
	// símbolo: um A sem barra com a porta recortada na base (mesmo desenho do app, quadro de 100)
	const k = S / 100;
	const sx = W - M - S;
	const sy = capTop - 4 * k; // ponta do símbolo encosta no alto das maiúsculas
	doc.setFillColor(...RED);
	doc.lines(
		[[37, 0], [0, -38], [18, 0], [0, 38], [37, 0], [-46, -90]].map(([a, b]) => [a * k, b * k]),
		sx + 4 * k,
		sy + 94 * k,
		[1, 1],
		'F',
		true
	);
	y = Math.max(capTop + capH + (titleLines.length - 1) * T * 1.02, sy + 94 * k) + 22;
	rule();

	// ---- corpo: um tamanho só; linha toda em negrito (ou # título) fica em negrito; --- vira filete cinza ----
	let blank = false;
	for (const raw of sc.body_md.replace(/\r/g, '').split('\n')) {
		const line = raw.trimEnd();
		if (!line.trim()) {
			if (!blank) y += LEAD * 0.45;
			blank = true;
			continue;
		}
		blank = false;
		if (/^\s*(?:(?:-\s*){3,}|(?:\*\s*){3,}|(?:_\s*){3,})$/.test(line)) {
			rule();
			blank = true;
			continue;
		}
		const h = /^#{1,6}\s+(.+)$/.exec(line.trim()) ?? /^\*\*([^*]+)\*\*:?\s*$/.exec(line.trim());
		if (h) {
			y += LEAD * 0.35;
			need(LEAD * 3); // título de seção não fica sozinho no fim da página
			para(runs(h[1], true));
			continue;
		}
		const li = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/.exec(line);
		if (li) {
			const marker = /\d/.test(li[2]) ? li[2] : '•';
			const ind = Math.min(li[1].length, 8) * 4;
			doc.setFont('Commissioner', 'normal');
			doc.setFontSize(SIZE);
			const mw = doc.getTextWidth(marker + '  ');
			para([{ t: marker + '  ', bold: false, red: false }, ...runs(li[3])], ind, mw);
			continue;
		}
		para(runs(line.replace(/^>\s?/, '')));
	}

	// ---- legenda do post ----
	if (sc.caption?.trim()) {
		rule();
		need(LEAD * 3);
		para([{ t: 'Legenda', bold: true, red: false }]);
		for (const l of sc.caption.replace(/\r/g, '').split('\n')) {
			if (!l.trim()) y += LEAD * 0.45;
			else para([{ t: bare(l), bold: false, red: false }]);
		}
	}

	// ---- imagens numeradas, uma por página, inteiras ----
	for (const [i, im] of sc.images.entries()) {
		try {
			const j = await toJpeg(im.url);
			doc.addPage();
			y = M;
			para([
				{ t: `Imagem ${i + 1}`, bold: true, red: true },
				...(im.caption ? [{ t: `  ${bare(im.caption)}`, bold: false, red: false }] : [])
			]);
			y += 8;
			const boxH = H - y - M - 12;
			const r = Math.min(maxW / j.w, boxH / j.h);
			doc.addImage(j.data, 'JPEG', M + (maxW - j.w * r) / 2, y, j.w * r, j.h * r);
		} catch {
			para([{ t: `Imagem ${i + 1}: não foi possível incluir (formato não suportado neste navegador).`, bold: false, red: false }]);
		}
	}

	// ---- só a contagem de páginas ----
	const pages = doc.getNumberOfPages();
	for (let i = 1; i <= pages; i++) {
		doc.setPage(i);
		doc.setFont('Commissioner', 'normal');
		doc.setFontSize(8);
		doc.setTextColor(...GREY);
		doc.text(`${i}/${pages}`, W - M, H - 28, { align: 'right' });
	}
	return doc.output('blob');
}

// ---------- entregar o arquivo ----------
export const fileSlug = (s: string) =>
	s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\w]+/g, '-').replace(/^-|-$/g, '').toLowerCase() || 'export';

/** Compartilhar já com o arquivo pronto (chamar direto no clique) */
export function shareNow(file: File) {
	return navigator.share({ files: [file], title: file.name }).catch(() => {});
}

export async function deliver(blob: Blob, filename: string, share = false) {
	const file = new File([blob], filename, { type: blob.type });
	// compartilhar (WhatsApp etc.) só no celular; no computador, baixa o arquivo
	if (share && matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) {
		try {
			await navigator.share({ files: [file], title: filename });
			return 'shared';
		} catch (e) {
			if ((e as Error).name === 'AbortError') return 'cancelled';
			// iPhone: compartilhar precisa vir direto de um toque; quem chamou mostra um botão
			if ((e as Error).name === 'NotAllowedError') return 'gesture';
		}
	}
	const url = URL.createObjectURL(blob);
	const a = document.createElement('a');
	a.href = url;
	a.download = filename;
	document.body.appendChild(a);
	a.click();
	a.remove();
	setTimeout(() => URL.revokeObjectURL(url), 10000);
	return 'downloaded';
}

// ---------- importação de .md ----------
// "## Card" → card · "### [ ] Tarefa" (ou "- Tarefa" de 1º nível) → tarefa
// "- [x] item (20%)" logo abaixo de uma tarefa → checklist · resto → descrição
export function parseMarkdown(md: string) {
	type T = { title: string; description_md: string; done: boolean; checklist: { text: string; done: boolean; weight: number | null }[] };
	const lists: { name: string; tasks: T[] }[] = [];
	let list: { name: string; tasks: T[] } | null = null;
	let task: T | null = null;
	let inCode = false;
	const ensureList = () => {
		if (!list) lists.push((list = { name: 'Importados', tasks: [] }));
		return list;
	};
	for (const raw of md.replace(/\r/g, '').split('\n')) {
		const line = raw.trimEnd();
		if (/^```/.test(line.trim())) inCode = !inCode;
		if (!inCode) {
			let m: RegExpMatchArray | null;
			if (/^# /.test(line)) continue; // título do quadro
			if ((m = line.match(/^## +(.+)/))) {
				lists.push((list = { name: m[1].trim(), tasks: [] }));
				task = null;
				continue;
			}
			if ((m = line.match(/^### +(?:\[( |x|X)\] +)?(.+)/))) {
				ensureList().tasks.push((task = { title: m[2].trim(), description_md: '', done: m[1]?.toLowerCase() === 'x', checklist: [] }));
				continue;
			}
			if ((m = line.match(/^ {0,1}[-*] +\[( |x|X)\] +(.+?)(?: \(×([23])\))?(?: — .+)?$/)) && task) {
				task.checklist.push({ text: m[2].trim(), done: m[1].toLowerCase() === 'x', weight: m[3] ? Number(m[3]) : null });
				continue;
			}
			if ((m = line.match(/^[-*] +(?!\[)(.+)/)) && !task) {
				ensureList().tasks.push({ title: m[1].trim(), description_md: '', done: false, checklist: [] });
				continue;
			}
			if (/^_.+_$/.test(line.trim()) && task && !task.description_md) continue; // linha de metadados da exportação
			if (/^Anexos:$/.test(line.trim())) continue;
		}
		if (task) task.description_md += line + '\n';
	}
	for (const l of lists) for (const t of l.tasks) t.description_md = t.description_md.trim();
	return lists.filter((l) => l.tasks.length || l.name !== 'Importados');
}

// ---------- relatório do cliente (métricas da Meta + posts + tarefas), com a marca do cliente ----------
export async function reportToPDF(r: import('#lib/metrics.ts').Report) {
	const M = await import('#lib/metrics.ts');
	const { jsPDF } = await import('jspdf');
	const doc = new jsPDF({ unit: 'pt', format: 'a4' });
	await addFonts(doc);
	type RGB = [number, number, number];
	const rgb = (hex: string | null | undefined, fb: RGB): RGB => {
		let h = (hex ?? '').replace('#', '');
		if (h.length === 3) h = [...h].map((c) => c + c).join('');
		return /^[0-9a-f]{6}$/i.test(h) ? [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)) as RGB : fb;
	};
	const TEXT = rgb(r.brand?.text, [0, 0, 0]);
	const BG = rgb(r.brand?.bg, [255, 255, 255]);
	const ACC = rgb(r.brand?.accent, PDF_RED);
	const mix = (a: RGB, b: RGB, t: number) => a.map((v, i) => Math.round(v + (b[i] - v) * t)) as RGB;
	const GREY = mix(TEXT, BG, 0.45);
	const LINE = mix(TEXT, BG, 0.82);
	const bgHex = '#' + BG.map((v) => v.toString(16).padStart(2, '0')).join('');

	const W = doc.internal.pageSize.getWidth();
	const H = doc.internal.pageSize.getHeight();
	const Mg = 48;
	const maxW = W - Mg * 2;
	let y = Mg;
	const paint = () => {
		if (r.brand?.bg) {
			doc.setFillColor(...BG);
			doc.rect(0, 0, W, H, 'F');
		}
	};
	paint();
	const newPage = () => {
		doc.addPage();
		paint();
		y = Mg;
	};
	const need = (h: number) => y + h > H - Mg && newPage();
	const font = (w: 400 | 700 | 900, size: number, color: RGB = TEXT) => {
		if (w === 900) doc.setFont('CommissionerBlack', 'normal');
		else doc.setFont('Commissioner', w === 700 ? 'bold' : 'normal');
		doc.setFontSize(size);
		doc.setTextColor(...color);
	};
	const clean = (s: string) => bare(s).replace(/\s+/g, ' ').trim();
	const rule = (color: RGB = LINE, w = 0.5) => {
		doc.setDrawColor(...color);
		doc.setLineWidth(w);
		doc.line(Mg, y, W - Mg, y);
	};
	const section = (title: string, sub = '') => {
		need(70);
		y += 18;
		font(700, 13);
		doc.text(title, Mg, y);
		if (sub) {
			const tw = doc.getTextWidth(title);
			font(400, 9, GREY);
			doc.text(sub, Mg + tw + 10, y);
		}
		y += 8;
		rule(TEXT, 0.8);
		y += 14;
	};

	// ---- cabeçalho: logotipo, nome do cliente, período ----
	if (r.brand?.logo) {
		try {
			const j = await toJpeg(r.brand.logo, bgHex);
			const h = 46, w = Math.min(maxW * 0.5, (j.w / j.h) * h);
			doc.addImage(j.data, 'JPEG', Mg, y, w, (j.h / j.w) * w);
			y += (j.h / j.w) * w + 18;
		} catch {}
	}
	font(400, 10, GREY);
	doc.text('RELATÓRIO', Mg, y + 8);
	y += 16;
	font(900, 30);
	doc.setCharSpace(-0.3);
	const tl = doc.splitTextToSize(clean(r.client), maxW) as string[];
	tl.forEach((l, i) => doc.text(l, Mg, y + 24 + i * 31));
	doc.setCharSpace(0);
	y += 24 + (tl.length - 1) * 31 + 20;
	font(400, 11);
	const sub = r.month ? M.monthName(r.month) : `${r.period.label} · últimos ${r.period.days} dias`;
	doc.text(sub + (r.handle ? `   ${r.handle.startsWith('@') ? r.handle : '@' + r.handle}` : ''), Mg, y);
	y += 14;
	doc.setFillColor(...ACC);
	doc.rect(Mg, y, 36, 4, 'F');
	y += 10;

	// ---- cartões de números (4 por linha) ----
	const tiles = (list: import('#lib/metrics.ts').Tile[]) => {
		const cols = 4, cw = maxW / cols, th = 54;
		for (let i = 0; i < list.length; i += cols) {
			need(th + 4);
			list.slice(i, i + cols).forEach((t, k) => {
				const x = Mg + k * cw;
				doc.setDrawColor(...LINE);
				doc.setLineWidth(0.5);
				doc.line(x, y, x + cw - 8, y);
				font(400, 8, GREY);
				doc.text(t.label, x, y + 12);
				font(400, 17);
				doc.text(t.value, x, y + 32);
				const d = t.delta ? `${t.delta.text} vs. anterior` : (t.note ?? '');
				if (d) {
					font(400, 8, GREY);
					doc.text(d, x, y + 45);
				}
			});
			y += th + 4;
		}
		font(400, 7.5, GREY);
		doc.text('variação: comparada com o mesmo número de dias logo antes do período', Mg, y + 2);
		y += 14;
	};

	// ---- gráfico simples de uma série ----
	const chart = (title: string, pts: import('#lib/metrics.ts').Pt[], kind: 'line' | 'bar', fmt: (v: number) => string) => {
		if (!pts.length) return;
		const ch = 92;
		need(ch + 30);
		font(400, 8, GREY);
		doc.text(title, Mg, y + 6);
		y += 14;
		const max = Math.max(1, ...pts.map((p) => p.v));
		const e = 10 ** Math.floor(Math.log10(max));
		const top = Math.ceil(max / e) * e;
		const yv = (v: number) => y + ch - (v / top) * ch;
		doc.setDrawColor(...LINE);
		doc.setLineWidth(0.4);
		doc.line(Mg, yv(top / 2), W - Mg, yv(top / 2));
		doc.line(Mg, yv(top), W - Mg, yv(top));
		font(400, 7, GREY);
		doc.text(fmt(top), W - Mg, yv(top) - 3, { align: 'right' });
		doc.text(fmt(top / 2), W - Mg, yv(top / 2) - 3, { align: 'right' });
		const n = pts.length;
		if (kind === 'bar') {
			const step = maxW / n, bw = Math.max(0.8, step - 1.5);
			doc.setFillColor(...ACC);
			pts.forEach((p, i) => {
				const h = (p.v / top) * ch;
				if (h > 0) doc.rect(Mg + i * step + (step - bw) / 2, y + ch - h, bw, h, 'F');
			});
		} else {
			const step = n > 1 ? maxW / (n - 1) : maxW;
			doc.setDrawColor(...ACC);
			doc.setLineWidth(1.6);
			doc.setLineJoin('round');
			for (let i = 1; i < n; i++) doc.line(Mg + (i - 1) * step, yv(pts[i - 1].v), Mg + i * step, yv(pts[i].v));
		}
		doc.setDrawColor(...TEXT);
		doc.setLineWidth(0.6);
		doc.line(Mg, y + ch, W - Mg, y + ch);
		font(400, 7, GREY);
		doc.text(M.dayLabel(pts[0].d), Mg, y + ch + 10);
		doc.text(M.dayLabel(pts[n - 1].d), W - Mg, y + ch + 10, { align: 'right' });
		y += ch + 24;
	};

	const m = r.metrics;
	const ig = m?.ig && !m.ig.error ? m.ig : null;
	const ads = m?.ads && !m.ads.error ? m.ads : null;

	if (ig) {
		section('Instagram', ig.username ? `@${ig.username}` : '');
		tiles(M.igTiles(ig));
		chart('alcance por dia', ig.series.reach, 'line', M.num);
		if (ig.series.followers.length) chart('novos seguidores por dia', ig.series.followers, 'bar', M.num);
		if (ig.top.length) {
			need(90);
			font(700, 10);
			doc.text(`Posts com mais curtidas e comentários (${ig.posts} publicados no período)`, Mg, y);
			y += 12;
			for (const p of ig.top) {
				const tw = 44, th = 55;
				need(th + 10);
				let img = false;
				if (p.thumb) {
					try {
						const j = await toJpeg(p.thumb, bgHex);
						const r2 = Math.max(tw / j.w, th / j.h);
						// recorte central no formato 4:5
						const c = document.createElement('canvas');
						c.width = Math.round(tw / r2);
						c.height = Math.round(th / r2);
						const im = new Image();
						im.src = j.data;
						await im.decode();
						c.getContext('2d')!.drawImage(im, (j.w - c.width) / 2, (j.h - c.height) / 2, c.width, c.height, 0, 0, c.width, c.height);
						doc.addImage(c.toDataURL('image/jpeg', 0.85), 'JPEG', Mg, y, tw, th);
						img = true;
					} catch {}
				}
				if (!img) {
					doc.setFillColor(...LINE);
					doc.rect(Mg, y, tw, th, 'F');
				}
				const x = Mg + tw + 12, w = maxW - tw - 12;
				font(400, 8, GREY);
				doc.text(`${p.type} · ${new Date(p.timestamp).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })}`, x, y + 9);
				font(400, 9.5);
				const cap = (doc.splitTextToSize(clean(p.caption) || 'sem legenda', w) as string[]).slice(0, 2);
				cap.forEach((l, i) => doc.text(l, x, y + 22 + i * 12));
				font(400, 8.5, GREY);
				const nums = [`${M.num(p.likes)} curtidas`, `${M.num(p.comments)} comentários`, p.saves !== null ? `${M.num(p.saves)} salvamentos` : '', p.shares !== null ? `${M.num(p.shares)} compartilhamentos` : '', p.reach !== null ? `alcance ${M.num(p.reach)}` : '']
					.filter(Boolean)
					.join('   ');
				doc.text(nums, x, y + 50);
				y += th + 10;
			}
		}
	}

	if (ads) {
		section('Anúncios', ads.name);
		tiles(M.adTiles(ads));
		chart('investimento por dia', ads.series, 'bar', (v) => M.cash(v, ads.currency));
		if (ads.campaigns.length) {
			need(60);
			const cols: [string, number, 'left' | 'right'][] = [['campanha', 0.36, 'left'], ['investido', 0.14, 'right'], ['resultados', 0.2, 'right'], ['custo/resultado', 0.16, 'right'], ['cliques', 0.14, 'right']];
			const row = (cells: string[], head = false) => {
				const lines = doc.splitTextToSize(cells[0], maxW * cols[0][1] - 8) as string[];
				const h = Math.max(1, lines.length) * 11 + 8;
				need(h);
				let x = Mg;
				cols.forEach(([, f, al], i) => {
					font(head ? 400 : 400, head ? 8 : 9, head ? GREY : TEXT);
					const cw = maxW * f;
					if (i === 0) lines.forEach((l, k) => doc.text(l, x, y + 10 + k * 11));
					else doc.text(cells[i], al === 'right' ? x + cw : x, y + 10, { align: al });
					x += cw;
				});
				y += h;
				doc.setDrawColor(...(head ? TEXT : LINE));
				doc.setLineWidth(head ? 0.6 : 0.4);
				doc.line(Mg, y - 3, W - Mg, y - 3);
			};
			row(cols.map((c) => c[0]), true);
			for (const k of ads.campaigns)
				row([clean(k.name), M.cash(k.spend, ads.currency), `${M.num(k.results)} ${k.result_label}`.trim(), k.results ? M.cash(k.spend / k.results, ads.currency) : '–', M.num(k.clicks)]);
			y += 6;
		}
	}

	// ---- posts do período (do calendário do portal) ----
	if (r.posts.length) {
		section('Posts do período', `${r.posts.length}`);
		for (const p of r.posts) {
			need(20);
			font(400, 9, GREY);
			doc.text(new Date(p.publish_at * 1000).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }), Mg, y + 9);
			const lines = doc.splitTextToSize(clean(p.title), maxW - 160) as string[];
			font(400, 10);
			lines.forEach((l, i) => doc.text(l, Mg + 44, y + 9 + i * 12));
			font(400, 8.5, GREY);
			doc.text(p.format === 'reels' ? 'Reels' : p.format === 'carrossel' ? 'Carrossel' : p.format === 'stories' ? 'Stories' : p.format === 'estatico' ? 'Post estático' : 'Outro', W - Mg, y + 9, { align: 'right' });
			y += lines.length * 12 + 7;
		}
	}

	// ---- tarefas concluídas (as que o cliente vê) ----
	if (r.done.length) {
		section('Entregas concluídas', `${r.done.length}`);
		for (const t of r.done) {
			const lines = doc.splitTextToSize(clean(t.title), maxW - 44) as string[];
			need(lines.length * 12 + 7);
			font(400, 9, GREY);
			doc.text(new Date(t.done_at * 1000).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }), Mg, y + 9);
			font(400, 10);
			lines.forEach((l, i) => doc.text(l, Mg + 44, y + 9 + i * 12));
			y += lines.length * 12 + 7;
		}
	}

	if (!ig && !ads && !r.posts.length && !r.done.length) {
		y += 30;
		font(400, 11, GREY);
		doc.text('Nada registrado neste período.', Mg, y);
	}

	// ---- rodapé ----
	const pages = doc.getNumberOfPages();
	for (let i = 1; i <= pages; i++) {
		doc.setPage(i);
		font(400, 7.5, GREY);
		doc.text(`${clean(r.client)} · ${r.month ? M.monthName(r.month) : r.period.label}`, Mg, H - 26);
		doc.text(`${i}/${pages}`, W - Mg, H - 26, { align: 'right' });
	}
	return doc.output('blob');
}
