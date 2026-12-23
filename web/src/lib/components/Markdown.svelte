<script lang="ts">
	// Texto formatado sem {@html}: cada pedaço vira um elemento, e o resto aparece como texto
	import { blocks, inline, type Inline } from '#lib/markdown.ts';
	let { text }: { text: string } = $props();
	const list = $derived(blocks(text));
</script>

{#snippet run(parts: Inline[])}
	{#each parts as p, i (i)}
		{#if p.t === 'text'}{p.v}{:else if p.t === 'b'}<strong>{@render run(p.v)}</strong>{:else if p.t === 'i'}<em>{@render run(p.v)}</em>{:else if p.t === 's'}<s>{@render run(p.v)}</s>{:else if p.t === 'mark'}<mark>{@render run(p.v)}</mark>{:else if p.t === 'code'}<code>{@render run(p.v)}</code>{:else}<a href={p.href} target="_blank" rel="noopener noreferrer">{@render run(p.v)}</a>{/if}
	{/each}
{/snippet}

<div class="md">
	{#each list as b, i (i)}
		{#if b.t === 'h'}
			<p class="h h{Math.min(b.level, 3)}" role="heading" aria-level={Math.min(b.level + 3, 6)}>{@render run(inline(b.text))}</p>
		{:else if b.t === 'hr'}<hr />
		{:else if b.t === 'quote'}<blockquote>{@render run(inline(b.text))}</blockquote>
		{:else if b.t === 'code'}<pre>{b.text}</pre>
		{:else if b.t === 'ul' || b.t === 'ol'}
			<svelte:element this={b.t}>
				{#each b.items as it, k (k)}
					<li style:margin-left="{it.depth * 20}px" class:box={it.done !== null}>
						{#if it.done !== null}<span aria-hidden="true">{it.done ? '✓' : '○'}</span> {/if}{@render run(inline(it.text))}
					</li>
				{/each}
			</svelte:element>
		{:else}<p>{@render run(inline(b.text))}</p>{/if}
	{/each}
</div>

<style>
	.md {
		display: grid;
		gap: 10px;
		max-width: 65ch;
		overflow-wrap: anywhere;
	}
	p,
	li,
	blockquote {
		white-space: pre-line;
	}
	.h {
		font-weight: 700;
		margin-top: 8px;
	}
	.h1 {
		font-size: 20px;
	}
	.h2 {
		font-size: 17px;
	}
	ul,
	ol {
		margin: 0;
		padding-left: 22px;
		display: grid;
		gap: 4px;
	}
	li.box {
		list-style: none;
	}
	blockquote {
		margin: 0;
		padding: 2px 0 2px 14px;
		border-left: 1px solid currentColor;
	}
	hr {
		width: 100%;
		border: 0;
		border-top: 1px solid currentColor;
		opacity: 0.3;
	}
	mark {
		background: var(--accent);
		color: var(--on-accent, #fff);
		padding: 0 3px;
	}
	pre {
		margin: 0;
		white-space: pre-wrap;
		font: 400 13px / 1.5 var(--mono);
	}
</style>
