import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import * as access from '@lightheart/access';
import * as workflow from '@lightheart/workflow';
import { compileSchemaManifest as compileGeneric } from '@lightheart/content-schema';
import { maskSecret } from './ai-provider-config.js';
import { hashApiKey } from './api-key.js';
import { resolveAgentRunTransition } from './agent-runs.js';
import { decodeContentItemsCursor, encodeContentItemsCursor } from './content-item.service.js';
import { compileSchemaManifest } from './content-schema.js';

describe('shared package adapters', () => {
    it('locks each public backend module to a registry archive with integrity', () => {
        const { dependencies } = JSON.parse(readFileSync('package.json', 'utf8'));
        const { packages } = JSON.parse(readFileSync('package-lock.json', 'utf8'));
        const modules = Object.keys(dependencies).filter(name => name.startsWith('@lightheart/'));
        expect(modules).toContain('@lightheart/evaluation');
        for (const name of modules) {
            const version = dependencies[name];
            const base = name.split('/')[1];
            expect(version).toMatch(/^\d+\.\d+\.\d+$/);
            expect(packages['node_modules/' + name]).toMatchObject({
                version,
                resolved: `https://registry.npmjs.org/${name}/-/${base}-${version}.tgz`,
                integrity: expect.stringMatching(/^sha512-/)
            });
        }
        const evaluation = packages['node_modules/@lightheart/evaluation'];
        expect(evaluation.dependencies['@lightheart/content-schema']).toBe(dependencies['@lightheart/content-schema']);
    });

    it('uses the same authentication and workflow primitives', () => {
        expect(maskSecret).toBe(access.maskSecret);
        expect(hashApiKey).toBe(access.hashApiKey);
        expect(resolveAgentRunTransition).toBe(workflow.resolveAgentRunTransition);
    });

    it('keeps existing schema extensions separate from library defaults', () => {
        const input = JSON.stringify({ fields: [{ name: 'title', type: 'text' }] });
        const product = compileSchemaManifest(input);
        const generic = compileGeneric(input);
        expect(product.ok && product.schemaText).toContain('x-wordclaw-schema-manifest');
        expect(generic.ok && generic.schemaText).toContain('x-lightheart-schema-manifest');
    });

    it('preserves PostgreSQL microseconds through the public cursor API', () => {
        const timestamp = '2026-04-06T09:10:11.123456Z';
        const token = encodeContentItemsCursor(timestamp, 23);
        expect(decodeContentItemsCursor(token)).toMatchObject({ preciseTimestamp: timestamp, id: 23 });
    });
});
