import { and, eq } from 'drizzle-orm';
import { db, type Transaction } from '../db/index.js';
import { contentItems, contentItemVersions, contentTypes } from '../db/schema.js';
import { logAudit } from './audit.js';
import type { AuditActor } from './actor-identity.js';
import { findSingletonContentConflict, isSingletonContentType } from './content-type.service.js';
import { validateContentDataAgainstSchema } from './content-schema.js';
import { insertItem, assertVersion, ContentWriteError, revise, type Item, type Patch } from './content-revisions.js';
import { WorkflowService } from './workflow.js';
import { EmbeddingService } from './embedding.js';

type Command = {
    id: number;
    expectedVersion?: number;
    contentTypeId?: number;
    data?: unknown;
    status?: string;
};
type Context = { domainId: number; actor?: AuditActor; requestId?: string; dryRun?: boolean };
type Prepared = { current: Item; patch: Patch };

export function refreshIndex(domainId: number, item: Pick<Item, 'id' | 'status'>) {
    const task = item.status === 'published'
        ? EmbeddingService.syncItemEmbeddings(domainId, item.id)
        : EmbeddingService.deleteItemEmbeddings(domainId, item.id);
    void task.catch(console.error);
}

export async function checkWorkflow(domainId: number, typeId: number, status?: string, previous = 'draft') {
    if (status !== undefined && status !== previous && await WorkflowService.getActiveWorkflow(domainId, typeId)) {
        throw new ContentWriteError(403, 'WORKFLOW_TRANSITION_FORBIDDEN', 'Workflow transition forbidden',
            'Submit the content for review to change its status.');
    }
}

async function loadCurrent(domainId: number, input: Pick<Command, 'id' | 'expectedVersion'>) {
    const [current] = await db.select().from(contentItems)
        .where(and(eq(contentItems.id, input.id), eq(contentItems.domainId, domainId)));
    if (!current) throw new ContentWriteError(404, 'CONTENT_ITEM_NOT_FOUND', 'Content item not found');
    assertVersion(current, input.expectedVersion);
    return current;
}

async function prepare(domainId: number, input: Command, reserved: Map<number, number>): Promise<Prepared> {
    const patch: Patch = {};
    if (input.contentTypeId != null) patch.contentTypeId = input.contentTypeId;
    if (input.status != null) patch.status = input.status;
    if (input.data != null) patch.data = typeof input.data === 'string' ? input.data : JSON.stringify(input.data);
    if (!Object.keys(patch).length) throw new ContentWriteError(400, 'EMPTY_UPDATE_BODY', 'Empty update payload',
        'Provide at least one field (contentTypeId, data or status).');
    return validatePatch(await loadCurrent(domainId, input), domainId, patch, reserved);
}

async function validatePatch(current: Item, domainId: number, patch: Patch, reserved: Map<number, number>) {
    const typeId = patch.contentTypeId ?? current.contentTypeId;
    const [type] = await db.select().from(contentTypes)
        .where(and(eq(contentTypes.id, typeId), eq(contentTypes.domainId, domainId)));
    if (!type) throw new ContentWriteError(404, 'CONTENT_TYPE_NOT_FOUND', 'Content type not found');
    const invalid = await validateContentDataAgainstSchema(type.schema, patch.data ?? current.data, domainId);
    if (invalid) throw new ContentWriteError(400, invalid.code, invalid.error, invalid.remediation, invalid.context);
    await checkWorkflow(domainId, typeId, patch.status, current.status);
    if (typeId !== current.contentTypeId) {
        await checkWorkflow(domainId, current.contentTypeId, patch.status, current.status);
    }
    if (isSingletonContentType(type.kind)) {
        const owner = reserved.get(typeId) ?? (await findSingletonContentConflict(domainId, typeId, current.id))?.id;
        if (owner !== undefined && owner !== current.id) {
            throw new ContentWriteError(409, 'SINGLETON_CONTENT_ITEM_EXISTS', 'Singleton content item already exists',
                'Update the existing item.', { contentItemId: owner, contentTypeId: typeId });
        }
        reserved.set(typeId, current.id);
    }
    return { current, patch };
}

async function committed(ctx: Context, saved: Item, details: Record<string, unknown>, action: 'create' | 'update' | 'rollback' = 'update') {
    refreshIndex(ctx.domainId, saved);
    await logAudit(ctx.domainId, action, 'content_item', saved.id, details, ctx.actor, ctx.requestId);
}

export async function changeItem(ctx: Context, input: Command) {
    const { current, patch } = await prepare(ctx.domainId, input, new Map());
    if (ctx.dryRun) return { ...current, ...patch };
    const saved = await db.transaction(tx => revise(tx, current, patch));
    await committed(ctx, saved, patch);
    return saved;
}

