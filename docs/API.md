# API reference

Base URL: `http://localhost:3001` (dev) — configurable via `PORT` and
`NEXT_PUBLIC_API_URL` for the web app.

All endpoints return JSON unless noted. CORS is `*` (suitable for MVP).

## `GET /healthz`

Liveness probe.

```http
200 OK
{"ok": true}
```

## `POST /api/jobs`

Submit a new generation job.

### Request

- Content-Type: `multipart/form-data`
- **Exactly 4 file fields**, named `photo_fl`, `photo_fr`, `photo_rl`, `photo_rr` (front-left, front-right, rear-left, rear-right corners).
- Each file: JPEG / PNG / WebP / HEIC. Min 1 KB, max 20 MB raw. After decode: longest side ≥ 1024 px, shorter side ≥ 768 px, both sides ≤ 8000 px.
- HEIC files are converted to JPEG server-side.

### Responses

```http
201 Created
{"jobId": "kxGTPLABbEtB"}
```

```http
400 Bad Request
{"error": "Missing photo \"photo_rl\"", "field": "photo_rl"}
{"error": "Image too small (200×200); need ≥1024×768", "field": "photo_fl"}
{"error": "Unsupported file type \"application/pdf\"", "field": "photo_fr"}
```

### Example

```bash
curl -X POST http://localhost:3001/api/jobs \
  -F "photo_fl=@./fl.jpg" \
  -F "photo_fr=@./fr.jpg" \
  -F "photo_rl=@./rl.jpg" \
  -F "photo_rr=@./rr.jpg"
```

## `GET /api/jobs/:id`

Read a job's current state. Used both for one-off lookups and as the SSE
polling fallback (every 2s on the client).

### Response

```json
{
  "id": "kxGTPLABbEtB",
  "status": "processing",
  "currentStep": "recon",
  "progress": 47,
  "error": null,
  "createdAt": 1778453760634,
  "updatedAt": 1778453780214,
  "outputs": null
}
```

When `status === "done"`:

```json
{
  "id": "kxGTPLABbEtB",
  "status": "done",
  "currentStep": "done",
  "progress": 100,
  "error": null,
  "createdAt": 1778453760634,
  "updatedAt": 1778453889182,
  "outputs": {
    "mp4Url": "/outputs/kxGTPLABbEtB/spin.mp4",
    "glbUrl": "/outputs/kxGTPLABbEtB/mesh.glb",
    "previewUrl": "/outputs/kxGTPLABbEtB/preview.webp"
  }
}
```

When `status === "failed"`:

```json
{
  "id": "kxGTPLABbEtB",
  "status": "failed",
  "currentStep": "recon",
  "progress": 30,
  "error": "shape generation failed: CUDA OOM",
  "createdAt": 1778453760634,
  "updatedAt": 1778453880123,
  "outputs": null
}
```

| `currentStep` value | Meaning |
| --- | --- |
| `queued` | accepted, waiting for worker |
| `validation` | inputs being verified |
| `bg_removal` | BiRefNet running |
| `recon` | Hunyuan3D running |
| `render` | Blender orbit render |
| `encode` | FFmpeg encode |
| `done` | finished, outputs ready |
| `failed` | aborted with error |

## `GET /api/jobs/:id/stream`

Server-Sent Events stream of progress. Sends an initial `snapshot` event with
the current job state, then `progress` events as they happen, then closes
when the job reaches a terminal state.

### Response

```http
200 OK
Content-Type: text/event-stream
Cache-Control: no-cache
Connection: keep-alive

event: snapshot
data: {"id":"...","status":"processing","currentStep":"recon",...}

event: progress
data: {"step":"recon","percent":47,"overallPercent":43,"message":"Reconstructing 3D model (47%)"}

event: progress
data: {"step":"recon","percent":48,"overallPercent":44,"message":"Reconstructing 3D model (48%)"}

event: ping
data:

event: progress
data: {"step":"done","overallPercent":100,"outputs":{"mp4Url":"...","glbUrl":"...","previewUrl":"..."}}
```

### Event payload schema

`progress` for in-flight work (`step ∈ { validation, bg_removal, recon, render, encode }`):

```ts
{
  step: ProgressStep;
  percent: number;          // 0-100 within this step
  overallPercent: number;   // 0-100 overall
  message?: string;
  image?: number;           // bg_removal only: which of 4
  frame?: number;           // render only
  totalFrames?: number;     // render only
}
```

Terminal `done`:

```ts
{
  step: 'done';
  overallPercent: 100;
  outputs: { mp4Url: string; glbUrl: string; previewUrl: string };
}
```

Terminal `failed`:

```ts
{
  step: 'failed';
  error: string;
  failedAt: PipelineStep;
}
```

### Overall progress weighting

```
validation 0–3%
bg_removal 3–10%
recon      10–80%
render     80–95%
encode     95–100%
```

### Reconnect behaviour

- Reconnect with `EventSource` is safe — the API sends a fresh `snapshot`
  event on every connect.
- Clients should fall back to polling `GET /api/jobs/:id` every 2 s if the
  SSE connection fails for >5 s (the bundled web client does this).
- Keep-alive `event: ping` is emitted every 15 s so reverse proxies don't
  drop idle streams.

## `GET /outputs/:id/<file>`

Static delivery of generated artifacts.

| Path | Content-Type |
| --- | --- |
| `/outputs/:id/spin.mp4` | `video/mp4` |
| `/outputs/:id/mesh.glb` | `model/gltf-binary` |
| `/outputs/:id/preview.webp` | `image/webp` |

Returns `404` if the file hasn't been produced yet or the job ID is malformed.
Caches for 7 days (`Cache-Control: public, max-age=604800, immutable`).

## Error codes

| Code | Cause |
| --- | --- |
| 400 | Validation rejected the upload (missing slot, bad type, wrong dimensions) |
| 404 | Unknown job ID, or output not yet generated |
| 500 | Internal failure (worker crash, FS error, Redis down) |

There are no auth-related codes — this MVP has no auth.
