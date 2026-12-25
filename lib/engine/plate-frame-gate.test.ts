import assert from 'node:assert/strict';
import test from 'node:test';
import { computeGuideCropRect, evaluatePlateFrameCandidate } from './plate-frame-gate';

function fillSolid(w: number, h: number, r: number, g: number, b: number): Uint8ClampedArray {
  const buf = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    buf[i * 4] = r;
    buf[i * 4 + 1] = g;
    buf[i * 4 + 2] = b;
    buf[i * 4 + 3] = 255;
  }
  return buf;
}

function makeSyntheticPlate(w: number, h: number): Uint8ClampedArray {
  // Yellow Dutch plate background with dark vertical stroke blocks simulating letters
  const buf = fillSolid(w, h, 240, 195, 20);
  for (let stripe = 0; stripe < 7; stripe++) {
    const xStart = Math.floor(w * (0.12 + stripe * 0.11));
    const xEnd = xStart + Math.max(3, Math.floor(w * 0.04));
    for (let y = Math.floor(h * 0.25); y < Math.floor(h * 0.78); y++) {
      for (let x = xStart; x < xEnd; x++) {
        const p = (y * w + x) * 4;
        buf[p] = 20;
        buf[p + 1] = 20;
        buf[p + 2] = 24;
      }
    }
  }
  return buf;
}

test('computeGuideCropRect stays inside video bounds for portrait and landscape object-cover', () => {
  const portrait = computeGuideCropRect(1280, 720, 360, 260, 0.8, 0.35, 1.25);
  assert.ok(portrait.sx >= 0 && portrait.sy >= 0);
  assert.ok(portrait.sx + portrait.sw <= 1280);
  assert.ok(portrait.sy + portrait.sh <= 720);
  assert.ok(portrait.sw > portrait.sh);

  const tall = computeGuideCropRect(720, 1280, 360, 240, 0.8, 0.35, 1.25);
  assert.ok(tall.sx >= 0 && tall.sy >= 0);
  assert.ok(tall.sx + tall.sw <= 720);
  assert.ok(tall.sy + tall.sh <= 1280);
});

test('evaluatePlateFrameCandidate rejects dark, flat, and moving frames', () => {
  const dark = evaluatePlateFrameCandidate(fillSolid(120, 48, 8, 8, 10), 120, 48);
  assert.equal(dark.ready, false);
  assert.equal(dark.reason, 'too_dark');

  const flatWall = evaluatePlateFrameCandidate(fillSolid(120, 48, 150, 150, 150), 120, 48);
  assert.equal(flatWall.ready, false);

  const plate = makeSyntheticPlate(120, 48);
  const first = evaluatePlateFrameCandidate(plate, 120, 48);
  assert.equal(first.ready, true);

  // Simulate extreme camera movement compared to previous frame signature
  const brightSig = new Uint8Array(first.nextSignature.length).fill(10);
  const moving = evaluatePlateFrameCandidate(plate, 120, 48, brightSig);
  assert.equal(moving.ready, false);
  assert.equal(moving.reason, 'moving');
});

test('evaluatePlateFrameCandidate accepts steady high-contrast plate-like crop', () => {
  const plate = makeSyntheticPlate(160, 60);
  const res1 = evaluatePlateFrameCandidate(plate, 160, 60);
  const res2 = evaluatePlateFrameCandidate(plate, 160, 60, res1.nextSignature);
  assert.equal(res2.ready, true);
  assert.equal(res2.reason, 'ready');
  assert.ok(res2.motionDelta < 1);
});
