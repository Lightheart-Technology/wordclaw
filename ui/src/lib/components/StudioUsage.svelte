<script lang="ts">
    import { onMount } from "svelte";
    import { fetchApi } from "$lib/api";

    type Usage = {
        renders: number;
        spentCents: number;
        subscription: { tier: string; active: boolean; monthlyBudgetCents: number; renderCents: number } | null;
    };

    let usage = $state<Usage | null>(null);
    let error = $state(false);
    let busy = $state(false);
    const euros = new Intl.NumberFormat("en-IE", { style: "currency", currency: "EUR" });
    const money = (cents: number) => euros.format(cents / 100);

    async function refresh() {
        busy = true;
        error = false;
        try {
            usage = await fetchApi("/v1/studio/usage");
        } catch {
            usage = null;
            error = true;
        } finally {
            busy = false;
        }
    }

    onMount(() => { void refresh(); });
</script>

{#if usage?.subscription || error}
    <section class="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-700 dark:bg-slate-900" aria-label="Studio usage">
        <div class="flex items-center justify-between gap-4">
            <h3 class="font-semibold dark:text-white">Studio usage</h3>
            <button type="button" class="text-sm font-medium text-sky-700 dark:text-sky-300" disabled={busy} onclick={refresh}>Refresh</button>
        </div>
        {#if error}
            <p role="status">Usage could not be loaded.</p>
        {:else if usage?.subscription}
            {@const plan = usage.subscription}
            {@const remaining = plan.monthlyBudgetCents - usage.spentCents}
            <p class="mt-1 text-sm text-slate-600 dark:text-slate-300">
                {plan.tier.toUpperCase()} {plan.active ? "active" : "expired"} · Current month (UTC) · {money(plan.renderCents)} per render
            </p>
            <dl class="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4 dark:text-white">
                {#each [["Renders", usage.renders], ["Spent", money(usage.spentCents)], ["Budget", money(plan.monthlyBudgetCents)], ["Available", money(Math.max(0, remaining))]] as metric}
                    <div><dt class="text-sm">{metric[0]}</dt><dd class="text-xl font-semibold tabular-nums">{metric[1]}</dd></div>
                {/each}
            </dl>
            {#if plan.active && remaining < plan.renderCents}
                <p class="mt-3 text-sm text-amber-800 dark:text-amber-300">The remaining budget cannot cover another render.</p>
            {/if}
        {/if}
    </section>
{/if}
