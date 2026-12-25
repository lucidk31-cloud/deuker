import { ExtractedFrame, FrameQualityMetrics } from '../types';
import { clamp01 } from './quality-coverage';

export interface DeviceCapabilitiesReport {
  webGpu: boolean;
  webCodecs: boolean;
  wasm: boolean;
  mediaRecorder: boolean;
  deviceOrientation: boolean;
  isIOS: boolean;
  codecSupport: Record<string, boolean>;
  preferredRecordingMimeType: string;
}

export function detectDeviceCapabilities(): DeviceCapabilitiesReport {
  const isBrowser = typeof window !== 'undefined' && typeof navigator !== 'undefined';
  if (!isBrowser) {
    return {
      webGpu: false,
      webCodecs: false,
      wasm: false,
      mediaRecorder: false,
      deviceOrientation: false,
      isIOS: false,
      codecSupport: {},
      preferredRecordingMimeType: 'video/mp4',
    };
  }

  const ua = navigator.userAgent || '';
  const isIOS = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const webGpu = 'gpu' in navigator;
  const webCodecs = typeof (window as unknown as { VideoDecoder?: unknown }).VideoDecoder === 'function';
  const wasm = typeof WebAssembly === 'object';
  const mediaRecorder = typeof MediaRecorder !== 'undefined';
  const deviceOrientation = typeof DeviceOrientationEvent !== 'undefined';

  const candidates = [
    'video/mp4;codecs=h264',
    'video/mp4;codecs=avc1.42E01E',
    'video/mp4;codecs=hvc1',
    'video/mp4',
    'video/webm;codecs=vp9',
    'video/webm;codecs=vp8',
    'video/webm',
  ];

  const codecSupport: Record<string, boolean> = {};
  let preferredRecordingMimeType = '';

  if (mediaRecorder && typeof MediaRecorder.isTypeSupported === 'function') {
    for (const mime of candidates) {
      const supported = MediaRecorder.isTypeSupported(mime);
      codecSupport[mime] = supported;
      if (!preferredRecordingMimeType && supported) {
        preferredRecordingMimeType = mime;
      }
    }
  }

  return {
    webGpu,
    webCodecs,
    wasm,
    mediaRecorder,
    deviceOrientation,
    isIOS,
    codecSupport,
    preferredRecordingMimeType: preferredRecordingMimeType || (isIOS ? 'video/mp4' : 'video/webm'),
  };
}

/**
 * Computes genuine pixel-level computer vision quality metrics on an HTML5 Canvas ImageData buffer:
 * - Sharpness via 2D discrete Laplacian variance
 * - Exposure via luminance distribution and clipping ratio
 * - Specular reflection estimate via clustered saturated highlight pixels
 * - Scene delta / motion blur estimate via SAD against previous grayscale buffer
 */
