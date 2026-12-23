// Contratos do cliente. O texto sai do orçamento aceito; a assinatura é no gov.br, fora do portal, e o PDF
// assinado é enviado aqui. O cliente abre com o código de acesso.
import { Hono } from 'hono';
import type { Env } from './index';
import { newCode } from './access';
import { business } from './business';
import { dropOpenParcels, signContract } from './entry';
import { signedUrl, usedBytes } from './files';
import { money, split } from './finance';
import { CONTRACT_MODEL, fill, inWords, taxId } from './legal';
import { type Row, day, line, newId, now, today } from './lib/base';
import { arsArt, itemsOf, totalOf } from './proposals';

const MAX_PDF = 20 * 1024 * 1024;
const LINK_S = 10 * 60;
const STATUS = ['rascunho', 'enviado', 'assinado', 'encerrado'];

/** O que o cliente vê depois de digitar o código */
export async function visibleContracts(env: Env, origin: string, cid: string) {
  const rows = (
    await env.DB.prepare("SELECT title, status, signed_on, r2_key FROM contracts WHERE client_id = ? AND status != 'rascunho' AND r2_key IS NOT NULL ORDER BY created_at DESC, rowid DESC").bind(cid).all<Row>()
  ).results;
  return Promise.all(rows.map(async ({ r2_key, ...c }) => ({ title: c.title as string, status: c.status as string, signed_on: c.signed_on as string | null, url: await signedUrl(env, origin, r2_key, LINK_S) })));
}
export const hasContracts = async (env: Env, cid: string) =>
  !!(await env.DB.prepare("SELECT 1 FROM contracts WHERE client_id = ? AND status != 'rascunho' AND r2_key IS NOT NULL LIMIT 1").bind(cid).first());

/** Dados que entram nos campos do contrato: os congelados na emissão ou, no rascunho, os atuais */
async function fieldsOf(env: Env, k: Row): Promise<Record<string, string>> {
  if (k.fields_json) return JSON.parse(k.fields_json);
  const [b, cl, p] = await Promise.all([
    business(env),
    env.DB.prepare('SELECT legal_name, tax_id, address, contact_email FROM clients WHERE id = ?').bind(k.client_id).first<Row>(),
    env.DB.prepare('SELECT * FROM proposals WHERE id = ?').bind(k.proposal_id).first<Row>(),
  ]);
  const doc = (v: string) => {
    const t = taxId(v);
    return t ? `${t.kind} nº ${t.text}` : '';
  };
  const sum = p ? totalOf(p) : 0;
  const [first, second] = split(sum);
  return {
    contratado_nome: b.contractor.name,
    contratado_documento: doc(b.contractor.tax_id),
    contratado_endereco: b.contractor.address,
    cidade: b.contractor.city,
    chave_pix: b.pix_key,
    cliente_nome: cl?.legal_name ?? '',
    cliente_documento: doc(cl?.tax_id ?? ''),
    cliente_endereco: cl?.address ?? '',
    cliente_email: cl?.contact_email ?? '',
    projeto: p?.title ?? '',
    servicos: p ? itemsOf(p).map((i) => `- ${i.title}${i.detail ? `: ${line(i.detail, 2000)}` : ''}`).join('\n') : '',
    prazo: p?.deadline_days ? `${p.deadline_days} ${p.deadline_days === 1 ? 'dia corrido' : 'dias corridos'}` : '',
    valor_total: sum ? money(sum) : '',
    valor_extenso: sum ? inWords(sum) : '',
    parcela_1: sum ? money(first) : '',
    parcela_2: sum ? money(second) : '',
    data: new Date(`${today()}T12:00:00Z`).toLocaleDateString('pt-BR', { timeZone: 'UTC', day: 'numeric', month: 'long', year: 'numeric' }),
  };
}

export const contracts = new Hono<{ Bindings: Env }>();

