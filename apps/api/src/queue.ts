/**
 * BullMQ queue setup. The API process owns the producer; the worker process
 * (src/worker.ts) owns the Worker consumer. They share the queue name and
 * Redis connection config.
 */
import { Queue } from 'bullmq';
import { createQueueConnection } from './redis.js';

export const JOB_QUEUE_NAME = 'car360-jobs';

export interface JobPayload {
  jobId: string;
}

let queueInstance: Queue<JobPayload> | null = null;

/** Lazy-initialized producer. The worker process should NOT call this. */
export function getQueue(): Queue<JobPayload> {
  if (!queueInstance) {
    queueInstance = new Queue<JobPayload>(JOB_QUEUE_NAME, {
      connection: createQueueConnection(),
      defaultJobOptions: {
        attempts: 1,
        removeOnComplete: { count: 100 },
        removeOnFail: { count: 100 },
      },
    });
  }
  return queueInstance;
}

/**
 * Enqueue a job. Per-job timeout is enforced inside the worker via Promise.race
 * against config.JOB_TIMEOUT_MS — BullMQ has no native timeout option.
 */
export async function enqueueJob(jobId: string): Promise<void> {
  await getQueue().add('process', { jobId }, { jobId });
}
