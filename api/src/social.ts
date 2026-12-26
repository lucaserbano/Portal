// Fase 7: Social Media — clientes, banco de temas, roteiros e modelos de roteiro
import { Hono } from 'hono';
import type { Env } from './index';
import { BRAND_COLORS, MAX_FILE_BYTES, signedUrl, usedBytes } from './files';
import { createEvent, deleteEvent, updateEvent } from './caldav';
import { publicProfile, syncPostsLater } from './editorial';

const now = () => Math.floor(Date.now() / 1000);
const newId = (p: string) => `${p}_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
type Row = Record<string, any>;

/** Markdown/HTML do editor → texto simples (para prévias) */
export function plainText(md: string) {
  return md
    .replace(/<[^>]*(>|$)/g, '') // tags, inclusive cortadas no meio
    .replace(/\[([^\]]+)\]\((?:person|task):[^)]+\)/g, '$1')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\\([\[\]])/g, '$1')
    .replace(/[#>*_=`~\\]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

const FORMATS = ['reels', 'carrossel', 'estatico', 'stories', 'outro'];
// Mesmos status para tema e roteiro (o roteiro e o tema dele andam juntos)
const STATUS = ['ideia', 'aprovado', 'roteirizado', 'design', 'postado', 'descartado'];
const FORMAT_NAME: Record<string, string> = { reels: 'Reels', carrossel: 'Carrossel', estatico: 'Post estático', stories: 'Stories', outro: 'Outro' };
const CLIENT_TEXT = ['name', 'handle', 'niche', 'audience', 'voice', 'pillars', 'dos', 'donts', 'refs', 'notes'];

export const social = new Hono<{ Bindings: Env }>();

