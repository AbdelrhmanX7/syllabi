import type { RulerEdgesRef } from '@repo/whiteboard-react';
import type { RulerPose } from '@/lib/ruler/geometry';
import type { ProtractorMode } from '@/lib/ruler/protractor';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { X } from 'lucide-react';

import { ActionButton } from '@/components/ui/primitives';
import { currentScale, useRulerPrefs } from '@/lib/ruler/calibration';
import { armFromPoint, bearingOf, hitsProtractor, paperAngle, protractorEdges, quadrantOf } from '@/lib/ruler/protractor';
import { useFingerPose } from '@/lib/ruler/useFingerPose';

const MODE_KEY = 'study_protractor_mode';
/** Radius on the glass (mm) when the board is wide enough. */
const RADIUS_MM = 70;
/** How far (screen px) from the baseline or arm a pen stroke still snaps to it. */
const PEN_SNAP_PX = 14;
/** Where the arm starts: 45° on the paper scale, bearing 045° in full mode. */
const START_PHI = 315;

const rad = (deg: number) => (deg * Math.PI) / 180;

function readMode(): ProtractorMode {
  try {
    return window.localStorage.getItem(MODE_KEY) === 'full' ? 'full' : 'half';
  } catch {
    return 'half';
  }
}

/**
 * The on-screen protractor, built like the ruler: a finger drags it, a second finger turns it (magnet at
 * 45° steps), the pen passes straight through to the board. The accent handle swings a measuring arm; its
 * angle reads on the protractor's own scale (half: 0–180 both ways; full: a compass bearing, 0 at the top,
 * plus the quadrant form like N35°E). A pen stroke drawn along the baseline or the arm commits straight.
 */
