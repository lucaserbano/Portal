import { env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { business } from '../src/business';
import { CONTRACT_MODEL, FIELDS, fill, inWords, taxId } from '../src/legal';
import { call, seedClient, session } from './helpers';

const ask = async (method: string, path: string, body?: object) => {
  const r = await call(path, { method, headers: await session(), body: body && JSON.stringify(body) });
  return { status: r.status, body: (await r.json()) as any };
};

describe('CPF e CNPJ', () => {
  it('confere os dígitos e escreve no formato certo', () => {
    expect(taxId('52998224725')).toEqual({ kind: 'CPF', text: '529.982.247-25' });
    expect(taxId('529.982.247-25')?.text).toBe('529.982.247-25');
    expect(taxId('11222333000181')).toEqual({ kind: 'CNPJ', text: '11.222.333/0001-81' });
    // CNPJ com letras (formato novo): exemplo da Receita Federal
    expect(taxId('12.abc.345/01de-35')).toEqual({ kind: 'CNPJ', text: '12.ABC.345/01DE-35' });
  });
  it.each(['', '52998224726', '11111111111', '11222333000182', '123', '00000000000000', '5299822472A'])('recusa %s', (v) => expect(taxId(v)).toBeNull());
});

it.each([
  [100, 'um real'],
  [1, 'um centavo'],
  [250, 'dois reais e cinquenta centavos'],
  [10000, 'cem reais'],
  [10100, 'cento e um reais'],
  [100000, 'mil reais'],
  [110000, 'mil e cem reais'],
  [123456, 'mil duzentos e trinta e quatro reais e cinquenta e seis centavos'],
  [850000, 'oito mil e quinhentos reais'],
  [2100500, 'vinte e um mil e cinco reais'],
  [100000000, 'um milhão de reais'],
  [200150000, 'dois milhões mil e quinhentos reais'],
])('%i centavos por extenso', (c, t) => expect(inWords(c)).toBe(t));

describe('modelo do contrato', () => {
  it('troca os campos e lista o que falta, sem repetir', () => {
    const r = fill('{{cliente_nome}} mora em {{cliente_endereco}}. {{cliente_endereco}} {{inventado}}', { cliente_nome: 'Ana' });
    expect(r.text).toBe('Ana mora em [preencher: endereço do cliente]. [preencher: endereço do cliente] [preencher: inventado]');
    expect(r.missing).toEqual(['endereço do cliente', 'inventado']);
  });
  it('dado do cliente com {{ }} ou $ entra como texto, sem ser trocado de novo', () => {
    expect(fill('{{cliente_nome}}', { cliente_nome: '{{chave_pix}} $& $1', chave_pix: 'segredo' }).text).toBe('{{chave_pix}} $& $1');
  });
  it('o modelo de partida só usa campos conhecidos', () => {
    const used = [...CONTRACT_MODEL.matchAll(/\{\{(\w+)\}\}/g)].map((m) => m[1]);
    expect(used.filter((k) => !(k in FIELDS))).toEqual([]);
    for (const k of ['cliente_documento', 'contratado_documento', 'servicos', 'valor_extenso', 'parcela_1', 'parcela_2', 'chave_pix']) expect(used).toContain(k);
  });
});

describe('dados do contratado', () => {
  beforeEach(seedClient);
  it('começa vazio, sem nada pessoal no código', async () => {
    const b = await business(env);
    expect(Object.values(b.contractor).every((v) => v === '')).toBe(true);
    expect(b.pix_key).toBe('');
    expect(b.entry.tasks.length).toBeGreaterThan(0);
  });
  it('guarda só o que mudou e confere o documento e o formulário', async () => {
    expect((await ask('PUT', '/business', { contractor: { name: 'Fulano de Tal', tax_id: '52998224725' }, pix_key: 'chave' })).status).toBe(200);
    await ask('PUT', '/business', { contractor: { city: 'Curitiba-PR' }, entry: { form_id: 'f_1', tasks: [{ title: ' Boas-vindas ', days: 2 }, { title: '' }] } });
    const { body } = await ask('GET', '/business');
    expect(body.settings).toMatchObject({ contractor: { name: 'Fulano de Tal', tax_id: '529.982.247-25', city: 'Curitiba-PR' }, pix_key: 'chave', entry: { project_model: 'ars', form_id: 'f_1', tasks: [{ title: 'Boas-vindas', days: 2 }] } });
    expect(body.default_model).toBe(CONTRACT_MODEL);
    expect((await ask('PUT', '/business', { contractor: { tax_id: '123' } })).status).toBe(400);
    expect((await ask('PUT', '/business', { entry: { form_id: 'nada' } })).status).toBe(400);
    expect((await ask('PUT', '/business', { entry: { project_model: 'nada' } })).status).toBe(400);
  });
});

describe('contrato gerado do orçamento', () => {
  const ME = { contractor: { name: 'Fulano de Tal', tax_id: '52998224725', address: 'Rua A, 1', city: 'Curitiba-PR' }, pix_key: 'pix@exemplo' };
  const LEGAL = { legal_name: 'Ana Souza', tax_id: '11222333000181', address: 'Rua B, 2', contact_email: 'ana@exemplo.com' };
  /** Orçamento aceito; devolve o id */
  const accepted = async (who: object = { contact_name: 'Dra. Ana' }) => {
    const { body } = await ask('POST', '/proposals', { title: 'Marca pessoal', ...who });
    await ask('PATCH', `/proposals/${body.id}`, { items: [{ title: 'Identidade visual', detail: 'logo\ne paleta', cents: 500001 }], deadline_days: 60, status: 'aceito' });
    return body.id as string;
  };
  const make = async (who?: object) => (await ask('POST', `/proposals/${await accepted(who)}/contract`)).body as { id: string; client_id: string };
  beforeEach(async () => {
    await seedClient();
    await ask('PUT', '/business', ME);
  });

  it('só sai de orçamento aceito', async () => {
    const { body } = await ask('POST', '/proposals', { title: 'X', contact_name: 'Y' });
    expect((await ask('POST', `/proposals/${body.id}/contract`)).status).toBe(409);
    expect((await ask('POST', '/proposals/nada/contract')).status).toBe(404);
  });

  it('contato novo vira cliente; pedir de novo devolve o mesmo contrato', async () => {
    const p = await accepted();
    const [a, b] = await Promise.all([ask('POST', `/proposals/${p}/contract`), ask('POST', `/proposals/${p}/contract`)]);
    expect(a.body).toEqual(b.body);
    expect((await ask('POST', `/proposals/${p}/contract`)).body).toEqual(a.body);
    const cls = (await env.DB.prepare("SELECT id, name FROM clients WHERE name = 'Dra. Ana'").all()).results;
    expect(cls).toEqual([{ id: a.body.client_id, name: 'Dra. Ana' }]);
    expect((await ask('GET', `/proposals/${p}`)).body.contract).toMatchObject({ id: a.body.id, status: 'rascunho' });
  });

  it('cliente que já existe continua o mesmo', async () => {
    expect((await make({ client_id: 'c_1' })).client_id).toBe('c_1');
  });

  it('preenche o texto com os dados atuais e diz o que falta', async () => {
    const { id, client_id } = await make();
    const before = (await ask('GET', `/contracts/${id}`)).body;
    expect(before.missing).toEqual(['nome completo do cliente', 'CPF ou CNPJ do cliente', 'endereço do cliente', 'e-mail do cliente']);
    expect((await ask('PATCH', `/contracts/${id}`, { status: 'enviado' })).status).toBe(409);
    expect((await ask('PATCH', `/clients/${client_id}/legal`, { tax_id: '123' })).status).toBe(400);
    expect((await ask('PATCH', `/clients/${client_id}/legal`, LEGAL)).status).toBe(200);
    const { text, missing } = (await ask('GET', `/contracts/${id}`)).body;
    expect(missing).toEqual([]);
    for (const s of ['Ana Souza, CNPJ nº 11.222.333/0001-81', 'Fulano de Tal, CPF nº 529.982.247-25', '- Identidade visual: logo e paleta', '60 dias corridos', 'cinco mil reais e um centavo', 'pix@exemplo']) expect(text).toContain(s);
    // o centavo que sobra fica na primeira parcela
    expect(text.replace(/\u00a0/g, ' ')).toMatch(/R\$ 2\.500,01 na assinatura[\s\S]*R\$ 2\.500,00 na entrega/);
  });

  it('ao sair do rascunho, texto e dados congelam; voltar ao rascunho libera', async () => {
    const { id, client_id } = await make();
    await ask('PATCH', `/clients/${client_id}/legal`, LEGAL);
    await ask('PATCH', `/contracts/${id}`, { body: 'Contrato de {{cliente_nome}} com {{contratado_nome}}' });
    expect((await ask('PATCH', `/contracts/${id}`, { status: 'enviado' })).status).toBe(200);
    await ask('PUT', '/business', { contractor: { name: 'Empresa LTDA', tax_id: '11222333000181' } });
    expect((await ask('GET', `/contracts/${id}`)).body).toMatchObject({ text: 'Contrato de Ana Souza com Fulano de Tal', frozen: true });
    expect((await ask('PATCH', `/contracts/${id}`, { body: 'outro' })).status).toBe(409);
    await ask('PATCH', `/contracts/${id}`, { status: 'rascunho' });
    expect((await ask('GET', `/contracts/${id}`)).body).toMatchObject({ text: 'Contrato de Ana Souza com Empresa LTDA', frozen: false });
  });

  it('usa o modelo de Ajustes quando houver', async () => {
    await ask('PUT', '/business', { contract_model: 'Modelo revisado: {{valor_total}}' });
    const { id } = await make();
    expect((await ask('GET', `/contracts/${id}`)).body.text).toContain('Modelo revisado: R$');
  });

  it('os dados do cliente não aparecem na central nem no conector', async () => {
    const { client_id } = await make();
    await ask('PATCH', `/clients/${client_id}/legal`, LEGAL);
    const { body } = await ask('GET', `/clients/${client_id}`);
    expect(JSON.stringify(body)).not.toMatch(/11\.222\.333|Rua B/);
  });
});