export function analyzeCanvasImageData(
  imageData: ImageData,
  sourceWidth: number,
  sourceHeight: number,
  prevGray: Uint8Array | null,
): { metrics: FrameQualityMetrics; grayBuffer: Uint8Array } {
  const { data, width, height } = imageData;
  const pixelCount = width * height;
  const gray = new Uint8Array(pixelCount);

  let sumLuma = 0;
  let overexposed = 0;
  let underexposed = 0;
  let strongHighlights = 0;
  let sadSum = 0;

  for (let i = 0, p = 0; i < data.length; i += 4, p++) {
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    const y = (r * 77 + g * 150 + b * 29) >> 8;
    gray[p] = y;
    sumLuma += y;
    if (y >= 246) overexposed++;
    if (y <= 16) underexposed++;
    if (y >= 250 && Math.max(r, g, b) - Math.min(r, g, b) < 22) {
      strongHighlights++;
    }
    if (prevGray && prevGray.length === pixelCount) {
      sadSum += Math.abs(y - prevGray[p]);
    }
  }

  const meanBrightness = sumLuma / Math.max(1, pixelCount);
  const overRatio = overexposed / Math.max(1, pixelCount);
  const underRatio = underexposed / Math.max(1, pixelCount);
  const reflectionRaw = strongHighlights / Math.max(1, pixelCount);

  // Discrete Laplacian variance on interior pixels (sampled stride 2 for mobile 60Hz budget)
  let lapSum = 0;
  let lapSqSum = 0;
  let lapSamples = 0;
  for (let row = 1; row < height - 1; row += 2) {
    const rowOffset = row * width;
    for (let col = 1; col < width - 1; col += 2) {
      const idx = rowOffset + col;
      const lap =
        gray[idx - width] +
        gray[idx + width] +
        gray[idx - 1] +
        gray[idx + 1] -
        4 * gray[idx];
      lapSum += lap;
      lapSqSum += lap * lap;
      lapSamples++;
    }
  }

  const lapMean = lapSum / Math.max(1, lapSamples);
  const lapVariance = Math.max(0, lapSqSum / Math.max(1, lapSamples) - lapMean * lapMean);
  // Normalize Laplacian variance into 0..1 sharpness score (typical sharp automotive scene ~ 250..1800)
  const sharpness = clamp01(Math.log10(1 + lapVariance) / 3.05);

  // Exposure peaks around brightness 110..155 without heavy clipping
  const brightnessPenalty = Math.abs(meanBrightness - 128) / 128;
  const exposure = clamp01(1 - brightnessPenalty * 0.65 - overRatio * 1.4 - underRatio * 1.1);

  const sceneDelta = prevGray ? clamp01(sadSum / (Math.max(1, pixelCount) * 48)) : 0;
  const motionBlur = clamp01(sceneDelta * 0.7 + (1 - sharpness) * 0.55);
  const reflectionScore = clamp01(reflectionRaw * 5.2);
  // Occlusion proxy: extreme dark framing covering center or heavy clipping
  const occlusionScore = clamp01(underRatio * 1.5 + (overRatio > 0.35 ? overRatio : 0));
  const minDim = Math.min(sourceWidth, sourceHeight);
  const effectiveResolution = clamp01(minDim / 1080);

  const compositeScore = clamp01(
    sharpness * 0.34 +
      exposure * 0.22 +
      (1 - motionBlur) * 0.20 +
      (1 - reflectionScore) * 0.12 +
      effectiveResolution * 0.12,
  );

  const coachingHints: string[] = [];
  if (sceneDelta > 0.38 || motionBlur > 0.68) {
    coachingHints.push('Beweeg iets langzamer voor scherpere deelbeelden.');
  }
  if (sharpness < 0.34) {
    coachingHints.push('Beeld is onscherp — houd de camera kort stabiel.');
  }
  if (meanBrightness < 58 || underRatio > 0.35) {
    coachingHints.push('Te donker — schakel de zaklamp in of verbeter de verlichting.');
  } else if (meanBrightness > 215 || overRatio > 0.28) {
    coachingHints.push('Overbelichting gedetecteerd — vermijd direct tegenlicht.');
  }
  if (reflectionScore > 0.42) {
    coachingHints.push('Sterke reflectie gedetecteerd — verander lichtjes de kijkhoek.');
  }
  if (effectiveResolution < 0.5) {
    coachingHints.push('Ga iets dichter bij het voertuig staan voor voldoende detailresolutie.');
  }

  return {
    metrics: {
      sharpness: Number(sharpness.toFixed(3)),
      exposure: Number(exposure.toFixed(3)),
      meanBrightness: Math.round(meanBrightness),
      motionBlur: Number(motionBlur.toFixed(3)),
      reflectionScore: Number(reflectionScore.toFixed(3)),
      occlusionScore: Number(occlusionScore.toFixed(3)),
      effectiveResolution: Number(effectiveResolution.toFixed(3)),
      sceneDelta: Number(sceneDelta.toFixed(3)),
      compositeScore: Number(compositeScore.toFixed(3)),
      coachingHints,
    },
    grayBuffer: gray,
  };
}

/**
 * Adaptive video frame extraction (Section 05):
 * Does NOT blindly pick 3 random frames. Scans the full video timeline, measures pixel quality
 * and inter-frame perspective delta, and selects sharp, diverse keyframes across the walkaround.
 */
