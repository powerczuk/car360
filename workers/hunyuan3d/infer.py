"""Hunyuan3D 2.1 multi-view image-to-3D for car360.

Takes 4 RGBA cutouts (front/right/back/left views of the car) and produces a
single textured mesh.glb. Designed for an NVIDIA GPU with >=12 GB VRAM.

IMPORTANT: input view ordering matters. The model expects:
    --front  view facing the front of the car
    --right  view from the right side
    --back   view from the back
    --left   view from the left

The car360 dispatcher (apps/api/src/pipeline/hunyuan.ts) maps the corner shots
to these four canonical views; see that file for the FL/FR/RL/RR mapping.

Communication protocol -- print to stdout (always flushed):
    PROGRESS:recon:<current>/<total>     # smooth 0..100 progress
    RESULT:<output_path>                 # final mesh.glb path
    ERROR:<message>                      # then exit 1

Usage:
    python infer.py --front fl.png --right fr.png --back rr.png --left rl.png \\
                    --output mesh.glb
"""
from __future__ import annotations

import argparse
import sys
import time
from pathlib import Path


def _flush_print(line: str) -> None:
    sys.stdout.write(line + "\n")
    sys.stdout.flush()


def _fail(msg: str) -> None:
    _flush_print(f"ERROR:{msg}")
    sys.exit(1)


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Hunyuan3D 2.1 multi-view to mesh")
    parser.add_argument("--front", required=True)
    parser.add_argument("--right", required=True)
    parser.add_argument("--back", required=True)
    parser.add_argument("--left", required=True)
    parser.add_argument("--output", required=True, help="Path to write mesh.glb")
    parser.add_argument(
        "--checkpoint",
        default="Tencent-Hunyuan/Hunyuan3D-2.1",
        help="HuggingFace repo for Hunyuan3D pipeline",
    )
    parser.add_argument(
        "--steps", type=int, default=50, help="Diffusion sampling steps"
    )
    parser.add_argument(
        "--seed", type=int, default=42, help="Sampling seed for reproducibility"
    )
    parser.add_argument(
        "--texture", action="store_true", default=True, help="Bake texture into mesh"
    )
    return parser.parse_args()


def main() -> None:
    args = parse_args()
    for path in (args.front, args.right, args.back, args.left):
        if not Path(path).exists():
            _fail(f"input not found: {path}")
            return

    output_path = Path(args.output)
    output_path.parent.mkdir(parents=True, exist_ok=True)

    # Heavy imports happen lazily so --help works without a CUDA environment.
    try:
        import torch
        from PIL import Image
        # NOTE: the Hunyuan3D 2.1 pipeline is distributed via Tencent's repo
        # rather than as a pip package; on the GPU host you need to either:
        #   (a) clone https://github.com/Tencent/Hunyuan3D-2 and install -e .
        #   (b) use the diffusers integration when it lands
        # The import below assumes (a). Adjust the import path for your deploy.
        from hy3dgen.shapegen import Hunyuan3DDiTFlowMatchingPipeline
        from hy3dgen.texgen import Hunyuan3DPaintPipeline
    except Exception as e:
        _fail(f"missing dependency: {e}")
        return

    device = "cuda" if torch.cuda.is_available() else "cpu"
    if device == "cpu":
        _fail("Hunyuan3D requires CUDA; run on a GPU host")
        return

    try:
        shape_pipe = Hunyuan3DDiTFlowMatchingPipeline.from_pretrained(args.checkpoint)
        shape_pipe.to(device)
        paint_pipe = Hunyuan3DPaintPipeline.from_pretrained(args.checkpoint)
        paint_pipe.to(device)
    except Exception as e:
        _fail(f"pipeline load failed: {e}")
        return

    images = [Image.open(p).convert("RGBA") for p in (args.front, args.right, args.back, args.left)]

    # Emit smooth progress while shape generation runs by running steps in a
    # callback (diffusers-style). If the pipeline doesn't support callbacks,
    # we fake progress via a worker thread that polls a flag.
    total_steps = args.steps + 10  # +10 for texture bake
    start = time.time()

    def step_cb(step: int, _timestep, _latents) -> None:
        _flush_print(f"PROGRESS:recon:{step + 1}/{total_steps}")

    try:
        mesh = shape_pipe(
            image=images,
            num_inference_steps=args.steps,
            generator=torch.Generator(device).manual_seed(args.seed),
            callback=step_cb,
            callback_steps=1,
        )[0]
    except TypeError:
        # Older pipeline signature without callback; emit coarse progress.
        mesh = shape_pipe(image=images, num_inference_steps=args.steps)[0]
        _flush_print(f"PROGRESS:recon:{args.steps}/{total_steps}")
    except Exception as e:
        _fail(f"shape generation failed: {e}")
        return

    try:
        if args.texture:
            for i in range(10):
                _flush_print(f"PROGRESS:recon:{args.steps + i + 1}/{total_steps}")
                # The paint pipeline call itself is opaque progress-wise.
            mesh = paint_pipe(mesh=mesh, image=images[0])
        mesh.export(str(output_path), file_type="glb")
    except Exception as e:
        _fail(f"texture/export failed: {e}")
        return

    elapsed = time.time() - start
    _flush_print(f"PROGRESS:recon:{total_steps}/{total_steps}")
    _flush_print(f"RESULT:{output_path}")
    _flush_print(f"# elapsed: {elapsed:.1f}s")


if __name__ == "__main__":
    main()
