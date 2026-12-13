// Valores em reais (guardados em centavos)
export const money = (cents: number | null | undefined) =>
	cents == null ? '' : (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

/** "1.500", "1500,50", "R$ 1.500,00" → centavos (null se vazio ou inválido) */
export function parseMoney(v: string): number | null {
	const s = v.replace(/[^\d,.-]/g, '').trim();
	if (!s) return null;
	// vírgula é o decimal; ponto só separa milhar (ou é decimal se vier sozinho com 1–2 casas)
	let n: number;
	if (s.includes(',')) n = Number(s.replace(/\./g, '').replace(',', '.'));
	else if (/^\d+\.\d{1,2}$/.test(s)) n = Number(s);
	else n = Number(s.replace(/\./g, ''));
	return Number.isFinite(n) && n > 0 ? Math.round(n * 100) : null;
}

const MONTHS = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
/** "2026-12" → "dezembro 2026" */
export const monthLabel = (ym: string) => {
	const [y, m] = ym.split('-').map(Number);
	return `${MONTHS[m - 1]} ${y}`;
};
/** Mês vizinho: "2026-12", +1 → "2027-01" */
export const shiftMonth = (ym: string, n: number) => {
	const [y, m] = ym.split('-').map(Number);
	const d = new Date(y, m - 1 + n, 1);
	return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
};
