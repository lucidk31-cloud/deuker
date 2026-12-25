import { BoundingBox } from '../types';

export interface RawModelBboxInput {
  /** Gemini native bounding box: [ymin, xmin, ymax, xmax] in 0..1000 (or 0..1) */
  box_2d?: number[] | null;
  x?: number | null;
  y?: number | null;
  width?: number | null;
  height?: number | null;
}

function clamp(v: number, lo: number, hi: number): number {
  if (!Number.isFinite(v)) return lo;
  return Math.max(lo, Math.min(hi, v));
}

export function normalizeModelBoundingBox(input: RawModelBboxInput): BoundingBox {
  const minSize = 0.03;

  if (Array.isArray(input.box_2d) && input.box_2d.length === 4) {
    const nums = input.box_2d.map((n) => Number(n));
    if (nums.every((n) => Number.isFinite(n))) {
      const maxVal = Math.max(...nums.map((n) => Math.abs(n)));
      const scale = maxVal > 1.5 ? 1000 : 1;
      const rawY1 = clamp(nums[0] / scale, 0, 1);
      const rawX1 = clamp(nums[1] / scale, 0, 1);
      const rawY2 = clamp(nums[2] / scale, 0, 1);
      const rawX2 = clamp(nums[3] / scale, 0, 1);

      const x1 = Math.min(rawX1, rawX2);
      const x2 = Math.max(rawX1, rawX2);
      const y1 = Math.min(rawY1, rawY2);
      const y2 = Math.max(rawY1, rawY2);

      const width = clamp(Math.max(minSize, x2 - x1), minSize, 1);
      const height = clamp(Math.max(minSize, y2 - y1), minSize, 1);
      const x = clamp(x1, 0, 1 - width);
      const y = clamp(y1, 0, 1 - height);

      return {
        x: Number(x.toFixed(4)),
        y: Number(y.toFixed(4)),
        width: Number(width.toFixed(4)),
        height: Number(height.toFixed(4)),
      };
    }
  }

  const rx = Number(input.x);
  const ry = Number(input.y);
  const rw = Number(input.width);
  const rh = Number(input.height);
  if ([rx, ry, rw, rh].every((n) => Number.isFinite(n))) {
    const maxVal = Math.max(Math.abs(rx), Math.abs(ry), Math.abs(rw), Math.abs(rh));
    const scale = maxVal > 100.5 ? 1000 : maxVal > 1.5 ? 100 : 1;
    const width = clamp(Math.max(minSize, rw / scale), minSize, 1);
    const height = clamp(Math.max(minSize, rh / scale), minSize, 1);
    const x = clamp(rx / scale, 0, 1 - width);
    const y = clamp(ry / scale, 0, 1 - height);
    return {
      x: Number(x.toFixed(4)),
      y: Number(y.toFixed(4)),
      width: Number(width.toFixed(4)),
      height: Number(height.toFixed(4)),
    };
  }

  return { x: 0.25, y: 0.25, width: 0.2, height: 0.2 };
}

export async function cropCandidatePatchFromDataUrl(
  frameDataUrl: string,
  bbox: BoundingBox,
  options?: { maxDim?: number; contextMultiplier?: number },
): Promise<string> {
  if (typeof document === 'undefined') {
    return frameDataUrl;
  }

  const maxDim = options?.maxDim ?? 640;
  const ctxMult = options?.contextMultiplier ?? 2.2;

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Kon bronframe niet laden voor close-up verificatie.'));
    el.src = frameDataUrl;
  });

  const iw = img.naturalWidth || 1280;
  const ih = img.naturalHeight || 720;

  const bx = clamp(bbox.x, 0, 0.97) * iw;
  const by = clamp(bbox.y, 0, 0.97) * ih;
  const bw = clamp(bbox.width, 0.03, 1) * iw;
  const bh = clamp(bbox.height, 0.03, 1) * ih;

  const cx = bx + bw / 2;
  const cy = by + bh / 2;

  const cropW = Math.min(iw, Math.max(bw * ctxMult, Math.min(iw, ih) * 0.28));
  const cropH = Math.min(ih, Math.max(bh * ctxMult, Math.min(iw, ih) * 0.28));

  const sx = clamp(cx - cropW / 2, 0, Math.max(0, iw - cropW));
  const sy = clamp(cy - cropH / 2, 0, Math.max(0, ih - cropH));

  const scale = Math.min(1, maxDim / Math.max(cropW, cropH));
  const outW = Math.max(160, Math.round(cropW * scale));
  const outH = Math.max(160, Math.round(cropH * scale));

  const canvas = document.createElement('canvas');
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext('2d');
  if (!ctx) return frameDataUrl;

  ctx.drawImage(img, sx, sy, cropW, cropH, 0, 0, outW, outH);

  const relX = (bx - sx) * scale;
  const relY = (by - sy) * scale;
  const relW = bw * scale;
  const relH = bh * scale;

  ctx.save();
  ctx.strokeStyle = '#FF6A00';
  ctx.lineWidth = Math.max(2, Math.round(Math.min(outW, outH) * 0.005));
  ctx.setLineDash([8, 5]);
  ctx.strokeRect(
    Math.max(1, relX),
    Math.max(1, relY),
    Math.max(12, Math.min(outW - relX - 1, relW)),
    Math.max(12, Math.min(outH - relY - 1, relH)),
  );
  ctx.restore();

  return canvas.toDataURL('image/jpeg', 0.9);
}
