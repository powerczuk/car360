# Architecture

## Components

```
                          ┌──────────────┐
                          │  Browser     │
                          │  Next.js UI  │
                          └──────┬───────┘
                                 │ POST /api/jobs        (multipart, 4 files)
                                 │ GET  /api/jobs/:id    (poll fallback)
                                 │ GET  /api/jobs/:id/stream (SSE)
                                 │ GET  /outputs/:id/*   (static)
                                 ▼
                          ┌──────────────┐
                          │  Hono API    │
                          │  (Node 22)   │
                          └──┬────────┬──┘
              enqueue (BullMQ)│        │ pub/sub (ioredis)
                              ▼        ▼
                          ┌──────────────┐
                          │   Redis 7    │
                          └──┬────────▲──┘
                  pop job    │        │ progress events
                             ▼        │
                       ┌──────────────┴───┐
                       │ Node worker      │
                       │ (BullMQ Worker)  │
                       │                  │
                       │ ┌──────────────┐ │  spawn (stub mode = no spawn)
                       │ │ stub OR real │◀┼────────────────────────────────┐
                       │ └──────────────┘ │                                │
                       └────────┬─────────┘                                │
                                │ writes outputs to                        │
                                ▼                                          │
                       /data/outputs/{jobId}/                              ▼
                                                          ┌──────────────────────┐
                                                          │ Python / Blender /   │
                                                          │ FFmpeg (real only)   │
                                                          └──────────────────────┘
```

Two processes, one image: the **API server** (`node dist/server.js`) and the
**worker** (`node dist/worker.js`). They share Redis, SQLite, and the
`/data` volume.

## Sequence: upload → MP4

```mermaid
sequenceDiagram
  autonumber
  participant U as Browser
  participant W as Next.js
  participant A as API (Hono)
  participant Q as Redis (queue+pubsub)
  participant Wk as Worker
  participant FS as /data

  U->>W: drops 4 photos, clicks Generate
  W->>A: POST /api/jobs (multipart)
  A->>FS: write uploads/{id}/*.jpg
  A->>A: validate (sharp), insert SQLite row
  A->>Q: enqueue {jobId}
  A-->>W: 201 {jobId}
  W->>A: GET /api/jobs/{id}/stream (SSE)
  A->>Q: SUBSCRIBE job:{id}:progress
  Wk->>Q: BRPOP queue
  Wk->>Wk: runPipeline (stub or real)
  loop progress
    Wk->>Q: PUBLISH job:{id}:progress (event)
    A->>W: SSE forward (event)
  end
  Wk->>FS: write outputs/{id}/spin.mp4 + mesh.glb + preview.webp
  Wk->>Q: PUBLISH done event
  A->>W: SSE final done event
  W->>U: render <video> + download buttons
```

## Key design choices

### Node dispatcher + Python subprocesses (vs. pure Python worker)

The HTTP API, queue management, SSE, and orchestration are all in TypeScript
because:

1. **One language for the application layer.** The frontend is TS; sharing
   types is trivial.
2. **Strong ergonomics for streaming + concurrency.** Hono/SSE in TS are
   pleasant; a Python equivalent would be Starlette + sse-starlette + Celery.
3. **The ML stack only knows Python.** So we keep Python in tightly-scoped
   inference scripts and call them as subprocesses, parsing stdout for
   progress.

The tradeoff: 4 subprocess boundaries per job. They run once per job (~3
min total), so the overhead is negligible.

### BullMQ on Redis (vs. raw Redis lists or in-process queue)

- One GPU host → one worker → effectively serial. BullMQ still gives us:
  retries, dead-letter handling, job IDs, easy concurrency dial later.
- Pub/sub is reused for progress events, so we already need Redis.

### SQLite (vs. Postgres)

Job metadata is a single table, single writer, tiny rows, low rate. SQLite
in WAL mode handles this comfortably. Backups are `cp jobs.db`.

### Stub pipeline as a first-class mode

Engineering velocity matters more than VRAM. We can iterate on the entire UX
+ API + queue + SSE flow locally without RunPod credits, and integrate the
real ML only once the surrounding code is correct.

## Intentionally out of scope (MVP)

- Auth, accounts, billing
- Multi-tenant isolation
- HDR backgrounds, brand overlays, custom orbit paths
- Glass and wheel hubcap correction (failure modes documented in
  `docs/PIPELINE.md`)
- Horizontal scaling of the worker tier
- Postgres / object storage / CDN — all `/data` is local-disk on the API host
