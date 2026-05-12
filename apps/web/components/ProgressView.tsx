'use client';

import { useEffect, useState } from 'react';
import { STEP_LABELS, type PipelineStep, type ProgressStep } from '../lib/api';
import { useJobStream } from '../lib/sse';

const STEPS: ProgressStep[] = ['validation', 'bg_removal', 'recon', 'render', 'encode'];

function formatElapsed(ms: number): string {
  const s = Math.floor(ms / 1000);
  const m = Math.floor(s / 60);
  const rs = s % 60;
  return m > 0 ? `${m}m ${rs}s` : `${s}s`;
}

export interface ProgressViewProps {
  jobId: string;
  onDone: (outputs: { mp4Url: string; glbUrl: string; previewUrl: string }) => void;
  onFailed: (error: string, failedAt: PipelineStep) => void;
  onReset: () => void;
}

export function ProgressView({ jobId, onDone, onFailed, onReset }: ProgressViewProps) {
  const { event, transport, error } = useJobStream(jobId);
  const [startedAt] = useState(() => Date.now());
  const [elapsed, setElapsed] = useState(0);

  useEffect(() => {
    const t = setInterval(() => setElapsed(Date.now() - startedAt), 1000);
    return () => clearInterval(t);
  }, [startedAt]);

  useEffect(() => {
    if (!event) return;
    if (event.step === 'done') onDone(event.outputs);
    else if (event.step === 'failed') onFailed(event.error, event.failedAt);
  }, [event, onDone, onFailed]);

  const overall = event && 'overallPercent' in event ? event.overallPercent : 0;
  const currentStep: PipelineStep =
    event?.step === 'done' || event?.step === 'failed'
      ? event.step
      : (event?.step ?? 'queued');
  const message =
    event && 'message' in event
      ? event.message
      : event?.step === 'failed'
        ? event.error
        : null;

  return (
    <div className="space-y-6">
      <header>
        <h2 className="text-xl font-semibold">Generating your spin…</h2>
        <p className="mt-1 text-sm opacity-70">
          Don&apos;t close this tab. Total time ≈ 3 minutes.
        </p>
      </header>

      <div className="rounded-xl border border-black/10 bg-white p-4 dark:border-white/10 dark:bg-white/5">
        <div className="mb-2 flex items-end justify-between text-xs opacity-70">
          <span>
            Elapsed {formatElapsed(elapsed)} • Transport:{' '}
            <span className="font-mono">{transport}</span>
          </span>
          <span>{overall}%</span>
        </div>
        <div className="h-2 w-full overflow-hidden rounded bg-black/10 dark:bg-white/10">
          <div
            className="h-full rounded bg-blue-600 transition-all duration-500"
            style={{ width: `${Math.max(2, overall)}%` }}
          />
        </div>
        {message && <p className="mt-3 text-sm opacity-80">{message}</p>}
        {error && transport === 'polling' && (
          <p className="mt-2 text-[11px] opacity-50">{error}</p>
        )}
      </div>

      <ol className="space-y-1.5 text-sm">
        {STEPS.map((s) => {
          const status: 'done' | 'active' | 'pending' =
            STEPS.indexOf(currentStep as ProgressStep) > STEPS.indexOf(s)
              ? 'done'
              : currentStep === s
                ? 'active'
                : 'pending';
          return (
            <li
              key={s}
              className={[
                'flex items-center gap-3 rounded-lg px-3 py-2',
                status === 'active'
                  ? 'bg-blue-50 font-medium dark:bg-blue-950/30'
                  : status === 'done'
                    ? 'opacity-60'
                    : 'opacity-50',
              ].join(' ')}
            >
              <span
                aria-hidden
                className={[
                  'inline-flex h-5 w-5 items-center justify-center rounded-full text-[11px]',
                  status === 'done'
                    ? 'bg-emerald-500 text-white'
                    : status === 'active'
                      ? 'bg-blue-600 text-white'
                      : 'bg-black/10 dark:bg-white/15',
                ].join(' ')}
              >
                {status === 'done' ? '✓' : status === 'active' ? '•' : ''}
              </span>
              <span>{STEP_LABELS[s]}</span>
            </li>
          );
        })}
      </ol>

      <button
        type="button"
        onClick={onReset}
        className="text-xs underline opacity-60 hover:opacity-100"
      >
        Cancel and start over
      </button>
    </div>
  );
}
