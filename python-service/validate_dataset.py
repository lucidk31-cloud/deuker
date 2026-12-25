"""DEUKER Dataset Validation Script.

Checks image readability, normalized YOLO bounding box bounds, empty/missing labels,
and cross-split vehicle ID leakage.
"""
from __future__ import annotations

import argparse
import json
from pathlib import Path
from PIL import Image


def validate_dataset(dataset_root: Path) -> dict[str, object]:
    report: dict[str, object] = {
        "dataset_root": str(dataset_root),
        "splits": {},
        "errors": [],
        "leakage_groups": [],
    }
    split_groups: dict[str, set[str]] = {}

    for split in ("train", "val", "test"):
        img_dir = dataset_root / "images" / split
        lbl_dir = dataset_root / "labels" / split
        if not img_dir.exists():
            continue

        groups: set[str] = set()
        img_count = 0
        box_count = 0
        missing_labels = 0
        invalid_boxes = 0

        for img_path in sorted(img_dir.glob("*")):
            if img_path.suffix.lower() not in {".jpg", ".jpeg", ".png", ".webp"}:
                continue
            img_count += 1
            groups.add(img_path.stem.split("_")[0])
            try:
                with Image.open(img_path) as im:
                    im.verify()
            except Exception as exc:
                report["errors"].append(f"Corrupt image {img_path}: {exc}")  # type: ignore[union-attr]
                continue

            lbl_path = lbl_dir / f"{img_path.stem}.txt"
            if not lbl_path.exists():
                missing_labels += 1
                continue
            for line in lbl_path.read_text(encoding="utf-8").splitlines():
                line = line.strip()
                if not line or line.startswith("#"):
                    continue
                parts = line.split()
                if len(parts) < 5:
                    invalid_boxes += 1
                    continue
                vals = [float(x) for x in parts[1:5]]
                if any(v < 0.0 or v > 1.0 for v in vals):
                    invalid_boxes += 1
                else:
                    box_count += 1

        split_groups[split] = groups
        report["splits"][split] = {  # type: ignore[index]
            "images": img_count,
            "boxes": box_count,
            "missing_labels": missing_labels,
            "invalid_boxes": invalid_boxes,
        }

    # Verify zero overlap of vehicle IDs across splits
    split_names = list(split_groups.keys())
    for i in range(len(split_names)):
        for j in range(i + 1, len(split_names)):
            overlap = split_groups[split_names[i]].intersection(split_groups[split_names[j]])
            if overlap:
                report["leakage_groups"].append(  # type: ignore[union-attr]
                    {"between": [split_names[i], split_names[j]], "groups": sorted(overlap)}
                )
    return report


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Validate DEUKER YOLO dataset.")
    parser.add_argument("--root", type=Path, required=True)
    args = parser.parse_args()
    print(json.dumps(validate_dataset(args.root), indent=2))
