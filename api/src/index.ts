// Entrada do Worker: conector do Claude (OAuth), API do portal e tarefas diárias
import { OAuthProvider, type OAuthHelpers } from '@cloudflare/workers-oauth-provider';
import { app } from './app';
import { authorize } from './oauth';
import { mcpHandler } from './mcp';
import { runBackup } from './backup';
import { syncPosts, syncTasks } from './caldav';
import { metaDaily } from './meta';

export interface Env {
  DB: D1Database;
  ALLOWED_ORIGINS: string;
  BACKUP_REPO: string;
  PASSWORD_HASH: string;
  GITHUB_TOKEN?: string;
  FILES: R2Bucket;
  FILE_KEY: string;
  FILES_QUOTA_BYTES: string;
  SITE_URL: string;
  LOGIN_USER: string;
  ICLOUD_EMAIL?: string;
  ICLOUD_APP_PASSWORD?: string;
  PYLE_CALENDAR?: string;
  OAUTH_KV: KVNamespace;
  OAUTH_PROVIDER: OAuthHelpers;
  RESEND_API_KEY?: string;
  NOTIFY_EMAIL?: string;
  META_TOKEN?: string;
  /** só para testes locais: outra base da Graph API */
  META_GRAPH?: string;
}

// ---------- Conector do Claude (MCP + OAuth) ----------
// O OAuthProvider fica na frente de tudo: /mcp exige token OAuth; /authorize é a página de senha;
// o resto (a API do portal) segue para o app Hono como antes.
const providers = new Map<string, OAuthProvider<Env>>();
function provider(origin: string) {
  let p = providers.get(origin);
  if (!p) {
    p = new OAuthProvider<Env>({
      apiRoute: '/mcp',
      apiHandler: mcpHandler,
      defaultHandler: {
        fetch: (request: Request, env: Env, ctx: ExecutionContext) =>
          new URL(request.url).pathname === '/authorize' ? authorize(request, env) : app.fetch(request, env, ctx),
      },
      authorizeEndpoint: '/authorize',
      tokenEndpoint: '/oauth/token',
      clientRegistrationEndpoint: '/oauth/register',
      scopesSupported: ['mcp:read', 'mcp:write', 'offline_access'],
      resourceMetadata: { resource: `${origin}/mcp`, authorization_servers: [origin] },
      requiredScopes: ['mcp:read'],
      clientIdMetadataDocumentEnabled: true,
      accessTokenTTL: 3600,
    } as any);
    providers.set(origin, p);
  }
  return p;
}

export default {
  fetch: (request: Request, env: Env, ctx: ExecutionContext) => provider(new URL(request.url).origin).fetch(request, env, ctx),
  async scheduled(_event: ScheduledController, env: Env, ctx: ExecutionContext) {
    ctx.waitUntil(runBackup(env).then((r) => console.log('backup', JSON.stringify(r))));
    ctx.waitUntil(syncTasks(env, env.SITE_URL).then((r) => console.log('sync', JSON.stringify(r))).catch((e) => console.log('sync', String(e))));
    ctx.waitUntil(syncPosts(env, env.SITE_URL).then((r) => console.log('posts', JSON.stringify(r))).catch((e) => console.log('posts', String(e))));
    ctx.waitUntil(metaDaily(env).then((r) => console.log('meta', JSON.stringify(r))).catch((e) => console.log('meta', String(e))));
  },
} satisfies ExportedHandler<Env>;
