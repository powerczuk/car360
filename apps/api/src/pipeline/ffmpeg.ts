/**
 * FFmpeg encoding: PNG frames → MP4 (H.264) and WebP loop in sequence. Emits
 * coarse progress (0/50/100) across both passes.
 */
import { join } from 'node:path';
import { runSubprocess } from './subprocess.js';
import { publishEvent } from '../progress.js';
import { overallPercentFor } from '../types.js';

export interface FfmpegInput {
  jobId: string;
  framesPattern: string;
  outputDir: string;
  ffmpegBin?: string;
}

export interface FfmpegOutputs {
  mp4: string;
  webp: string;
}

export async function runFfmpeg(input: FfmpegInput): Promise<FfmpegOutputs> {
  const { jobId, framesPattern, outputDir } = input;
  const ffmpeg = input.ffmpegBin ?? 'ffmpeg';
  const mp4 = join(outputDir, 'spin.mp4');
  const webp = join(outputDir, 'preview.webp');

  await publishEvent(jobId, {
    step: 'encode',
    percent: 5,
    overallPercent: overallPercentFor('encode', 5),
    message: 'Encoding MP4',
  });

  await runSubprocess({
    command: ffmpeg,
    args: [
      '-y',
      '-framerate',
      '30',
      '-i',
      framesPattern,
      '-c:v',
      'libx264',
      '-preset',
      'fast',
      '-crf',
      '23',
      '-pix_fmt',
      'yuv420p',
      '-movflags',
      '+faststart',
      mp4,
    ],
  });

  await publishEvent(jobId, {
    step: 'encode',
    percent: 55,
    overallPercent: overallPercentFor('encode', 55),
    message: 'Encoding WebP preview',
  });

  await runSubprocess({
    command: ffmpeg,
    args: [
      '-y',
      '-framerate',
      '30',
      '-i',
      framesPattern,
      '-vf',
      'scale=720:-1',
      '-c:v',
      'libwebp',
      '-lossless',
      '0',
      '-loop',
      '0',
      '-q:v',
      '75',
      webp,
    ],
  });

  await publishEvent(jobId, {
    step: 'encode',
    percent: 100,
    overallPercent: 100,
    message: 'Encoding complete',
  });

  return { mp4, webp };
}
