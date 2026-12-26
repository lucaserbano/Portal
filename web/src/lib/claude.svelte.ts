// Conversa com o Claude: estado do painel, o que está aberto na tela e o laço de passos (ver api/src/ai.ts)
import { api, streamApi } from './api.ts';
import type { Pt } from './metrics.ts';

export type Call = {
	id: string;
	nome: string;
	altera: boolean;
	estado: 'novo' | 'fazendo' | 'feito' | 'recusado' | 'erro';
	previa: { titulo: string; linhas: [string, string][] } | null;
	grafico?: { titulo: string; serie: string; unidade: 'numero' | 'dinheiro'; moeda?: string; pontos: Pt[] };
	erro?: string;
};
export type Msg = { id: number; quem: 'eu' | 'claude'; texto: string; pedidos?: Call[] };
export type Chat = { id: string; title: string; next: 'passo' | 'confirmar' | 'fim'; ocupada: boolean; messages: Msg[] };

type On = { id: string; nome: string };
/** O que cada tela informa. Vai junto com a mensagem, para "este cliente" e "estas tarefas" fazerem sentido. */
type Screen = { cliente?: On & { aba?: string }; quadro?: On; roteiro?: On; tarefas?: On[]; tarefa?: On };

class Claude {
	open = $state(false);
	screen = $state<Screen>({});
	chat = $state<Chat | null>(null);
	draft = $state('');
	sent = $state(''); // mensagem a caminho, antes de o servidor devolver a conversa
	live = $state(''); // resposta chegando
	tool = $state(''); // ferramenta que o Claude está usando
	busy = $state(false);
	stopping = $state(false);
	error = $state('');
	notice = $state('');
	changed = $state(0); // sobe quando uma proposta é executada: as telas recarregam

	/** A tela registra o que mostra; a função devolvida limpa ao sair */
	show(s: Screen) {
		Object.assign(this.screen, s);
		return () => {
			for (const k of Object.keys(s) as (keyof Screen)[]) delete this.screen[k];
		};
	}
	ask(text = '') {
		this.open = true;
		if (text) this.draft = text;
	}
	reset() {
		if (this.busy) return;
		Object.assign(this, { chat: null, live: '', tool: '', error: '', notice: '', sent: '' });
	}
	async load(id: string) {
		if (this.busy) return;
		this.reset();
		await this.#guard(async () => {
			this.chat = (await api<{ chat: Chat }>(`/ai/chats/${id}`)).chat;
		});
	}
	async send() {
		const texto = this.draft.trim();
		if (!texto || this.busy) return;
		const s = this.screen;
		const contexto = { cliente_id: s.cliente?.id, aba: s.cliente?.aba, quadro_id: s.quadro?.id, roteiro_id: s.roteiro?.id, tarefas: s.tarefa ? [s.tarefa.id] : s.tarefas?.map((t) => t.id) };
		this.sent = texto;
		this.draft = '';
		const ok = await this.#guard(async () => {
			const path = this.chat ? `/ai/chats/${this.chat.id}/messages` : '/ai/chats';
			this.chat = (await api<{ chat: Chat }>(path, { method: 'POST', body: JSON.stringify({ texto, contexto }) })).chat;
		});
		this.sent = '';
		if (ok) await this.run();
		else this.draft = texto; // nada do que foi escrito se perde
	}
	async answer(call: Call, ok: boolean) {
		if (this.busy || call.estado !== 'novo') return;
		call.estado = ok ? 'fazendo' : 'recusado';
		const done = await this.#guard(async () => {
			this.chat = (await api<{ chat: Chat }>(`/ai/calls/${call.id}`, { method: 'POST', body: JSON.stringify({ ok }) })).chat;
		});
		if (ok) this.changed++;
		if (done) await this.run();
		else if (this.chat) {
			// resposta perdida no caminho: o servidor sabe o que aconteceu
			const err = this.error;
			await this.load(this.chat.id);
			this.error = err;
		}
	}
	/** Pede um passo de cada vez até o Claude terminar, precisar de uma confirmação ou o dono mandar parar */
	async run() {
		this.stopping = false;
		while (this.chat?.next === 'passo' && !this.stopping) {
			const ok = await this.#guard(async () => {
				const end = await streamApi<{ chat: Chat; aviso?: string }>(`/ai/chats/${this.chat!.id}/step`, (l) => {
					if (l.t === 'texto') (this.live += l.v), (this.tool = '');
					if (l.t === 'ferramenta') this.tool = l.v as string;
				});
				this.chat = end.chat;
				this.notice = end.aviso ?? '';
			});
			this.live = this.tool = '';
			if (!ok) break;
		}
		this.stopping = false;
	}
	async remove(id: string) {
		await api(`/ai/chats/${id}`, { method: 'DELETE' });
		if (this.chat?.id === id) this.reset();
	}
	async #guard(f: () => Promise<void>) {
		this.busy = true;
		this.error = this.notice = '';
		try {
			await f();
			return true;
		} catch (e) {
			this.error = (e as Error).message;
			return false;
		} finally {
			this.busy = false;
		}
	}
}
export const claude = new Claude();
