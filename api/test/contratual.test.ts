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
