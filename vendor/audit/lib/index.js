export function serializeAuditDetails(details, requestId) {
    const context = { ...details };
    delete context.requestId;
    if (requestId)
        context.requestId = requestId;
    return Object.keys(context).length ? JSON.stringify(context) : null;
}
export function auditEntry(input, now = new Date()) {
    const { domainId, action, entityType, entityId, actor, requestId, details } = input;
    if (![domainId, entityId].every(n => Number.isSafeInteger(n) && n > 0) || !actor.actorId.trim() ||
        !entityType.trim() || !Number.isFinite(now.getTime()))
        throw new Error('INVALID_AUDIT_ENTRY');
    return {
        domainId, action, entityType, entityId, userId: actor.userId ?? null,
        actorId: actor.actorId, actorType: actor.actorType, actorSource: actor.actorSource,
        details: serializeAuditDetails(details, requestId),
        createdAt: new Date(now)
    };
}
export async function logAudit(input, append, dispatch) {
    const entry = auditEntry(input);
    const id = await append(entry);
    if (!Number.isSafeInteger(id) || id < 1)
        throw new Error('INVALID_AUDIT_ID');
    const event = { ...entry, id };
    if (!dispatch)
        return { event, delivery: 'skipped' };
    try {
        await dispatch(structuredClone(event));
        return { event, delivery: 'sent' };
    }
    catch {
        // The entry already exists. Retry notification separately using its event ID.
        return { event, delivery: 'failed' };
    }
}
