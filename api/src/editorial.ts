// Calendário editorial do cliente: capas dos posts e prévia do perfil do Instagram
import { Hono, type Context } from 'hono';
import type { Env } from './index';
import { MAX_FILE_BYTES, signedUrl, usedBytes } from './files';
import { syncPosts } from './caldav';

const now = () => Math.floor(Date.now() / 1000);
type Row = Record<string, any>;
// fixado: imagem enviada ({ key, size }) ou um post escolhido ({ ref: 'real:<id do Instagram>' | 'plan:<id do tema>' })
type Img = { key: string; size: number } | null;
type Pin = Img | { ref: string };
type Highlight = { title: string; key: string | null; size: number };

export const editorial = new Hono<{ Bindings: Env }>();

/** Envia os posts ao iCloud sem segurar a resposta */
export function syncPostsLater(c: Context<{ Bindings: Env }>) {
  c.executionCtx.waitUntil(syncPosts(c.env, c.env.SITE_URL).catch((e) => console.log('posts', String(e))));
}

/** Lê a imagem do formulário, confere tipo/tamanho/cota e grava no R2. Devolve a chave ou a resposta de erro. */
async function putImage(c: Context<{ Bindings: Env }>, key: string, freed = 0): Promise<{ key: string; size: number } | Response> {
  const form = await c.req.formData();
  const file = form.get('file');
  if (!(file instanceof File)) return c.json({ error: 'Imagem ausente.' }, 400);
  if (!/^image\/(png|jpe?g|webp|gif|heic|heif)$/i.test(file.type)) return c.json({ error: 'Só imagens (PNG, JPG, WebP, GIF, HEIC).' }, 415);
  if (file.size > MAX_FILE_BYTES) return c.json({ error: 'Imagem maior que 5 MB.' }, 413);
  if ((await usedBytes(c.env)) - freed + file.size > Number(c.env.FILES_QUOTA_BYTES)) {
    return c.json({ error: 'Espaço de arquivos do portal cheio (limite para não sair do plano gratuito).' }, 507);
  }
  await c.env.FILES.put(key, file.stream(), { httpMetadata: { contentType: file.type } });
  return { key, size: file.size };
}
const rand = () => crypto.randomUUID().slice(0, 8);

// ---------- Capa do post (célula da grade do feed) ----------
editorial.post('/themes/:id/cover', async (c) => {
  const id = c.req.param('id');
  const th = await c.env.DB.prepare('SELECT client_id, cover_key, cover_size FROM themes WHERE id = ?').bind(id).first<Row>();
  if (!th) return c.json({ error: 'Tema não encontrado.' }, 404);
  const r = await putImage(c, `clients/${th.client_id}/covers/${id}-${rand()}`, th.cover_size ?? 0);
  if (r instanceof Response) return r;
  await c.env.DB.prepare('UPDATE themes SET cover_key = ?, cover_size = ?, updated_at = ? WHERE id = ?').bind(r.key, r.size, now(), id).run();
  if (th.cover_key) await c.env.FILES.delete(th.cover_key);
  return c.json({ url: await signedUrl(c.env, new URL(c.req.url).origin, r.key) });
});

editorial.delete('/themes/:id/cover', async (c) => {
  const id = c.req.param('id');
  const th = await c.env.DB.prepare('SELECT cover_key FROM themes WHERE id = ?').bind(id).first<Row>();
  if (th?.cover_key) await c.env.FILES.delete(th.cover_key);
  await c.env.DB.prepare('UPDATE themes SET cover_key = NULL, cover_size = 0, updated_at = ? WHERE id = ?').bind(now(), id).run();
  return c.json({ ok: true });
});

