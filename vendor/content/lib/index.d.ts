export interface Revision {
    id: number;
    domainId: number;
    contentTypeId: number;
    status: string;
    version: number;
    data: string;
    updatedAt: Date;
}
export declare function buildPublicationState(item: Pick<Revision, 'status' | 'version'>, publishedVersion: Pick<Revision, 'version'> | null | undefined): {
    publicationState: 'published' | 'changed' | 'draft';
    workingCopyVersion: number;
    publishedVersion: number | null;
};
export declare function readView(domainId: number, current: Revision, history: readonly Revision[], draft?: boolean): {
    publicationState: "published" | "changed" | "draft";
    workingCopyVersion: number;
    publishedVersion: number | null;
    id: number;
    domainId: number;
    contentTypeId: number;
    status: string;
    version: number;
    data: string;
    updatedAt: Date;
} | null;
export declare function revise(domainId: number, current: Revision, expected: number, patch: Partial<Pick<Revision, 'status' | 'data' | 'contentTypeId'>>, now?: Date): {
    archive: Revision;
    next: {
        data: string;
        status: string;
        contentTypeId: number;
        updatedAt: Date;
        version: number;
        id: number;
        domainId: number;
    };
};
export declare function rollback(domainId: number, current: Revision, expected: number, target: Revision): {
    archive: Revision;
    next: {
        data: string;
        status: string;
        contentTypeId: number;
        updatedAt: Date;
        version: number;
        id: number;
        domainId: number;
    };
};
export declare function exportBatch(domainId: number, items: readonly Revision[]): string;
export type BatchRow = Pick<Revision, 'contentTypeId' | 'data' | 'status'>;
export declare function prepareImport(domainId: number, json: string, validate: (domainId: number, row: Readonly<BatchRow>) => Promise<string | null>): Promise<{
    items: BatchRow[];
    errors: {
        index: number;
        code: string;
    }[];
}>;
