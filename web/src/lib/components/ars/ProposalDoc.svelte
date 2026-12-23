<script lang="ts" module>
	export type Art = { logo: string | null; dark: string | null; cover: string | null };
	export type Proposal = {
		title: string;
		contact: string;
		intro: string;
		items: { title: string; detail: string; cents: number }[];
		discount_cents: number;
		total_cents: number;
		installments: [number, number];
		deadline_days: number | null;
		valid_until: string | null;
		sent_on: string;
		version: number;
		state: 'aberto' | 'vencido' | 'aceito' | 'encerrado';
		city: string;
		art: Art;
	};
</script>

<script lang="ts">
	// Orçamento com a cara da Ars: capa e uma página de valores. As medidas seguem a largura do bloco (cqi),
	// então serve igual no celular, na prévia do portal e no PDF (imprimir do navegador, A4).
	import { money } from '#lib/money.ts';
	import { dayText } from '#lib/pub.ts';
	import Fonts from './Fonts.svelte';
	let { p }: { p: Proposal } = $props();
	const long = { day: 'numeric', month: 'long', year: 'numeric' } as const;
	const monthYear = $derived(`${p.sent_on.slice(5, 7)}/${p.sent_on.slice(0, 4)}`);
</script>

<Fonts />
<article>
	<section class="cover">
		{#if p.art.cover}<img class="art" src={p.art.cover} alt="" />{/if}
		{#if p.art.logo}<img class="logo" src={p.art.logo} alt="Ars, branding na saúde" />{:else}<p class="logo word">Ars</p>{/if}
		<div class="name">
			<h1>Proposta comercial</h1>
			<p class="what">{p.title}</p>
			<p class="who">{p.contact}</p>
		</div>
		<footer><span>@ars.salutis</span><span>{p.city ? `${p.city}, ` : ''}{monthYear}</span></footer>
	</section>

	<div class="inside">
		{#if p.intro}<p class="intro">{p.intro}</p>{/if}
		<section>
			<h2>O que está incluído</h2>
			<ul>
				{#each p.items as i, k (k)}
					<li>
						<div>
							<h3>{i.title}</h3>
							{#if i.detail}<p>{i.detail}</p>{/if}
						</div>
						<span class="cents">{money(i.cents)}</span>
					</li>
				{/each}
				{#if p.discount_cents}<li class="off"><div>Desconto</div><span class="cents">−{money(p.discount_cents)}</span></li>{/if}
			</ul>
			<p class="total"><span>Total</span><strong>{money(p.total_cents)}</strong></p>
		</section>
		<section class="terms">
			<div>
				<h2>Pagamento</h2>
				<p>Por Pix, em duas parcelas:</p>
				<p><b>{money(p.installments[0])}</b> na assinatura do contrato</p>
				<p><b>{money(p.installments[1])}</b> na entrega final</p>
			</div>
			{#if p.deadline_days}
				<div>
					<h2>Prazo</h2>
					<p><b>{p.deadline_days} {p.deadline_days === 1 ? 'dia corrido' : 'dias corridos'}</b> a partir da assinatura</p>
				</div>
			{/if}
			{#if p.valid_until}
				<div>
					<h2>Validade</h2>
					<p>Esta proposta vale até <b>{dayText(p.valid_until, long)}</b></p>
				</div>
			{/if}
		</section>
	</div>
</article>

<style>
	article {
		--pine: #004137;
		--petal: #f1decf;
		--verdigris: #15998c;
		--display: 'canto', 'Cormorant Garamond', Georgia, serif;
		container-type: inline-size;
		font-family: 'Open Sans', system-ui, sans-serif;
		color: var(--pine);
		background: #fff;
		-webkit-print-color-adjust: exact;
		print-color-adjust: exact;
	}
	/* capa: as medidas são as do modelo (Modelo-Proposta-Ars.ai) */
	.cover {
		position: relative;
		overflow: hidden;
		aspect-ratio: 210 / 297;
		display: flex;
		flex-direction: column;
		padding: 0 10cqi 5.2cqi;
		color: var(--petal);
		background: linear-gradient(205deg, #25594c 0%, #22483f 38%, #22302d 78%, #252524 100%);
	}
	.art {
		position: absolute;
		top: 0;
		left: -6cqi;
		height: 100%;
		max-width: none;
		opacity: 0.055;
	}
	.logo {
		position: absolute;
		top: 10.4cqi;
		right: 10cqi;
		width: 27cqi;
	}
	.word {
		font: 400 19cqi / 0.8 var(--display);
		text-align: right;
	}
	.name {
		position: relative;
		margin-top: auto;
	}
	h1 {
		font: 400 9.3cqi / 0.98 var(--display);
		text-transform: uppercase;
		max-width: 7em;
		margin-bottom: 2.6cqi;
	}
	.what,
	.who {
		font-size: max(14px, 2.95cqi);
		line-height: 1.25;
		overflow-wrap: anywhere;
	}
	.what {
		font-weight: 600;
	}
	.who {
		font-weight: 300;
	}
	footer {
		position: relative;
		display: flex;
		justify-content: space-between;
		gap: 12px;
		margin-top: 15cqi;
		padding-top: 1.8cqi;
		border-top: max(1px, 0.25cqi) solid #fff;
		color: #fff;
		font-size: max(12px, 2.2cqi);
	}

	.inside {
		display: grid;
		gap: clamp(36px, 7cqi, 60px);
		padding: clamp(36px, 8cqi, 72px) clamp(20px, 10cqi, 90px);
		font-size: 15px;
		line-height: 1.55;
	}
	.intro {
		font-size: 17px;
		white-space: pre-line;
		max-width: 60ch;
	}
	h2 {
		font: 700 28px / 1.1 var(--display);
		margin-bottom: 12px;
	}
	h3 {
		font-size: 16px;
		font-weight: 600;
	}
	ul {
		list-style: none;
		margin: 0;
		padding: 0;
		border-top: 1px solid var(--pine);
	}
	li {
		display: flex;
		justify-content: space-between;
		gap: 24px;
		padding: 14px 0;
		border-bottom: 1px solid color-mix(in srgb, var(--pine) 25%, #fff);
		break-inside: avoid;
	}
	li p {
		white-space: pre-line;
		max-width: 52ch;
		margin-top: 2px;
	}
	.cents {
		flex: none;
		font-variant-numeric: tabular-nums;
	}
	.off {
		color: #0e6f66; /* verdigris escurecido: contraste de texto sobre branco */
	}
	.total {
		display: flex;
		justify-content: space-between;
		align-items: baseline;
		gap: 24px;
		padding-top: 18px;
		font-size: 17px;
		break-inside: avoid;
	}
	.total strong {
		font: 700 clamp(34px, 7cqi, 52px) / 1 var(--display);
	}
	.terms {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(170px, 1fr));
		gap: 28px 32px;
	}
	.terms > div {
		border-top: 1px solid var(--pine);
		padding-top: 12px;
		break-inside: avoid;
	}

	@media print {
		.cover {
			page: capa;
			width: 210mm;
			height: 297mm;
			aspect-ratio: auto;
			break-after: page;
		}
		.inside {
			padding: 0;
		}
	}
</style>
