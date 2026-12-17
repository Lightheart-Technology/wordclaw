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
        !/[{}]/.test(text.replace(/{{(brand|text|tone|locale|title)}}/g, '')), 'Include {{text}} and only supported placeholders')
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
export function problem(statusCode, code, message) {
    throw Object.assign(new Error(message), { statusCode, code });
}
export function compose(profile, template, options, request, source) {
    if (request.locale !== profile.locale || request.tone !== profile.tone) {
        problem(422, 'BRAND_CONTEXT', 'Check the requested locale and tone against the brand.');
    }
    const fields = { brand: profile.name, title: request.title, text: source,
        locale: profile.locale, tone: profile.tone };
    let length = 0;
    const text = template.template.replace(/{{(\w+)}}/g, (_, key) => {
        const value = fields[key];
        length += value.length;
        if (length > options.maxChars)
            problem(422, 'PRESET_LENGTH', 'Output exceeds the preset limit.');
        return value;
    }).trim();
    if (!text || text.length > options.maxChars)
        problem(422, 'PRESET_LENGTH', 'Invalid output length.');
    const normalize = (s) => s.normalize('NFKC').toLowerCase();
    const whole = normalize(request.title + '\n' + text);
    if (profile.required.some(t => !whole.includes(normalize(t))) ||
        profile.forbidden.some(t => whole.includes(normalize(t))) ||
        whole.split(/[.!?\n]+/).some(s => s.trim().split(/\s+/).length > profile.maxSentenceWords)) {
        problem(422, 'BRAND_LANGUAGE', 'Check required terms, excluded wording and sentence length.');
    }
    return { title: request.title, text, tags: options.tags, locale: profile.locale };
}
