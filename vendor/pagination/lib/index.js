export function encodeContentItemsCursor(createdAt, id) {
    return Buffer.from(JSON.stringify({ createdAt: typeof createdAt === 'string' ? createdAt : createdAt.toISOString(), id }), 'utf8').toString('base64url');
}
export function decodeContentItemsCursor(cursor) {
    try {
        const decoded = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
        if (!decoded.createdAt || typeof decoded.id !== 'number') {
            return null;
        }
        const createdAt = new Date(decoded.createdAt);
        if (Number.isNaN(createdAt.getTime())) {
            return null;
        }
        return {
            createdAt,
            // Retain PostgreSQL microseconds that JavaScript Date would truncate.
            ...(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{6}Z$/.test(decoded.createdAt)
                ? { preciseTimestamp: decoded.createdAt } : {}),
            id: decoded.id
        };
    }
    catch {
        return null;
    }
}