export function ProtractorOverlay({
  root,
  edgesRef,
  onClose,
}: {
  root: HTMLElement | null;
  edgesRef: RulerEdgesRef;
  onClose: () => void;
}) {
  const prefs = useRulerPrefs();
  // Sized on the device scale, never the manual card calibration (angles don't depend on it).
  const u = useMemo(() => currentScale({ ...prefs, pxPerMm: undefined }).cssPxPerMm, [prefs]);
  const [mode, setMode] = useState<ProtractorMode>('half');
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [pose, setPose] = useState<RulerPose | null>(null);
  const [phi, setPhi] = useState(START_PHI);
  const poseRef = useRef<RulerPose | null>(null);
  const strip = Math.max(44, 11 * u);
  const radius = Math.max(
    80,
    Math.min(RADIUS_MM * u, (size.w - 32) / 2, mode === 'full' ? (size.h - 32) / 2 : size.h - strip - 32),
  );
  const geo = useRef({ mode, radius, strip, phi });

  geo.current = { mode, radius, strip, phi };

  useEffect(() => setMode(readMode()), []);

  const update = useCallback((next: RulerPose) => {
    poseRef.current = next;
    setPose(next);
  }, []);

  // Board size, and the first placement (centred, under the top chips) once it is known.
  useEffect(() => {
    if (!root) return undefined;

    const measure = () => {
      const rect = root.getBoundingClientRect();

      setSize({ w: rect.width, h: rect.height });

      if (!poseRef.current && rect.width > 0) {
        const r = Math.min(RADIUS_MM * u, (rect.width - 32) / 2);

        update({ cx: rect.width / 2, cy: Math.min(rect.height / 2, r + 96), angle: 0 });
      }
    };
    const observer = new ResizeObserver(measure);

    measure();
    observer.observe(root);

    return () => observer.disconnect();
  }, [root, u, update]);

  // The baseline and the arm, for the editor's stroke snapping.
  useEffect(() => {
    if (!root) return undefined;

    edgesRef.current = () => {
      const current = poseRef.current;

      if (!current) return null;

      const rect = root.getBoundingClientRect();
      const g = geo.current;

      return protractorEdges(current, g.mode, g.radius, g.phi).map(([a, b]) => ({
        x1: rect.left + a.x,
        y1: rect.top + a.y,
        x2: rect.left + b.x,
        y2: rect.top + b.y,
        snapPx: PEN_SNAP_PX,
      }));
    };

    return () => {
      edgesRef.current = null;
    };
  }, [root, edgesRef]);

  useFingerPose({
    root,
    poseRef,
    hits: (p) => !!poseRef.current && hitsProtractor(poseRef.current, geo.current.mode, geo.current.radius, geo.current.strip, p, 6),
    onPose: update,
  });

  // The arm handle: finger, pen or mouse swings the arm around the centre, in whole degrees.
  const onArmDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!root || !poseRef.current) return;

    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const onArmMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!root || !poseRef.current || !e.currentTarget.hasPointerCapture(e.pointerId)) return;

    e.stopPropagation();

    const rect = root.getBoundingClientRect();

    setPhi(armFromPoint(poseRef.current, mode, { x: e.clientX - rect.left, y: e.clientY - rect.top }));
  };

  const switchMode = () => {
    const next: ProtractorMode = mode === 'half' ? 'full' : 'half';

    setMode(next);
    // Half mode keeps the arm on the arc.
    if (next === 'half' && phi > 0 && phi < 180) setPhi(phi < 90 ? 360 : 180);

    try {
      window.localStorage.setItem(MODE_KEY, next);
    } catch {
      // storage blocked: the switch still works for this session
    }
  };

  if (!pose) return null;

  const full = mode === 'full';
  const height = full ? 2 * radius : radius + strip;
  const tip = { x: radius + Math.cos(rad(phi)) * radius, y: radius + Math.sin(rad(phi)) * radius };
  const tail = full ? { x: 2 * radius - tip.x, y: 2 * radius - tip.y } : { x: radius, y: radius };
  const bearing = Math.round(bearingOf(phi)) % 360;
  const reading = full ? (
    <>
      <span>{String(bearing).padStart(3, '0')}°</span>
      <span className='text-st-muted'>{quadrantOf(bearing)}</span>
    </>
  ) : (
    <>
      <span>{paperAngle(phi)}°</span>
      <span className='text-st-muted'>{180 - paperAngle(phi)}°</span>
    </>
  );
  const controls = (
    <div className='flex gap-1' data-ruler-control>
      <ActionButton
        aria-label={full ? 'Full circle. Switch to half circle' : 'Half circle. Switch to full circle'}
        className='pointer-events-auto min-h-9 px-2 text-xs'
        title={full ? 'Full circle: compass bearings' : 'Half circle: 0 to 180'}
        variant='ghost'
        onClick={switchMode}
      >
        {full ? '360°' : '180°'}
      </ActionButton>
      <ActionButton
        aria-label='Hide the protractor'
        className='pointer-events-auto min-h-9 min-w-9 px-2'
        title='Hide the protractor'
        variant='ghost'
        onClick={onClose}
      >
        <X className='h-4 w-4' />
      </ActionButton>
    </div>
  );

  return (
    <div className='pointer-events-none absolute inset-0 z-20' data-protractor>
      <div
        className='absolute left-0 top-0'
        style={{
          width: 2 * radius,
          height,
          transform: `translate(${pose.cx - radius}px, ${pose.cy - radius}px) rotate(${pose.angle}deg)`,
          transformOrigin: `${radius}px ${radius}px`,
        }}
      >
        <svg
          aria-hidden
          className='text-st-fg pointer-events-none absolute left-0 top-0 overflow-visible'
          height={height}
          width={2 * radius}
        >
          {full ? (
            <circle className='fill-st-surface/70 stroke-st-line' cx={radius} cy={radius} r={radius} strokeWidth={1} />
          ) : (
            <path
              className='fill-st-surface/70 stroke-st-line'
              d={`M0 ${radius} A${radius} ${radius} 0 0 1 ${2 * radius} ${radius} L${2 * radius} ${height} L0 ${height} Z`}
              strokeWidth={1}
            />
          )}
          <Scale mode={mode} radius={radius} u={u} />
          {/* Baseline (half) and the centre crosshair. */}
          <g stroke='currentColor' strokeOpacity={0.7} strokeWidth={1}>
            {!full && <line x1={0} x2={2 * radius} y1={radius} y2={radius} />}
            <line x1={radius - 4 * u} x2={radius + 4 * u} y1={radius} y2={radius} />
            <line x1={radius} x2={radius} y1={radius - 4 * u} y2={radius + (full ? 4 * u : 3 * u)} />
          </g>
          <line className='stroke-st-accent' strokeWidth={1.5} x1={tail.x} x2={tip.x} y1={tail.y} y2={tip.y} />
          <circle className='fill-st-accent' cx={radius} cy={radius} r={2} />
        </svg>
        <div
          aria-label='Measuring arm'
          aria-valuemax={full ? 359 : 180}
          aria-valuemin={0}
          aria-valuenow={full ? bearing : paperAngle(phi)}
          className='bg-st-accent pointer-events-auto absolute h-7 w-7 -translate-x-1/2 -translate-y-1/2 cursor-grab touch-none rounded-full'
          data-ruler-control
          role='slider'
          style={{ left: tip.x, top: tip.y }}
          title='Drag to measure an angle'
          onPointerDown={onArmDown}
          onPointerMove={onArmMove}
        />
        {full ? (
          <>
            <div
              className='text-st-fg pointer-events-none absolute left-0 right-0 flex justify-center gap-2 text-sm font-medium tabular-nums'
              style={{ top: radius - radius * 0.42 }}
            >
              {reading}
            </div>
            <div className='absolute left-0 right-0 flex justify-center' style={{ top: radius + radius * 0.3 }}>
              {controls}
            </div>
          </>
        ) : (
          <div
            className='absolute left-0 right-0 flex items-center justify-between px-3'
            style={{ top: radius + 3 * u, height: strip - 3 * u }}
          >
            <div className='text-st-fg pointer-events-none flex gap-2 text-sm font-medium tabular-nums'>{reading}</div>
            {controls}
          </div>
        )}
      </div>
    </div>
  );
}

