import crypto from 'node:crypto';
export const ALLOWED_SCOPES = ['content:read', 'content:write', 'audit:read', 'admin'];
export function hashApiKey(rawKey) {
    return crypto.createHash('sha256').update(rawKey).digest('hex');
}
export function parseScopes(scopesText) {
    return new Set(scopesText
        .split('|')
        .map((scope) => scope.trim())
        .filter(Boolean));
}
function validId(id) {
    return Number.isSafeInteger(id) && id > 0;
}
export async function authenticate(raw, findByHash, now = new Date()) {
    if (!raw?.trim() || !Number.isFinite(now.getTime()))
        return null;
    const hash = hashApiKey(raw);
    const row = await findByHash(hash);
    if (!row || row.revokedAt !== null || !validId(row.domainId) || !validId(row.id)
        || !/^[a-f0-9]{64}$/.test(row.keyHash) ||
        !crypto.timingSafeEqual(Buffer.from(row.keyHash), Buffer.from(hash)))
        return null;
    if (row.expiresAt !== null && (!(row.expiresAt instanceof Date) || !(row.expiresAt > now)))
        return null;
    return { actorId: 'api_key:' + row.id, domainId: row.domainId, scopes: parseScopes(row.scopes) };
}
export function createAccessPolicy(names, implications = []) {
    const allowed = new Set(names);
    const grants = implications.map(([from, to]) => [from, to]);
    if (!allowed.size || names.some(name => !name || name !== name.trim() || name.includes('|')) ||
        grants.some(([from, to]) => !allowed.has(from) || !allowed.has(to))) {
        throw new TypeError('Invalid scope policy');
    }
    function normalizeScopes(scopes) {
        const unique = Array.from(new Set(scopes.map((scope) => scope.trim()).filter(Boolean)));
        const invalid = unique.filter((scope) => !allowed.has(scope));
        if (invalid.length > 0) {
            throw new Error(`Invalid scopes: ${invalid.join(', ')}`);
        }
        return unique;
    }
    function serializeScopes(scopes) {
        return normalizeScopes(scopes).join('|');
    }
    function authorize(principal, domainId, scope, requiredRoles = []) {
        if (!principal?.actorId?.trim())
            return { allowed: false, code: 'AUTH_REQUIRED' };
        if (!validId(domainId) || domainId !== principal.domainId) {
            return { allowed: false, code: 'TENANT_ISOLATION_VIOLATION' };
        }
        const { scopes } = principal;
        if (!allowed.has(scope) || !(scopes.has(scope) || grants.some(([from, to]) => to === scope && scopes.has(from)))) {
            return { allowed: false, code: 'AUTH_INSUFFICIENT_SCOPE' };
        }
        if (requiredRoles.length && !requiredRoles.some(role => scopes.has(role))) {
            return { allowed: false, code: 'ROLE_REQUIRED' };
        }
        return { allowed: true, code: 'ALLOWED_SCOPE_MATCH' };
    }
    return { authorize, normalizeScopes, serializeScopes };
}
export const { authorize, normalizeScopes, serializeScopes } = createAccessPolicy(ALLOWED_SCOPES, [
    ...ALLOWED_SCOPES.map(name => ['admin', name]),
    ['content:write', 'content:read']
]);
export function maskSecret(secret) {
    const normalized = secret.trim();
    if (normalized.length <= 8)
        return '***';
    return normalized.slice(0, 4) + '...' + normalized.slice(-4);
}
