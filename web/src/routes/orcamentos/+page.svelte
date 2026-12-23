<script lang="ts">
	// Todos os orçamentos, de clientes e de contatos que ainda não são clientes
	import { resolve } from '$app/paths';
	import { api } from '#lib/api.ts';
	import ProposalList from '#lib/components/ProposalList.svelte';
	type C = { id: string; name: string };
	let clients = $state<C[]>([]);
	api<{ clients: C[] }>('/clients').then((d) => (clients = d.clients));
</script>

<p class="back"><a href={resolve('/clientes')}>← clientes</a></p>
<h1 class="title-xl">Orçamentos</h1>
<ProposalList {clients} />

<style>
	.back {
		font-size: var(--t-sm);
		margin-bottom: 10px;
	}
	.back a {
		text-decoration: none;
	}
	h1 {
		padding-bottom: 14px;
		border-bottom: var(--rule);
		margin-bottom: 18px;
	}
	@media (max-width: 720px) {
		h1 {
			font-size: clamp(36px, 11vw, 64px);
		}
	}
</style>
