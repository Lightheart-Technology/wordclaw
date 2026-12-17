export type Migration = {
    tag: string;
};
export type Inspection = {
    tableCount: number;
    journalTableExists: boolean;
    appliedMigrationCount: number;
};
type Counts = {
    expectedMigrationCount: number;
    appliedMigrationCount: number;
};
export type Assessment = Counts & ({
    kind: 'aligned' | 'ahead-of-repo';
} | {
    kind: 'baseline-required';
    reason: 'missing-journal' | 'empty-journal';
} | {
    kind: 'safe-to-migrate';
    reason: 'fresh-empty' | 'pending-migrations';
    nextMissingMigrationTag: string;
});
export declare function throughTag<T extends Migration>(plan: readonly T[], tag?: string): T[];
/** Compare a journal in application order to the beginning of the checked-in plan. */
export declare function verifyHistory(plan: readonly (Migration & {
    hash: string;
})[], appliedHashes: readonly string[]): void;
export declare function assessMigrations(plan: readonly Migration[], state: Inspection): Assessment;
export {};
