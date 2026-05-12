/**
 * Periodic cleanup: deletes jobs older than RETENTION_DAYS from SQLite, and
 * their uploads/outputs directories. Runs in-process via setInterval; no cron.
 */
import { rm, stat } from 'node:fs/promises';
import { jobsDb } from './db.js';
import { config } from './config.js';
import { uploadDir, outputDir } from './paths.js';
import { logger } from './logger.js';

async function dirSize(path: string): Promise<number> {
  try {
    const s = await stat(path);
    if (s.isFile()) return s.size;
  } catch {
    return 0;
  }
  // Recursive size — node:fs doesn't have it built in; just return 0 if cheap.
  // We log "approx" because for MVP this is informational.
  return 0;
}

export async function runCleanupOnce(): Promise<void> {
  const cutoff = Date.now() - config.RETENTION_DAYS * 24 * 60 * 60 * 1000;
  const ids = jobsDb.oldJobIds(cutoff);
  let bytes = 0;
  for (const id of ids) {
    try {
      const u = uploadDir(id);
      const o = outputDir(id);
      bytes += await dirSize(u);
      bytes += await dirSize(o);
      await rm(u, { recursive: true, force: true });
      await rm(o, { recursive: true, force: true });
      jobsDb.delete(id);
    } catch (err) {
      logger.warn({ err, id }, 'cleanup: failed to remove job');
    }
  }
  if (ids.length) {
    logger.info({ removed: ids.length, approxBytes: bytes }, 'cleanup pass');
  } else {
    logger.debug('cleanup pass: nothing to remove');
  }
}

export function startCleanupLoop(): NodeJS.Timeout {
  // Fire once shortly after boot, then on interval.
  setTimeout(() => {
    void runCleanupOnce();
  }, 10_000);
  return setInterval(() => {
    void runCleanupOnce();
  }, config.CLEANUP_INTERVAL_MS);
}
