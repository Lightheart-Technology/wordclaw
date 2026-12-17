import { fireEvent, render, screen, waitFor } from "@testing-library/svelte";
import { expect, it, vi } from "vitest";
import { fetchApi } from "$lib/api";
import Content from "./+page.svelte";
import { feedbackStore } from "$lib/ui-feedback.svelte";

vi.mock("$lib/api", () => ({
    fetchApi: vi.fn(),
    ApiError: class extends Error {},
}));

it("shows the shared heading and empty state after loading schemas", async () => {
    vi.mocked(fetchApi).mockResolvedValue({ data: [] });
    render(Content);
    expect(await screen.findByText("No content schemas are available yet.")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Recently active schemas" })).toBeTruthy();
});

it("uses the shared pagination footer to navigate in both directions", async () => {
    const offsets: number[] = [];
    vi.mocked(fetchApi).mockImplementation(async path => {
        if (path.startsWith("/content-types?")) {
            return { data: [{ id: 8, name: "Article", slug: "article", schema: "{}" }] };
        }
        if (path.endsWith("/workflows/active")) return { data: null };
        if (!path.startsWith("/content-items?")) throw new Error(path);
        const offset = Number(new URL(path, "https://example.test").searchParams.get("offset"));
        offsets.push(offset);
        return {
            data: [{ id: offset + 1, data: { title: "Test" }, status: "draft", version: 1, publicationState: "draft" }],
            meta: { total: 2, limit: 1, offset, hasMore: offset === 0 },
        };
    });
    render(Content);
    await fireEvent.click(await screen.findByRole("button", { name: /Article/ }));
    await screen.findByText("Showing 1–1 of 2");
    const button = (name: string) => screen.getByRole("button", { name }) as HTMLButtonElement;
    expect(button("Previous").disabled).toBe(true);
    await fireEvent.click(button("Next"));
    await screen.findByText("Showing 2–2 of 2");
    expect(button("Next").disabled).toBe(true);
    await fireEvent.click(button("Previous"));
    await screen.findByText("Showing 1–1 of 2");
    expect(offsets).toEqual([0, 1, 0]);
});

const schema = {
    id: 8, name: "News", slug: "news", description: "Editorial content",
    schema: JSON.stringify({
        type: "object", required: ["title"],
        properties: {
            title: { type: "string", description: "Headline" }, featured: { type: "boolean" },
            count: { type: "integer" }, tags: { type: "array", items: { type: "string" } },
        },
    }),
    stats: { itemCount: 1, statusCounts: { draft: 1 }, lastItemUpdatedAt: "2026-04-15T10:00:00Z" },
};
const article = {
    id: 12, contentTypeId: 8, version: 3, status: "draft", workingCopyVersion: 3,
    publicationState: "changed", publishedVersion: 2,
    createdAt: "2026-04-15T10:00:00Z", updatedAt: "2026-04-16T10:00:00Z",
    data: { title: "Current headline", author: "Editor", summary: "Story" },
};

function loadEditorialData() {
    const api = vi.mocked(fetchApi);
    api.mockClear().mockImplementation(async (path, options) => {
        if (path.startsWith("/content-types?")) return { data: [schema] };
        if (path.endsWith("/workflows/active")) {
            return { data: { name: "Editorial", transitions: [{ id: 3, fromState: "draft", toState: "in_review" }] } };
        }
        if (path.startsWith("/content-items?")) return {
            data: [article], meta: { total: 1, limit: 20, offset: 0, hasMore: false },
        };
        if (path.endsWith("/versions")) return {
            data: [{ ...article, version: 2, status: "published", data: { title: "Prior headline" } }],
        };
        if (path.endsWith("/used-by")) return { data: { activeReferences: [], historicalReferences: [] } };
        if (path.endsWith("/comments")) return {
            data: options?.method === "POST" ? { id: 1, comment: "Ready", createdAt: article.createdAt } : [],
        };
        if (path.endsWith("/rollback") || path.endsWith("/submit")) return { data: {} };
        throw new Error(path);
    });
    render(Content);
    return api;
}

async function inspectArticle() {
    await fireEvent.click(await screen.findByRole("button", { name: /News/ }));
    await fireEvent.click((await screen.findAllByText("Current headline"))[0]);
    await screen.findByText("Restore snapshot v2");
}

it("shows the shared revision diff and confirms the current version before restoring", async () => {
    const api = loadEditorialData();
    await inspectArticle();
    expect(screen.getAllByText("Prior headline").length).toBeGreaterThan(0);
    await fireEvent.click(screen.getByText("Restore snapshot v2"));
    const request = feedbackStore.confirmRequest;
    expect(request?.message).toContain("title: Current headline -> Prior headline");
    expect(api.mock.calls.some(([url]) => url.endsWith("/rollback"))).toBe(false);
    await request!.onConfirm();
    expect(api).toHaveBeenCalledWith("/content-items/12/rollback", {
        method: "POST", body: JSON.stringify({ version: 2, expectedVersion: 3 }),
    });
});

it("posts a comment and submits the item using the selected workflow transition", async () => {
    const api = loadEditorialData();
    await inspectArticle();
    await fireEvent.input(screen.getByPlaceholderText("Add a comment"), { target: { value: "Ready" } });
    await fireEvent.click(screen.getByText("Post"));
    await waitFor(() => expect(api).toHaveBeenCalledWith("/content-items/12/comments", {
        method: "POST", body: JSON.stringify({ comment: "Ready" }),
    }));
    await fireEvent.click(screen.getByText("Move to In Review"));
    expect(api).toHaveBeenCalledWith("/content-items/12/submit", {
        method: "POST", body: JSON.stringify({ workflowTransitionId: 3 }),
    });
});

it("searches schemas, opens field details and applies the draft filter", async () => {
    const api = loadEditorialData();
    await fireEvent.click(await screen.findByText("Choose schema"));
    const search = screen.getByPlaceholderText("Find a content schema");
    await fireEvent.input(search, { target: { value: "missing" } });
    expect(screen.getByText(/No schemas match/)).toBeTruthy();
    await fireEvent.input(search, { target: { value: "News" } });
    await fireEvent.click(await screen.findByRole("radio"));
    await fireEvent.click(screen.getByText("Apply"));
    await fireEvent.click((await screen.findAllByText("Info"))[0]);
    expect(screen.getByRole("dialog", { name: "Schema details" })).toBeTruthy();
    await fireEvent.click(screen.getAllByLabelText("Close schema details")[0]);
    await fireEvent.click(screen.getByText(/More filters/));
    await fireEvent.click(screen.getByRole("button", { name: /Draft/ }));
    await waitFor(() => expect(api.mock.calls.some(([path]) => path.includes("status=draft"))).toBe(true));
    await fireEvent.click(screen.getByText("Clear"));
    expect(screen.queryByText("Active filters")).toBeNull();
});
