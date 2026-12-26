<script lang="ts">
	// Ajustes: modelo, teto e gasto do mês da conversa com o Claude
	import { api } from '#lib/api.ts';
	type S = { ready: boolean; model: string; cap_usd: number; spent_usd: number; models: { id: string; name: string }[] };
	let s = $state<S | null>(null);
	let msg = $state('');
	let err = $state('');
	const load = () => api<S>('/ai/status').then((x) => (s = x));
	load().catch((e) => (err = (e as Error).message));
	const usd = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'USD' });
	async function save(b: Partial<S>) {
		msg = err = '';
		try {
			await api('/ai/settings', { method: 'PUT', body: JSON.stringify(b) });
			msg = 'salvo';
		} catch (e) {
			err = (e as Error).message;
		}
		await load();
	}
</script>

{#if s}
	<p class="label">
		A conversa do botão <b>claude</b>, no menu. É paga por uso na conta da API da Anthropic, à parte da sua assinatura. {s.ready ? '' : 'Falta gravar a chave ANTHROPIC_API_KEY no servidor.'}
	</p>
	<div class="spent">
		<p><span class="num-fino">{usd(s.spent_usd)}</span> <span class="label">de {usd(s.cap_usd)} neste mês</span></p>
		<div class="bar" role="meter" aria-label="Gasto do mês" aria-valuemin="0" aria-valuemax={s.cap_usd} aria-valuenow={s.spent_usd}><span style:width="{Math.min(100, (s.spent_usd / s.cap_usd) * 100)}%"></span></div>
	</div>
	<div class="row">
		<label><span class="meta">modelo</span>
			<select class="field" value={s.model} onchange={(e) => save({ model: e.currentTarget.value })}>
				{#each s.models as m (m.id)}<option value={m.id}>{m.name}</option>{/each}
			</select>
		</label>
		<label><span class="meta">teto do mês, em dólares</span>
			<input class="field" type="number" min="1" max="200" step="1" inputmode="numeric" value={s.cap_usd} onchange={(e) => save({ cap_usd: Number(e.currentTarget.value) })} />
		</label>
	</div>
	<p class="meta">Ao chegar no teto, a conversa para até o mês virar. O Opus custa o dobro do Sonnet. A troca de modelo vale para conversas novas. As conversas somem 30 dias depois da última mensagem e não entram no backup.</p>
{:else if !err}<p class="meta">carregando…</p>{/if}
{#if msg}<p class="meta" role="status">{msg}</p>{/if}
{#if err}<p class="err" role="alert">{err}</p>{/if}

<style>
	b {
		font-weight: 600;
	}
	.num-fino {
		font-size: 40px;
		line-height: 1;
	}
	.bar {
		height: 6px;
		background: var(--grey-light);
		margin-top: 10px;
	}
	.bar span {
		display: block;
		height: 100%;
		background: var(--accent);
	}
	.row {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 16px;
	}
	label {
		display: grid;
		gap: 4px;
	}
	.err {
		color: var(--accent);
		font-size: var(--t-sm);
	}
</style>
