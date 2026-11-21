// Pure protractor maths. Same plane as the ruler (board-root screen px). The pose's `(cx, cy)` is the
// protractor's centre point (where the baseline meets the crosshair) and `angle` turns it clockwise.
//
// The arm is stored as a LOCAL screen angle `phi`: degrees clockwise from the protractor's own +x
// (the right end of the baseline), so it turns with the protractor.
import type { Pt, RulerPose } from './geometry';

import { toLocal, toPlane } from './geometry';

export type ProtractorMode = 'half' | 'full';

const wrap360 = (a: number) => ((a % 360) + 360) % 360;

/** Is `p` on the protractor? Half: the half-disc above the baseline plus the strip `below` px under it. */
export function hitsProtractor(pose: RulerPose, mode: ProtractorMode, radius: number, below: number, p: Pt, slack = 0): boolean {
  const l = toLocal(pose, p);

  if (mode === 'full') return Math.hypot(l.x, l.y) <= radius + slack;

  return Math.abs(l.x) <= radius + slack && l.y <= below + slack && (l.y >= 0 || Math.hypot(l.x, l.y) <= radius + slack);
}

/** Local arm angle (clockwise from the baseline's right end) of a plane point. */
export function localAngleOf(pose: RulerPose, p: Pt): number {
  const l = toLocal(pose, p);

  return wrap360((Math.atan2(l.y, l.x) * 180) / Math.PI);
}

/**
 * The arm angle a finger asks for: whole degrees; in half mode kept on the arc (0–180 read like paper, so
 * a finger dragged below the baseline sticks to the nearer end).
 */
export function armFromPoint(pose: RulerPose, mode: ProtractorMode, p: Pt): number {
  const phi = Math.round(localAngleOf(pose, p)) % 360;

  if (mode === 'full') return phi;

  // Above the baseline is phi in [180, 360] (screen y is down).
  if (phi === 0 || phi >= 180) return phi === 0 ? 360 : phi;

  return phi < 90 ? 360 : 180;
}

/** Half mode: the angle a paper protractor shows, counter-clockwise from the right end (0–180). */
export function paperAngle(phi: number): number {
  const a = wrap360(-phi);

  return a > 180 ? 360 - a : a;
}

/** Full mode: compass bearing, 0 at the top of the protractor, clockwise. */
export function bearingOf(phi: number): number {
  return wrap360(phi + 90);
}

/** A bearing as a quadrant reading, e.g. 35 → «N35°E», 200 → «S20°W». */
export function quadrantOf(bearing: number): string {
  const b = wrap360(Math.round(bearing));

  if (b === 0) return 'N';
  if (b === 90) return 'E';
  if (b === 180) return 'S';
  if (b === 270) return 'W';
  if (b < 90) return `N${b}°E`;
  if (b < 180) return `S${180 - b}°E`;
  if (b < 270) return `S${b - 180}°W`;

  return `N${360 - b}°W`;
}

/**
 * The straight edges a pen stroke snaps to: the baseline (half mode) and the arm. In full mode the arm is
 * a whole diameter, so a strike line can be drawn through the centre in both directions.
 */
export function protractorEdges(pose: RulerPose, mode: ProtractorMode, radius: number, phi: number): [Pt, Pt][] {
  const r = (phi * Math.PI) / 180;
  const tip = { x: Math.cos(r) * radius, y: Math.sin(r) * radius };
  const arm: [Pt, Pt] =
    mode === 'full'
      ? [toPlane(pose, -tip.x, -tip.y), toPlane(pose, tip.x, tip.y)]
      : [toPlane(pose, 0, 0), toPlane(pose, tip.x, tip.y)];

  if (mode === 'full') return [arm];

  return [[toPlane(pose, -radius, 0), toPlane(pose, radius, 0)], arm];
}
