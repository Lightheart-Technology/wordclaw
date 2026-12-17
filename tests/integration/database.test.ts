import { Pool } from 'pg';
import { expect, it } from 'vitest';
import { withTransaction } from '@lightheart/database';
import { verifyHistory } from '@lightheart/migrations';
import { readDrizzleMigrations } from '../../src/db/drizzle-migrations';
import { runDrizzleMigrations } from '../../src/db/migration-runner';

it('keeps an existing pool usable and verifies the applied migration order', async () => {
    const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 1 });
    try {
        const result = await runDrizzleMigrations({ connectionString: process.env.DATABASE_URL!, pool });
        expect(result.migrated).toBe(false);
        const { rows } = await pool.query<{ hash: string }>('SELECT hash FROM drizzle.__drizzle_migrations ORDER BY id');
        const plan = readDrizzleMigrations();
        expect(rows).toHaveLength(plan.length);
        verifyHistory(plan, rows.map(row => row.hash));
    } finally {
        await pool.end();
    }
});

it('rolls back failed writes on the same connection and releases it', async () => {
    const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 1, connectionTimeoutMillis: 2500 });
    try {
        await pool.query('CREATE TEMP TABLE shared_probe (id integer primary key)');
        const adapter = { connect: () => pool.connect() };
        await expect(withTransaction(adapter, async client => {
            await client.query('INSERT INTO shared_probe VALUES (1), (2)');
            throw Error('abort');
        })).rejects.toThrow('abort');
        await withTransaction(adapter, client => client.query('INSERT INTO shared_probe VALUES (3)'));
        expect((await pool.query('SELECT id FROM shared_probe')).rows).toEqual([{ id: 3 }]);
    } finally {
        await pool.end();
    }
});
