/** Borrow an existing pool or close a newly created one when work finishes. */
export async function withPool(existing, create, work) {
    if (existing)
        return work(existing);
    const pool = create();
    try {
        return await work(pool);
    }
    finally {
        await pool.end();
    }
}
/** Pass a pool that returns a dedicated connection. Keep all queries on that connection. */
export async function withTransaction(pool, work) {
    const client = await pool.connect();
    let discard = true;
    try {
        await client.query('BEGIN');
        try {
            const result = await work(client);
            await client.query('COMMIT');
            discard = false;
            return result;
        }
        catch (error) {
            try {
                await client.query('ROLLBACK');
                discard = false;
            }
            catch (rollbackError) {
                throw new AggregateError([error, rollbackError], 'Transaction and rollback failed');
            }
            throw error;
        }
    }
    finally {
        client.release(discard);
    }
}