// ---------- Prévia do perfil ----------
async function profileRow(env: Env, cid: string) {
  return (
    (await env.DB.prepare('SELECT * FROM ig_profiles WHERE client_id = ?').bind(cid).first<Row>()) ?? {
      client_id: cid,
      name: '',
      bio: '',
      link: '',
      followers: '',
      following: '',
      posts_count: '',
      avatar_key: null,
      avatar_size: 0,
      pinned_json: '[null,null,null]',
      highlights_json: '[]',
    }
  );
}
async function saveProfile(env: Env, p: Row) {
  await env.DB.prepare(
    `INSERT INTO ig_profiles (client_id, name, bio, link, followers, following, posts_count, avatar_key, avatar_size, pinned_json, highlights_json, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(client_id) DO UPDATE SET name = excluded.name, bio = excluded.bio, link = excluded.link, followers = excluded.followers,
       following = excluded.following, posts_count = excluded.posts_count, avatar_key = excluded.avatar_key, avatar_size = excluded.avatar_size,
       pinned_json = excluded.pinned_json, highlights_json = excluded.highlights_json, updated_at = excluded.updated_at`,
  )
    .bind(p.client_id, p.name, p.bio, p.link, p.followers, p.following, p.posts_count, p.avatar_key ?? null, p.avatar_size ?? 0, p.pinned_json, p.highlights_json, now())
    .run();
}
const pinnedOf = (p: Row): Pin[] => {
  const a = JSON.parse(p.pinned_json || '[]') as Pin[];
  return [0, 1, 2].map((i) => a[i] ?? null);
};
const highlightsOf = (p: Row): Highlight[] => JSON.parse(p.highlights_json || '[]');

/** O que a tela precisa (com URLs assinadas) */
export async function publicProfile(env: Env, origin: string, cid: string) {
  const p = await profileRow(env, cid);
  const url = (k: string | null | undefined) => (k ? signedUrl(env, origin, k) : Promise.resolve(null));
  return {
    name: p.name,
    bio: p.bio,
    link: p.link,
    followers: p.followers,
    following: p.following,
    posts_count: p.posts_count,
    avatar: await url(p.avatar_key),
    pinned: await Promise.all(pinnedOf(p).map((x) => url(x && 'key' in x ? x.key : null))),
    pinned_refs: pinnedOf(p).map((x) => (x && 'ref' in x ? x.ref : null)),
    highlights: await Promise.all(highlightsOf(p).map(async (h) => ({ title: h.title, cover: await url(h.key) }))),
  };
}

editorial.get('/clients/:id/instagram', async (c) => c.json(await publicProfile(c.env, new URL(c.req.url).origin, c.req.param('id'))));

// textos e números: { name?, bio?, link?, followers?, following?, posts_count?, highlight_titles?: string[] }
editorial.patch('/clients/:id/instagram', async (c) => {
  const cid = c.req.param('id');
  const b = await c.req.json<Row>();
  const p = await profileRow(c.env, cid);
  for (const [k, max] of [['name', 100], ['bio', 300], ['link', 300], ['followers', 20], ['following', 20], ['posts_count', 20]] as const) {
    if (b[k] !== undefined) p[k] = String(b[k] ?? '').slice(0, max);
  }
  if (Array.isArray(b.highlight_titles)) {
    const hs = highlightsOf(p);
    b.highlight_titles.forEach((t: unknown, i: number) => hs[i] && (hs[i].title = String(t ?? '').slice(0, 30)));
    p.highlights_json = JSON.stringify(hs);
  }
  // fixados do perfil real ("hoje"): { pin_today: 'real:<id>' } liga/desliga (até 3); coluna à parte, não mexe no "em 30 dias"
  if (typeof b.pin_today === 'string' && /^real:[\w-]{1,80}$/.test(b.pin_today)) {
    const row = await c.env.DB.prepare('SELECT today_pins FROM ig_profiles WHERE client_id = ?').bind(cid).first<Row>();
    let list = JSON.parse(row?.today_pins || '[]') as string[];
    if (list.includes(b.pin_today)) list = list.filter((x) => x !== b.pin_today);
    else if (list.length >= 3) return c.json({ error: 'Já são 3 fixados: desafixe um antes.' }, 400);
    else list.push(b.pin_today);
    if (!row) await saveProfile(c.env, p);
    await c.env.DB.prepare('UPDATE ig_profiles SET today_pins = ? WHERE client_id = ?').bind(JSON.stringify(list), cid).run();
    return c.json({ pinned_refs: list });
  }
  // fixar/desafixar um post: { pin: 'real:<id>' | 'plan:<id>' } (até 3 fixados)
  if (typeof b.pin === 'string' && /^(real|plan):[\w-]{1,80}$/.test(b.pin)) {
    const pinned = pinnedOf(p);
    const at = pinned.findIndex((x) => x && 'ref' in x && x.ref === b.pin);
    if (at >= 0) pinned[at] = null;
    else {
      const free = pinned.findIndex((x) => !x);
      if (free < 0) return c.json({ error: 'Já são 3 fixados: desafixe um antes.' }, 400);
      pinned[free] = { ref: b.pin };
    }
    p.pinned_json = JSON.stringify(pinned);
    await saveProfile(c.env, p);
    return c.json(await publicProfile(c.env, new URL(c.req.url).origin, cid));
  }
  await saveProfile(c.env, p);
  return c.json({ ok: true });
});

