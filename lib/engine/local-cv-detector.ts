import { BoundingBox, DamageSizeClass, RawDetectionCandidate, VehicleSide } from '../types';
import { clamp01 } from './quality-coverage';

export interface PixelBuffer {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

export interface LocalCVRejectedRegion {
  bbox: BoundingBox;
  reason:
    | 'possible_reflection'
    | 'repetitive_texture'
    | 'factory_edge_or_border'
    | 'too_small_or_faint';
  confidence: number;
  explanation: string;
}

export interface LocalCVDetection {
  id: string;
  category:
    | 'scratch'
    | 'deep_scratch'
    | 'dent'
    | 'large_dent'
    | 'paint_transfer'
    | 'paint_chip'
    | 'scuff'
    | 'unexpected_visual_change';
  bbox: BoundingBox;
  confidence: number; // Honest classical CV heuristic score (0..0.84)
  sizeClass: DamageSizeClass;
  reflectionRisk: number;
  isRepetitiveTextureSuspect: boolean;
  description: string;
  metrics: {
    areaPixels: number;
    areaRatio: number;
    eigenRatio: number;
    meanGradMag: number;
    meanAbsDiffY: number;
    meanColorDelta: number;
    dipoleBalance: number;
    glareNeighborRatio: number;
  };
}

export interface LocalCVFrameResult {
  detections: LocalCVDetection[];
  rejected: LocalCVRejectedRegion[];
  stats: {
    width: number;
    height: number;
    glarePixelRatio: number;
    anomalyPixelRatio: number;
    componentsFound: number;
    processingTimeMs: number;
  };
}

export interface LocalCVOptions {
  /** Minimum heuristic score to keep a detection (default 0.42). */
  minConfidence?: number;
  /** Maximum detections returned per frame (default 8). */
  maxDetections?: number;
  /** Sensitivity preset (balanced default reduces false positives on glossy paint). */
  sensitivity?: 'low' | 'balanced' | 'high';
}

function buildIntegralImage(src: Float32Array, width: number, height: number): Float64Array {
  const iw = width + 1;
  const ih = height + 1;
  const integral = new Float64Array(iw * ih);
  for (let y = 1; y <= height; y++) {
    let rowSum = 0;
    const srcOff = (y - 1) * width;
    const curOff = y * iw;
    const prevOff = (y - 1) * iw;
    for (let x = 1; x <= width; x++) {
      rowSum += src[srcOff + (x - 1)];
      integral[curOff + x] = integral[prevOff + x] + rowSum;
    }
  }
  return integral;
}

function boxMean(
  integral: Float64Array,
  width: number,
  height: number,
  x: number,
  y: number,
  radius: number,
): number {
  const iw = width + 1;
  const x0 = Math.max(0, x - radius);
  const y0 = Math.max(0, y - radius);
  const x1 = Math.min(width, x + radius + 1);
  const y1 = Math.min(height, y + radius + 1);
  const area = Math.max(1, (x1 - x0) * (y1 - y0));
  const sum =
    integral[y1 * iw + x1] -
    integral[y0 * iw + x1] -
    integral[y1 * iw + x0] +
    integral[y0 * iw + x0];
  return sum / area;
}

function gaussianSmooth3x3(src: Float32Array, width: number, height: number): Float32Array {
  const out = new Float32Array(width * height);
  for (let y = 0; y < height; y++) {
    const ym = y > 0 ? y - 1 : 0;
    const yp = y < height - 1 ? y + 1 : height - 1;
    for (let x = 0; x < width; x++) {
      const xm = x > 0 ? x - 1 : 0;
      const xp = x < width - 1 ? x + 1 : width - 1;
      const val =
        src[ym * width + xm] +
        2 * src[ym * width + x] +
        src[ym * width + xp] +
        2 * src[y * width + xm] +
        4 * src[y * width + x] +
        2 * src[y * width + xp] +
        src[yp * width + xm] +
        2 * src[yp * width + x] +
        src[yp * width + xp];
      out[y * width + x] = val / 16;
    }
  }
  return out;
}

function dilateBinaryMask(mask: Uint8Array, width: number, height: number, radius: number): Uint8Array {
  const out = new Uint8Array(width * height);
  if (radius <= 0) {
    out.set(mask);
    return out;
  }
  // Separable horizontal then vertical pass
  const tmp = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    const row = y * width;
    for (let x = 0; x < width; x++) {
      if (mask[row + x]) {
        const x0 = Math.max(0, x - radius);
        const x1 = Math.min(width - 1, x + radius);
        for (let k = x0; k <= x1; k++) tmp[row + k] = 1;
      }
    }
  }
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (tmp[y * width + x]) {
        const y0 = Math.max(0, y - radius);
        const y1 = Math.min(height - 1, y + radius);
        for (let k = y0; k <= y1; k++) out[k * width + x] = 1;
      }
    }
  }
  return out;
}

