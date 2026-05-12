/**
 * Multipart upload validation. Decodes each image with sharp to verify content,
 * dimensions, and to convert HEIC → JPEG. Writes originals + a 2048px-longest-
 * side downscaled "processed" copy to /data/uploads/{jobId}/.
 *
 * Returns the saved paths or throws ValidationError with field info.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';
import { PHOTO_SLOTS, type PhotoSlot } from './types.js';
import { uploadDir } from './paths.js';

const MIN_BYTES = 1024;
const MAX_BYTES = 20 * 1024 * 1024;
const MIN_DIM = 768;
const MIN_DIM_LONG = 1024;
const MAX_DIM = 8000;
const ACCEPTED_MIME = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/heic',
  'image/heif',
]);
const ACCEPTED_EXT = /\.(jpe?g|png|webp|heic|heif)$/i;
const PROCESSED_LONGEST = 2048;

export class ValidationError extends Error {
  public readonly field: string;
  public readonly statusCode = 400;
  constructor(message: string, field: string) {
    super(message);
    this.field = field;
    this.name = 'ValidationError';
  }
}

export interface SavedPhoto {
  slot: PhotoSlot;
  originalPath: string;
  processedPath: string;
  width: number;
  height: number;
}

export interface UploadInput {
  slot: PhotoSlot;
  filename: string;
  mime: string;
  buffer: Buffer;
}

/**
 * Validate and persist one image. Decodes once with sharp, then writes original
 * and downscaled copies. HEIC is normalized to JPEG.
 */
export async function validateAndSavePhoto(
  jobId: string,
  input: UploadInput,
): Promise<SavedPhoto> {
  const { slot, filename, mime, buffer } = input;

  if (buffer.length < MIN_BYTES) {
    throw new ValidationError(`File too small (${buffer.length} bytes)`, slot);
  }
  if (buffer.length > MAX_BYTES) {
    throw new ValidationError(`File too large (max ${MAX_BYTES} bytes)`, slot);
  }
  const isAcceptedMime = ACCEPTED_MIME.has(mime.toLowerCase());
  const isAcceptedExt = ACCEPTED_EXT.test(filename);
  if (!isAcceptedMime && !isAcceptedExt) {
    throw new ValidationError(`Unsupported file type "${mime}"`, slot);
  }

  let pipeline = sharp(buffer, { failOn: 'none' });
  const meta = await pipeline.metadata();
  if (!meta.width || !meta.height) {
    throw new ValidationError('Could not decode image', slot);
  }

  const longest = Math.max(meta.width, meta.height);
  const shortest = Math.min(meta.width, meta.height);
  if (longest < MIN_DIM_LONG || shortest < MIN_DIM) {
    throw new ValidationError(
      `Image too small (${meta.width}×${meta.height}); need ≥${MIN_DIM_LONG}×${MIN_DIM}`,
      slot,
    );
  }
  if (longest > MAX_DIM) {
    throw new ValidationError(
      `Image too large (${meta.width}×${meta.height}); max ${MAX_DIM}px`,
      slot,
    );
  }

  const isHeic = meta.format === 'heif' || /\.(heic|heif)$/i.test(filename);
  const outDir = uploadDir(jobId);
  mkdirSync(outDir, { recursive: true });

  const originalExt = isHeic ? 'jpg' : (meta.format ?? 'jpg');
  const originalPath = join(outDir, `${slot}.${originalExt}`);
  const processedPath = join(outDir, `${slot}.processed.jpg`);

  if (isHeic) {
    const jpegBuf = await pipeline.rotate().jpeg({ quality: 92 }).toBuffer();
    writeFileSync(originalPath, jpegBuf);
    pipeline = sharp(jpegBuf, { failOn: 'none' });
  } else {
    writeFileSync(originalPath, buffer);
    pipeline = sharp(buffer, { failOn: 'none' }).rotate();
  }

  const scale = longest > PROCESSED_LONGEST ? PROCESSED_LONGEST / longest : 1;
  const targetW = Math.round(meta.width * scale);
  const targetH = Math.round(meta.height * scale);
  await pipeline
    .resize(targetW, targetH, { fit: 'inside', withoutEnlargement: true })
    .jpeg({ quality: 90, mozjpeg: true })
    .toFile(processedPath);

  return {
    slot,
    originalPath,
    processedPath,
    width: meta.width,
    height: meta.height,
  };
}

/**
 * Validate that all 4 slots are present in a form. Used before per-file parsing
 * to fail fast with a clear field error.
 */
export function ensureAllSlots(provided: Set<string>): void {
  for (const slot of PHOTO_SLOTS) {
    if (!provided.has(slot)) {
      throw new ValidationError(`Missing photo "${slot}"`, slot);
    }
  }
}
