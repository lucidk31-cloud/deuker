"""Export trained DEUKER model to CoreML (.mlpackage) for iPhone 16 Neural Engine."""
from __future__ import annotations

import argparse
from pathlib import Path


def export_mobile(weights: Path, imgsz: int, nms: bool) -> str:
    if not weights.exists():
        raise FileNotFoundError(f"Gewichten niet gevonden: {weights}")
    from ultralytics import YOLO

    model = YOLO(str(weights))
    out = model.export(format="coreml", imgsz=imgsz, nms=nms, half=True)
    return str(out)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--weights", type=Path, required=True)
    parser.add_argument("--imgsz", type=int, default=640)
    parser.add_argument("--nms", action="store_true", default=True)
    args = parser.parse_args()
    print(export_mobile(args.weights, args.imgsz, args.nms))
