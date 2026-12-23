// Valores a receber: o que a API devolve, como cada um se lê e como marcar o recebimento
import { api } from '#lib/api.ts';
import { money } from '#lib/money.ts';
import { dayText } from '#lib/pub.ts';

export type Due = {
	id: string;
	client_id: string;
	client: string;
	contract_id: string | null;
	kind: 'assinatura' | 'entrega' | 'mensal' | 'avulso';
	month: string | null;
	description: string;
	due_on: string | null;
	amount_cents: number;
	received_on: string | null;
	received_cents: number | null;
	status: 'pago' | 'atrasado' | 'hoje' | 'a vencer' | 'previsto' | 'sem data';
};

export const today = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' });
const short = (d: string) => dayText(d, { day: 'numeric', month: 'short' }).replace('.', '');

/** "vence 10 jan", "atrasado, venceu 10 jan"… */
export function dueText(d: Due) {
	if (d.status === 'pago') return `pago em ${short(d.received_on!)}${d.received_cents !== d.amount_cents ? `: ${money(d.received_cents)}` : ''}`;
	if (d.status === 'atrasado') return `atrasado, venceu ${short(d.due_on!)}`;
	if (d.status === 'hoje') return 'vence hoje';
	if (d.status === 'previsto') return `na entrega, prevista para ${short(d.due_on!)}`;
	if (d.status === 'sem data') return 'na entrega, sem data prevista';
	return `vence ${short(d.due_on!)}`;
}

/** Marca como recebido hoje ou volta a ficar em aberto */
export function toggleDue(d: Due) {
	if (d.kind === 'mensal') return api(`/clients/${d.client_id}/payments/${d.month}`, d.received_on ? { method: 'DELETE' } : { method: 'PUT', body: '{}' });
	return api(`/receivables/${d.id}`, { method: 'PATCH', body: JSON.stringify({ received_on: d.received_on ? null : today() }) });
}
