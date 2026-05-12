'use client';

import { useCallback, useMemo, useState } from 'react';
import {
  ApiError,
  createJob,
  PHOTO_SLOTS,
  type JobOutputs,
  type PhotoSlot,
  type PipelineStep,
} from '../lib/api';
import { CarCornerHint } from '../components/CarCornerHint';
import { PhotoDropzone } from '../components/PhotoDropzone';
import type { SlotState } from '../components/PhotoSlot';
import { ProgressView } from '../components/ProgressView';
import { ResultView } from '../components/ResultView';

type View =
  | { kind: 'idle' }
  | { kind: 'uploading' }
  | { kind: 'processing'; jobId: string }
  | { kind: 'result'; outputs: JobOutputs }
  | { kind: 'error'; message: string; failedAt?: PipelineStep };

const emptySlots = (): Record<PhotoSlot, SlotState | null> => ({
  photo_fl: null,
  photo_fr: null,
  photo_rl: null,
  photo_rr: null,
});

export default function HomePage() {
  const [view, setView] = useState<View>({ kind: 'idle' });
  const [slots, setSlots] = useState<Record<PhotoSlot, SlotState | null>>(emptySlots);
  const [fieldError, setFieldError] = useState<
    { field: PhotoSlot; message: string } | null
  >(null);

  const allFilled = useMemo(
    () => PHOTO_SLOTS.every((s) => slots[s] !== null),
    [slots],
  );

  const reset = useCallback(() => {
    for (const s of PHOTO_SLOTS) {
      const cur = slots[s];
      if (cur?.previewUrl) URL.revokeObjectURL(cur.previewUrl);
    }
    setSlots(emptySlots());
    setFieldError(null);
    setView({ kind: 'idle' });
  }, [slots]);

  const submit = useCallback(async () => {
    if (!allFilled) return;
    setFieldError(null);
    setView({ kind: 'uploading' });
    try {
      const photos = PHOTO_SLOTS.reduce(
        (acc, slot) => {
          const s = slots[slot];
          if (s) acc[slot] = s.file;
          return acc;
        },
        {} as Record<PhotoSlot, File>,
      );
      const { jobId } = await createJob(photos);
      setView({ kind: 'processing', jobId });
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.field) setFieldError({ field: err.field, message: err.message });
        setView({ kind: 'error', message: err.message });
      } else {
        setView({ kind: 'error', message: err instanceof Error ? err.message : 'Upload failed' });
      }
    }
  }, [allFilled, slots]);

  return (
    <main className="mx-auto max-w-2xl px-4 py-10">
      <header className="mb-8">
        <h1 className="text-3xl font-bold tracking-tight">Car 360°</h1>
        <p className="mt-2 text-sm opacity-70">
          Drop 4 corner photos of a car. Get back a spinning 360° MP4 and a 3D
          mesh, ready for your listing.
        </p>
      </header>

      {view.kind === 'idle' || view.kind === 'uploading' || view.kind === 'error' ? (
        <section className="space-y-5">
          <CarCornerHint />
          <PhotoDropzone
            slots={slots}
            fieldError={fieldError}
            disabled={view.kind === 'uploading'}
            onChange={setSlots}
          />

          {view.kind === 'error' && (
            <div className="rounded-lg border border-red-500/40 bg-red-50 px-4 py-3 text-sm text-red-700 dark:bg-red-950/30 dark:text-red-300">
              {view.message}
            </div>
          )}

          <div className="flex items-center justify-between gap-3">
            <p className="text-xs opacity-60">
              {allFilled
                ? '4/4 photos ready'
                : `${PHOTO_SLOTS.filter((s) => slots[s] !== null).length}/4 photos uploaded`}
            </p>
            <button
              type="button"
              disabled={!allFilled || view.kind === 'uploading'}
              onClick={submit}
              className="rounded-md bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition disabled:cursor-not-allowed disabled:opacity-40 enabled:hover:bg-blue-700"
            >
              {view.kind === 'uploading' ? 'Uploading…' : 'Generate 360°'}
            </button>
          </div>
        </section>
      ) : view.kind === 'processing' ? (
        <ProgressView
          jobId={view.jobId}
          onDone={(outputs) => setView({ kind: 'result', outputs })}
          onFailed={(message, failedAt) => setView({ kind: 'error', message, failedAt })}
          onReset={reset}
        />
      ) : (
        <ResultView outputs={view.outputs} onReset={reset} />
      )}
    </main>
  );
}
