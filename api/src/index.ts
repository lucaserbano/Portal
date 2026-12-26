// Entrada do Worker: conector do Claude (OAuth), API do portal e tarefas diárias
import { OAuthProvider, type OAuthHelpers } from '@cloudflare/workers-oauth-provider';
import { app } from './app';
import { authorize, redirectAllowed } from './oauth';
import { mcpHandler } from './mcp';
import { agentHandler } from './agent-tools';
import { runBackup } from './backup';
import { tick } from './agents';
import { askReading, pruneMail } from './caixa';
import { syncPosts, syncTasks } from './caldav';
import { metaDaily } from './meta';
import { pruneActivity } from './activity';
import { pruneChats } from './ai-usage';
import { clientMay, hostKind, secured } from './hosts';

export interface Env {
  DB: D1Database;
  ALLOWED_ORIGINS: string;
  BACKUP_REPO: string;
  PASSWORD_HASH: string;
  GITHUB_TOKEN?: string;
  FILES: R2Bucket;
  /** arquivos do app (web/build) */
  ASSETS: Fetcher;
  FILE_KEY: string;
  FILES_QUOTA_BYTES: string;
  /** endereço do portal (links para o dono) */
  SITE_URL: string;
  /** endereço das páginas dos clientes */
  CLIENT_URL: string;
  /** endereço do conector dos agentes */
  AGENTS_URL?: string;
  /** só no desenvolvimento: endereço do Vite */
  DEV_ORIGIN?: string;
  LOGIN_USER: string;
  ICLOUD_EMAIL?: string;
  ICLOUD_APP_PASSWORD?: string;
  PYLE_CALENDAR?: string;
  OAUTH_KV: KVNamespace;
  OAUTH_PROVIDER: OAuthHelpers;
  RESEND_API_KEY?: string;
  NOTIFY_EMAIL?: string;
  /** remetente dos e-mails, ex.: Ars <contato@…> (domínio verificado no Resend) */
  MAIL_FROM?: string;
  /** verificação contra robôs: chave pública e segredo (vazio = desligada) */
  TURNSTILE_SITE_KEY?: string;
  TURNSTILE_SECRET?: string;
  META_TOKEN?: string;
  /** tarefas agendadas do Claude: "trig_… sk-ant-oat01-…" (ver agents.ts) */
  FIRE_CARTEIRO?: string;
  FIRE_SECRETARIO?: string;
  FIRE_ARQUIVISTA?: string;
  FIRE_FINANCEIRO?: string;
  FIRE_CONTEUDISTA?: string;
  /** endereço da caixa da Ars (quem a lê é o GitHub: ver caixa.ts) */
  ARS_IMAP_USER?: string;
  /** só para testes locais: outra base da Graph API */
  META_GRAPH?: string;
  /** chave da API do Claude (paga por uso): só para a conversa dentro do site (ver ai.ts) */
  ANTHROPIC_API_KEY?: string;
  /** só para testes locais: um Claude de mentira no lugar de api.anthropic.com */
  CLAUDE_BASE?: string;
}

// ---------- Conector do Claude (MCP + OAuth) ----------
// O OAuthProvider fica na frente de tudo: /mcp exige token OAuth; /authorize é a página de senha;
// o resto (a API do portal) segue para o app Hono como antes.
const providers = new Map<string, OAuthProvider<Env>>();
function provider(origin: string, agents = false) {
  let p = providers.get(origin);
  if (!p) {
    p = new OAuthProvider<Env>({
      apiRoute: '/mcp',
      apiHandler: agents ? agentHandler : mcpHandler,
      defaultHandler: {
        fetch: (request: Request, env: Env, ctx: ExecutionContext) =>
          new URL(request.url).pathname === '/authorize' ? authorize(request, env) : agents ? notFound() : app.fetch(request, env, ctx),
      },
      authorizeEndpoint: '/authorize',
      tokenEndpoint: '/oauth/token',
      clientRegistrationEndpoint: '/oauth/register',
      scopesSupported: ['mcp:read', 'mcp:write', 'offline_access'],
      resourceMetadata: { resource: `${origin}/mcp`, authorization_servers: [origin] },
      requiredScopes: ['mcp:read'],
      clientIdMetadataDocumentEnabled: true,
      accessTokenTTL: 3600,
      clientRegistrationCallback: ({ clientMetadata }: { clientMetadata: Record<string, unknown> }) => {
        const uris = clientMetadata.redirect_uris;
        if (!Array.isArray(uris) || !uris.length || !uris.every(redirectAllowed)) return { code: 'invalid_redirect_uri', description: 'Este portal só aceita o Claude.' };
      },
    } as any);
    providers.set(origin, p);
  }
  return p;
}

