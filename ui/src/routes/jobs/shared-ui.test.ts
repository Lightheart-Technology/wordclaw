import { fireEvent, render, screen, waitFor } from "@testing-library/svelte";
import { expect, it, vi } from "vitest";
import { fetchApi } from "$lib/api";
import { feedbackStore } from "$lib/ui-feedback.svelte";
import Jobs from "./+page.svelte";

vi.mock("$lib/api", () => ({
    fetchApi: vi.fn(),
    ApiError: class extends Error {},
}));

it("binds worker statistics to the shared tiles", async () => {
    vi.mocked(fetchApi).mockImplementation(async path => ({
        data: path === "/jobs/worker-status"
            ? { started: true, totalSweeps: 17, totalProcessedJobs: 43 }
            : [],
    }));
    render(Jobs);
    expect((await screen.findByText("Sweeps")).parentElement?.textContent).toContain("17");
    expect(screen.getByText("Jobs processed").parentElement?.textContent).toContain("43");
});

it("loads a job, refreshes the worker, queues work and requires confirmation to cancel", async () => {
    const job = {
        id: 21, status: "queued", queue: "default", kind: "outbound_webhook",
        attempts: 0, maxAttempts: 4, payload: { message: "demo" }, result: { status: "ok" },
    };
    const worker = { started: true, totalSweeps: 1, totalProcessedJobs: 0 };
    const api = vi.mocked(fetchApi);
    api.mockClear().mockImplementation(async (path, options) => {
        if (path === "/jobs/worker-status") return { data: { ...worker } };
        if (path === "/jobs" && !options?.method) return { data: [job] };
        return { data: job };
    });
    render(Jobs);
    await screen.findByRole("button", { name: "Cancel queued job" });
    worker.totalSweeps = 54;
    await fireEvent.click(screen.getByText("Refresh worker"));
    await screen.findByText("54");
    await fireEvent.input(screen.getByPlaceholderText("Optional queue override"), { target: { value: " nightly " } });
    await fireEvent.click(screen.getByText("Queue job"));
    await waitFor(() => expect(api).toHaveBeenCalledWith("/jobs", expect.objectContaining({ method: "POST" })));
    const post = api.mock.calls.find(([path, opts]) => path === "/jobs" && opts?.method === "POST");
    expect(JSON.parse(String(post?.[1]?.body)).queue).toBe("nightly");
    await fireEvent.click(await screen.findByRole("button", { name: "Cancel queued job" }));
    const request = feedbackStore.confirmRequest;
    expect(request?.message).toContain("#21");
    expect(api).not.toHaveBeenCalledWith("/jobs/21", { method: "DELETE" });
    await request!.onConfirm();
    expect(api).toHaveBeenCalledWith("/jobs/21", { method: "DELETE" });
});

it("validates the content ID before scheduling a status transition", async () => {
    const api = vi.mocked(fetchApi);
    api.mockClear().mockImplementation(async path => {
        if (path === "/jobs") return { data: [] };
        if (path === "/jobs/worker-status") return { data: null };
        return { data: { id: 16 } };
    });
    render(Jobs);
    const schedule = await screen.findByRole("button", { name: "Schedule transition" });
    await fireEvent.click(schedule);
    await screen.findByText("Content item ID must be a positive integer.");
    expect(api.mock.calls.some(([, options]) => options?.method === "POST")).toBe(false);
    await fireEvent.input(screen.getByPlaceholderText("123"), { target: { value: "32" } });
    await fireEvent.click(schedule);
    expect(api).toHaveBeenCalledWith("/content-items/32/schedule-status", expect.objectContaining({ method: "POST" }));
});
