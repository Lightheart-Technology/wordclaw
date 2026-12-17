import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { pool } from '../db/index.js';
import { type ActorPrincipal, hasAdministrativeScope, isPlatformAdminPrincipal } from '../services/actor-identity.js';
import { deliveryPage, issueDelivery, problem, produce, readDelivery, slug, subscription, write } from '../services/studio.js';
import { inStudio } from '../services/studio-store.js';

function parse<T>(schema: z.ZodType<T>, value: unknown): T {
    const result = schema.safeParse(value);
    if (!result.success) problem(400, 'STUDIO_INPUT', result.error.issues[0].path.join('.') + ' ' + result.error.issues[0].message);
    return result.data;
}

function admin(request: FastifyRequest) {
    const actor = (request as FastifyRequest & { authPrincipal?: ActorPrincipal }).authPrincipal;
    if (!actor || actor.actorType === 'anonymous' || !hasAdministrativeScope(actor)) {
        problem(403, 'STUDIO_ADMIN', 'A domain administrator is required.');
    }
    return actor;
}

const kinds = z.enum(['brand', 'prompt', 'preset', 'document']);
const positive = z.int().positive().max(2147483647);
const cursor = z.string().regex(/^(0|[1-9][0-9]{0,18})$/).refine(s => BigInt(s) <= 9223372036854775807n);

export async function studioRoutes(server: FastifyInstance) {
    server.addHook('preHandler', async (request, reply) => {
        admin(request);
        reply.header('Cache-Control', 'private, no-store');
    });

    server.put('/subscription', async request => {
        const actor = admin(request);
        if (!isPlatformAdminPrincipal(actor)) problem(403, 'STUDIO_OPERATOR', 'Platform administrator required.');
        const plan = parse(subscription, request.body);
        return inStudio(actor, store => store.subscribe(plan));
    });

    server.get('/usage', request => inStudio(admin(request), store => store.usage()));

    server.post('/revisions', async request => {
        const change = parse(write, request.body);
        return inStudio(admin(request), async store => {
            await store.requirePlan();
            return store.save(change);
        });
    });

    server.get('/history/:kind/:slug', async request => {
        const { kind, slug: name } = parse(z.strictObject({ kind: kinds, slug }), request.params);
        const { before } = parse(z.strictObject({ before: z.coerce.number().pipe(positive).optional() }), request.query);
        return inStudio(admin(request), store => store.history(kind, name, before ?? 2147483647));
    });

    server.post('/render', async request => {
        const input = parse(produce, request.body);
        return inStudio(admin(request), store => store.render(input));
    });

    server.get('/export', async (request, reply) => {
        const { after, tag } = parse(z.strictObject({ after: slug.optional(), tag: slug.optional() }), request.query);
        const result = await inStudio(admin(request), store => store.catalog(after ?? '', tag));
        reply.header('Content-Disposition', 'attachment; filename="wordclaw-documents.json"');
        return result;
    });

    server.get('/sync', async request => {
        const { after } = parse(z.strictObject({ after: cursor.optional() }), request.query);
        return inStudio(admin(request), async store => {
            await store.requirePlan(true);
            return store.feed(after ?? '0');
        });
    });

    server.post('/sync', async request => {
        const changes = parse(z.array(write).min(1).max(50), request.body);
        return inStudio(admin(request), async store => {
            await store.requirePlan(true);
            const saved = [];
            for (const change of changes) {
                if (change.resource.kind !== 'document') problem(400, 'SYNC_KIND', 'Only documents can be synchronised.');
                saved.push(await store.save(change));
            }
            return { saved };
        });
    });

    server.post('/share', async request => {
        const actor = admin(request);
        const input = parse(z.strictObject({ slug, version: positive }), request.body);
        return inStudio(actor, async store => {
            await store.requirePlan(true);
            const [latest] = await store.history('document', input.slug, 2147483647);
            if (!latest || latest.version !== input.version) problem(409, 'VERSION_CONFLICT', 'Select the latest version.');
            const token = issueDelivery(actor.domainId, input.slug, input.version, process.env.STUDIO_DELIVERY_SECRET ?? '');
            await store.audit('preview', input);
            return { path: '/delivery/v1#' + token, expiresIn: 900 };
        });
    });
}

// The fragment never enters HTTP access logs. The document is sent only after
// validating the capability and checking the current subscription and revision.
export async function deliveryRoutes(server: FastifyInstance) {
    server.addHook('onRequest', async (_, reply) => {
        reply.header('Cache-Control', 'private, no-store').header('Referrer-Policy', 'no-referrer')
            .header('X-Content-Type-Options', 'nosniff');
    });
    server.get('/delivery/v1', async (_, reply) => {
        reply.type('text/html').header('Content-Security-Policy',
            "default-src 'none'; script-src 'unsafe-inline'; connect-src 'self'; style-src 'unsafe-inline'; frame-ancestors 'none'");
        return `<!doctype html><meta charset="utf-8"><title>Shared document</title><body>Opening document…
<script>
const token = location.hash.slice(1);
history.replaceState(null, '', location.pathname);
fetch(location.pathname + '/document', {headers:{Authorization:'Bearer ' + token}, credentials:'omit'})
.then(async response => {
    if (!response.ok) throw new Error();
    const page = new DOMParser().parseFromString(await response.text(), 'text/html');
    document.documentElement.replaceWith(page.documentElement);
}).catch(() => document.body.textContent = 'This link is invalid or expired.');
</script>`;
    });
    server.get('/delivery/v1/document', async (request, reply) => {
        const auth = request.headers.authorization;
        const claims = auth?.startsWith('Bearer ') && readDelivery(auth.slice(7), process.env.STUDIO_DELIVERY_SECRET ?? '');
        if (!claims) return reply.code(404).send();
        const { rows } = await pool.query(`SELECT body,version FROM studio_revisions r
            JOIN studio_subscriptions s USING (domain_id)
            WHERE domain_id=$1 AND kind='document' AND slug=$2 AND tier='plus' AND expires_at>now()
            ORDER BY version DESC LIMIT 1`, [claims.domain, claims.slug]);
        if (rows[0]?.version !== claims.version) return reply.code(404).send();
        reply.type('text/html').header('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'");
        return deliveryPage(rows[0].body);
    });
}
