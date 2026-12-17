export declare function normalizeWindowHours(value?: number): number;
export type AgentRunMetrics = {
    window: {
        hours: number;
        from: string;
        to: string;
        runType: string | null;
    };
    queue: {
        backlog: number;
        queued: number;
        planning: number;
        waitingApproval: number;
        running: number;
    };
    outcomes: {
        succeeded: number;
        failed: number;
        cancelled: number;
        completionRate: number | null;
    };
    latencyMs: {
        queueToStartAvg: number | null;
        queueToStartSamples: number;
        completionAvg: number | null;
        completionSamples: number;
    };
    throughput: {
        createdRuns: number;
        startedRuns: number;
        completedRuns: number;
        reviewActionsPlanned: number;
        reviewActionsSucceeded: number;
        qualityChecksPlanned: number;
        qualityChecksSucceeded: number;
    };
    failureClasses: {
        policyDenied: number;
        reviewExecutionFailed: number;
        qualityValidationFailed: number;
        settledFailed: number;
    };
};
interface Sample {
    domainId: number;
    runType: string;
    createdAt: Date;
}
export interface Run extends Sample {
    status: string;
    startedAt?: Date | null;
    completedAt?: Date | null;
}
export interface Checkpoint extends Sample {
    checkpointKey: string;
    payload: unknown;
}
export declare function getMetrics(domainId: number, records: readonly Run[], events: readonly Checkpoint[], options?: {
    windowHours?: number;
    runType?: string;
    now?: Date;
}): AgentRunMetrics;
export interface Entitlement {
    domainId: number;
    id: number;
    status: 'pending' | 'active' | 'expired' | 'exhausted';
    expiresAt: Date | null;
    remainingReads: number | null;
}
export declare function consumeRead(domainId: number, current: Entitlement, compareAndSet: (expected: Entitlement, updated: Entitlement) => Promise<boolean>, now?: Date): Promise<{
    readonly granted: false;
    readonly reason: "entitlement_not_found_or_inactive";
    readonly remainingReads?: undefined;
} | {
    readonly granted: false;
    readonly reason: "entitlement_expired";
    readonly remainingReads?: undefined;
} | {
    readonly granted: false;
    readonly reason: "remaining_reads_exhausted";
    readonly remainingReads?: undefined;
} | {
    readonly granted: false;
    readonly reason: "race_condition_exhaustion";
    readonly remainingReads?: undefined;
} | {
    readonly granted: true;
    readonly remainingReads: number | null;
    readonly reason?: undefined;
}>;
export declare function readiness(probes: Record<string, () => Promise<boolean>>): Promise<{
    status: string;
    checks: {
        name: string;
        ready: boolean;
    }[];
}>;
export interface Plan {
    domainId: number;
    tier: string;
    expiresAt: Date;
    monthlyBudgetCents: number;
    renderCents: number;
}
/** Pure preflight. Recheck against current usage in the transaction that records the charge. */
export declare function checkBudget(domainId: number, plan: Plan | null, spentCents: number, enabledTiers: readonly string[], now?: Date): {
    readonly allowed: false;
    readonly code: "INACTIVE_PLAN";
    readonly chargeCents?: undefined;
    readonly remainingCents?: undefined;
} | {
    readonly allowed: false;
    readonly code: "BUDGET_EXCEEDED";
    readonly chargeCents?: undefined;
    readonly remainingCents?: undefined;
} | {
    readonly allowed: true;
    readonly chargeCents: number;
    readonly remainingCents: number;
    readonly code?: undefined;
};
export {};
