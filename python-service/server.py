"""DEUKER FastAPI Vision & Quality Service (Vercel Services internal backend).

Computes deterministic frame quality metrics (discrete Laplacian sharpness variance,
BT.601 brightness, specular glare ratio, Sobel edge energy) using lightweight numpy +
Pillow so the serverless bundle stays well under Vercel Hobby's 500 MB Python limit.

Optional YOLO11 inference activates ONLY when a valid model weights file exists at
DEUKER_MODEL_WEIGHTS and ultralytics is installed in the runtime. Never fabricates
detections or claims a vehicle is damage-free when weights are absent.
"""
from __future__ import annotations

import io
import os
import time
from pathlib import Path
from typing import Any

import numpy as np
from fastapi import FastAPI, File, HTTPException, Query, UploadFile
from PIL import Image, ImageOps

app = FastAPI(title="DEUKER Vision Service", version="0.2.0")

# Prevent decompression-bomb images and oversize uploads inside serverless memory.
Image.MAX_IMAGE_PIXELS = 40_000_000
MAX_UPLOAD_BYTES = 10 * 1024 * 1024  # 10 MB
ALLOWED_CONTENT_TYPES = {"image/jpeg", "image/jpg", "image/png", "image/webp"}
MAX_METRIC_SIDE = 1024

SERVICE_ROOT = Path(__file__).resolve().parent
DEFAULT_WEIGHTS_RELATIVE = "weights/deuker_yolo11m_seg.pt"
_raw_weights = os.environ.get("DEUKER_MODEL_WEIGHTS", "").strip()
_weights_explicitly_configured = bool(_raw_weights)
_candidate_weights = Path(_raw_weights) if _weights_explicitly_configured else (SERVICE_ROOT / DEFAULT_WEIGHTS_RELATIVE)
WEIGHTS_PATH = _candidate_weights if _candidate_weights.is_absolute() else (SERVICE_ROOT / _candidate_weights)
_model: Any = None


def _weights_available() -> bool:
    try:
        resolved = WEIGHTS_PATH.resolve()
        # Only allow weights inside the service directory when specified as a relative path.
        if not _candidate_weights.is_absolute() and not str(resolved).startswith(str(SERVICE_ROOT) + os.sep):
            return False
        return resolved.is_file()
    except OSError:
        return False


def _load_model_if_present() -> Any:
    global _model
    if _model is not None:
        return _model
    if not _weights_available():
        return None
    try:
        from ultralytics import YOLO  # Optional dependency installed only in GPU/Docker runtimes
    except ImportError:
        return None

    _model = YOLO(str(WEIGHTS_PATH.resolve()))
    return _model


def _compute_quality_metrics(pil_img: Image.Image) -> dict[str, Any]:
    """Pure numpy image quality metrics without OpenCV."""
    orig_w, orig_h = pil_img.size
    work = pil_img
    if max(orig_w, orig_h) > MAX_METRIC_SIDE:
        work = pil_img.copy()
        work.thumbnail((MAX_METRIC_SIDE, MAX_METRIC_SIDE), Image.Resampling.BILINEAR)

    rgb = np.asarray(work, dtype=np.float32)
    # BT.601 luminance
    gray = 0.299 * rgb[:, :, 0] + 0.587 * rgb[:, :, 1] + 0.114 * rgb[:, :, 2]

    if gray.shape[0] < 3 or gray.shape[1] < 3:
        return {
            "laplacian_variance": 0.0,
            "mean_brightness": round(float(np.mean(gray)), 1),
            "specular_glare_ratio": 0.0,
            "edge_energy": 0.0,
            "width": orig_w,
            "height": orig_h,
        }

    # Discrete 4-neighbor Laplacian variance (sharpness proxy)
    lap = (
        gray[:-2, 1:-1]
        + gray[2:, 1:-1]
        + gray[1:-1, :-2]
        + gray[1:-1, 2:]
        - 4.0 * gray[1:-1, 1:-1]
    )
    lap_var = float(np.var(lap))
    mean_luma = float(np.mean(gray))
    glare_ratio = float(np.mean(gray >= 245.0))

    # 3x3 Sobel gradient magnitude (structural edge energy)
    gx = (
        -gray[:-2, :-2] + gray[:-2, 2:]
        - 2.0 * gray[1:-1, :-2] + 2.0 * gray[1:-1, 2:]
        - gray[2:, :-2] + gray[2:, 2:]
    )
    gy = (
        -gray[:-2, :-2] - 2.0 * gray[:-2, 1:-1] - gray[:-2, 2:]
        + gray[2:, :-2] + 2.0 * gray[2:, 1:-1] + gray[2:, 2:]
    )
    edge_energy = float(np.mean(np.hypot(gx, gy)))

    return {
        "laplacian_variance": round(lap_var, 2),
        "mean_brightness": round(mean_luma, 1),
        "specular_glare_ratio": round(glare_ratio, 4),
        "edge_energy": round(edge_energy, 2),
        "width": orig_w,
        "height": orig_h,
    }


