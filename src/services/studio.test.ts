import { describe, expect, it } from 'vitest';
import { brand, compose, issueDelivery, preset, prompt, readDelivery, resource } from './studio.js';

const profile = brand.parse({
    name: 'North', locale: 'nl-NL', tone: 'direct', required: ['Noord'], forbidden: ['spam'], maxSentenceWords: 4
});
const template = prompt.parse({ template: '{{brand}} / {{text}}' });
const spec = preset.parse({ brand: 'north', prompt: 'short', tags: ['team', 'news', 'team'], maxChars: 50 });
const request = {
    slug: 'first', expectedVersion: 0, preset: 'short', title: 'Noord', locale: 'nl-NL', tone: 'direct',
    source: { itemId: 1, version: 1, field: 'name' }
};

describe('Studio rules', () => {
    it('rejects unknown tokens, ambiguous fields and unsafe locales', () => {
        expect(prompt.safeParse({ template: '{{unknown}} {{text}}' }).success).toBe(false);
        expect(prompt.safeParse({ template: '{{title}}' }).success).toBe(false);
        expect(resource.safeParse({ kind: 'preset', body: { ...spec, domainId: 1 } }).success).toBe(false);
        expect(brand.safeParse({ ...profile, locale: 'en\u0022' }).success).toBe(false);
    });

    it('expands templates once and canonicalizes tags', () => {
        expect(compose(profile, template, spec, request, '{{tone}}')).toMatchObject({
            text: 'North / {{tone}}', tags: ['news', 'team']
        });
    });

    it('checks language, terminology, sentence length and preset limits', () => {
        expect(() => compose(profile, template, spec, { ...request, locale: 'en' }, 'Text')).toThrow();
        expect(() => compose(profile, template, spec, { ...request, title: 'South' }, 'abc')).toThrow();
        for (const text of ['SpAM', 'een twee drie vier vijf', 'a'.repeat(49)]) {
            expect(() => compose(profile, template, spec, request, text)).toThrow();
        }
    });

    it('allows links across midnight only until expiry and rejects altered claims', () => {
        const secret = 'a'.repeat(32);
        const now = Date.parse('2026-01-01T23:59:59Z');
        const link = issueDelivery(2, 'report', 1, secret, now);
        expect(readDelivery(link, secret, now + 2000)).toMatchObject({ domain: 2, slug: 'report', version: 1 });
        expect(readDelivery(link, secret, now + 900000)).toBeNull();
        expect(readDelivery(link, 'b'.repeat(32), now)).toBeNull();
        expect(readDelivery('x' + link, secret, now)).toBeNull();
        expect(() => issueDelivery(2, 'report', 1, '', now)).toThrow();
    });
});
