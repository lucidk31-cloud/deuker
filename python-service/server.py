"""DEUKER FastAPI Inference & Quality Microservice.

Provides a local GPU/CPU inference endpoint for trained YOLO11/ONNX vehicle damage models
and OpenCV frame sharpness/exposure verification. Does NOT fabricate detections if no
trained model weights are mounted.
"""
from __future__ import annotations

import io
import os
import time
from pathlib import Path
from typing import Any

import cv2
import numpy as np
from fastapi import FastAPI, File, HTTPException, UploadFile
from PIL import Image

app = FastAPI(title="DEUKER Vision Service", version="0.1.0")

WEIGHTS_PATH = Path(os.environ.get("DEUKER_MODEL_WEIGHTS", "weights/deuker_yolo11m_seg.pt"))
_model: Any = None


def load_model_if_present() -> Any:
    global _model
    if _model is not None:
        return _model
    if not WEIGHTS_PATH.exists():
        return None
    from ultralytics import YOLO

    _model = YOLO(str(WEIGHTS_PATH))
    return _model


@app.get("/health")
def health() -> dict[str, Any]:
    return {
        "status": "ok",
        "weights_configured": str(WEIGHTS_PATH),
        "weights_present": WEIGHTS_PATH.exists(),
        "mode": "trained_model" if WEIGHTS_PATH.exists() else "quality_only_no_weights",
    }


@app.post("/analyze-frame")
async def analyze_frame(file: UploadFile = File(...), conf: float = 0.42) -> dict[str, Any]:
    started = time.perf_counter()
    raw = await file.read()
    try:
        pil_img = Image.open(io.BytesIO(raw)).convert("RGB")
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Ongeldige afbeelding: {exc}") from exc

    rgb = np.array(pil_img)
    gray = cv2.cvtColor(rgb, cv2.COLOR_RGB2GRAY)
    lap_var = float(cv2.Laplacian(gray, cv2.CV_64F).var())
    mean_luma = float(np.mean(gray))

    model = load_model_if_present()
    if model is None:
        return {
            "status": "no_model_weights",
            "message": (
                f"Geen getrainde modelgewichten gevonden op {WEIGHTS_PATH}. "
                "Draai eerst train_detection.py of train_segmentation.py op gelabelde datasets (bijv. CarDD)."
            ),
            "quality": {
                "laplacian_variance": round(lap_var, 2),
                "mean_brightness": round(mean_luma, 1),
                "width": pil_img.width,
                "height": pil_img.height,
            },
            "detections": [],
            "latency_ms": round((time.perf_counter() - started) * 1000, 1),
        }

    results = model.predict(source=rgb, conf=conf, verbose=False)
    detections: list[dict[str, Any]] = []
    h, w = rgb.shape[:2]
    for r in results:
        if r.boxes is None:
            continue
        for box in r.boxes:
            x1, y1, x2, y2 = box.xyxy[0].tolist()
            cls_id = int(box.cls[0].item())
            score = float(box.conf[0].item())
            detections.append(
                {
                    "class_id": cls_id,
                    "label": model.names.get(cls_id, str(cls_id)),
                    "confidence": round(score, 4),
                    "bbox": {
                        "x": round(x1 / max(1, w), 4),
                        "y": round(y1 / max(1, h), 4),
                        "width": round((x2 - x1) / max(1, w), 4),
                        "height": round((y2 - y1) / max(1, h), 4),
                    },
                }
            )

    return {
        "status": "ok",
        "weights": str(WEIGHTS_PATH),
        "quality": {
            "laplacian_variance": round(lap_var, 2),
            "mean_brightness": round(mean_luma, 1),
            "width": w,
            "height": h,
        },
        "detections": detections,
        "latency_ms": round((time.perf_counter() - started) * 1000, 1),
    }
