<script lang="ts">
    import { Select } from "@lightheart/ui/svelte";

    type DomainOption = {
        id: string;
        label: string;
    };

    let {
        currentDomain,
        onSelect,
        options = [] as DomainOption[],
    }: {
        currentDomain: string;
        onSelect: (domainId: string) => void | Promise<void>;
        options?: DomainOption[];
    } = $props();

    let pending = $state(false);

    async function handleChange(event: Event) {
        const nextDomain = (event.currentTarget as HTMLSelectElement).value;
        if (!nextDomain || nextDomain === currentDomain) return;

        pending = true;
        try {
            await onSelect(nextDomain);
        } finally {
            pending = false;
        }
    }
</script>

<div class="flex items-center gap-2">
    <span class="hidden text-[0.7rem] font-medium uppercase tracking-[0.18em] text-slate-500 dark:text-slate-400 lg:block">
        Domain
    </span>
    <div class="relative w-[clamp(8rem,45vw,11rem)] sm:w-52">
        <Select
            value={currentDomain}
            onchange={handleChange}
            disabled={pending || options.length === 0}
            aria-label="Select domain"
            title={options.find((option) => option.id === currentDomain)?.label}
            class="h-9 truncate appearance-none rounded-md pr-9 font-medium text-slate-700 disabled:cursor-wait disabled:opacity-70 dark:bg-slate-950/70 dark:text-slate-100 [background-image:none]"
        >
            {#if options.length === 0}
                <option value={currentDomain} disabled>Loading domains...</option>
            {:else}
                {#each options as option (option.id)}
                    <option value={option.id}>{option.label}</option>
                {/each}
            {/if}
        </Select>
        <div class="pointer-events-none absolute inset-y-0 right-3 flex items-center text-slate-400 dark:text-slate-500">
            <svg
                class="h-4 w-4"
                viewBox="0 0 20 20"
                fill="none"
                stroke="currentColor"
                stroke-width="1.8"
                stroke-linecap="round"
                stroke-linejoin="round"
            >
                <path d="m5 7 5 5 5-5"></path>
            </svg>
        </div>
    </div>
</div>
