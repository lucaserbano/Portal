# Restaurar o backup

O backup roda todo dia às 3h (Brasília) no repositório privado de dados. Cada dia é um commit.

- `dados/tabelas/*.json`: o banco inteiro, menos as sessões de login.
- `dados/arquivos.json`: a lista dos arquivos (capas, anexos, logotipos). Os arquivos em si ficam só no R2.

**Antes de tudo:** se o problema aconteceu há poucos dias, o próprio D1 volta no tempo sem usar o backup:
`npx wrangler d1 time-travel restore pyle-db --timestamp=<AAAA-MM-DDTHH:MM:SSZ>`

## Treinar num banco local (não toca em nada de verdade)

```sh
git clone <repositório de dados> /tmp/pyle-dados     # para um dia específico: git checkout <commit>
cd api
npx wrangler d1 migrations apply pyle-db --local --persist-to /tmp/pyle-treino
node scripts/restaurar.mjs /tmp/pyle-dados > /tmp/restaurar.sql   # mostra quantas linhas há em cada tabela
npx wrangler d1 execute pyle-db --local --persist-to /tmp/pyle-treino --file /tmp/restaurar.sql
npx wrangler d1 execute pyle-db --local --persist-to /tmp/pyle-treino --command "SELECT COUNT(*) FROM tasks"
rm -rf /tmp/pyle-dados /tmp/pyle-treino /tmp/restaurar.sql
```

## Restaurar de verdade

O SQL **apaga** o que está nas tabelas e recria as linhas do backup. Guarde antes o estado atual:

```sh
cd api
npx wrangler d1 export pyle-db --remote --output /tmp/antes.sql
npx wrangler d1 migrations apply pyle-db --remote
npx wrangler d1 execute pyle-db --remote --file /tmp/restaurar.sql
```

Depois, entre de novo no portal (as sessões não fazem parte do backup).
