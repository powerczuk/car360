# BiRefNet background removal worker

Cuts the car out of each corner photo and writes RGBA PNGs. Called by the
car360 Node dispatcher as a subprocess.

## Model

- Checkpoint: [`ZhengPeng7/BiRefNet-massive-2K`](https://huggingface.co/ZhengPeng7/BiRefNet)
- Resolution: 1024×1024 input, mask resized back to source dimensions
- Loaded via `transformers.AutoModelForImageSegmentation` with `trust_remote_code=True`

## VRAM and runtime (RTX 4090)

- **VRAM:** ~5–6 GB (FP16)
- **Per-image runtime:** ~3–5 s including I/O
- **4-image batch:** ~15–20 s total

## Install

```bash
python -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
# First run will pull the model from HuggingFace (~900 MB).
```

## Usage

```bash
python infer.py \
  --inputs photo_fl.jpg photo_fr.jpg photo_rl.jpg photo_rr.jpg \
  --outputs out/fl.png out/fr.png out/rl.png out/rr.png
```

## Output protocol

Each line printed to stdout is parsed by the Node dispatcher:

| Line                                       | Meaning                                     |
| ------------------------------------------ | ------------------------------------------- |
| `PROGRESS:bg_removal:<current>/<total>`    | One image finished (1-indexed)              |
| `RESULT:<absolute_path>`                   | One file written successfully               |
| `ERROR:<message>`                          | Fatal error; script exits 1 after printing  |

## Failure modes

- **Dark reflective paint (black, deep blue):** model may carve into the car body. Mask is acceptable for our use because downstream Hunyuan3D regenerates the surface.
- **Glass with strong reflections:** can be classified as background. Acceptable.
- **Out-of-frame wheels:** if a wheel is cut off in the input, output mask will follow.
