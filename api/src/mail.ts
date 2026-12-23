// E-mails do portal (Resend): avisos para o dono e mensagens para clientes
import type { Env } from './index';

export const mailReady = (env: Env) => !!(env.RESEND_API_KEY && env.NOTIFY_EMAIL);

export type Mail = {
  /** sem destinatário = aviso para o dono (NOTIFY_EMAIL) */
  to?: string;
  subject: string;
  text: string;
  html?: string;
  replyTo?: string;
  bcc?: string;
  headers?: Record<string, string>;
  attachments?: { filename: string; content: string; type?: string }[];
};

const b64 = (s: string) => btoa(Array.from(new TextEncoder().encode(s), (b) => String.fromCharCode(b)).join(''));

export async function sendMail(env: Env, m: Mail) {
  const to = m.to ?? env.NOTIFY_EMAIL;
  if (!env.RESEND_API_KEY || !to) return false;
  const r = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      // o remetente próprio (MAIL_FROM) só funciona com o domínio verificado no Resend
      from: env.MAIL_FROM || 'πύλη <onboarding@resend.dev>',
      to: [to],
      subject: m.subject.replace(/\s+/g, ' ').slice(0, 300),
      text: m.text,
      html: m.html,
      reply_to: m.replyTo,
      bcc: m.bcc ? [m.bcc] : undefined,
      headers: m.headers,
      attachments: m.attachments?.map((a) => ({ filename: a.filename, content: b64(a.content), content_type: a.type })),
    }),
  });
  if (!r.ok) console.log(JSON.stringify({ onde: 'email', status: r.status, erro: await r.text() }));
  return r.ok;
}
