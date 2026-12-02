import assert from 'node:assert/strict';
import { test } from 'node:test';

import { snapStrokeToCircle, snapStrokeToEdges } from './rulerSnap';

const circle = { c: { x: 100, y: 100 }, r: 50, tolerance: 6 };
const arcPoints = (fromDeg: number, toDeg: number, wobble = 0) => {
  const out: { x: number; y: number }[] = [];
  const step = fromDeg <= toDeg ? 2 : -2;

  for (let d = fromDeg; step > 0 ? d <= toDeg : d >= toDeg; d += step) {
    const r = 50 + (d % 4 === 0 ? wobble : -wobble);
    const t = (d * Math.PI) / 180;

    out.push({ x: 100 + Math.cos(t) * r, y: 100 + Math.sin(t) * r });
  }

  return out;
};

test('a wobbly stroke along the compass circle commits as a clean arc in its own direction', () => {
  const snap = snapStrokeToCircle(arcPoints(0, 90, 3), circle, 24);

  assert.ok(snap);
  assert.equal(snap.closed, false);
  for (const p of snap.points) assert.ok(Math.abs(Math.hypot(p.x - 100, p.y - 100) - 50) < 1e-9, 'every point is on the circle');
  assert.ok(Math.abs(snap.points[0]!.x - 150) < 1e-6 && Math.abs(snap.points[0]!.y - 100) < 1e-6, 'starts where the pen began');
  const last = snap.points[snap.points.length - 1]!;

  assert.ok(Math.abs(last.x - 100) < 1e-6 && Math.abs(last.y - 150) < 1e-6, 'ends where the pen lifted');
});

test('drawn the other way round, the arc runs the other way', () => {
  const snap = snapStrokeToCircle(arcPoints(90, 0), circle, 24);

  assert.ok(snap);
  assert.ok(Math.abs(snap.points[0]!.y - 150) < 1e-6);
});

test('an arc across the ±180° seam is not split', () => {
  const snap = snapStrokeToCircle(arcPoints(150, 210), circle, 24);

  assert.ok(snap);
  assert.equal(snap.closed, false);
  const xs = snap.points.map((p) => p.x);

  assert.ok(Math.max(...xs) < 100, 'stays on the left side of the circle');
});

test('most of a turn becomes the whole circle', () => {
  const snap = snapStrokeToCircle(arcPoints(10, 350), circle, 24);

  assert.ok(snap);
  assert.equal(snap.closed, true);
});

test('a stroke that leaves the circle, or a tiny one, is not snapped', () => {
  assert.equal(snapStrokeToCircle([{ x: 150, y: 100 }, { x: 170, y: 120 }, { x: 190, y: 140 }], circle, 24), null);
  assert.equal(snapStrokeToCircle(arcPoints(0, 10), circle, 24), null);
});

test('straight-edge snapping still works', () => {
  const edge = { a: { x: 0, y: 0 }, b: { x: 200, y: 0 }, length: 200, tolerance: 5 };
  const snap = snapStrokeToEdges([{ x: 10, y: 2 }, { x: 60, y: -2 }, { x: 120, y: 1 }], [edge], 24);

  assert.deepEqual(snap, { from: { x: 10, y: 0 }, to: { x: 120, y: 0 } });
});

test('a wobbly hand-traced arc still snaps, with a few stray samples', () => {
  const wobbly = arcPoints(0, 120).map((p, i) => {
    const k = i % 7 === 3 ? 1.2 : 1 + Math.sin(i) * 0.04;

    return { x: circle.c.x + (p.x - circle.c.x) * k, y: circle.c.y + (p.y - circle.c.y) * k };
  });
  const snap = snapStrokeToCircle(wobbly, circle, 24);

  assert.ok(snap);
  assert.equal(snap.closed, false);
});
