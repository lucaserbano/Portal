// O mesmo Worker atende quatro endereços, com regras diferentes:
//   app      pyle.…       o portal: API em /api, conector em /mcp
//   cliente  cliente.…    só as páginas públicas; login, conector e API privada não existem ali
//   agentes  agentes.…    só o conector dos agentes (/mcp e o login dele)
//   antigo   *.workers.dev  o endereço de antes (API na raiz, chave no cabeçalho). Só durante a
//                         transição do GitHub Pages: sai junto com workers_dev no wrangler.jsonc
import type { Env } from './index';

export type HostKind = 'app' | 'cliente' | 'agentes' | 'antigo';

export function hostKind(env: Env, url: string | URL): HostKind {
  const host = new URL(url).host;
  if (env.CLIENT_URL && host === new URL(env.CLIENT_URL).host) return 'cliente';
  if (env.AGENTS_URL && host === new URL(env.AGENTS_URL).host) return 'agentes';
  if (host.endsWith('.workers.dev')) return 'antigo';
  return 'app';
}

/** O que existe no endereço dos clientes (caminho já sem o /api) */
export const clientMay = (path: string) => /^\/(public\/|files\/|mimg$)/.test(path) && path !== '/public/login-image';

const HEADERS: Record<string, string> = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Strict-Transport-Security': 'max-age=31536000',
};

/** Cabeçalhos de segurança em toda resposta do Worker (os das páginas do app ficam em web/static/_headers) */
export function secured(res: Response) {
  const r = new Response(res.body, res);
  for (const [k, v] of Object.entries(HEADERS)) r.headers.set(k, v);
  const csp = r.headers.get('Content-Security-Policy');
  // página do app: a política completa vai dentro dela (web/vite.config.ts); aqui só o que não pode ir lá
  const html = r.headers.get('Content-Type')?.includes('html');
  if (!csp) r.headers.set('Content-Security-Policy', `${html ? '' : "default-src 'none'; "}frame-ancestors 'none'`);
  else if (!csp.includes('frame-ancestors')) r.headers.set('Content-Security-Policy', `${csp}; frame-ancestors 'none'`);
  if (!r.headers.has('Cache-Control') && r.headers.get('Content-Type')?.includes('json')) r.headers.set('Cache-Control', 'no-store');
  return r;
}
