<script lang="ts">
	// Ajustes: aparelhos com o portal aberto
	import { api } from '#lib/api.ts';

	type Session = { id: number; user_agent: string; created_at: number; last_seen_at: number | null; current: boolean };
	let list = $state<Session[] | null>(null);
	let error = $state('');
	let confirmAll = $state(false);
	const load = () =>
		api<{ sessions: Session[] }>('/sessions')
			.then((d) => (list = d.sessions))
			.catch((e) => (error = e.message));
	load();

	/** "Safari no iPhone", a partir da identificação do navegador */
	function device(ua: string) {
		const on = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android' : /Macintosh/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows' : /Linux/.test(ua) ? 'Linux' : '';
		const app = /Edg\//.test(ua) ? 'Edge' : /Firefox\/|FxiOS/.test(ua) ? 'Firefox' : /Chrome\/|CriOS/.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : on === 'iPhone' || on === 'iPad' ? 'App' : '';
		return app && on ? `${app} no ${on}` : on || app || 'Aparelho desconhecido';
	}
	const when = (t: number) => new Date(t * 1000).toLocaleString('pt-BR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

	async function close(s: Session) {
		await api(`/sessions/${s.id}`, { method: 'DELETE' }).catch((e) => (error = e.message));
		load();
	}
	async function closeOthers() {
		if (!confirmAll) {
			confirmAll = true;
			setTimeout(() => (confirmAll = false), 3000);
			return;
		}
		confirmAll = false;
		await api('/sessions', { method: 'DELETE' }).catch((e) => (error = e.message));
		load();
	}
</script>

<ul>
	{#each list ?? [] as s (s.id)}
		<li>
			<span>{device(s.user_agent)}{#if s.current}<b>este aparelho</b>{/if}</span>
			<span class="meta">usado em {when(s.last_seen_at ?? s.created_at)}</span>
			{#if !s.current}<button class="link" onclick={() => close(s)}>encerrar</button>{/if}
		</li>
	{/each}
</ul>
{#if error}<p class="err" role="alert">{error}</p>{/if}
{#if list && list.length > 1}
	<button class="link" onclick={closeOthers}>{confirmAll ? 'toque de novo para sair dos outros' : 'sair de todos os outros aparelhos'}</button>
{/if}

<style>
	ul {
		list-style: none;
		margin: 0;
		padding: 0;
	}
	li {
		display: grid;
		grid-template-columns: 1fr auto;
		gap: 2px 12px;
		padding: 10px 0;
		border-bottom: var(--rule-soft);
		font-size: var(--t-sm);
	}
	li .meta {
		grid-row: 2;
	}
	li .link {
		grid-row: 1 / span 2;
		grid-column: 2;
		align-self: center;
	}
	b {
		margin-left: 8px;
		font-weight: 600;
		color: var(--accent);
	}
	.link {
		justify-self: start;
		background: none;
		border: 0;
		padding: 0;
		font-size: var(--t-sm);
		color: var(--black);
		text-decoration: underline;
		text-underline-offset: 3px;
		cursor: pointer;
	}
	.link:hover {
		color: var(--accent);
	}
	.err {
		color: var(--accent);
	}
</style>
