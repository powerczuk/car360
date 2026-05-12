# Deployment

Production topology: **two hosts** connected over Tailscale.

```
   ┌────────────────────────┐                ┌────────────────────────┐
   │ Hetzner CX22 (€4/mo)   │                │ RunPod RTX 4090 GPU    │
   │ Ubuntu 22.04, 2 CPU,   │  Tailscale     │ Ubuntu 22.04, 1× 4090, │
   │ 4 GB RAM, 40 GB disk   │  (or WG)       │ 24 GB VRAM             │
   │                        │                │                        │
   │ docker compose:        │ <───────────>  │ docker compose -f .gpu │
   │  • redis               │  REDIS_URL     │  • worker (real mode)  │
   │  • api                 │  /data via NFS │                        │
   │  • web (Caddy front)   │  (optional)    │                        │
   └────────────────────────┘                └────────────────────────┘
                  │
                  │ TLS
                  ▼
              car360.example.com
```

Why split:

- The frontend + API + Redis + SQLite easily fit a €4/mo VPS.
- The GPU box is the only expensive piece; we pay for it only when it's
  doing work and detach it during quiet hours.

## Step 1 — Small host (Hetzner CX22)

```bash
# As root on a fresh Ubuntu 22.04
apt update && apt install -y docker.io docker-compose-plugin tailscale caddy
systemctl enable --now docker tailscaled
tailscale up
git clone <repo-url> /opt/car360 && cd /opt/car360
cp .env.example .env
# Edit .env: nothing required for the small host — STUB_PIPELINE=true is fine
# while the GPU worker isn't connected.

docker compose up -d redis api web
```

Add a `Caddyfile`:

```
car360.example.com {
  encode gzip
  reverse_proxy /api/* localhost:3001
  reverse_proxy /outputs/* localhost:3001
  reverse_proxy localhost:3000
}
```

```bash
caddy reload --config /etc/caddy/Caddyfile
```

DNS: A record `car360.example.com → <CX22 IP>`. Caddy auto-issues TLS.

## Step 2 — GPU host (RunPod 4090)

Pick a community-cloud RTX 4090 spot (~$0.34/hr) or a stable on-demand
(~$0.69/hr). Expose SSH and the GPU.

```bash
# As root on the pod
apt update && apt install -y docker.io docker-compose-plugin tailscale nvidia-container-toolkit
systemctl enable --now docker tailscaled
tailscale up
nvidia-ctk runtime configure --runtime=docker && systemctl restart docker

git clone <repo-url> /opt/car360 && cd /opt/car360

# Pre-download model weights into ./models (one-time, ~5-15 GB):
docker run --rm -v $PWD/models:/models -e HF_HOME=/models \
  python:3.11-slim bash -c "\
    pip install huggingface_hub && \
    huggingface-cli download ZhengPeng7/BiRefNet --local-dir /models/birefnet && \
    huggingface-cli download Tencent-Hunyuan/Hunyuan3D-2.1 --local-dir /models/hunyuan3d \
  "

# Point worker at the small host's Redis over Tailscale:
export REDIS_URL=redis://<cx22-tailscale-name>:6379

docker compose -f docker-compose.yml -f docker-compose.gpu.yml up -d worker
```

The small host's Redis is bound to its Tailscale IP only — don't expose
6379 publicly.

## Step 3 — Stub → real cutover

Once the GPU worker is up and connected:

```bash
# On the small host:
docker compose stop worker            # stop the stub worker
# Optionally remove the stub worker service from compose to avoid race on
# next pull, OR set STUB_PIPELINE=false on the small host's worker too and
# let it idle (jobs will only pop on the GPU worker because it's the only
# one with concurrency available).
```

If you want belt-and-suspenders, keep the GPU worker as the **only**
worker, and remove `worker:` from `docker-compose.yml` once the GPU host is
the source of truth.

## Backups

The only persistent state is:

- `/data/jobs.db` (small, <100 MB even at 10k jobs)
- `/data/outputs/*` (videos, ~30 MB per job)

Daily snapshot with `rsync` to a backup host is fine:

```bash
# In /etc/cron.daily/car360-backup
rsync -a --delete /opt/car360/data/ user@backup-host:/backups/car360/$(date +\%Y-\%m-\%d)/
```

Or use Hetzner snapshots on the volume.

## Cost estimate

| Item | $/month |
| --- | --- |
| Hetzner CX22 (2 vCPU, 4 GB) | €4 |
| Domain | €10/year ≈ €1 |
| RunPod RTX 4090 community spot, 24/7 | ~$245 |
| **Total 24/7** | **~$250** |

To cut cost dramatically: only spin up the GPU worker on demand. With
~3 min/job and a 30-second cold start, the small host can accept uploads
into Redis, then start the GPU box, run the queue, and stop the GPU box —
saving 80%+ on a low-volume tenant.

## Failure handling

- **GPU host crashes mid-job:** BullMQ moves the job to failed after the
  lock duration (60s). The API surfaces it to the user with a "Try again"
  button. Re-submitting creates a new job; failed jobs are not auto-retried
  (real ML failures are usually input-quality issues that retries won't fix).
- **Redis crash:** BullMQ has at-least-once delivery; in-flight jobs may
  run again on the new Redis. The worker is idempotent re: outputs (writes
  to `/data/outputs/{jobId}/spin.mp4`, same path on rerun).
- **/data full:** cleanup will reclaim space on its 6h tick. To recover
  immediately, find oldest jobs in SQLite and `rm -rf` their dirs.
