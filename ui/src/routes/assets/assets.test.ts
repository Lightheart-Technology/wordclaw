import { fireEvent, render, screen, waitFor } from "@testing-library/svelte";
import { afterEach, expect, it, vi } from "vitest";
import { fetchApi } from "$lib/api";
import AssetsPage from "./+page.svelte";

vi.mock("$lib/api", () => ({ fetchApi: vi.fn(), ApiError: class extends Error {} }));
vi.mock("$lib/ui-feedback.svelte", () => ({ feedbackStore: { pushToast: vi.fn() } }));

afterEach(() => vi.unstubAllGlobals());

it("copies only a signed link issued for the current asset", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    const assets = [1, 2].map((id) => ({
        id, filename: `file-${id}.txt`, mimeType: "text/plain", sizeBytes: 123,
        accessMode: "signed", status: "active", metadata: {}, createdAt: "2026-04-02T10:00:00Z",
        delivery: { contentPath: `/assets/${id}/content`, accessPath: `/assets/${id}/access` },
    }));
    let finish!: () => void;
    const pending = new Promise<void>((resolve) => { finish = resolve; });
    vi.mocked(fetchApi).mockImplementation(async (endpoint) => {
        if (endpoint.startsWith("/assets?")) return { data: assets };
        if (endpoint.endsWith("/access")) {
            if (endpoint === "/assets/1/access") await pending;
            return { data: { access: { signedUrl: `https://example.test${endpoint}`, ttlSeconds: 300 } } };
        }
        if (endpoint.endsWith("/used-by")) return { data: null };
        if (endpoint.includes("/derivatives")) return { data: [] };
        return { data: assets.find((asset) => endpoint === `/assets/${asset.id}`) };
    });
    render(AssetsPage);
    const issue = () => screen.getByRole("button", { name: "Issue signed link" });
    await fireEvent.click(await screen.findByRole("button", { name: "Issue signed link" }));
    expect(fetchApi).toHaveBeenCalledWith("/assets/1/access", expect.objectContaining({ method: "POST" }));
    await fireEvent.click(screen.getByText("file-2.txt"));
    await screen.findByText("/assets/2/content");
    finish();
    await waitFor(() => expect(issue()).toHaveProperty("disabled", false));
    expect(screen.queryByRole("button", { name: "Copy signed URL" })).toBeNull();
    await fireEvent.click(issue());
    await fireEvent.click(await screen.findByRole("button", { name: "Copy signed URL" }));
    expect(writeText).toHaveBeenCalledWith("https://example.test/assets/2/access");
    await screen.findByText("Copied");
});
