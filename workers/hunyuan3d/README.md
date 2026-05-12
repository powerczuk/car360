# Hunyuan3D 2.1 worker

Takes the 4 RGBA cutouts from BiRefNet and reconstructs a textured 3D mesh
(`.glb`). This is the most expensive step in the car360 pipeline (~90s on a
4090).

## Model

- Checkpoint: [`Tencent-Hunyuan/Hunyuan3D-2.1`](https://huggingface.co/Tencent-Hunyuan/Hunyuan3D-2.1)
- Two stages: shape generation (DiT flow matching) → texture bake (paint pipeline)
- Source: https://github.com/Tencent/Hunyuan3D-2

### Required view ordering

Hunyuan3D 2.1 multi-view expects canonical views in this order:

| Flag       | View                  |
| ---------- | --------------------- |
| `--front`  | facing the front      |
| `--right`  | facing the right side |
| `--back`   | facing the back       |
| `--left`   | facing the left side  |

The car360 dispatcher uses **corner** photos (FL/FR/RL/RR) and maps them to
the model's canonical views with a ~45° offset compromise. See
`apps/api/src/pipeline/hunyuan.ts` for the exact mapping and rationale.

## VRAM and runtime (RTX 4090)

- **VRAM:** ~14–18 GB (shape) + ~6 GB (paint), peak ~22 GB. Use a 24 GB GPU.
- **Shape stage:** ~60–70 s at 50 sampling steps
- **Texture stage:** ~15–25 s
- **Total:** ~80–95 s end-to-end

## Install

The pip-installable `hy3dgen` package is not on PyPI. Install from source:

```bash
git clone https://github.com/Tencent/Hunyuan3D-2.git
cd Hunyuan3D-2
pip install -r requirements.txt
pip install -e .
# Pre-download the checkpoint:
huggingface-cli download Tencent-Hunyuan/Hunyuan3D-2.1
```

Then install our extras:

```bash
pip install -r requirements.txt
```

## Usage

```bash
python infer.py \
  --front fl.png --right fr.png --back rr.png --left rl.png \
  --output /data/outputs/<jobId>/mesh.glb
```

## Output protocol

| Line                                | Meaning                                       |
| ----------------------------------- | --------------------------------------------- |
| `PROGRESS:recon:<current>/<total>`  | Sampling/baking step (smooth 0..total)        |
| `RESULT:<absolute_path>`            | Path of the written mesh.glb                  |
| `ERROR:<message>`                   | Fatal error; script exits 1                   |

## Known failure modes

- **Dark reflective paint (black, deep blue):** texture often comes out muddy. Mesh geometry is fine.
- **Glass:** modeled as opaque solid. Won't render as glass.
- **Wheels:** small geometric detail can be lost; sometimes hubcap collapses to a disc.
- **Long vehicles (vans, pickups):** aspect ratio handling is brittle; expect occasional length compression.

MVP does not attempt to fix these — see `docs/PIPELINE.md`.
