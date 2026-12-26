// O que o Claude pode ler e propor dentro do site: as ferramentas do conector (mcp.ts) e mais as de roteiro, tema e métricas.
// As que não são readOnly nunca rodam sozinhas: viram uma proposta com a prévia montada aqui (ver ai.ts).
import type { Env } from './index';
import { type Row, line } from './lib/base';
import { S, TOOLS, type Tool, call, str } from './mcp';
import { lastDays, metricsFor } from './meta';

const FORMAT = { type: 'string', enum: ['reels', 'carrossel', 'estatico', 'stories', 'outro'] };
const PERIOD = { type: 'integer', enum: [7, 30, 90], description: 'últimos dias' };
const SERIES = { alcance: ['Alcance por dia', 'numero'], seguidores: ['Seguidores por dia', 'numero'], investimento: ['Investimento em anúncios por dia', 'dinheiro'] } as const;

async function metrics(env: Env, id: unknown, dias: number) {
  const cl = await env.DB.prepare('SELECT * FROM clients WHERE id = ?').bind(String(id)).first<Row>();
  if (!cl) throw new Error('Cliente não encontrado.');
  const m = await metricsFor(env, cl, lastDays(dias));
  if (!m) throw new Error('Este cliente não tem conta do Instagram nem de anúncios ligada.');
  return m;
}
const must = async (env: Env, table: 'scripts' | 'themes', id: unknown, name: string) => {
  if (!(await env.DB.prepare(`SELECT 1 FROM ${table} WHERE id = ?`).bind(String(id)).first())) throw new Error(`${name} não encontrado.`);
};
const patch = (o: Record<string, unknown>) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));

const EXTRA: Tool[] = [
  {
    name: 'ler_roteiro',
    description: 'Lê um roteiro completo: texto em markdown, legenda, hashtags, formato, status e tema.',
    inputSchema: S({ id: str('id do roteiro') }, ['id']),
    readOnly: true,
    run: async (a, env, ctx) => {
      const { script: s } = await call(env, ctx, 'GET', `/scripts/${encodeURIComponent(a.id)}`);
      return { id: s.id, cliente_id: s.client_id, cliente: s.client_name, titulo: s.title, tema: s.theme_title, formato: s.format, status: s.status, texto_md: s.body_md, legenda: s.caption, hashtags: s.hashtags };
    },
  },
  {
    name: 'atualizar_roteiro',
    description: 'Altera um roteiro. texto_md troca o texto inteiro: leia antes com ler_roteiro e mande o texto completo, não só o trecho novo. Use **negrito** para seções, sem títulos #.',
    inputSchema: S({ id: str('id do roteiro'), titulo: { type: 'string' }, texto_md: { type: 'string' }, legenda: { type: 'string' }, hashtags: { type: 'string' } }, ['id']),
    run: async (a, env, ctx) => {
      await must(env, 'scripts', a.id, 'Roteiro');
      await call(env, ctx, 'PATCH', `/scripts/${a.id}`, patch({ title: a.titulo, body_md: a.texto_md, caption: a.legenda, hashtags: a.hashtags }));
      return { ok: true };
    },
  },
  {
    name: 'atualizar_tema',
    description: 'Altera um tema do banco de temas: título, formato, linha editorial ou ideia.',
    inputSchema: S({ id: str('id do tema (de ler_cliente)'), titulo: { type: 'string' }, formato: FORMAT, pilar: { type: 'string' }, ideia: { type: 'string' } }, ['id']),
    run: async (a, env, ctx) => {
      await must(env, 'themes', a.id, 'Tema');
      await call(env, ctx, 'PATCH', `/themes/${a.id}`, patch({ title: a.titulo, format: a.formato, pillar: a.pilar, notes: a.ideia }));
      return { ok: true };
    },
  },
  {
    name: 'ler_metricas',
    description: 'Números do Instagram e dos anúncios de um cliente, com o período anterior para comparar, as séries por dia e os melhores posts.',
    inputSchema: S({ cliente_id: str('id do cliente'), dias: PERIOD }, ['cliente_id', 'dias']),
    readOnly: true,
    run: async (a, env) => {
      const { ig, ads, label } = await metrics(env, a.cliente_id, a.dias);
      const days = (l?: { d: string; v: number }[]) => (l ?? []).map((p) => `${p.d}: ${p.v}`);
      return {
        periodo: label,
        instagram: ig && (ig.error ? { erro: ig.error } : {
          seguidores: ig.followers, novos_seguidores: ig.new_followers, novos_no_periodo_anterior: ig.new_followers_prev, posts: ig.posts, totais: ig.totals, periodo_anterior: ig.prev,
          alcance_por_dia: days(ig.series?.reach), seguidores_por_dia: days(ig.series?.followers),
          melhores_posts: (ig.top ?? []).slice(0, 8).map((t) => ({ legenda: line(t.caption, 140), tipo: t.type, quando: t.timestamp, alcance: t.reach, visualizacoes: t.views, curtidas: t.likes, comentarios: t.comments, salvos: t.saves, compartilhamentos: t.shares })),
        }),
        anuncios: ads && (ads.error ? { erro: ads.error } : { moeda: ads.currency, totais: ads.totals, periodo_anterior: ads.prev, campanhas: (ads.campaigns ?? []).slice(0, 12), investimento_por_dia: days(ads.series) }),
      };
    },
  },
  {
    name: 'mostrar_grafico',
    description: 'Desenha na conversa um gráfico por dia com os números reais do cliente. Use quando a evolução no tempo importar para a resposta.',
    inputSchema: S({ cliente_id: str('id do cliente'), serie: { type: 'string', enum: Object.keys(SERIES) }, dias: PERIOD, titulo: str('título curto do gráfico') }, ['cliente_id', 'serie', 'dias', 'titulo']),
    readOnly: true,
    run: async (a, env) => {
      const { ig, ads } = await metrics(env, a.cliente_id, a.dias);
      const pontos = a.serie === 'alcance' ? ig?.series?.reach : a.serie === 'seguidores' ? ig?.series?.followers : ads?.series;
      if (!pontos?.length) throw new Error('Não há dados dessa série no período.');
      return { mostrado: true, grafico: { titulo: line(a.titulo, 120), serie: a.serie, unidade: SERIES[a.serie as keyof typeof SERIES][1], moeda: ads?.currency, pontos } };
    },
  },
];

