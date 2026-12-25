"""DEUKER Perceptual Deduplication Script.

Removes exact and near-duplicate vehicle frames (via pHash Hamming distance) prior to
training so repeated walkaround frames do not bias validation metrics.
"""
from __future__ import annotations

import argparse
import json
from pathlib import Path
import imagehash
from PIL import Image


def find_duplicates(images_dir: Path, max_hamming: int = 4) -> list[dict[str, str]]:
    seen: list[tuple[imagehash.ImageHash, Path]] = []
    duplicates: list[dict[str, str]] = []

    for img_path in sorted(images_dir.rglob("*")):
        if img_path.suffix.lower() not in {".jpg", ".jpeg", ".png", ".webp"}:
            continue
        with Image.open(img_path) as im:
            h = imagehash.phash(im)
        matched = next((p for prev_h, p in seen if (h - prev_h) <= max_hamming), None)
        if matched is not None:
            duplicates.append({"duplicate": str(img_path), "kept": str(matched)})
        else:
            seen.append((h, img_path))
    return duplicates


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Find near-duplicate frames via perceptual hash.")
    parser.add_argument("--images", type=Path, required=True)
    parser.add_argument("--max-hamming", type=int, default=4)
    parser.add_argument("--delete", action="store_true", help="Remove detected duplicates in place.")
    args = parser.parse_args()

    dups = find_duplicates(args.images, max_hamming=args.max_hamming)
    if args.delete:
        for item in dups:
            Path(item["duplicate"]).unlink(missing_ok=True)
    print(json.dumps({"duplicate_count": len(dups), "deleted": args.delete, "items": dups[:50]}, indent=2))
