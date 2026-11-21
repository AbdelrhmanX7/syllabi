import assert from 'node:assert/strict';
import { test } from 'node:test';

import { armFromPoint, bearingOf, hitsProtractor, paperAngle, protractorEdges, quadrantOf } from './protractor';

const pose = { cx: 100, cy: 100, angle: 0 };

test('half protractor hit: arc side and the strip under the baseline only', () => {
  assert.equal(hitsProtractor(pose, 'half', 50, 10, { x: 100, y: 60 }), true);
  assert.equal(hitsProtractor(pose, 'half', 50, 10, { x: 100, y: 105 }), true);
  assert.equal(hitsProtractor(pose, 'half', 50, 10, { x: 100, y: 130 }), false);
  assert.equal(hitsProtractor(pose, 'half', 50, 10, { x: 145, y: 60 }), false);
  assert.equal(hitsProtractor(pose, 'full', 50, 10, { x: 100, y: 130 }), true);
});

test('arm reads like a paper protractor (screen y is down)', () => {
  // Straight up from the centre is 90°, up-right 45°.
  assert.equal(paperAngle(armFromPoint(pose, 'half', { x: 100, y: 40 })), 90);
  assert.equal(paperAngle(armFromPoint(pose, 'half', { x: 150, y: 50 })), 45);
  assert.equal(paperAngle(armFromPoint(pose, 'half', { x: 40, y: 99.9 })), 180);
  // Below the baseline sticks to the nearer end.
  assert.equal(paperAngle(armFromPoint(pose, 'half', { x: 150, y: 120 })), 0);
  assert.equal(paperAngle(armFromPoint(pose, 'half', { x: 50, y: 120 })), 180);
});

test('arm turns with the protractor', () => {
  const turned = { cx: 100, cy: 100, angle: 90 };

  // Turned 90° clockwise, its «up» points to screen right.
  assert.equal(paperAngle(armFromPoint(turned, 'half', { x: 160, y: 100 })), 90);
});

test('bearings and quadrant readings', () => {
  assert.equal(bearingOf(armFromPoint(pose, 'full', { x: 100, y: 40 })), 0);
  assert.equal(bearingOf(armFromPoint(pose, 'full', { x: 160, y: 100 })), 90);
  assert.equal(bearingOf(armFromPoint(pose, 'full', { x: 100, y: 160 })), 180);
  assert.equal(quadrantOf(35), 'N35°E');
  assert.equal(quadrantOf(120), 'S60°E');
  assert.equal(quadrantOf(200), 'S20°W');
  assert.equal(quadrantOf(300), 'N60°W');
  assert.equal(quadrantOf(360), 'N');
});

test('edges: baseline + arm in half mode, a full diameter arm in full mode', () => {
  const half = protractorEdges(pose, 'half', 50, 270);

  assert.equal(half.length, 2);
  assert.deepEqual(half[0]!.map((p) => [Math.round(p.x), Math.round(p.y)]), [[50, 100], [150, 100]]);
  assert.deepEqual(half[1]!.map((p) => [Math.round(p.x), Math.round(p.y)]), [[100, 100], [100, 50]]);

  const full = protractorEdges(pose, 'full', 50, 270);

  assert.equal(full.length, 1);
  assert.deepEqual(full[0]!.map((p) => [Math.round(p.x), Math.round(p.y)]), [[100, 150], [100, 50]]);
});
