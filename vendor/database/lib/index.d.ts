/** Borrow an existing pool or close a newly created one when work finishes. */
export declare function withPool<P extends {
    end(): Promise<void>;
}, T>(existing: P | undefined, create: () => P, work: (pool: P) => Promise<T>): Promise<T>;
export interface TransactionClient {
    query(sql: string): Promise<unknown>;
    release(discard?: boolean): void;
}
/** Pass a pool that returns a dedicated connection. Keep all queries on that connection. */
export declare function withTransaction<C extends TransactionClient, T>(pool: {
    connect(): Promise<C>;
}, work: (connection: C) => Promise<T>): Promise<T>;
