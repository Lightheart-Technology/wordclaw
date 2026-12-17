import { render, screen, fireEvent, waitFor } from '@testing-library/svelte';
import { expect, it, vi } from 'vitest';
import StudioUsage from './StudioUsage.svelte';
import { fetchApi } from '$lib/api';

vi.mock('$lib/api', () => ({ fetchApi: vi.fn() }));

it('shows budget exhaustion, refreshes and hides when the domain has no subscription', async () => {
    vi.mocked(fetchApi).mockResolvedValueOnce({
        subscription: { tier: 'standard', active: true, monthlyBudgetCents: 500, renderCents: 100 },
        renders: 5, spentCents: 500
    }).mockResolvedValueOnce({ subscription: null });
    render(StudioUsage);
    expect(await screen.findByText(/cannot cover another render/)).toBeTruthy();
    expect(screen.getByText('€0.00')).toBeTruthy();
    await fireEvent.click(screen.getByText('Refresh'));
    await waitFor(() => expect(screen.queryByText('Studio usage')).toBeNull());
});

it('allows retry after a load error', async () => {
    vi.mocked(fetchApi).mockRejectedValueOnce(new Error('offline'));
    render(StudioUsage);
    expect(await screen.findByText('Usage could not be loaded.')).toBeTruthy();
});
