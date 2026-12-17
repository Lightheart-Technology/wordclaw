import { randomInt, randomUUID } from 'node:crypto';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { db, pool } from '../db/index.js';
import { contentItems } from '../db/schema.js';
import { createApiKey } from '../services/api-key.js';
import { changeBatch, changeItem, createBatch } from '../services/content-commands.js';
import { getLatestPublishedVersionsForItems, listContentItems } from '../services/content-item.service.js';
import { findAssetUsage } from '../services/reference-usage.js';
import { EmbeddingService } from '../services/embedding.js';
import { buildServer } from '../server.js';
import { createServer } from '../mcp/server.js';

const domainId = randomInt(10000000, 2000000000);
const ctx = { domainId };
let contentTypeId: number;
async function item() {
    const [row] = await db.insert(contentItems).values({ domainId, contentTypeId, data: '{}' }).returning();
    return row.id;
}

describe('content command parity', () => {
    beforeAll(async () => {
        await pool.query('INSERT INTO domains(id,name,hostname) VALUES($1,$2,$2)', [domainId, randomUUID()]);
        contentTypeId = (await pool.query("INSERT INTO content_types(domain_id,name,slug,schema) VALUES($1,'Post','post','{}') RETURNING id", [domainId])).rows[0].id;
        vi.stubEnv('WORDCLAW_DOMAIN_ID', String(domainId));
        vi.stubEnv('AUTH_REQUIRED','true');
    });
    afterAll(async () => {
        vi.unstubAllEnvs();
        await pool.query('DELETE FROM domains WHERE id=$1', [domainId]);
    });

    it('rejects stale versions and uses the same policy for REST, GraphQL and MCP', async () => {
        const id = await item();
        const key = await createApiKey({ domainId, name:'editor', scopes:['admin'] });
        const headers = { 'x-api-key':key.plaintext };
        const app = await buildServer();
        const mcp = createServer();
        const client = new Client({name:'parity-test',version:'1'});
        const [local, remote] = InMemoryTransport.createLinkedPair();
        const index = vi.spyOn(EmbeddingService, 'deleteItemEmbeddings').mockResolvedValue(undefined);
        try {
            await mcp.connect(remote);
            await client.connect(local);
            const rest = (payload: object) => app.inject({method:'PUT',url:'/api/content-items/'+id,headers,payload});
            const graph = (args: string) => app.inject({method:'POST',url:'/graphql',headers,
                payload:{query:'mutation { updateContentItem(id: "'+id+'", '+args+') { version } }'}});
            const tool = (args: object) => client.callTool({name:'update_content_item',arguments:{id,...args}});
            expect((await rest({expectedVersion:1,data:{title:'first'}})).statusCode).toBe(200);
            expect((await graph('expectedVersion: 2, data: { title: "second" }')).json())
                .toMatchObject({data:{updateContentItem:{version:3}}});
            expect(await tool({expectedVersion:3,data:{title:'third'}})).not.toHaveProperty('isError',true);
            expect(index).toHaveBeenCalledTimes(3);
            const restore = (expectedVersion: number) => app.inject({
                method:'POST',url:'/api/content-items/'+id+'/rollback',headers,payload:{version:2,expectedVersion}
            });
            expect((await restore(3)).statusCode).toBe(409);
            expect((await restore(4)).json().data.version).toBe(5);
            const restored = await app.inject({method:'POST',url:'/graphql',headers,
                payload:{query:'mutation { rollbackContentItem(id: "'+id+'", version: 3, expectedVersion: 5) { version } }'}});
            expect(restored.json()).toMatchObject({data:{rollbackContentItem:{version:6}}});
            expect(await client.callTool({name:'rollback_content_item',arguments:{id,version:4,expectedVersion:6}}))
                .not.toHaveProperty('isError',true);
            expect(index).toHaveBeenCalledTimes(6);
            const snapshots = await pool.query("SELECT version,data::jsonb->>'title' AS title FROM content_item_versions WHERE content_item_id=$1 AND version>=4 ORDER BY version",[id]);
            expect(snapshots.rows).toEqual([{version:4,title:'third'},{version:5,title:'first'},{version:6,title:'second'}]);
            expect((await rest({expectedVersion:1,data:{}})).statusCode).toBe(409);
            expect(JSON.stringify((await graph('expectedVersion: 1, data: {}')).json())).toContain('VERSION_CONFLICT');
            expect(JSON.stringify(await tool({expectedVersion:1,data:{}}))).toContain('VERSION_CONFLICT');
            await pool.query("INSERT INTO workflows(domain_id,name,content_type_id) VALUES($1,'Review',$2)",[domainId,contentTypeId]);
            expect((await rest({status:'published'})).statusCode).toBe(403);
            expect(JSON.stringify((await graph('status: "published"')).json())).toContain('WORKFLOW_TRANSITION_FORBIDDEN');
            expect(JSON.stringify(await tool({status:'published'}))).toContain('WORKFLOW_TRANSITION_FORBIDDEN');
            const batch = await createBatch({...ctx,dryRun:true},[{contentTypeId,status:'published',data:{}}],true);
            expect(batch.results[0].code).toBe('WORKFLOW_TRANSITION_FORBIDDEN');
            const audit = await pool.query("SELECT actor_id FROM audit_logs WHERE domain_id=$1 AND entity_type='content_item' AND entity_id=$2 AND action='update'",[domainId,id]);
            expect(audit.rowCount).toBe(3);
            expect(audit.rows.every(row => row.actor_id)).toBe(true);
        } finally {
            index.mockRestore();
            await client.close();
            await mcp.close();
            await app.close();
            await pool.query('DELETE FROM workflows WHERE domain_id=$1',[domainId]);
        }
    });
    it('commits only one of two edits with the same expected version', async () => {
        const id = await item();
        const results = await Promise.allSettled(['left','right'].map(title =>
            changeItem(ctx, {id, expectedVersion:1, data:{title}})));
        expect(results.filter(result => result.status === 'fulfilled')).toHaveLength(1);
        expect(results.find(result => result.status === 'rejected')).toMatchObject({reason:{code:'VERSION_CONFLICT'}});
        const history = await pool.query('SELECT version FROM content_item_versions WHERE content_item_id=$1',[id]);
        expect(history.rows).toEqual([{version:1}]);
    });

    it('refreshes the index on publish, withdrawal and republication', async () => {
        const id = await item();
        const sync = vi.spyOn(EmbeddingService, 'syncItemEmbeddings').mockResolvedValue(undefined);
        const remove = vi.spyOn(EmbeddingService, 'deleteItemEmbeddings').mockResolvedValue(undefined);
        try {
            for (const status of ['published','draft','published']) await changeItem(ctx,{id,status});
            expect(sync).toHaveBeenCalledTimes(2);
            expect(remove).toHaveBeenCalledExactlyOnceWith(domainId,id);
        } finally {
            sync.mockRestore();
            remove.mockRestore();
        }
    });

    it('keeps simulations side effect free and distinguishes atomic and partial batches', async () => {
        const id = await item();
        const updates = [{id,data:{value:1},expectedVersion:1},{id,data:{value:2},expectedVersion:1}];
        const index = vi.spyOn(EmbeddingService,'deleteItemEmbeddings').mockResolvedValue(undefined);
        try {
            await changeItem({...ctx,dryRun:true},updates[0]);
            await expect(changeBatch(ctx, updates, true)).rejects.toMatchObject({code:'BATCH_ATOMIC_FAILED'});
            expect(index).not.toHaveBeenCalled();
            const result = await changeBatch(ctx,updates,false);
            expect(result.results).toMatchObject([{ok:true,version:2},{ok:false,code:'VERSION_CONFLICT'}]);
            expect(index).toHaveBeenCalledTimes(1);
            expect((await pool.query('SELECT version FROM content_item_versions WHERE content_item_id=$1',[id])).rows).toEqual([{version:1}]);
        } finally { index.mockRestore(); }
    });
    it('finds asset references across multiple pages of current and archived items', async () => {
        const schema = JSON.stringify({type:'object',properties:{hero:{type:'object','x-wordclaw-field-kind':'asset',
            properties:{assetId:{type:'integer'}},required:['assetId']}}});
        const type = (await pool.query("INSERT INTO content_types(domain_id,name,slug,schema) VALUES($1,'Page','page',$2) RETURNING id",[domainId,schema])).rows[0].id;
        const data = JSON.stringify({hero:{assetId:77}});
        await pool.query("WITH items AS (INSERT INTO content_items(domain_id,content_type_id,data,version) SELECT $1,$2,$3,2 FROM generate_series(1,251) RETURNING id) INSERT INTO content_item_versions(content_item_id,version,status,data) SELECT id,1,'draft',$3 FROM items",[domainId,type,data]);
        const found = await findAssetUsage(domainId,77);
        expect(new Set(found.activeReferences.map(row => row.contentItemId)).size).toBe(251);
        expect(new Set(found.historicalReferences.map(row => row.contentItemVersionId)).size).toBe(251);
    });

    it('loads one latest publication per item and returns a usable first cursor', async () => {
        const id = await item();
        const newest = await item();
        await pool.query("UPDATE content_items SET created_at='2099-01-01 10:00:00.123456',version=CASE WHEN id=$1 THEN 6 ELSE 1 END WHERE id IN ($1,$2)", [id,newest]);
        await pool.query("INSERT INTO content_item_versions(content_item_id,version,status,data) SELECT $1,v,'published','{}' FROM generate_series(1,5) v",[id]);
        expect((await getLatestPublishedVersionsForItems([id])).get(id)?.version).toBe(5);
        const first = await listContentItems(domainId,{sortBy:'createdAt',limit:1});
        expect(first.nextCursor).toBeTruthy();
        const next = await listContentItems(domainId,{limit:1,cursor:first.nextCursor!});
        expect([first.items[0].id, next.items[0].id]).toEqual([newest, id]);
        const end = Buffer.from(JSON.stringify({createdAt:'1900-01-01T00:00:00.000Z',id:1})).toString('base64url');
        expect(await listContentItems(domainId,{limit:1,cursor:end})).toMatchObject({items:[],nextCursor:null});
    });
});
