<script lang="ts">
    import { Select } from "@lightheart/ui/svelte";

    let { versions, selected, onSelect }: {
        versions: readonly { version: number }[];
        selected: number;
        onSelect: (version: number) => void;
    } = $props();
</script>

<Select
    aria-label="Compare version"
    value={String(selected)}
    onchange={(event) => onSelect(Number(event.currentTarget.value))}
>
    {#each versions as { version } (version)}
        <option value={String(version)}>Version {version}</option>
    {/each}
</Select>