// Contrato a partir do orçamento aceito. Contato que ainda não é cliente vira cliente aqui.
contracts.post('/proposals/:id/contract', async (c) => {
  const p = await c.env.DB.prepare('SELECT * FROM proposals WHERE id = ?').bind(c.req.param('id')).first<Row>();
  if (!p) return c.json({ error: 'Orçamento não encontrado.' }, 404);
  const made = () => c.env.DB.prepare('SELECT id, client_id FROM contracts WHERE proposal_id = ?').bind(p.id).first<Row>();
  const old = await made();
  if (old) return c.json(old);
  if (p.status !== 'aceito') return c.json({ error: 'O contrato sai de um orçamento aceito.' }, 409);
  const id = newId('ct');
  const cid: string = p.client_id ?? newId('cl');
  const model = (await business(c.env)).contract_model || CONTRACT_MODEL;
  const name = p.contact_name || p.accepted_name || 'Cliente novo';
  try {
    // tudo ou nada: se dois pedidos chegarem juntos, o segundo esbarra no contrato único e não cria outro cliente
    await c.env.DB.batch([
      ...(p.client_id
        ? []
        : [
            c.env.DB.prepare('INSERT INTO clients (id, name, contact_phone, position, created_at, updated_at) SELECT ?, ?, ?, COALESCE(MAX(position), 0) + 1, ?, ? FROM clients').bind(cid, name, p.contact_phone, now(), now()),
            c.env.DB.prepare('UPDATE proposals SET client_id = ? WHERE id = ?').bind(cid, p.id),
          ]),
      c.env.DB.prepare("UPDATE clients SET contact_email = COALESCE(NULLIF(contact_email, ''), ?), legal_name = COALESCE(NULLIF(legal_name, ''), ?) WHERE id = ?").bind(p.contact_email, p.accepted_name, cid),
      c.env.DB.prepare('INSERT INTO contracts (id, client_id, proposal_id, title, body, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)').bind(id, cid, p.id, p.title, model, now(), now()),
    ]);
  } catch (e) {
    const other = await made();
    if (!other) throw e;
    return c.json(other);
  }
  return c.json({ id, client_id: cid });
});

contracts.get('/contracts/:id', async (c) => {
  const k = await c.env.DB.prepare('SELECT * FROM contracts WHERE id = ? AND body IS NOT NULL').bind(c.req.param('id')).first<Row>();
  if (!k) return c.json({ error: 'Contrato não encontrado.' }, 404);
  const origin = new URL(c.req.url).origin;
  const [fields, b, art, client] = await Promise.all([
    fieldsOf(c.env, k),
    business(c.env),
    arsArt(c.env, origin),
    c.env.DB.prepare('SELECT id, name, legal_name, tax_id, address, contact_email FROM clients WHERE id = ?').bind(k.client_id).first(),
  ]);
  return c.json({
    contract: { id: k.id, title: k.title, status: k.status, signed_on: k.signed_on, proposal_id: k.proposal_id, body: k.body, url: k.r2_key ? await signedUrl(c.env, origin, k.r2_key, 3600) : null },
    signers: [fields.cliente_nome, fields.contratado_nome],
    art,
    ...fill(k.body, fields),
    frozen: !!k.fields_json,
    reviewed: b.reviewed,
    client,
  });
});

// Quem assina pelo cliente { legal_name?, tax_id?, address?, contact_email? }
contracts.patch('/clients/:id/legal', async (c) => {
  const b = await c.req.json<Row>();
  const set: Row = {};
  for (const [k, max] of [['legal_name', 200], ['address', 300], ['contact_email', 200]] as const) if (b[k] !== undefined) set[k] = line(b[k], max);
  if (b.tax_id !== undefined) {
    const id = taxId(b.tax_id);
    if (!id && line(b.tax_id, 40)) return c.json({ error: 'CPF ou CNPJ inválido. Confira os números.' }, 400);
    set.tax_id = id?.text ?? '';
  }
  if (Object.keys(set).length) await c.env.DB.prepare(`UPDATE clients SET ${Object.keys(set).map((k) => `${k} = ?`).join(', ')} WHERE id = ?`).bind(...Object.values(set), c.req.param('id')).run();
  return c.json({ ok: true });
});

