export type AuditAction = 'create' | 'update' | 'delete' | 'rollback' | 'restore' | 'purge' | 'preview';
export type AuditEventPayload = {
    id: number;
    domainId: number;
    action: string;
    entityType: string;
    entityId: number;
    userId: number | null;
    actorId: string | null;
    actorType: string | null;
    actorSource: string | null;
    details: string | null;
    createdAt: Date;
};
type Entry = Omit<AuditEventPayload, 'id'>;
export type AuditInput = Pick<Entry, 'domainId' | 'entityId' | 'entityType'> & {
    action: AuditAction;
    actor: {
        actorId: string;
        actorType: string;
        actorSource: string;
        userId?: number;
    };
    requestId?: string;
    details?: Record<string, unknown>;
};
export declare function serializeAuditDetails(details?: Record<string, unknown>, requestId?: string): string | null;
export declare function auditEntry(input: AuditInput, now?: Date): Entry;
export declare function logAudit(input: AuditInput, append: (entry: Entry) => Promise<number>, dispatch?: (event: AuditEventPayload) => Promise<void>): Promise<{
    readonly event: {
        id: number;
        domainId: number;
        action: string;
        entityType: string;
        entityId: number;
        userId: number | null;
        actorId: string | null;
        actorType: string | null;
        actorSource: string | null;
        details: string | null;
        createdAt: Date;
    };
    readonly delivery: "skipped";
} | {
    readonly event: {
        id: number;
        domainId: number;
        action: string;
        entityType: string;
        entityId: number;
        userId: number | null;
        actorId: string | null;
        actorType: string | null;
        actorSource: string | null;
        details: string | null;
        createdAt: Date;
    };
    readonly delivery: "sent";
} | {
    readonly event: {
        id: number;
        domainId: number;
        action: string;
        entityType: string;
        entityId: number;
        userId: number | null;
        actorId: string | null;
        actorType: string | null;
        actorSource: string | null;
        details: string | null;
        createdAt: Date;
    };
    readonly delivery: "failed";
}>;
export {};
