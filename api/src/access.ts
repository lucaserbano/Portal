// Código de acesso do cliente: abre só o contrato. No banco fica o HMAC; o código aparece uma vez, ao ser criado.
import type { Env } from './index';
import { sameText } from './auth';
import { hmac } from './files';
import { type Row, now } from './lib/base';

const PERMIT_S = 30 * 60;
const IP_MAX = 5; // erros por aparelho a cada 15 min
const LINK_MAX = 30; // erros por link num dia

const codeHash = (env: Env, cid: string, code: string) => hmac(env, `codigo:${cid}:${code}`);
const sign = (env: Env, cl: Row, until: number) => hmac(env, `acesso:${cl.id}:${until}:${cl.access_code_hash}`);

/** Cria (ou troca) o código. Trocar derruba quem estava com o contrato aberto. */
export async function newCode(env: Env, cid: string) {
  // sorteio sem viés: descarta o resto acima do último múltiplo de um milhão
  let n: number;
  do n = crypto.getRandomValues(new Uint32Array(1))[0];
  while (n >= 4_294_000_000);
  const code = String(n % 1_000_000).padStart(6, '0');
  await env.DB.batch([
    env.DB.prepare('UPDATE clients SET access_code_hash = ? WHERE id = ?').bind(await codeHash(env, cid, code), cid),
    env.DB.prepare('DELETE FROM unlock_attempts WHERE client_id = ?').bind(cid),
  ]);
  return code;
}

/** Confere o código e devolve uma permissão assinada, válida por 30 minutos */
export async function unlock(env: Env, cl: Row, input: unknown, ip: string): Promise<{ permit: string; until: number } | { error: string; status: 403 | 409 | 429 }> {
  if (!cl.access_code_hash) return { error: 'O código ainda não foi criado. Peça para quem enviou este link.', status: 409 };
  const t = now();
  // anota antes de contar: tentativas simultâneas não passam do limite
  const [, , n] = await env.DB.batch<{ ip: number; link: number }>([
    env.DB.prepare('DELETE FROM unlock_attempts WHERE at < ?').bind(t - 86400),
    env.DB.prepare('INSERT INTO unlock_attempts (client_id, ip_hash, at) VALUES (?, ?, ?)').bind(cl.id, ip, t),
    env.DB.prepare('SELECT COALESCE(SUM(ip_hash = ? AND at > ?), 0) AS ip, COUNT(*) AS link FROM unlock_attempts WHERE client_id = ?').bind(ip, t - 900, cl.id),
  ]);
  if (n.results[0].ip > IP_MAX) return { error: 'Muitas tentativas. Tente de novo em 15 minutos.', status: 429 };
  if (n.results[0].link > LINK_MAX) return { error: 'Muitas tentativas neste link hoje. Peça um código novo.', status: 429 };
  if (!sameText(await codeHash(env, cl.id, String(input ?? '').replace(/\D/g, '')), cl.access_code_hash)) return { error: 'Código incorreto.', status: 403 };
  await env.DB.prepare('DELETE FROM unlock_attempts WHERE client_id = ? AND ip_hash = ?').bind(cl.id, ip).run();
  const until = t + PERMIT_S;
  return { permit: `${until}.${await sign(env, cl, until)}`, until };
}

export async function hasPermit(env: Env, cl: Row, permit: string | undefined) {
  const [until, sig] = (permit ?? '').split('.');
  if (!cl.access_code_hash || !sig || !(Number(until) > now())) return false;
  return sameText(await sign(env, cl, Number(until)), sig);
}
