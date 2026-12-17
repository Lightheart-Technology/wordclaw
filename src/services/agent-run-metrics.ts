import { getMetrics, normalizeWindowHours, type AgentRunMetrics } from '@lightheart/operations';
import { and, eq, gte } from 'drizzle-orm';

import { db } from '../db/index.js';
import { agentRunCheckpoints, agentRuns } from '../db/schema.js';

export type { AgentRunMetrics } from '@lightheart/operations';

export class AgentRunMetricsService {
    static async getMetrics(
        domainId: number,
        options: { windowHours?: number; runType?: string } = {},
    ): Promise<AgentRunMetrics> {
        const windowHours = normalizeWindowHours(options.windowHours);
        const runType = options.runType?.trim() || undefined;
        const now = new Date();
        const windowStart = new Date(now.getTime() - windowHours * 60 * 60 * 1000);

        const runConditions = [
            eq(agentRuns.domainId, domainId),
            runType ? eq(agentRuns.runType, runType) : undefined,
        ].filter((condition): condition is NonNullable<typeof condition> => Boolean(condition));

        const runs = await db.select({
            domainId: agentRuns.domainId,
            runType: agentRuns.runType,
            status: agentRuns.status,
            createdAt: agentRuns.createdAt,
            startedAt: agentRuns.startedAt,
            completedAt: agentRuns.completedAt,
        })
            .from(agentRuns)
            .where(and(...runConditions));

        const checkpointConditions = [
            eq(agentRunCheckpoints.domainId, domainId),
            gte(agentRunCheckpoints.createdAt, windowStart),
            runType ? eq(agentRuns.runType, runType) : undefined,
        ].filter((condition): condition is NonNullable<typeof condition> => Boolean(condition));

        const checkpoints = await db.select({
            checkpointKey: agentRunCheckpoints.checkpointKey,
            createdAt: agentRunCheckpoints.createdAt,
            domainId: agentRunCheckpoints.domainId,
            runType: agentRuns.runType,
            payload: agentRunCheckpoints.payload,
        })
            .from(agentRunCheckpoints)
            .innerJoin(agentRuns, eq(agentRunCheckpoints.runId, agentRuns.id))
            .where(and(...checkpointConditions));

        return getMetrics(domainId, runs, checkpoints, { now, runType, windowHours });
    }
}
