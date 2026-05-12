/**
 * Shared types — single source of truth for job state and SSE events.
 * Mirrored manually in apps/web/lib/api.ts; keep in sync.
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

export type JobStatus = 'queued' | 'processing' | 'done' | 'failed';

export type PhotoSlot = 'photo_fl' | 'photo_fr' | 'photo_rl' | 'photo_rr';

export const PHOTO_SLOTS: readonly PhotoSlot[] = [
  'photo_fl',
  'photo_fr',
  'photo_rl',
  'photo_rr',
] as const;

export type ProgressStep = Exclude<PipelineStep, 'done' | 'failed' | 'queued'>;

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

/**
 * Overall progress weighting per step. Worker uses this to compute overallPercent
 * from a step-local 0..100 value.
 */
export const STEP_WEIGHTS: Record<
  Exclude<PipelineStep, 'queued' | 'done' | 'failed'>,
  { start: number; end: number }
> = {
  validation: { start: 0, end: 3 },
  bg_removal: { start: 3, end: 10 },
  recon: { start: 10, end: 80 },
  render: { start: 80, end: 95 },
  encode: { start: 95, end: 100 },
};

export function overallPercentFor(
  step: keyof typeof STEP_WEIGHTS,
  stepPercent: number,
): number {
  const { start, end } = STEP_WEIGHTS[step];
  const clamped = Math.max(0, Math.min(100, stepPercent));
  return Math.round(start + ((end - start) * clamped) / 100);
}
