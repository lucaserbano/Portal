// Pequenos auxiliares usados pelos módulos novos (os antigos ainda têm cópias próprias)
export type Row = Record<string, any>;
export const now = () => Math.floor(Date.now() / 1000);
export const newId = (p: string) => `${p}_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
/** Código de link público: 40 caracteres aleatórios */
export const newLink = () => crypto.randomUUID().replace(/-/g, '') + crypto.randomUUID().replace(/-/g, '').slice(0, 8);
export const isLink = (t: string) => /^[a-f0-9]{40}$/.test(t);

const BRT = -3 * 3600; // Brasília (sem horário de verão)
/** Dia de hoje em Brasília: AAAA-MM-DD */
export const today = () => new Date((now() + BRT) * 1000).toISOString().slice(0, 10);

/** Dia AAAA-MM-DD que existe; vazio = null; torto = undefined */
export function day(v: unknown): string | null | undefined {
  if (v === null || v === undefined || v === '') return null;
  const s = String(v);
  const t = /^\d{4}-\d{2}-\d{2}$/.test(s) ? Date.parse(`${s}T00:00:00Z`) : NaN;
  return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === s ? s : undefined;
}
export const line = (v: unknown, max: number) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
