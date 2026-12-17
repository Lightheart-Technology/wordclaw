import { and, eq } from 'drizzle-orm';
import type { Transaction, Writer } from '../db/index.js';
import { contentItems, contentItemVersions } from '../db/schema.js';

export type Item = typeof contentItems.$inferSelect;
export type Patch = Partial<Pick<Item, 'data' | 'status' | 'contentTypeId'>>;

export class ContentWriteError extends Error {
    constructor(readonly statusCode: 400 | 403 | 404 | 409, readonly code: string, message: string,
        readonly remediation = 'Refresh the item and retry.', readonly context?: Record<string, unknown>) {
        super(message);
    }
}

export function assertVersion(current: Item, expected?: number) {
    if (expected !== undefined && expected !== current.version) {
        throw new ContentWriteError(409, 'VERSION_CONFLICT', 'Content version changed. Reload before saving.');
    }
}

// Compare-and-swap before archiving. The previous row is the exact version
// validated by the caller. A losing writer never creates a history entry.
export async function revise(tx: Transaction, current: Item, patch: Patch, updatedAt = new Date()) {
    const [saved] = await tx.update(contentItems)
        .set({
            data: patch.data,
            status: patch.status,
            contentTypeId: patch.contentTypeId,
            version: current.version + 1,
            updatedAt,
        })
        .where(and(eq(contentItems.domainId, current.domainId), eq(contentItems.id, current.id),
            eq(contentItems.version, current.version)))
        .returning();
    if (!saved) throw new ContentWriteError(409, 'VERSION_CONFLICT', 'Content changed during the write.');
    await tx.insert(contentItemVersions).values({
        contentItemId: current.id, version: current.version, data: current.data,
        status: current.status, createdAt: current.updatedAt,
    });
    return saved;
}

export async function insertItem(writer: Writer, input: typeof contentItems.$inferInsert) {
    const { domainId, contentTypeId, data, status } = input;
    const [item] = await writer.insert(contentItems).values({ domainId, contentTypeId, data, status }).returning();
    return item;
}

export async function removeItem(writer: Writer, domainId: number, id: number) {
    const [item] = await writer.delete(contentItems)
        .where(and(eq(contentItems.id, id), eq(contentItems.domainId, domainId))).returning();
    return item;
}