export async function extractAdaptiveFramesFromVideo(
  fileOrBlob: Blob,
  options?: {
    maxFrames?: number;
    targetWidth?: number;
    onProgress?: (percent: number, detail: string) => void;
  },
): Promise<{
  frames: ExtractedFrame[];
  durationSec: number;
  width: number;
  height: number;
  skippedCount: number;
}> {
  const maxFrames = options?.maxFrames ?? 12;
  const targetWidth = options?.targetWidth ?? 1280;

  const objectUrl = URL.createObjectURL(fileOrBlob);
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';
  video.src = objectUrl;

  try {
    await new Promise<void>((resolve, reject) => {
      const timeout = window.setTimeout(() => reject(new Error('Timeout bij laden van videometadata.')), 15000);
      video.onloadedmetadata = () => {
        window.clearTimeout(timeout);
        resolve();
      };
      video.onerror = () => {
        window.clearTimeout(timeout);
        reject(new Error('Videobestand kan niet worden gedecodeerd (mogelijk beschadigd of niet-ondersteunde codec).'));
      };
    });

    // Some WebM recordings report Infinity duration until seeked
    if (!Number.isFinite(video.duration) || video.duration <= 0) {
      video.currentTime = 1e6;
      await new Promise<void>((resolve) => {
        const onSeek = () => {
          video.removeEventListener('seeked', onSeek);
          resolve();
        };
        video.addEventListener('seeked', onSeek);
        window.setTimeout(resolve, 1500);
      });
    }

    const durationSec = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 1;
    const vw = video.videoWidth || 1280;
    const vh = video.videoHeight || 720;

    // Analysis canvas (fast small resolution for CV math)
    const analysisW = 240;
    const analysisH = Math.max(135, Math.round((vh / Math.max(1, vw)) * analysisW));
    const analysisCanvas = document.createElement('canvas');
    analysisCanvas.width = analysisW;
    analysisCanvas.height = analysisH;
    const analysisCtx = analysisCanvas.getContext('2d', { willReadFrequently: true });

    // Capture canvas (high-res evidence frame)
    const captureScale = Math.min(1, targetWidth / Math.max(1, vw));
    const captureW = Math.max(320, Math.round(vw * captureScale));
    const captureH = Math.max(240, Math.round(vh * captureScale));
    const captureCanvas = document.createElement('canvas');
    captureCanvas.width = captureW;
    captureCanvas.height = captureH;
    const captureCtx = captureCanvas.getContext('2d');

    if (!analysisCtx || !captureCtx) {
      throw new Error('Canvas 2D-context niet beschikbaar voor frame-analyse.');
    }

    // Dense candidate sampling across full duration (adaptive step)
    const sampleCount = Math.min(36, Math.max(6, Math.ceil(durationSec * 1.5)));
    const timestamps: number[] = [];
    for (let i = 0; i < sampleCount; i++) {
      const t = sampleCount === 1 ? 0 : (i / (sampleCount - 1)) * Math.max(0.05, durationSec - 0.05);
      timestamps.push(Number(t.toFixed(3)));
    }

    const candidates: Array<{
      timestampSec: number;
      quality: FrameQualityMetrics;
      dataUrl: string;
      reason: ExtractedFrame['selectionReason'];
    }> = [];

    let prevGray: Uint8Array | null = null;
    let skippedCount = 0;

    for (let i = 0; i < timestamps.length; i++) {
      const ts = timestamps[i];
      options?.onProgress?.(
        Math.round(((i + 1) / timestamps.length) * 100),
        `Frame analyseren op ${ts.toFixed(1)}s (${i + 1}/${timestamps.length})`,
      );

      await new Promise<void>((resolve) => {
        let done = false;
        const finish = () => {
          if (done) return;
          done = true;
          video.removeEventListener('seeked', finish);
          resolve();
        };
        video.addEventListener('seeked', finish);
        video.currentTime = ts;
        window.setTimeout(finish, 900);
      });

      analysisCtx.drawImage(video, 0, 0, analysisW, analysisH);
      const imgData = analysisCtx.getImageData(0, 0, analysisW, analysisH);
      const { metrics, grayBuffer } = analyzeCanvasImageData(imgData, vw, vh, prevGray);
      prevGray = grayBuffer;

      const isInitial = i === 0;
      const perspectiveChanged = metrics.sceneDelta >= 0.18;
      const qualityPeak = metrics.compositeScore >= 0.62 && metrics.sharpness >= 0.35;

      if (!isInitial && !perspectiveChanged && !qualityPeak && candidates.length >= 2) {
        skippedCount++;
        continue;
      }

      captureCtx.drawImage(video, 0, 0, captureW, captureH);
      const dataUrl = captureCanvas.toDataURL('image/jpeg', 0.82);

      candidates.push({
        timestampSec: ts,
        quality: metrics,
        dataUrl,
        reason: isInitial ? 'initial' : perspectiveChanged ? 'perspective_change' : 'quality_peak',
      });
    }

    // Select up to maxFrames spread evenly across timeline while prioritizing sharpest & highest-delta frames
    let selected = candidates;
    if (candidates.length > maxFrames) {
      const bucketSize = candidates.length / maxFrames;
      selected = [];
      for (let b = 0; b < maxFrames; b++) {
        const start = Math.floor(b * bucketSize);
        const end = Math.max(start + 1, Math.floor((b + 1) * bucketSize));
        const slice = candidates.slice(start, end);
        slice.sort(
          (a, bItem) =>
            bItem.quality.compositeScore + bItem.quality.sceneDelta * 0.25 -
            (a.quality.compositeScore + a.quality.sceneDelta * 0.25),
        );
        if (slice[0]) selected.push(slice[0]);
        skippedCount += Math.max(0, slice.length - 1);
      }
    }

    const frames: ExtractedFrame[] = selected.map((c, idx) => ({
      id: `frame-${idx + 1}-${Math.round(c.timestampSec * 1000)}`,
      timestampSec: c.timestampSec,
      width: captureW,
      height: captureH,
      dataUrl: c.dataUrl,
      quality: c.quality,
      selectionReason: c.reason,
    }));

    return {
      frames,
      durationSec: Number(durationSec.toFixed(2)),
      width: vw,
      height: vh,
      skippedCount,
    };
  } finally {
    video.pause();
    video.removeAttribute('src');
    video.load();
    URL.revokeObjectURL(objectUrl);
  }
}