/** UPDATE só com os campos permitidos */
async function update(env: Env, table: string, id: string, body: Row, allowed: Record<string, (v: unknown) => unknown>) {
  const sets: string[] = [];
  const vals: unknown[] = [];
  for (const [k, clean] of Object.entries(allowed)) {
    if (body[k] === undefined) continue;
    sets.push(`${k} = ?`);
    vals.push(clean(body[k]));
  }
  if (!sets.length) return;
  sets.push('updated_at = ?');
  vals.push(now());
  await env.DB.prepare(`UPDATE ${table} SET ${sets.join(', ')} WHERE id = ?`).bind(...vals, id).run();
}
const text = (max: number) => (v: unknown) => String(v ?? '').slice(0, max);
/** Cor HEX (#rgb ou #rrggbb); vazio ou inválido = sem cor (volta ao padrão) */
const hex = (v: unknown) => {
  const m = String(v ?? '').trim().replace(/^#?/, '#');
  return /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(m) ? m.toLowerCase() : null;
};
const oneOf = (list: string[], fallback: string) => (v: unknown) => (list.includes(String(v)) ? String(v) : fallback);
/** Data em segundos (vazio = sem data) */
const when = (v: unknown) => (v === null || v === '' ? null : Math.floor(Number(v)) || null);

// ---------- Clientes ----------
social.get('/clients', async (c) => {
  const rows = await c.env.DB.prepare(
    `SELECT c.id, c.name, c.handle, c.niche,
       (SELECT COUNT(*) FROM themes t WHERE t.client_id = c.id AND t.status IN ('ideia','aprovado')) AS open_themes,
       (SELECT COUNT(*) FROM scripts s WHERE s.client_id = c.id AND s.status != 'postado') AS open_scripts
     FROM clients c WHERE c.archived = 0 ORDER BY c.position, c.name`,
  ).all();
  return c.json({ clients: rows.results });
});

social.post('/clients', async (c) => {
  const { name } = await c.req.json<{ name: string }>();
  if (!name?.trim()) return c.json({ error: 'Dê um nome ao cliente.' }, 400);
  const id = newId('cl');
  const max = await c.env.DB.prepare('SELECT COALESCE(MAX(position), 0) AS p FROM clients').first<{ p: number }>();
  await c.env.DB.prepare('INSERT INTO clients (id, name, position, created_at, updated_at) VALUES (?, ?, ?, ?, ?)')
    .bind(id, name.trim().slice(0, 200), (max?.p ?? 0) + 1, now(), now())
    .run();
  return c.json({ id });
});

social.get('/clients/:id', async (c) => {
  const id = c.req.param('id');
  const client = await c.env.DB.prepare('SELECT * FROM clients WHERE id = ?').bind(id).first<Row>();
  if (client) client.brand_logo = client.brand_logo_key ? await signedUrl(c.env, new URL(c.req.url).origin, client.brand_logo_key) : null;
  if (!client) return c.json({ error: 'Cliente não encontrado.' }, 404);
  // CPF, endereço e código não saem por aqui (o conector do Claude usa esta rota)
  client.manual_url = client.manual_key ? await signedUrl(c.env, new URL(c.req.url).origin, client.manual_key) : null;
  for (const k of ['access_code_hash', 'legal_name', 'tax_id', 'address']) delete client[k];
  const [themes, scripts] = await Promise.all([
    c.env.DB.prepare('SELECT * FROM themes WHERE client_id = ? ORDER BY position DESC, created_at DESC').bind(id).all(),
    c.env.DB.prepare(
      `SELECT s.id, s.theme_id, s.title, s.format, s.status, s.task_id, s.updated_at, s.created_at, s.body_md,
         (SELECT COUNT(*) FROM script_images i WHERE i.script_id = s.id) AS images
       FROM scripts s WHERE s.client_id = ? ORDER BY s.updated_at DESC`,
    )
      .bind(id)
      .all<Row>(),
  ]);
  const list = scripts.results.map(({ body_md, ...r }) => ({ ...r, excerpt: plainText(body_md).slice(0, 160) }));
  const o = new URL(c.req.url).origin;
  const ths = await Promise.all(
    themes.results.map(async ({ cover_key, cover_size, ...t }: Row) => ({ ...t, cover: cover_key ? await signedUrl(c.env, o, cover_key) : null })),
  );
  return c.json({ client, themes: ths, scripts: list, instagram: await publicProfile(c.env, o, id) });
});

social.patch('/clients/:id', async (c) => {
  const b = await c.req.json<Row>();
  if (b.name !== undefined && !String(b.name).trim()) delete b.name;
  await update(c.env, 'clients', c.req.param('id'), b, {
    ...Object.fromEntries(CLIENT_TEXT.map((k) => [k, text(k === 'name' ? 200 : 5000)])),
    manual_summary: text(8000),
    ...Object.fromEntries(BRAND_COLORS.map((k) => [k, hex])),
    // financeiro: valor mensal em centavos e dia do vencimento (vazio = sem contrato)
    fee_cents: (v) => (v === null || v === '' || !(Number(v) > 0) ? null : Math.round(Number(v))),
    due_day: (v) => (v === null || v === '' || !(Number(v) >= 1 && Number(v) <= 31) ? null : Math.floor(Number(v))),
  });
  if (b.name !== undefined) syncPostsLater(c); // o nome do cliente vai no título dos posts no iCloud
  return c.json({ ok: true });
});

// Renomear (to = nome novo) ou excluir (to = '') uma linha editorial: no perfil e em todos os temas do cliente
social.post('/clients/:id/pillars', async (c) => {
  const id = c.req.param('id');
  const b = await c.req.json<Row>();
  const from = String(b.from ?? '').trim();
  const to = String(b.to ?? '').replace(/[,\n]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 200);
  if (!from) return c.json({ error: 'linha vazia' }, 400);
  const swap = (list: string[]) => [...new Set(list.map((x) => (x === from ? to : x)).filter(Boolean))];
  const cl = await c.env.DB.prepare('SELECT pillars FROM clients WHERE id = ?').bind(id).first<Row>();
  if (!cl) return c.json({ error: 'cliente não encontrado' }, 404);
  const lines = String(cl.pillars ?? '').split('\n').map((x) => x.trim()).filter(Boolean);
  // a linha nova entra no perfil mesmo que antes só aparecesse nos temas
  const next = swap(lines.includes(from) || !to ? lines : [...lines, to]);
  const stmts = [c.env.DB.prepare('UPDATE clients SET pillars = ?, updated_at = ? WHERE id = ?').bind(next.join('\n'), now(), id)];
  const { results } = await c.env.DB.prepare("SELECT id, pillar FROM themes WHERE client_id = ? AND pillar != ''").bind(id).all<Row>();
  let changed = 0;
  for (const t of results) {
    const parts = String(t.pillar).split(',').map((x) => x.trim()).filter(Boolean);
    if (!parts.includes(from)) continue;
    changed++;
    stmts.push(c.env.DB.prepare('UPDATE themes SET pillar = ?, updated_at = ? WHERE id = ?').bind(swap(parts).join(', '), now(), t.id));
  }
  await c.env.DB.batch(stmts);
  return c.json({ ok: true, pillars: next.join('\n'), themes: changed });
});

// ---------- Logotipo / capa da página do cliente ----------
social.post('/clients/:id/logo', async (c) => {
  const id = c.req.param('id');
  const cl = await c.env.DB.prepare('SELECT brand_logo_key, brand_logo_size FROM clients WHERE id = ?').bind(id).first<Row>();
  if (!cl) return c.json({ error: 'Cliente não encontrado.' }, 404);
  const form = await c.req.formData();
  const file = form.get('file');
  if (!(file instanceof File)) return c.json({ error: 'Imagem ausente.' }, 400);
  if (!/^image\/(png|jpe?g|webp|gif|svg\+xml)$/i.test(file.type)) return c.json({ error: 'Só imagens (PNG, JPG, WebP, GIF, SVG).' }, 415);
  if (file.size > MAX_FILE_BYTES) return c.json({ error: 'Imagem maior que 5 MB.' }, 413);
  if ((await usedBytes(c.env)) - (cl.brand_logo_size ?? 0) + file.size > Number(c.env.FILES_QUOTA_BYTES)) {
    return c.json({ error: 'Espaço de arquivos do portal cheio (limite para não sair do plano gratuito).' }, 507);
  }
  const key = `clients/${id}/logo-${crypto.randomUUID().slice(0, 8)}`;
  await c.env.FILES.put(key, file.stream(), { httpMetadata: { contentType: file.type } });
  await c.env.DB.prepare('UPDATE clients SET brand_logo_key = ?, brand_logo_size = ?, updated_at = ? WHERE id = ?').bind(key, file.size, now(), id).run();
  if (cl.brand_logo_key) await c.env.FILES.delete(cl.brand_logo_key);
  return c.json({ url: await signedUrl(c.env, new URL(c.req.url).origin, key) });
});

social.delete('/clients/:id/logo', async (c) => {
  const id = c.req.param('id');
  const cl = await c.env.DB.prepare('SELECT brand_logo_key FROM clients WHERE id = ?').bind(id).first<Row>();
  if (cl?.brand_logo_key) await c.env.FILES.delete(cl.brand_logo_key);
  await c.env.DB.prepare('UPDATE clients SET brand_logo_key = NULL, brand_logo_size = 0, updated_at = ? WHERE id = ?').bind(now(), id).run();
  return c.json({ ok: true });
});

// Arquivar (temas e roteiros ficam guardados)
social.delete('/clients/:id', async (c) => {
  await c.env.DB.prepare('UPDATE clients SET archived = 1, updated_at = ? WHERE id = ?').bind(now(), c.req.param('id')).run();
  return c.json({ ok: true });
});

// ---------- Temas ----------
social.post('/clients/:id/themes', async (c) => {
  const b = await c.req.json<Row>();
  const items: Row[] = Array.isArray(b.items) ? b.items : [b]; // aceita vários de uma vez (colar uma lista)
  const max = await c.env.DB.prepare('SELECT COALESCE(MAX(position), 0) AS p FROM themes WHERE client_id = ?').bind(c.req.param('id')).first<{ p: number }>();
  let pos = max?.p ?? 0;
  const ids: string[] = [];
  const stmts = items
    .filter((t) => String(t.title ?? '').trim())
    .slice(0, 100)
    .map((t) => {
      const id = newId('th');
      ids.push(id);
      return c.env.DB.prepare(
        'INSERT INTO themes (id, client_id, title, notes, pillar, format, position, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
      ).bind(
        id,
        c.req.param('id'),
        String(t.title).trim().slice(0, 500),
        text(5000)(t.notes),
        text(200)(t.pillar),
        oneOf(FORMATS, 'reels')(t.format),
        ++pos,
        now(),
        now(),
      );
    });
  if (!stmts.length) return c.json({ error: 'Escreva o tema.' }, 400);
  await c.env.DB.batch(stmts);
  return c.json({ ids });
});

social.patch('/themes/:id', async (c) => {
  const b = await c.req.json<Row>();
  await update(c.env, 'themes', c.req.param('id'), b, {
    title: text(500),
    notes: text(5000),
    pillar: text(200),
    format: oneOf(FORMATS, 'reels'),
    status: oneOf(STATUS, 'ideia'),
    position: (v) => Number(v) || 0,
    publish_at: when,
  });
  if (STATUS.includes(b.status))
    await c.env.DB.prepare('UPDATE scripts SET status = ?, updated_at = ? WHERE theme_id = ?').bind(b.status, now(), c.req.param('id')).run();
  if (['publish_at', 'status', 'title', 'format'].some((k) => b[k] !== undefined)) syncPostsLater(c);
  return c.json({ ok: true });
});

social.delete('/themes/:id', async (c) => {
  const th = await c.env.DB.prepare('SELECT cover_key, publish_at FROM themes WHERE id = ?').bind(c.req.param('id')).first<Row>();
  await c.env.DB.prepare('DELETE FROM themes WHERE id = ?').bind(c.req.param('id')).run();
  if (th?.cover_key) await c.env.FILES.delete(th.cover_key);
  if (th?.publish_at) syncPostsLater(c);
  return c.json({ ok: true });
});

// ---------- Roteiros ----------
social.post('/clients/:id/scripts', async (c) => {
  const b = await c.req.json<Row>();
  let body = '';
  let format = oneOf(FORMATS, 'reels')(b.format);
  let title = String(b.title ?? '').trim();
  if (b.template_id) {
    const t = await c.env.DB.prepare('SELECT * FROM script_templates WHERE id = ?').bind(b.template_id).first<Row>();
    if (t) {
      body = t.body_md;
      if (!b.format) format = t.format;
    }
  }
  if (b.theme_id) {
    const th = await c.env.DB.prepare('SELECT * FROM themes WHERE id = ? AND client_id = ?').bind(b.theme_id, c.req.param('id')).first<Row>();
    if (th) {
      title ||= th.title;
      if (!b.format && !b.template_id) format = th.format;
      if (th.notes) body = `> Tema: ${th.notes.replace(/\n/g, '\n> ')}\n\n${body}`;
      await c.env.DB.prepare("UPDATE themes SET status = 'roteirizado', updated_at = ? WHERE id = ? AND status IN ('ideia','aprovado')")
        .bind(now(), th.id)
        .run();
    }
  }
  const id = newId('sc');
  await c.env.DB.prepare(
    'INSERT INTO scripts (id, client_id, theme_id, title, format, body_md, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
  )
    .bind(id, c.req.param('id'), b.theme_id || null, (title || 'Roteiro sem título').slice(0, 500), format, body, now(), now())
    .run();
  return c.json({ id });
});

social.get('/scripts/:id', async (c) => {
  const s = await c.env.DB.prepare(
    'SELECT s.*, t.title AS theme_title, cl.name AS client_name FROM scripts s LEFT JOIN themes t ON t.id = s.theme_id JOIN clients cl ON cl.id = s.client_id WHERE s.id = ?',
  )
    .bind(c.req.param('id'))
    .first();
  if (!s) return c.json({ error: 'Roteiro não encontrado.' }, 404);
  const imgs = (await c.env.DB.prepare('SELECT id, r2_key, caption, mime FROM script_images WHERE script_id = ? ORDER BY position, created_at').bind(c.req.param('id')).all<Row>()).results;
  const o = new URL(c.req.url).origin;
  const images = await Promise.all(imgs.map(async (i) => ({ id: i.id, caption: i.caption, mime: i.mime, url: await signedUrl(c.env, o, i.r2_key) })));
  let events = (await c.env.DB.prepare('SELECT kind, start FROM script_events WHERE script_id = ?').bind(c.req.param('id')).all<Row>()).results;
  // com tema, a data de publicar é a do tema (a mesma do calendário editorial)
  if (s.theme_id) {
    const th = await c.env.DB.prepare('SELECT publish_at FROM themes WHERE id = ?').bind(s.theme_id).first<Row>();
    events = events.filter((e) => e.kind !== 'publicar');
    if (th?.publish_at) events.push({ kind: 'publicar', start: th.publish_at });
  }
  return c.json({ script: s, images, events });
});

social.patch('/scripts/:id', async (c) => {
  const b = await c.req.json<Row>();
  await update(c.env, 'scripts', c.req.param('id'), b, {
    title: text(500),
    body_md: text(100000),
    caption: text(5000),
    hashtags: text(3000),
    format: oneOf(FORMATS, 'reels'),
    status: oneOf(STATUS, 'roteirizado'),
  });
  if (STATUS.includes(b.status))
    await c.env.DB.prepare('UPDATE themes SET status = ?, updated_at = ? WHERE id = (SELECT theme_id FROM scripts WHERE id = ?)').bind(b.status, now(), c.req.param('id')).run();
  return c.json({ ok: true });
});

// ---------- Etapas do roteiro na agenda: criar o roteiro, enviar ao designer, publicar ----------
const STEPS: Record<string, string> = { roteiro: 'criar roteiro', design: 'enviar ao designer', publicar: 'publicar' };
const uidOf = (href: string) => decodeURIComponent(href.split('/').pop() ?? '').replace(/\.ics$/, '');

social.put('/scripts/:id/events/:kind', async (c) => {
  const id = c.req.param('id');
  const kind = c.req.param('kind');
  if (!STEPS[kind]) return c.json({ error: 'Etapa inválida.' }, 400);
  const start = Number((await c.req.json<Row>()).start);
  if (!start) return c.json({ error: 'Escolha a data.' }, 400);
  const s = await c.env.DB.prepare('SELECT s.title, s.format, s.client_id, s.theme_id, cl.name AS client FROM scripts s JOIN clients cl ON cl.id = s.client_id WHERE s.id = ?')
    .bind(id)
    .first<Row>();
  if (!s) return c.json({ error: 'Roteiro não encontrado.' }, 404);
  // roteiro criado sem tema: ganha um tema agora, para a publicação aparecer no calendário editorial e na prévia
  if (kind === 'publicar' && !s.theme_id) {
    const tid = newId('th');
    const st = await c.env.DB.prepare('SELECT status FROM scripts WHERE id = ?').bind(id).first<Row>();
    const max = await c.env.DB.prepare('SELECT COALESCE(MAX(position), 0) AS p FROM themes WHERE client_id = ?').bind(s.client_id).first<{ p: number }>();
    await c.env.DB.batch([
      c.env.DB.prepare('INSERT INTO themes (id, client_id, title, format, status, position, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').bind(
        tid, s.client_id, s.title, s.format, st?.status ?? 'roteirizado', (max?.p ?? 0) + 1, now(), now(),
      ),
      c.env.DB.prepare('UPDATE scripts SET theme_id = ? WHERE id = ?').bind(tid, id),
    ]);
    s.theme_id = tid;
  }
  if (kind === 'publicar' && s.theme_id) {
    await c.env.DB.prepare('UPDATE themes SET publish_at = ?, updated_at = ? WHERE id = ?').bind(start, now(), s.theme_id).run();
    syncPostsLater(c);
    return c.json({ ok: true });
  }
  const ev = {
    title: `${s.client} › ${s.title} › ${STEPS[kind]}`.slice(0, 300),
    start,
    end: start + 3600,
    all_day: false,
    notes: `${FORMAT_NAME[s.format] ?? s.format}\n${c.env.SITE_URL}/clientes/${s.client_id}?roteiro=${id}`,
    remind_min: 60,
  };
  const cur = await c.env.DB.prepare('SELECT href FROM script_events WHERE script_id = ? AND kind = ?').bind(id, kind).first<Row>();
  try {
    let href = cur?.href as string | undefined;
    if (href) await updateEvent(c.env, href, uidOf(href), ev);
    else href = (await createEvent(c.env, ev)).href;
    await c.env.DB.prepare('INSERT OR REPLACE INTO script_events (script_id, kind, start, href) VALUES (?, ?, ?, ?)').bind(id, kind, start, href).run();
    return c.json({ ok: true });
  } catch (e) {
    return c.json({ error: (e as Error).message }, 502);
  }
});

social.delete('/scripts/:id/events/:kind', async (c) => {
  const { id, kind } = c.req.param();
  if (kind === 'publicar') {
    const s = await c.env.DB.prepare('SELECT theme_id FROM scripts WHERE id = ?').bind(id).first<Row>();
    if (s?.theme_id) {
      await c.env.DB.prepare('UPDATE themes SET publish_at = NULL, updated_at = ? WHERE id = ?').bind(now(), s.theme_id).run();
      syncPostsLater(c);
    }
  }
  const cur = await c.env.DB.prepare('SELECT href FROM script_events WHERE script_id = ? AND kind = ?').bind(id, kind).first<Row>();
  if (cur) {
    try {
      await deleteEvent(c.env, cur.href);
    } catch (e) {
      return c.json({ error: (e as Error).message }, 502);
    }
    await c.env.DB.prepare('DELETE FROM script_events WHERE script_id = ? AND kind = ?').bind(id, kind).run();
  }
  return c.json({ ok: true });
});

social.delete('/scripts/:id', async (c) => {
  const evs = (await c.env.DB.prepare('SELECT href FROM script_events WHERE script_id = ?').bind(c.req.param('id')).all<Row>()).results;
  await Promise.all(evs.map((e) => deleteEvent(c.env, e.href).catch(() => {})));
  const keys = (await c.env.DB.prepare('SELECT r2_key FROM script_images WHERE script_id = ?').bind(c.req.param('id')).all<Row>()).results;
  await c.env.DB.prepare('DELETE FROM scripts WHERE id = ?').bind(c.req.param('id')).run();
  if (keys.length) await c.env.FILES.delete(keys.map((k) => k.r2_key));
  return c.json({ ok: true });
});

// ---------- Imagens do roteiro (galeria numerada, citável no texto como [imagem N]) ----------
social.post('/scripts/:id/images', async (c) => {
  const sid = c.req.param('id');
  const exists = await c.env.DB.prepare('SELECT id FROM scripts WHERE id = ?').bind(sid).first();
  if (!exists) return c.json({ error: 'Roteiro não encontrado.' }, 404);
  const form = await c.req.formData();
  const file = form.get('file');
  if (!(file instanceof File)) return c.json({ error: 'Imagem ausente.' }, 400);
  if (!/^image\/(png|jpe?g|webp|gif|heic|heif)$/i.test(file.type)) return c.json({ error: 'Só imagens (PNG, JPG, WebP, GIF, HEIC).' }, 415);
  if (file.size > MAX_FILE_BYTES) return c.json({ error: 'Imagem maior que 5 MB.' }, 413);
  if ((await usedBytes(c.env)) + file.size > Number(c.env.FILES_QUOTA_BYTES)) {
    return c.json({ error: 'Espaço de arquivos do portal cheio (limite para não sair do plano gratuito).' }, 507);
  }
  const iid = newId('im');
  const key = `scripts/${sid}/${iid}`;
  await c.env.FILES.put(key, file.stream(), { httpMetadata: { contentType: file.type } });
  const max = await c.env.DB.prepare('SELECT COALESCE(MAX(position), 0) AS p FROM script_images WHERE script_id = ?').bind(sid).first<{ p: number }>();
  await c.env.DB.batch([
    c.env.DB.prepare('INSERT INTO script_images (id, script_id, r2_key, size, mime, caption, position, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').bind(
      iid, sid, key, file.size, file.type, String(form.get('caption') ?? '').slice(0, 300), (max?.p ?? 0) + 1, now(),
    ),
    c.env.DB.prepare('UPDATE scripts SET updated_at = ? WHERE id = ?').bind(now(), sid),
  ]);
  return c.json({ id: iid });
});

social.patch('/script-images/:id', async (c) => {
  const b = await c.req.json<Row>();
  const sets: string[] = [];
  const vals: unknown[] = [];
  if (b.caption !== undefined) sets.push('caption = ?'), vals.push(String(b.caption).slice(0, 300));
  if (b.position !== undefined) sets.push('position = ?'), vals.push(Number(b.position) || 0);
  if (sets.length) await c.env.DB.prepare(`UPDATE script_images SET ${sets.join(', ')} WHERE id = ?`).bind(...vals, c.req.param('id')).run();
  return c.json({ ok: true });
});

social.delete('/script-images/:id', async (c) => {
  const r = await c.env.DB.prepare('SELECT r2_key FROM script_images WHERE id = ?').bind(c.req.param('id')).first<Row>();
  if (r) {
    await c.env.FILES.delete(r.r2_key);
    await c.env.DB.prepare('DELETE FROM script_images WHERE id = ?').bind(c.req.param('id')).run();
  }
  return c.json({ ok: true });
});

// ---------- Tema ou roteiro → tarefa (inbox ou quadro/card) ----------
async function makeTask(env: Env, title: string, md: string, dest: { board_id?: string; list_id?: string | null }) {
  const tid = newId('t');
  const stmts = [env.DB.prepare('INSERT INTO tasks (id, title, description_md, created_at, updated_at) VALUES (?, ?, ?, ?, ?)').bind(tid, title.slice(0, 300), md, now(), now())];
  if (dest.board_id) {
    const edge = await env.DB.prepare('SELECT COALESCE(MAX(position), 0) AS p FROM task_placements WHERE board_id = ? AND list_id IS ?')
      .bind(dest.board_id, dest.list_id ?? null)
      .first<{ p: number }>();
    stmts.push(
      env.DB.prepare('INSERT INTO task_placements (id, task_id, board_id, list_id, position) VALUES (?, ?, ?, ?, ?)').bind(
        newId('p'), tid, dest.board_id, dest.list_id ?? null, (edge?.p ?? 0) + 1,
      ),
    );
  }
  await env.DB.batch(stmts);
  return tid;
}

social.post('/themes/:id/task', async (c) => {
  const th = await c.env.DB.prepare('SELECT t.*, c.name AS client FROM themes t JOIN clients c ON c.id = t.client_id WHERE t.id = ?')
    .bind(c.req.param('id'))
    .first<Row>();
  if (!th) return c.json({ error: 'Tema não encontrado.' }, 404);
  const md = [`**Cliente:** ${th.client}`, `**Formato:** ${FORMAT_NAME[th.format] ?? th.format}`, th.pillar && `**Pilar:** ${th.pillar}`, th.notes && `\n${th.notes}`]
    .filter(Boolean)
    .join('\n\n') + `\n\nAbrir o cliente: ${c.env.SITE_URL}/clientes/${th.client_id}`;
  const tid = await makeTask(c.env, `${th.client} — ${th.title}`, md, await c.req.json<Row>().catch(() => ({})));
  await c.env.DB.prepare('UPDATE themes SET task_id = ?, updated_at = ? WHERE id = ?').bind(tid, now(), th.id).run();
  return c.json({ id: tid });
});

social.post('/scripts/:id/task', async (c) => {
  const s = await c.env.DB.prepare('SELECT s.*, c.name AS client FROM scripts s JOIN clients c ON c.id = s.client_id WHERE s.id = ?')
    .bind(c.req.param('id'))
    .first<Row>();
  if (!s) return c.json({ error: 'Roteiro não encontrado.' }, 404);
  // Só um lembrete: o texto do roteiro fica no roteiro (a tarefa leva o link para abri-lo)
  const link = `${c.env.SITE_URL}/clientes/${s.client_id}?roteiro=${s.id}`;
  const md = `**Lembrete do roteiro**\n\nCliente: ${s.client}\nFormato: ${FORMAT_NAME[s.format] ?? s.format}\n\nO roteiro fica na aba Roteiros do cliente. Abrir: ${link}`;
  const tid = await makeTask(c.env, `Roteiro: ${s.title} (${s.client})`, md, await c.req.json<Row>().catch(() => ({})));
  await c.env.DB.prepare('UPDATE scripts SET task_id = ?, updated_at = ? WHERE id = ?').bind(tid, now(), s.id).run();
  return c.json({ id: tid });
});

// ---------- Modelos de roteiro ----------
const DEFAULT_TEMPLATES: [string, string, string, string][] = [
  ['st_reels', 'Reels: gancho, desenvolvimento, CTA', 'reels',
    '**Gancho (0–3 s)**\n\nFrase ou imagem que para a rolagem.\n\n**Desenvolvimento**\n\n1. Ponto 1\n2. Ponto 2\n3. Ponto 3\n\n**CTA**\n\nO que a pessoa deve fazer no fim (salvar, comentar, chamar no direct).\n\n**Legenda**\n\n**Notas de gravação**\n\n- Cenário:\n- Takes extras:\n- Texto na tela:'],
  ['st_carrossel', 'Carrossel: capa, slides, CTA', 'carrossel',
    '**Slide 1: capa**\n\nTítulo forte + promessa.\n\n**Slide 2**\n\n**Slide 3**\n\n**Slide 4**\n\n**Slide 5**\n\n**Último slide: CTA**\n\n**Legenda**\n\n**Notas para o designer**'],
  ['st_estatico', 'Post estático: arte e legenda', 'estatico',
    '**Texto da arte**\n\n**Legenda**\n\nPrimeira linha (gancho):\n\nCorpo:\n\nCTA:\n\n**Notas para o designer**'],
  ['st_stories', 'Stories: sequência', 'stories',
    '**Story 1: abertura**\n\n**Story 2**\n\n**Story 3: interação (enquete, caixinha, quiz)**\n\n**Story 4: CTA / link**'],
];

social.get('/script-templates', async (c) => {
  // na primeira vez, cria os modelos padrão (uma vez só, mesmo que depois sejam apagados)
  const seeded = await c.env.DB.prepare("SELECT value FROM settings WHERE key = 'templates_seeded'").first();
  if (!seeded) {
    await c.env.DB.batch([
      ...DEFAULT_TEMPLATES.map(([id, name, format, body], i) =>
        c.env.DB.prepare('INSERT OR IGNORE INTO script_templates (id, name, format, body_md, created_at) VALUES (?, ?, ?, ?, ?)').bind(id, name, format, body, now() + i),
      ),
      c.env.DB.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('templates_seeded', '1')"),
    ]);
  }
  const rows = await c.env.DB.prepare('SELECT * FROM script_templates ORDER BY created_at, name').all();
  return c.json({ templates: rows.results });
});

social.post('/script-templates', async (c) => {
  const b = await c.req.json<Row>();
  const id = newId('st');
  await c.env.DB.prepare('INSERT INTO script_templates (id, name, format, body_md, created_at) VALUES (?, ?, ?, ?, ?)')
    .bind(id, String(b.name ?? '').trim().slice(0, 200) || 'Modelo sem nome', oneOf(FORMATS, 'reels')(b.format), text(50000)(b.body_md), now())
    .run();
  return c.json({ id });
});

social.patch('/script-templates/:id', async (c) => {
  const b = await c.req.json<Row>();
  const sets: string[] = [];
  const vals: unknown[] = [];
  if (b.name !== undefined) sets.push('name = ?'), vals.push(String(b.name).slice(0, 200));
  if (b.format !== undefined) sets.push('format = ?'), vals.push(oneOf(FORMATS, 'reels')(b.format));
  if (b.body_md !== undefined) sets.push('body_md = ?'), vals.push(text(50000)(b.body_md));
  if (sets.length) await c.env.DB.prepare(`UPDATE script_templates SET ${sets.join(', ')} WHERE id = ?`).bind(...vals, c.req.param('id')).run();
  return c.json({ ok: true });
});

social.delete('/script-templates/:id', async (c) => {
  await c.env.DB.prepare('DELETE FROM script_templates WHERE id = ?').bind(c.req.param('id')).run();
  return c.json({ ok: true });
});

// ---------- Backup em markdown ----------
export async function socialMarkdown(env: Env) {
  const cs = (await env.DB.prepare('SELECT * FROM clients WHERE archived = 0 ORDER BY position').all<Row>()).results;
  const ts = (await env.DB.prepare('SELECT * FROM themes ORDER BY position DESC').all<Row>()).results;
  const ss = (await env.DB.prepare('SELECT * FROM scripts ORDER BY updated_at DESC').all<Row>()).results;
  const slug = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'cliente';
  const files: Record<string, string> = {};
  for (const c of cs) {
    let md = `# ${c.name}${c.handle ? ` (${c.handle})` : ''}\n\n`;
    for (const [k, label] of [['niche', 'Nicho'], ['audience', 'Público'], ['voice', 'Tom de voz'], ['pillars', 'Pilares'], ['dos', 'Fazer'], ['donts', 'Evitar'], ['refs', 'Referências'], ['notes', 'Observações']]) {
      if (c[k]) md += `## ${label}\n\n${c[k]}\n\n`;
    }
    md += `## Temas\n\n` + ts.filter((t) => t.client_id === c.id).map((t) => `- [${t.status}] ${t.title} (${t.format})${t.notes ? ` — ${t.notes.replace(/\n/g, ' ')}` : ''}`).join('\n') + '\n\n';
    md += `## Roteiros\n\n` + ss.filter((s) => s.client_id === c.id).map((s) => `### ${s.title} (${s.format}, ${s.status})\n\n${s.body_md}\n${s.caption ? `\n**Legenda:** ${s.caption}\n` : ''}${s.hashtags ? `\n${s.hashtags}\n` : ''}`).join('\n');
    files[`clientes/${slug(c.name)}.md`] = md;
  }
  return files;
}
