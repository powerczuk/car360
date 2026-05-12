# Car 360°

Generate a spinning 360° MP4 of a used car from 4 corner photos. Single-page
web app, no auth, no accounts — drop 4 photos, wait ~3 minutes, get back a
ready-to-embed MP4 plus a `.glb` mesh.

Built for Polish/EU used-car dealers. Real pipeline runs BiRefNet → Hunyuan3D
2.1 → Blender Eevee Next → FFmpeg on an RTX 4090. A stub pipeline simulates
the same timings so you can develop the entire stack without a GPU.

## Quickstart

Requires Docker.

```bash
git clone <this repo> car360 && cd car360
docker compose up --build
# Wait for "api server listening" + "worker starting"; then open:
open http://localhost:3000
```

Drop 4 photos labeled FL/FR/RL/RR, click **Generate 360°**, watch progress
advance through 5 stages, and download the resulting `spin.mp4` + `mesh.glb`.

In stub mode, end-to-end takes about 2 minutes and returns a bundled
placeholder MP4 + a simple cube GLB. The frontend, API, queue, SSE, polling
fallback, and result rendering are all real.

## Local dev without Docker

```bash
pnpm install
# Terminal 1: redis (any Redis 7 will do)
redis-server --port 6379
# Terminal 2: API server
pnpm --filter @car360/api dev
# Terminal 3: Worker
pnpm --filter @car360/api dev:worker
# Terminal 4: Next.js
pnpm --filter @car360/web dev
```

Then open <http://localhost:3000>. See `docs/DEVELOPMENT.md` for details.

## Repo layout

```
apps/web/    Next.js 15 single-page UI
apps/api/    Hono API + BullMQ worker (TypeScript)
workers/     Python/Blender scripts for the real ML pipeline (not run locally)
docs/        Architecture, deployment, pipeline, API reference
```

## Docs

| Doc | What |
| --- | --- |
| [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) | Component diagram, sequence diagram, key design choices |
| [`docs/DEVELOPMENT.md`](docs/DEVELOPMENT.md) | Local setup, stub mode internals, debugging Redis/SSE |
| [`docs/API.md`](docs/API.md) | All HTTP endpoints + SSE event format |
| [`docs/PIPELINE.md`](docs/PIPELINE.md) | Model checkpoints, VRAM, view ordering, failure modes |
| [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md) | Two-host topology (Hetzner + RunPod over Tailscale) |

## Stub vs. real pipeline

| Mode | What runs | When |
| --- | --- | --- |
| **Stub** (`STUB_PIPELINE=true`, the default) | Node-only simulation with realistic timings; bundled sample MP4 returned | Local dev, smoke tests, CI |
| **Real** (`STUB_PIPELINE=false`) | Node dispatcher spawns Python (BiRefNet, Hunyuan3D), Blender, FFmpeg as subprocesses | GPU box only |

Switch by setting `STUB_PIPELINE=false` and pointing the script env vars at
your workers checkout — see `docker-compose.gpu.yml`.

## Status

MVP. No auth, no accounts, no billing. Outputs are kept for 7 days then
auto-cleaned. SQLite for job metadata, Redis for queue + pub/sub.
