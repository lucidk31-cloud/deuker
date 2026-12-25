"""Export trained DEUKER PyTorch/YOLO model to ONNX for server or WebGPU/WASM deployment."""
from __future__ import annotations

import argparse
from pathlib import Path


def export_onnx(weights: Path, imgsz: int, opset: int) -> str:
    if not weights.exists():
        raise FileNotFoundError(f"Gewichten niet gevonden: {weights}")
    from ultralytics import YOLO

    model = YOLO(str(weights))
    out = model.export(format="onnx", imgsz=imgsz, opset=opset, simplify=True, dynamic=False)
    return str(out)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--weights", type=Path, required=True)
    parser.add_argument("--imgsz", type=int, default=640)
    parser.add_argument("--opset", type=int, default=17)
    args = parser.parse_args()
    print(export_onnx(args.weights, args.imgsz, args.opset))