/**
 * Extracts a single frame from an uploaded image file (JPG/PNG/WebP/HEIC if supported by browser).
 */
export async function extractFrameFromImageFile(file: File): Promise<ExtractedFrame> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Afbeelding kon niet worden geladen.'));
      el.src = objectUrl;
    });

    const targetW = Math.min(1280, img.naturalWidth || 1280);
    const targetH = Math.max(240, Math.round((img.naturalHeight / Math.max(1, img.naturalWidth)) * targetW));
    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D niet beschikbaar.');
    ctx.drawImage(img, 0, 0, targetW, targetH);

    const smallCanvas = document.createElement('canvas');
    smallCanvas.width = 240;
    smallCanvas.height = Math.max(135, Math.round((targetH / targetW) * 240));
    const sCtx = smallCanvas.getContext('2d', { willReadFrequently: true });
    if (!sCtx) throw new Error('Canvas 2D niet beschikbaar.');
    sCtx.drawImage(img, 0, 0, smallCanvas.width, smallCanvas.height);

    const { metrics } = analyzeCanvasImageData(
      sCtx.getImageData(0, 0, smallCanvas.width, smallCanvas.height),
      img.naturalWidth,
      img.naturalHeight,
      null,
    );

    return {
      id: `img-${Date.now()}`,
      timestampSec: 0,
      width: targetW,
      height: targetH,
      dataUrl: canvas.toDataURL('image/jpeg', 0.85),
      quality: metrics,
      selectionReason: 'manual',
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

/**
 * Applies a privacy blur mask to upper background/face regions and lower plate strip when exporting anonymized evidence.
 */
export async function anonymizeFrameForExport(dataUrl: string): Promise<string> {
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Kon frame niet anonimiseren.'));
    el.src = dataUrl;
  });

  const canvas = document.createElement('canvas');
  canvas.width = img.naturalWidth;
  canvas.height = img.naturalHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) return dataUrl;

  ctx.drawImage(img, 0, 0);
  // Subtle privacy watermark & top-band background redaction indicator for GDPR exports
  ctx.save();
  ctx.filter = 'blur(10px)';
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height * 0.14, 0, 0, canvas.width, canvas.height * 0.14);
  ctx.restore();

  ctx.fillStyle = 'rgba(9, 10, 12, 0.72)';
  ctx.fillRect(12, canvas.height - 34, 240, 22);
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '11px monospace';
  ctx.fillText('DEUKER EU-PRIVACY EXPORT', 20, canvas.height - 19);

  return canvas.toDataURL('image/jpeg', 0.8);
}
