"""Train DEUKER Vehicle Damage Object Detector (YOLO11)."""
from __future__ import annotations

import argparse
from pathlib import Path


def train(data_yaml: Path, base_model: str, epochs: int, imgsz: int, batch: int, project: str) -> None:
    if not data_yaml.exists():
        raise FileNotFoundError(f"Dataset YAML niet gevonden: {data_yaml}")
    from ultralytics import YOLO

    model = YOLO(base_model)
    model.train(
        data=str(data_yaml),
        epochs=epochs,
        imgsz=imgsz,
        batch=batch,
        project=project,
        name="deuker_detect",
        patience=20,
        cos_lr=True,
        hsv_h=0.015,
        hsv_s=0.45,
        hsv_v=0.35,
        fliplr=0.5,
        mosaic=0.7,
    )


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--data", type=Path, required=True, help="Path to data.yaml")
    parser.add_argument("--model", type=str, default="yolo11m.pt")
    parser.add_argument("--epochs", type=int, default=80)
    parser.add_argument("--imgsz", type=int, default=1024)
    parser.add_argument("--batch", type=int, default=16)
    parser.add_argument("--project", type=str, default="runs/detect")
    args = parser.parse_args()
    train(args.data, args.model, args.epochs, args.imgsz, args.batch, args.project)
