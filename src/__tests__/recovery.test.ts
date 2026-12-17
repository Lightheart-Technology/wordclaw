import { randomInt, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { WorkflowService } from '../services/workflow.js';
import { buildSupervisorPrincipal } from '../services/actor-identity.js';
import { logAudit } from '../services/audit.js';
import { pool } from '../db/index.js';
import { submitFormDefinition } from '../services/forms.js';
import * as claims from '../services/job-claims.js';
import { finishClaim, recoverInterruptedJobs } from '../services/job-claims.js';
import * as jobs from '../services/jobs.js';
import { enqueueDraftGenerationJob, processPendingJobs } from '../services/jobs.js';

const domain = randomInt(10000000, 2000000000);
let type: number;
let form: number;
describe('intake and worker recovery', () => {
    beforeAll(async () => {
        await pool.query('INSERT INTO domains(id,name,hostname) VALUES($1,$2,$2)', [domain, randomUUID()]);
        type = (await pool.query(`INSERT INTO content_types(domain_id,name,slug,schema)
            VALUES($1,'Post','post',$2) RETURNING id`, [domain, JSON.stringify({
                type: 'object', properties: { title: { type: 'string' } },
            })])).rows[0].id;
        form = (await pool.query(`INSERT INTO form_definitions(domain_id,name,slug,content_type_id,fields)
            VALUES($1,'Request','request',$2,$3) RETURNING id`, [domain, type, JSON.stringify([{ name: 'title', type: 'text' }])])).rows[0].id;
    });
    afterAll(async () => { await pool.query('DELETE FROM domains WHERE id=$1', [domain]); });

    it('accepts a concurrent form submission only once', async () => {
        const input = { data: { title: 'Hello' }, request: { headers: { 'idempotency-key': randomUUID() } } };
        const results = await Promise.allSettled([1,2].map(() => submitFormDefinition(domain, 'request', input)));
        expect(results.filter(x => x.status === 'fulfilled')).toHaveLength(1);
        expect(results.find(x => x.status === 'rejected')).toMatchObject({reason:{code:'FORM_ALREADY_SUBMITTED'}});
        expect((await pool.query('SELECT id FROM content_items WHERE domain_id=$1 AND data=$2',
            [domain, JSON.stringify(input.data)])).rowCount).toBe(1);
    });

    it('returns the committed intake revision when review is requested', async () => {
        const workflow = (await pool.query("INSERT INTO workflows(domain_id,name,content_type_id) VALUES($1,'Review',$2) RETURNING id", [domain,type])).rows[0].id;
        const transition = (await pool.query("INSERT INTO workflow_transitions(workflow_id,from_state,to_state,required_roles) VALUES($1,'draft','published','[]') RETURNING id", [workflow])).rows[0].id;
        await pool.query('UPDATE form_definitions SET workflow_transition_id=$1 WHERE id=$2', [transition,form]);
        try {
            const receipt = await submitFormDefinition(domain, 'request', {data:{title:'Review me'},request:{}});
            expect(receipt.item).toMatchObject({version:2,status:'in_review'});
            expect(receipt.reviewTaskId).toBeTruthy();
            const principal = buildSupervisorPrincipal(1, domain);
            const decisions = await Promise.allSettled([1, 2].map(() =>
                WorkflowService.decideReviewTask(domain, receipt.reviewTaskId!, 'approved', principal)));
            expect(decisions.filter(result => result.status === 'fulfilled')).toHaveLength(1);
            expect(decisions.find(result => result.status === 'rejected')).toMatchObject({
                reason:{code:'INVALID_REVIEW_TASK_STATE_OR_NOT_FOUND'}
            });
            const {rows} = await pool.query('SELECT status,version FROM content_items WHERE id=$1',[receipt.item.id]);
            expect(rows).toEqual([{status:'published',version:3}]);
        } finally {
            await pool.query('UPDATE form_definitions SET workflow_transition_id=NULL WHERE id=$1', [form]);
            await pool.query('DELETE FROM review_tasks WHERE workflow_transition_id=$1', [transition]);
            await pool.query('DELETE FROM workflows WHERE id=$1', [workflow]);
        }
    });

    it('rejects a missing workforce agent before writing the intake', async () => {
        const config = {targetContentTypeId:type, workforceAgentId:2147483647, agentSoul:'writer'};
        await pool.query('UPDATE form_definitions SET draft_generation=$1 WHERE id=$2', [config,form]);
        try {
            await expect(submitFormDefinition(domain, 'request', { data:{title:'Missing'}, request:{} }))
                .rejects.toMatchObject({code:'FORM_DRAFT_GENERATION_WORKFORCE_AGENT_UNAVAILABLE'});
            const rows = await pool.query("SELECT id FROM content_items WHERE domain_id=$1 AND data::jsonb->>'title'='Missing'", [domain]);
            expect(rows.rowCount).toBe(0);
        } finally {
            await pool.query('UPDATE form_definitions SET draft_generation=NULL WHERE id=$1', [form]);
        }
    });

    it('rolls back both receipt and intake when a follow-up cannot be created', async () => {
        const insert = vi.spyOn(jobs, 'enqueueWebhookJob').mockRejectedValueOnce(new Error('job insert failed'));
        const input = { data: { title: 'Retry' }, request: { headers: { 'idempotency-key': randomUUID() } } };
        try {
            await pool.query("UPDATE form_definitions SET webhook_url='https://example.invalid' WHERE id=$1", [form]);
            await expect(submitFormDefinition(domain, 'request', input)).rejects.toThrow('job insert failed');
            expect((await pool.query('SELECT id FROM content_items WHERE domain_id=$1 AND data=$2',
                [domain, JSON.stringify(input.data)])).rowCount).toBe(0);
        } finally {
            insert.mockRestore();
            await pool.query('UPDATE form_definitions SET webhook_url=NULL WHERE id=$1', [form]);
        }
        await expect(submitFormDefinition(domain, 'request', input)).resolves.toMatchObject({item:{version:1}});
    });

    it('recovers local work, fences old owners and holds ambiguous external outcomes', async () => {
        const { rows } = await pool.query(`INSERT INTO jobs(domain_id,kind,status,claimed_at,attempts,run_at)
            SELECT $1,kind,'running',now() - age,tries,now()+interval '1 day' FROM (VALUES
            ('content_status_transition',interval '2 days',1),('outbound_webhook',interval '2 days',1),
            ('content_status_transition',interval '2 days',3),('draft_generation',interval '1 second',1)
            ) AS x(kind,age,tries) RETURNING id`, [domain]);
        await Promise.all([recoverInterruptedJobs(new Date(),domain),recoverInterruptedJobs(new Date(),domain)]);
        const {rows: current} = await pool.query('SELECT status FROM jobs WHERE id=ANY($1) ORDER BY id',[rows.map(x => x.id)]);
        expect(current.map(x => x.status)).toEqual(['queued','failed','failed','running']);
        const commit = vi.fn();
        await pool.query("UPDATE jobs SET status='running',attempts=2,claimed_at=now() WHERE id=$1",[rows[0].id]);
        await finishClaim({id:rows[0].id,domainId:domain,attempts:1},commit);
        expect(commit).not.toHaveBeenCalled();
    });

    it('commits exactly one draft with two competing workers and rolls back a failed review', async () => {
        const job = {domainId:domain, formId:form, formSlug:'request', intakeContentItemId:22,
            intakeData:{title:'Draft'},targetContentTypeId:type,agentSoul:'writer',fieldMap:{title:'title'}};
        const good = await enqueueDraftGenerationJob(job);
        const invalid = await enqueueDraftGenerationJob({...job,postGenerationWorkflowTransitionId:2147483647,maxAttempts:1});
        const runs = await Promise.all([processPendingJobs(10,domain),processPendingJobs(10,domain)]);
        expect(runs[0]+runs[1]).toBe(2);
        const {rows} = await pool.query('SELECT status,last_error FROM jobs WHERE id=ANY($1) ORDER BY id',[[good.id,invalid.id]]);
        expect(rows[0]).toMatchObject({status:'succeeded'});
        expect(rows[1]).toMatchObject({status:'failed',last_error:expect.stringContaining('WORKFLOW_TRANSITION')});
        expect((await pool.query("SELECT id FROM content_items WHERE domain_id=$1 AND data::jsonb->>'title'='Draft'",[domain])).rowCount).toBe(1);
    });
    it('holds a webhook for reconciliation if storage fails after acknowledgement', async () => {
        const job = await jobs.enqueueWebhookJob({domainId:domain,url:'https://example.invalid/',body:{}});
        const fetch = vi.spyOn(globalThis,'fetch').mockResolvedValue(new Response(null,{status:202}));
        const commit = vi.spyOn(claims,'finishClaim').mockRejectedValueOnce(new Error('storage error'));
        try {
            await processPendingJobs(10,domain);
            await processPendingJobs(10,domain);
            expect(fetch).toHaveBeenCalledTimes(1);
            expect(fetch.mock.calls[0][1]?.headers).toHaveProperty('idempotency-key','wordclaw-webhook-'+job.id);
            const {rows} = await pool.query('SELECT status,last_error FROM jobs WHERE id=$1',[job.id]);
            expect(rows[0]).toMatchObject({status:'failed',last_error:expect.stringContaining('Verify external outcome')});
        } finally {
            commit.mockRestore();
            fetch.mockRestore();
        }
    });

    it('queues exactly the matching active audit subscriptions', async () => {
        await pool.query(`INSERT INTO webhooks(domain_id,url,events,secret,active)
            SELECT $1,'https://example.invalid/'||event,event,'test',enabled FROM (VALUES
            ('audit.create',true),('*',true),('content_item.update',true),('content_item.create',false)
            ) AS hooks(event,enabled)`, [domain]);
        try {
            await logAudit(domain, 'create', 'content_item', 1);
            const {rows} = await pool.query("SELECT payload->>'url' AS url FROM jobs WHERE domain_id=$1 AND kind='outbound_webhook' AND status='queued' ORDER BY url",[domain]);
            expect(rows.map(row => row.url)).toEqual(['https://example.invalid/*','https://example.invalid/audit.create']);
        } finally {
            await pool.query('DELETE FROM webhooks WHERE domain_id=$1',[domain]);
            await pool.query("DELETE FROM jobs WHERE domain_id=$1 AND kind='outbound_webhook' AND status='queued'",[domain]);
        }
    });
});
