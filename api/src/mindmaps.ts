// Mapas mentais: nós em árvore, caixinhas de comentário e setas entre caixas (tudo num JSON por mapa)
import { Hono } from 'hono';
import type { Env } from './index';

const now = () => Math.floor(Date.now() / 1000);
const newId = (p: string) => `${p}_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
type Row = Record<string, any>;
type MNode = { id: string; text: string; parent: string | null; order: number; x?: number; y?: number };
type MComment = { id: string; text: string; node: string | null; x: number; y: number };
type MLink = { id: string; from: string; to: string };
export type MapData = { v: 1; nodes: MNode[]; comments: MComment[]; links: MLink[] };

const MAX = 900_000; // ~0,9 MB por mapa
const EMPTY: MapData = { v: 1, nodes: [], comments: [], links: [] };

/** Confere o formato e descarta o que estiver quebrado (ids repetidos, pais/ligações inexistentes) */
export function cleanData(input: unknown): MapData {
  const d = (input && typeof input === 'object' ? input : {}) as Row;
  const str = (v: unknown, max: number) => String(v ?? '').slice(0, max);
  const num = (v: unknown) => (Number.isFinite(Number(v)) ? Math.round(Number(v)) : 0);
  const seen = new Set<string>();
  const nodes: MNode[] = [];
  for (const n of Array.isArray(d.nodes) ? d.nodes.slice(0, 3000) : []) {
    const id = str(n?.id, 40);
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const node: MNode = { id, text: str(n.text, 2000), parent: n.parent ? str(n.parent, 40) : null, order: Number(n.order) || 0 };
    if (n.parent == null) (node.x = num(n.x)), (node.y = num(n.y));
    nodes.push(node);
  }
  // pai que não existe vira raiz; ciclos também
  for (const n of nodes) {
    if (n.parent && !seen.has(n.parent)) (n.parent = null), (n.x = 0), (n.y = 0);
  }
  const byId = new Map(nodes.map((n) => [n.id, n]));
  for (const n of nodes) {
    let p = n.parent;
    const path = new Set([n.id]);
    while (p) {
      if (path.has(p)) {
        n.parent = null;
        n.x = 0;
        n.y = 0;
        break;
      }
      path.add(p);
      p = byId.get(p)?.parent ?? null;
    }
  }
  const comments: MComment[] = (Array.isArray(d.comments) ? d.comments.slice(0, 2000) : [])
    .filter((c: Row) => c?.id)
    .map((c: Row) => ({ id: str(c.id, 40), text: str(c.text, 3000), node: c.node && seen.has(String(c.node)) ? String(c.node) : null, x: num(c.x), y: num(c.y) }));
  const links: MLink[] = (Array.isArray(d.links) ? d.links.slice(0, 2000) : [])
    .filter((l: Row) => l?.id && seen.has(String(l.from)) && seen.has(String(l.to)) && l.from !== l.to)
    .map((l: Row) => ({ id: str(l.id, 40), from: String(l.from), to: String(l.to) }));
  return { v: 1, nodes, comments, links };
}

/** Mapa → markdown (lista indentada, comentários como citação, ligações no fim) */
export function mapMarkdown(title: string, d: MapData) {
  const kids = new Map<string | null, MNode[]>();
  for (const n of d.nodes) kids.set(n.parent, [...(kids.get(n.parent) ?? []), n]);
  for (const list of kids.values()) list.sort((a, b) => a.order - b.order);
  const text = (n: MNode) => n.text.trim().replace(/\n+/g, ' ') || '(sem texto)';
  let md = `# ${title}\n\n`;
  const walk = (n: MNode, depth: number) => {
    const pad = '  '.repeat(depth);
    md += `${pad}- ${text(n)}\n`;
    for (const c of d.comments.filter((c) => c.node === n.id)) md += `${pad}  > ${c.text.trim().replace(/\n+/g, ' ')}\n`;
    for (const k of kids.get(n.id) ?? []) walk(k, depth + 1);
  };
  for (const r of kids.get(null) ?? []) walk(r, 0);
  const loose = d.comments.filter((c) => !c.node);
  if (loose.length) md += `\n## Comentários soltos\n\n` + loose.map((c) => `> ${c.text.trim().replace(/\n+/g, ' ')}`).join('\n\n') + '\n';
  if (d.links.length) {
    const t = new Map(d.nodes.map((n) => [n.id, text(n)]));
    md += `\n## Ligações\n\n` + d.links.map((l) => `- ${t.get(l.from)} → ${t.get(l.to)}`).join('\n') + '\n';
  }
  return md;
}

