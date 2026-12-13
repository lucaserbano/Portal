// E-mail de aviso para o dono do portal (Resend, plano grátis)
import type { Env } from './index';

export const mailReady = (env: Env) => !!(env.RESEND_API_KEY && env.NOTIFY_EMAIL);

export async function sendMail(env: Env, subject: string, text: string) {
  if (!mailReady(env)) return false;
  const r = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: 'πύλη <onboarding@resend.dev>', to: [env.NOTIFY_EMAIL], subject, text }),
  });
  if (!r.ok) console.log('resend', r.status, await r.text());
  return r.ok;
}
