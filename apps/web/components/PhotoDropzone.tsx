'use client';

import { useCallback } from 'react';
import { PHOTO_SLOTS, type PhotoSlot as PhotoSlotKey } from '../lib/api';
import { PhotoSlot, type SlotState } from './PhotoSlot';

export interface PhotoDropzoneProps {
  slots: Record<PhotoSlotKey, SlotState | null>;
  fieldError?: { field: PhotoSlotKey; message: string } | null;
  disabled?: boolean;
  onChange: (next: Record<PhotoSlotKey, SlotState | null>) => void;
}

export function PhotoDropzone({
  slots,
  fieldError,
  disabled,
  onChange,
}: PhotoDropzoneProps) {
  const handleSlot = useCallback(
    (slot: PhotoSlotKey, next: SlotState | null) => {
      const prev = slots[slot];
      if (prev && prev.previewUrl && prev.previewUrl !== next?.previewUrl) {
        URL.revokeObjectURL(prev.previewUrl);
      }
      onChange({ ...slots, [slot]: next });
    },
    [onChange, slots],
  );

  return (
    <div className="grid grid-cols-2 gap-3 sm:gap-4">
      {PHOTO_SLOTS.map((slot) => (
        <PhotoSlot
          key={slot}
          slot={slot}
          state={slots[slot]}
          disabled={disabled}
          fieldError={fieldError?.field === slot ? fieldError.message : null}
          onChange={handleSlot}
        />
      ))}
    </div>
  );
}
