export function buildPublicationState(item, publishedVersion) {
    if (item.status === 'published') {
        return {
            publicationState: 'published',
            workingCopyVersion: item.version,
            publishedVersion: item.version
        };
    }
    if (publishedVersion) {
        return {
            publicationState: 'changed',
            workingCopyVersion: item.version,
            publishedVersion: publishedVersion.version
        };
    }
    return {
        publicationState: 'draft',
        workingCopyVersion: item.version,
        publishedVersion: null
    };
}
function positive(n) { return Number.isSafeInteger(n) && n > 0; }
function check(domainId, item) {
    if (!positive(domainId) || item.domainId !== domainId)
        throw new Error('TENANT_ISOLATION_VIOLATION');
    if (![item.id, item.version, item.contentTypeId].every(positive) || !item.status.trim() ||
        !Number.isFinite(item.updatedAt.getTime()))
        throw new Error('INVALID_REVISION');
    JSON.parse(item.data);
}
export function readView(domainId, current, history, draft = false) {
    check(domainId, current);
    let published = current.status === 'published' ? current : null;
    for (const row of history) {
        if (row.domainId === domainId && row.id === current.id && row.status === 'published'
            && row.version < current.version && row.version > (published?.version ?? 0))
            published = row;
    }
    const selected = draft ? current : published;
    if (!selected)
        return null;
    check(domainId, selected);
    return { ...structuredClone(selected), ...buildPublicationState(current, published) };
}
export function revise(domainId, current, expected, patch, now = new Date()) {
    check(domainId, current);
    if (current.version !== expected)
        throw new Error('VERSION_CONFLICT');
    const next = { ...current, data: patch.data ?? current.data, status: patch.status ?? current.status,
        contentTypeId: patch.contentTypeId ?? current.contentTypeId, updatedAt: now, version: expected + 1 };
    check(domainId, next);
    return structuredClone({ archive: current, next });
}
export function rollback(domainId, current, expected, target) {
    check(domainId, target);
    if (target.id !== current.id || target.version >= current.version || current.contentTypeId !== target.contentTypeId) {
        throw new Error('INVALID_TARGET');
    }
    return revise(domainId, current, expected, target);
}
export function exportBatch(domainId, items) {
    return JSON.stringify({ items: items.map(item => {
            check(domainId, item);
            return { contentTypeId: item.contentTypeId, data: item.data, status: item.status };
        }) });
}
export async function prepareImport(domainId, json, validate) {
    const rows = JSON.parse(json)?.items;
    if (!positive(domainId) || !Array.isArray(rows))
        throw new Error('INVALID_BATCH');
    const items = [];
    const errors = [];
    for (const [index, raw] of rows.entries()) {
        if (!positive(raw?.contentTypeId) || typeof raw.data !== 'string' || typeof raw.status !== 'string'
            || !raw.status.trim()) {
            errors.push({ index, code: 'INVALID_ROW' });
            continue;
        }
        try {
            JSON.parse(raw.data);
        }
        catch {
            errors.push({ index, code: 'INVALID_JSON' });
            continue;
        }
        const row = Object.freeze({ data: raw.data, contentTypeId: raw.contentTypeId, status: raw.status });
        const code = await validate(domainId, row);
        if (code !== null)
            errors.push({ index, code });
        else
            items.push(row);
    }
    return { items: errors.length ? [] : items, errors };
}
