import { expect, it, vi } from 'vitest';
import { processPendingJobs } from '../services/jobs.js';
import { JobsWorker } from './jobs.worker.js';

vi.mock('../services/jobs.js', () => ({ processPendingJobs: vi.fn() }));

it('drains active work without starting a second sweep on shutdown', async () => {
    const worker = new JobsWorker();
    let finish!: (n: number) => void;
    vi.mocked(processPendingJobs).mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
    worker.start();
    const stopped = vi.fn();
    const drain = worker.stop().then(stopped);
    expect(await worker.runSweep()).toBe(0);
    expect(stopped).not.toHaveBeenCalled();
    expect(worker.getStatus()).toMatchObject({ started: false, sweepInProgress: true });
    finish(2);
    await drain;
    expect(worker.getStatus()).toMatchObject({ sweepInProgress: false, lastSweepProcessedJobs: 2 });
    expect(processPendingJobs).toHaveBeenCalledTimes(1);
});
