import crypto, { createHash } from 'node:crypto';
import path from 'node:path';
export class AssetStorageError extends Error {
    code;
    remediation;
    statusCode;
    constructor(message, code, remediation, statusCode = 503) {
        super(message);
        this.name = 'AssetStorageError';
        this.code = code;
        this.remediation = remediation;
        this.statusCode = statusCode;
    }
}
function sha256Hex(value) {
    return createHash('sha256').update(value).digest('hex');
}
function sanitizeFilename(filename) {
    const normalized = path.basename(filename || 'asset.bin').trim();
    const safe = normalized.replace(/[^a-zA-Z0-9._-]+/g, '-').replace(/^-+|-+$/g, '');
    return safe.length > 0 ? safe : 'asset.bin';
}
export function normalizeWebhookEvents(events) {
    const normalized = Array.from(new Set(events.map((event) => event.trim()).filter(Boolean)));
    if (normalized.length === 0) {
        throw new Error('Webhook events cannot be empty');
    }
    if (normalized.some(event => event.includes('|')))
        throw new Error('Invalid event name');
    return normalized;
}
export function serializeWebhookEvents(events) {
    return normalizeWebhookEvents(events).join('|');
}
export function parseWebhookEvents(events) {
    return events.split('|').map((event) => event.trim()).filter(Boolean);
}
export function signWebhookPayload(secret, body) {
    return crypto.createHmac('sha256', secret).update(body).digest('hex');
}
export function shouldDeliver(events, payload) {
    if (events.includes('*')) {
        return true;
    }
    const candidates = [
        `${payload.entityType}.${payload.action}`,
        `audit.${payload.action}`
    ];
    return candidates.some((candidate) => events.includes(candidate));
}
export async function storeAsset(storage, domainId, filename, bytes) {
    if (!Number.isSafeInteger(domainId) || domainId < 1)
        throw new RangeError('Invalid domain');
    const name = sanitizeFilename(filename);
    if (name === '.' || name === '..')
        throw new Error('Invalid asset name');
    const digest = sha256Hex(bytes);
    const result = await storage.put(domainId, name, bytes);
    if (result.byteHash !== digest || result.sizeBytes !== bytes.length)
        throw new Error('ASSET_INTEGRITY_MISMATCH');
    return result;
}
export async function deliverWebhook(subscription, event, send, timeoutMs = 5000, signatureHeader = 'x-lightheart-signature') {
    if (!/^x-[a-z0-9-]+-signature$/i.test(signatureHeader))
        throw new TypeError('Invalid signature header');
    if (!Number.isSafeInteger(event.domainId) || event.domainId <= 0 ||
        subscription.domainId !== event.domainId)
        throw new Error('TENANT_ISOLATION_VIOLATION');
    if (!shouldDeliver(subscription.events, event))
        return { delivered: false };
    if (!subscription.secret.trim())
        throw new Error('Missing signing secret');
    const body = JSON.stringify(event);
    const response = await send({ body, headers: {
            'content-type': 'application/json',
            [signatureHeader]: signWebhookPayload(subscription.secret, body)
        }, signal: AbortSignal.timeout(timeoutMs) });
    if (!(response.status >= 200 && response.status < 300))
        throw new Error('Webhook delivery failed');
    return { delivered: true, status: response.status };
}
