'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useDropzone } from 'react-dropzone';
import { SLOT_LABELS, type PhotoSlot as PhotoSlotKey } from '../lib/api';

const ACCEPT = {
  'image/jpeg': ['.jpg', '.jpeg'],
  'image/png': ['.png'],
  'image/webp': ['.webp'],
  'image/heic': ['.heic'],
  'image/heif': ['.heif'],
};
const MAX_SIZE = 20 * 1024 * 1024;

export interface SlotState {
  file: File;
  width: number | null;
  height: number | null;
  previewUrl: string;
}

export interface PhotoSlotProps {
  slot: PhotoSlotKey;
  state: SlotState | null;
  fieldError?: string | null;
  onChange: (slot: PhotoSlotKey, next: SlotState | null) => void;
  disabled?: boolean;
}

export function PhotoSlot({
  slot,
  state,
  fieldError,
  onChange,
  disabled,
}: PhotoSlotProps) {
  const [decoding, setDecoding] = useState(false);
  const [decodeError, setDecodeError] = useState<string | null>(null);

  const onDrop = useCallback(
    async (accepted: File[]) => {
      const file = accepted[0];
      if (!file) return;
      setDecodeError(null);
      const previewUrl = URL.createObjectURL(file);
      // HEIC won't decode in <img> on most browsers; still upload, but show
      // a "HEIC — preview unavailable" placeholder.
      const isHeic = /\.(heic|heif)$/i.test(file.name);
      if (isHeic) {
        onChange(slot, { file, width: null, height: null, previewUrl });
        return;
      }
      setDecoding(true);
      try {
        const dims = await readImageDims(file);
        onChange(slot, { file, width: dims.width, height: dims.height, previewUrl });
      } catch (err) {
        setDecodeError(err instanceof Error ? err.message : 'Could not read image');
        onChange(slot, { file, width: null, height: null, previewUrl });
      } finally {
        setDecoding(false);
      }
    },
    [onChange, slot],
  );

  const { getRootProps, getInputProps, isDragActive } = useDropzone({
    onDrop,
    accept: ACCEPT,
    maxFiles: 1,
    maxSize: MAX_SIZE,
    disabled,
  });

  // Revoke object URL when replaced or unmounted.
  useEffect(() => {
    return () => {
      if (state?.previewUrl) URL.revokeObjectURL(state.previewUrl);
    };
    // We intentionally only run cleanup on unmount; state changes pass through
    // PhotoDropzone which handles old URL revocation.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const isHeic = state ? /\.(heic|heif)$/i.test(state.file.name) : false;
  const dims = state?.width && state?.height ? `${state.width}×${state.height}` : null;
  const kb = state ? Math.round(state.file.size / 1024) : null;

  const orientationWarning = useMemo(() => {
    if (!state?.width || !state.height) return null;
    return state.height > state.width ? 'Portrait — landscape recommended' : null;
  }, [state]);

  return (
    <div
      className={[
        'group relative flex aspect-[4/3] flex-col overflow-hidden rounded-xl border-2 transition',
        fieldError
          ? 'border-red-500 bg-red-50 dark:bg-red-950/20'
          : isDragActive
            ? 'border-blue-500 bg-blue-50 dark:border-blue-400 dark:bg-blue-950/20'
            : state
              ? 'border-emerald-500/50 bg-white dark:bg-white/5'
              : 'border-dashed border-black/15 bg-white hover:border-black/30 dark:border-white/15 dark:bg-white/5 dark:hover:border-white/30',
        disabled ? 'pointer-events-none opacity-60' : 'cursor-pointer',
      ].join(' ')}
      {...getRootProps()}
    >
      <input {...getInputProps()} />
      {state ? (
        <>
          {isHeic ? (
            <div className="flex flex-1 items-center justify-center bg-black/5 text-xs opacity-60 dark:bg-white/10">
              HEIC — preview unavailable
            </div>
          ) : (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={state.previewUrl}
              alt={SLOT_LABELS[slot]}
              className="h-full w-full flex-1 object-cover"
            />
          )}
          <div className="flex items-baseline justify-between gap-2 border-t border-black/5 px-3 py-2 text-[11px] dark:border-white/10">
            <span className="font-medium">{SLOT_LABELS[slot]}</span>
            <span className="opacity-60">
              {dims ? `${dims} • ` : ''}
              {kb}KB
            </span>
          </div>
          {orientationWarning && (
            <p className="absolute left-2 right-2 top-2 rounded bg-yellow-500/90 px-2 py-1 text-[10px] font-medium text-black">
              {orientationWarning}
            </p>
          )}
        </>
      ) : (
        <div className="flex flex-1 flex-col items-center justify-center p-4 text-center">
          <span className="text-xs font-semibold uppercase tracking-wide opacity-60">
            {SLOT_LABELS[slot]}
          </span>
          <p className="mt-1 text-sm opacity-80">
            {isDragActive ? 'Drop image here' : 'Drag image or click to select'}
          </p>
          <p className="mt-1 text-[11px] opacity-50">JPG / PNG / WebP / HEIC</p>
        </div>
      )}
      {decoding && (
        <div className="absolute inset-0 grid place-items-center bg-black/30 text-xs text-white">
          Loading…
        </div>
      )}
      {(fieldError || decodeError) && (
        <p className="absolute bottom-1 left-2 right-2 rounded bg-red-600/90 px-2 py-1 text-[11px] text-white">
          {fieldError ?? decodeError}
        </p>
      )}
    </div>
  );
}

function readImageDims(file: File): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      resolve({ width: img.naturalWidth, height: img.naturalHeight });
      URL.revokeObjectURL(url);
    };
    img.onerror = () => {
      reject(new Error('Failed to decode image'));
      URL.revokeObjectURL(url);
    };
    img.src = url;
  });
}
