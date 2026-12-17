export type AssetStorageProviderName = string;
export type StoredAssetDescriptor = {
    provider: AssetStorageProviderName;
    storageKey: string;
    sizeBytes: number;
    byteHash: string;
};
export type AssetObjectStat = {
    sizeBytes: number;
    byteHash: string | null;
};
export type IssuedDirectAssetUpload = {
    provider: AssetStorageProviderName;
    storageKey: string;
    method: 'PUT';
    uploadUrl: string;
    uploadHeaders: Record<string, string>;
    expiresAt: Date;
};
export declare class AssetStorageError extends Error {
    code: string;
    remediation: string;
    statusCode: number;
    constructor(message: string, code: string, remediation: string, statusCode?: number);
}
export interface AssetStorageProvider {
    put(domainId: number, filename: string, bytes: Buffer): Promise<StoredAssetDescriptor>;
    read(storageKey: string): Promise<Buffer>;
    remove(storageKey: string): Promise<void>;
    stat(storageKey: string): Promise<AssetObjectStat>;
    issueDirectUpload(domainId: number, filename: string, mimeType: string, expiresAt: Date): Promise<IssuedDirectAssetUpload>;
}
export type AuditEventPayload = {
    entityType: string;
    action: string;
};
export declare function normalizeWebhookEvents(events: string[]): string[];
export declare function serializeWebhookEvents(events: string[]): string;
export declare function parseWebhookEvents(events: string): string[];
export declare function signWebhookPayload(secret: string, body: string): string;
export declare function shouldDeliver(events: string[], payload: AuditEventPayload): boolean;
export declare function storeAsset(storage: Pick<AssetStorageProvider, 'put'>, domainId: number, filename: string, bytes: Buffer): Promise<StoredAssetDescriptor>;
export type Subscription = {
    domainId: number;
    events: string[];
    secret: string;
};
export declare function deliverWebhook(subscription: Subscription, event: AuditEventPayload & {
    id: number;
    domainId: number;
}, send: (request: {
    body: string;
    headers: Record<string, string>;
    signal: AbortSignal;
}) => Promise<{
    status: number;
}>, timeoutMs?: number, signatureHeader?: string): Promise<{
    readonly delivered: false;
    readonly status?: undefined;
} | {
    readonly delivered: true;
    readonly status: number;
}>;
