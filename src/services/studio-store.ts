import type { PoolClient } from 'pg';
import type { z } from 'zod';
import { pool } from '../db/index.js';
import { type ActorPrincipal } from './actor-identity.js';
import { brand, compose, digest, preset, problem, prompt, type produce, type subscription, type write } from './studio.js';

type Plan = z.infer<typeof subscription>;
type Change = z.infer<typeof write>;
type Kind = Change['resource']['kind'];
type Revision = {
    seq: string;
    slug: string;
    kind: Kind;
    body: unknown;
    version: number;
    origin: unknown;
    created_at: Date;
};

const columns = 'seq, kind, slug, version, body, origin, created_at';
const planColumns = `tier, expires_at AS "expiresAt", monthly_budget_cents AS "monthlyBudgetCents",
    render_cents AS "renderCents", expires_at > clock_timestamp() AS active`;

// Serialize writes per tenant. A cursor can never advance past a still uncommitted
// change in that tenant. Budget checks and revision writes share the same lock.
export function inStudio<T>(actor: ActorPrincipal, fn: (store: StudioStore) => Promise<T>) {
    return studioTransaction(actor, fn, false);
}

type StudioReader = Pick<StudioStore, 'usage' | 'history' | 'catalog' | 'feed' | 'requirePlan'>;

export function readStudio<T>(actor: ActorPrincipal, fn: (store: StudioReader) => Promise<T>) {
    return studioTransaction(actor, fn, true);
}

async function studioTransaction<T>(actor: ActorPrincipal, fn: (store: StudioStore) => Promise<T>, readOnly: boolean) {
    const client = await pool.connect();
    try {
        await client.query(readOnly ? 'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY' : 'BEGIN');
        const result = await client.query(readOnly
            ? 'SELECT id FROM domains WHERE id=$1'
            : 'SELECT id FROM domains WHERE id=$1 FOR UPDATE', [actor.domainId]);
        if (!result.rowCount) problem(404, 'DOMAIN_UNKNOWN', 'Unknown domain.');
        const value = await fn(new StudioStore(client, actor));
        await client.query('COMMIT');
        return value;
    } catch (error) {
        await client.query('ROLLBACK');
        throw error;
    } finally {
        client.release();
    }
}

export class StudioStore {
    constructor(private db: PoolClient, private actor: ActorPrincipal) {}

    private get domain() { return this.actor.domainId; }

    async audit(action: string, details: object) {
        await this.db.query(`INSERT INTO audit_logs
            (domain_id, action, entity_type, entity_id, actor_id, actor_type, actor_source, details)
            VALUES ($1,$2,'studio',$1,$3,$4,$5,$6)`, [
            this.domain, action, this.actor.actorId, this.actor.actorType, this.actor.actorSource, JSON.stringify(details)
        ]);
    }

    async subscribe(plan: Plan) {
        const { rows } = await this.db.query(`INSERT INTO studio_subscriptions
            (domain_id,tier,expires_at,monthly_budget_cents,render_cents) VALUES ($1,$2,$3,$4,$5)
            ON CONFLICT (domain_id) DO UPDATE SET tier=excluded.tier, expires_at=excluded.expires_at,
                monthly_budget_cents=excluded.monthly_budget_cents, render_cents=excluded.render_cents
            RETURNING ${planColumns}`, [this.domain, plan.tier, plan.expiresAt, plan.monthlyBudgetCents, plan.renderCents]);
        await this.audit('update', { subscription: plan });
        return rows[0];
    }

    private async subscription() {
        const { rows } = await this.db.query<Plan & { active: boolean }>(
            `SELECT ${planColumns} FROM studio_subscriptions WHERE domain_id=$1`, [this.domain]);
        return rows[0] ?? null;
    }

    async usage() {
        const subscription = await this.subscription();
        const stats = await this.db.query<{ renders: number; spentCents: number }>(
            `SELECT count(*)::int AS renders, coalesce(sum(charged_cents),0)::int AS "spentCents"
             FROM studio_revisions WHERE domain_id=$1 AND kind='document' AND origin IS NOT NULL
             AND created_at >= date_trunc('month',now(),'UTC')`, [this.domain]);
        return { subscription, ...stats.rows[0] };
    }

    async requirePlan(plus = false) {
        const plan = await this.subscription();
        if (!plan?.active || (plus && plan.tier !== 'plus')) {
            problem(403, 'STUDIO_PLAN', plus ? 'An active Plus plan is required.' : 'An active subscription is required.');
        }
        return plan;
    }

    async currentDocumentVersion(name: string) {
        const { rows } = await this.db.query<{version: number}>(`SELECT version FROM studio_revisions
            WHERE domain_id=$1 AND kind='document' AND slug=$2 ORDER BY version DESC LIMIT 1`, [this.domain, name]);
        return rows[0]?.version;
    }

