/**
 * Wraps workers/birefnet/infer.py. Takes the 4 processed input JPEGs and writes
 * 4 RGBA PNGs to outDir. Emits per-image progress (1..4).
 */
import { join } from 'node:path';
import { mkdirSync } from 'node:fs';
import { runSubprocess } from './subprocess.js';
import { publishEvent } from '../progress.js';
import { overallPercentFor, PHOTO_SLOTS } from '../types.js';

export interface BirefnetInput {
  jobId: string;
  uploadDir: string;
  outDir: string;
  pythonBin?: string;
  scriptPath: string;
}

export async function runBirefnet(input: BirefnetInput): Promise<string[]> {
  const { jobId, uploadDir, outDir } = input;
  mkdirSync(outDir, { recursive: true });
  const inputs = PHOTO_SLOTS.map((slot) => join(uploadDir, `${slot}.processed.jpg`));
  const outputs = PHOTO_SLOTS.map((slot) => join(outDir, `${slot}.png`));

  await runSubprocess({
    command: input.pythonBin ?? 'python3',
    args: [
      input.scriptPath,
      '--inputs',
      ...inputs,
      '--outputs',
      ...outputs,
    ],
    onProgress: async (e) => {
      if (e.step === 'bg_removal' && e.total) {
        const stepPct = (e.current / e.total) * 100;
        await publishEvent(jobId, {
          step: 'bg_removal',
          percent: Math.round(stepPct),
          overallPercent: overallPercentFor('bg_removal', stepPct),
          image: e.current,
          message: `Removing background ${e.current}/${e.total}`,
        });
      }
    },
  });
  return outputs;
}
