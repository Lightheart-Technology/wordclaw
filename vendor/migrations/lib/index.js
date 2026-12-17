function validatePlan(plan) {
    if (!plan.length)
        throw new Error('No migrations found');
    const seen = new Set();
    for (const { tag } of plan) {
        if (!tag.trim() || seen.has(tag))
            throw new Error('Invalid or duplicate migration tag');
        seen.add(tag);
    }
}
export function throughTag(plan, tag) {
    validatePlan(plan);
    if (tag === undefined)
        return plan.slice();
    const index = plan.findIndex(entry => entry.tag === tag);
    if (index < 0)
        throw new Error(`Unknown migration tag "${tag}". Expected one of: ${plan.map(m => m.tag).join(', ')}`);
    return plan.slice(0, index + 1);
}
/** Compare a journal in application order to the beginning of the checked-in plan. */
export function verifyHistory(plan, appliedHashes) {
    validatePlan(plan);
    if (appliedHashes.length > plan.length)
        throw new Error('Migration history ahead of plan');
    for (const [index, hash] of appliedHashes.entries()) {
        if (!hash?.trim() || hash !== plan[index].hash) {
            throw new Error('Migration history mismatch at ' + plan[index].tag);
        }
    }
}
export function assessMigrations(plan, state) {
    validatePlan(plan);
    const { tableCount, journalTableExists, appliedMigrationCount } = state;
    if (![tableCount, appliedMigrationCount].every(n => Number.isSafeInteger(n) && n >= 0)
        || typeof journalTableExists !== 'boolean' || (!journalTableExists && appliedMigrationCount > 0)) {
        throw new Error('Invalid migration inspection');
    }
    const counts = { expectedMigrationCount: plan.length, appliedMigrationCount };
    if (!appliedMigrationCount && tableCount > 0) {
        return { ...counts, kind: 'baseline-required', reason: journalTableExists ? 'empty-journal' : 'missing-journal' };
    }
    if (appliedMigrationCount < plan.length) {
        return { ...counts, kind: 'safe-to-migrate', reason: appliedMigrationCount ? 'pending-migrations' : 'fresh-empty',
            nextMissingMigrationTag: plan[appliedMigrationCount].tag };
    }
    return { ...counts, kind: appliedMigrationCount === plan.length ? 'aligned' : 'ahead-of-repo' };
}
