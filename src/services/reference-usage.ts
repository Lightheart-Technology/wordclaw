import { and, asc, eq, gt, inArray, sql } from 'drizzle-orm';

import { db, type Transaction } from '../db/index.js';
import { contentItems, contentItemVersions, contentTypes } from '../db/schema.js';
import { extractAssetReferencesFromContent, extractContentReferencesFromContent } from './content-schema.js';

export type ReferenceUsage = {
    contentItemId: number;
    contentTypeId: number;
    contentTypeName: string;
    contentTypeSlug: string;
    path: string;
    version: number;
    status?: string;
    contentItemVersionId?: number;
};

export type ReferenceUsageSummary = {
    activeReferences: ReferenceUsage[];
    historicalReferences: ReferenceUsage[];
};

type ReferenceCarrier = {
    path: string;
};

type CandidateContentType = {
    id: number;
    name: string;
    slug: string;
    schema: string;
};

async function loadReferenceCandidateTypes(tx: Transaction, domainId: number): Promise<CandidateContentType[]> {
    return tx.select({
        id: contentTypes.id,
        name: contentTypes.name,
        slug: contentTypes.slug,
        schema: contentTypes.schema
    })
        .from(contentTypes)
        .where(and(
            eq(contentTypes.domainId, domainId),
            sql<boolean>`${contentTypes.schema} like '%x-wordclaw-field-kind%'`
        ));
}

async function collectReferenceUsage(
    domainId: number,
    extractMatches: (schemaText: string, dataText: string) => ReferenceCarrier[]
): Promise<ReferenceUsageSummary> {
    return db.transaction(async tx => {
        const types = await loadReferenceCandidateTypes(tx, domainId);
        const byId = new Map(types.map(type => [type.id, type]));
        const result: ReferenceUsageSummary = { activeReferences: [], historicalReferences: [] };
        if (!types.length) return result;
        const scope = and(eq(contentItems.domainId, domainId), inArray(contentItems.contentTypeId, [...byId.keys()]));

        // Only matching paths survive each page. Both scans see the same snapshot.
        const pageSize = 250;
        const scan = async (target: ReferenceUsage[], load: (after?: number) => Promise<Array<{
            id: number; contentItemId: number; contentTypeId: number; version: number; data: string;
            status?: string; contentItemVersionId?: number;
        }>>) => {
            let after: number | undefined;
            for (;;) {
                const rows = await load(after);
                for (const { id, data, ...row } of rows) {
                    const type = byId.get(row.contentTypeId);
                    if (!type) continue;
                    for (const { path } of extractMatches(type.schema, data)) {
                        target.push({ ...row, contentTypeName: type.name, contentTypeSlug: type.slug, path });
                    }
                }
                if (rows.length < pageSize) return;
                after = rows[rows.length - 1].id;
            }
        };
        await scan(result.activeReferences, after => tx.select({
            id: contentItems.id, contentItemId: contentItems.id, contentTypeId: contentItems.contentTypeId,
            status: contentItems.status, version: contentItems.version, data: contentItems.data,
        }).from(contentItems)
            .where(and(scope, after === undefined ? undefined : gt(contentItems.id, after)))
            .orderBy(asc(contentItems.id)).limit(pageSize));

        await scan(result.historicalReferences, after => tx.select({
            id: contentItemVersions.id, contentItemVersionId: contentItemVersions.id,
            contentItemId: contentItemVersions.contentItemId, contentTypeId: contentItems.contentTypeId,
            version: contentItemVersions.version, data: contentItemVersions.data,
        }).from(contentItemVersions)
            .innerJoin(contentItems, eq(contentItemVersions.contentItemId, contentItems.id))
            .where(and(scope, after === undefined ? undefined : gt(contentItemVersions.id, after)))
            .orderBy(asc(contentItemVersions.id)).limit(pageSize));

        return result;
    }, { isolationLevel: 'repeatable read', accessMode: 'read only' });
}

export async function findAssetUsage(domainId: number, assetId: number): Promise<ReferenceUsageSummary> {
    return collectReferenceUsage(
        domainId,
        (schemaText, dataText) => extractAssetReferencesFromContent(schemaText, dataText)
            .filter((reference) => reference.assetId === assetId)
    );
}

export async function findContentItemUsage(domainId: number, contentItemId: number): Promise<ReferenceUsageSummary> {
    return collectReferenceUsage(
        domainId,
        (schemaText, dataText) => extractContentReferencesFromContent(schemaText, dataText)
            .filter((reference) => reference.contentItemId === contentItemId)
    );
}
