/**
 * Progress pub/sub. The worker publishes JSON events to job:{id}:progress; the
 * API's SSE endpoint subscribes to that channel and forwards to the client. We
 * also mirror state into SQLite so reconnecting clients get a snapshot.
 */
import { createPublisher } from './redis.js';
import { jobsDb } from './db.js';
import { logger } from './logger.js';
import type { JobEvent, PipelineStep } from './types.js';

const publisher = createPublisher();

export function channelFor(jobId: string): string {
  return `job:${jobId}:progress`;
}

/**
 * Publish a progress/done/failed event and mirror persistent state to SQLite.
 * Persistence is required because subscribers that connect mid-job rely on a
 * snapshot before live updates.
 */
export async function publishEvent(jobId: string, event: JobEvent): Promise<void> {
  try {
    switch (event.step) {
      case 'done':
        jobsDb.setDone(jobId, 'spin.mp4', 'mesh.glb', 'preview.webp');
        break;
      case 'failed':
        jobsDb.setError(jobId, event.error, event.failedAt);
        break;
      default: {
        const step: PipelineStep = event.step;
        const progress = event.overallPercent;
        jobsDb.setProgress(jobId, step, progress);
      }
    }
    await publisher.publish(channelFor(jobId), JSON.stringify(event));
  } catch (err) {
    logger.error({ err, jobId, event }, 'publishEvent failed');
  }
}
