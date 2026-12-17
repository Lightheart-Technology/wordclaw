import { render, screen, fireEvent, waitFor } from "@testing-library/svelte";
import { describe, expect, it, vi, afterEach } from "vitest";
import { ApiError } from "$lib/api";
import ConfirmDialog from "./ConfirmDialog.svelte";
import { feedbackStore } from "$lib/ui-feedback.svelte";

describe("ConfirmDialog", () => {
    afterEach(() => {
        feedbackStore.closeConfirm();
        feedbackStore.toasts = [];
    });

    it("does not render when no confirm request is active", () => {
        render(ConfirmDialog);
        expect(screen.queryByRole("dialog")).toBeNull();
    });

    it("renders the dialog when a confirm request is opened", async () => {
        render(ConfirmDialog);

        feedbackStore.openConfirm({
            title: "Delete item",
            message: "Are you sure you want to delete this item?",
            confirmLabel: "Delete",
            confirmIntent: "danger",
            onConfirm: async () => {},
        });

        await waitFor(() => {
            expect(screen.getByRole("dialog")).toBeTruthy();
        });

        expect(screen.getByText("Delete item")).toBeTruthy();
        expect(
            screen.getByText("Are you sure you want to delete this item?"),
        ).toBeTruthy();
        expect(screen.getByText("Delete")).toBeTruthy();
        expect(screen.getByText("Cancel")).toBeTruthy();
    });

    it("calls onConfirm and closes on confirm click", async () => {
        const onConfirm = vi.fn().mockResolvedValue(undefined);
        render(ConfirmDialog);

        feedbackStore.openConfirm({
            title: "Confirm action",
            message: "Proceed?",
            confirmLabel: "Yes",
            confirmIntent: "primary",
            onConfirm,
        });

        await waitFor(() => {
            expect(screen.getByText("Yes")).toBeTruthy();
        });

        await fireEvent.click(screen.getByText("Yes"));

        await waitFor(() => {
            expect(onConfirm).toHaveBeenCalledOnce();
            expect(screen.queryByRole("dialog")).toBeNull();
        });
    });

    it("reports a rejected restore once and keeps the API recovery instructions", async () => {
        render(ConfirmDialog);
        feedbackStore.openConfirm({
            title: "Restore snapshot",
            message: "Proceed?",
            confirmLabel: "Restore",
            confirmIntent: "danger",
            failureTitle: "Rollback Failed",
            onConfirm: async () => {
                throw new ApiError("Version changed", "VERSION_CONFLICT", "Reload the item.");
            },
        });

        await fireEvent.click(await screen.findByText("Restore"));
        await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
        expect(feedbackStore.toasts).toMatchObject([{
            severity: "error",
            title: "Rollback Failed",
            message: "Version changed",
            code: "VERSION_CONFLICT",
            remediation: "Reload the item.",
        }]);
    });

    it("closes on cancel click", async () => {
        render(ConfirmDialog);

        feedbackStore.openConfirm({
            title: "Confirm",
            message: "Proceed?",
            confirmLabel: "OK",
            confirmIntent: "primary",
            onConfirm: async () => {},
        });

        await waitFor(() => {
            expect(screen.getByText("Cancel")).toBeTruthy();
        });

        await fireEvent.click(screen.getByText("Cancel"));

        await waitFor(() => {
            expect(screen.queryByRole("dialog")).toBeNull();
        });
    });
});
