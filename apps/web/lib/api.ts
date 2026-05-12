/**
 * Typed client for the car360 API. Mirrors the shape of apps/api/src/types.ts —
 * if you change one, change the other.
 */

export type PipelineStep =
  | 'queued'
  | 'validation'
  | 'bg_removal'
  | 'recon'
  | 'render'
  | 'encode'
  | 'done'
  | 'failed';

export type ProgressStep = Exclude<PipelineStep, 'done' | 'failed' | 'queued'>;

export type JobStatus = 'queued' | 'processing' | 'done' | 'failed';

export type PhotoSlot = 'photo_fl' | 'photo_fr' | 'photo_rl' | 'photo_rr';

export const PHOTO_SLOTS: readonly PhotoSlot[] = [
  'photo_fl',
  'photo_fr',
  'photo_rl',
  'photo_rr',
];

export const SLOT_LABELS: Record<PhotoSlot, string> = {
  photo_fl: 'Front Left',
  photo_fr: 'Front Right',
  photo_rl: 'Rear Left',
  photo_rr: 'Rear Right',
};

export const STEP_LABELS: Record<PipelineStep, string> = {
  queued: 'Queued',
  validation: 'Validating uploads',
  bg_removal: 'Removing backgrounds',
  recon: 'Reconstructing 3D model',
  render: 'Rendering orbit',
  encode: 'Encoding video',
  done: 'Done',
  failed: 'Failed',
};

export interface ProgressEvent {
  step: ProgressStep;
  percent: number;
  overallPercent: number;
  message?: string;
  image?: number;
  frame?: number;
  totalFrames?: number;
}

export interface DoneEvent {
  step: 'done';
  overallPercent: 100;
  outputs: { mp4Url: string; glbUrl: string; previewUrl: string };
}

export interface FailedEvent {
  step: 'failed';
  error: string;
  failedAt: PipelineStep;
}

export type JobEvent = ProgressEvent | DoneEvent | FailedEvent;

export interface JobOutputs {
  mp4Url: string;
  glbUrl: string;
  previewUrl: string;
}

export interface JobRecord {
  id: string;
  status: JobStatus;
  currentStep: PipelineStep | null;
  progress: number;
  error: string | null;
  createdAt: number;
  updatedAt: number;
  outputs: JobOutputs | null;
}

export const API_URL =
  process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001';

export interface UploadError {
  error: string;
  field?: PhotoSlot;
}

export async function createJob(
  photos: Record<PhotoSlot, File>,
): Promise<{ jobId: string }> {
  const form = new FormData();
  for (const slot of PHOTO_SLOTS) form.append(slot, photos[slot]);

  const res = await fetch(`${API_URL}/api/jobs`, { method: 'POST', body: form });
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as UploadError;
    throw new ApiError(body.error ?? `Upload failed (${res.status})`, body.field);
  }
  return (await res.json()) as { jobId: string };
}

export async function getJob(jobId: string): Promise<JobRecord> {
  const res = await fetch(`${API_URL}/api/jobs/${jobId}`, { cache: 'no-store' });
  if (!res.ok) throw new ApiError(`getJob failed (${res.status})`);
  return (await res.json()) as JobRecord;
}

export class ApiError extends Error {
  public readonly field?: PhotoSlot | undefined;
  constructor(message: string, field?: PhotoSlot) {
    super(message);
    this.name = 'ApiError';
    this.field = field;
  }
}

export function absoluteOutput(url: string): string {
  if (url.startsWith('http')) return url;
  return `${API_URL}${url}`;
}
