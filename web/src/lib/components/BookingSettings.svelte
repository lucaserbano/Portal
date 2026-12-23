<script lang="ts">
	// Ajustes: sala do Meet, horários oferecidos e as próximas reuniões marcadas
	import { api } from '#lib/api.ts';
	import { hour, longDay } from '#lib/pub.ts';
	type Windows = Record<string, [string, string][]>;
	type Rules = { minutes: number; notice_h: number; gap_min: number; horizon_days: number; windows: Windows; meet_url: string };
	type Meeting = { id: string; client: string | null; name: string; email: string; phone: string; note: string; start_at: number };
	const DAYS: [string, string][] = [['1', 'segunda'], ['2', 'terça'], ['3', 'quarta'], ['4', 'quinta'], ['5', 'sexta'], ['6', 'sábado'], ['0', 'domingo']];
	let rules = $state<Rules | null>(null);
	let page = $state('');
	let text = $state<Record<string, string>>({});
	let list = $state<Meeting[]>([]);
	let msg = $state('');
	let bad = $state(false);
	let confirming = $state('');

	const load = () =>
		api<{ rules: Rules; page: string }>('/booking/settings').then((d) => {
			rules = d.rules;
			page = d.page;
			text = Object.fromEntries(DAYS.map(([k]) => [k, (d.rules.windows[k] ?? []).map((w) => w.join('-')).join(', ')]));
		});
	const loadList = () => api<{ bookings: Meeting[] }>('/bookings').then((d) => (list = d.bookings));
	load();
	loadList();

	/** "10:00-11:00, 14:00-16:00" → [["10:00","11:00"],["14:00","16:00"]] */
	const parse = (s: string) =>
		s.split(',').map((x) => x.trim()).filter(Boolean).map((x) => x.split(/\s*(?:-|às|a)\s*/).map((h) => (/^\d{1,2}$/.test(h) ? `${h}:00` : h).padStart(5, '0')));
	async function save(e: SubmitEvent) {
		e.preventDefault();
		if (!rules) return;
		const { meet_url, notice_h, gap_min, horizon_days } = rules;
		try {
			await api('/booking/settings', { method: 'PUT', body: JSON.stringify({ meet_url, notice_h, gap_min, horizon_days, windows: Object.fromEntries(DAYS.map(([k]) => [k, parse(text[k])])) }) });
			await load();
			[msg, bad] = ['salvo', false];
		} catch (err) {
			[msg, bad] = [(err as Error).message, true];
		}
	}
	async function cancel(m: Meeting) {
		if (confirming !== m.id) {
			confirming = m.id;
			setTimeout(() => (confirming = ''), 5000);
			return;
		}
		confirming = '';
		await api(`/bookings/${m.id}/cancelar`, { method: 'POST' }).catch((e) => ([msg, bad] = [e.message, true]));
		await loadList();
	}
	async function copy() {
		await navigator.clipboard.writeText(page);
		[msg, bad] = ['link copiado', false];
	}
</script>

{#if rules}
	<p class="label">{rules.meet_url ? 'Aberto: quem tiver o link marca sozinho nos horários livres da sua agenda.' : 'Fechado: cole o link da sala do Meet e salve para abrir.'}</p>
	<div class="row"><span class="meta url">{page}</span><button class="btn" onclick={copy}>copiar link</button></div>
	<form onsubmit={save}>
		<label class="label" for="bk-meet">sala do Google Meet (só aparece para quem marcou)</label>
		<input id="bk-meet" class="field" placeholder="https://meet.google.com/…" bind:value={rules.meet_url} />
		<fieldset>
			<legend class="label">horários oferecidos (Brasília), em blocos de {rules.minutes} minutos</legend>
			{#each DAYS as [k, n] (k)}
				<label class="day"><span>{n}</span><input class="field" placeholder="fechado" bind:value={text[k]} /></label>
			{/each}
		</fieldset>
		<div class="nums">
			<label class="label">antecedência (horas)<input class="field" type="number" min="0" max="336" bind:value={rules.notice_h} /></label>
			<label class="label">folga entre reuniões (min)<input class="field" type="number" min="0" max="120" bind:value={rules.gap_min} /></label>
			<label class="label">até quantos dias à frente<input class="field" type="number" min="1" max="60" bind:value={rules.horizon_days} /></label>
		</div>
		<p class="meta">Compromissos do iCloud bloqueiam o horário. Os de dia inteiro só bloqueiam se estiverem como “ocupado”.</p>
		<div class="row"><button class="btn dark">salvar</button><span class="meta" class:bad role="status">{msg}</span></div>
	</form>
	<h3 class="label">próximas reuniões</h3>
	<ul>
		{#each list as m (m.id)}
			<li>
				<div><b>{longDay(m.start_at)}, {hour(m.start_at)}</b><br />{m.name}{m.client ? ` (${m.client})` : ''}<br /><span class="meta">{[m.email, m.phone].filter(Boolean).join(', ')}{m.note ? `: ${m.note}` : ''}</span></div>
				<button class="link" onclick={() => cancel(m)}>{confirming === m.id ? 'toque de novo: a pessoa recebe um aviso' : 'cancelar'}</button>
			</li>
		{:else}<li class="meta">nenhuma marcada</li>{/each}
	</ul>
{:else}<p class="meta">carregando…</p>{/if}

<style>
	form,
	fieldset {
		display: grid;
		gap: 10px;
	}
	fieldset {
		border: 0;
		margin: 8px 0 0;
		padding: 0;
		gap: 0;
	}
	.day {
		display: grid;
		grid-template-columns: 90px 1fr;
		align-items: center;
	}
	.day .field {
		padding: 7px 0;
	}
	.nums {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
		gap: 14px;
		align-items: end;
	}
	.row {
		display: flex;
		flex-wrap: wrap;
		gap: 10px;
		align-items: center;
	}
	.btn.dark {
		background: var(--black);
		border-color: var(--black);
		color: var(--white);
	}
	.url {
		overflow-wrap: anywhere;
	}
	.bad {
		color: var(--accent);
	}
	h3 {
		font-weight: 700;
		margin-top: 10px;
	}
	ul {
		list-style: none;
		margin: 0;
		padding: 0;
		border-top: var(--rule);
	}
	li {
		display: flex;
		justify-content: space-between;
		gap: 14px;
		padding: 10px 0;
		border-bottom: var(--rule-soft);
		font-size: var(--t-sm);
	}
	.link {
		background: none;
		border: 0;
		padding: 0;
		cursor: pointer;
		text-decoration: underline;
		text-underline-offset: 3px;
		align-self: start;
	}
</style>