@app.get("/")
def root() -> dict[str, Any]:
    return {
        "service": "deuker-vision-service",
        "status": "ok",
        "runtime": "numpy+pillow",
    }


@app.get("/health")
def health() -> dict[str, Any]:
    weights_ok = _weights_available()
    return {
        "status": "ok",
        "runtime": "numpy+pillow",
        "weights_configured": _weights_explicitly_configured,
        "weights_present": weights_ok,
        "mode": "trained_model" if weights_ok else "quality_only_no_weights",
        "fallback_recommendation": None if weights_ok else "gemini_or_local_cv",
    }


@app.post("/analyze-frame")
async def analyze_frame(
    file: UploadFile = File(...),
    conf: float = Query(default=0.42, ge=0.01, le=0.99),
) -> dict[str, Any]:
    started = time.perf_counter()

    if file.content_type and file.content_type.lower() not in ALLOWED_CONTENT_TYPES:
        raise HTTPException(
            status_code=415,
            detail="Niet-ondersteund bestandstype. Upload een JPEG-, PNG- of WebP-afbeelding.",
        )

    raw = await file.read(MAX_UPLOAD_BYTES + 1)
    if not raw:
        raise HTTPException(status_code=400, detail="Leeg bestand ontvangen.")
    if len(raw) > MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=413, detail="Afbeelding overschrijdt de limiet van 10 MB.")

    try:
        with Image.open(io.BytesIO(raw)) as opened:
            pil_img = ImageOps.exif_transpose(opened).convert("RGB")
    except Image.DecompressionBombError as exc:
        raise HTTPException(status_code=400, detail="Afbeeldingsresolutie overschrijdt de veiligheidslimiet.") from exc
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Ongeldige afbeelding: {exc}") from exc

    quality = _compute_quality_metrics(pil_img)

    model = _load_model_if_present()
    if model is None:
        return {
            "status": "no_model_weights",
            "fallback_recommendation": "gemini_or_local_cv",
            "message": (
                "Geen optionele YOLO11-modelgewichten aanwezig. "
                "Kwaliteitsmetingen zijn berekend via numpy/Pillow; gebruik Gemini of de lokale Eigen CV-Engine voor schadeanalyse."
            ),
            "quality": quality,
            "detections": [],
            "latency_ms": round((time.perf_counter() - started) * 1000, 1),
        }

    rgb_uint8 = np.asarray(pil_img, dtype=np.uint8)
    results = model.predict(source=rgb_uint8, conf=conf, verbose=False)
    detections: list[dict[str, Any]] = []
    h, w = rgb_uint8.shape[:2]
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
        "weights": _raw_weights or DEFAULT_WEIGHTS_RELATIVE,
        "quality": quality,
        "detections": detections,
        "latency_ms": round((time.perf_counter() - started) * 1000, 1),
    }
