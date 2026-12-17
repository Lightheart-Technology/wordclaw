<script lang="ts">
    let { preview, full }: { preview: string; full: string } = $props();
</script>

{#if preview === full}
    {full}
{:else}
    <details>
        <summary class="cursor-pointer break-words">{preview}</summary>
        <span class="whitespace-pre-wrap break-words">{full}</span>
    </details>
{/if}
