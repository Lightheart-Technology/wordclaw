export type DiffEntry = {
    key: string;
    before: string;
    after: string;
    fullBefore: string;
    fullAfter: string;
    change: "added" | "removed" | "changed";
};

// Only decode the transport envelope. A text field may itself contain JSON.
function fields(input: unknown) {
    if (typeof input === "string") {
        try { input = JSON.parse(input); } catch { /* plain text */ }
    }
    const result = new Map<string, unknown>();
    function visit(value: unknown, path: string) {
        if (value && typeof value === "object" && Object.keys(value).length) {
            for (const [name, child] of Object.entries(value)) {
                const childPath = Array.isArray(value) ? `${path}[${name}]`
                    : /^[A-Za-z_$][\w$]*$/.test(name) && (path || name !== "status")
                        ? (path ? path + "." : "") + name
                        : path + "[" + JSON.stringify(name) + "]";
                visit(child, childPath);
            }
        } else {
            result.set(path || "(root)", value);
        }
    }
    visit(input, "");
    return result;
}

function preview(text: string, start: number) {
    if (text.length <= 120) return text;
    const offset = Math.max(0, Math.min(start - 45, text.length - 116));
    return (offset ? "…" : "") + text.slice(offset, offset + 116) +
        (offset + 116 < text.length ? "…" : "");
}

export function buildDiffEntries(before: unknown, after: unknown, fromStatus?: string, toStatus?: string) {
    const left = fields(before);
    const right = fields(after);
    const changes: DiffEntry[] = [];
    function compare(key: string, a: unknown, b: unknown) {
        if (JSON.stringify(a) === JSON.stringify(b)) return;
        const show = (value: unknown) => value === undefined ? "—"
            : typeof value === "string" && value !== "" && value !== "—" &&
              (typeof a === typeof b || a === undefined || b === undefined)
                ? value : JSON.stringify(value);
        const fullBefore = show(a);
        const fullAfter = show(b);
        let start = 0;
        while (start < fullBefore.length && fullBefore[start] === fullAfter[start]) start++;
        let before = preview(fullBefore, start);
        let after = preview(fullAfter, start);
        if (before === after) {
            before += ` (${fullBefore.length})`;
            after += ` (${fullAfter.length})`;
        }
        changes.push({
            key, fullBefore, fullAfter,
            before, after,
            change: a === undefined ? "added" : b === undefined ? "removed" : "changed",
        });
    }
    if (fromStatus && toStatus) compare("status", fromStatus, toStatus);
    for (const key of [...new Set([...left.keys(), ...right.keys()])].sort()) {
        compare(key, left.get(key), right.get(key));
    }
    return changes;
}
