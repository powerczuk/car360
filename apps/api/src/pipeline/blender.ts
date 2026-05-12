/**
 * Wraps workers/blender/render_orbit.py via Blender headless. Renders 60 PNG
 * frames of an orbit around the supplied mesh.glb.
 */
import { join } from 'node:path';
import { mkdirSync } from 'node:fs';
import { runSubprocess } from './subprocess.js';
import { publishEvent } from '../progress.js';
import { overallPercentFor } from '../types.js';

export interface BlenderInput {
  jobId: string;
  meshPath: string;
  framesDir: string;
  totalFrames?: number;
  blenderBin?: string;
  scriptPath: string;
}

export async function runBlender(input: BlenderInput): Promise<string> {
  const { jobId, meshPath, framesDir } = input;
  const totalFrames = input.totalFrames ?? 60;
  mkdirSync(framesDir, { recursive: true });

  await runSubprocess({
    command: input.blenderBin ?? 'blender',
    args: [
      '--background',
      '--python',
      input.scriptPath,
      '--',
      '--mesh',
      meshPath,
      '--out',
      framesDir,
      '--frames',
      String(totalFrames),
    ],
    onProgress: async (e) => {
      if (e.step !== 'render') return;
      const total = e.total ?? totalFrames;
      const stepPct = (e.current / total) * 100;
      await publishEvent(jobId, {
        step: 'render',
        percent: Math.round(stepPct),
        overallPercent: overallPercentFor('render', stepPct),
        frame: e.current,
        totalFrames: total,
        message: `Rendering frame ${e.current}/${total}`,
      });
    },
  });

  return join(framesDir, 'frame_%04d.png');
}
