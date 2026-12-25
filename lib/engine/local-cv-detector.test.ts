import test from 'node:test';
import assert from 'node:assert/strict';
import {
  compareFrameBuffersLocalCV,
  detectDamageInBuffer,
  PixelBuffer,
} from './local-cv-detector';

function makeSolidPanel(w: number, h: number, r: number, g: number, b: number): PixelBuffer {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h * 4; i += 4) {
    data[i] = r;
    data[i + 1] = g;
    data[i + 2] = b;
    data[i + 3] = 255;
  }
  return { data, width: w, height: h };
}

function setPx(buf: PixelBuffer, x: number, y: number, r: number, g: number, b: number) {
  if (x < 0 || y < 0 || x >= buf.width || y >= buf.height) return;
  const i = (y * buf.width + x) * 4;
  buf.data[i] = Math.max(0, Math.min(255, Math.round(r)));
  buf.data[i + 1] = Math.max(0, Math.min(255, Math.round(g)));
  buf.data[i + 2] = Math.max(0, Math.min(255, Math.round(b)));
  buf.data[i + 3] = 255;
}

test('clean uniform metallic panel produces zero false positives', () => {
  const panel = makeSolidPanel(200, 150, 120, 128, 136);
  const res = detectDamageInBuffer(panel);
  assert.equal(res.detections.length, 0);
  assert.equal(res.stats.width, 200);
  assert.equal(res.stats.height, 150);
});

test('smooth sunlight lighting gradient produces zero false positives', () => {
  const panel = makeSolidPanel(200, 150, 100, 105, 112);
  for (let y = 0; y < panel.height; y++) {
    for (let x = 0; x < panel.width; x++) {
      const grad = (x / panel.width) * 70 + (y / panel.height) * 25;
      setPx(panel, x, y, 80 + grad, 85 + grad, 92 + grad);
    }
  }
  const res = detectDamageInBuffer(panel);
  assert.equal(res.detections.length, 0);
});

test('bright specular reflection highlight is masked and produces zero false positives', () => {
  const panel = makeSolidPanel(200, 150, 50, 56, 68);
  // Draw a bright white glossy reflection patch
  for (let y = 60; y <= 78; y++) {
    for (let x = 80; x <= 115; x++) {
      setPx(panel, x, y, 252, 252, 254);
    }
  }
  const res = detectDamageInBuffer(panel);
  assert.equal(res.detections.length, 0);
  assert.ok(res.stats.glarePixelRatio > 0.01);
});

test('linear high-contrast scratch on smooth panel is detected as scratch', () => {
  const panel = makeSolidPanel(240, 180, 75, 82, 92);
  // Draw diagonal scratch (length ~70px, width ~2px, exposed silver primer)
  for (let t = 0; t < 70; t++) {
    const x = 70 + t;
    const y = 65 + Math.round(t * 0.45);
    setPx(panel, x, y, 225, 226, 230);
    setPx(panel, x, y + 1, 215, 217, 222);
  }
  const res = detectDamageInBuffer(panel);
  assert.ok(res.detections.length >= 1, 'expected at least 1 detection for linear scratch');
  const first = res.detections[0];
  assert.ok(
    first.category === 'scratch' || first.category === 'deep_scratch',
    `expected scratch category, got ${first.category}`,
  );
  assert.ok(first.confidence >= 0.42 && first.confidence <= 0.84);
  assert.ok(first.bbox.x < 0.45 && first.bbox.x + first.bbox.width > 0.45);
});

test('bipolar shading dipole on smooth panel is detected as dent', () => {
  const panel = makeSolidPanel(240, 180, 130, 134, 140);
  const cx = 120;
  const cy = 90;
  const r = 16;
  for (let y = cy - r; y <= cy + r; y++) {
    for (let x = cx - r; x <= cx + r; x++) {
      const dx = (x - cx) / r;
      const dy = (y - cy) / r;
      const dist2 = dx * dx + dy * dy;
      if (dist2 <= 1) {
        // Upper-left dark trough, lower-right bright crest (classic dent shading dipole)
        const falloff = 1 - dist2;
        const delta = Math.round(dy * 95 * falloff);
        setPx(panel, x, y, 130 + delta, 134 + delta, 140 + delta);
      }
    }
  }
  const res = detectDamageInBuffer(panel);
  assert.ok(res.detections.length >= 1, 'expected at least 1 detection for dent dipole');
  assert.ok(
    res.detections.some((d) => d.category === 'dent' || d.category === 'large_dent'),
    `expected dent category, got ${res.detections.map((d) => d.category).join(', ')}`,
  );
});

test('localized paint transfer patch is detected', () => {
  const panel = makeSolidPanel(220, 160, 185, 190, 195);
  // Bright red paint transfer scuff on silver door panel
  for (let y = 70; y <= 90; y++) {
    for (let x = 90; x <= 118; x++) {
      setPx(panel, x, y, 190, 42, 36);
    }
  }
  const res = detectDamageInBuffer(panel);
  assert.ok(res.detections.length >= 1, 'expected paint transfer detection');
  assert.ok(
    res.detections.some((d) => d.category === 'paint_transfer' || d.category === 'paint_chip'),
    `expected paint_transfer/paint_chip, got ${res.detections.map((d) => d.category).join(', ')}`,
  );
});

test('frame comparison ignores global brightness shift and flags local visual change', () => {
  const ref = makeSolidPanel(160, 120, 110, 115, 120);
  // Uniform exposure shift (+25) should NOT report change
  const brighterSame = makeSolidPanel(160, 120, 135, 140, 145);
  assert.equal(compareFrameBuffersLocalCV(brighterSame, ref).length, 0);

  // Actual added red sticker / damage patch SHOULD report change
  const changed = makeSolidPanel(160, 120, 122, 127, 132);
  for (let y = 50; y <= 68; y++) {
    for (let x = 60; x <= 82; x++) {
      setPx(changed, x, y, 220, 40, 30);
    }
  }
  const diffs = compareFrameBuffersLocalCV(changed, ref);
  assert.equal(diffs.length, 1);
  assert.equal(diffs[0].category, 'unexpected_visual_change');
  assert.ok(diffs[0].bbox.x < 0.5 && diffs[0].bbox.x + diffs[0].bbox.width > 0.4);
});
