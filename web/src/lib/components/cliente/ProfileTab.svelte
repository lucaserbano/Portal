<script lang="ts">
	// Perfil do cliente (vai junto nos pedidos ao Claude) e manual de marca
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { api } from '#lib/api.ts';
	import BrandManual from './BrandManual.svelte';
	import type { BrandKey, Client } from './types.ts';

	let { cid, client = $bindable(), say, saveClient }: { cid: string; client: Client; say: (m: string) => void; saveClient: (p: Partial<Client>) => Promise<void> } = $props();
	let confirmArchive = $state(false);
	async function archive() {
		if (!confirmArchive) {
			confirmArchive = true;
			setTimeout(() => (confirmArchive = false), 4000);
			return;
		}
		await api(`/clients/${cid}`, { method: 'DELETE' });
		goto(resolve('/clientes'));
	}
	const PROFILE: [keyof Client, string, string][] = [
		['handle', '@ no Instagram', '@cliente'],
		['niche', 'nicho / o que faz', 'ex.: clínica de estética em Curitiba'],
		['audience', 'público', 'quem segue e quem queremos atingir'],
		['voice', 'tom de voz', 'ex.: próximo, leve, sem jargão técnico, frases curtas'],
		['pillars', 'linhas editoriais', 'uma por linha: educativo, bastidores, prova social…'],
		['dos', 'fazer / palavras que usa', 'expressões, emojis, assuntos bem-vindos'],
		['donts', 'evitar', 'assuntos, palavras ou formatos proibidos'],
		['refs', 'referências', 'links de perfis ou posts, um por linha'],
		['notes', 'observações', '']
	];
	// ---------- Marca (manual de marca): cores e logotipo das páginas que o cliente vê ----------
	const BRAND: [BrandKey, string, string][] = [
		['brand_text', 'textos', '#000000'],
		['brand_bg', 'plano de fundo', '#ffffff'],
		['brand_section', 'fundo das perguntas', '#ffffff'],
		['brand_question', 'texto das perguntas', '#000000'],
		['brand_accent', 'destaque', '#ff0006']
	];
	const normHex = (v: string) => {
		const m = v.trim().replace(/^#?/, '#');
		return /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(m) ? m.toLowerCase() : '';
	};
	// o seletor nativo só entende #rrggbb
	const full = (v: string) => (v.length === 4 ? '#' + [...v.slice(1)].map((c) => c + c).join('') : v);
	async function setBrand(k: BrandKey, v: string) {
		const h = normHex(v);
		if (v.trim() && !h) return say('cor inválida: use o código HEX, ex. #1a2b3c');
		await saveClient({ [k]: h || null } as Partial<Client>);
	}
	let logoBusy = $state(false);
	async function uploadLogo(f: File | undefined) {
		if (!f) return;
		if (f.size > 5 * 1024 * 1024) return say('imagem maior que 5 MB');
		logoBusy = true;
		try {
			const fd = new FormData();
			fd.append('file', f, f.name || 'logo.png');
			const r = await api<{ url: string }>(`/clients/${cid}/logo`, { method: 'POST', body: fd });
			if (client) client.brand_logo = r.url;
			say('logotipo salvo');
		} catch (e) {
			say((e as Error).message);
		} finally {
			logoBusy = false;
		}
	}
	async function removeLogo() {
		await api(`/clients/${cid}/logo`, { method: 'DELETE' });
		if (client) client.brand_logo = null;
		say('logotipo removido');
	}
</script>

<p class="label grey intro">O perfil vai junto nos pedidos ao Claude (temas e roteiros), para ele escrever na voz do cliente. Salva sozinho.</p>
<dl class="profile">
	{#each PROFILE as [k, label, ph] (k)}
		<dt>{label}</dt>
		<dd>
			{#if k === 'handle'}
				<input class="field" value={client[k]} placeholder={ph} onchange={(e) => saveClient({ [k]: e.currentTarget.value })} />
			{:else}
				<textarea class="field" rows={k === 'pillars' || k === 'refs' ? 4 : 2} value={String(client[k] ?? '')} placeholder={ph}
					onchange={(e) => saveClient({ [k]: e.currentTarget.value })}></textarea>
			{/if}
		</dd>
	{/each}
	<dt>marca</dt>
	<dd class="brand">
		<p class="meta">Cores e logotipo do manual de marca, nos formulários e na página de acompanhamento. O que ficar vazio usa o padrão do πύλη.</p>
		{#each BRAND as [k, label, ph] (k)}
			<div class="crow">
				<input type="color" class="swatch" class:empty={!client[k]} value={full(client[k] ?? ph)} aria-label={label}
					onchange={(e) => setBrand(k, e.currentTarget.value)} />
				<input class="field hex" value={client[k] ?? ''} placeholder={ph} spellcheck="false" autocomplete="off"
					onchange={(e) => setBrand(k, e.currentTarget.value)} />
				<span class="label">{label}</span>
				{#if client[k]}<button class="link" onclick={() => setBrand(k, '')}>limpar</button>{/if}
			</div>
		{/each}
		<div class="logo">
			{#if client.brand_logo}<img src={client.brand_logo} alt="logotipo" />{/if}
			<div class="row">
				<label class="btn">{logoBusy ? 'enviando…' : client.brand_logo ? 'trocar logotipo' : 'enviar logotipo'}<input type="file" accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml" hidden onchange={(e) => (uploadLogo(e.currentTarget.files?.[0]), (e.currentTarget.value = ''))} /></label>
				{#if client.brand_logo}<button class="link danger" onclick={removeLogo}>remover</button>{/if}
			</div>
			<p class="meta">Aparece no topo da página do cliente e dos formulários com esta marca (escolha a marca nos ajustes do formulário).</p>
		</div>
	</dd>

	<dt>manual de marca</dt>
	<dd><BrandManual {cid} bind:client {say} {saveClient} /></dd>

	<dt></dt>
	<dd><button class="btn danger" onclick={archive}>{confirmArchive ? 'toque de novo para arquivar' : 'arquivar cliente'}</button></dd>
</dl>

<style>
	.link {
		background: none;
		border: 0;
		padding: 0;
		font-size: var(--t-sm);
		cursor: pointer;
		text-decoration: underline;
		text-underline-offset: 3px;
		color: var(--black);
	}
	.link.danger:hover {
		color: var(--accent);
	}
	/* textos de apoio desta página: 13px (o .meta geral é 11px, pequeno demais aqui) */
	.meta {
		font-size: var(--t-sm);
	}
	.row {
		display: flex;
		gap: 10px;
		align-items: center;
		flex-wrap: wrap;
	}
	.empty {
		padding: 14px 0;
	}
	.intro {
		max-width: 60ch;
		margin-bottom: 16px;
	}
	.grey {
		color: var(--grey);
	}
	.profile {
		display: grid;
		grid-template-columns: 200px 1fr;
		gap: 14px 16px;
		max-width: 860px;
		margin: 0;
	}
	.profile dt {
		font-size: var(--t-sm);
		color: var(--grey);
		padding-top: 6px;
	}
	.profile dd {
		margin: 0;
		min-width: 0;
	}
	.profile textarea {
		resize: vertical;
		padding: 6px 0;
	}
	.profile .field {
		padding: 6px 0;
	}
	.brand {
		display: grid;
		gap: 8px;
	}
	.crow {
		display: grid;
		grid-template-columns: 34px 110px 1fr auto;
		gap: 10px;
		align-items: center;
	}
	.swatch {
		width: 34px;
		height: 34px;
		padding: 0;
		border: var(--rule);
		background: none;
		cursor: pointer;
	}
	.swatch::-webkit-color-swatch-wrapper {
		padding: 0;
	}
	.swatch::-webkit-color-swatch {
		border: 0;
	}
	.swatch.empty {
		opacity: 0.25;
	}
	.hex {
		font-family: var(--sans);
		font-variant-numeric: tabular-nums;
		text-transform: lowercase;
	}
	.logo {
		display: grid;
		gap: 8px;
		margin-top: 6px;
	}
	.logo img {
		max-width: 100%;
		max-height: 120px;
		object-fit: contain;
		object-position: left center;
		justify-self: start;
		border: var(--rule-soft);
	}
	.btn.danger:hover {
		background: var(--accent);
		border-color: var(--accent);
		color: #fff;
	}
	@media (max-width: 720px) {
		.profile {
			grid-template-columns: 1fr;
			gap: 2px;
		}
		.profile dd {
			margin-bottom: 10px;
		}
	}
</style>
