# Multi-stage build for the car360 API + worker. The same image runs as
# either process; docker-compose chooses by overriding CMD.

# ---- builder ----
FROM node:22-bookworm-slim AS builder
RUN corepack enable
WORKDIR /repo

# Copy workspace manifests first for better layer caching.
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml ./
COPY tsconfig.base.json ./
COPY apps/api/package.json ./apps/api/

# Install all deps (including dev) for the build.
RUN --mount=type=cache,id=pnpm,target=/root/.local/share/pnpm/store \
    pnpm install --filter @car360/api --frozen-lockfile=false --prod=false

# Now bring in source and build.
COPY apps/api ./apps/api
WORKDIR /repo/apps/api
RUN pnpm tsx scripts/generate-samples.ts || true
RUN pnpm build

# ---- runtime ----
# Preserve the workspace directory layout (/repo/...) so pnpm's relative
# symlinks under apps/api/node_modules continue to resolve. The runtime
# WORKDIR is /repo/apps/api; CMD runs from there.
FROM node:22-bookworm-slim AS runtime
RUN corepack enable && apt-get update && \
    apt-get install -y --no-install-recommends ffmpeg ca-certificates && \
    rm -rf /var/lib/apt/lists/*

WORKDIR /repo
COPY --from=builder /repo/node_modules ./node_modules
COPY --from=builder /repo/package.json /repo/pnpm-workspace.yaml ./

WORKDIR /repo/apps/api
COPY --from=builder /repo/apps/api/node_modules ./node_modules
COPY --from=builder /repo/apps/api/dist ./dist
COPY --from=builder /repo/apps/api/assets ./assets
COPY --from=builder /repo/apps/api/package.json ./package.json

ENV NODE_ENV=production
ENV DATA_DIR=/data
ENV SQLITE_PATH=/data/jobs.db
RUN mkdir -p /data/uploads /data/outputs

EXPOSE 3001

# Default: API server. Worker container overrides CMD to ["node","dist/worker.js"].
CMD ["node", "dist/server.js"]
