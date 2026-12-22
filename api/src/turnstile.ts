// Turnstile (Cloudflare): confere que quem envia é uma pessoa. Só liga com as duas chaves: sem a pública,
// a página não mostra a verificação e ninguém conseguiria enviar.
import type { Env } from './index';

/** null = pode seguir; texto = mensagem de erro para mostrar */
export async function humanCheck(env: Env, response: unknown, ip: string | undefined): Promise<string | null> {
  if (!env.TURNSTILE_SECRET || !env.TURNSTILE_SITE_KEY) return null;
  const fail = 'Não consegui confirmar que você é uma pessoa. Recarregue a página e tente de novo.';
  if (typeof response !== 'string' || !response || response.length > 2048) return fail;
  try {
    const r = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ secret: env.TURNSTILE_SECRET, response, remoteip: ip }),
    });
    return ((await r.json()) as { success?: boolean }).success ? null : fail;
  } catch (e) {
    console.log(JSON.stringify({ onde: 'turnstile', erro: String(e) }));
    return fail;
  }
}
