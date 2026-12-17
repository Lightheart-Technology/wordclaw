import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';

export const slug = z.string().regex(/^[a-z0-9][a-z0-9_-]{0,62}$/);
const version = z.int().min(0).max(2147483646);
const label = z.string().trim().min(1).max(100);
const tags = z.array(slug).max(30).transform(values => [...new Set(values)].sort());
const terms = z.array(label).max(50);
const locale = z.string().regex(/^[a-z]{2}(-[A-Z]{2})?$/);
export const brand = z.strictObject({
    name: label, locale, tone: label, required: terms, forbidden: terms,
    maxSentenceWords: z.int().min(1).max(200)
});
export const prompt = z.strictObject({
    template: z.string().min(1).max(8000)
        .refine(text => text.includes('{{text}}') &&
            !/[{}]/.test(text.replace(/{{(brand|text|tone|locale|title)}}/g, '')),
        'Include {{text}} and only supported placeholders')
});
export const preset = z.strictObject({
    brand: slug, prompt: slug, tags, maxChars: z.int().min(1).max(50000)
});
const documentBody = z.strictObject({
    title: label, text: z.string().trim().min(1).max(50000), tags, locale
});
export const resource = z.discriminatedUnion('kind', [
    z.strictObject({ kind: z.literal('brand'), body: brand }),
    z.strictObject({ kind: z.literal('prompt'), body: prompt }),
    z.strictObject({ kind: z.literal('preset'), body: preset }),
    z.strictObject({ kind: z.literal('document'), body: documentBody })
]);
export const write = z.strictObject({ slug, expectedVersion: version, resource });
export const produce = z.strictObject({
    slug, expectedVersion: version, preset: slug,
    source: z.strictObject({ itemId: z.int().positive(), version: version.positive(), field: label }),
    title: label, locale, tone: label
});
export const subscription = z.strictObject({
    tier: z.enum(['standard', 'plus']), expiresAt: z.iso.datetime(),
    monthlyBudgetCents: z.int().min(0).max(1000000000),
    renderCents: z.int().min(0).max(1000000)
});

export function problem(statusCode: number, code: string, message: string): never {
    throw Object.assign(new Error(message), { statusCode, code });
}

export function compose(profile: z.infer<typeof brand>, template: z.infer<typeof prompt>,
    options: z.infer<typeof preset>, request: z.infer<typeof produce>, source: string) {
    if (request.locale !== profile.locale || request.tone !== profile.tone) {
        problem(422, 'BRAND_CONTEXT', 'Check the requested locale and tone against the brand.');
    }
    const fields = { brand: profile.name, title: request.title, text: source,
        locale: profile.locale, tone: profile.tone };
    let length = 0;
    const text = template.template.replace(/{{(\w+)}}/g, (_, key: keyof typeof fields) => {
        const value = fields[key];
        length += value.length;
        if (length > options.maxChars) problem(422, 'PRESET_LENGTH', 'Output exceeds the preset limit.');
        return value;
    }).trim();
    if (!text || text.length > options.maxChars) problem(422, 'PRESET_LENGTH', 'Invalid output length.');
    const normalize = (s: string) => s.normalize('NFKC').toLowerCase();
    const whole = normalize(request.title + '\n' + text);
    if (profile.required.some(t => !whole.includes(normalize(t))) ||
        profile.forbidden.some(t => whole.includes(normalize(t))) ||
        whole.split(/[.!?\n]+/).some(s => s.trim().split(/\s+/).length > profile.maxSentenceWords)) {
        problem(422, 'BRAND_LANGUAGE', 'Check required terms, excluded wording and sentence length.');
    }
    return { title: request.title, text, tags: options.tags, locale: profile.locale };
}

export function digest(value: string) {
    return createHash('sha256').update(value).digest('hex');
}

// A short-lived capability only for an explicitly shared immutable revision.
// Derive a separate signing key per UTC day. Yesterday's links work until expiry.
const ticket = z.strictObject({ domain: z.int().positive(), slug, version: version.positive(),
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

export function deliveryPage(doc: z.infer<typeof documentBody>) {
    const escape = (s: string) => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
    return '<!doctype html><html lang="' + doc.locale + '"><meta charset="utf-8">' +
        '<meta name="viewport" content="width=device-width, initial-scale=1"><title>' + escape(doc.title) +
        '</title><style>body{margin:8vh auto;padding:0 6vw;max-width:65ch;color:#153332;font:18px/1.65 system-ui}' +
        'article{white-space:pre-wrap;overflow-wrap:anywhere}h1{line-height:1.15}</style>' +
        '<article><h1>' + escape(doc.title) + '</h1>' + escape(doc.text) + '</article></html>';
}
