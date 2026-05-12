/**
 * Filesystem layout helpers. All paths are derived from DATA_DIR.
 */
import { join } from 'node:path';
import { mkdirSync } from 'node:fs';
import { config } from './config.js';

export const UPLOADS_DIR = join(config.DATA_DIR, 'uploads');
export const OUTPUTS_DIR = join(config.DATA_DIR, 'outputs');

mkdirSync(UPLOADS_DIR, { recursive: true });
mkdirSync(OUTPUTS_DIR, { recursive: true });

export function uploadDir(jobId: string): string {
  return join(UPLOADS_DIR, jobId);
}

export function outputDir(jobId: string): string {
  return join(OUTPUTS_DIR, jobId);
}
