import assert from 'node:assert/strict';
import { test } from 'node:test';

import { clampOpening, formatOpening, formatOpeningGround, openingFromPoint, pencilAt } from './compass';

test('the opening steps by half millimetres and stays in range', () => {
  assert.equal(clampOpening(42.3), 42.5);
  assert.equal(clampOpening(42.2), 42);
  assert.equal(clampOpening(0), 2);
  assert.equal(clampOpening(9999), 400);
});

test('dragging the pencil sets the opening in paper mm, whatever the zoom', () => {
  const needle = { x: 100, y: 100 };
  // 4 px per paper mm (zoomed in): 120 px away = 30 mm.
  const o = openingFromPoint(needle, { x: 100, y: 220 }, 4);

  assert.equal(o.radiusMm, 30);
  assert.equal(Math.round(o.angleDeg), 90);

  const p = pencilAt(needle, 30 * 4, o.angleDeg);

  assert.ok(Math.abs(p.x - 100) < 1e-9 && Math.abs(p.y - 220) < 1e-9);
});

test('readouts', () => {
  assert.equal(formatOpening(42.5), '4.25 cm');
  assert.equal(formatOpening(30), '3.0 cm');
  // 1:10,000,000 → 1 mm of paper = 10 km.
  assert.equal(formatOpeningGround(42.5, 10_000_000, 'km'), '425 km');
});
