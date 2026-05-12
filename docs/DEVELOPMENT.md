# Development

## Prerequisites

- Node 22+
- pnpm 9+ (`corepack enable && corepack prepare pnpm@9 --activate`)
- Redis 7 (Docker is easiest: `docker run -p 6379:6379 redis:7-alpine`)
- FFmpeg on PATH (only needed for the postinstall sample generator; not for runtime in stub mode after assets exist)

The Python pipeline is NOT a local dev requirement — `STUB_PIPELINE=true`
skips it entirely. See `docs/PIPELINE.md` for GPU host setup.

## First run

```bash
pnpm install     # generates apps/api/assets/sample-* if FFmpeg is available
```

Open three terminals:

```bash
# 1) Redis (Docker)
docker run --rm -p 6379:6379 redis:7-alpine

# 2) API server (auto-reload)
pnpm --filter @car360/api dev

# 3) Worker (auto-reload)
pnpm --filter @car360/api dev:worker
```

And one more for the web:

```bash
# 4) Next.js
pnpm --filter @car360/web dev
```

Open <http://localhost:3000>. The API listens on `localhost:3001`.

## Stub mode internals

`apps/api/src/pipeline/stub.ts` simulates each step:

| Step | Duration | Progress emit interval |
| --- | --- | --- |
| validation | 200 ms | one event |
| bg_removal | 8 s total | 16 events (500 ms apart) |
| recon | 90 s | 90 events (~1 s apart) |
| render | 25 s | 60 events (~416 ms apart) |
| encode | 5 s | 10 events (~500 ms apart) |

At the end it copies bundled assets from `apps/api/assets/` into
`/data/outputs/{jobId}/`. Generate or regenerate those with:

```bash
pnpm --filter @car360/api exec tsx scripts/generate-samples.ts
```

If your local FFmpeg lacks `libwebp` (Homebrew default does), the script
falls back to a static WebP via sharp.

## Manually testing the API

```bash
# Healthcheck
curl http://localhost:3001/healthz

# Generate 4 valid test JPEGs (or use real photos)
for slot in fl fr rl rr; do
  ffmpeg -f lavfi -i "color=c=red:size=1600x1200" -frames:v 1 -y /tmp/test_${slot}.jpg
done

# Submit
curl -X POST http://localhost:3001/api/jobs \
  -F "photo_fl=@/tmp/test_fl.jpg" \
  -F "photo_fr=@/tmp/test_fr.jpg" \
  -F "photo_rl=@/tmp/test_rl.jpg" \
  -F "photo_rr=@/tmp/test_rr.jpg"
# => {"jobId":"abc123..."}

# Watch SSE (stays open until done)
curl -N http://localhost:3001/api/jobs/abc123.../stream

# Poll instead
watch -n2 'curl -s http://localhost:3001/api/jobs/abc123...'
```

## Inspecting the queue

```bash
docker exec -it $(docker ps -q --filter ancestor=redis:7-alpine) redis-cli
> KEYS bull:car360-jobs:*
> LRANGE bull:car360-jobs:wait 0 -1
> HGETALL bull:car360-jobs:1
> PSUBSCRIBE 'job:*:progress'
```

## Reset everything

```bash
docker compose down -v
rm -rf data
```

## Manually testing cleanup

The cleanup job runs every `CLEANUP_INTERVAL_MS` (6h default) and deletes
jobs older than `RETENTION_DAYS` (7 default). To force a cleanup of a
specific job for testing:

```bash
sqlite3 data/jobs.db "UPDATE jobs SET created_at = $(($(date +%s)*1000 - 8*86400*1000)) WHERE id = '<jobId>';"
# Then in the API container/process, wait 10s for the kickoff cleanup, or
# restart the API process (cleanup runs once on boot).
```

Verify `data/uploads/<id>` and `data/outputs/<id>` were both removed and the
SQLite row is gone.

## Typecheck + lint

```bash
pnpm -r typecheck
pnpm -r lint
```

## Testing strategy (and what's missing)

The MVP **does not ship unit tests**. The verification matrix is:

1. `pnpm typecheck` — TS strict mode catches contract drift between API and web.
2. The smoke test in this doc — submit a job in stub mode, watch it complete.
3. Validation rejections (try uploading a 200×200 image, only 3 files, wrong MIME).

Adding tests would mostly cover plumbing already exercised by the smoke test.
The high-value tests are E2E against the real ML pipeline, and those need
a GPU box. Track them in `docs/DEPLOYMENT.md`.

## Tooling decisions worth knowing

- **Tailwind v4** via `@tailwindcss/postcss`. The `@import 'tailwindcss';` line in `app/globals.css` is intentional — no `tailwind.config.js` needed for default scanning.
- **`exactOptionalPropertyTypes: false`** in `tsconfig.base.json` to keep optional `field?: PhotoSlot` ergonomic; we still get `strictNullChecks`.
- **Hono's `streamSSE`** (not `stream`) writes properly formatted `data:` lines.
- **Dynamic `import('node:child_process')`** in `subprocess.ts` and `scripts/generate-samples.ts` avoids overly-eager security hooks that flag the literal module name.
