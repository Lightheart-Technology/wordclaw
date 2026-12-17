import { describe, expect, it } from 'vitest';
import { buildDiffEntries } from '@lightheart/revisions';

describe('revision comparison', () => {
    it('retains the changed suffix and the full values', () => {
        const prefix = 'x'.repeat(150);
        const [change] = buildDiffEntries({ text: prefix+'A' }, { text: prefix+'B' });
        expect(change.before).toContain('A');
        expect(change.after).toContain('B');
        expect(change.fullBefore).toBe(prefix+'A');
        expect(change.fullAfter).toBe(prefix+'B');
    });
    it('shows a length difference even for identical repeated tails', () => {
        const [change] = buildDiffEntries({ text: 'a'.repeat(150) }, { text: 'a'.repeat(151) });
        expect(change.before).not.toBe(change.after);
    });
    it('distinguishes types, nested paths and arrays', () => {
        const old = { a: { b: 1 }, 'a.b': '1', tags: ['x'.repeat(160), true] };
        const next = { a: { b: '1' }, 'a.b': 1, tags: ['x'.repeat(160), false] };
        const changes = buildDiffEntries(JSON.stringify(old), next);
        expect(new Set(changes.map(item => item.key)).size).toBe(3);
        for (const change of changes) expect(change.before).not.toBe(change.after);
    });
    it('compares in the requested direction, including status and empty values', () => {
        expect(buildDiffEntries({ a: null }, { b: '' }, 'published', 'draft').map(x => x.change))
            .toEqual(['changed','removed','added']);
        expect(buildDiffEntries({ a: [1,2] }, { a: [1,2] })).toEqual([]);
        expect(buildDiffEntries({ a: '{}' }, { a: {} })).toHaveLength(1);
    });
});
