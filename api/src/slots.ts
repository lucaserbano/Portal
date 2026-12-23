// Horários livres para reunião: conta pura, sem banco nem rede (testada com relógio fixo)
import { TZ, zoned } from './caldav';

export type Rules = {
  minutes: number;
  /** antecedência mínima, em horas */
  notice_h: number;
  /** folga entre reuniões, em minutos */
  gap_min: number;
  /** até quantos dias à frente */
  horizon_days: number;
  /** janelas por dia da semana (0 = domingo), horário de Brasília */
  windows: Record<string, [string, string][]>;
  /** sala fixa; vazio = agendamento desligado */
  meet_url: string;
};
const COMMON: [string, string][] = [['10:00', '11:00'], ['14:00', '16:00']];
export const DEFAULT_RULES: Rules = {
  minutes: 30,
  notice_h: 24,
  gap_min: 0,
  horizon_days: 30,
  windows: { 1: COMMON, 2: COMMON, 3: COMMON, 4: [['10:00', '11:00'], ['14:30', '16:00']], 5: COMMON },
  meet_url: '',
};
export type Busy = { start: number; end: number };

/** Inícios possíveis (segundos UTC), em ordem */
export function freeSlots(r: Rules, busy: Busy[], now: number): number[] {
  const out: number[] = [];
  const len = r.minutes * 60;
  const gap = r.gap_min * 60;
  const [y, m, d] = new Date(now * 1000).toLocaleDateString('sv-SE', { timeZone: TZ }).split('-').map(Number);
  for (let i = 0; i <= r.horizon_days; i++) {
    const day = new Date(Date.UTC(y, m - 1, d + i));
    for (const [from, to] of r.windows[day.getUTCDay()] ?? []) {
      const at = (hm: string) => zoned(day.getUTCFullYear(), day.getUTCMonth() + 1, day.getUTCDate(), +hm.slice(0, 2), +hm.slice(3), 0, TZ);
      const end = at(to);
      for (let s = at(from); s + len <= end; s += len + gap) {
        if (s >= now + r.notice_h * 3600 && !busy.some((b) => s < b.end + gap && s + len + gap > b.start)) out.push(s);
      }
    }
  }
  return out.sort((a, b) => a - b);
}
