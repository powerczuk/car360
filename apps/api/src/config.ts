/**
 * Centralized, validated config loaded once at startup.
 * All env access happens here; everything else imports from this module.
 */
import { z } from 'zod';

const numStr = (defaultValue: number) =>
  z
    .string()
    .optional()
    .transform((v) => (v === undefined || v === '' ? defaultValue : Number(v)))
    .pipe(z.number().int().nonnegative());

const boolStr = (defaultValue: boolean) =>
  z
    .string()
    .optional()
    .transform((v) => {
      if (v === undefined || v === '') return defaultValue;
      return v === 'true' || v === '1';
    })
    .pipe(z.boolean());

const schema = z.object({
  PORT: numStr(3001),
  DATA_DIR: z.string().default('/data'),
  SQLITE_PATH: z.string().default('/data/jobs.db'),
  LOG_LEVEL: z.string().default('info'),
  REDIS_URL: z.string().default('redis://redis:6379'),
  STUB_PIPELINE: boolStr(true),
  WORKER_CONCURRENCY: numStr(1),
  JOB_TIMEOUT_MS: numStr(900_000),
  RETENTION_DAYS: numStr(7),
  CLEANUP_INTERVAL_MS: numStr(21_600_000),
});

export const config = schema.parse(process.env);

export type Config = z.infer<typeof schema>;
