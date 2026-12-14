<script lang="ts">
	import { page } from '$app/state';
	let { children } = $props();
</script>

<!-- trocar de cliente pelo menu remonta a página: tudo é carregado de novo para o cliente novo -->
{#key page.params.id}
	{@render children()}
{/key}
