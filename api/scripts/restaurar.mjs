// Transforma o backup (dados/tabelas/*.json) em SQL para o D1. Ver RESTAURAR.md.
// Uso:  node scripts/restaurar.mjs <pasta do pyle-dados> > restaurar.sql

const PIECE = 30_000; // o D1 aceita até 100 KB por comando: textos longos entram em pedaços
const lit = (v) => (v === null || v === undefined ? 'NULL' : typeof v === 'number' ? String(v) : `'${String(v).replaceAll("'", "''")}'`);

/** { tabela: [linhas] } → lista de comandos SQL. Apaga o que houver nas tabelas e recria as linhas. */
export function toSql(tables) {
  const out = ['PRAGMA defer_foreign_keys = on'];
  for (const t of Object.keys(tables)) out.push(`DELETE FROM "${t}"`);
  for (const [t, rows] of Object.entries(tables)) {
    for (const row of rows) {
      const long = Object.entries(row).filter(([, v]) => typeof v === 'string' && v.length > PIECE);
      const first = Object.fromEntries(Object.entries(row).map(([k, v]) => [k, long.some(([l]) => l === k) ? '' : v]));
      out.push(`INSERT INTO "${t}" (${Object.keys(first).map((k) => `"${k}"`).join(', ')}) VALUES (${Object.values(first).map(lit).join(', ')})`);
      for (const [k, v] of long)
        for (let i = 0; i < v.length; ) {
          // não corta um emoji (par substituto) no meio
          let end = Math.min(v.length, i + PIECE);
          if (end < v.length && /[\uD800-\uDBFF]/.test(v[end - 1])) end--;
          out.push(`UPDATE "${t}" SET "${k}" = "${k}" || ${lit(v.slice(i, end))} WHERE rowid = (SELECT MAX(rowid) FROM "${t}")`);
          i = end;
        }
    }
  }
  return out;
}

if (typeof process !== 'undefined' && process.argv?.[1]?.endsWith('restaurar.mjs')) {
  const { readdirSync, readFileSync } = await import('node:fs');
  const { join } = await import('node:path');
  const dir = join(process.argv[2] ?? '.', 'dados', 'tabelas');
  const tables = Object.fromEntries(readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => [f.slice(0, -5), JSON.parse(readFileSync(join(dir, f), 'utf8'))]));
  process.stdout.write(toSql(tables).join(';\n') + ';\n');
  for (const [t, r] of Object.entries(tables)) process.stderr.write(`${t}: ${r.length}\n`);
}
