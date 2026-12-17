import { createHash } from 'node:crypto';
import { validateContentDataAgainstSchema } from '@lightheart/content-schema';
const hash = (text) => createHash('sha256').update(text).digest('hex');
function indexResults(domainId, rows) {
    if (!Number.isSafeInteger(domainId) || domainId < 1)
        throw new RangeError('Invalid domain');
    const map = new Map();
    for (const row of rows) {
        if (row.domainId !== domainId)
            throw new Error('TENANT_ISOLATION_VIOLATION');
        if (![row.contentItemId, row.version].every(id => Number.isSafeInteger(id) && id > 0) ||
            map.has(row.contentItemId))
            throw new Error('INVALID_CANDIDATE');
        map.set(row.contentItemId, row);
    }
    return map;
}
export function validationOutcome(target, failure) {
    return failure ? {
        status: 'failed', errorMessage: failure.error,
        responseSnapshot: { valid: false, code: failure.code, details: failure.context?.details ?? null }
    } : {
        status: 'succeeded', errorMessage: null,
        responseSnapshot: { valid: true, contentItemId: target.id, contentTypeId: target.contentTypeId, itemStatus: target.status }
    };
}
export async function evaluate(domainId, rows, lookup, validate = validateContentDataAgainstSchema) {
    const results = [];
    for (const row of indexResults(domainId, rows).values()) {
        const { contentItemId, version, data, schema } = row;
        const failure = await validate(schema, data, domainId, lookup);
        results.push({ domainId, contentItemId, version, dataHash: hash(data), schemaHash: hash(schema),
            status: failure ? 'failed' : 'succeeded', code: failure?.code ?? null });
    }
    return results;
}
export function regressions(domainId, baseline, current) {
    const prior = indexResults(domainId, baseline);
    const next = indexResults(domainId, current);
    const failures = [];
    for (const [contentItemId, result] of prior) {
        if (result.status !== 'succeeded')
            continue;
        const candidate = next.get(contentItemId);
        if (!candidate)
            failures.push({ contentItemId, reason: 'MISSING_RESULT' });
        else if (candidate.version < result.version)
            failures.push({ contentItemId, reason: 'STALE_VERSION' });
        else if (candidate.status !== 'succeeded')
            failures.push({ contentItemId, reason: candidate.code ?? 'FAILED' });
    }
    return failures;
}
