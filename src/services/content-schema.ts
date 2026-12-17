import { and, eq, inArray } from 'drizzle-orm';
import {
    createSchemaTools,
    type ReferenceLookup
} from '@lightheart/content-schema';
import { db } from '../db/index.js';
import { assets, contentItems, contentTypes } from '../db/schema.js';

export type * from '@lightheart/content-schema';

const {
    compileSchemaManifest,
    validateContentTypeSchemaManifest,
    resolveContentTypeSchemaSource,
    validateContentTypeSchema,
    listQueryableContentFields,
    getPublicWriteSchemaConfig,
    getContentLifecycleSchemaConfig,
    getContentLocalizationSchemaConfig,
    getPublicWriteSubjectValue,
    validateContentDataAgainstSchema: validate,
    extractAssetReferencesFromContent,
    extractContentReferencesFromContent,
    redactPremiumFields,
    localizeContentData,
    localizeContentItem
} = createSchemaTools('x-wordclaw');

export {
    compileSchemaManifest,
    validateContentTypeSchemaManifest,
    resolveContentTypeSchemaSource,
    validateContentTypeSchema,
    listQueryableContentFields,
    getPublicWriteSchemaConfig,
    getContentLifecycleSchemaConfig,
    getContentLocalizationSchemaConfig,
    getPublicWriteSubjectValue,
    extractAssetReferencesFromContent,
    extractContentReferencesFromContent,
    redactPremiumFields,
    localizeContentData,
    localizeContentItem
};

// Restrict the SQL query and let the shared validator check the returned domain again.
const lookup: ReferenceLookup = {
    assets: (domainId, ids) => db.select({
        id: assets.id, domainId: assets.domainId, status: assets.status
    }).from(assets).where(and(eq(assets.domainId, domainId), eq(assets.status, 'active'), inArray(assets.id, ids))),
    items: (domainId, ids) => db.select({
        id: contentItems.id, domainId: contentItems.domainId, contentTypeId: contentItems.contentTypeId
    }).from(contentItems).where(and(eq(contentItems.domainId, domainId), inArray(contentItems.id, ids))),
    types: (domainId, slugs) => db.select({
        id: contentTypes.id, domainId: contentTypes.domainId, slug: contentTypes.slug
    }).from(contentTypes).where(and(eq(contentTypes.domainId, domainId), inArray(contentTypes.slug, slugs)))
};

export function validateContentDataAgainstSchema(schemaText: string, dataText: string, domainId: number) {
    return validate(schemaText, dataText, domainId, lookup);
}