/** Ordem fixa: faz parte do que o cache guarda */
export const AI_TOOLS: Tool[] = [...TOOLS, ...EXTRA];

/** Confere a entrada com o formato da ferramenta. null = certa; senão, o que está errado. */
export function invalid(schema: Row, v: any, at = 'entrada'): string | null {
  if (schema.enum && !schema.enum.includes(v)) return `${at}: use um destes valores: ${schema.enum.join(', ')}`;
  switch (schema.type) {
    case 'object': {
      if (!v || typeof v !== 'object' || Array.isArray(v)) return `${at}: precisa ser um objeto`;
      for (const k of schema.required ?? []) if (v[k] === undefined) return `${at}: falta ${k}`;
      for (const k of Object.keys(v)) {
        if (!Object.hasOwn(schema.properties, k)) return `${at}: campo desconhecido ${k}`;
        const e = invalid(schema.properties[k], v[k], k);
        if (e) return e;
      }
      return null;
    }
    case 'array': {
      if (!Array.isArray(v)) return `${at}: precisa ser uma lista`;
      for (const x of v) {
        const e = schema.items && invalid(schema.items, x, at);
        if (e) return e;
      }
      return null;
    }
    case 'integer':
      return Number.isInteger(v) ? null : `${at}: precisa ser um número inteiro`;
    case 'number':
      return typeof v === 'number' && Number.isFinite(v) ? null : `${at}: precisa ser um número`;
    default:
      return typeof v === schema.type ? null : `${at}: tipo errado (esperado: ${schema.type})`;
  }
}

// ---------- Prévia do que uma proposta vai fazer ----------
export type Preview = { titulo: string; linhas: [string, string][] };
const LABEL: Record<string, string> = {
  quadro_id: 'quadro', coluna_id: 'card', cliente_id: 'cliente', tema_id: 'tema', titulo: 'título', descricao_md: 'descrição', inicio: 'início', fim: 'fim', prazo: 'prazo', prioridade: 'prioridade',
  checklist: 'checklist', adicionar_checklist: 'novos itens do checklist', marcar_feitos: 'itens marcados como feitos', concluida: 'concluída', formato: 'formato', texto_md: 'texto', legenda: 'legenda',
  hashtags: 'hashtags', pilar: 'linha editorial', ideia: 'ideia', temas: 'temas', dia_inteiro: 'dia inteiro', lembrete_min: 'lembrete (minutos antes)', local: 'local', notas: 'notas',
};
const TABLE: Record<string, [string, string]> = { quadro_id: ['boards', 'name'], coluna_id: ['lists', 'name'], cliente_id: ['clients', 'name'], tema_id: ['themes', 'title'], marcar_feitos: ['checklist_items', 'text'] };
const HEAD: Record<string, [string, string?]> = {
  criar_tarefa: ['Criar a tarefa'], criar_evento: ['Criar o evento'], criar_roteiro: ['Criar o roteiro'], criar_temas: ['Criar temas'],
  atualizar_tarefa: ['Alterar a tarefa', 'tasks'], atualizar_roteiro: ['Alterar o roteiro', 'scripts'], atualizar_tema: ['Alterar o tema', 'themes'],
};

/** Tudo que vai mudar, por extenso e com nomes no lugar de ids: é o que o dono confere antes de confirmar */
export async function preview(env: Env, name: string, a: Row): Promise<Preview> {
  const nameOf = async (table: string, col: string, id: unknown) => {
    const r = await env.DB.prepare(`SELECT ${col} AS n FROM ${table} WHERE id = ?`).bind(String(id)).first<{ n: string }>();
    return r?.n ?? `não encontrado (${id})`;
  };
  const [verb, target] = HEAD[name] ?? [name];
  const what = target ? await nameOf(target, 'title', a.id) : a.titulo;
  const linhas: [string, string][] = [];
  for (const [k, v] of Object.entries(a)) {
    if (k === 'id' || v === undefined || (k === 'titulo' && !target)) continue;
    let text: string;
    if (k === 'temas') text = (v as Row[]).map((t) => [`${t.titulo}${t.formato ? ` (${t.formato})` : ''}`, t.pilar, t.ideia].filter(Boolean).join('\n')).join('\n\n');
    else if (TABLE[k]) text = (await Promise.all((Array.isArray(v) ? v : [v]).map((id) => nameOf(...TABLE[k], id)))).join('\n');
    else if (Array.isArray(v)) text = v.join('\n');
    else text = v === true ? 'sim' : v === false ? 'não' : String(v);
    linhas.push([LABEL[k] ?? k, text || '(vazio)']);
  }
  // troca de texto inteiro: o atual fica à vista (e guardado na conversa)
  const old = name === 'atualizar_roteiro' && a.texto_md !== undefined ? ['scripts', 'body_md'] : name === 'atualizar_tarefa' && a.descricao_md !== undefined ? ['tasks', 'description_md'] : null;
  if (old) {
    const cur = await nameOf(old[0], old[1], a.id);
    if (cur) linhas.push(['texto atual, que será trocado', cur]);
  }
  return { titulo: what ? `${verb} “${what}”` : verb, linhas };
}
