"""Train DEUKER Vehicle Part & Damage Instance Segmentation Model (YOLO11-Seg)."""
from __future__ import annotations

import argparse
from pathlib import Path


def train(data_yaml: Path, base_model: str, epochs: int, imgsz: int, batch: int) -> None:
    if not data_yaml.exists():
        raise FileNotFoundError(f"Segmentation YAML niet gevonden: {data_yaml}")
    from ultralytics import YOLO

    model = YOLO(base_model)
    model.train(
        data=str(data_yaml),
        epochs=epochs,
        imgsz=imgsz,
        batch=batch,
        project="runs/segment",
        name="deuker_seg",
        patience=20,
        overlap_mask=True,
        mask_ratio=4,
    )


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--data", type=Path, required=True)
    parser.add_argument("--model", type=str, default="yolo11m-seg.pt")
    parser.add_argument("--epochs", type=int, default=80)
    parser.add_argument("--imgsz", type=int, default=1024)
    parser.add_argument("--batch", type=int, default=12)
    args = parser.parse_args()
    train(args.data, args.model, args.epochs, args.imgsz, args.batch)
