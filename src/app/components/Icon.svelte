<script lang="ts">
  let { name, size = 16 }: { name: string; size?: number } = $props();
</script>

<svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  {#if name === 'logo'}
    <path d="M3 3.5h4.5a1.5 1.5 0 0 1 1.5 1.5v8a1.5 1.5 0 0 0-1.5-1.5H3z" /><path d="M13 3.5H8.5A1.5 1.5 0 0 0 7 5v8a1.5 1.5 0 0 1 1.5-1.5H13z" />
  {:else if name === 'chevron'}
    <path d="M6 4l4 4-4 4" />
  {:else if name === 'up'}
    <path d="M4 10l4-4 4 4" />
  {:else if name === 'down'}
    <path d="M4 6l4 4 4-4" />
  {:else if name === 'help'}
    <circle cx="8" cy="8" r="5.5" /><path d="M6.4 6.4a1.6 1.6 0 1 1 2.2 1.5c-.4.2-.6.5-.6.9v.4" /><path d="M8 11.2v.1" />
  {:else if name === 'close'}
    <path d="M4 4l8 8M12 4l-8 8" />
  {:else if name === 'plus'}
    <path d="M8 3v10M3 8h10" />
  {:else if name === 'edit'}
    <path d="M10.5 3.5l2 2L6 12H4v-2z" />
  {:else if name === 'left'}
    <rect x="2.5" y="3" width="11" height="10" rx="1.5" /><path d="M6 3v10" />
  {:else if name === 'right'}
    <rect x="2.5" y="3" width="11" height="10" rx="1.5" /><path d="M10 3v10" />
  {:else if name === 'lock'}
    <rect x="3.5" y="7" width="9" height="6.5" rx="1.2" /><path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2" />
  {:else if name === 'pen'}
    <path d="M3 13l1-3 6.5-6.5 2 2L6 12z" />
  {/if}
</svg>
