"""DEUKER Dataset Preparation Script (COCO / CarDD / VehiDE -> YOLO format).

Splits datasets strictly by vehicle/group ID so frames of the same vehicle never leak
across train, val, and test partitions.
"""
from __future__ import annotations

import argparse
import json
import random
import shutil
from collections import defaultdict
from pathlib import Path


def prepare_splits(
    images_dir: Path,
    labels_dir: Path,
    output_dir: Path,
    train_ratio: float = 0.70,
    val_ratio: float = 0.15,
    seed: int = 42,
) -> dict[str, int]:
    if not images_dir.exists():
        raise FileNotFoundError(f"Afbeeldingenmap niet gevonden: {images_dir}")

    rng = random.Random(seed)
    groups: dict[str, list[Path]] = defaultdict(list)

    for img_path in sorted(images_dir.glob("*")):
        if img_path.suffix.lower() not in {".jpg", ".jpeg", ".png", ".webp"}:
            continue
        # Group by prefix before first underscore (e.g., vehicleId_frame01.jpg)
        vehicle_key = img_path.stem.split("_")[0]
        groups[vehicle_key].append(img_path)

    keys = list(groups.keys())
    rng.shuffle(keys)

    n_total = len(keys)
    n_train = int(n_total * train_ratio)
    n_val = int(n_total * val_ratio)

    split_map = {
        "train": keys[:n_train],
        "val": keys[n_train : n_train + n_val],
        "test": keys[n_train + n_val :],
    }

    counts: dict[str, int] = {}
    for split, split_keys in split_map.items():
        (output_dir / "images" / split).mkdir(parents=True, exist_ok=True)
        (output_dir / "labels" / split).mkdir(parents=True, exist_ok=True)
        c = 0
        for key in split_keys:
            for img_path in groups[key]:
                shutil.copy2(img_path, output_dir / "images" / split / img_path.name)
                lbl_src = labels_dir / f"{img_path.stem}.txt"
                if lbl_src.exists():
                    shutil.copy2(lbl_src, output_dir / "labels" / split / lbl_src.name)
                c += 1
        counts[split] = c

    manifest = {
        "seed": seed,
        "vehicle_groups": n_total,
        "image_counts": counts,
    }
    (output_dir / "split_manifest.json").write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    return counts


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Prepare leak-free DEUKER vehicle dataset splits.")
    parser.add_argument("--images", type=Path, required=True)
    parser.add_argument("--labels", type=Path, required=True)
    parser.add_argument("--out", type=Path, default=Path("data/prepared"))
    parser.add_argument("--seed", type=int, default=42)
    args = parser.parse_args()
    summary = prepare_splits(args.images, args.labels, args.out, seed=args.seed)
    print(json.dumps(summary, indent=2))