contracts.get('/clients/:id/contracts', async (c) => {
  const cid = c.req.param('id');
  const [cl, rows] = await Promise.all([
    c.env.DB.prepare('SELECT access_code_hash FROM clients WHERE id = ?').bind(cid).first<Row>(),
    c.env.DB.prepare('SELECT * FROM contracts WHERE client_id = ? ORDER BY created_at DESC, rowid DESC').bind(cid).all<Row>(),
  ]);
  if (!cl) return c.json({ error: 'Cliente não encontrado.' }, 404);
  const origin = new URL(c.req.url).origin;
  return c.json({
    has_code: !!cl.access_code_hash,
    contracts: await Promise.all(rows.results.map(async ({ r2_key, body, fields_json, ...x }) => ({ ...x, generated: body !== null, url: r2_key ? await signedUrl(c.env, origin, r2_key, 3600) : null }))),
  });
});

contracts.post('/clients/:id/contracts', async (c) => {
  const cid = c.req.param('id');
  const title = line((await c.req.json<Row>()).title, 200);
  if (!title) return c.json({ error: 'Dê um título ao contrato.' }, 400);
  if (!(await c.env.DB.prepare('SELECT id FROM clients WHERE id = ?').bind(cid).first())) return c.json({ error: 'Cliente não encontrado.' }, 404);
  const id = newId('ct');
  await c.env.DB.prepare('INSERT INTO contracts (id, client_id, title, created_at, updated_at) VALUES (?, ?, ?, ?, ?)').bind(id, cid, title, now(), now()).run();
  return c.json({ id });
});

// { title?, status?, signed_on?, project_id?, body? }
contracts.patch('/contracts/:id', async (c) => {
  const b = await c.req.json<Row>();
  const cur = await c.env.DB.prepare('SELECT * FROM contracts WHERE id = ?').bind(c.req.param('id')).first<Row>();
  if (!cur) return c.json({ error: 'Contrato não encontrado.' }, 404);
  const set: Row = { updated_at: now() };
  if (b.body !== undefined) {
    if (cur.body === null || cur.status !== 'rascunho') return c.json({ error: 'O texto só muda enquanto o contrato está em rascunho.' }, 409);
    set.body = String(b.body ?? '').trim().slice(0, 60_000);
    if (!set.body) return c.json({ error: 'O contrato não pode ficar vazio.' }, 400);
  }
  if (line(b.title, 200)) set.title = line(b.title, 200);
  if (b.status !== undefined) {
    if (!STATUS.includes(b.status)) return c.json({ error: 'Situação inválida.' }, 400);
    set.status = b.status;
    if (cur.body !== null && b.status !== cur.status) {
      if (b.status === 'rascunho') {
        if (cur.status !== 'enviado') return c.json({ error: 'Contrato assinado não volta a rascunho.' }, 409);
        set.fields_json = null;
      } else if (!cur.fields_json) {
        // emitido: os dados deste momento ficam gravados e não mudam mais
        const fields = await fieldsOf(c.env, cur);
        const { missing } = fill(set.body ?? cur.body, fields);
        if (missing.length) return c.json({ error: `Falta preencher: ${missing.join(', ')}.` }, 409);
        set.fields_json = JSON.stringify(fields);
      }
    }
  }
  if (b.signed_on !== undefined) {
    set.signed_on = day(b.signed_on);
    if (set.signed_on === undefined) return c.json({ error: 'Data inválida.' }, 400);
  }
  if (b.project_id !== undefined) {
    const p = b.project_id ? await c.env.DB.prepare('SELECT id FROM projects WHERE id = ? AND client_id = ?').bind(b.project_id, cur.client_id).first<Row>() : null;
    if (b.project_id && !p) return c.json({ error: 'Projeto não encontrado.' }, 404);
    set.project_id = p?.id ?? null;
  }
  // assinar é tudo ou nada: quem grava a situação é signContract, junto com o resto
  const signing = cur.body !== null && set.status === 'assinado' && cur.status !== 'assinado';
  const next = { ...cur, ...set };
  if (signing) delete set.status;
  const save = c.env.DB.prepare(`UPDATE contracts SET ${Object.keys(set).map((k) => `${k} = ?`).join(', ')} WHERE id = ?`).bind(...Object.values(set), cur.id);
  if (cur.body === null) {
    await save.run();
    return c.json({ ok: true });
  }
  if (signing) {
    if (!cur.r2_key) return c.json({ error: 'Envie primeiro o PDF assinado pelas duas partes.' }, 409);
    await save.run();
    return c.json({ ok: true, ...(await signContract(c.env, next, next.signed_on ?? today(), next.fields_json)) });
  }
  const stmts = [save];
  // assinatura desfeita: some o que ainda não foi pago
  if (cur.status === 'assinado' && set.status === 'enviado') stmts.push(dropOpenParcels(c.env, cur.id));
  if (set.signed_on && set.signed_on !== cur.signed_on) {
    stmts.push(c.env.DB.prepare("UPDATE receivables SET due_on = ? WHERE contract_id = ? AND kind = 'assinatura' AND received_on IS NULL").bind(set.signed_on, cur.id));
  }
  await c.env.DB.batch(stmts);
  return c.json({ ok: true });
});

