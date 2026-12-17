import { fireEvent, render, screen } from "@testing-library/svelte";
import { expect, it, vi } from "vitest";
import RevisionPicker from "./RevisionPicker.svelte";

it("keeps the picker in sync with comparison buttons and emits numeric versions", async () => {
    const onSelect = vi.fn();
    const props = { versions: [{ version: 3 }, { version: 1 }], selected: 3, onSelect };
    const { rerender } = render(RevisionPicker, props);
    const picker = screen.getByRole("combobox", { name: "Compare version" }) as HTMLSelectElement;
    expect(picker.value).toBe("3");
    await rerender({ ...props, selected: 1 });
    expect(picker.value).toBe("1");
    await fireEvent.change(picker, { target: { value: "3" } });
    expect(onSelect).toHaveBeenCalledExactlyOnceWith(3);
});
