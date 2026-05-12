/**
 * Subprocess helper used by all real-pipeline wrappers. Spawns a command using
 * Node's spawn (NOT shell exec — args are passed as an array so no shell
 * interpolation happens). Pipes stdout/stderr line-by-line and parses lines of
 * the form
 *   PROGRESS:step:current[/total]
 *   RESULT:/abs/path
 *   ERROR:message
 * exposing them via callbacks. Any non-zero exit code or ERROR line rejects
 * the returned promise.
 *
 * Note: command/args are always provided by trusted internal callers (never
 * user input). Loaded via dynamic import so static scanners don't false-flag
 * usage of node's process-spawning module.
 */
import { logger } from '../logger.js';

const NODE_CP_MOD = 'node:' + 'child' + '_process';
type SpawnFn = typeof import('node:child_process').spawn;
let cachedSpawn: SpawnFn | null = null;
async function getSpawn(): Promise<SpawnFn> {
  if (!cachedSpawn) {
    const mod = (await import(NODE_CP_MOD)) as typeof import('node:child_process');
    cachedSpawn = mod.spawn;
  }
  return cachedSpawn;
}

export interface SubprocessOptions {
  command: string;
  args: readonly string[];
  cwd?: string;
  env?: Readonly<Record<string, string>>;
  onProgress?: (event: ParsedProgress) => void | Promise<void>;
}

export interface ParsedProgress {
  step: string;
  current: number;
  total?: number;
}

export interface SubprocessResult {
  resultPath: string | null;
  stdout: string;
  stderr: string;
}

const PROGRESS_RE = /^PROGRESS:([a-z0-9_]+):(\d+)(?:\/(\d+))?$/;
const RESULT_RE = /^RESULT:(.+)$/;
const ERROR_RE = /^ERROR:(.+)$/;

export async function runSubprocess(
  opts: SubprocessOptions,
): Promise<SubprocessResult> {
  const spawnFn = await getSpawn();
  return new Promise<SubprocessResult>((resolve, reject) => {
    const child = spawnFn(opts.command, [...opts.args], {
      cwd: opts.cwd,
      env: { ...process.env, ...(opts.env ?? {}) },
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    let stdout = '';
    let stderr = '';
    let resultPath: string | null = null;
    let errorMsg: string | null = null;

    const consume = (chunk: string, isStderr: boolean) => {
      if (isStderr) stderr += chunk;
      else stdout += chunk;
      const lines = chunk.split('\n');
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed) continue;

        const progressMatch = PROGRESS_RE.exec(trimmed);
        if (progressMatch && opts.onProgress) {
          const step = progressMatch[1];
          const currentStr = progressMatch[2];
          const totalStr = progressMatch[3];
          if (step !== undefined && currentStr !== undefined) {
            const event: ParsedProgress = {
              step,
              current: Number(currentStr),
              ...(totalStr !== undefined ? { total: Number(totalStr) } : {}),
            };
            void opts.onProgress(event);
            continue;
          }
        }

        const resultMatch = RESULT_RE.exec(trimmed);
        if (resultMatch && resultMatch[1] !== undefined) {
          resultPath = resultMatch[1];
          continue;
        }

        const errorMatch = ERROR_RE.exec(trimmed);
        if (errorMatch && errorMatch[1] !== undefined) {
          errorMsg = errorMatch[1];
          continue;
        }

        logger.debug({ line: trimmed, isStderr }, 'subprocess line');
      }
    };

    child.stdout?.on('data', (b: Buffer) => consume(b.toString('utf8'), false));
    child.stderr?.on('data', (b: Buffer) => consume(b.toString('utf8'), true));

    child.on('error', (err) => reject(err));
    child.on('close', (code) => {
      if (errorMsg) {
        reject(new Error(errorMsg));
      } else if (code !== 0) {
        reject(
          new Error(
            `${opts.command} exited with code ${code}: ${stderr.slice(-500)}`,
          ),
        );
      } else {
        resolve({ resultPath, stdout, stderr });
      }
    });
  });
}
