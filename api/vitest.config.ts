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
        d1Databases: ['DB'],
        r2Buckets: ['FILES'],
        kvNamespaces: ['OAUTH_KV'],
        bindings: {
          TEST_MIGRATIONS: await readD1Migrations('./migrations'),
          ALLOWED_ORIGINS: 'https://lucaserbano.github.io',
          BACKUP_REPO: 'teste/teste',
          FILES_QUOTA_BYTES: '5368709120',
          SITE_URL: 'https://pyle.teste',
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
