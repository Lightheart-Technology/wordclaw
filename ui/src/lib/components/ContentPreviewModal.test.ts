import { fireEvent, render, screen } from "@testing-library/svelte";
import { expect, it, vi } from "vitest";
import { fetchApi, ApiError } from "$lib/api";
import Preview from "./ContentPreviewModal.svelte";

vi.mock("$lib/api", () => ({ fetchApi: vi.fn(), ApiError: class extends Error {} }));

function preview() {
    const props = {
        open: true,
        contentItem: {
            id: 8, version: 3, status: "in_review",
            data: {
                title: "Test", author: "Editor", tags: ["test", { id: 7 }],
                webUrl: "https://example.test/", details: { enabled: true },
                body: "A".repeat(145), missing: null,
            },
        },
        contentType: { name: "Article" }, taskId: 18,
        onclose: vi.fn(), onrevised: vi.fn(),
    };
    render(Preview, props);
    return props;
}

it("renders structured fields and cancels editing before closing", async () => {
    const { onclose } = preview();
    expect(screen.getByText("In Review")).toBeTruthy();
    expect(screen.getByRole("link").getAttribute("href")).toBe("https://example.test/");
    expect(screen.getByText('{"id":7}')).toBeTruthy();
    expect(screen.queryByText("Missing")).toBeNull();
    await fireEvent.click(screen.getByLabelText("Revise Title"));
    expect(screen.getByRole("button", { name: "Revise Field" }).hasAttribute("disabled")).toBe(true);
    await fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(onclose).not.toHaveBeenCalled();
    await fireEvent.keyDown(window, { key: "Escape" });
    expect(onclose).toHaveBeenCalledOnce();
});

it("keeps the prompt on failure and sends a scoped retry", async () => {
    const { onrevised } = preview();
    const result = { contentItemId: 8, contentVersion: 4 };
    vi.mocked(fetchApi).mockRejectedValueOnce(new ApiError("Try again", "REVISION_FAILED")).mockResolvedValueOnce({ data: result });
    await fireEvent.click(screen.getByLabelText("Revise Title"));
    await fireEvent.input(screen.getByRole("textbox"), { target: { value: "  Shorter  " } });
    const submit = screen.getByRole("button", { name: "Revise Field" });
    await fireEvent.click(submit);
    await screen.findByText("Try again");
    expect(onrevised).not.toHaveBeenCalled();
    await fireEvent.click(submit);
    expect(fetchApi).toHaveBeenLastCalledWith("/review-tasks/18/revise", {
        method: "POST",
        body: JSON.stringify({ prompt: "Revise the 'Title' field (key: title): Shorter" }),
    });
    expect(onrevised).toHaveBeenCalledWith(result);
});
