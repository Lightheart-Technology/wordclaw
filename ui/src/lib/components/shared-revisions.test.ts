import { render, screen } from "@testing-library/svelte";
import { describe, expect, it } from "vitest";
import { Badge } from "@lightheart/ui/svelte";
import { buildDiffEntries } from "@lightheart/revisions";
import { formatStatusLabel, resolveStatusBadgeVariant } from "../format";
import RevisionValue from "./RevisionValue.svelte";

describe("shared component integration", () => {
    it.each([
        ["published", "success", "bg-emerald-100"],
        ["in_review", "warning", "bg-amber-100"],
        ["archived", "danger", "bg-rose-100"],
        ["rejected", "danger", "bg-rose-100"],
        ["draft", "muted", "bg-slate-100"],
    ])("maps %s to the shared badge", (status, variant, expectedClass) => {
        const mapped = resolveStatusBadgeVariant(status);
        expect(mapped).toBe(variant);
        const { container } = render(Badge, { variant: mapped });
        expect(container.querySelector("span")?.classList.contains(expectedClass)).toBe(true);
    });

    it("renders a short revision inline with the application status label", () => {
        const [change] = buildDiffEntries({}, {}, "draft", "in_review");
        const full = formatStatusLabel(change.fullAfter);
        const { container } = render(RevisionValue, {
            preview: formatStatusLabel(change.after), full,
        });
        expect(container.textContent).toBe("In Review");
        expect(container.querySelector("details")).toBeNull();
    });

    it("retains the complete escaped value behind a shortened preview", () => {
        const body = "paragraph ".repeat(30) + "<b>update</b>";
        const [change] = buildDiffEntries({ body: "old" }, { body });
        const { container } = render(RevisionValue, { preview: change.after, full: change.fullAfter });
        expect(container.querySelector("summary")?.textContent).toBe(change.after);
        expect(screen.getByText(body)).toBeTruthy();
        expect(container.querySelector("b")).toBeNull();
    });
});