    async history(kind: Kind, name: string, before: number) {
        const { rows } = await this.db.query<Revision>(`SELECT ${columns} FROM studio_revisions
            WHERE domain_id=$1 AND kind=$2 AND slug=$3 AND version<$4 ORDER BY version DESC LIMIT 50`,
        [this.domain, kind, name, before]);
        return rows;
    }

    private async latest(kind: Kind, name: string) {
        const { rows } = await this.db.query<Revision>(`SELECT ${columns} FROM studio_revisions
            WHERE domain_id=$1 AND kind=$2 AND slug=$3 ORDER BY version DESC LIMIT 1`, [this.domain, kind, name]);
        if (!rows.length) problem(404, 'STUDIO_REFERENCE', 'Unknown ' + kind + ' reference.');
        return rows[0];
    }

    async save(change: Change, origin: object | null = null, charge = 0) {
        const { slug, resource, expectedVersion } = change;
        const { rows } = await this.db.query<Revision>(`INSERT INTO studio_revisions
            (domain_id,kind,slug,version,body,origin,charged_cents)
            SELECT $1,$2,$3,$4::integer+1,$5,$6,$7 WHERE
            (SELECT coalesce(max(version),0) FROM studio_revisions WHERE domain_id=$1 AND kind=$2 AND slug=$3)=$4
            RETURNING ${columns}`, [this.domain, resource.kind, slug, expectedVersion, resource.body, origin, charge]);
        if (!rows.length) problem(409, 'VERSION_CONFLICT', 'Fetch the latest revision and reconcile changes.');
        await this.audit(expectedVersion ? 'update' : 'create', { slug, kind: resource.kind, version: rows[0].version });
        return rows[0];
    }

    async render(input: z.infer<typeof produce>) {
        const { subscription: plan, spentCents } = await this.usage();
        if (!plan?.active) problem(403, 'STUDIO_PLAN', 'An active subscription is required.');
        if (spentCents + plan.renderCents > plan.monthlyBudgetCents) {
            problem(409, 'BUDGET_EXCEEDED', 'Monthly production budget exhausted.');
        }
        const spec = await this.latest('preset', input.preset);
        const options = preset.parse(spec.body);
        const profile = await this.latest('brand', options.brand);
        const template = await this.latest('prompt', options.prompt);
        const { itemId, version, field } = input.source;
        const { rows } = await this.db.query<{ data: string }>(`SELECT data FROM content_items
            WHERE domain_id=$1 AND id=$2 AND version=$3 AND status='published' FOR SHARE`,
        [this.domain, itemId, version]);
        if (!rows.length) problem(404, 'STUDIO_SOURCE', 'Published source version unavailable.');
        const data = JSON.parse(rows[0].data);
        if (!data || !Object.hasOwn(data, field) || typeof data[field] !== 'string' || !data[field].trim()) {
            problem(422, 'STUDIO_FIELD', 'Select a non-empty text field.');
        }
        const body = compose(brand.parse(profile.body), prompt.parse(template.body), options, input, data[field]);
        const ref = ({ slug, version }: Revision) => ({ slug, version });
        return this.save({
            slug: input.slug, expectedVersion: input.expectedVersion, resource: { kind: 'document', body }
        }, {
            source: { ...input.source, sha256: digest(data[field]) }, engine: 'template-v1',
            preset: ref(spec), brand: ref(profile), prompt: ref(template), outputSha256: digest(body.text)
        }, plan.renderCents);
    }

    async feed(after: string) {
        const { rows } = await this.db.query<Revision>(`SELECT ${columns} FROM studio_revisions
            WHERE domain_id=$1 AND kind='document' AND seq>$2 ORDER BY seq LIMIT 50`, [this.domain, after]);
        return { changes: rows, next: rows.at(-1)?.seq ?? after };
    }

    async catalog(after: string, tag?: string) {
        const { rows } = await this.db.query<Revision>(`SELECT * FROM (
            SELECT DISTINCT ON (slug) ${columns} FROM studio_revisions
            WHERE domain_id=$1 AND kind='document' AND slug>$2 ORDER BY slug,version DESC
        ) current_docs WHERE ($3::text IS NULL OR body->'tags' ? $3) ORDER BY slug LIMIT 50`,
        [this.domain, after, tag ?? null]);
        return { documents: rows, next: rows.length === 50 ? rows.at(-1)?.slug : null };
    }
}

// Limit automatic pruning to studio activity. Retain all other WordClaw audit
// events and the separate revision history, even if a policy is enabled.
export async function pruneStudioAudit(days: number, domainId?: number) {
    if (!Number.isInteger(days) || days < 1 || days > 3650) throw new RangeError('Invalid retention period');
    const result = await pool.query(`DELETE FROM audit_logs WHERE id IN (
        SELECT id FROM audit_logs WHERE entity_type='studio'
        AND ($2::integer IS NULL OR domain_id=$2)
        AND created_at < (now() AT TIME ZONE 'UTC') - make_interval(days => $1)
        ORDER BY id LIMIT 1000
    )`, [days, domainId ?? null]);
    return result.rowCount;
}
