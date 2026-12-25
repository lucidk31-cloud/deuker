"""Evaluate a trained DEUKER YOLO model on a held-out validation/test set."""
from __future__ import annotations

import argparse
import json
from pathlib import Path


def evaluate(weights: Path, data_yaml: Path, split: str = "test") -> dict[str, float]:
    if not weights.exists():
        raise FileNotFoundError(f"Modelgewichten ontbreken: {weights}")
    if not data_yaml.exists():
        raise FileNotFoundError(f"Dataset YAML ontbreekt: {data_yaml}")

    from ultralytics import YOLO

    model = YOLO(str(weights))
    metrics = model.val(data=str(data_yaml), split=split, verbose=False)
    return {
        "precision": round(float(metrics.box.mp), 4),
        "recall": round(float(metrics.box.mr), 4),
        "mAP50": round(float(metrics.box.map50), 4),
        "mAP50_95": round(float(metrics.box.map), 4),
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--weights", type=Path, required=True)
    parser.add_argument("--data", type=Path, required=True)
    parser.add_argument("--split", type=str, default="test")
    args = parser.parse_args()
    print(json.dumps(evaluate(args.weights, args.data, args.split), indent=2))
