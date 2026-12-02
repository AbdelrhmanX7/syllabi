import type { EditorViewport, RulerEdgesRef } from '@repo/whiteboard-react';
import type { CompassState } from '@/lib/ruler/compass';
import type { RulerPreset } from '@/lib/ruler/preset';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Minus, Plus, X } from 'lucide-react';

import { ActionButton } from '@/components/ui/primitives';
import { PAGE_UNITS_PER_PAPER_MM, useRulerPrefs } from '@/lib/ruler/calibration';
import {
  clampOpening,
  formatOpening,
  formatOpeningGround,
  OPENING_STEP_MM,
  openingFromPoint,
  pencilAt,
} from '@/lib/ruler/compass';
import { paperToRoot, rootToPaper } from '@/lib/ruler/preset';

/** How far (screen px) from the circle a pen stroke still snaps onto it: at least this, more on a big circle. */
const PEN_SNAP_PX = 36;
const PEN_SNAP_SHARE = 0.18;
/** The first opening: 3 cm of paper. */
const START_OPENING_MM = 30;
const PANEL_W = 236;
const PANEL_H = 44;

/**
 * The on-screen drawing compass. It sits on the paper like a real one: the needle stays on its spot and the
 * opening stays the same length of paper while the board pans or zooms. Drag the needle to move the whole
 * compass, drag the pencil (accent) to open or close it; − / + fine-tune by half a millimetre. Then draw
 * round it with the pen: a stroke that follows the dashed circle comes out as a clean arc, or the whole
 * circle once it goes most of the way round.
 */