/** Degree ticks and labels. Half: two scales like a paper protractor; full: compass bearings, N at the top. */
function Scale({ mode, radius, u }: { mode: ProtractorMode; radius: number; u: number }) {
  const full = mode === 'full';
  const marks: React.ReactNode[] = [];
  // Thin crowded ticks (>= ~4 px apart) and labels (>= ~24 px apart at their radius).
  const perDeg = (radius * Math.PI) / 180;
  const stride = perDeg >= 4 ? 1 : perDeg * 5 >= 4 ? 5 : 10;
  const labelR = radius - 5 * u - 2.8 * u;
  const labelEvery = labelR * rad(10) >= 24 ? 10 : 30;
  const fontSize = Math.max(9, 2.8 * u);
  const at = (deg: number, r: number) => {
    // Half: paper angle, counter-clockwise from the right end. Full: bearing, clockwise from the top.
    const phi = full ? deg - 90 : -deg;

    return { x: radius + Math.cos(rad(phi)) * r, y: radius + Math.sin(rad(phi)) * r };
  };

  for (let d = 0; d <= (full ? 359 : 180); d += stride) {
    const len = (d % 10 === 0 ? 5 : d % 5 === 0 ? 3.5 : 2) * u;
    const a = at(d, radius);
    const b = at(d, radius - len);

    marks.push(<line key={`t${d}`} x1={a.x} x2={b.x} y1={a.y} y2={b.y} />);

    if (d % labelEvery !== 0) continue;

    const outer = at(d, labelR);

    marks.push(
      <text
        key={`o${d}`}
        className={full && d === 0 ? 'fill-st-accent' : undefined}
        dominantBaseline='central'
        fontSize={fontSize}
        fontWeight={full && d === 0 ? 600 : undefined}
        stroke='none'
        textAnchor='middle'
        x={outer.x}
        y={outer.y}
      >
        {full ? (d === 0 ? 'N' : d) : 180 - d}
      </text>,
    );

    if (!full) {
      const inner = at(d, labelR - 3.8 * u);

      marks.push(
        <text
          key={`i${d}`}
          className='fill-st-muted'
          dominantBaseline='central'
          fontSize={fontSize * 0.85}
          stroke='none'
          textAnchor='middle'
          x={inner.x}
          y={inner.y}
        >
          {d}
        </text>,
      );
    }
  }

  return (
    <g fill='currentColor' stroke='currentColor' strokeOpacity={0.7} strokeWidth={1}>
      {marks}
    </g>
  );
}
