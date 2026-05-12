/**
 * Real pipeline: BiRefNet → Hunyuan3D → Blender → FFmpeg.
 *
 * Each step uses a wrapper module that spawns the underlying Python/Blender
 * subprocess and parses stdout for PROGRESS lines. Used only when
 * STUB_PIPELINE=false (on a GPU box).
 */
import { join } from 'node:path';
import { mkdirSync } from 'node:fs';
import { runBirefnet } from './birefnet.js';
import { runHunyuan } from './hunyuan.js';
import { runBlender } from './blender.js';
import { runFfmpeg } from './ffmpeg.js';
import { publishEvent } from '../progress.js';
import { overallPercentFor } from '../types.js';
import { logger } from '../logger.js';
import type { PipelineContext } from './index.js';

// Resolve from cwd in production deployments — operator points env vars to the
// mounted workers directory. Defaults are aimed at the GPU compose layout.
const SCRIPTS = {
  birefnet: process.env.BIREFNET_SCRIPT ?? '/workers/birefnet/infer.py',
  hunyuan: process.env.HUNYUAN_SCRIPT ?? '/workers/hunyuan3d/infer.py',
  blender: process.env.BLENDER_SCRIPT ?? '/workers/blender/render_orbit.py',
};

export async function runRealPipeline(ctx: PipelineContext): Promise<void> {
  const { jobId, uploadDir, outputDir } = ctx;
  mkdirSync(outputDir, { recursive: true });

  await publishEvent(jobId, {
    step: 'validation',
    percent: 100,
    overallPercent: overallPercentFor('validation', 100),
    message: 'Inputs validated',
  });

  const cutoutDir = join(outputDir, 'cutouts');
  const meshDir = join(outputDir, 'mesh');
  const framesDir = join(outputDir, 'frames');

  logger.info({ jobId }, 'real pipeline: bg_removal');
  const cutouts = await runBirefnet({
    jobId,
    uploadDir,
    outDir: cutoutDir,
    scriptPath: SCRIPTS.birefnet,
  });

  logger.info({ jobId }, 'real pipeline: recon');
  const mesh = await runHunyuan({
    jobId,
    birefnetOutputs: cutouts,
    outDir: meshDir,
    scriptPath: SCRIPTS.hunyuan,
  });

  logger.info({ jobId }, 'real pipeline: render');
  const framesPattern = await runBlender({
    jobId,
    meshPath: mesh,
    framesDir,
    scriptPath: SCRIPTS.blender,
  });

  logger.info({ jobId }, 'real pipeline: encode');
  await runFfmpeg({
    jobId,
    framesPattern,
    outputDir,
  });

  // Copy mesh into output root so the static handler can serve it.
  const { copyFileSync } = await import('node:fs');
  copyFileSync(mesh, join(outputDir, 'mesh.glb'));

  await publishEvent(jobId, {
    step: 'done',
    overallPercent: 100,
    outputs: {
      mp4Url: `/outputs/${jobId}/spin.mp4`,
      glbUrl: `/outputs/${jobId}/mesh.glb`,
      previewUrl: `/outputs/${jobId}/preview.webp`,
    },
  });
}
