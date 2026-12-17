export const AGENT_RUN_STATUSES = [
    'queued',
    'planning',
    'waiting_approval',
    'running',
    'succeeded',
    'failed',
    'cancelled'
];
export const AGENT_RUN_STEP_STATUSES = [
    'pending',
    'executing',
    'succeeded',
    'failed',
    'skipped'
];
export const AGENT_RUN_CONTROL_ACTIONS = [
    'approve',
    'pause',
    'resume',
    'cancel'
];
export class AgentRunServiceError extends Error {
    code;
    constructor(code, message) {
        super(message);
        this.code = code;
        this.name = 'AgentRunServiceError';
    }
}
export function isAgentRunStatus(value) {
    return AGENT_RUN_STATUSES.includes(value);
}
export function isAgentRunControlAction(value) {
    return AGENT_RUN_CONTROL_ACTIONS.includes(value);
}
export function resolveAgentRunTransition(currentStatus, action, hasStarted) {
    if (action === 'approve') {
        if (currentStatus === 'waiting_approval') {
            return 'running';
        }
        if (currentStatus === 'queued' || currentStatus === 'planning') {
            return 'running';
        }
        if (currentStatus === 'running') {
            return 'running';
        }
        throw new AgentRunServiceError('AGENT_RUN_INVALID_TRANSITION', `Cannot approve run from status '${currentStatus}'.`);
    }
    if (action === 'pause') {
        if (currentStatus === 'queued' || currentStatus === 'planning' || currentStatus === 'running' || currentStatus === 'waiting_approval') {
            return 'waiting_approval';
        }
        throw new AgentRunServiceError('AGENT_RUN_INVALID_TRANSITION', `Cannot pause run from status '${currentStatus}'.`);
    }
    if (action === 'resume') {
        if (currentStatus === 'waiting_approval') {
            return hasStarted ? 'running' : 'queued';
        }
        if (currentStatus === 'queued') {
            return 'running';
        }
        if (currentStatus === 'failed') {
            return 'queued';
        }
        if (currentStatus === 'running') {
            return currentStatus;
        }
        throw new AgentRunServiceError('AGENT_RUN_INVALID_TRANSITION', `Cannot resume run from status '${currentStatus}'.`);
    }
    if (action === 'cancel') {
        if (currentStatus === 'cancelled') {
            return 'cancelled';
        }
        if (currentStatus === 'succeeded' || currentStatus === 'failed') {
            throw new AgentRunServiceError('AGENT_RUN_INVALID_TRANSITION', `Cannot cancel run from terminal status '${currentStatus}'.`);
        }
        return 'cancelled';
    }
    throw new AgentRunServiceError('AGENT_RUN_INVALID_ACTION', `Unsupported action '${action}'.`);
}
function checkActor(actor, item, domainId) {
    if (!actor.actorId.trim() || !Number.isSafeInteger(domainId) || domainId <= 0 ||
        actor.domainId !== domainId || item.domainId !== domainId)
        throw new Error('TENANT_ISOLATION_VIOLATION');
    if (!Number.isSafeInteger(item.id) || item.id <= 0 || !Number.isSafeInteger(item.version)
        || item.version < 1 || item.version === Number.MAX_SAFE_INTEGER)
        throw new Error('INVALID_ITEM');
}
export function submitForReview(item, transition, actor, assignee) {
    checkActor(actor, item, transition.domainId);
    if (!assignee.trim() || !transition.toState.trim() || item.status === 'in_review'
        || item.status !== transition.fromState)
        throw new Error('INVALID_REVIEW_TRANSITION');
    if (transition.requiredRoles.length && !transition.requiredRoles.some(role => actor.scopes.has(role))) {
        throw new Error('UNAUTHORIZED_WORKFLOW_TRANSITION');
    }
    const version = item.version + 1;
    const task = { domainId: item.domainId, contentItemId: item.id, version, assignee,
        status: 'pending', fromState: item.status, toState: transition.toState };
    return { task, item: { ...item, version, status: 'in_review' } };
}
export function decideReview(item, task, actor, decision) {
    checkActor(actor, item, task.domainId);
    if (task.status !== 'pending' || item.status !== 'in_review' || task.contentItemId !== item.id
        || task.version !== item.version)
        throw new Error('INVALID_REVIEW_TASK_STATE_OR_NOT_FOUND');
    if (actor.actorId !== task.assignee && !actor.scopes.has('admin'))
        throw new Error('UNAUTHORIZED_REVIEW_DECISION');
    if (decision !== 'approved' && decision !== 'rejected')
        throw new Error('INVALID_DECISION');
    const status = decision === 'approved' ? task.toState : task.fromState;
    return { task: { ...task, status: decision, decidedBy: actor.actorId },
        item: { ...item, status, version: item.version + 1 } };
}
export function computeRetryRunAt(attempts, now = new Date()) {
    const backoffMs = Math.min(5 * 60 * 1000, 15 * 1000 * (2 ** Math.max(0, attempts - 1)));
    return new Date(now.getTime() + backoffMs);
}
export async function runNext(domainId, store, execute, clock = () => new Date()) {
    if (!Number.isSafeInteger(domainId) || domainId <= 0)
        throw new Error('INVALID_DOMAIN');
    const job = await store.claim(domainId, clock());
    if (!job)
        return null;
    if (job.domainId !== domainId || !Number.isSafeInteger(job.attempts) || job.attempts < 1 ||
        !Number.isSafeInteger(job.maxAttempts) || job.attempts > job.maxAttempts)
        throw new Error('INVALID_CLAIM');
    let outcome;
    try {
        outcome = { status: 'succeeded', result: await execute(job.payload) };
    }
    catch {
        outcome = job.attempts < job.maxAttempts
            ? { status: 'queued', runAt: computeRetryRunAt(job.attempts, clock()) }
            : { status: 'failed' };
    }
    if (!await store.settle(job, outcome))
        throw new Error('STALE_CLAIM');
    return outcome;
}
/** Plan a settlement once per approval or resume. Persist with a unique sourceCheckpointId. */
export function planSettlement(domainId, runId, history, settledStatus, now = new Date()) {
    if (![domainId, runId].every(n => Number.isSafeInteger(n) && n > 0) || !isAgentRunStatus(settledStatus)) {
        throw new Error('INVALID_RUN');
    }
    const scoped = history.filter(row => row.runId === runId && row.domainId === domainId);
    const latest = scoped.filter(row => ['control_approve', 'control_resume'].includes(row.checkpointKey))
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || b.id - a.id)[0];
    if (!latest)
        return null;
    const action = latest.checkpointKey.slice('control_'.length);
    const checkpointKey = latest.checkpointKey + '_settled';
    const interimStatus = latest.payload.toStatus ?? 'running';
    if (interimStatus === settledStatus || scoped.some(row => row.id > latest.id && row.checkpointKey === checkpointKey)) {
        return null;
    }
    return { domainId, runId, sourceCheckpointId: latest.id, checkpointKey,
        payload: { action, interimStatus, settledStatus, at: now.toISOString() } };
}
