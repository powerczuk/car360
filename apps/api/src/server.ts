/**
 * Hono HTTP server. Endpoints:
 *   POST /api/jobs              multipart upload, returns { jobId }
 *   GET  /api/jobs/:id          job state JSON
 *   GET  /api/jobs/:id/stream   SSE stream of progress events
 *   GET  /outputs/:id/<file>    static serving for spin.mp4, mesh.glb, preview.webp
 *   GET  /healthz               liveness probe
 */
import { serve } from '@hono/node-server';
import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { streamSSE } from 'hono/streaming';
import { createReadStream, statSync } from 'node:fs';
import { join, basename } from 'node:path';
import { Readable } from 'node:stream';
import { nanoid } from 'nanoid';
import { config } from './config.js';
import { logger } from './logger.js';
import { jobsDb } from './db.js';
import { enqueueJob } from './queue.js';
import { createSubscriber } from './redis.js';
import { channelFor } from './progress.js';
import { startCleanupLoop } from './cleanup.js';
import { OUTPUTS_DIR } from './paths.js';
import {
  ValidationError,
  ensureAllSlots,
  validateAndSavePhoto,
  type UploadInput,
} from './validation.js';
import { PHOTO_SLOTS, type PhotoSlot } from './types.js';

const app = new Hono();

app.use('*', cors({ origin: '*' }));

app.get('/healthz', (c) => c.json({ ok: true }));

app.post('/api/jobs', async (c) => {
  let form: FormData;
  try {
    form = await c.req.formData();
  } catch (err) {
    logger.warn({ err }, 'multipart parse failed');
    return c.json({ error: 'Invalid multipart body' }, 400);
  }

  const provided = new Set<string>();
  for (const key of form.keys()) provided.add(key);
  try {
    ensureAllSlots(provided);
  } catch (err) {
    if (err instanceof ValidationError) {
      return c.json({ error: err.message, field: err.field }, 400);
    }
    throw err;
  }

  const jobId = nanoid(12);
  try {
    for (const slot of PHOTO_SLOTS) {
      const file = form.get(slot);
      if (!(file instanceof File)) {
        return c.json({ error: `Missing photo "${slot}"`, field: slot }, 400);
      }
      const buffer = Buffer.from(await file.arrayBuffer());
      const input: UploadInput = {
        slot: slot as PhotoSlot,
        filename: file.name || `${slot}.bin`,
        mime: file.type || 'application/octet-stream',
        buffer,
      };
      await validateAndSavePhoto(jobId, input);
    }
  } catch (err) {
    if (err instanceof ValidationError) {
      logger.info({ field: err.field, msg: err.message }, 'upload rejected');
      return c.json({ error: err.message, field: err.field }, 400);
    }
    logger.error({ err }, 'upload failure');
    return c.json({ error: 'Upload failed' }, 500);
  }

  jobsDb.create(jobId);
  try {
    await enqueueJob(jobId);
  } catch (err) {
    logger.error({ err, jobId }, 'enqueue failed');
    jobsDb.setError(jobId, 'Failed to enqueue', 'queued');
    return c.json({ error: 'Failed to enqueue job' }, 500);
  }
  return c.json({ jobId }, 201);
});

app.get('/api/jobs/:id', (c) => {
  const id = c.req.param('id');
  const record = jobsDb.get(id);
  if (!record) return c.json({ error: 'Not found' }, 404);
  return c.json(record);
});

app.get('/api/jobs/:id/stream', (c) => {
  const id = c.req.param('id');
  const initial = jobsDb.get(id);
  if (!initial) return c.json({ error: 'Not found' }, 404);

  c.header('Content-Type', 'text/event-stream');
  c.header('Cache-Control', 'no-cache');
  c.header('Connection', 'keep-alive');
  c.header('X-Accel-Buffering', 'no');

  return streamSSE(c, async (s) => {
    const subscriber = createSubscriber();
    const channel = channelFor(id);

    // Initial snapshot so reconnects don't miss state.
    await s.writeSSE({
      event: 'snapshot',
      data: JSON.stringify(initial),
    });

    if (initial.status === 'done' || initial.status === 'failed') {
      await subscriber.quit();
      return;
    }

    const closed = new Promise<void>((resolve) => {
      s.onAbort(() => resolve());
    });

    await subscriber.subscribe(channel);
    subscriber.on('message', (_chan, message) => {
      void s
        .writeSSE({ event: 'progress', data: message })
        .catch(() => undefined);
      try {
        const parsed = JSON.parse(message) as { step?: string };
        if (parsed.step === 'done' || parsed.step === 'failed') {
          void subscriber.unsubscribe(channel).catch(() => undefined);
          void subscriber.quit().catch(() => undefined);
        }
      } catch {
        // swallow — message wasn't JSON
      }
    });

    // Keep-alive ping every 15s so proxies don't reap idle SSE.
    const keepalive = setInterval(() => {
      void s.writeSSE({ event: 'ping', data: '' }).catch(() => undefined);
    }, 15_000);

    await closed;
    clearInterval(keepalive);
    await subscriber.quit().catch(() => undefined);
  });
});

const OUTPUT_FILES = new Map<string, string>([
  ['spin.mp4', 'video/mp4'],
  ['mesh.glb', 'model/gltf-binary'],
  ['preview.webp', 'image/webp'],
]);

app.get('/outputs/:id/:file', (c) => {
  const id = c.req.param('id');
  const file = c.req.param('file');
  const mime = OUTPUT_FILES.get(file);
  if (!mime) return c.notFound();
  if (!/^[A-Za-z0-9_-]{6,32}$/.test(id)) return c.notFound();

  const path = join(OUTPUTS_DIR, id, basename(file));
  try {
    const stats = statSync(path);
    if (!stats.isFile()) return c.notFound();
    c.header('Content-Type', mime);
    c.header('Content-Length', String(stats.size));
    c.header('Cache-Control', 'public, max-age=604800, immutable');
    const nodeStream = createReadStream(path);
    return c.body(Readable.toWeb(nodeStream) as ReadableStream);
  } catch {
    return c.notFound();
  }
});

const port = config.PORT;
serve({ fetch: app.fetch, port }, (info) => {
  logger.info({ port: info.port }, 'api server listening');
});

startCleanupLoop();
