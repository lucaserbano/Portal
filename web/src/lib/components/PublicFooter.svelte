<script lang="ts">
	// Rodapé das páginas que o cliente abre
	import { resolve } from '$app/paths';
</script>

<footer class="meta"><a href={resolve('/privacidade')}>privacidade</a></footer>

<style>
	footer {
		margin-top: 30px;
		border-top: var(--rule-soft);
		padding-top: 10px;
	}
	a {
		color: inherit;
		text-underline-offset: 3px;
	}
</style>