function classifySizeClass(areaRatio: number): DamageSizeClass {
  if (areaRatio >= 0.03) return 'groot';
  if (areaRatio >= 0.008) return 'middelgroot';
  if (areaRatio > 0) return 'klein';
  return 'onbekend';
}

/**
 * Pure deterministic classical Computer Vision damage detector (NO external AI, NO API keys, NO randomness).
 *
 * Pipeline:
 * 1. Luminance + RGB extraction & 3x3 Gaussian smoothing
 * 2. O(1) integral-image local illumination subtraction (removes curved-panel lighting gradients)
 * 3. Sobel gradient magnitude + local edge-density estimation
 * 4. Specular reflection / glare dilation mask & dark-cavity border suppression
 * 5. Multi-cue anomaly detection (linear ridges/scratches, bipolar dent dipoles, chromatic paint discontinuities)
 * 6. Connected-component labeling with PCA eigenvalue elongation & texture/reflection rejection
 */
export function detectDamageInBuffer(
  buffer: PixelBuffer,
  options?: LocalCVOptions,
): LocalCVFrameResult {
  const startedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const { data, width, height } = buffer;
  const pixelCount = width * height;

  if (width < 16 || height < 16 || data.length < pixelCount * 4) {
    return {
      detections: [],
      rejected: [],
      stats: {
        width,
        height,
        glarePixelRatio: 0,
        anomalyPixelRatio: 0,
        componentsFound: 0,
        processingTimeMs: 0,
      },
    };
  }

  const sensitivity = options?.sensitivity ?? 'balanced';
  const minConfidence = options?.minConfidence ?? 0.42;
  const maxDetections = options?.maxDetections ?? 8;

  const sensScale = sensitivity === 'high' ? 0.8 : sensitivity === 'low' ? 1.25 : 1.0;

  // Stage 1: Luminance, chroma (illumination-invariant R-Y, G-Y, B-Y), & glare detection
  const rawY = new Float32Array(pixelCount);
  const chanCr = new Float32Array(pixelCount);
  const chanCg = new Float32Array(pixelCount);
  const chanCb = new Float32Array(pixelCount);
  const rawGlare = new Uint8Array(pixelCount);
  const nonGlareFloat = new Float32Array(pixelCount);
  let glareCount = 0;

  for (let p = 0, i = 0; p < pixelCount; p++, i += 4) {
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    const y = 0.299 * r + 0.587 * g + 0.114 * b;
    rawY[p] = y;
    chanCr[p] = r - y;
    chanCg[p] = g - y;
    chanCb[p] = b - y;

    const sat = Math.max(r, g, b) - Math.min(r, g, b);
    if ((y >= 240 && sat <= 32) || y >= 250) {
      rawGlare[p] = 1;
      nonGlareFloat[p] = 0;
      glareCount++;
    } else {
      nonGlareFloat[p] = 1;
    }
  }

  const glareMask = dilateBinaryMask(
    rawGlare,
    width,
    height,
    Math.max(2, Math.round(Math.min(width, height) * 0.015)),
  );
  const smoothY = gaussianSmooth3x3(rawY, width, height);

  // Build masked channels so specular highlights never bleed into the local panel background
  const maskedY = new Float32Array(pixelCount);
  const maskedCr = new Float32Array(pixelCount);
  const maskedCg = new Float32Array(pixelCount);
  const maskedCb = new Float32Array(pixelCount);
  for (let p = 0; p < pixelCount; p++) {
    const w = nonGlareFloat[p];
    maskedY[p] = smoothY[p] * w;
    maskedCr[p] = chanCr[p] * w;
    maskedCg[p] = chanCg[p] * w;
    maskedCb[p] = chanCb[p] * w;
  }

  // Stage 2: Sobel gradients
  const gradMag = new Float32Array(pixelCount);
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const idx = y * width + x;
      const gx =
        -smoothY[idx - width - 1] +
        smoothY[idx - width + 1] -
        2 * smoothY[idx - 1] +
        2 * smoothY[idx + 1] -
        smoothY[idx + width - 1] +
        smoothY[idx + width + 1];
      const gy =
        -smoothY[idx - width - 1] -
        2 * smoothY[idx - width] -
        smoothY[idx - width + 1] +
        smoothY[idx + width - 1] +
        2 * smoothY[idx + width] +
        smoothY[idx + width + 1];
      gradMag[idx] = Math.hypot(gx, gy) * 0.25;
    }
  }

  const bgRadius = Math.max(7, Math.min(22, Math.round(Math.min(width, height) * 0.085)));
  const coarseRadius = Math.max(bgRadius + 8, Math.min(64, Math.round(Math.min(width, height) * 0.22)));
  const texRadius = Math.max(5, Math.min(14, Math.round(Math.min(width, height) * 0.045)));
  const intW = buildIntegralImage(nonGlareFloat, width, height);
  const intY = buildIntegralImage(maskedY, width, height);
  const intCr = buildIntegralImage(maskedCr, width, height);
  const intCg = buildIntegralImage(maskedCg, width, height);
  const intCb = buildIntegralImage(maskedCb, width, height);
  const intGrad = buildIntegralImage(gradMag, width, height);

  const maskedMean = (integral: Float64Array, x: number, y: number, radius = bgRadius): number => {
    const wSum = boxMean(intW, width, height, x, y, radius);
    if (wSum <= 0.05) return 0;
    return boxMean(integral, width, height, x, y, radius) / wSum;
  };

  const borderMargin = Math.max(3, Math.round(Math.min(width, height) * 0.03));
  const diffYArr = new Float32Array(pixelCount);
  const chromaDeltaArr = new Float32Array(pixelCount);
  const anomalyMask = new Uint8Array(pixelCount);
  let anomalyCount = 0;

  const gradFloor = 24 * sensScale;
  const diffFloor = 20 * sensScale;
  const coarseDiffFloor = 28 * sensScale;
  const chromaFloor = 26 * sensScale;

  for (let y = borderMargin; y < height - borderMargin; y++) {
    for (let x = borderMargin; x < width - borderMargin; x++) {
      const idx = y * width + x;
      if (glareMask[idx]) continue;

      const localMeanY = maskedMean(intY, x, y, bgRadius);
      if (localMeanY < 14) continue;

      const dyFine = smoothY[idx] - localMeanY;
      const coarseMeanY = maskedMean(intY, x, y, coarseRadius);
      const dyCoarse = smoothY[idx] - coarseMeanY;
      const dy = Math.abs(dyCoarse) > Math.abs(dyFine) * 1.35 ? dyCoarse : dyFine;
      diffYArr[idx] = dy;

      const lcr = maskedMean(intCr, x, y, bgRadius);
      const lcg = maskedMean(intCg, x, y, bgRadius);
      const lcb = maskedMean(intCb, x, y, bgRadius);
      const cd = Math.hypot(chanCr[idx] - lcr, chanCg[idx] - lcg, chanCb[idx] - lcb);
      chromaDeltaArr[idx] = cd;

      const gMag = gradMag[idx];
      const localEdge = boxMean(intGrad, width, height, x, y, texRadius);

      const isSharpAnomaly =
        gMag > Math.max(gradFloor, localEdge * 2.15 + 10) && Math.abs(dyFine) > 15 * sensScale;
      const isShadingAnomaly =
        (Math.abs(dyFine) > diffFloor && localEdge < 28) ||
        (Math.abs(dyCoarse) > coarseDiffFloor && localEdge < 22);
      const isChromaAnomaly = cd > chromaFloor && localEdge < 34;

      if (isSharpAnomaly || isShadingAnomaly || isChromaAnomaly) {
        anomalyMask[idx] = 1;
        anomalyCount++;
      }
    }
  }

  const visited = new Uint8Array(pixelCount);
  const queue = new Int32Array(pixelCount);
  const minArea = Math.max(8, Math.round(pixelCount * 0.00018));
  const maxBboxAreaRatio = 0.55;

  interface RawComp {
    bbox: BoundingBox;
    minX: number;
    maxX: number;
    minY: number;
    maxY: number;
    cx: number;
    cy: number;
    area: number;
    areaRatio: number;
    eigenRatio: number;
    meanGradMag: number;
    meanDiffY: number;
    meanAbsDiffY: number;
    maxAbsDiff: number;
    meanChromaDelta: number;
    posRatio: number;
    negRatio: number;
    dipoleBalance: number;
    glareNeighborRatio: number;
    highTextureNeighborRatio: number;
  }

  const rawComps: RawComp[] = [];
  const rejected: LocalCVRejectedRegion[] = [];
  let componentsFound = 0;

  for (let y = borderMargin; y < height - borderMargin; y++) {
    for (let x = borderMargin; x < width - borderMargin; x++) {
      const start = y * width + x;
      if (!anomalyMask[start] || visited[start]) continue;

      let head = 0;
      let tail = 0;
      queue[tail++] = start;
      visited[start] = 1;

      let minX = x;
      let maxX = x;
      let minY = y;
      let maxY = y;
      let sumX = 0;
      let sumY = 0;
      let sumGrad = 0;
      let sumDiffY = 0;
      let sumAbsDiff = 0;
      let maxAbsDiff = 0;
      let sumChroma = 0;
      let posCount = 0;
      let negCount = 0;
      let glareNeighbors = 0;
      let highTexNeighbors = 0;

      while (head < tail) {
        const idx = queue[head++];
        const cx = idx % width;
        const cy = (idx - cx) / width;

        if (cx < minX) minX = cx;
        if (cx > maxX) maxX = cx;
        if (cy < minY) minY = cy;
        if (cy > maxY) maxY = cy;

        sumX += cx;
        sumY += cy;
        sumGrad += gradMag[idx];
        const dy = diffYArr[idx];
        sumDiffY += dy;
        const absDy = Math.abs(dy);
        sumAbsDiff += absDy;
        if (absDy > maxAbsDiff) maxAbsDiff = absDy;
        if (dy > 12) posCount++;
        else if (dy < -12) negCount++;
        sumChroma += chromaDeltaArr[idx];

        const localEdge = boxMean(intGrad, width, height, cx, cy, texRadius);
        if (localEdge > 24) highTexNeighbors++;

        let nearGlare = false;
        for (let ny = Math.max(0, cy - 2); ny <= Math.min(height - 1, cy + 2); ny++) {
          for (let nx = Math.max(0, cx - 2); nx <= Math.min(width - 1, cx + 2); nx++) {
            if (rawGlare[ny * width + nx]) {
              nearGlare = true;
              break;
            }
          }
          if (nearGlare) break;
        }
        if (nearGlare) glareNeighbors++;

        const y0 = Math.max(borderMargin, cy - 1);
        const y1 = Math.min(height - borderMargin - 1, cy + 1);
        const x0 = Math.max(borderMargin, cx - 1);
        const x1 = Math.min(width - borderMargin - 1, cx + 1);
        for (let ny = y0; ny <= y1; ny++) {
          for (let nx = x0; nx <= x1; nx++) {
            const nIdx = ny * width + nx;
            if (anomalyMask[nIdx] && !visited[nIdx]) {
              visited[nIdx] = 1;
              queue[tail++] = nIdx;
            }
          }
        }
      }

      const area = tail;
      if (area < minArea) continue;

      const bw = maxX - minX + 1;
      const bh = maxY - minY + 1;
      const bboxAreaRatio = (bw * bh) / pixelCount;
      const areaRatio = area / pixelCount;

      const spansOuterFrameBand =
        (bw / width > 0.78 && (minY <= borderMargin + 2 || maxY >= height - borderMargin - 3)) ||
        (bh / height > 0.78 && (minX <= borderMargin + 2 || maxX >= width - borderMargin - 3));

      if (bboxAreaRatio > maxBboxAreaRatio || spansOuterFrameBand) {
        rejected.push({
          bbox: {
            x: Number((minX / width).toFixed(4)),
            y: Number((minY / height).toFixed(4)),
            width: Number((bw / width).toFixed(4)),
            height: Number((bh / height).toFixed(4)),
          },
          reason: 'factory_edge_or_border',
          confidence: 0.25,
          explanation: 'Regio beslaat een achtergrondband of groot deel van de beeldrand (lucht, asfalt of voertuigcontour).',
        });
        continue;
      }

      componentsFound++;

      const meanX = sumX / area;
      const meanY = sumY / area;
      let mu20 = 0;
      let mu02 = 0;
      let mu11 = 0;
      for (let i = 0; i < area; i++) {
        const idx = queue[i];
        const dx = (idx % width) - meanX;
        const dy = Math.floor(idx / width) - meanY;
        mu20 += dx * dx;
        mu02 += dy * dy;
        mu11 += dx * dy;
      }
      mu20 /= area;
      mu02 /= area;
      mu11 /= area;

      const common = Math.hypot(mu20 - mu02, 2 * mu11);
      const lambda1 = Math.max(0.5, (mu20 + mu02 + common) / 2);
      const lambda2 = Math.max(0.5, (mu20 + mu02 - common) / 2);
      const eigenRatio = Math.sqrt(lambda1 / lambda2);

      const padX = Math.max(3, Math.round(bw * 0.14));
      const padY = Math.max(3, Math.round(bh * 0.14));
      const bx0 = Math.max(0, minX - padX);
      const by0 = Math.max(0, minY - padY);
      const bx1 = Math.min(width - 1, maxX + padX);
      const by1 = Math.min(height - 1, maxY + padY);

      const posRatio = posCount / area;
      const negRatio = negCount / area;

      rawComps.push({
        bbox: {
          x: Number((bx0 / width).toFixed(4)),
          y: Number((by0 / height).toFixed(4)),
          width: Number(((bx1 - bx0 + 1) / width).toFixed(4)),
          height: Number(((by1 - by0 + 1) / height).toFixed(4)),
        },
        minX: bx0,
        maxX: bx1,
        minY: by0,
        maxY: by1,
        cx: meanX,
        cy: meanY,
        area,
        areaRatio,
        eigenRatio,
        meanGradMag: sumGrad / area,
        meanDiffY: sumDiffY / area,
        meanAbsDiffY: sumAbsDiff / area,
        maxAbsDiff,
        meanChromaDelta: sumChroma / area,
        posRatio,
        negRatio,
        dipoleBalance: Math.min(posRatio, negRatio),
        glareNeighborRatio: glareNeighbors / area,
        highTextureNeighborRatio: highTexNeighbors / area,
      });
    }
  }

  // Stage 5b: Pair adjacent opposing-polarity smooth shading lobes into a single dent dipole
  const paired = new Uint8Array(rawComps.length);
  const combinedComps: RawComp[] = [];
  for (let i = 0; i < rawComps.length; i++) {
    if (paired[i]) continue;
    const a = rawComps[i];
    const aIsPureDark = a.negRatio >= 0.6 && a.posRatio < 0.15 && a.meanChromaDelta < 16 && a.eigenRatio < 3.4;
    const aIsPureBright = a.posRatio >= 0.6 && a.negRatio < 0.15 && a.meanChromaDelta < 16 && a.eigenRatio < 3.4;

    if (aIsPureDark || aIsPureBright) {
      let bestJ = -1;
      let bestDist = Infinity;
      const maxPairDist = Math.max(24, Math.max(a.maxX - a.minX, a.maxY - a.minY) * 1.35);
      for (let j = i + 1; j < rawComps.length; j++) {
        if (paired[j]) continue;
        const b = rawComps[j];
        const oppPolarity = aIsPureDark
          ? b.posRatio >= 0.6 && b.negRatio < 0.15
          : b.negRatio >= 0.6 && b.posRatio < 0.15;
        if (!oppPolarity || b.meanChromaDelta >= 16 || b.eigenRatio >= 3.4) continue;
        const d = Math.hypot(a.cx - b.cx, a.cy - b.cy);
        if (d <= maxPairDist && d < bestDist) {
          bestDist = d;
          bestJ = j;
        }
      }
      if (bestJ !== -1) {
        paired[i] = 1;
        paired[bestJ] = 1;
        const b = rawComps[bestJ];
        const totalArea = a.area + b.area;
        const bx0 = Math.min(a.minX, b.minX);
        const by0 = Math.min(a.minY, b.minY);
        const bx1 = Math.max(a.maxX, b.maxX);
        const by1 = Math.max(a.maxY, b.maxY);
        const posRatio = (a.posRatio * a.area + b.posRatio * b.area) / totalArea;
        const negRatio = (a.negRatio * a.area + b.negRatio * b.area) / totalArea;
        combinedComps.push({
          bbox: {
            x: Number((bx0 / width).toFixed(4)),
            y: Number((by0 / height).toFixed(4)),
            width: Number(((bx1 - bx0 + 1) / width).toFixed(4)),
            height: Number(((by1 - by0 + 1) / height).toFixed(4)),
          },
          minX: bx0,
          maxX: bx1,
          minY: by0,
          maxY: by1,
          cx: (a.cx * a.area + b.cx * b.area) / totalArea,
          cy: (a.cy * a.area + b.cy * b.area) / totalArea,
          area: totalArea,
          areaRatio: totalArea / pixelCount,
          eigenRatio: Math.max(bx1 - bx0 + 1, by1 - by0 + 1) / Math.max(1, Math.min(bx1 - bx0 + 1, by1 - by0 + 1)),
          meanGradMag: (a.meanGradMag * a.area + b.meanGradMag * b.area) / totalArea,
          meanDiffY: (a.meanDiffY * a.area + b.meanDiffY * b.area) / totalArea,
          meanAbsDiffY: (a.meanAbsDiffY * a.area + b.meanAbsDiffY * b.area) / totalArea,
          maxAbsDiff: Math.max(a.maxAbsDiff, b.maxAbsDiff),
          meanChromaDelta: (a.meanChromaDelta * a.area + b.meanChromaDelta * b.area) / totalArea,
          posRatio,
          negRatio,
          dipoleBalance: Math.min(posRatio, negRatio),
          glareNeighborRatio: Math.max(a.glareNeighborRatio, b.glareNeighborRatio),
          highTextureNeighborRatio: Math.max(a.highTextureNeighborRatio, b.highTextureNeighborRatio),
        });
        continue;
      }
    }
    paired[i] = 1;
    combinedComps.push(a);
  }

  // Stage 6: Classification & noise rejection
  const detections: LocalCVDetection[] = [];
  for (const c of combinedComps) {
    if (c.glareNeighborRatio > 0.42) {
      rejected.push({
        bbox: c.bbox,
        reason: 'possible_reflection',
        confidence: clamp01(0.32 + c.meanAbsDiffY / 200),
        explanation: 'Sterke glans/reflectie direct rondom deze regio gedetecteerd (lokale CV-reflectiefilter).',
      });
      continue;
    }

    if (c.highTextureNeighborRatio > 0.58 && c.meanChromaDelta < 28) {
      rejected.push({
        bbox: c.bbox,
        reason: 'repetitive_texture',
        confidence: clamp01(0.28 + c.meanGradMag / 220),
        explanation: 'Omringende zone bevat veel repeterende textuur (zoals bandprofiel, grille of achtergrond).',
      });
      continue;
    }

    let category: LocalCVDetection['category'] = 'scuff';
    let description = '';
    let rawScore = 0.42;

    const isChromaShift = c.meanChromaDelta >= 24;
    const isElongated = c.eigenRatio >= 2.8;
    const isStrongDipole =
      !isChromaShift && c.dipoleBalance >= 0.16 && c.eigenRatio < 3.6 && c.area >= Math.max(18, minArea * 1.5);

    if (isChromaShift) {
      category = c.areaRatio < 0.0045 ? 'paint_chip' : 'paint_transfer';
      rawScore =
        0.44 +
        clamp01((c.meanChromaDelta - 20) / 80) * 0.24 +
        clamp01(c.meanAbsDiffY / 110) * 0.08;
      description = `Lokale kleur-/lakafwijking (${category === 'paint_chip' ? 'steenslag/lakschilfer' : 'lakoverdracht/veeg'}, chroma Δ ${Math.round(c.meanChromaDelta)}). Eigen CV-detectie zonder AI.`;
    } else if (isStrongDipole) {
      category = c.areaRatio >= 0.025 ? 'large_dent' : 'dent';
      rawScore =
        0.45 +
        clamp01(c.dipoleBalance * 1.4) * 0.2 +
        clamp01(c.meanAbsDiffY / 95) * 0.14 +
        clamp01(c.areaRatio * 18) * 0.05;
      description = `Mogelijke ${category === 'large_dent' ? 'grote deuk' : 'deuk'} (lokaal donker-licht schaduwdipoolpatroon, ${Math.round(c.dipoleBalance * 100)}% balans). Controleer fysiek.`;
    } else if (isElongated && c.meanGradMag >= 18) {
      category = c.maxAbsDiff >= 68 && c.meanGradMag >= 30 ? 'deep_scratch' : 'scratch';
      rawScore =
        0.43 +
        clamp01((c.eigenRatio - 2.4) / 6) * 0.18 +
        clamp01(c.meanGradMag / 85) * 0.16 +
        clamp01(c.meanAbsDiffY / 100) * 0.08;
      description = `Mogelijke ${category === 'deep_scratch' ? 'diepe kras' : 'kras'} (langwerpige contrastlijn, verhouding ${c.eigenRatio.toFixed(1)}:1). Eigen CV-detectie zonder AI.`;
    } else {
      category = 'scuff';
      rawScore =
        0.36 +
        clamp01(c.meanAbsDiffY / 90) * 0.16 +
        clamp01(c.meanGradMag / 90) * 0.12 +
        clamp01(c.meanChromaDelta / 80) * 0.08;
      description = 'Lokale oppervlakteafwijking / schaafplek gedetecteerd door eigen CV-analyse.';
    }

    const confidence = Number(
      Math.min(0.84, clamp01(rawScore - c.glareNeighborRatio * 0.18 - c.highTextureNeighborRatio * 0.1)).toFixed(2),
    );

    if (confidence < minConfidence) {
      rejected.push({
        bbox: c.bbox,
        reason: 'too_small_or_faint',
        confidence,
        explanation: `Contrastscore (${Math.round(confidence * 100)}%) ligt onder de lokale CV-drempel (${Math.round(minConfidence * 100)}%).`,
      });
      continue;
    }

    detections.push({
      id: `cv-${detections.length + 1}`,
      category,
      bbox: c.bbox,
      confidence,
      sizeClass: classifySizeClass(c.areaRatio),
      reflectionRisk: Number(clamp01(c.glareNeighborRatio * 1.4).toFixed(2)),
      isRepetitiveTextureSuspect: c.highTextureNeighborRatio > 0.45,
      description,
      metrics: {
        areaPixels: c.area,
        areaRatio: Number(c.areaRatio.toFixed(5)),
        eigenRatio: Number(c.eigenRatio.toFixed(2)),
        meanGradMag: Number(c.meanGradMag.toFixed(1)),
        meanAbsDiffY: Number(c.meanAbsDiffY.toFixed(1)),
        meanColorDelta: Number(c.meanChromaDelta.toFixed(1)),
        dipoleBalance: Number(c.dipoleBalance.toFixed(2)),
        glareNeighborRatio: Number(c.glareNeighborRatio.toFixed(2)),
      },
    });
  }

  // Merge closely overlapping CV detections so a single scratch split by glare doesn't count twice
  detections.sort((a, b) => b.confidence - a.confidence);
  const merged: LocalCVDetection[] = [];
  for (const cand of detections) {
    const existing = merged.find((m) => {
      const ix1 = Math.max(m.bbox.x, cand.bbox.x);
      const iy1 = Math.max(m.bbox.y, cand.bbox.y);
      const ix2 = Math.min(m.bbox.x + m.bbox.width, cand.bbox.x + cand.bbox.width);
      const iy2 = Math.min(m.bbox.y + m.bbox.height, cand.bbox.y + cand.bbox.height);
      const inter = Math.max(0, ix2 - ix1) * Math.max(0, iy2 - iy1);
      const minA = Math.min(m.bbox.width * m.bbox.height, cand.bbox.width * cand.bbox.height);
      return minA > 0 && inter / minA >= 0.35;
    });
    if (existing) {
      const x1 = Math.min(existing.bbox.x, cand.bbox.x);
      const y1 = Math.min(existing.bbox.y, cand.bbox.y);
      const x2 = Math.max(existing.bbox.x + existing.bbox.width, cand.bbox.x + cand.bbox.width);
      const y2 = Math.max(existing.bbox.y + existing.bbox.height, cand.bbox.y + cand.bbox.height);
      existing.bbox = {
        x: Number(x1.toFixed(4)),
        y: Number(y1.toFixed(4)),
        width: Number((x2 - x1).toFixed(4)),
        height: Number((y2 - y1).toFixed(4)),
      };
    } else {
      merged.push(cand);
    }
  }

  const finalDetections = merged.slice(0, maxDetections);
  const endedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();

  return {
    detections: finalDetections,
    rejected,
    stats: {
      width,
      height,
      glarePixelRatio: Number((glareCount / Math.max(1, pixelCount)).toFixed(4)),
      anomalyPixelRatio: Number((anomalyCount / Math.max(1, pixelCount)).toFixed(4)),
      componentsFound,
      processingTimeMs: Math.max(0, Math.round(endedAt - startedAt)),
    },
  };
}

