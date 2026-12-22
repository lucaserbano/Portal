// Quem está dentro do portal. A chave de verdade é um cookie que nenhum script consegue ler;
// aqui fica só a lembrança de que houve login, para não piscar a tela de entrada.
const KEY = 'pyle.dentro';
let inside = $state(localStorage.getItem(KEY) === '1');

export const auth = {
	get in() {
		return inside;
	},
	enter() {
		inside = true;
		localStorage.setItem(KEY, '1');
	},
	clear() {
		inside = false;
		localStorage.removeItem(KEY);
	},
	/** Pergunta ao servidor se o cookie ainda vale (a lembrança pode ter sido apagada) */
	async check() {
		const ok = await fetch('/api/me')
			.then((r) => r.ok)
			.catch(() => false);
		if (ok) auth.enter();
		return ok;
	}
};

/** cliente.arsbranding.com.br: ali só existem as páginas dos clientes */
export const isClientHost = location.hostname.startsWith('cliente.');
