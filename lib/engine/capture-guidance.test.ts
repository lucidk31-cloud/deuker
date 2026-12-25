import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeBufferDelta,
  computeSpatialFramingStats,
  evaluateGuidedCaptureFrame,
  FULL_WALKAROUND_STEPS,
} from './capture-guidance';
import { FrameQualityMetrics } from '../types';

const GOOD_METRICS: FrameQualityMetrics = {
  sharpness: 0.68,
  exposure: 0.82,
  meanBrightness: 132,
  motionBlur: 0.14,
  reflectionScore: 0.12,
  occlusionScore: 0.05,
  effectiveResolution: 1,
  sceneDelta: 0.04,
  compositeScore: 0.84,
  coachingHints: [],
};

test('FULL_WALKAROUND_STEPS covers all 4 sides in 8 logical angles', () => {
  assert.equal(FULL_WALKAROUND_STEPS.length, 8);
  const sides = new Set(FULL_WALKAROUND_STEPS.map((s) => s.side));
  assert.ok(sides.has('front'));
  assert.ok(sides.has('left'));
  assert.ok(sides.has('rear'));
  assert.ok(sides.has('right'));
});

test('evaluateGuidedCaptureFrame locks readyToHold=true when sharp, steady, well-lit, and centered', () => {
  const res = evaluateGuidedCaptureFrame({
    metrics: GOOD_METRICS,
    framing: {
      centerEdge: 0.55,
      leftEdge: 0.42,
      rightEdge: 0.44,
      topEdge: 0.25,
      bottomEdge: 0.3,
      topBrightRatio: 0.15,
      bottomFlatRatio: 0.2,
    },
    rollDeg: 2,
  });
  assert.equal(res.readyToHold, true);
  assert.equal(res.direction, 'none');
  assert.match(res.primaryMessage, /Houd stil/i);
});

test('evaluateGuidedCaptureFrame gives directional coaching for sky tilt, off-center, motion, and darkness', () => {
  const skyRes = evaluateGuidedCaptureFrame({
    metrics: GOOD_METRICS,
    framing: {
      centerEdge: 0.3,
      leftEdge: 0.25,
      rightEdge: 0.25,
      topEdge: 0.06,
      bottomEdge: 0.42,
      topBrightRatio: 0.82,
      bottomFlatRatio: 0.1,
    },
  });
  assert.equal(skyRes.readyToHold, false);
  assert.equal(skyRes.direction, 'down');

  const moveRes = evaluateGuidedCaptureFrame({
    metrics: { ...GOOD_METRICS, sceneDelta: 0.32, motionBlur: 0.65 },
    framing: {
      centerEdge: 0.5,
      leftEdge: 0.4,
      rightEdge: 0.4,
      topEdge: 0.2,
      bottomEdge: 0.2,
      topBrightRatio: 0.1,
      bottomFlatRatio: 0.1,
    },
  });
  assert.equal(moveRes.readyToHold, false);
  assert.equal(moveRes.direction, 'steady');

  const darkRes = evaluateGuidedCaptureFrame({
    metrics: { ...GOOD_METRICS, meanBrightness: 25, exposure: 0.15 },
    framing: {
      centerEdge: 0.5,
      leftEdge: 0.4,
      rightEdge: 0.4,
      topEdge: 0.2,
      bottomEdge: 0.2,
      topBrightRatio: 0,
      bottomFlatRatio: 0,
    },
  });
  assert.equal(darkRes.readyToHold, false);
  assert.match(darkRes.primaryMessage, /donker/i);
});

test('computeSpatialFramingStats and computeBufferDelta react accurately to image contrast and movement', () => {
  const w = 80;
  const h = 48;
  const flat = new Uint8Array(w * h).fill(120);
  const flatStats = computeSpatialFramingStats(flat, w, h);
  assert.equal(flatStats.centerEdge, 0);

  const textured = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      textured[y * w + x] = (x + y) % 2 === 0 ? 70 : 180;
    }
  }
  const texStats = computeSpatialFramingStats(textured, w, h);
  assert.ok(texStats.centerEdge > 0.5);
  assert.equal(computeBufferDelta(flat, flat), 0);
  assert.ok(computeBufferDelta(flat, textured) > 0.5);
});