contracts.post('/contracts/:id/file', async (c) => {
  const cur = await c.env.DB.prepare('SELECT id, client_id, r2_key, size FROM contracts WHERE id = ?').bind(c.req.param('id')).first<Row>();
  if (!cur) return c.json({ error: 'Contrato não encontrado.' }, 404);
  const file = (await c.req.formData()).get('file');
  if (!(file instanceof File)) return c.json({ error: 'Arquivo ausente.' }, 400);
  if (file.size > MAX_PDF) return c.json({ error: 'O PDF passa de 20 MB.' }, 413);
  // confere o começo do arquivo, não só o nome ou o tipo que o navegador informa
  if ((await file.slice(0, 5).text()) !== '%PDF-') return c.json({ error: 'Envie o contrato em PDF.' }, 415);
  if ((await usedBytes(c.env)) - cur.size + file.size > Number(c.env.FILES_QUOTA_BYTES)) return c.json({ error: 'Espaço de arquivos do portal cheio.' }, 507);
  const key = `contracts/${cur.client_id}/${cur.id}-${crypto.randomUUID().slice(0, 8)}.pdf`;
  await c.env.FILES.put(key, file.stream(), { httpMetadata: { contentType: 'application/pdf', contentDisposition: 'inline; filename="contrato.pdf"' } });
  await c.env.DB.prepare('UPDATE contracts SET r2_key = ?, size = ?, updated_at = ? WHERE id = ?').bind(key, file.size, now(), cur.id).run();
  if (cur.r2_key) await c.env.FILES.delete(cur.r2_key);
  return c.json({ ok: true });
});

contracts.delete('/contracts/:id', async (c) => {
  const cur = await c.env.DB.prepare('SELECT r2_key FROM contracts WHERE id = ?').bind(c.req.param('id')).first<Row>();
  await c.env.DB.batch([dropOpenParcels(c.env, c.req.param('id')), c.env.DB.prepare('DELETE FROM contracts WHERE id = ?').bind(c.req.param('id'))]);
  if (cur?.r2_key) await c.env.FILES.delete(cur.r2_key);
  return c.json({ ok: true });
});

// Código que o cliente digita para abrir o contrato: aparece só nesta resposta
contracts.post('/clients/:id/access-code', async (c) => {
  const cid = c.req.param('id');
  if (!(await c.env.DB.prepare('SELECT id FROM clients WHERE id = ?').bind(cid).first())) return c.json({ error: 'Cliente não encontrado.' }, 404);
  return c.json({ code: await newCode(c.env, cid) });
});
