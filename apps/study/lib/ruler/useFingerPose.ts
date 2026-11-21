// Finger gestures shared by the on-screen ruler and protractor: one finger drags, two fingers turn
// (magnet at 45° steps). Touch only: the pen and the mouse are never taken.
//
// The listeners sit in CAPTURE on the board root so only a finger that lands on the tool is taken: every
// other contact, and every pen contact, reaches the board's palm rejection and pen capture untouched.
import type { Pt, RulerPose } from './geometry';

import { useEffect, useRef } from 'react';

import { angleBetween, clampCentre, midpoint, snapAngle } from './geometry';

interface Base {
  pose: RulerPose;
  points: Pt[];
}

export function useFingerPose({
  root,
  poseRef,
  hits,
  blocked,
  onPose,
}: {
  root: HTMLElement | null;
  poseRef: { current: RulerPose | null };
  /** Does a first finger at this root-local point land on the tool? */
  hits: (p: Pt) => boolean;
  /** True while the tool takes no gestures (e.g. a calibration card is open). */
  blocked?: () => boolean;
  /** A new pose from a drag or a turn (already kept inside the board). */
  onPose: (pose: RulerPose) => void;
}) {
  const live = useRef({ hits, blocked, onPose });

  live.current = { hits, blocked, onPose };

  useEffect(() => {
    if (!root) return undefined;

    const claimed = new Map<number, Pt>();
    const touchIds = new Set<number>();
    let base: Base | null = null;
    let startAngle = 0;

    const local = (e: { clientX: number; clientY: number }): Pt => {
      const rect = root.getBoundingClientRect();

      return { x: e.clientX - rect.left, y: e.clientY - rect.top };
    };
    const rebase = () => {
      if (poseRef.current) base = { pose: poseRef.current, points: [...claimed.values()] };

      const [a, b] = base?.points ?? [];

      startAngle = a && b ? angleBetween(a, b) : 0;
    };
    const apply = () => {
      if (!base) return;

      const [p0, p1] = [...claimed.values()];
      const [b0, b1] = base.points;

      if (!p0 || !b0) return;

      let next: RulerPose;

      if (p1 && b1) {
        const delta = angleBetween(p0, p1) - startAngle;
        const mid = midpoint(p0, p1);
        const baseMid = midpoint(b0, b1);
        const r = (delta * Math.PI) / 180;
        const vx = base.pose.cx - baseMid.x;
        const vy = base.pose.cy - baseMid.y;

        next = {
          cx: mid.x + vx * Math.cos(r) - vy * Math.sin(r),
          cy: mid.y + vx * Math.sin(r) + vy * Math.cos(r),
          angle: snapAngle(base.pose.angle + delta),
        };
      } else {
        next = { ...base.pose, cx: base.pose.cx + p0.x - b0.x, cy: base.pose.cy + p0.y - b0.y };
      }

      const rect = root.getBoundingClientRect();

      live.current.onPose(clampCentre(next, rect.width, rect.height));
    };
    const take = (e: Event) => {
      e.stopImmediatePropagation();
    };
    const onPointerDown = (e: PointerEvent) => {
      if (e.pointerType !== 'touch' || live.current.blocked?.() || !poseRef.current) return;
      if ((e.target as Element | null)?.closest?.('[data-ruler-control]')) return;

      const p = local(e);

      if (claimed.size === 0) {
        if (!live.current.hits(p)) return;
      } else if (claimed.size >= 2) {
        take(e);

        return;
      }

      claimed.set(e.pointerId, p);
      rebase();
      take(e);
    };
    const onPointerMove = (e: PointerEvent) => {
      if (!claimed.has(e.pointerId)) return;

      claimed.set(e.pointerId, local(e));
      apply();
      take(e);
    };
    const onPointerEnd = (e: PointerEvent) => {
      if (!claimed.has(e.pointerId)) return;

      claimed.delete(e.pointerId);
      rebase();
      take(e);
    };
    const onTouchStart = (e: TouchEvent) => {
      // `pointerdown` runs first: a contact it claimed (or swallowed as a third finger) is ours here too.
      if (claimed.size === 0) return;

      for (const t of Array.from(e.changedTouches)) touchIds.add(t.identifier);

      e.preventDefault();
      take(e);
    };
    const onTouchOther = (e: TouchEvent) => {
      const mine = Array.from(e.changedTouches).some((t) => touchIds.has(t.identifier));

      if (!mine) return;

      if (e.type !== 'touchmove') for (const t of Array.from(e.changedTouches)) touchIds.delete(t.identifier);

      if (e.cancelable) e.preventDefault();

      take(e);
    };
    const opts = { capture: true, passive: false } as const;
    const pointer: [string, (e: PointerEvent) => void][] = [
      ['pointerdown', onPointerDown],
      ['pointermove', onPointerMove],
      ['pointerup', onPointerEnd],
      ['pointercancel', onPointerEnd],
    ];
    const touch: [string, (e: TouchEvent) => void][] = [
      ['touchstart', onTouchStart],
      ['touchmove', onTouchOther],
      ['touchend', onTouchOther],
      ['touchcancel', onTouchOther],
    ];

    for (const [type, fn] of pointer) root.addEventListener(type, fn as EventListener, opts);
    for (const [type, fn] of touch) root.addEventListener(type, fn as EventListener, opts);

    return () => {
      for (const [type, fn] of pointer) root.removeEventListener(type, fn as EventListener, opts);
      for (const [type, fn] of touch) root.removeEventListener(type, fn as EventListener, opts);
    };
  }, [root, poseRef]);
}