// slot: avatar | pinned:0..2 | highlight:<n> | highlight:new (com o título no campo "title")
editorial.post('/clients/:id/instagram/image', async (c) => {
  const cid = c.req.param('id');
  const exists = await c.env.DB.prepare('SELECT id FROM clients WHERE id = ?').bind(cid).first();
  if (!exists) return c.json({ error: 'Cliente não encontrado.' }, 404);
  const slot = c.req.query('slot') ?? '';
  const title = (c.req.query('title') ?? '').slice(0, 30);
  const p = await profileRow(c.env, cid);
  const pinned = pinnedOf(p);
  const hs = highlightsOf(p);
  let old: { key: string | null; size: number } | null = null;
  const m = slot.match(/^(avatar|pinned|highlight)(?::(\d+|new))?$/);
  if (!m) return c.json({ error: 'Lugar inválido.' }, 400);
  const [, kind, arg] = m;
  const n = Number(arg);
  if (kind === 'avatar') old = { key: p.avatar_key, size: p.avatar_size ?? 0 };
  else if (kind === 'pinned') {
    if (!(n >= 0 && n <= 2)) return c.json({ error: 'Fixado inválido.' }, 400);
    const cur = pinned[n];
    old = cur && 'key' in cur ? { ...cur } : null;
  } else if (arg !== 'new') {
    if (!hs[n]) return c.json({ error: 'Destaque inválido.' }, 400);
    old = { key: hs[n].key, size: hs[n].size };
  } else if (hs.length >= 20) return c.json({ error: 'Já são 20 destaques.' }, 400);

  const r = await putImage(c, `clients/${cid}/ig/${kind}-${rand()}`, old?.size ?? 0);
  if (r instanceof Response) return r;
  if (kind === 'avatar') (p.avatar_key = r.key), (p.avatar_size = r.size);
  else if (kind === 'pinned') pinned[n] = r as Img;
  else if (arg === 'new') hs.push({ title: title || 'destaque', key: r.key, size: r.size });
  else hs[n] = { ...hs[n], key: r.key, size: r.size };
  p.pinned_json = JSON.stringify(pinned);
  p.highlights_json = JSON.stringify(hs);
  await saveProfile(c.env, p);
  if (old?.key) await c.env.FILES.delete(old.key);
  return c.json(await publicProfile(c.env, new URL(c.req.url).origin, cid));
});

// Tira a imagem (no destaque, apaga o destaque inteiro)
editorial.delete('/clients/:id/instagram/image', async (c) => {
  const cid = c.req.param('id');
  const slot = c.req.query('slot') ?? '';
  const p = await profileRow(c.env, cid);
  const pinned = pinnedOf(p);
  const hs = highlightsOf(p);
  const m = slot.match(/^(avatar|pinned|highlight)(?::(\d+))?$/);
  if (!m) return c.json({ error: 'Lugar inválido.' }, 400);
  const [, kind, arg] = m;
  const n = Number(arg);
  let key: string | null = null;
  if (kind === 'avatar') (key = p.avatar_key), (p.avatar_key = null), (p.avatar_size = 0);
  else if (kind === 'pinned' && pinned[n]) {
    const cur = pinned[n]!;
    key = 'key' in cur ? cur.key : null;
    pinned[n] = null;
  }
  else if (kind === 'highlight' && hs[n]) (key = hs[n].key), hs.splice(n, 1);
  p.pinned_json = JSON.stringify(pinned);
  p.highlights_json = JSON.stringify(hs);
  await saveProfile(c.env, p);
  if (key) await c.env.FILES.delete(key);
  return c.json(await publicProfile(c.env, new URL(c.req.url).origin, cid));
});
