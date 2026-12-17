import { randomInt, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pool } from '../db/index.js';
import { updateContentItem } from '../services/content-item.service.js';

const domain = randomInt(10000000, 2000000000);
let id: number;
describe('concurrent content revisions', () => {
    beforeAll(async () => {
        await pool.query('INSERT INTO domains(id,name,hostname) VALUES($1,$2,$2)', [domain, randomUUID()]);
        const type = (await pool.query("INSERT INTO content_types(domain_id,name,slug,schema) VALUES($1,'Post','post','{}') RETURNING id", [domain])).rows[0].id;
        id = (await pool.query("INSERT INTO content_items(domain_id,content_type_id,data) VALUES($1,$2,'{}') RETURNING id", [domain,type])).rows[0].id;
    });
    afterAll(async () => { await pool.query('DELETE FROM domains WHERE id=$1', [domain]); });

    it('preserves each successful version when writers start together', async () => {
        const blocker = await pool.connect();
        let writes;
        try {
            await blocker.query('BEGIN');
            await blocker.query('SELECT id FROM content_items WHERE id=$1 FOR UPDATE', [id]);
            writes = Promise.all(['A','B'].map(title => updateContentItem(id, domain, {data: JSON.stringify({title})})));
            await blocker.query('SELECT pg_sleep(0.08)');
        } finally {
            await blocker.query('COMMIT');
            blocker.release();
        }
        expect((await writes).map(row => row?.version).sort()).toEqual([2,3]);
        const history = await pool.query('SELECT version FROM content_item_versions WHERE content_item_id=$1 ORDER BY version', [id]);
        expect(history.rows.map(row => row.version)).toEqual([1,2]);
    });
});
