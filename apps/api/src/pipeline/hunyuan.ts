/**
 * Wraps workers/hunyuan3d/infer.py. Takes the 4 RGBA PNGs (output of BiRefNet)
 * and produces a single mesh.glb.
 *
 * NOTE ON VIEW ORDERING:
 * Hunyuan3D 2.1 multi-view expects inputs in canonical order:
 *   [front, right, back, left]   (looking AT the object from each side)
 *
 * Our slot naming describes the CAMERA POSITION relative to the car:
 *   photo_fl = front-left corner   (camera at front-left, looking inward)
 *   photo_fr = front-right corner
 *   photo_rl = rear-left corner
 *   photo_rr = rear-right corner
 *
 * Because we use corner shots (not orthogonal front/side views), the model
 * sees the car at ~45° from each canonical view. We map:
 *   front = photo_fl (close enough — front-left is mostly front)
 *   right = photo_fr (front-right is mostly right side)
 *   back  = photo_rr (rear-right is mostly back)
 *   left  = photo_rl (rear-left is mostly left side)
 * This is a known compromise documented in docs/PIPELINE.md.
 */
import { join } from 'node:path';
import { mkdirSync } from 'node:fs';
import { runSubprocess } from './subprocess.js';
import { publishEvent } from '../progress.js';
import { overallPercentFor } from '../types.js';

export interface HunyuanInput {
  jobId: string;
  birefnetOutputs: string[]; // [fl, fr, rl, rr]
  outDir: string;
  pythonBin?: string;
  scriptPath: string;
}

export async function runHunyuan(input: HunyuanInput): Promise<string> {
  const { jobId, birefnetOutputs, outDir } = input;
  if (birefnetOutputs.length !== 4) {
    throw new Error(`runHunyuan expected 4 inputs, got ${birefnetOutputs.length}`);
  }
  mkdirSync(outDir, { recursive: true });
  const meshPath = join(outDir, 'mesh.glb');
  const [fl, fr, rl, rr] = birefnetOutputs as [string, string, string, string];
  const front = fl;
  const right = fr;
  const back = rr;
  const left = rl;

  await runSubprocess({
    command: input.pythonBin ?? 'python3',
    args: [
      input.scriptPath,
      '--front',
      front,
      '--right',
      right,
      '--back',
      back,
      '--left',
      left,
      '--output',
      meshPath,
    ],
    onProgress: async (e) => {
      if (e.step !== 'recon') return;
      const stepPct = e.total ? (e.current / e.total) * 100 : e.current;
      await publishEvent(jobId, {
        step: 'recon',
        percent: Math.round(stepPct),
        overallPercent: overallPercentFor('recon', stepPct),
        message: `Reconstructing 3D model (${Math.round(stepPct)}%)`,
      });
    },
  });
  return meshPath;
}