/**
 * Pure brightness-normalized frame comparison (NO AI).
 * Detects localized visual changes between a reference frame and a current frame of the same dimensions,
 * compensating for global exposure/lighting shifts and ignoring specular glare.
 */
export function compareFrameBuffersLocalCV(
  current: PixelBuffer,
  reference: PixelBuffer,
  threshold = 38,
): LocalCVDetection[] {
  const width = Math.min(current.width, reference.width);
  const height = Math.min(current.height, reference.height);
  const pixelCount = width * height;
  if (width < 16 || height < 16) return [];

  const curY = new Float32Array(pixelCount);
  const refY = new Float32Array(pixelCount);
  let sumCur = 0;
  let sumRef = 0;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const p = y * width + x;
      const ci = (y * current.width + x) * 4;
      const ri = (y * reference.width + x) * 4;
      const cy = 0.299 * current.data[ci] + 0.587 * current.data[ci + 1] + 0.114 * current.data[ci + 2];
      const ry = 0.299 * reference.data[ri] + 0.587 * reference.data[ri + 1] + 0.114 * reference.data[ri + 2];
      curY[p] = cy;
      refY[p] = ry;
      sumCur += cy;
      sumRef += ry;
    }
  }

  const meanShift = sumCur / pixelCount - sumRef / pixelCount;
  const diffMask = new Uint8Array(pixelCount);
  const diffVals = new Float32Array(pixelCount);
  const border = 2;

  for (let y = border; y < height - border; y++) {
    for (let x = border; x < width - border; x++) {
      const p = y * width + x;
      const ci = (y * current.width + x) * 4;
      const ri = (y * reference.width + x) * 4;
      // Skip pixels saturated in either image (glare)
      if (curY[p] >= 245 || refY[p] >= 245) continue;
      const lumDiff = Math.abs(curY[p] - meanShift - refY[p]);
      const rgbDiff =
        (Math.abs(current.data[ci] - reference.data[ri]) +
          Math.abs(current.data[ci + 1] - reference.data[ri + 1]) +
          Math.abs(current.data[ci + 2] - reference.data[ri + 2])) /
        3;
      const score = Math.max(lumDiff, rgbDiff * 0.85);
      if (score >= threshold) {
        diffMask[p] = 1;
        diffVals[p] = score;
      }
    }
  }

  const visited = new Uint8Array(pixelCount);
  const queue = new Int32Array(pixelCount);
  const minArea = Math.max(12, Math.round(pixelCount * 0.0008));
  const results: LocalCVDetection[] = [];

  for (let y = border; y < height - border; y++) {
    for (let x = border; x < width - border; x++) {
      const start = y * width + x;
      if (!diffMask[start] || visited[start]) continue;

      let head = 0;
      let tail = 0;
      queue[tail++] = start;
      visited[start] = 1;

      let minX = x;
      let maxX = x;
      let minY = y;
      let maxY = y;
      let sumScore = 0;

      while (head < tail) {
        const idx = queue[head++];
        const cx = idx % width;
        const cy = (idx - cx) / width;
        if (cx < minX) minX = cx;
        if (cx > maxX) maxX = cx;
        if (cy < minY) minY = cy;
        if (cy > maxY) maxY = cy;
        sumScore += diffVals[idx];

        const y0 = Math.max(border, cy - 1);
        const y1 = Math.min(height - border - 1, cy + 1);
        const x0 = Math.max(border, cx - 1);
        const x1 = Math.min(width - border - 1, cx + 1);
        for (let ny = y0; ny <= y1; ny++) {
          for (let nx = x0; nx <= x1; nx++) {
            const nIdx = ny * width + nx;
            if (diffMask[nIdx] && !visited[nIdx]) {
              visited[nIdx] = 1;
              queue[tail++] = nIdx;
            }
          }
        }
      }

      if (tail < minArea) continue;
      const bw = maxX - minX + 1;
      const bh = maxY - minY + 1;
      const areaRatio = tail / pixelCount;
      // Ignore massive global shift (camera moved to completely different angle)
      if (areaRatio > 0.45) continue;

      const meanDiff = sumScore / tail;
      const conf = Number(Math.min(0.82, clamp01(0.42 + (meanDiff - threshold) / 140)).toFixed(2));

      results.push({
        id: `cvdiff-${results.length + 1}`,
        category: 'unexpected_visual_change',
        bbox: {
          x: Number((minX / width).toFixed(4)),
          y: Number((minY / height).toFixed(4)),
          width: Number((bw / width).toFixed(4)),
          height: Number((bh / height).toFixed(4)),
        },
        confidence: conf,
        sizeClass: classifySizeClass(areaRatio),
        reflectionRisk: 0,
        isRepetitiveTextureSuspect: false,
        description: `Visueel verschil t.o.v. referentiebeeld (gem. Δ ${Math.round(meanDiff)}, genormaliseerd voor belichting).`,
        metrics: {
          areaPixels: tail,
          areaRatio: Number(areaRatio.toFixed(5)),
          eigenRatio: Number((Math.max(bw, bh) / Math.max(1, Math.min(bw, bh))).toFixed(2)),
          meanGradMag: 0,
          meanAbsDiffY: Number(meanDiff.toFixed(1)),
          meanColorDelta: Number(meanDiff.toFixed(1)),
          dipoleBalance: 0,
          glareNeighborRatio: 0,
        },
      });
    }
  }

  return results.sort((a, b) => b.confidence - a.confidence).slice(0, 6);
}

