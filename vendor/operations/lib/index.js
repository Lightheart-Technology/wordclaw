function isRecord(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
}
function asNumber(value) {
    return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}
function averageOrNull(values) {
    if (values.length === 0) {
        return null;
    }
    return Math.round(values.reduce((sum, value) => sum + value, 0) / values.length);
}
export function normalizeWindowHours(value) {
    if (value === undefined) {
        return 24;
    }
    return Math.max(1, Math.min(Math.floor(value), 720));
}
export function getMetrics(domainId, records, events, options = {}) {
    if (!Number.isSafeInteger(domainId) || domainId <= 0)
        throw new RangeError('Invalid domain');
    const windowHours = normalizeWindowHours(options.windowHours);
    const runType = options.runType?.trim() || undefined;
    const now = options.now ?? new Date();
    const windowStart = new Date(now.getTime() - windowHours * 60 * 60 * 1000);
    const include = (row) => row.domainId === domainId && (!runType || row.runType === runType)
        && row.createdAt <= now;
    const runs = records.filter(include);
    const checkpoints = events.filter(row => include(row) && row.createdAt >= windowStart);
    const queue = {
        queued: 0,
        planning: 0,
        waitingApproval: 0,
        running: 0,
    };
    const outcomeCounts = {
        succeeded: 0,
        failed: 0,
        cancelled: 0,
    };
    const queueToStartSamples = [];
    const completionSamples = [];
    const throughput = {
        createdRuns: 0,
        startedRuns: 0,
        completedRuns: 0,
        reviewActionsPlanned: 0,
        reviewActionsSucceeded: 0,
        qualityChecksPlanned: 0,
        qualityChecksSucceeded: 0,
    };
    const failureClasses = {
        policyDenied: 0,
        reviewExecutionFailed: 0,
        qualityValidationFailed: 0,
        settledFailed: 0,
    };
    for (const run of runs) {
        if (run.status === 'queued') {
            queue.queued += 1;
        }
        else if (run.status === 'planning') {
            queue.planning += 1;
        }
        else if (run.status === 'waiting_approval') {
            queue.waitingApproval += 1;
        }
        else if (run.status === 'running') {
            queue.running += 1;
        }
        if (run.createdAt >= windowStart) {
            throughput.createdRuns += 1;
        }
        if (run.startedAt && run.startedAt <= now && run.startedAt >= windowStart) {
            throughput.startedRuns += 1;
            queueToStartSamples.push(Math.max(0, run.startedAt.getTime() - run.createdAt.getTime()));
        }
        if (run.completedAt && run.completedAt <= now && run.completedAt >= windowStart) {
            throughput.completedRuns += 1;
            completionSamples.push(Math.max(0, run.completedAt.getTime() - run.createdAt.getTime()));
            if (run.status === 'succeeded') {
                outcomeCounts.succeeded += 1;
            }
            else if (run.status === 'failed') {
                outcomeCounts.failed += 1;
            }
            else if (run.status === 'cancelled') {
                outcomeCounts.cancelled += 1;
            }
        }
    }
    for (const checkpoint of checkpoints) {
        const payload = isRecord(checkpoint.payload) ? checkpoint.payload : {};
        if (checkpoint.checkpointKey === 'planned_review_actions') {
            throughput.reviewActionsPlanned += asNumber(payload.selectedCount) ?? 0;
            continue;
        }
        if (checkpoint.checkpointKey === 'review_execution_completed') {
            throughput.reviewActionsSucceeded += asNumber(payload.succeededCount) ?? 0;
            continue;
        }
        if (checkpoint.checkpointKey === 'planned_quality_checks') {
            throughput.qualityChecksPlanned += asNumber(payload.selectedCount) ?? 0;
            continue;
        }
        if (checkpoint.checkpointKey === 'quality_validation_completed') {
            throughput.qualityChecksSucceeded += asNumber(payload.succeededCount) ?? 0;
            continue;
        }
        if (checkpoint.checkpointKey === 'policy_denied') {
            failureClasses.policyDenied += 1;
            continue;
        }
        if (checkpoint.checkpointKey === 'review_execution_failed') {
            failureClasses.reviewExecutionFailed += 1;
            continue;
        }
        if (checkpoint.checkpointKey === 'quality_validation_failed') {
            failureClasses.qualityValidationFailed += 1;
            continue;
        }
        if (checkpoint.checkpointKey.endsWith('_settled')
            && payload.settledStatus === 'failed') {
            failureClasses.settledFailed += 1;
        }
    }
    const completedTotal = outcomeCounts.succeeded + outcomeCounts.failed + outcomeCounts.cancelled;
    return {
        window: {
            hours: windowHours,
            from: windowStart.toISOString(),
            to: now.toISOString(),
            runType: runType ?? null,
        },
        queue: {
            backlog: queue.queued + queue.planning + queue.waitingApproval + queue.running,
            ...queue,
        },
        outcomes: {
            ...outcomeCounts,
            completionRate: completedTotal === 0
                ? null
                : Number((outcomeCounts.succeeded / completedTotal).toFixed(4)),
        },
        latencyMs: {
            queueToStartAvg: averageOrNull(queueToStartSamples),
            queueToStartSamples: queueToStartSamples.length,
            completionAvg: averageOrNull(completionSamples),
            completionSamples: completionSamples.length,
        },
        throughput,
        failureClasses,
    };
}
export async function consumeRead(domainId, current, compareAndSet, now = new Date()) {
    if (!Number.isSafeInteger(domainId) || domainId < 1 || current.domainId !== domainId ||
        current.status !== 'active')
        return { granted: false, reason: 'entitlement_not_found_or_inactive' };
    if (!Number.isFinite(now.getTime()) || (current.expiresAt !== null && !(current.expiresAt > now))) {
        return { granted: false, reason: 'entitlement_expired' };
    }
    const reads = current.remainingReads;
    if (reads !== null && (!Number.isSafeInteger(reads) || reads <= 0)) {
        return { granted: false, reason: 'remaining_reads_exhausted' };
    }
    const updated = { ...current, remainingReads: reads === null ? null : reads - 1,
        status: reads === 1 ? 'exhausted' : 'active' };
    if (!await compareAndSet(current, updated))
        return { granted: false, reason: 'race_condition_exhaustion' };
    return { granted: true, remainingReads: updated.remainingReads };
}
export async function readiness(probes) {
    const checks = await Promise.all(Object.entries(probes).map(async ([name, probe]) => {
        try {
            return { name, ready: await probe() === true };
        }
        catch {
            return { name, ready: false };
        }
    }));
    return { status: checks.length && checks.every(check => check.ready) ? 'ready' : 'degraded', checks };
}
/** Pure preflight. Recheck against current usage in the transaction that records the charge. */
export function checkBudget(domainId, plan, spentCents, enabledTiers, now = new Date()) {
    if (!Number.isSafeInteger(domainId) || domainId < 1 || plan?.domainId !== domainId
        || !enabledTiers.includes(plan.tier) || !(plan.expiresAt > now)) {
        return { allowed: false, code: 'INACTIVE_PLAN' };
    }
    if (![spentCents, plan.monthlyBudgetCents, plan.renderCents].every(n => Number.isSafeInteger(n) && n >= 0)) {
        throw new RangeError('INVALID_BUDGET');
    }
    if (spentCents + plan.renderCents > plan.monthlyBudgetCents) {
        return { allowed: false, code: 'BUDGET_EXCEEDED' };
    }
    return { allowed: true, chargeCents: plan.renderCents,
        remainingCents: plan.monthlyBudgetCents - spentCents - plan.renderCents };
}
