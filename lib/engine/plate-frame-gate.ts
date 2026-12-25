export interface Rect {
  sx: number;
  sy: number;
  sw: number;
  sh: number;
}

export interface PlateGateEvaluation {
  ready: boolean;
  reason: 'ready' | 'too_dark' | 'too_bright' | 'blurry' | 'low_contrast' | 'moving';
  meanLuma: number;
  edgeScore: number;
  motionDelta: number;
  nextSignature: Uint8Array;
}

/**
 * Computes the visible source rectangle inside a video element rendered with
 * CSS `object-cover`, then extracts the centered guide region with optional padding.
 */
export function computeGuideCropRect(
  videoWidth: number,
  videoHeight: number,
  boxWidth: number,
  boxHeight: number,
  guideWidthRatio = 0.82,
  guideHeightRatio = 0.34,
  paddingFactor = 1.28,
): Rect {
  if (videoWidth <= 0 || videoHeight <= 0 || boxWidth <= 0 || boxHeight <= 0) {
    return { sx: 0, sy: 0, sw: Math.max(1, videoWidth), sh: Math.max(1, videoHeight) };
  }

  const videoAspect = videoWidth / videoHeight;
  const boxAspect = boxWidth / boxHeight;

  let visW = videoWidth;
  let visH = videoHeight;
  let visX = 0;
  let visY = 0;

  if (videoAspect > boxAspect) {
    visW = videoHeight * boxAspect;
    visX = (videoWidth - visW) / 2;
  } else {
    visH = videoWidth / boxAspect;
    visY = (videoHeight - visH) / 2;
  }

  const rawW = visW * guideWidthRatio * paddingFactor;
  const rawH = visH * guideHeightRatio * paddingFactor;
  const sw = Math.min(videoWidth, Math.max(16, rawW));
  const sh = Math.min(videoHeight, Math.max(16, rawH));
  const sx = Math.max(0, Math.min(videoWidth - sw, visX + (visW - sw) / 2));
  const sy = Math.max(0, Math.min(videoHeight - sh, visY + (visH - sh) / 2));

  return {
    sx: Math.round(sx),
    sy: Math.round(sy),
    sw: Math.round(sw),
    sh: Math.round(sh),
  };
}

/**
 * Fast deterministic pre-check on the cropped plate guide region so automatic OCR
 * only triggers when the image is reasonably lit, steady, and contains crisp text-like strokes.
 */
export function evaluatePlateFrameCandidate(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  previousSignature?: Uint8Array | null,
): PlateGateEvaluation {
  const count = width * height;
  const luma = new Float32Array(count);

  let sum = 0;
  for (let i = 0; i < count; i++) {
    const p = i * 4;
    const y = 0.299 * rgba[p] + 0.587 * rgba[p + 1] + 0.114 * rgba[p + 2];
    luma[i] = y;
    sum += y;
  }
  const meanLuma = count > 0 ? sum / count : 0;

  // Build compact 16x8 luminance signature for camera-motion gating
  const sigW = 16;
  const sigH = 8;
  const nextSignature = new Uint8Array(sigW * sigH);
  for (let gy = 0; gy < sigH; gy++) {
    const sy = Math.min(height - 1, Math.floor(((gy + 0.5) / sigH) * height));
    for (let gx = 0; gx < sigW; gx++) {
      const sx = Math.min(width - 1, Math.floor(((gx + 0.5) / sigW) * width));
      nextSignature[gy * sigW + gx] = Math.round(luma[sy * width + sx]);
    }
  }

  let motionDelta = 0;
  if (previousSignature && previousSignature.length === nextSignature.length) {
    let diffSum = 0;
    for (let i = 0; i < nextSignature.length; i++) {
      diffSum += Math.abs(nextSignature[i] - previousSignature[i]);
    }
    motionDelta = diffSum / nextSignature.length;
  }

  // Measure horizontal edge energy (license plate letters produce strong left-right contrast)
  // plus discrete Laplacian sharpness proxy.
  let hEdgeSum = 0;
  let strongEdges = 0;
  let lapSum = 0;
  let lapSqSum = 0;
  let interior = 0;

  for (let y = 1; y < height - 1; y++) {
    const row = y * width;
    for (let x = 1; x < width - 1; x++) {
      const idx = row + x;
      const hx = Math.abs(luma[idx + 1] - luma[idx - 1]);
      hEdgeSum += hx;
      if (hx >= 34) strongEdges++;

      const lap = luma[idx - 1] + luma[idx + 1] + luma[idx - width] + luma[idx + width] - 4 * luma[idx];
      lapSum += lap;
      lapSqSum += lap * lap;
      interior++;
    }
  }

  const edgeScore = interior > 0 ? hEdgeSum / interior : 0;
  const strongEdgeRatio = interior > 0 ? strongEdges / interior : 0;
  const lapMean = interior > 0 ? lapSum / interior : 0;
  const lapVar = interior > 0 ? Math.max(0, lapSqSum / interior - lapMean * lapMean) : 0;

  if (meanLuma < 30) {
    return { ready: false, reason: 'too_dark', meanLuma, edgeScore, motionDelta, nextSignature };
  }
  if (meanLuma > 240) {
    return { ready: false, reason: 'too_bright', meanLuma, edgeScore, motionDelta, nextSignature };
  }
  if (previousSignature && motionDelta > 28) {
    return { ready: false, reason: 'moving', meanLuma, edgeScore, motionDelta, nextSignature };
  }
  if (lapVar < 65) {
    return { ready: false, reason: 'blurry', meanLuma, edgeScore, motionDelta, nextSignature };
  }
  if (edgeScore < 10 || strongEdgeRatio < 0.03) {
    return { ready: false, reason: 'low_contrast', meanLuma, edgeScore, motionDelta, nextSignature };
  }

  return { ready: true, reason: 'ready', meanLuma, edgeScore, motionDelta, nextSignature };
}
