import { and, eq, sql } from 'drizzle-orm';
import { db, type Transaction } from '../db/index.js';
import { jobs } from '../db/schema.js';

type Claim = Pick<typeof jobs.$inferSelect, 'id' | 'attempts' | 'domainId'>;
const leaseMs = 5 * 60_000;

// Attempts increase on every claim, so a previous process cannot commit after recovery.
export function ownsClaim(job: Claim) {
    return and(eq(jobs.id, job.id), eq(jobs.domainId, job.domainId),
        eq(jobs.status, 'running'), eq(jobs.attempts, job.attempts));
}

export async function finishClaim<T>(job: Claim, commit: (tx: Transaction) => Promise<T>) {
    return db.transaction(async tx => {
        const owner = await tx.execute(sql`SELECT id FROM jobs WHERE ${ownsClaim(job)} FOR UPDATE`);
        if (!owner.rowCount) return;
        return commit(tx);
    });
}

export function renewClaim(job: Claim) {
    const timer = setInterval(() => {
        void db.update(jobs).set({ claimedAt: new Date() }).where(ownsClaim(job))
            .execute().catch(error => console.error('Job lease renewal failed', job.id, error));
    }, leaseMs / 3);
    timer.unref();
    return () => clearInterval(timer);
}

// Local effects commit with job completion. A lost external acknowledgement
// needs reconciliation before another delivery or billable generation.
export async function recoverInterruptedJobs(now = new Date(), domainId?: number) {
    const cutoff = new Date(now.getTime() - leaseMs).toISOString();
    return db.execute(sql`
        WITH stale AS (
            SELECT id, attempts < max_attempts AND (
                kind = 'content_status_transition' OR
                (kind = 'draft_generation' AND coalesce(payload #>> '{provider,type}', 'deterministic') = 'deterministic')
            ) AS retry
            FROM jobs
            WHERE status = 'running' AND (claimed_at IS NULL OR claimed_at < ${cutoff})
            AND ${domainId === undefined ? sql`true` : eq(jobs.domainId, domainId)}
            ORDER BY claimed_at NULLS FIRST, id
            LIMIT 100 FOR UPDATE SKIP LOCKED
        )
        UPDATE jobs j SET status = CASE WHEN stale.retry THEN 'queued' ELSE 'failed' END,
            claimed_at = NULL, updated_at = ${now.toISOString()},
            completed_at = CASE WHEN stale.retry THEN NULL ELSE ${now.toISOString()}::timestamp END,
            last_error = CASE WHEN stale.retry THEN 'Worker lease expired. Requeued.'
                WHEN j.attempts >= j.max_attempts THEN 'Worker lease expired. Attempt limit reached.'
                ELSE 'Worker lease expired. Verify external outcome before resubmitting.' END
        FROM stale WHERE j.id = stale.id
    `);
}
