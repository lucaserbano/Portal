# πύλη

Portal de trabalho: quadros e tarefas, formulários, agenda, conteúdo para social media e páginas para clientes.

- `web/`: interface (SvelteKit estático)
- `api/`: Cloudflare Worker (API, conector do Claude e a própria interface), com D1 e R2
- `redirect/`: página que leva os endereços antigos ao novo

Nenhum dado pessoal fica neste repositório. Os dados vivem no Cloudflare D1, com backup diário num repositório privado (ver `RESTAURAR.md`).

## Desenvolver

```sh
cd api && npm ci && npm run db:migrate:local && npm run dev   # API em localhost:8787
cd web && npm ci && npm run dev                               # interface em localhost:5173
```

`npm test` e `npm run check` em `api/`; `npm run check` em `web/`. Um push na `main` testa e publica.
