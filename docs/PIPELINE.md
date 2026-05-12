# The real ML pipeline

This document describes what runs when `STUB_PIPELINE=false` on a GPU host.
The Node worker (`apps/api/src/worker.ts`) calls into the same code paths in
either mode; only the implementation of each step differs.

## Steps

### 1. Validation (~0.5 s)

Done in TypeScript before enqueue. Decodes each upload via `sharp`, verifies
size/dimensions/format, converts HEIC → JPEG, writes a 2048px-longest-side
"processed" copy to `/data/uploads/{jobId}/`.

### 2. Background removal — BiRefNet (~15–20 s)

`workers/birefnet/infer.py` runs the `ZhengPeng7/BiRefNet-massive-2K`
checkpoint on each of the 4 processed JPEGs, producing 4 RGBA PNGs with the
car as the foreground subject.

- VRAM: 5–6 GB FP16
- Per-image: 3–5 s
- All 4 photos run sequentially in one process (model loaded once)

### 3. 3D reconstruction — Hunyuan3D 2.1 (~80–95 s)

`workers/hunyuan3d/infer.py` runs the `Tencent-Hunyuan/Hunyuan3D-2.1`
multi-view pipeline. Two stages:

1. **Shape** (DiT flow matching) — generates a coarse mesh from 4 conditioning images. ~60–70 s at 50 sampling steps.
2. **Texture** (paint pipeline) — bakes a texture onto the mesh. ~15–25 s.

Output: a single `mesh.glb` with embedded texture.

VRAM peak: ~22 GB. Plan on a 24 GB card.

#### View ordering — read this if anything looks wrong

Hunyuan3D 2.1 multi-view expects **canonical orthogonal views**:

| Slot | What it shows |
| --- | --- |
| `--front` | the front of the vehicle |
| `--right` | the right side |
| `--back` | the rear |
| `--left` | the left side |

Our **inputs are corner shots**, not orthogonal views. The mapping in
`apps/api/src/pipeline/hunyuan.ts` is:

```
front = photo_fl   (front-left corner — mostly front)
right = photo_fr   (front-right corner — mostly right)
back  = photo_rr   (rear-right corner — mostly back)
left  = photo_rl   (rear-left corner — mostly left)
```

Each input is ~45° off from the canonical view the model expects. The
reconstruction is still reasonable because Hunyuan3D's prior fills in the
gaps, but a future improvement is to ask the user for true orthogonal
captures or to synthesize an extra "frontal" view via image inpainting
before passing to the model.

### 4. Orbit render — Blender 4.3 Eevee Next (~15–25 s)

`workers/blender/render_orbit.py` runs headless Blender:

1. Imports `mesh.glb`
2. Centers the bounding box at world origin, lifts so bottom = z=0
3. Auto-detects orientation from bbox aspect — longest horizontal axis becomes the car length
4. Sets up 3-point area lights + white world background + gray ground plane (poor man's shadow catcher; Eevee Next doesn't fully support `is_shadow_catcher`)
5. Orbits the camera at `1.4 × bbox_diagonal` distance for 60 frames
6. Writes `frame_0001.png` … `frame_0060.png` at 1920×1080

### 5. Encode — FFmpeg (~3–5 s)

`apps/api/src/pipeline/ffmpeg.ts` runs two passes sequentially:

```bash
# spin.mp4 — H.264, faststart for streaming, yuv420p for browser compat
ffmpeg -y -framerate 30 -i frame_%04d.png \
  -c:v libx264 -preset fast -crf 23 \
  -pix_fmt yuv420p -movflags +faststart spin.mp4

# preview.webp — looping animated WebP for thumbnail use
ffmpeg -y -framerate 30 -i frame_%04d.png \
  -vf "scale=720:-1" -c:v libwebp -lossless 0 \
  -loop 0 -q:v 75 preview.webp
```

The MP4 is what listings embed. The WebP is for inline previews where you
don't want to autoplay a video.

## Total wall-clock on RTX 4090

| Step | Time |
| --- | --- |
| Validation | <1 s |
| BiRefNet (×4) | ~20 s |
| Hunyuan3D | ~90 s |
| Blender (60 frames) | ~20 s |
| FFmpeg | ~5 s |
| **Total** | **~2:15** |

Plus enqueue/dequeue overhead = ~2:30. Stub mode targets a similar feel
(~2:10 elapsed).

## Known failure modes (not addressed in MVP)

| Symptom | Cause | Why we don't fix it |
| --- | --- | --- |
| Carved-into car body on black paint | BiRefNet over-segments low-contrast | Acceptable: Hunyuan3D regenerates the surface |
| Glass treated as opaque solid | Hunyuan3D paints over windows | Real fix is a glass-aware pipeline; out of MVP scope |
| Hubcaps collapse to a flat disc | Insufficient view coverage of small details | Capturing a 5th close-up view of wheels would help |
| Long vehicles look compressed | Hunyuan3D length-prior bias | Manual aspect correction in Blender at render time would fix |
| Strong outdoor shadows in input | BiRefNet keeps the shadow | Pre-processing step (shadow removal) before BiRefNet would help |

If a customer reports any of these and they're business-critical, they
become real backlog items — not MVP scope.

## Swapping models later

The Python scripts are intentionally small and standalone. To swap, say,
BiRefNet for a different cutout model:

1. Keep the stdout protocol (`PROGRESS:bg_removal:N/total`, `RESULT:path`, `ERROR:msg`).
2. Accept the same argv (`--inputs ... --outputs ...`).
3. Same input format (JPEG), same output format (RGBA PNG at source resolution).

The Node dispatcher (`apps/api/src/pipeline/birefnet.ts`) won't need to
change. Same shape for Hunyuan3D / Blender wrappers.

## Model checkpoint URLs

| Model | URL |
| --- | --- |
| BiRefNet-massive-2K | <https://huggingface.co/ZhengPeng7/BiRefNet> |
| Hunyuan3D-2.1 | <https://huggingface.co/Tencent-Hunyuan/Hunyuan3D-2.1> |
| Blender 4.3 portable | <https://download.blender.org/release/Blender4.3/> |

Pre-fetch into `./models/` on the GPU host (volume-mounted at `/models` in
`docker-compose.gpu.yml`) so cold-starts don't have to download.
