// Backup diário no repositório PRIVADO (BACKUP_REPO), num commit só:
//   *.md                   para ler
//   dados/tabelas/*.json   o banco inteiro, para restaurar (scripts/restaurar.mjs; passo a passo em RESTAURAR.md)
//   dados/arquivos.json    a lista dos arquivos do R2 (os arquivos em si não entram)
import type { Env } from './index';
import { formsMarkdown } from './forms';
import { socialMarkdown } from './social';
import { mindmapsMarkdown } from './mindmaps';

type Row = Record<string, any>;

const fmt = (ts: number | null) =>
  ts ? new Date(ts * 1000).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' }) : '';

const slug = (s: string) =>
  s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

function taskMd(t: Row, checklist: Row[]) {
  const meta = [
    t.priority && `prioridade: ${t.priority}`,
    t.start_at && `início: ${fmt(t.start_at)}`,
    t.due_at && `prazo: ${fmt(t.due_at)}`,
    t.done_at && `concluída: ${fmt(t.done_at)}`,
  ].filter(Boolean);
  let md = `### ${t.done_at ? '[x]' : '[ ]'} ${t.title}\n`;
  if (meta.length) md += `\n_${meta.join('; ')}_\n`;
  if (t.description_md) md += `\n${t.description_md}\n`;
  const items = checklist.filter((c) => c.task_id === t.id);
  if (items.length) {
    md += '\n' + items.map((c) => `- [${c.done ? 'x' : ' '}] ${c.text}${c.weight === 2 || c.weight === 3 ? ` (×${c.weight})` : ''}`).join('\n') + '\n';
  }
  return md + '\n';
}

export async function buildMarkdownFiles(env: Env) {
  const boards = (await env.DB.prepare('SELECT * FROM boards WHERE archived = 0 ORDER BY position').all()).results;
  const lists = (await env.DB.prepare('SELECT * FROM lists ORDER BY position').all()).results;
  const placed = (
    await env.DB.prepare(
      `SELECT t.*, p.board_id, p.list_id, p.position AS pos FROM tasks t
       JOIN task_placements p ON p.task_id = t.id ORDER BY p.position`,
    ).all()
  ).results;
  const inbox = (
    await env.DB.prepare(
      'SELECT * FROM tasks WHERE id NOT IN (SELECT task_id FROM task_placements) ORDER BY created_at',
    ).all()
  ).results;

  const checklist = (await env.DB.prepare('SELECT task_id, text, weight, done FROM checklist_items ORDER BY position').all()).results;
  const files: Record<string, string> = {};
  for (const b of boards) {
    let md = `# ${b.name}\n\n`;
    for (const l of lists.filter((l) => l.board_id === b.id)) {
      md += `## ${l.name}\n\n`;
      for (const t of placed.filter((t) => t.list_id === l.id)) md += taskMd(t, checklist);
    }
    const loose = placed.filter((t) => t.board_id === b.id && !t.list_id);
    if (loose.length) {
      md += `## (sem card)\n\n`;
      for (const t of loose) md += taskMd(t, checklist);
    }
    files[`boards/${slug(String(b.name))}.md`] = md;
  }
  files['inbox.md'] = `# Inbox\n\n` + inbox.map((t) => taskMd(t, checklist)).join('');
  Object.assign(files, await formsMarkdown(env), await socialMarkdown(env), await mindmapsMarkdown(env));
  return files;
}

// Fora do backup: chaves de acesso (não servem para restaurar), o controle do próprio D1 e quem escreveu para a caixa da Ars
// (com o texto até o carteiro ler; sai do banco em 60 dias, mas ficaria para sempre no histórico do Git).
// As conversas com o Claude saem do banco em 30 dias e, pelo mesmo motivo, também não vão
const SKIP = ['sessions', 'login_attempts', 'unlock_attempts', 'd1_migrations', 'mail_seen', 'ai_chats', 'ai_messages', 'ai_calls'];

