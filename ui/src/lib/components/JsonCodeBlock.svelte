<script lang="ts">
    import { CopyButton } from "@lightheart/ui/svelte";
    import { formatJson } from "$lib/utils";

    let {
        value,
        label,
        copyable = false,
        class: className = "",
    }: {
        value: unknown;
        label?: string;
        copyable?: boolean;
        class?: string;
    } = $props();

    const display = $derived(
        typeof value === "string" ? formatJson(value) : formatJson(value, 2),
    );
</script>

<div class={`rounded-md bg-gray-900 overflow-hidden shadow-inner border border-gray-700 ${className}`}>
    {#if label || copyable}
        <div
            class="px-4 py-2 border-b border-gray-700 bg-gray-800 flex justify-between items-center text-xs text-gray-400 font-mono"
        >
            <span>{label || "JSON"}</span>
            {#if copyable}
                <CopyButton
                    value={display}
                    copyLabel="Copy JSON"
                    onCopy={(text) => navigator.clipboard.writeText(text)}
                />
            {/if}
        </div>
    {/if}
    <pre
        class="p-4 text-xs font-mono text-green-400 dark:text-green-300 overflow-x-auto whitespace-pre-wrap break-words"
    ><code>{display}</code></pre>
</div>
