"""Train DEUKER Dedicated Wheel, Rim & Tire Inspection Specialist (YOLO11).

Designed specifically to include hard negatives: tire sidewall lettering, tread patterns,
valves, soap bubbles, and alloy spoke reflections (DENTRA lessons B & C).
"""
from __future__ import annotations

import argparse
from pathlib import Path


def train(data_yaml: Path, base_model: str, epochs: int, imgsz: int) -> None:
    if not data_yaml.exists():
        raise FileNotFoundError(f"Wheel/tire dataset YAML niet gevonden: {data_yaml}")
    from ultralytics import YOLO

    model = YOLO(base_model)
    model.train(
        data=str(data_yaml),
        epochs=epochs,
        imgsz=imgsz,
        project="runs/wheels",
        name="deuker_wheels_specialist",
        patience=20,
        close_mosaic=10,
    )


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--data", type=Path, required=True)
    parser.add_argument("--model", type=str, default="yolo11s.pt")
    parser.add_argument("--epochs", type=int, default=60)
    parser.add_argument("--imgsz", type=int, default=1024)
    args = parser.parse_args()
    train(args.data, args.model, args.epochs, args.imgsz)
