/**
 * SQLite (better-sqlite3) wrapper for job metadata. Single-writer pattern is fine
 * for MVP because only the worker process and API process touch the DB and writes
 * are infrequent. Runs idempotent migrations at startup.
 */
import { existsSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import Database from 'better-sqlite3';
import { config } from './config.js';
import { logger } from './logger.js';
import type { JobRecord, JobStatus, PipelineStep } from './types.js';

const dbDir = dirname(config.SQLITE_PATH);
if (!existsSync(dbDir)) mkdirSync(dbDir, { recursive: true });

const db = new Database(config.SQLITE_PATH);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

// Idempotent schema migration. Splitting per-statement so better-sqlite3 can
// prepare each one individually (and to keep the file linter-clean).
const MIGRATIONS: readonly string[] = [
  `CREATE TABLE IF NOT EXISTS jobs (
     id            TEXT PRIMARY KEY,
     status        TEXT NOT NULL CHECK(status IN ('queued','processing','done','failed')),
     current_step  TEXT,
     progress      INTEGER NOT NULL DEFAULT 0,
     error         TEXT,
     created_at    INTEGER NOT NULL,
     updated_at    INTEGER NOT NULL,
     output_mp4    TEXT,
     output_glb    TEXT,
     output_webp   TEXT,
     meta_json     TEXT
   )`,
  `CREATE INDEX IF NOT EXISTS idx_jobs_created_at ON jobs(created_at)`,
];
for (const sql of MIGRATIONS) db.prepare(sql).run();

logger.info({ path: config.SQLITE_PATH }, 'sqlite ready');

interface JobRow {
  id: string;
  status: JobStatus;
  current_step: string | null;
  progress: number;
  error: string | null;
  created_at: number;
  updated_at: number;
  output_mp4: string | null;
  output_glb: string | null;
  output_webp: string | null;
  meta_json: string | null;
}

function rowToRecord(row: JobRow): JobRecord {
  const outputs =
    row.status === 'done' && row.output_mp4 && row.output_glb && row.output_webp
      ? {
          mp4Url: `/outputs/${row.id}/spin.mp4`,
          glbUrl: `/outputs/${row.id}/mesh.glb`,
          previewUrl: `/outputs/${row.id}/preview.webp`,
        }
      : null;
  return {
    id: row.id,
    status: row.status,
    currentStep: (row.current_step as PipelineStep | null) ?? null,
    progress: row.progress,
    error: row.error,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    outputs,
  };
}

const insertStmt = db.prepare(`
  INSERT INTO jobs (id, status, current_step, progress, created_at, updated_at)
  VALUES (?, 'queued', 'queued', 0, ?, ?)
`);

const updateStatusStmt = db.prepare(`
  UPDATE jobs SET status = ?, current_step = ?, progress = ?, updated_at = ? WHERE id = ?
`);

const updateProgressStmt = db.prepare(`
  UPDATE jobs SET current_step = ?, progress = ?, updated_at = ? WHERE id = ?
`);

const setErrorStmt = db.prepare(`
  UPDATE jobs SET status = 'failed', error = ?, current_step = ?, updated_at = ? WHERE id = ?
`);

const setOutputsStmt = db.prepare(`
  UPDATE jobs
  SET status = 'done', current_step = 'done', progress = 100,
      output_mp4 = ?, output_glb = ?, output_webp = ?, updated_at = ?
  WHERE id = ?
`);

const getStmt = db.prepare(`SELECT * FROM jobs WHERE id = ?`);
const oldJobsStmt = db.prepare(`SELECT id FROM jobs WHERE created_at < ?`);
const deleteJobStmt = db.prepare(`DELETE FROM jobs WHERE id = ?`);

export const jobsDb = {
  /** Create a queued job. */
  create(id: string): void {
    const now = Date.now();
    insertStmt.run(id, now, now);
  },

  /** Update lifecycle status (queued → processing → done/failed). */
  setStatus(id: string, status: JobStatus, step: PipelineStep, progress: number): void {
    updateStatusStmt.run(status, step, progress, Date.now(), id);
  },

  /** Update progress without changing top-level status. */
  setProgress(id: string, step: PipelineStep, progress: number): void {
    updateProgressStmt.run(step, progress, Date.now(), id);
  },

  /** Mark job failed with error message and the step it failed in. */
  setError(id: string, error: string, failedAt: PipelineStep): void {
    setErrorStmt.run(error, failedAt, Date.now(), id);
  },

  /** Mark job done and persist output paths (relative to /data/outputs). */
  setDone(id: string, mp4: string, glb: string, webp: string): void {
    setOutputsStmt.run(mp4, glb, webp, Date.now(), id);
  },

  /** Fetch a job by ID, return null if not found. */
  get(id: string): JobRecord | null {
    const row = getStmt.get(id) as JobRow | undefined;
    return row ? rowToRecord(row) : null;
  },

  /** Return IDs of jobs older than the cutoff timestamp. */
  oldJobIds(olderThanMs: number): string[] {
    const rows = oldJobsStmt.all(olderThanMs) as { id: string }[];
    return rows.map((r) => r.id);
  },

  /** Delete a single job row. */
  delete(id: string): void {
    deleteJobStmt.run(id);
  },
};