/**
 * Converts LocalCVDetection items into the shared RawDetectionCandidate pipeline format.
 * Assigns conservative placeholder part/side unless AI or user explicitly identified the part.
 */
export function localCVDetectionsToCandidates(params: {
  frameId: string;
  timestampSec: number;
  detections: LocalCVDetection[];
  defaultPartId?: string;
  defaultSide?: VehicleSide;
}): RawDetectionCandidate[] {
  return params.detections.map((d, idx) => ({
    id: `local-${params.frameId}-${idx + 1}`,
    frameId: params.frameId,
    timestampSec: params.timestampSec,
    partId: params.defaultPartId ?? 'front_bumper',
    side: params.defaultSide ?? 'front',
    category: d.category,
    bbox: d.bbox,
    confidence: d.confidence,
    description: d.description,
    isTireOrRimNoiseSuspect: false,
    reflectionRisk: d.reflectionRisk,
    sizeClass: d.sizeClass,
    sizeConfidence: 'geen_fysieke_schaal',
  }));
}

/**
 * Browser helper: decodes a frame dataUrl onto a fast offscreen canvas and runs local CV detection.
 */
export async function detectDamageFromFrameDataUrl(
  dataUrl: string,
  options?: LocalCVOptions & { analysisWidth?: number },
): Promise<LocalCVFrameResult> {
  if (typeof document === 'undefined') {
    throw new Error('Canvas-analyse is alleen beschikbaar in de browser.');
  }
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Frame kon niet worden geladen voor lokale CV-analyse.'));
    el.src = dataUrl;
  });

  const targetW = Math.min(options?.analysisWidth ?? 320, Math.max(64, img.naturalWidth || 320));
  const targetH = Math.max(
    48,
    Math.round(((img.naturalHeight || 180) / Math.max(1, img.naturalWidth || 320)) * targetW),
  );
  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    throw new Error('Canvas 2D-context niet beschikbaar.');
  }
  ctx.drawImage(img, 0, 0, targetW, targetH);
  const imgData = ctx.getImageData(0, 0, targetW, targetH);

  return detectDamageInBuffer(
    { data: imgData.data, width: imgData.width, height: imgData.height },
    options,
  );
}
