import { fireEvent, render, screen } from "@testing-library/svelte";
import { afterEach, describe, expect, it, vi } from "vitest";
import JsonCodeBlock from "./JsonCodeBlock.svelte";

describe("WordClaw JSON copy", () => {
    afterEach(() => vi.unstubAllGlobals());

    it("copies the displayed JSON and resets feedback when the value changes", async () => {
        const writeText = vi.fn().mockResolvedValue(undefined);
        vi.stubGlobal("navigator", { clipboard: { writeText } });
        const { rerender } = render(JsonCodeBlock, { value: { title: "Draft" }, copyable: true });
        await fireEvent.click(screen.getByRole("button", { name: "Copy JSON" }));
        expect(writeText).toHaveBeenCalledWith(JSON.stringify({ title: "Draft" }, null, 2));
        await screen.findByText("Copied");
        await rerender({ value: "New content" });
        expect(screen.queryByText("Copied")).toBeNull();
    });

    it("reports unavailable clipboard access and leaves copying opt-in", async () => {
        vi.stubGlobal("navigator", {});
        const { rerender } = render(JsonCodeBlock, { value: "Draft" });
        expect(screen.queryByRole("button")).toBeNull();
        await rerender({ copyable: true });
        await fireEvent.click(screen.getByRole("button", { name: "Copy JSON" }));
        await screen.findByText("Copy failed");
    });
});