const OAUTH = /^\/(mcp|authorize|oauth\/[a-z]+|\.well-known\/.+)$/;
const notFound = () => Response.json({ error: 'Não encontrado.' }, { status: 404 });

/** Decide o que cada endereço pode acessar (ver hosts.ts) e entrega às rotas, já sem o /api */
async function route(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  const url = new URL(request.url);
  if (url.protocol === 'http:' && !/^(localhost|127\.0\.0\.1|\[::1\]|.+\.localhost)$/.test(url.hostname)) {
    // página aberta sem criptografia vai para a segura; envio de dados é recusado (já trafegou às claras)
    if (!['GET', 'HEAD'].includes(request.method)) return Response.json({ error: 'Use https.' }, { status: 403 });
    url.protocol = 'https:';
    return new Response(null, { status: 301, headers: { Location: url.href } });
  }
  const kind = hostKind(env, url);
  // cópia do env: a biblioteca guarda nele os auxiliares do primeiro endereço usado e os repetiria nos outros
  if (kind === 'agentes') return OAUTH.test(url.pathname) ? provider(url.origin, true).fetch(request, { ...env }, ctx) : notFound();
  if (url.pathname.startsWith('/api/')) {
    url.pathname = url.pathname.slice(4);
    if (kind === 'cliente' && !clientMay(url.pathname)) return notFound();
    return app.fetch(new Request(url, request), env, ctx);
  }
  if (kind === 'antigo' || (kind === 'app' && OAUTH.test(url.pathname))) return provider(url.origin).fetch(request, { ...env }, ctx);
  if (OAUTH.test(url.pathname) || !['GET', 'HEAD'].includes(request.method)) return notFound();
  return page(request, env, url);
}

/** Arquivo do app ou, numa rota como /clientes/x, a página que carrega o app */
async function page(request: Request, env: Env, url: URL) {
  const file = await env.ASSETS.fetch(request);
  if (url.pathname.startsWith('/_app/immutable/')) {
    // nome único por versão: o que existe fica guardado para sempre; o que falta (aba aberta durante uma
    // publicação) não pode ficar, senão o app quebra naquele aparelho
    const r = new Response(file.body, file);
    r.headers.set('Cache-Control', file.status < 400 ? 'public, max-age=31536000, immutable' : 'no-store');
    return r;
  }
  if (file.status !== 404 || /\.[a-z0-9]+$/i.test(url.pathname)) return file;
  return env.ASSETS.fetch(new Request(new URL('/', url), request));
}

export default {
  fetch: async (request: Request, env: Env, ctx: ExecutionContext) => secured(await route(request, env, ctx)),
  async scheduled(event: ScheduledController, env: Env, ctx: ExecutionContext) {
    // 10 minutos antes de cada rodada do carteiro, a caixa da Ars é lida; depois vêm os horários dos agentes; o resto é da madrugada
    if (event.cron === '50 9,14,17,21 * * *') return void ctx.waitUntil(askReading(env));
    if (event.cron !== '0 6 * * *') return void ctx.waitUntil(tick(env, new Date(event.scheduledTime)));
    ctx.waitUntil(runBackup(env).then((r) => console.log('backup', JSON.stringify(r))));
    ctx.waitUntil(syncTasks(env, env.SITE_URL).then((r) => console.log('sync', JSON.stringify(r))).catch((e) => console.log('sync', String(e))));
    ctx.waitUntil(syncPosts(env, env.SITE_URL).then((r) => console.log('posts', JSON.stringify(r))).catch((e) => console.log('posts', String(e))));
    ctx.waitUntil(pruneActivity(env));
    ctx.waitUntil(pruneMail(env));
    ctx.waitUntil(pruneChats(env));
    ctx.waitUntil(metaDaily(env).then((r) => console.log('meta', JSON.stringify(r))).catch((e) => console.log('meta', String(e))));
  },
} satisfies ExportedHandler<Env>;
