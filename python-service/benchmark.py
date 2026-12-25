"""Benchmark inference latency of an exported DEUKER ONNX model on local CPU/GPU."""
from __future__ import annotations

import argparse
import json
import time
from pathlib import Path
import numpy as np
import onnxruntime as ort


def benchmark_onnx(onnx_path: Path, imgsz: int, runs: int) -> dict[str, object]:
    if not onnx_path.exists():
        raise FileNotFoundError(f"ONNX-model niet gevonden: {onnx_path}")

    session = ort.InferenceSession(str(onnx_path))
    inp = session.get_inputs()[0]
    dummy = np.zeros((1, 3, imgsz, imgsz), dtype=np.float32)

    # Warmup
    for _ in range(3):
        session.run(None, {inp.name: dummy})

    latencies: list[float] = []
    for _ in range(runs):
        t0 = time.perf_counter()
        session.run(None, {inp.name: dummy})
        latencies.append((time.perf_counter() - t0) * 1000.0)

    arr = np.array(latencies)
    return {
        "model": str(onnx_path),
        "providers": session.get_providers(),
        "runs": runs,
        "mean_ms": round(float(np.mean(arr)), 2),
        "p50_ms": round(float(np.percentile(arr, 50)), 2),
        "p95_ms": round(float(np.percentile(arr, 95)), 2),
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--onnx", type=Path, required=True)
    parser.add_argument("--imgsz", type=int, default=640)
    parser.add_argument("--runs", type=int, default=30)
    args = parser.parse_args()
    print(json.dumps(benchmark_onnx(args.onnx, args.imgsz, args.runs), indent=2))
