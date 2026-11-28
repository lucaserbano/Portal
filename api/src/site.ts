// Fotos do site (privadas no R2, prefixo site/). Só aparecem depois do login; a tela de login usa uma só.
import { Hono } from 'hono';
import type { Env } from './index';
import { signedUrl } from './files';

type Photo = { file: string; w: number; h: number; vibe: boolean };

async function manifest(env: Env): Promise<Photo[]> {
  const obj = await env.FILES.get('site/manifest.json');
  return obj ? ((await obj.json()) as Photo[]) : [];
}

// versão de cada foto (etag do R2) no endereço: quando a foto é trocada, o aparelho busca a nova
// em vez de usar a guardada (as imagens ficam em cache por 1 dia)
export async function siteVersions(env: Env) {
  const v = new Map<string, string>();
  let cursor: string | undefined;
  do {
    const r = await env.FILES.list({ prefix: 'site/', cursor });
    for (const o of r.objects) v.set(o.key, o.etag.slice(0, 10));
    cursor = r.truncated ? r.cursor : undefined;
  } while (cursor);
  return v;
}
export async function siteUrl(env: Env, origin: string, key: string, versions?: Map<string, string>) {
  const v = (versions ?? (await siteVersions(env))).get(key);
  return (await signedUrl(env, origin, key)) + (v ? `&v=${v}` : '');
}

export const siteImages = new Hono<{ Bindings: Env }>();
siteImages.get('/site-images', async (c) => {
  const o = new URL(c.req.url).origin;
  const [list, ver] = await Promise.all([manifest(c.env), siteVersions(c.env)]);
  const photos = await Promise.all(list.map(async (p) => ({ url: await siteUrl(c.env, o, `site/${p.file}`, ver), w: p.w, h: p.h, vibe: p.vibe })));
  // pouco cache: fotos novas no R2 aparecem em até 1 minuto
  c.header('Cache-Control', 'private, max-age=60');
  return c.json({ photos });
});

// A foto da tela de login: a sala de luz com a cadeira (cosmos_470762718, tom já ajustado)
const LOGIN_PHOTO = 'pyle-23.webp';
export const loginImage = new Hono<{ Bindings: Env }>();
loginImage.get('/public/login-image', async (c) => {
  const p = (await manifest(c.env)).find((x) => x.file === LOGIN_PHOTO);
  if (!p) return c.json({ photo: null });
  return c.json({ photo: { url: await siteUrl(c.env, new URL(c.req.url).origin, `site/${p.file}`), w: p.w, h: p.h } });
});
