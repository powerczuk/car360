/**
 * BullMQ worker process. Pulls jobs from Redis, runs the pipeline (stub or real
 * depending on env), publishes progress events. One worker per process; scale
 * by adding more processes/containers.
 */
import { Worker, type Job } from 'bullmq';
import { JOB_QUEUE_NAME, type JobPayload } from './queue.js';
import { createQueueConnection } from './redis.js';
import { config } from './config.js';
import { logger } from './logger.js';
import { jobsDb } from './db.js';
import { publishEvent } from './progress.js';
import { runPipeline } from './pipeline/index.js';
import { uploadDir, outputDir } from './paths.js';
import type { PipelineStep } from './types.js';

logger.info(
  {
    stubMode: config.STUB_PIPELINE,
    concurrency: config.WORKER_CONCURRENCY,
    queue: JOB_QUEUE_NAME,
  },
  'worker starting',
);

const worker = new Worker<JobPayload>(
  JOB_QUEUE_NAME,
  async (job: Job<JobPayload>) => {
    const jobId = job.data.jobId;
    const ctx = {
      jobId,
      uploadDir: uploadDir(jobId),
      outputDir: outputDir(jobId),
    };

    jobsDb.setStatus(jobId, 'processing', 'validation', 0);

    let currentStep: PipelineStep = 'validation';
    // We surface the failing step in the FailedEvent by reading SQLite, which
    // publishEvent keeps current.
    try {
      const timeout = new Promise<never>((_, reject) => {
        const t = setTimeout(() => {
          reject(new Error(`Pipeline timed out after ${config.JOB_TIMEOUT_MS}ms`));
        }, config.JOB_TIMEOUT_MS);
        t.unref();
      });
      await Promise.race([runPipeline(ctx), timeout]);
      logger.info({ jobId }, 'pipeline complete');
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      const record = jobsDb.get(jobId);
      currentStep = record?.currentStep ?? currentStep;
      logger.error({ jobId, err, currentStep }, 'pipeline failed');
      await publishEvent(jobId, {
        step: 'failed',
        error: message,
        failedAt: currentStep,
      });
      throw err;
    }
  },
  {
    connection: createQueueConnection(),
    concurrency: config.WORKER_CONCURRENCY,
  },
);

worker.on('completed', (job) => {
  logger.info({ jobId: job.data.jobId }, 'worker: completed');
});
worker.on('failed', (job, err) => {
  logger.warn(
    { jobId: job?.data.jobId, err: err.message },
    'worker: failed',
  );
});
worker.on('error', (err) => {
  logger.error({ err }, 'worker: error');
});

async function shutdown(signal: string): Promise<void> {
  logger.info({ signal }, 'shutting down');
  await worker.close();
  process.exit(0);
}
process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));
