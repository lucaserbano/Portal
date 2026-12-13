<script lang="ts">
	// Editor de mapa mental: árvore com layout automático, comentários e setas entre caixas.
	// Teclado: Tab = filho, Enter = irmão, Delete = apagar, setas = navegar, digitar = editar, ⌘Z = desfazer.
	import { onMount, tick } from 'svelte';
	import { childrenOf, uid, type MapData, type MNode } from '#lib/mindmap.ts';

	let { data = $bindable(), onchange }: { data: MapData; onchange: () => void } = $props();

	const GAP_X = 56; // entre pai e filho
	const GAP_Y = 12; // entre irmãos
	const ROOT_GAP = 48; // entre árvores
	const DEF = { w: 120, h: 34 };

	// ---------- tamanho medido de cada caixa ----------
	let sizes = $state<Record<string, { w: number; h: number }>>({});
	function measure(el: HTMLElement, id: string) {
		const set = () => {
			const w = el.offsetWidth;
			const h = el.offsetHeight;
			const cur = sizes[id];
			if (!cur || cur.w !== w || cur.h !== h) sizes[id] = { w, h };
		};
		const ro = new ResizeObserver(set);
		ro.observe(el);
		set();
		return {
			update(nid: string) {
				id = nid;
				set();
			},
			destroy: () => ro.disconnect()
		};
	}
	const sz = (id: string) => sizes[id] ?? DEF;

	// ---------- layout em árvore: filhos à direita, empilhados e centrados no pai ----------
	type Pos = { x: number; y: number; w: number; h: number; depth: number };
	const kids = $derived.by(() => {
		const m = new Map<string | null, MNode[]>();
		for (const n of data.nodes) m.set(n.parent, [...(m.get(n.parent) ?? []), n]);
		for (const l of m.values()) l.sort((a, b) => a.order - b.order);
		return m;
	});
	const layout = $derived.by(() => {
		const pos = new Map<string, Pos>();
		const memo = new Map<string, number>();
		const H = (n: MNode): number => {
			if (memo.has(n.id)) return memo.get(n.id)!;
			const ks = kids.get(n.id) ?? [];
			const s = ks.reduce((a, k) => a + H(k), 0) + GAP_Y * Math.max(0, ks.length - 1);
			const v = Math.max(sz(n.id).h, s);
			memo.set(n.id, v);
			return v;
		};
		const place = (n: MNode, x: number, cy: number, depth: number) => {
			const { w, h } = sz(n.id);
			pos.set(n.id, { x, y: cy - h / 2, w, h, depth });
			const ks = kids.get(n.id) ?? [];
			let y = cy - (ks.reduce((a, k) => a + H(k), 0) + GAP_Y * Math.max(0, ks.length - 1)) / 2;
			for (const k of ks) {
				const hk = H(k);
				place(k, x + w + GAP_X, y + hk / 2, depth + 1);
				y += hk + GAP_Y;
			}
		};
		for (const r of kids.get(null) ?? []) place(r, r.x ?? 0, (r.y ?? 0) + sz(r.id).h / 2, 0);
		return { pos, H };
	});
	const P = (id: string) => layout.pos.get(id);
	const byId = (id: string | null | undefined) => data.nodes.find((n) => n.id === id);

	// ---------- histórico (desfazer/refazer) ----------
	let past: string[] = [];
	let future: string[] = [];
	function snap() {
		past.push(JSON.stringify(data));
		if (past.length > 100) past.shift();
		future = [];
	}
	function undo() {
		const s = past.pop();
		if (!s) return;
		future.push(JSON.stringify(data));
		data = JSON.parse(s);
		sel = null;
		onchange();
	}
	function redo() {
		const s = future.pop();
		if (!s) return;
		past.push(JSON.stringify(data));
		data = JSON.parse(s);
		onchange();
	}
	/** Troca o mapa inteiro (ex.: juntar outro .json), podendo desfazer */
	export function replaceData(d: MapData) {
		snap();
		data = d;
		sel = null;
		onchange();
		setTimeout(fit, 150);
	}
	function mutate(fn: () => void) {
		snap();
		fn();
		onchange();
	}

	// ---------- seleção e edição ----------
	type Sel = { kind: 'node' | 'comment' | 'link'; id: string } | null;
	let sel = $state<Sel>(null);
	let editing = $state<string | null>(null);
	let fresh = new Set<string>(); // criados agora: se ficarem vazios, somem
	const selNode = $derived(sel?.kind === 'node' ? byId(sel.id) : undefined);

	async function startEdit(id: string, initial?: string) {
		sel = { kind: 'node', id };
		editing = id;
		await tick();
		const el = document.querySelector<HTMLElement>(`[data-edit="${id}"]`);
		if (!el) return;
		if (initial !== undefined) el.innerText = initial;
		el.focus();
		const r = document.createRange();
		r.selectNodeContents(el);
		if (initial !== undefined) r.collapse(false);
		const s = getSelection();
		s?.removeAllRanges();
		s?.addRange(r);
	}
	/** Fecha a edição gravando o texto; devolve false se o nó foi descartado (novo e vazio) */
	function commit(id: string, text: string) {
		editing = null;
		const n = byId(id);
		if (!n) return false;
		const t = text.replace(/ /g, ' ').replace(/\n{3,}/g, '\n\n').trim();
		if (!t && fresh.has(id) && data.nodes.length > 1) {
			fresh.delete(id);
			const parent = n.parent;
			data.nodes = data.nodes.filter((x) => x.id !== id);
			sel = parent ? { kind: 'node', id: parent } : null;
			onchange();
			return false;
		}
		fresh.delete(id);
		if (t !== n.text) mutate(() => (n.text = t));
		return true;
	}

	// ---------- criar / apagar ----------
	function addChild(pid: string) {
		const id = uid();
		const ks = kids.get(pid) ?? [];
		mutate(() => data.nodes.push({ id, text: '', parent: pid, order: (ks.at(-1)?.order ?? 0) + 1 }));
		fresh.add(id);
		startEdit(id, '');
	}
	function addSibling(nid: string) {
		const n = byId(nid);
		if (!n) return;
		const id = uid();
		if (!n.parent) {
			// outra árvore, logo abaixo desta
			const p = P(n.id);
			const y = (n.y ?? 0) + (p ? p.h / 2 + layout.H(n) / 2 : 40) + ROOT_GAP;
			mutate(() => data.nodes.push({ id, text: '', parent: null, order: n.order + 1, x: n.x ?? 0, y }));
		} else {
			const sibs = kids.get(n.parent) ?? [];
			const next = sibs[sibs.indexOf(n) + 1];
			const order = next ? (n.order + next.order) / 2 : n.order + 1;
			mutate(() => data.nodes.push({ id, text: '', parent: n.parent, order }));
		}
		fresh.add(id);
		startEdit(id, '');
	}
	function subtree(id: string) {
		const out = new Set([id]);
		let grew = true;
		while (grew) {
			grew = false;
			for (const n of data.nodes) if (n.parent && out.has(n.parent) && !out.has(n.id)) out.add(n.id), (grew = true);
		}
		return out;
	}
	function removeSel() {
		if (!sel) return;
		const s = sel;
		if (s.kind === 'link') mutate(() => (data.links = data.links.filter((l) => l.id !== s.id)));
		else if (s.kind === 'comment') mutate(() => (data.comments = data.comments.filter((c) => c.id !== s.id)));
		else {
			const n = byId(s.id);
			if (!n) return;
			if (data.nodes.length === 1) return; // o mapa nunca fica vazio
			const gone = subtree(n.id);
			const sibs = n.parent ? (kids.get(n.parent) ?? []) : [];
			const near = sibs[sibs.indexOf(n) + 1] ?? sibs[sibs.indexOf(n) - 1];
			mutate(() => {
				data.nodes = data.nodes.filter((x) => !gone.has(x.id));
				data.comments = data.comments.filter((c) => !c.node || !gone.has(c.node));
				data.links = data.links.filter((l) => !gone.has(l.from) && !gone.has(l.to));
			});
			sel = near ? { kind: 'node', id: near.id } : n.parent ? { kind: 'node', id: n.parent } : null;
			return;
		}
		sel = null;
	}
	function addComment() {
		const n = selNode;
		const id = uid('c');
		// ligado a uma caixa: x/y = deslocamento a partir do lugar padrão (0,0 = ao lado do ramo, acompanhando)
		const at = n ? { x: 0, y: 0 } : toStage(vw / 2, vh / 2);
		mutate(() => data.comments.push({ id, text: '', node: n?.id ?? null, x: Math.round(at.x), y: Math.round(at.y) }));
		sel = { kind: 'comment', id };
		tick().then(() => document.querySelector<HTMLTextAreaElement>(`[data-comment="${id}"]`)?.focus());
	}

	// ---------- teclado ----------
	function onKey(e: KeyboardEvent) {
		const t = e.target as HTMLElement;
		if (t.closest('input, textarea, select, [contenteditable]') || !root?.contains(document.activeElement) && document.activeElement !== document.body) return;
		const mod = e.metaKey || e.ctrlKey;
		if (mod && e.key.toLowerCase() === 'z') {
			e.preventDefault();
			e.shiftKey ? redo() : undo();
			return;
		}
		if (e.key === 'Escape') {
			linkFrom = null;
			sel = null;
			return;
		}
		if (!sel) return;
		if (e.key === 'Delete' || e.key === 'Backspace') {
			e.preventDefault();
			removeSel();
			return;
		}
		if (sel.kind !== 'node') return;
		const n = byId(sel.id);
		if (!n) return;
		if (e.key === 'Tab') {
			e.preventDefault();
			addChild(n.id);
		} else if (e.key === 'Enter') {
			e.preventDefault();
			addSibling(n.id);
		} else if (e.key === 'F2' || e.key === ' ') {
			e.preventDefault();
			startEdit(n.id);
		} else if (e.key.startsWith('Arrow')) {
			e.preventDefault();
			const sibs = n.parent ? (kids.get(n.parent) ?? []) : [...(kids.get(null) ?? [])].sort((a, b) => (a.y ?? 0) - (b.y ?? 0));
			const i = sibs.indexOf(n);
			const to =
				e.key === 'ArrowLeft' ? byId(n.parent) : e.key === 'ArrowRight' ? (kids.get(n.id) ?? [])[0] : e.key === 'ArrowUp' ? sibs[i - 1] : sibs[i + 1];
			if (to) (sel = { kind: 'node', id: to.id }), reveal(to.id);
		} else if (e.key.length === 1 && !mod) {
			// digitar com um nó selecionado começa a editar, trocando o texto
			e.preventDefault();
			startEdit(n.id, e.key);
		}
	}
	function onEditKey(e: KeyboardEvent, id: string) {
		const el = e.currentTarget as HTMLElement;
		if (e.key === 'Enter' && !e.shiftKey) {
			e.preventDefault();
			if (commit(id, el.innerText)) addSibling(id);
		} else if (e.key === 'Tab') {
			e.preventDefault();
			if (commit(id, el.innerText)) addChild(id);
		} else if (e.key === 'Escape') {
			e.preventDefault();
			commit(id, el.innerText);
			root?.focus();
		}
		e.stopPropagation();
	}

	// ---------- tela: arrastar o fundo, zoom ----------
	let root = $state<HTMLDivElement>();
	let vw = $state(800);
	let vh = $state(600);
	let pan = $state({ x: 40, y: 0 });
	let zoom = $state(1);
	const toStage = (cx: number, cy: number) => {
		const r = root!.getBoundingClientRect();
		return { x: (cx - r.left - pan.x) / zoom, y: (cy - r.top - pan.y) / zoom };
	};
	function zoomAt(f: number, cx: number, cy: number) {
		const r = root!.getBoundingClientRect();
		const nz = Math.min(2.5, Math.max(0.2, zoom * f));
		const k = nz / zoom;
		pan = { x: cx - r.left - (cx - r.left - pan.x) * k, y: cy - r.top - (cy - r.top - pan.y) * k };
		zoom = nz;
	}
	function onWheel(e: WheelEvent) {
		e.preventDefault();
		if (e.ctrlKey || e.metaKey) zoomAt(Math.exp(-e.deltaY * 0.01), e.clientX, e.clientY);
		else pan = { x: pan.x - e.deltaX, y: pan.y - e.deltaY };
	}
	export function fit() {
		if (!layout.pos.size) return;
		let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
		for (const p of layout.pos.values()) (x0 = Math.min(x0, p.x)), (y0 = Math.min(y0, p.y)), (x1 = Math.max(x1, p.x + p.w)), (y1 = Math.max(y1, p.y + p.h));
		for (const c of data.comments) {
			const q = cpos(c);
			(x0 = Math.min(x0, q.x)), (y0 = Math.min(y0, q.y)), (x1 = Math.max(x1, q.x + 200)), (y1 = Math.max(y1, q.y + 60));
		}
		const pad = 40;
		zoom = Math.min(1.2, Math.max(0.25, Math.min((vw - pad * 2) / (x1 - x0), (vh - pad * 2) / (y1 - y0))));
		pan = { x: (vw - (x1 - x0) * zoom) / 2 - x0 * zoom, y: (vh - (y1 - y0) * zoom) / 2 - y0 * zoom };
	}
	/** Garante que o nó está na tela */
	function reveal(id: string) {
		const p = P(id);
		if (!p) return;
		const sx = p.x * zoom + pan.x;
		const sy = p.y * zoom + pan.y;
		const m = 30;
		let dx = 0;
		let dy = 0;
		if (sx < m) dx = m - sx;
		else if (sx + p.w * zoom > vw - m) dx = vw - m - sx - p.w * zoom;
		if (sy < m) dy = m - sy;
		else if (sy + p.h * zoom > vh - m) dy = vh - m - sy - p.h * zoom;
		if (dx || dy) pan = { x: pan.x + dx, y: pan.y + dy };
	}

	// ---------- ponteiro: fundo (mover/pinça), nó (arrastar/soltar em outro), comentário, seta ----------
	type Drag =
		| { kind: 'pan'; sx: number; sy: number; px: number; py: number }
		| { kind: 'node'; id: string; sx: number; sy: number; moved: boolean; root: boolean; ox: number; oy: number }
		| { kind: 'comment'; id: string; sx: number; sy: number; ox: number; oy: number; moved: boolean }
		| { kind: 'link'; from: string };
	let drag: Drag | null = null;
	let ghost = $state<{ id: string; x: number; y: number; target: string | null } | null>(null);
	let linkDraft = $state<{ from: string; x: number; y: number; target: string | null } | null>(null);
	let linkFrom = $state<string | null>(null); // modo "ligar" (toque no celular)
	const pointers = new Map<number, { x: number; y: number }>();
	let pinch: { d: number; z: number } | null = null;

	function hitNode(x: number, y: number, skip?: Set<string>) {
		for (const [id, p] of layout.pos) if (!skip?.has(id) && x >= p.x && x <= p.x + p.w && y >= p.y && y <= p.y + p.h) return id;
		return null;
	}
	function down(e: PointerEvent) {
		pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
		if (pointers.size === 2) {
			const [a, b] = [...pointers.values()];
			pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), z: zoom };
			drag = null;
			return;
		}
		const t = e.target as HTMLElement;
		if (t.closest('[contenteditable], textarea, button')) return;
		const nodeEl = t.closest<HTMLElement>('[data-node]');
		const comEl = t.closest<HTMLElement>('[data-com]');
		const handle = t.closest<HTMLElement>('[data-handle]');
		if (handle) {
			drag = { kind: 'link', from: handle.dataset.handle! };
			const s = toStage(e.clientX, e.clientY);
			linkDraft = { from: handle.dataset.handle!, ...s, target: null };
		} else if (nodeEl) {
			const id = nodeEl.dataset.node!;
			if (linkFrom && linkFrom !== id) {
				addLink(linkFrom, id);
				linkFrom = null;
				return;
			}
			const n = byId(id)!;
			sel = { kind: 'node', id };
			drag = { kind: 'node', id, sx: e.clientX, sy: e.clientY, moved: false, root: !n.parent, ox: n.x ?? 0, oy: n.y ?? 0 };
		} else if (comEl) {
			const c = data.comments.find((x) => x.id === comEl.dataset.com)!;
			sel = { kind: 'comment', id: c.id };
			const q = cpos(c);
			drag = { kind: 'comment', id: c.id, sx: e.clientX, sy: e.clientY, ox: q.x, oy: q.y, moved: false };
		} else {
			if (!t.closest('[data-linkhit]')) sel = null;
			drag = { kind: 'pan', sx: e.clientX, sy: e.clientY, px: pan.x, py: pan.y };
		}
		root?.focus();
	}
	function move(e: PointerEvent) {
		if (pointers.has(e.pointerId)) pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
		if (pinch && pointers.size === 2) {
			const [a, b] = [...pointers.values()];
			zoomAt((pinch.z * Math.hypot(a.x - b.x, a.y - b.y)) / pinch.d / zoom, (a.x + b.x) / 2, (a.y + b.y) / 2);
			return;
		}
		if (!drag) return;
		if (drag.kind === 'pan') pan = { x: drag.px + e.clientX - drag.sx, y: drag.py + e.clientY - drag.sy };
		else if (drag.kind === 'link') {
			const s = toStage(e.clientX, e.clientY);
			linkDraft = { from: drag.from, ...s, target: hitNode(s.x, s.y, new Set([drag.from])) };
		} else {
			const dx = (e.clientX - drag.sx) / zoom;
			const dy = (e.clientY - drag.sy) / zoom;
			if (!drag.moved && Math.hypot(dx, dy) * zoom < 5) return;
			if (!drag.moved) snap();
			drag.moved = true;
			if (drag.kind === 'comment') {
				const c = data.comments.find((x) => x.id === (drag as { id: string }).id);
				if (c) {
					const a = c.node && P(c.node) ? besideBranch(c.node) : { x: 0, y: 0 };
					c.x = Math.round(drag.ox + dx - a.x);
					c.y = Math.round(drag.oy + dy - a.y);
				}
			} else if (drag.root) {
				const n = byId(drag.id);
				if (n) (n.x = Math.round(drag.ox + dx)), (n.y = Math.round(drag.oy + dy));
			} else {
				const s = toStage(e.clientX, e.clientY);
				ghost = { id: drag.id, x: s.x, y: s.y, target: hitNode(s.x, s.y, subtree(drag.id)) };
			}
		}
	}
	function up(e: PointerEvent) {
		pointers.delete(e.pointerId);
		if (pointers.size < 2) pinch = null;
		const d = drag;
		drag = null;
		if (!d) return;
		if (d.kind === 'link') {
			if (linkDraft?.target) addLink(d.from, linkDraft.target);
			linkDraft = null;
		} else if ((d.kind === 'node' || d.kind === 'comment') && d.moved) {
			if (d.kind === 'node' && !d.root && ghost) {
				// soltar em outro nó: vira filho dele; soltar no vazio: vira uma árvore solta ali
				const n = byId(d.id)!;
				const g = ghost;
				if (g.target) {
					const ks = kids.get(g.target) ?? [];
					n.parent = g.target;
					n.order = (ks.at(-1)?.order ?? 0) + 1;
				} else {
					n.parent = null;
					n.x = Math.round(g.x - sz(n.id).w / 2);
					n.y = Math.round(g.y - sz(n.id).h / 2);
				}
				ghost = null;
			}
			onchange();
		}
	}
	function addLink(from: string, to: string) {
		if (data.links.some((l) => (l.from === from && l.to === to) || (l.from === to && l.to === from))) return;
		mutate(() => data.links.push({ id: uid('l'), from, to }));
	}

	// ---------- desenho ----------
	/** Comentário importado sem posição: aparece ao lado do nó */
	/** Comentário ligado a uma caixa anda com o ramo dela (x/y são o deslocamento); solto, x/y são a posição */
	const cpos = (c: { x: number; y: number; node: string | null }) => {
		if (!c.node || !P(c.node)) return { x: c.x, y: c.y };
		const a = besideBranch(c.node);
		return { x: a.x + c.x, y: a.y + c.y };
	};
	/** Lugar livre para o comentário: à direita de todo o ramo da caixa, na altura dela */
	function besideBranch(id: string) {
		const p = P(id);
		if (!p) return { x: 0, y: 0 };
		let right = p.x + p.w;
		for (const k of subtree(id)) {
			const q = P(k);
			if (q) right = Math.max(right, q.x + q.w);
		}
		return { x: Math.round(right + 40), y: Math.round(p.y + p.h / 2 - 24) };
	}
	const edge = (a: Pos, b: Pos) => {
		const x1 = a.x + a.w;
		const y1 = a.y + a.h / 2;
		const x2 = b.x;
		const y2 = b.y + b.h / 2;
		const m = (x2 - x1) / 2;
		return `M${x1},${y1} C${x1 + m},${y1} ${x2 - m},${y2} ${x2},${y2}`;
	};
	/** Ponto na borda da caixa, na direção de (tx, ty) */
	const border = (p: Pos, tx: number, ty: number) => {
		const cx = p.x + p.w / 2;
		const cy = p.y + p.h / 2;
		const dx = tx - cx;
		const dy = ty - cy;
		const k = Math.min(Math.abs((p.w / 2 + 4) / (dx || 1e-6)), Math.abs((p.h / 2 + 4) / (dy || 1e-6)));
		return { x: cx + dx * k, y: cy + dy * k };
	};
	const arrow = (a: Pos, bx: number, by: number, b?: Pos) => {
		const s = border(a, b ? b.x + b.w / 2 : bx, b ? b.y + b.h / 2 : by);
		const t = b ? border(b, a.x + a.w / 2, a.y + a.h / 2) : { x: bx, y: by };
		// curva suave para não cobrir os traços da árvore
		const mx = (s.x + t.x) / 2 - (t.y - s.y) * 0.2;
		const my = (s.y + t.y) / 2 + (t.x - s.x) * 0.2;
		return `M${s.x},${s.y} Q${mx},${my} ${t.x},${t.y}`;
	};

	onMount(() => {
		const ro = new ResizeObserver(() => {
			vw = root!.clientWidth;
			vh = root!.clientHeight;
		});
		ro.observe(root!);
		// enquadra depois que as caixas foram medidas
		setTimeout(fit, 120);
		root!.addEventListener('wheel', onWheel, { passive: false });
		return () => ro.disconnect();
	});
