import Fastify from 'fastify';
import multipart from '@fastify/multipart';
import { randomInt, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { pool } from '../db/index.js';
import { errorHandler } from '../api/error-handler.js';
import apiRoutes from '../api/routes.js';
import { deliveryRoutes } from '../api/studio.js';
import { createApiKey } from '../services/api-key.js';
import { buildSupervisorPrincipal } from '../services/actor-identity.js';
import { inStudio, readStudio, pruneStudioAudit } from '../services/studio-store.js';
import { idempotencyPlugin } from '../middleware/idempotency.js';

const app = Fastify();
const path = '/api/v1/studio';
const domains: number[] = [];
const keys: string[] = [];
const plan = { tier: 'plus' as const, expiresAt: new Date(Date.now() + 86400000).toISOString(),
    monthlyBudgetCents: 50, renderCents: 50 };
let itemId: number;
const headers = (key = keys[0]) => ({ 'x-api-key': key });
const post = (url: string, value: object, key = keys[0]) => app.inject({
    method: 'POST', url: path + url, headers: headers(key), payload: value
});
const get = (url: string, key = keys[0]) => app.inject({ url: path + url, headers: headers(key) });
const change = (kind: string, body: object, slug = 'default', expectedVersion = 0) =>
    ({ slug, expectedVersion, resource: { kind, body } });
const doc = { text: 'Hello <b>reader</b>', locale: 'en', tags: ['guide'], title: 'Test' };

describe('Studio API', () => {
    beforeAll(async () => {
        vi.stubEnv('STUDIO_DELIVERY_SECRET', randomUUID());
        app.setErrorHandler(errorHandler);
        await app.register(multipart);
        await app.register(idempotencyPlugin);
        await app.register(apiRoutes, { prefix: '/api' });
        await app.register(deliveryRoutes);
        for (const name of ['A', 'B']) {
            const domain = (await pool.query('INSERT INTO domains (name,hostname,id) VALUES ($1,$2,$3) RETURNING id',
                [name, randomUUID() + '.invalid', randomInt(10000000, 2000000000)])).rows[0].id;
            domains.push(domain);
            keys.push((await createApiKey({ name, scopes: ['admin'], domainId: domain })).plaintext);
            await inStudio(buildSupervisorPrincipal(1, domain), store => store.subscribe(plan));
        }
        const type = (await pool.query(`INSERT INTO content_types(domain_id,name,slug,schema)
            VALUES ($1,'Test','studio','{}') RETURNING id`, [domains[0]])).rows[0].id;
        itemId = (await pool.query(`INSERT INTO content_items(domain_id,content_type_id,status,data)
            VALUES ($1,$2,'published',$3) RETURNING id`, [domains[0], type, JSON.stringify({ summary: 'Hello there.' })])).rows[0].id;
    });

    afterAll(async () => {
        vi.unstubAllEnvs();
        await app.close();
        await pool.query('DELETE FROM domains WHERE id=ANY($1)', [domains]);
    });

    it('serves usage without queuing behind a writer in the same domain', async () => {
        const actor = buildSupervisorPrincipal(1, domains[0]);
        await inStudio(actor, async () => {
            const result = await readStudio(actor, store => store.usage());
            expect(result.subscription?.active).toBe(true);
        });
    });

    it('requires an admin, reserves plan management for the platform and rejects invalid input', async () => {
        const reader = await createApiKey({ domainId: domains[0], name: 'reader', scopes: ['content:read'] });
        expect((await get('/usage', reader.plaintext)).statusCode).toBe(403);
        expect((await app.inject({ method: 'PUT', url: path + '/subscription', headers: headers(), payload: plan })).statusCode).toBe(403);
        expect((await post('/revisions', change('brand', { name: 'Incomplete' }))).statusCode).toBe(400);
        expect((await get('/sync?after=-1')).statusCode).toBe(400);
    });

    it('renders from pinned WordClaw content and keeps revisions and spend isolated under contention', async () => {
        for (const key of keys) {
            for (const entry of [
                change('brand', { name: 'North', locale: 'en', tone: 'direct', required: ['north'], forbidden: ['spam'], maxSentenceWords: 20 }),
                change('preset', { brand: 'default', prompt: 'default', tags: ['news', 'news'], maxChars: 200 }),
                change('prompt', { template: '{{brand}} / {{text}}' })
            ]) {
                const result = await post('/revisions', entry, key);
                expect(result.statusCode, result.body).toBe(200);
            }
        }
        const request = { slug: 'announcement', expectedVersion: 0, preset: 'default', title: 'Release',
            source: { itemId, version: 1, field: 'summary' }, locale: 'en', tone: 'direct' };
        expect((await post('/render', request, keys[1])).statusCode).toBe(404);
        expect((await post('/render', { ...request, tone: 'other' })).statusCode).toBe(422);
        const results = await Promise.all(['one', 'two'].map(slug => post('/render', { ...request, slug })));
        expect(results.map(r => r.statusCode).sort()).toEqual([200, 409]);
        expect(results.find(r => r.statusCode === 200)?.json()).toMatchObject({
            body: { text: 'North / Hello there.', tags: ['news'] },
            origin: { source: { itemId, version: 1 }, prompt: { version: 1 }, engine: 'template-v1' }
        });
        expect((await get('/usage')).json()).toMatchObject({ renders: 1, spentCents: 50 });
        expect((await get('/usage', keys[1])).json().spentCents).toBe(0);
        expect((await get('/export?tag=news')).json().documents).toHaveLength(1);
        expect((await get('/export?tag=news', keys[1])).json().documents).toHaveLength(0);
    });

    it('rolls back stale sync batches and invalidates a link on replacement', async () => {
        const create = change('document', doc, 'guide');
        const res = await post('/sync', [create]);
        expect(res.statusCode, res.body).toBe(200);
        const cursor = res.json().saved[0].seq;
        const link = await post('/share', { slug: 'guide', version: 1 });
        expect(link.statusCode, link.body).toBe(200);
        const token = link.json().path.split('#')[1];
        const read = () => app.inject({ url: '/delivery/v1/document', headers: { authorization: 'Bearer ' + token } });
        expect((await read()).body).toContain('&lt;b&gt;reader&lt;/b&gt;');
        expect((await post('/sync', [change('document', doc, 'rollback'), create])).statusCode).toBe(409);
        expect((await get('/history/document/rollback')).json()).toEqual([]);
        expect((await post('/sync', [{ ...create, expectedVersion: 1 }])).statusCode).toBe(200);
        expect((await read()).statusCode).toBe(404);
        expect((await get('/sync?after=' + cursor)).json().changes).toHaveLength(1);
        expect((await get('/history/document/guide?before=2')).json()[0].version).toBe(1);
    });

    it('does not replay idempotency responses across domains', async () => {
        const submit = (key: string) => app.inject({ method: 'POST', url: path + '/revisions',
            headers: { ...headers(key), 'idempotency-key': 'shared' }, payload: change('document', doc, 'key-check') });
        const a = await submit(keys[0]);
        const b = await submit(keys[1]);
        expect(a.statusCode).toBe(200);
        expect(b.statusCode).toBe(200);
        expect(a.json().seq).not.toEqual(b.json().seq);
    });

    it('restricts Plus operations and stops writes on expiry while keeping export available', async () => {
        const setPlan = (expiresAt: string) => inStudio(buildSupervisorPrincipal(1, domains[1]), store =>
            store.subscribe({ ...plan, tier: 'standard', expiresAt }));
        await setPlan(plan.expiresAt);
        expect((await get('/sync', keys[1])).statusCode).toBe(403);
        await setPlan('2000-01-01T00:00:00.000Z');
        expect((await post('/revisions', change('document', doc), keys[1])).statusCode).toBe(403);
        expect((await get('/export', keys[1])).statusCode).toBe(200);
    });

    it('only prunes expired studio audit entries', async () => {
        await pool.query(`INSERT INTO audit_logs(domain_id,action,entity_type,entity_id,created_at)
            VALUES ($1,'update','studio',1,now()-interval '61 days'),($1,'update','content_item',1,now()-interval '61 days')`, [domains[0]]);
        await expect(pruneStudioAudit(0)).rejects.toThrow();
        await pruneStudioAudit(60, domains[0]);
        const { rows } = await pool.query(`SELECT entity_type FROM audit_logs WHERE domain_id=$1
            AND created_at<now()-interval '60 days'`, [domains[0]]);
        expect(rows).toEqual([{ entity_type: 'content_item' }]);
    });
});
