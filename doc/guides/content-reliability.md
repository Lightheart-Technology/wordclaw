# Content reliability

## Upgrade an existing database

Pause writers and workers, back up the database and check for conflicting snapshots.

```sql
SELECT content_item_id, version, count(*) AS copies
FROM content_item_versions
GROUP BY content_item_id, version
HAVING count(*) > 1;
```

If this returns rows, retain every snapshot including its ID, timestamp, status and data. Review differences with the content owner and resolve the conflicting history before retrying. Migration 0038 stops on duplicates. It never deletes or renumbers revisions.

Run `npm run db:migrate` before restarting the application. Migration 0038 adds revision uniqueness and an index for expired claims. Migration 0039 adds form submission receipts. Migration 0040 indexes published revisions in retrieval order. Allow time for index creation on large archives. Reconcile any previously interrupted external jobs before restarting workers.

## Protect an edit

Send the version that the editor originally loaded. For example, to edit item 42 at version 7, send this body to `PUT /api/content-items/42`.

```json
{ "expectedVersion": 7, "data": { "title": "New title" } }
```

GraphQL `updateContentItem` and MCP `update_content_item` accept the same optional argument. For batch updates put it on each item. For a restore, pass the target snapshot as `version` and the current version as `expectedVersion` to `POST /api/content-items/{id}/rollback`, `rollbackContentItem` or `rollback_content_item`. The supervisor restore dialog sends both. On conflict the dialog shows one error with the API code and recovery instructions. Reload the item and compare again before restoring. A restore that changes status must respect the current workflow. A stale write returns `VERSION_CONFLICT` (HTTP 409 for a single REST edit). Read the current item, compare the user's changes and merge before retrying. Omitting the version leaves clients unable to detect an edit committed before their request began.

Atomic batches roll back on a failed write and report `BATCH_ATOMIC_FAILED`. Partial batches return individual results in request order. Use REST `mode=dry_run` to validate without saving. A simulation reserves no versions. Audit and index updates run after successful writes and are best effort.

To paginate in descending creation order, start with `?sortBy=createdAt&sortDir=desc&limit=20`. Pass the returned opaque cursor as `cursor` on subsequent requests with the same filters and no offset. Creation time and ID together determine order.

## Retry a form submission

Generate one unique, unpredictable `Idempotency-Key` per intended submission to `POST /api/public/forms/{slug}/submissions?domainId=…`. Reuse it after a timeout. The database stores a hash scoped to the domain and form for the lifetime of the form. A committed key returns HTTP 409 with `FORM_ALREADY_SUBMITTED`, even when the new payload differs. Check the original submission before sending another one. Requests without a key are independent.

The receipt, intake, requested review and follow-up jobs commit together. A failed transaction releases the key. This guarantee covers database work only. External payment processing and delivery have their own confirmation rules.

## Recover interrupted jobs

Workers renew five-minute claims every 100 seconds. Each sweep checks expired claims. A worker that lost ownership cannot commit results. A normal shutdown waits for active work before closing PostgreSQL.

- Local status changes and deterministic drafts can be retried while attempts remain. Saving a draft, scheduling its notification and completing the job use one transaction.
- Expired external calls and uncertain deliveries go to `failed`. For a verification warning, look up the job ID and provider or receiver log before resubmitting. A confirmed delivery needs no resend. Investigate an unknown result before taking further action.
- Webhooks carry `Idempotency-Key: wordclaw-webhook-<job ID>`. Receivers should deduplicate that key per sending installation. Explicit HTTP failures can retry with the same key. Creating a new job changes the key.
- Audit webhook subscriptions are evaluated once per event. Matching jobs are inserted together. Studio's local audit records stay internal to its own transaction.

## Read performance

Publication lookup uses PostgreSQL to return one latest published snapshot per item. A local PostgreSQL 16 check used 100 items with 100 published snapshots each and 1,000 characters per snapshot. The previous query transferred 10,000 rows. The new query transferred 100 rows and selected the same 100 IDs. With two warmups and 30 measured runs per variant, p95 time for fetching and selecting the snapshots was 42.76 ms before the change, 4.84 ms with the new query and 2.84 ms with the partial index. These figures describe a synthetic local workload. Measure again with the production distribution of drafts and publications.

Asset and item usage scans read at most 250 candidate rows per page in a consistent snapshot. The response still contains all matching paths. Studio uses read-only snapshots for usage, history, catalog and sync reads. Writes still serialize per domain for budget and revision checks.

## Reuse and verification

| Responsibility | Shared implementation | Consumers and tests |
| --- | --- | --- |
| Snapshot and version check | `src/services/content-revisions.ts` | Content service, workflows, lifecycle, scheduled transitions. See `revisions.test.ts`. |
| Input checks, workflow, audit and indexing | `src/services/content-commands.ts` | REST, GraphQL and MCP updates and batch writes. See `content-commands.test.ts`. |
| Compare complete values before shortening previews | [`@lightheart/revisions`](https://www.npmjs.com/package/@lightheart/revisions) and `RevisionValue.svelte` | Approvals and content restore. See `revision-diff.test.ts`. |
| Job ownership and recovery | `src/services/job-claims.ts` | Drafts, webhooks and status changes. See `recovery.test.ts` and `jobs.worker.test.ts`. |

For a new adapter, authorize the caller first. Supply the trusted domain, actor and request ID to the shared command. Map errors at the adapter boundary. Keep database transactions out of network calls. For a new comparison screen, pass the old value first and the proposed value second.

Run `npm run test:coverage` against a migrated disposable PostgreSQL database with pgvector. Run `npm run test:ui:coverage` for the interface.
