import { createExecutionContext, env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { AI_TOOLS, invalid, preview } from '../src/ai-tools';
import { TOKEN, now, seedClient } from './helpers';

const tool = (n: string) => AI_TOOLS.find((t) => t.name === n)!;
const run = (n: string, a: object) => tool(n).run(a, env, createExecutionContext()) as Promise<any>;
beforeEach(async () => {
  await seedClient();
  await env.DB.batch(['script_images', 'scripts', 'checklist_items', 'meta_cache', 'boards'].map((t) => env.DB.prepare(`DELETE FROM ${t}`)));
  await env.DB.batch([
    env.DB.prepare("UPDATE clients SET tax_id = 'CPF-SECRETO', address = 'ENDERECO-SECRETO', legal_name = 'NOME-CIVIL', access_code_hash = 'HASH', manual_summary = 'Tom sóbrio' WHERE id = 'c_1'"),
    env.DB.prepare("INSERT INTO scripts (id, client_id, theme_id, title, format, body_md, created_at, updated_at) VALUES ('s_1', 'c_1', 'th_1', 'Roteiro A', 'reels', 'Texto antigo', 1, 1)"),
    env.DB.prepare("INSERT INTO boards (id, name, position, created_at) VALUES ('b_1', 'Quadro Ars', 1, 1)"),
  ]);
});

describe('ferramentas da conversa', () => {
  it('toda ferramenta tem formato fechado, e os nomes não se repetem', () => {
    expect(new Set(AI_TOOLS.map((t) => t.name)).size).toBe(AI_TOOLS.length);
    for (const t of AI_TOOLS) expect(t.inputSchema).toMatchObject({ type: 'object', additionalProperties: false });
    // só estas alteram algo: ferramenta nova que escreve precisa entrar aqui de propósito
    expect(AI_TOOLS.filter((t) => !t.readOnly).map((t) => t.name).sort()).toEqual(['atualizar_roteiro', 'atualizar_tarefa', 'atualizar_tema', 'criar_evento', 'criar_roteiro', 'criar_tarefa', 'criar_temas']);
  });

  it('aponta entrada fora do formato', () => {
    const s = tool('criar_temas').inputSchema;
    expect(invalid(s, { cliente_id: 'c_1', temas: [{ titulo: 'A', formato: 'reels' }] })).toBeNull();
    expect(invalid(s, { temas: [] })).toMatch(/cliente_id/);
    expect(invalid(s, { cliente_id: 'c_1', temas: 'x' })).toMatch(/temas/);
    expect(invalid(s, { cliente_id: 'c_1', temas: [{ formato: 'reels' }] })).toMatch(/titulo/);
    expect(invalid(s, { cliente_id: 'c_1', temas: [{ titulo: 'A', formato: 'filme' }] })).toMatch(/formato/);
    expect(invalid(s, { cliente_id: 'c_1', temas: [], extra: 1 })).toMatch(/extra/);
    expect(invalid(s, null)).toBeTruthy();
  });

  it('nada pessoal nem código de link chega ao Claude', async () => {
    const out = JSON.stringify([await run('ler_cliente', { id: 'c_1' }), await run('listar_clientes', {}), await run('ler_roteiro', { id: 's_1' })]);
    for (const x of ['CPF-SECRETO', 'ENDERECO-SECRETO', 'NOME-CIVIL', 'HASH', TOKEN('a'), TOKEN('b')]) expect(out).not.toContain(x);
    expect(out).toContain('Tom sóbrio');
  });

  it('roteiro: lê e altera só o que foi pedido', async () => {
    expect(await run('ler_roteiro', { id: 's_1' })).toMatchObject({ titulo: 'Roteiro A', texto_md: 'Texto antigo', cliente_id: 'c_1', tema: 'Tema 1' });
    await run('atualizar_roteiro', { id: 's_1', texto_md: 'Novo', legenda: 'L' });
    expect(await env.DB.prepare("SELECT title, body_md, caption FROM scripts WHERE id = 's_1'").first()).toEqual({ title: 'Roteiro A', body_md: 'Novo', caption: 'L' });
    await expect(run('atualizar_roteiro', { id: 'nao', texto_md: 'x' })).rejects.toThrow(/não encontrado/);
    await run('atualizar_tema', { id: 'th_1', ideia: 'melhor' });
    expect(await env.DB.prepare("SELECT title, notes FROM themes WHERE id = 'th_1'").first()).toEqual({ title: 'Tema 1', notes: 'melhor' });
    await expect(run('atualizar_tema', { id: 'nao', ideia: 'x' })).rejects.toThrow(/não encontrado/);
  });

  it('prévia: conteúdo inteiro, nomes no lugar de ids e o texto que será trocado', async () => {
    const long = 'a'.repeat(9000);
    const p = await preview(env, 'atualizar_roteiro', { id: 's_1', texto_md: long });
    expect(p.titulo).toBe('Alterar o roteiro “Roteiro A”');
    expect(p.linhas).toEqual([['texto', long], ['texto atual, que será trocado', 'Texto antigo']]);
    const q = await preview(env, 'criar_tarefa', { titulo: 'Ligar', quadro_id: 'b_1', checklist: ['um', 'dois'] });
    expect(q.titulo).toBe('Criar a tarefa “Ligar”');
    expect(q.linhas).toEqual([['quadro', 'Quadro Ars'], ['checklist', 'um\ndois']]);
    expect((await preview(env, 'criar_temas', { cliente_id: 'c_1', temas: [{ titulo: 'A', formato: 'reels', ideia: 'i' }] })).linhas).toEqual([['cliente', 'Cliente Teste'], ['temas', 'A (reels)\ni']]);
    expect((await preview(env, 'atualizar_tarefa', { id: 't_vis', concluida: true })).titulo).toBe('Alterar a tarefa “Tarefa visível”');
    // id que não existe aparece como tal, em vez de sumir
    expect((await preview(env, 'criar_tarefa', { titulo: 'X', quadro_id: 'b_9' })).linhas).toEqual([['quadro', 'não encontrado (b_9)']]);
  });

  it('gráfico usa os números guardados, nunca os do Claude', async () => {
    e_metrics();
    const { since, until } = (await import('../src/meta')).lastDays(30);
    await env.DB.prepare("UPDATE clients SET ig_user_id = '12345' WHERE id = 'c_1'").run();
    const m = { since, until, days: 30, label: 'x', ig: { username: 'u', followers: 10, totals: { reach: 5 }, prev: {}, posts: 1, series: { reach: [{ d: since, v: 3 }], followers: [] }, top: [] }, ads: null, fetched_at: now() };
    await env.DB.prepare('INSERT INTO meta_cache (client_id, key, json, fetched_at) VALUES (?, ?, ?, ?)').bind('c_1', `m:${since}:${until}:12345:`, JSON.stringify(m), now()).run();
    const g = await run('mostrar_grafico', { cliente_id: 'c_1', serie: 'alcance', dias: 30, titulo: 'Alcance' });
    expect(g).toMatchObject({ mostrado: true, grafico: { titulo: 'Alcance', serie: 'alcance', pontos: [{ d: since, v: 3 }] } });
    await expect(run('mostrar_grafico', { cliente_id: 'c_1', serie: 'investimento', dias: 30, titulo: 'x' })).rejects.toThrow(/não há/i);
    expect(await run('ler_metricas', { cliente_id: 'c_1', dias: 30 })).toMatchObject({ instagram: { totais: { reach: 5 }, alcance_por_dia: [`${since}: 3`] } });
  });
});
function e_metrics() {
  (env as any).META_TOKEN = 'x';
}
