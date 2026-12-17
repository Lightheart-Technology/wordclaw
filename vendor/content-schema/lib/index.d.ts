export interface ReferenceLookup {
    assets(domainId: number, ids: number[]): Promise<{
        domainId: number;
        id: number;
        status: string;
    }[]>;
    items(domainId: number, ids: number[]): Promise<{
        domainId: number;
        id: number;
        contentTypeId: number;
    }[]>;
    types(domainId: number, slugs: string[]): Promise<{
        domainId: number;
        id: number;
        slug: string;
    }[]>;
}
export type ValidationFailure = {
    error: string;
    code: string;
    remediation: string;
    context?: Record<string, unknown>;
};
type JsonObject = Record<string, unknown>;
export type PublicWriteOperation = 'create' | 'update';
export type ContentLifecycleClock = 'createdAt' | 'updatedAt';
export type PublicWriteSchemaConfig = {
    enabled: true;
    subjectField: string;
    allowedOperations: PublicWriteOperation[];
    requiredStatus: string;
};
export type ContentLifecycleSchemaConfig = {
    enabled: true;
    ttlSeconds: number;
    archiveStatus: string;
    clock: ContentLifecycleClock;
};
export type AssetReference = {
    assetId: number;
    path: string;
};
export type ContentReference = {
    contentItemId: number;
    path: string;
    allowedContentTypeIds: number[];
    allowedContentTypeSlugs: string[];
};
export type QueryableContentFieldType = 'string' | 'number' | 'boolean';
export type QueryableContentField = {
    name: string;
    type: QueryableContentFieldType;
};
export type ContentLocalizationSchemaConfig = {
    enabled: true;
    supportedLocales: string[];
    defaultLocale: string;
};
export type LocalizeContentDataOptions = {
    locale?: string;
    fallbackLocale?: string;
};
export type ContentLocaleResolution = {
    requestedLocale: string;
    fallbackLocale: string;
    defaultLocale: string;
    localizedFieldCount: number;
    resolvedFieldCount: number;
    fallbackFieldCount: number;
    unresolvedFields: string[];
};
export type ContentTypeSchemaSource = 'schema' | 'manifest';
export type ContentTypeSchemaSourceInput = {
    schema?: unknown;
    schemaManifest?: unknown;
};
export type ResolvedContentTypeSchemaSource = {
    source: ContentTypeSchemaSource;
    schema: string;
    schemaManifest: string | null;
};
export type ContentTypeSchemaManifestFieldType = 'text' | 'textarea' | 'number' | 'checkbox' | 'select' | 'asset' | 'asset-list' | 'content-ref' | 'content-ref-list' | 'group' | 'array' | 'block-set';
export type ContentTypeSchemaManifestOption = {
    label?: string;
    value: string;
};
export type ContentTypeSchemaManifestField = {
    name: string;
    type: ContentTypeSchemaManifestFieldType;
    label?: string;
    description?: string;
    required?: boolean;
    localized?: boolean;
    integer?: boolean;
    min?: number;
    max?: number;
    minItems?: number;
    maxItems?: number;
    options?: Array<string | ContentTypeSchemaManifestOption>;
    itemType?: 'text' | 'textarea' | 'number' | 'checkbox' | 'select';
    itemInteger?: boolean;
    itemOptions?: Array<string | ContentTypeSchemaManifestOption>;
    allowedContentTypeIds?: number[];
    allowedContentTypeSlugs?: string[];
    fields?: ContentTypeSchemaManifestField[];
    blocks?: ContentTypeSchemaManifestBlock[];
};
export type ContentTypeSchemaManifestBlock = {
    type: string;
    label?: string;
    description?: string;
    fields: ContentTypeSchemaManifestField[];
};
export type ContentTypeSchemaManifest = {
    version?: number;
    title?: string;
    description?: string;
    fields: ContentTypeSchemaManifestField[];
    localization?: {
        enabled?: boolean;
        supportedLocales: string[];
        defaultLocale: string;
    };
    publicWrite?: {
        enabled?: boolean;
        subjectField: string;
        allowedOperations?: PublicWriteOperation[];
        requiredStatus?: string;
    };
    lifecycle?: {
        enabled?: boolean;
        ttlSeconds: number;
        archiveStatus?: string;
        clock?: ContentLifecycleClock;
    };
    preview?: {
        titleField?: string;
        subtitleField?: string;
        imageField?: string;
    };
};
/** Each namespace has a separate validator cache. Configure once per application. */
export declare function createSchemaTools(prefix?: string): {
    compileSchemaManifest: (manifestText: string) => {
        ok: true;
        manifest: ContentTypeSchemaManifest;
        schema: JsonObject;
        schemaText: string;
        manifestText: string;
    } | {
        ok: false;
        failure: ValidationFailure;
    };
    validateContentTypeSchemaManifest: (manifestText: string) => ValidationFailure | null;
    resolveContentTypeSchemaSource: (input: ContentTypeSchemaSourceInput, options?: {
        requireSource?: boolean;
    }) => {
        ok: true;
        value: ResolvedContentTypeSchemaSource | null;
    } | {
        ok: false;
        failure: ValidationFailure;
    };
    validateContentTypeSchema: (schemaText: string) => ValidationFailure | null;
    listQueryableContentFields: (schemaText: string) => QueryableContentField[];
    getPublicWriteSchemaConfig: (schemaText: string) => PublicWriteSchemaConfig | null;
    getContentLifecycleSchemaConfig: (schemaText: string) => ContentLifecycleSchemaConfig | null;
    getContentLocalizationSchemaConfig: (schemaText: string) => ContentLocalizationSchemaConfig | null;
    getPublicWriteSubjectValue: (schemaText: string, dataText: string) => string | null;
    validateContentDataAgainstSchema: (schemaText: string, dataText: string, domainId: number, lookup?: ReferenceLookup) => Promise<ValidationFailure | null>;
    extractAssetReferencesFromContent: (schemaText: string, dataText: string) => AssetReference[];
    extractContentReferencesFromContent: (schemaText: string, dataText: string) => ContentReference[];
    redactPremiumFields: (schemaText: string, dataText: string) => string;
    localizeContentData: (schemaText: string, dataText: string, options?: LocalizeContentDataOptions) => {
        data: string;
        localeResolution: ContentLocaleResolution | null;
    };
    localizeContentItem: <T extends {
        data: string;
    }>(item: T, schemaText: string, options?: LocalizeContentDataOptions) => T & {
        localeResolution?: ContentLocaleResolution;
    };
};
export declare const compileSchemaManifest: (manifestText: string) => {
    ok: true;
    manifest: ContentTypeSchemaManifest;
    schema: JsonObject;
    schemaText: string;
    manifestText: string;
} | {
    ok: false;
    failure: ValidationFailure;
}, validateContentTypeSchemaManifest: (manifestText: string) => ValidationFailure | null, resolveContentTypeSchemaSource: (input: ContentTypeSchemaSourceInput, options?: {
    requireSource?: boolean;
}) => {
    ok: true;
    value: ResolvedContentTypeSchemaSource | null;
} | {
    ok: false;
    failure: ValidationFailure;
}, validateContentTypeSchema: (schemaText: string) => ValidationFailure | null, listQueryableContentFields: (schemaText: string) => QueryableContentField[], getPublicWriteSchemaConfig: (schemaText: string) => PublicWriteSchemaConfig | null, getContentLifecycleSchemaConfig: (schemaText: string) => ContentLifecycleSchemaConfig | null, getContentLocalizationSchemaConfig: (schemaText: string) => ContentLocalizationSchemaConfig | null, getPublicWriteSubjectValue: (schemaText: string, dataText: string) => string | null, validateContentDataAgainstSchema: (schemaText: string, dataText: string, domainId: number, lookup?: ReferenceLookup) => Promise<ValidationFailure | null>, extractAssetReferencesFromContent: (schemaText: string, dataText: string) => AssetReference[], extractContentReferencesFromContent: (schemaText: string, dataText: string) => ContentReference[], redactPremiumFields: (schemaText: string, dataText: string) => string, localizeContentData: (schemaText: string, dataText: string, options?: LocalizeContentDataOptions) => {
    data: string;
    localeResolution: ContentLocaleResolution | null;
}, localizeContentItem: <T extends {
    data: string;
}>(item: T, schemaText: string, options?: LocalizeContentDataOptions) => T & {
    localeResolution?: ContentLocaleResolution;
};
export {};
