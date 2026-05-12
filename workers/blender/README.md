# Blender orbit renderer

Loads `mesh.glb`, centers/normalizes the mesh, sets up lighting and camera,
and renders an orbit of N frames to PNG. Runs in headless Blender.

## Requirements

- **Blender 4.3+** (must support `BLENDER_EEVEE_NEXT`)
- A GPU (Eevee Next renders on CUDA/Metal; falls back to CPU if unavailable)

## Usage

```bash
blender --background --python render_orbit.py -- \
  --mesh /data/outputs/<id>/mesh.glb \
  --out  /data/outputs/<id>/frames \
  --frames 60 \
  --width 1920 \
  --height 1080
```

The `--` is required: Blender consumes everything before it; the script reads
arguments after it.

## Output

- `frames/frame_0001.png` … `frames/frame_<N>.png` at 1920×1080
- Total runtime on RTX 4090 with Eevee Next at 32 samples: ~15–25 s for 60 frames

## Output protocol

| Line                                | Meaning                              |
| ----------------------------------- | ------------------------------------ |
| `PROGRESS:render:<frame>/<total>`   | One frame rendered                   |
| `RESULT:<frames_dir>`               | Render complete                      |
| `ERROR:<message>`                   | Fatal error; script exits 1          |

## Mesh assumptions

- The mesh is auto-centered: bbox center → world origin, bbox bottom → z=0
- Orientation is auto-detected by bbox aspect: if X-extent > Y-extent, the mesh is rotated 90° so the car length runs along +Y (matching the default camera framing)
- No assumption about scale; the camera radius is computed from the bbox diagonal

## Lighting

- 3-point area lights (key/fill/rim) with intensities tuned for a neutral hero shot
- Solid white world background
- Simple gray ground plane stands in for a shadow catcher (Eevee Next doesn't fully support `is_shadow_catcher`)
