import { slug, problem, type DocumentBody } from '@lightheart/brand-context';
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';

export { brand, slug, prompt, preset, resource, write, produce, problem, compose } from '@lightheart/brand-context';

export const subscription = z.strictObject({
    tier: z.enum(['standard', 'plus']), expiresAt: z.iso.datetime(),
    monthlyBudgetCents: z.int().min(0).max(1000000000),
    renderCents: z.int().min(0).max(1000000)
});

export function digest(value: string) {
    return createHash('sha256').update(value).digest('hex');
}

// A short-lived capability only for an explicitly shared immutable revision.
// Derive a separate signing key per UTC day. Yesterday's links work until expiry.
const ticket = z.strictObject({ domain: z.int().positive(), slug, version: z.int().positive().max(2147483646),
    issued: z.int().positive(), expires: z.int().positive() });
const day = 86400000;
function signature(data: string, issued: number, secret: string) {
    const key = createHmac('sha256', secret).update('studio/delivery/v1/' + Math.floor(issued / day)).digest();
    return createHmac('sha256', key).update(data).digest();
}

export function issueDelivery(domain: number, name: string, revision: number, secret: string, now = Date.now()) {
    if (Buffer.byteLength(secret) < 32) problem(503, 'DELIVERY_DISABLED', 'Configure a dedicated delivery secret.');
    const claims = ticket.parse({ domain, slug: name, version: revision, issued: now, expires: now + 900000 });
    const data = Buffer.from(JSON.stringify(claims)).toString('base64url');
    return data + '.' + signature(data, now, secret).toString('base64url');
}

export function readDelivery(token: string, secret: string, now = Date.now()) {
    if (Buffer.byteLength(secret) < 32 || !/^[\w-]{1,512}\.[\w-]{43}$/.test(token)) return null;
    const [data, mac] = token.split('.');
    try {
        const claims = ticket.parse(JSON.parse(Buffer.from(data, 'base64url').toString('utf8')));
        if (claims.issued > now || claims.expires <= now || claims.expires - claims.issued !== 900000) return null;
        return timingSafeEqual(signature(data, claims.issued, secret), Buffer.from(mac, 'base64url')) ? claims : null;
    } catch { return null; }
}

export function deliveryPage(doc: DocumentBody) {
    const escape = (s: string) => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
    return '<!doctype html><html lang="' + doc.locale + '"><meta charset="utf-8">' +
        '<meta name="viewport" content="width=device-width, initial-scale=1"><title>' + escape(doc.title) +
        '</title><style>body{margin:8vh auto;padding:0 6vw;max-width:65ch;color:#153332;font:18px/1.65 system-ui}' +
        'article{white-space:pre-wrap;overflow-wrap:anywhere}h1{line-height:1.15}</style>' +
        '<article><h1>' + escape(doc.title) + '</h1>' + escape(doc.text) + '</article></html>';
}