</script>

<svelte:window onkeydown={onKey} onpointermove={move} onpointerup={up} onpointercancel={up} />

<div class="mm">
	<div class="bar" role="toolbar" aria-label="Ferramentas do mapa">
		<button disabled={!selNode} onclick={() => selNode && addChild(selNode.id)} title="Tab">+ filho <kbd>tab</kbd></button>
		<button disabled={!selNode} onclick={() => selNode && addSibling(selNode.id)} title="Enter">+ irmão <kbd>enter</kbd></button>
		<button disabled={!selNode} onclick={() => selNode && startEdit(selNode.id)}>editar</button>
		<button onclick={addComment}>+ comentário</button>
		<button disabled={!selNode} class:on={!!linkFrom} onclick={() => (linkFrom = linkFrom ? null : (selNode?.id ?? null))}>{linkFrom ? 'toque no destino…' : 'ligar com seta'}</button>
		<button disabled={!sel} onclick={removeSel}>apagar</button>
		<span class="sp"></span>
		<button onclick={undo} title="⌘Z">desfazer</button>
		<button onclick={redo} title="⇧⌘Z">refazer</button>
		<button onclick={() => zoomAt(1 / 1.2, root!.getBoundingClientRect().left + vw / 2, root!.getBoundingClientRect().top + vh / 2)} aria-label="Diminuir">−</button>
		<button onclick={() => zoomAt(1.2, root!.getBoundingClientRect().left + vw / 2, root!.getBoundingClientRect().top + vh / 2)} aria-label="Aumentar">+</button>
		<button onclick={fit}>centralizar</button>
	</div>

	<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
	<div class="view" class:linking={!!linkFrom || !!linkDraft} bind:this={root} tabindex="0" role="application" aria-label="Mapa mental" onpointerdown={down}>
		<div class="stage" style="transform: translate({pan.x}px, {pan.y}px) scale({zoom})">
			<svg class="lines" aria-hidden="true">
				<defs>
					<marker id="mm-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
						<path d="M0,0 L10,5 L0,10 z" fill="var(--accent)" />
					</marker>
				</defs>
				{#each data.nodes as n (n.id)}
					{#if n.parent && P(n.parent) && P(n.id)}
						<path class="edge" d={edge(P(n.parent)!, P(n.id)!)} />
					{/if}
				{/each}
				{#each data.comments as c (c.id)}
					{#if c.node && P(c.node)}
						{@const q = cpos(c)}
						{@const p = P(c.node)!}
						<line class="cline" x1={q.x + 10} y1={q.y + 20} x2={p.x + p.w / 2} y2={p.y + p.h / 2} />
					{/if}
				{/each}
				{#each data.links as l (l.id)}
					{#if P(l.from) && P(l.to)}
						{@const d = arrow(P(l.from)!, 0, 0, P(l.to)!)}
						<path class="link" class:sel={sel?.kind === 'link' && sel.id === l.id} d={d} marker-end="url(#mm-arrow)" />
						<!-- área de toque maior, para selecionar a seta -->
						<path class="linkhit" data-linkhit role="button" tabindex="-1" aria-label="seta" d={d} onpointerdown={(e) => (e.stopPropagation(), (sel = { kind: 'link', id: l.id }), root?.focus())} />
					{/if}
				{/each}
				{#if linkDraft}
					<path class="link draft" d={arrow(P(linkDraft.from)!, linkDraft.x, linkDraft.y, linkDraft.target ? P(linkDraft.target) : undefined)} marker-end="url(#mm-arrow)" />
				{/if}
			</svg>

			{#each data.nodes as n (n.id)}
				{@const p = P(n.id)}
				<div
					class="node d{Math.min(p?.depth ?? 0, 2)}"
					class:sel={sel?.kind === 'node' && sel.id === n.id}
					class:target={ghost?.target === n.id || linkDraft?.target === n.id}
					class:dragging={ghost?.id === n.id}
					class:empty={!n.text && editing !== n.id}
					style="left: {p?.x ?? 0}px; top: {p?.y ?? 0}px"
					data-node={n.id}
					use:measure={n.id}
					ondblclick={() => startEdit(n.id)}
					role="treeitem"
					aria-selected={sel?.id === n.id}
					tabindex="-1"
				>
					{#if editing === n.id}
						<div
							class="txt edit"
							contenteditable="plaintext-only"
							data-edit={n.id}
							role="textbox"
							tabindex="0"
							onkeydown={(e) => onEditKey(e, n.id)}
							onblur={(e) => editing === n.id && commit(n.id, e.currentTarget.innerText)}
						>{n.text}</div>
					{:else}
						<div class="txt">{n.text || 'sem texto'}</div>
					{/if}
					{#if sel?.kind === 'node' && sel.id === n.id && editing !== n.id}
						<span class="handle" data-handle={n.id} title="arraste até outra caixa para ligar com uma seta"></span>
					{/if}
				</div>
			{/each}

			{#each data.comments as c (c.id)}
				{@const q = cpos(c)}
				<div class="com" class:sel={sel?.kind === 'comment' && sel.id === c.id} style="left: {q.x}px; top: {q.y}px" data-com={c.id}>
					<textarea
						data-comment={c.id}
						rows="2"
						placeholder="comentário"
						value={c.text}
						onfocus={() => (sel = { kind: 'comment', id: c.id })}
						oninput={(e) => {
							c.text = e.currentTarget.value;
							e.currentTarget.style.height = 'auto';
							e.currentTarget.style.height = e.currentTarget.scrollHeight + 'px';
						}}
						onchange={() => onchange()}
					></textarea>
				</div>
			{/each}

			{#if ghost}
				<div class="node ghostbox" style="left: {ghost.x}px; top: {ghost.y}px">{byId(ghost.id)?.text || 'sem texto'}</div>
			{/if}
		</div>
		{#if data.nodes.length <= 3}<p class="help meta">
			Tab cria um filho, Enter cria um irmão, digite para escrever. Arraste uma caixa para outra para mudar de lugar; arraste a bolinha vermelha até outra caixa para ligar com seta. Duplo clique edita.
		</p>{/if}
	</div>
</div>

<style>
	.mm {
		display: grid;
		grid-template-rows: auto 1fr;
		height: 100%;
		border: var(--rule);
	}
	.bar {
		display: flex;
		flex-wrap: wrap;
		gap: 0;
		border-bottom: var(--rule);
		background: var(--white);
	}
	.bar button {
		background: var(--white);
		border: 0;
		border-right: var(--rule-soft);
		padding: 8px 12px;
		font-size: var(--t-sm);
		cursor: pointer;
		color: var(--black);
		white-space: nowrap;
	}
	.bar button:disabled {
		color: var(--inactive);
		cursor: default;
	}
	.bar button.on {
		background: var(--accent);
		color: #fff;
	}
	@media (hover: hover) {
		.bar button:not(:disabled):hover {
			background: var(--black);
			color: var(--white);
		}
	}
	kbd {
		font: 400 10px var(--sans);
		color: var(--grey);
		margin-left: 4px;
	}
	.sp {
		flex: 1;
	}
	.view {
		position: relative;
		overflow: hidden;
		background: var(--white);
		touch-action: none;
		outline: none;
		cursor: grab;
		user-select: none;
		-webkit-user-select: none;
	}
	.view.linking {
		cursor: crosshair;
	}
	.stage {
		position: absolute;
		left: 0;
		top: 0;
		transform-origin: 0 0;
	}
	.lines {
		position: absolute;
		left: 0;
		top: 0;
		width: 1px;
		height: 1px;
		overflow: visible;
	}
	.edge {
		fill: none;
		stroke: var(--black);
		stroke-width: 1;
	}
	.cline {
		stroke: var(--grey);
		stroke-width: 1;
		stroke-dasharray: 3 3;
	}
	.link {
		fill: none;
		stroke: var(--accent);
		stroke-width: 1.5;
	}
	.link.sel {
		stroke-width: 3;
	}
	.link.draft {
		stroke-dasharray: 5 4;
	}
	.linkhit {
		fill: none;
		stroke: transparent;
		stroke-width: 14;
		cursor: pointer;
		pointer-events: stroke;
	}
	/* caixas: raiz chapada em preto, 1º nível com filete, demais só texto com fio embaixo */
	.node {
		position: absolute;
		width: max-content; /* o palco não tem largura: sem isso a caixa se espreme letra por letra */
		max-width: 280px;
		min-width: 40px;
		cursor: default;
		font-size: 14px;
		line-height: 1.3;
		background: var(--white);
		color: var(--black);
	}
	.node.d0 {
		background: var(--black);
		color: var(--white);
		font-weight: 700;
		font-size: 17px;
		padding: 10px 14px;
	}
	.node.d1 {
		border: var(--rule);
		font-weight: 600;
		padding: 7px 10px;
	}
	.node.d2 {
		padding: 4px 4px 3px;
		border-bottom: 1px solid var(--black);
	}
	.txt {
		white-space: pre-wrap;
		overflow-wrap: anywhere;
	}
	.node.empty .txt {
		color: var(--grey);
		font-weight: 400;
	}
	.edit {
		outline: none;
		min-width: 30px;
		cursor: text;
		user-select: text;
		-webkit-user-select: text;
	}
	.node.sel {
		outline: 2px solid var(--accent);
		outline-offset: 3px;
	}
	.node.target {
		outline: 2px dashed var(--accent);
		outline-offset: 3px;
	}
	.node.dragging {
		opacity: 0.35;
	}
	.ghostbox {
		width: max-content;
		max-width: 280px;
		pointer-events: none;
		opacity: 0.85;
		border: 1px dashed var(--black);
		padding: 4px 8px;
		transform: translate(-50%, -50%);
	}
	.handle {
		position: absolute;
		right: -9px;
		top: 50%;
		width: 12px;
		height: 12px;
		margin-top: -6px;
		border-radius: 50%;
		background: var(--accent);
		border: 2px solid var(--white);
		cursor: crosshair;
	}
	/* comentário: papel creme, mesmo no modo noturno */
	.com {
		position: absolute;
		width: 200px;
		background: var(--creme);
		color: #000;
		padding: 10px 8px 6px;
		cursor: move;
	}
	.com.sel {
		outline: 2px solid var(--accent);
		outline-offset: 2px;
	}
	.com textarea {
		width: 100%;
		border: 0;
		background: none;
		resize: none;
		font: 400 13px/1.35 var(--sans);
		color: #000;
		padding: 0;
		outline: none;
		cursor: text;
		overflow: hidden;
		field-sizing: content;
		min-height: 2.7em;
	}
	.com textarea::placeholder {
		color: #8e8582;
	}
	.help {
		position: absolute;
		left: 10px;
		bottom: 8px;
		right: 10px;
		pointer-events: none;
		font-size: var(--t-xs);
	}
	@media (pointer: coarse) {
		kbd,
		.help {
			display: none;
		}
		.bar {
			flex-wrap: nowrap;
			overflow-x: auto;
		}
		.handle {
			display: none;
		}
	}
</style>
