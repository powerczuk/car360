'use client';

/**
 * useJobStream — subscribes to SSE for job progress. Falls back to polling
 * GET /api/jobs/:id every 2 seconds if EventSource fails or the connection
 * stays in an error state for >5s.
 *
 * Returns { event, snapshot, transport, error } reflecting the latest state.
 */
import { useEffect, useRef, useState } from 'react';
import {
  API_URL,
  getJob,
  type JobEvent,
  type JobRecord,
  type PipelineStep,
} from './api';

export type Transport = 'sse' | 'polling' | 'idle';

export interface StreamState {
  event: JobEvent | null;
  snapshot: JobRecord | null;
  transport: Transport;
  error: string | null;
  terminal: boolean;
}

function eventTerminal(e: JobEvent | null): boolean {
  return !!e && (e.step === 'done' || e.step === 'failed');
}

function snapshotTerminal(s: JobRecord | null): boolean {
  return !!s && (s.status === 'done' || s.status === 'failed');
}

function snapshotToEvent(s: JobRecord): JobEvent | null {
  if (s.status === 'done' && s.outputs) {
    return { step: 'done', overallPercent: 100, outputs: s.outputs };
  }
  if (s.status === 'failed') {
    return {
      step: 'failed',
      error: s.error ?? 'Unknown error',
      failedAt: (s.currentStep as PipelineStep) ?? 'queued',
    };
  }
  if (s.currentStep && s.currentStep !== 'queued' && s.currentStep !== 'done' && s.currentStep !== 'failed') {
    return {
      step: s.currentStep,
      percent: s.progress,
      overallPercent: s.progress,
    };
  }
  return null;
}

export function useJobStream(jobId: string | null): StreamState {
  const [state, setState] = useState<StreamState>({
    event: null,
    snapshot: null,
    transport: 'idle',
    error: null,
    terminal: false,
  });

  // Use a ref to escape React 18 strict-mode double-mount cleanups losing state.
  const lastEventRef = useRef<JobEvent | null>(null);

  useEffect(() => {
    if (!jobId) {
      setState({ event: null, snapshot: null, transport: 'idle', error: null, terminal: false });
      return;
    }

    let cancelled = false;
    let es: EventSource | null = null;
    let pollTimer: ReturnType<typeof setInterval> | null = null;
    let sseErrorAt: number | null = null;
    let watchdog: ReturnType<typeof setInterval> | null = null;

    const apply = (partial: Partial<StreamState>) => {
      if (cancelled) return;
      setState((prev) => {
        const next = { ...prev, ...partial };
        next.terminal =
          next.terminal || eventTerminal(next.event) || snapshotTerminal(next.snapshot);
        return next;
      });
    };

    const startPolling = (reason: string) => {
      if (pollTimer) return;
      apply({ transport: 'polling', error: reason });
      es?.close();
      es = null;
      const tick = async () => {
        try {
          const snap = await getJob(jobId);
          if (cancelled) return;
          const evt = snapshotToEvent(snap);
          if (evt) lastEventRef.current = evt;
          apply({
            snapshot: snap,
            event: evt ?? lastEventRef.current,
            error: null,
          });
          if (snapshotTerminal(snap)) {
            if (pollTimer) clearInterval(pollTimer);
            pollTimer = null;
          }
        } catch (err) {
          apply({ error: err instanceof Error ? err.message : String(err) });
        }
      };
      void tick();
      pollTimer = setInterval(tick, 2000);
    };

    const startSse = () => {
      try {
        es = new EventSource(`${API_URL}/api/jobs/${jobId}/stream`);
      } catch (err) {
        startPolling(err instanceof Error ? err.message : 'SSE unavailable');
        return;
      }

      apply({ transport: 'sse', error: null });

      es.addEventListener('snapshot', (ev: MessageEvent) => {
        try {
          const snap = JSON.parse(ev.data) as JobRecord;
          const evt = snapshotToEvent(snap);
          if (evt) lastEventRef.current = evt;
          apply({ snapshot: snap, event: evt ?? lastEventRef.current });
        } catch {
          // ignore parse failure
        }
      });

      es.addEventListener('progress', (ev: MessageEvent) => {
        try {
          const e = JSON.parse(ev.data) as JobEvent;
          lastEventRef.current = e;
          apply({ event: e });
          if (eventTerminal(e)) {
            es?.close();
            es = null;
            // refetch final snapshot once for outputs to land in state too
            void getJob(jobId).then((snap) => apply({ snapshot: snap })).catch(() => undefined);
          }
        } catch {
          // ignore
        }
      });

      es.onerror = () => {
        if (sseErrorAt === null) sseErrorAt = Date.now();
        // If terminal, ignore errors triggered by server-side close.
        if (lastEventRef.current && eventTerminal(lastEventRef.current)) return;
        // If errors persist beyond 5s, switch to polling.
        if (sseErrorAt && Date.now() - sseErrorAt > 5000) {
          startPolling('SSE connection failed; falling back to polling');
        }
      };

      es.onopen = () => {
        sseErrorAt = null;
      };

      // Watchdog: if SSE never opens within 4s, also fall back.
      watchdog = setInterval(() => {
        if (es && es.readyState === EventSource.CONNECTING && sseErrorAt === null) {
          sseErrorAt = Date.now();
        }
        if (sseErrorAt && Date.now() - sseErrorAt > 5000) {
          startPolling('SSE timeout');
          if (watchdog) clearInterval(watchdog);
          watchdog = null;
        }
      }, 1000);
    };

    // Try SSE first.
    if (typeof EventSource === 'undefined') {
      startPolling('EventSource not supported');
    } else {
      startSse();
    }

    return () => {
      cancelled = true;
      es?.close();
      if (pollTimer) clearInterval(pollTimer);
      if (watchdog) clearInterval(watchdog);
    };
  }, [jobId]);

  return state;
}