export async function restoreItem(ctx: Context, input: { id: number; version: number; expectedVersion?: number }) {
    const current = await loadCurrent(ctx.domainId, input);
    const [snapshot] = await db.select().from(contentItemVersions).where(and(
        eq(contentItemVersions.contentItemId, current.id), eq(contentItemVersions.version, input.version)));
    if (!snapshot) throw new ContentWriteError(404, 'TARGET_VERSION_NOT_FOUND', 'Target version not found',
        'List available versions and select a snapshot.');
    const { patch } = await validatePatch(current, ctx.domainId, {
        data: snapshot.data, status: snapshot.status
    }, new Map());
    if (ctx.dryRun) return { id: current.id, version: current.version + 1 };
    const saved = await db.transaction(tx => revise(tx, current, patch));
    if (!saved) throw new ContentWriteError(404, 'CONTENT_ITEM_NOT_FOUND', 'Content item not found');
    await committed(ctx, saved, { fromVersion: current.version, toVersion: input.version }, 'rollback');
    return saved;
}

type Row = { index: number; ok: boolean; id?: number; version?: number; code?: string; error?: string };
type Creation = { contentTypeId: number; data: unknown; status?: string };
type Operation = { id: number; version: number; write: (tx: Transaction) => Promise<Item> };

export function createBatch(ctx: Context, items: Creation[], atomic: boolean) {
    return runBatch(ctx, items, atomic, 'create', async (input, reserved) => {
        const { domainId } = ctx;
        const { contentTypeId, status } = input;
        const [type] = await db.select().from(contentTypes)
            .where(and(eq(contentTypes.id, contentTypeId), eq(contentTypes.domainId, domainId)));
        if (!type) throw new ContentWriteError(404, 'CONTENT_TYPE_NOT_FOUND', 'Content type not found');
        const data = typeof input.data === 'string' ? input.data : JSON.stringify(input.data);
        const invalid = await validateContentDataAgainstSchema(type.schema, data, domainId);
        if (invalid) throw new ContentWriteError(400, invalid.code, invalid.error, invalid.remediation, invalid.context);
        await checkWorkflow(domainId, contentTypeId, status);
        if (isSingletonContentType(type.kind)) {
            if (reserved.has(contentTypeId) || await findSingletonContentConflict(domainId, contentTypeId)) {
                throw new ContentWriteError(409, 'SINGLETON_CONTENT_ITEM_EXISTS', 'Singleton content item already exists');
            }
            reserved.set(contentTypeId, 0);
        }
        return { id: 0, version: 1, write: tx => insertItem(tx, { domainId, contentTypeId, data, status: status || 'draft' }) };
    });
}

export function changeBatch(ctx: Context, items: Command[], atomic: boolean) {
    return runBatch(ctx, items, atomic, 'update', async (input, reserved) => {
        const { current, patch } = await prepare(ctx.domainId, input, reserved);
        return { id: current.id, version: current.version + 1, write: tx => revise(tx, current, patch) };
    });
}

async function runBatch<T>(ctx: Context, items: T[], atomic: boolean, action: 'create' | 'update',
    plan: (input: T, reserved: Map<number, number>) => Promise<Operation>) {
    const reserved = new Map<number, number>();
    const results: Row[] = [];
    const planned: Operation[] = [];
    const success = (index: number, item: Pick<Item, 'id' | 'version'>) => ({ index, ok: true, id: item.id, version: item.version });
    function failure(index: number, error: unknown) {
        if (!(error instanceof ContentWriteError)) throw error;
        const row = { index, ok: false, code: error.code, error: error.message };
        if (atomic && !ctx.dryRun) throw new ContentWriteError(400, 'BATCH_ATOMIC_FAILED',
            action === 'update' ? 'Atomic batch update failed' : 'Atomic batch create failed', 'Fix the failing item and retry.', row);
        return row;
    }
    for (const [index, input] of items.entries()) {
        try {
            const change = await plan(input, reserved);
            if (ctx.dryRun) {
                results.push(success(index, change));
            } else if (atomic) {
                planned.push(change);
            } else {
                const saved = await db.transaction(change.write);
                await committed(ctx, saved, { batch: true, mode: 'partial' }, action);
                results.push(success(index, saved));
            }
        } catch (error) {
            results.push(failure(index, error));
        }
    }
    if (planned.length) {
        // Acquire row locks in a stable order even if concurrent batches are reversed.
        const saved = await db.transaction(async tx => {
            const output: Item[] = [];
            const ordered = [...planned.entries()].sort((a, b) => a[1].id - b[1].id);
            for (const [index, change] of ordered) {
                try { output[index] = await change.write(tx); }
                catch (error) { failure(index, error); throw error; }
            }
            return output;
        });
        for (const [index, row] of saved.entries()) {
            await committed(ctx, row, { batch: true, mode: 'atomic' }, action);
            results.push(success(index, row));
        }
    }
    return { atomic, results };
}
