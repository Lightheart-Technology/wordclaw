export declare const AGENT_RUN_STATUSES: readonly ["queued", "planning", "waiting_approval", "running", "succeeded", "failed", "cancelled"];
export declare const AGENT_RUN_STEP_STATUSES: readonly ["pending", "executing", "succeeded", "failed", "skipped"];
export declare const AGENT_RUN_CONTROL_ACTIONS: readonly ["approve", "pause", "resume", "cancel"];
export type AgentRunStatus = (typeof AGENT_RUN_STATUSES)[number];
export type AgentRunStepStatus = (typeof AGENT_RUN_STEP_STATUSES)[number];
export type AgentRunControlAction = (typeof AGENT_RUN_CONTROL_ACTIONS)[number];
export declare class AgentRunServiceError extends Error {
    readonly code: string;
    constructor(code: string, message: string);
}
export declare function isAgentRunStatus(value: string): value is AgentRunStatus;
export declare function isAgentRunControlAction(value: string): value is AgentRunControlAction;
export declare function resolveAgentRunTransition(currentStatus: AgentRunStatus, action: AgentRunControlAction, hasStarted: boolean): AgentRunStatus;
type Actor = {
    domainId: number;
    actorId: string;
    scopes: ReadonlySet<string>;
};
type Item = {
    domainId: number;
    id: number;
    version: number;
    status: string;
};
export type Transition = {
    domainId: number;
    fromState: string;
    toState: string;
    requiredRoles: readonly string[];
};
export type Review = {
    domainId: number;
    contentItemId: number;
    version: number;
    assignee: string;
    fromState: string;
    toState: string;
    status: 'pending' | 'approved' | 'rejected';
};
export declare function submitForReview<T extends Item>(item: T, transition: Transition, actor: Actor, assignee: string): {
    task: Review;
    item: Omit<T, 'status' | 'version'> & {
        status: 'in_review';
        version: number;
    };
};
export declare function decideReview<T extends Item>(item: T, task: Review, actor: Actor, decision: 'approved' | 'rejected'): {
    task: Review & {
        decidedBy: string;
    };
    item: Omit<T, 'status' | 'version'> & {
        status: string;
        version: number;
    };
};
export type Claim<T> = {
    id: number;
    domainId: number;
    attempts: number;
    maxAttempts: number;
    payload: T;
};
export type Outcome<R> = {
    status: 'succeeded';
    result: R;
} | {
    status: 'queued';
    runAt: Date;
} | {
    status: 'failed';
};
export interface JobStore<T, R> {
    claim(domainId: number, now: Date): Promise<Claim<T> | null>;
    settle(job: Claim<T>, outcome: Outcome<R>): Promise<boolean>;
}
export declare function computeRetryRunAt(attempts: number, now?: Date): Date;
export declare function runNext<T, R>(domainId: number, store: JobStore<T, R>, execute: (payload: T) => Promise<R>, clock?: () => Date): Promise<Outcome<R> | null>;
export interface ControlCheckpoint {
    id: number;
    domainId: number;
    runId: number;
    createdAt: Date;
    checkpointKey: string;
    payload: {
        toStatus?: AgentRunStatus;
    };
}
/** Plan a settlement once per approval or resume. Persist with a unique sourceCheckpointId. */
export declare function planSettlement(domainId: number, runId: number, history: readonly ControlCheckpoint[], settledStatus: AgentRunStatus, now?: Date): {
    domainId: number;
    runId: number;
    sourceCheckpointId: number;
    checkpointKey: string;
    payload: {
        action: string;
        interimStatus: "queued" | "planning" | "waiting_approval" | "running" | "succeeded" | "failed" | "cancelled";
        settledStatus: "queued" | "planning" | "waiting_approval" | "running" | "succeeded" | "failed" | "cancelled";
        at: string;
    };
} | null;
export {};
