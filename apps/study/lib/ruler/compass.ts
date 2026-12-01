// Pure drawing-compass maths. The compass lives on the PAPER: the needle is a paper position (mm from the
// board origin) and the opening is paper mm, so panning or zooming the board never slides the needle off a
// station or changes the circle. The pencil's direction is a screen angle (degrees clockwise from +x).
import type { GroundUnit } from './preset';

import { groundPerPaperMm } from './preset';

export interface CompassState {
  needle: { xMm: number; yMm: number };
  /** The opening (needle to pencil), in mm of paper. */
  radiusMm: number;
  angleDeg: number;
}

/** The opening moves in half-millimetre steps, like reading a paper ruler. */
export const OPENING_STEP_MM = 0.5;
export const MIN_OPENING_MM = 2;
export const MAX_OPENING_MM = 400;

export const clampOpening = (mm: number): number =>
  Math.min(MAX_OPENING_MM, Math.max(MIN_OPENING_MM, Math.round(mm / OPENING_STEP_MM) * OPENING_STEP_MM));

/** Where the pencil sits (root px) for a needle at `needle` (root px) and an opening of `radiusPx`. */
export function pencilAt(needle: { x: number; y: number }, radiusPx: number, angleDeg: number) {
  const r = (angleDeg * Math.PI) / 180;

  return { x: needle.x + Math.cos(r) * radiusPx, y: needle.y + Math.sin(r) * radiusPx };
}

/** Dragging the pencil to `p` (root px): the new opening (paper mm, stepped) and direction. */
export function openingFromPoint(needle: { x: number; y: number }, p: { x: number; y: number }, pxPerPaperMm: number) {
  const dx = p.x - needle.x;
  const dy = p.y - needle.y;

  return {
    radiusMm: clampOpening(Math.hypot(dx, dy) / (pxPerPaperMm || 1)),
    angleDeg: (Math.atan2(dy, dx) * 180) / Math.PI,
  };
}

/** «4.25 cm» — the opening as a ruler shows it. */
export function formatOpening(mm: number): string {
  const cm = Math.round(mm * 100) / 1000;

  return `${cm.toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 2 })} cm`;
}

/** The opening as ground distance on a map of scale 1:`scale` (e.g. «425 km»). */
export function formatOpeningGround(mm: number, scale: number, unit: GroundUnit): string {
  const value = mm * groundPerPaperMm(scale, unit);
  const digits = value >= 100 ? 0 : value >= 10 ? 1 : 2;

  return `${value.toLocaleString('en-US', { maximumFractionDigits: digits })} ${unit}`;
}