export const mindmaps = new Hono<{ Bindings: Env }>();

mindmaps.get('/mindmaps', async (c) => {
  const rows = (await c.env.DB.prepare('SELECT id, title, data_json, created_at, updated_at FROM mindmaps ORDER BY updated_at DESC').all<Row>()).results;
  return c.json({
    maps: rows.map(({ data_json, ...r }) => {
      const d = JSON.parse(data_json) as MapData;
      const root = d.nodes.find((n) => !n.parent);
      return { ...r, nodes: d.nodes.length, preview: d.nodes.filter((n) => n.parent === root?.id).slice(0, 6).map((n) => n.text) };
    }),
  });
});

// { title, data? } (data = mapa importado)
mindmaps.post('/mindmaps', async (c) => {
  const b = await c.req.json<Row>();
  const title = String(b.title ?? '').trim().slice(0, 200) || 'Mapa sem título';
  let data = b.data ? cleanData(b.data) : EMPTY;
  if (!data.nodes.length) data = { ...EMPTY, nodes: [{ id: newId('n'), text: title, parent: null, order: 0, x: 0, y: 0 }] };
  const json = JSON.stringify(data);
  if (json.length > MAX) return c.json({ error: 'Mapa grande demais.' }, 413);
  const id = newId('mm');
  await c.env.DB.prepare('INSERT INTO mindmaps (id, title, data_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?)').bind(id, title, json, now(), now()).run();
  return c.json({ id });
});

mindmaps.get('/mindmaps/:id', async (c) => {
  const r = await c.env.DB.prepare('SELECT * FROM mindmaps WHERE id = ?').bind(c.req.param('id')).first<Row>();
  if (!r) return c.json({ error: 'Mapa não encontrado.' }, 404);
  return c.json({ id: r.id, title: r.title, data: JSON.parse(r.data_json), updated_at: r.updated_at });
});

// { title?, data? }
mindmaps.patch('/mindmaps/:id', async (c) => {
  const b = await c.req.json<Row>();
  const sets: string[] = [];
  const vals: unknown[] = [];
  if (b.title !== undefined) sets.push('title = ?'), vals.push(String(b.title).trim().slice(0, 200) || 'Mapa sem título');
  if (b.data !== undefined) {
    const json = JSON.stringify(cleanData(b.data));
    if (json.length > MAX) return c.json({ error: 'Mapa grande demais.' }, 413);
    sets.push('data_json = ?'), vals.push(json);
  }
  if (!sets.length) return c.json({ ok: true });
  sets.push('updated_at = ?'), vals.push(now());
  await c.env.DB.prepare(`UPDATE mindmaps SET ${sets.join(', ')} WHERE id = ?`).bind(...vals, c.req.param('id')).run();
  return c.json({ ok: true, updated_at: now() });
});

mindmaps.delete('/mindmaps/:id', async (c) => {
  await c.env.DB.prepare('DELETE FROM mindmaps WHERE id = ?').bind(c.req.param('id')).run();
  return c.json({ ok: true });
});

/** Backup: um .md por mapa */
export async function mindmapsMarkdown(env: Env) {
  const rows = (await env.DB.prepare('SELECT id, title, data_json FROM mindmaps').all<Row>()).results;
  const slug = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'mapa';
  const files: Record<string, string> = {};
  for (const r of rows) files[`mapas/${slug(r.title)}-${r.id.slice(-4)}.md`] = mapMarkdown(r.title, JSON.parse(r.data_json));
  return files;
}