export function CompassOverlay({
  root,
  edgesRef,
  viewportRef,
  viewportTick,
  zoom,
  preset,
  onClose,
}: {
  root: HTMLElement | null;
  edgesRef: RulerEdgesRef;
  viewportRef: { current: (() => EditorViewport | null) | null };
  viewportTick: number;
  zoom: number;
  /** The page's saved ruler: its tick factor and map scale also read the compass opening. */
  preset: RulerPreset | null;
  onClose: () => void;
}) {
  const prefs = useRulerPrefs();
  const factor = preset?.pageFactor ?? prefs.pageFactor ?? 1;
  const [state, setState] = useState<CompassState | null>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const stateRef = useRef<CompassState | null>(null);
  const drag = useRef<{ id: number; part: 'needle' | 'pencil'; dx: number; dy: number } | null>(null);

  const update = useCallback((next: CompassState) => {
    stateRef.current = next;
    setState(next);
  }, []);

  // Paper ↔ board-root px through the editor's live viewport.
  const toRoot = useCallback(
    (xMm: number, yMm: number) => {
      const vp = viewportRef.current?.();

      if (!vp || !root) return null;

      const rect = root.getBoundingClientRect();

      return { pt: paperToRoot(vp, rect.left, rect.top, xMm, yMm), k: PAGE_UNITS_PER_PAPER_MM * vp.zoom };
    },
    [root, viewportRef],
  );
  const toPaper = useCallback(
    (x: number, y: number) => {
      const vp = viewportRef.current?.();

      if (!vp || !root) return null;

      const rect = root.getBoundingClientRect();

      return rootToPaper(vp, rect.left, rect.top, x, y);
    },
    [root, viewportRef],
  );

  // Board size, and the first placement: the needle in the middle of what is on screen.
  useEffect(() => {
    if (!root) return undefined;

    const measure = () => {
      const rect = root.getBoundingClientRect();

      setSize({ w: rect.width, h: rect.height });

      if (!stateRef.current && rect.width > 0) {
        const needle = toPaper(rect.width / 2 - 40, rect.height / 2);

        if (needle) update({ needle, radiusMm: START_OPENING_MM, angleDeg: 0 });
      }
    };
    const observer = new ResizeObserver(measure);

    measure();
    observer.observe(root);

    return () => observer.disconnect();
  }, [root, toPaper, update, viewportTick]);

  // The circle, for the editor's stroke snapping (client px, read at pen-up).
  useEffect(() => {
    if (!root) return undefined;

    edgesRef.current = () => {
      const current = stateRef.current;
      const at = current && toRoot(current.needle.xMm, current.needle.yMm);

      if (!current || !at) return null;

      const rect = root.getBoundingClientRect();

      return [{ kind: 'circle', cx: rect.left + at.pt.x, cy: rect.top + at.pt.y, r: current.radiusMm * at.k, snapPx: Math.max(PEN_SNAP_PX, current.radiusMm * at.k * PEN_SNAP_SHARE) }];
    };

    return () => {
      edgesRef.current = null;
    };
  }, [root, edgesRef, toRoot]);

  const local = (e: React.PointerEvent) => {
    const rect = root!.getBoundingClientRect();

    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  };

  const onDown = (part: 'needle' | 'pencil') => (e: React.PointerEvent<HTMLDivElement>) => {
    const current = stateRef.current;
    const at = current && toRoot(current.needle.xMm, current.needle.yMm);

    if (!root || !current || !at) return;

    e.stopPropagation();
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);

    const p = local(e);
    // Keep the grab offset so the handle doesn't jump under the finger or pen.
    const origin = part === 'needle' ? at.pt : pencilAt(at.pt, current.radiusMm * at.k, current.angleDeg);

    drag.current = { id: e.pointerId, part, dx: origin.x - p.x, dy: origin.y - p.y };
  };
  const onMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    const current = stateRef.current;

    if (!d || d.id !== e.pointerId || !current) return;

    e.stopPropagation();

    const p = local(e);
    const target = { x: p.x + d.dx, y: p.y + d.dy };

    if (d.part === 'needle') {
      const rect = root!.getBoundingClientRect();
      const needle = toPaper(Math.min(rect.width, Math.max(0, target.x)), Math.min(rect.height, Math.max(0, target.y)));

      if (needle) update({ ...current, needle });

      return;
    }

    const at = toRoot(current.needle.xMm, current.needle.yMm);

    if (at) update({ ...current, ...openingFromPoint(at.pt, target, at.k) });
  };
  const onUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (drag.current?.id !== e.pointerId) return;

    e.stopPropagation();
    drag.current = null;
  };

  const nudge = (sign: 1 | -1) => {
    const current = stateRef.current;

    if (current) update({ ...current, radiusMm: clampOpening(current.radiusMm + sign * OPENING_STEP_MM) });
  };

  // Re-read on every viewport move (`viewportTick`) and zoom.
  void viewportTick;
  void zoom;

  const at = state && toRoot(state.needle.xMm, state.needle.yMm);

  if (!state || !at) return null;

  const needle = at.pt;
  const radiusPx = state.radiusMm * at.k;
  const pencil = pencilAt(needle, radiusPx, state.angleDeg);
  const shownMm = state.radiusMm / factor;
  const ground = preset?.mapScale ? formatOpeningGround(shownMm, preset.mapScale, preset.groundUnit ?? 'm') : null;
  // The panel sits just outside the circle (below it, else above it) so it never covers where the pencil
  // goes; when the circle fills the board it docks under the top chips. Always inside the board.
  const gap = Math.max(radiusPx, 18) + 14;
  const panelLeft = Math.min(Math.max(8, needle.x - PANEL_W / 2), Math.max(8, size.w - PANEL_W - 8));
  const panelTop =
    needle.y + gap + PANEL_H < size.h - 72
      ? needle.y + gap
      : needle.y - gap - PANEL_H > 64
        ? needle.y - gap - PANEL_H
        : 64;

  return (
    <div className='pointer-events-none absolute inset-0 z-20 overflow-hidden' data-compass>
      <svg aria-hidden className='text-st-accent pointer-events-none absolute left-0 top-0 h-full w-full overflow-visible'>
        {/* Where the pencil will draw. */}
        <circle
          className='stroke-st-accent'
          cx={needle.x}
          cy={needle.y}
          fill='none'
          r={radiusPx}
          strokeDasharray='6 6'
          strokeOpacity={0.7}
          strokeWidth={1.5}
        />
        {/* The two legs, meeting at the hinge. */}
        <Legs needle={needle} pencil={pencil} />
        <g stroke='currentColor' strokeOpacity={0.9} strokeWidth={1.25}>
          <line x1={needle.x - 9} x2={needle.x + 9} y1={needle.y} y2={needle.y} />
          <line x1={needle.x} x2={needle.x} y1={needle.y - 9} y2={needle.y + 9} />
        </g>
        <circle className='fill-st-accent' cx={needle.x} cy={needle.y} r={2.5} />
      </svg>
      <div
        aria-label='Compass needle. Drag to move the compass'
        className='border-st-accent pointer-events-auto absolute h-9 w-9 -translate-x-1/2 -translate-y-1/2 cursor-move touch-none rounded-full border-2'
        data-ruler-control
        role='button'
        style={{ left: needle.x, top: needle.y }}
        title='Needle: drag to put it on a station'
        onPointerCancel={onUp}
        onPointerDown={onDown('needle')}
        onPointerMove={onMove}
        onPointerUp={onUp}
      />
      <div
        aria-label='Compass pencil. Drag to open or close the compass'
        aria-valuenow={Math.round(shownMm * 10) / 10}
        className='bg-st-accent pointer-events-auto absolute h-7 w-7 -translate-x-1/2 -translate-y-1/2 cursor-grab touch-none rounded-full'
        data-ruler-control
        role='slider'
        style={{ left: pencil.x, top: pencil.y }}
        title='Pencil: drag to set how wide the compass opens'
        onPointerCancel={onUp}
        onPointerDown={onDown('pencil')}
        onPointerMove={onMove}
        onPointerUp={onUp}
      />
      <div
        className='bg-st-surface border-st-line pointer-events-auto absolute flex items-center gap-1 rounded-md border px-1'
        data-ruler-control
        style={{ left: panelLeft, top: panelTop, width: PANEL_W, height: PANEL_H }}
      >
        <ActionButton
          aria-label='Close the compass a little'
          className='min-h-9 min-w-9 px-2'
          title='Half a millimetre smaller'
          variant='ghost'
          onClick={() => nudge(-1)}
        >
          <Minus className='h-4 w-4' />
        </ActionButton>
        <div className='text-st-fg flex min-w-0 flex-1 flex-col items-center leading-tight tabular-nums'>
          <span className='text-sm font-medium'>{formatOpening(shownMm)}</span>
          {ground && <span className='text-st-muted text-xs'>{ground}</span>}
        </div>
        <ActionButton
          aria-label='Open the compass a little'
          className='min-h-9 min-w-9 px-2'
          title='Half a millimetre bigger'
          variant='ghost'
          onClick={() => nudge(1)}
        >
          <Plus className='h-4 w-4' />
        </ActionButton>
        <ActionButton
          aria-label='Hide the compass'
          className='min-h-9 min-w-9 px-2'
          title='Hide the compass'
          variant='ghost'
          onClick={onClose}
        >
          <X className='h-4 w-4' />
        </ActionButton>
      </div>
    </div>
  );
}

/** Two legs from the needle and the pencil up to a hinge above the middle, like a real compass. */
function Legs({ needle, pencil }: { needle: { x: number; y: number }; pencil: { x: number; y: number } }) {
  const mx = (needle.x + pencil.x) / 2;
  const my = (needle.y + pencil.y) / 2;
  const len = Math.hypot(pencil.x - needle.x, pencil.y - needle.y) || 1;
  // The hinge sits off to the side of the line, a third of the opening away (capped), on the upper side.
  let nx = -(pencil.y - needle.y) / len;
  let ny = (pencil.x - needle.x) / len;

  if (ny > 0) {
    nx = -nx;
    ny = -ny;
  }

  const lift = Math.min(90, Math.max(24, len / 3));
  const hinge = { x: mx + nx * lift, y: my + ny * lift };

  return (
    <g fill='none' stroke='currentColor' strokeLinecap='round' strokeOpacity={0.6} strokeWidth={2.5}>
      <line x1={needle.x} x2={hinge.x} y1={needle.y} y2={hinge.y} />
      <line x1={pencil.x} x2={hinge.x} y1={pencil.y} y2={hinge.y} />
      <circle cx={hinge.x} cy={hinge.y} fill='currentColor' r={4.5} />
    </g>
  );
}
