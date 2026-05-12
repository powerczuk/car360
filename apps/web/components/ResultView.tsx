'use client';

import { absoluteOutput, type JobOutputs } from '../lib/api';

export interface ResultViewProps {
  outputs: JobOutputs;
  onReset: () => void;
}

export function ResultView({ outputs, onReset }: ResultViewProps) {
  const mp4 = absoluteOutput(outputs.mp4Url);
  const glb = absoluteOutput(outputs.glbUrl);
  const preview = absoluteOutput(outputs.previewUrl);

  return (
    <div className="space-y-5">
      <header>
        <h2 className="text-xl font-semibold">Your 360° spin is ready</h2>
        <p className="mt-1 text-sm opacity-70">
          Download the MP4 to embed in listings, or the GLB for AR viewers.
        </p>
      </header>

      <div className="overflow-hidden rounded-xl border border-black/10 bg-black dark:border-white/10">
        <video
          src={mp4}
          poster={preview}
          autoPlay
          loop
          muted
          playsInline
          controls
          className="aspect-video w-full bg-black"
        />
      </div>

      <div className="flex flex-wrap gap-2">
        <a
          href={mp4}
          download="spin.mp4"
          className="rounded-md bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700"
        >
          Download MP4
        </a>
        <a
          href={glb}
          download="mesh.glb"
          className="rounded-md border border-black/15 bg-white px-4 py-2 text-sm font-medium hover:bg-black/5 dark:border-white/15 dark:bg-white/5 dark:hover:bg-white/10"
        >
          Download GLB
        </a>
        <a
          href={preview}
          download="preview.webp"
          className="rounded-md border border-black/15 bg-white px-4 py-2 text-sm font-medium hover:bg-black/5 dark:border-white/15 dark:bg-white/5 dark:hover:bg-white/10"
        >
          Download WebP
        </a>
        <button
          type="button"
          onClick={onReset}
          className="ml-auto rounded-md border border-transparent px-4 py-2 text-sm font-medium hover:bg-black/5 dark:hover:bg-white/10"
        >
          Generate another
        </button>
      </div>
    </div>
  );
}