async function dataFiles(env: Env) {
  const files: Record<string, string> = {};
  const names = (
    await env.DB.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' ORDER BY name").all<{ name: string }>()
  ).results
    .map((r) => r.name)
    .filter((n) => !SKIP.includes(n));
  const all = await env.DB.batch<Row>(names.map((n) => env.DB.prepare(`SELECT * FROM "${n}" ORDER BY rowid`)));
  for (const [i, n] of names.entries()) {
    const rows = all[i].results;
    // uma linha por registro: o histórico do Git mostra o que mudou
    files[`dados/tabelas/${n}.json`] = `[${rows.map((r) => `\n${JSON.stringify(r)}`).join(',')}\n]\n`;
  }
  const objects: Row[] = [];
  let cursor: string | undefined;
  do {
    const r = await env.FILES.list({ cursor });
    for (const o of r.objects) objects.push({ key: o.key, size: o.size, etag: o.etag });
    cursor = r.truncated ? r.cursor : undefined;
  } while (cursor);
  files['dados/arquivos.json'] = JSON.stringify(objects, null, 1) + '\n';
  return files;
}

/** Identificador que o Git dá a um arquivo: compara sem baixar o conteúdo */
async function gitSha(content: string) {
  const body = new TextEncoder().encode(content);
  const head = new TextEncoder().encode(`blob ${body.length}\0`);
  const all = new Uint8Array(head.length + body.length);
  all.set(head);
  all.set(body, head.length);
  return [...new Uint8Array(await crypto.subtle.digest('SHA-1', all))].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export async function runBackup(env: Env): Promise<{ ok: boolean; written?: number; error?: string }> {
  if (!env.GITHUB_TOKEN) return { ok: false, error: 'GITHUB_TOKEN ausente' };
  const gh = async <T>(path: string, method = 'GET', body?: unknown): Promise<T> => {
    const r = await fetch(`https://api.github.com/repos/${env.BACKUP_REPO}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${env.GITHUB_TOKEN}`,
        Accept: 'application/vnd.github+json',
        'User-Agent': 'pyle-backup',
        'X-GitHub-Api-Version': '2022-11-28',
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (!r.ok) throw new Error(`${method} ${path || 'repositório'}: ${r.status} ${(await r.text()).slice(0, 300)}`);
    return (await r.json()) as T;
  };
  try {
    // Trava de segurança: nunca gravar dados num repositório público.
    const repo = await gh<{ private: boolean; default_branch: string }>('');
    if (!repo.private) return { ok: false, error: `${env.BACKUP_REPO} está público: backup cancelado` };

    const files = { ...(await buildMarkdownFiles(env)), ...(await dataFiles(env)) };
    files['README.md'] =
      `# πύλη: backup\n\nBackup automático e diário do portal. Os \`.md\` são para ler; \`dados/\` serve para restaurar.\n` +
      `Repositório privado. Última execução: ${fmt(Math.floor(Date.now() / 1000))}.\n`;

    const branch = `heads/${repo.default_branch}`;
    const parent = (await gh<{ object: { sha: string } }>(`/git/ref/${branch}`)).object.sha;
    const base = (await gh<{ tree: { sha: string } }>(`/git/commits/${parent}`)).tree.sha;
    const cur = new Map((await gh<{ tree: { path: string; sha: string }[] }>(`/git/trees/${base}?recursive=1`)).tree.map((f) => [f.path, f.sha]));
    const changed: { path: string; mode: string; type: string; content: string }[] = [];
    for (const [path, content] of Object.entries(files)) if (cur.get(path) !== (await gitSha(content))) changed.push({ path, mode: '100644', type: 'blob', content });
    if (!changed.length) return { ok: true, written: 0 };
    const tree = (await gh<{ sha: string }>('/git/trees', 'POST', { base_tree: base, tree: changed })).sha;
    const commit = (await gh<{ sha: string }>('/git/commits', 'POST', { message: `backup: ${changed.length} arquivos`, tree, parents: [parent] })).sha;
    await gh(`/git/refs/${branch}`, 'PATCH', { sha: commit });
    return { ok: true, written: changed.length };
  } catch (e) {
    return { ok: false, error: String((e as Error).message) };
  }
}
