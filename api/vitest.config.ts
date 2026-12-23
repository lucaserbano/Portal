import { cloudflareTest, readD1Migrations } from '@cloudflare/vitest-plugin';
import { defineConfig } from 'vitest/config';

// Os valores são declarados aqui, e não lidos do wrangler.jsonc/.dev.vars, de propósito:
// os testes nunca podem usar a senha do iCloud nem o token da Meta de verdade.
export default defineConfig({
  plugins: [
    cloudflareTest(async () => ({
      main: './src/index.ts',
      miniflare: {
        compatibilityDate: '2026-11-01',
        compatibilityFlags: ['global_fetch_strictly_public'],
        // OLD_DB: só para testar a passagem de uma versão do banco para a outra
        d1Databases: ['DB', 'OLD_DB'],
        r2Buckets: ['FILES'],
        kvNamespaces: ['OAUTH_KV'],
        // os arquivos do app, de mentira: existem só a página inicial e um ícone
        serviceBindings: {
          ASSETS: (req: { url: string }) => {
            const path = new URL(req.url).pathname;
            const found = ({ '/': ['APP', 'text/html'], '/icon-192.png': ['PNG', 'image/png'], '/_app/immutable/novo.js': ['JS', 'text/javascript'] } as Record<string, string[]>)[path];
            return found ? new Response(found[0], { headers: { 'Content-Type': found[1] } }) : new Response(null, { status: 404 });
          },
        },
        bindings: {
          TEST_MIGRATIONS: await readD1Migrations('./migrations'),
          ALLOWED_ORIGINS: 'https://lucaserbano.github.io',
          BACKUP_REPO: 'teste/teste',
          FILES_QUOTA_BYTES: '5368709120',
          SITE_URL: 'https://pyle.teste',
          CLIENT_URL: 'https://cliente.teste',
          AGENTS_URL: 'https://agentes.teste',
          LOGIN_USER: 'pyle',
          FILE_KEY: 'chave-de-teste',
          // senha "teste-local" (100.000 iterações, como em produção)
          PASSWORD_HASH: 'pbkdf2$100000$c2FsLWZpeG8tZGUtdGVzdGU=$O9QubsrhSyIjLA5Yv0LP1qvCU8E551pSirHsHNC5ORI=',
        },
      },
    })),
  ],
  test: { setupFiles: ['./test/setup.ts'] },
});
