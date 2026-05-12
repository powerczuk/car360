"""BiRefNet background removal for car360.

Takes 4 input images (corner shots of a car) and writes 4 RGBA PNGs with the
car cleanly cut out. Designed to run on an NVIDIA GPU with ~6GB VRAM.

Communication protocol -- print to stdout (always flushed):
    PROGRESS:bg_removal:<current>/<total>     # 1-indexed image counter
    RESULT:<output_path>                       # one per produced file
    ERROR:<message>                            # then exit 1

Usage:
    python infer.py --inputs a.jpg b.jpg c.jpg d.jpg \\
                    --outputs a.png b.png c.png d.png
"""
from __future__ import annotations

import argparse
import sys
from pathlib import Path


def _flush_print(line: str) -> None:
    sys.stdout.write(line + "\n")
    sys.stdout.flush()


def _fail(msg: str) -> None:
    _flush_print(f"ERROR:{msg}")
    sys.exit(1)


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="BiRefNet background removal")
    parser.add_argument("--inputs", nargs="+", required=True, help="Input image paths")
    parser.add_argument(
        "--outputs", nargs="+", required=True, help="Output PNG paths (RGBA)"
    )
    parser.add_argument(
        "--checkpoint",
        default="ZhengPeng7/BiRefNet-massive-2K",
        help="HuggingFace checkpoint id for BiRefNet",
    )
    parser.add_argument(
        "--device", default="cuda", choices=["cuda", "cpu"], help="Inference device"
    )
    return parser.parse_args()


def main() -> None:
    args = parse_args()
    if len(args.inputs) != len(args.outputs):
        _fail("--inputs and --outputs must have the same length")

    # Heavy imports happen lazily so --help works without a CUDA environment.
    try:
        import torch
        from PIL import Image
        from transformers import AutoModelForImageSegmentation
        from torchvision import transforms
    except Exception as e:
        _fail(f"missing dependency: {e}")
        return

    device = (
        "cuda" if (args.device == "cuda" and torch.cuda.is_available()) else "cpu"
    )

    try:
        model = AutoModelForImageSegmentation.from_pretrained(
            args.checkpoint, trust_remote_code=True
        )
        model.to(device)
        # Put model in inference mode (disables dropout, batchnorm running stats).
        model.train(False)
        if device == "cuda":
            model.half()
    except Exception as e:
        _fail(f"model load failed: {e}")
        return

    # BiRefNet input is 1024x1024 RGB normalized to ImageNet stats.
    preprocess = transforms.Compose(
        [
            transforms.Resize((1024, 1024)),
            transforms.ToTensor(),
            transforms.Normalize(
                mean=[0.485, 0.456, 0.406], std=[0.229, 0.224, 0.225]
            ),
        ]
    )

    total = len(args.inputs)
    for idx, (src, dst) in enumerate(zip(args.inputs, args.outputs), start=1):
        try:
            src_path = Path(src)
            dst_path = Path(dst)
            dst_path.parent.mkdir(parents=True, exist_ok=True)

            image = Image.open(src_path).convert("RGB")
            tensor = preprocess(image).unsqueeze(0).to(device)
            if device == "cuda":
                tensor = tensor.half()

            with torch.no_grad():
                preds = model(tensor)[-1].sigmoid().cpu()
            mask = preds[0].squeeze().numpy()

            # Resize mask back to source resolution.
            mask_img = Image.fromarray(
                (mask * 255).astype("uint8"), mode="L"
            ).resize(image.size, Image.BILINEAR)

            rgba = image.convert("RGBA")
            rgba.putalpha(mask_img)
            rgba.save(dst_path, format="PNG")
            _flush_print(f"PROGRESS:bg_removal:{idx}/{total}")
            _flush_print(f"RESULT:{dst_path}")
        except Exception as e:
            _fail(f"failed on {src}: {e}")
            return


if __name__ == "__main__":
    main()
