import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeModelBoundingBox } from './bbox-utils';

test('normalizeModelBoundingBox converts Gemini native box_2d [ymin, xmin, ymax, xmax] in 0..1000', () => {
  const box = normalizeModelBoundingBox({ box_2d: [200, 100, 500, 600] });
  assert.equal(box.x, 0.1);
  assert.equal(box.y, 0.2);
  assert.equal(box.width, 0.5);
  assert.equal(box.height, 0.3);
});

test('normalizeModelBoundingBox handles 0..1 box_2d, inverted coordinates, and legacy xywh in 0..1000', () => {
  const inverted = normalizeModelBoundingBox({ box_2d: [0.8, 0.7, 0.4, 0.2] });
  assert.equal(inverted.x, 0.2);
  assert.equal(inverted.y, 0.4);
  assert.equal(inverted.width, 0.5);
  assert.equal(inverted.height, 0.4);

  const legacy1000 = normalizeModelBoundingBox({ x: 250, y: 300, width: 400, height: 200 });
  assert.equal(legacy1000.x, 0.25);
  assert.equal(legacy1000.y, 0.3);
  assert.equal(legacy1000.width, 0.4);
  assert.equal(legacy1000.height, 0.2);
});
