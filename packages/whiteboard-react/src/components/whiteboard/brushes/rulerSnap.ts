import { Point, Polygon, Polyline } from 'fabric';

import type { TEvent } from 'fabric';

import type { LowLatencyPencilBrush, StrokeInterceptor } from './LowLatencyPencilBrush';

import { applySnappedShapeControls, createSnappedBrushObject, SNAPPED_SHAPE_PROP } from './shapeSnap';

/**
 * An on-screen straight edge (the host's ruler), in CLIENT px — the same space as a pointer event's
 * `clientX/Y`. `snapPx` is how far from the edge (screen px) a stroke may stray and still count as drawn
 * along it.
 */
export interface RulerLineEdge {
  kind?: 'line';
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  snapPx: number;
}

/**
 * An on-screen circle guide (the host's drawing compass), in CLIENT px: a stroke that stays within `snapPx`
 * of it commits as a clean arc of that circle (or the whole circle once it goes most of the way round).
 */
export interface RulerCircleEdge {
  kind: 'circle';
  cx: number;
  cy: number;
  r: number;
  snapPx: number;
}

export type RulerEdge = RulerLineEdge | RulerCircleEdge;

/** The host publishes the live edges here (a ruler has two long sides); null/empty = no ruler on screen. */
/** What the host needs to map paper positions onto the screen (the editor's `viewportRef`). */
export interface EditorViewport {
  zoom: number;
  offsetX: number;
  offsetY: number;
  /** Canvas top-left in client px. */
  originX: number;
  originY: number;
  /** 0-based index of the page shown. */
  pageIndex: number;
}

export type RulerEdgesRef = { current: (() => readonly RulerEdge[] | null) | null };

/** A stroke shorter than this on screen (px) is a dot or a tap, never snapped. */
const MIN_STROKE_PX = 24;

interface SceneEdge {
  a: { x: number; y: number };
  b: { x: number; y: number };
  length: number;
  tolerance: number;
}

interface SceneCircle {
  c: { x: number; y: number };
  r: number;
  tolerance: number;
}

/** A stroke that sweeps at least this much of a turn commits as the whole circle. */
const FULL_TURN_FRACTION = 0.92;

/**
 * Pure: the points of the arc a stroke (scene px) traces along a circle guide, in the stroke's own
 * direction; the whole circle (closed) once it sweeps most of a turn. Null when the stroke leaves the
 * circle, is too short, or the circle is degenerate.
 */
export function snapStrokeToCircle(
  points: ReadonlyArray<{ x: number; y: number }>,
  circle: SceneCircle,
  minLength: number,
): { points: { x: number; y: number }[]; closed: boolean } | null {
  const { c, r, tolerance } = circle;

  if (points.length < 2 || !(r > 1)) return null;

  let unwrapped = 0;
  let prev: number | null = null;
  let lo = 0;
  let hi = 0;
  let start = 0;

  // A hand traces a circle loosely: a few wobbly samples may stray (up to 2.5x the tolerance), as long as
  // most of the stroke hugs the guide.
  let off = 0;

  for (const p of points) {
    const miss = Math.abs(Math.hypot(p.x - c.x, p.y - c.y) - r);

    if (miss > tolerance * 2.5) return null;
    if (miss > tolerance) off++;
  }

  if (off > points.length * 0.2) return null;

  for (const p of points) {
    const a = Math.atan2(p.y - c.y, p.x - c.x);

    if (prev === null) {
      start = a;
    } else {
      let d = a - prev;

      if (d > Math.PI) d -= 2 * Math.PI;
      if (d < -Math.PI) d += 2 * Math.PI;
      unwrapped += d;
    }

    prev = a;
    if (unwrapped < lo) lo = unwrapped;
    if (unwrapped > hi) hi = unwrapped;
  }

  const span = hi - lo;

  if (span * r < minLength) return null;

  const closed = span >= FULL_TURN_FRACTION * 2 * Math.PI;
  // Forward along the stroke: a clockwise stroke (screen y down = increasing angle) runs lo → hi.
  const forward = unwrapped >= 0;
  const from = closed ? start : start + (forward ? lo : hi);
  const sweep = closed ? (forward ? 2 * Math.PI : -2 * Math.PI) : forward ? span : -span;
  // About one point per 3° (and per ~6 px of arc on a big circle), never fewer than 8.
  const steps = Math.max(8, Math.ceil(Math.max((Math.abs(sweep) * 180) / Math.PI / 3, (Math.abs(sweep) * r) / 6)));
  const out: { x: number; y: number }[] = [];
  const count = closed ? steps : steps + 1;

  for (let i = 0; i < count; i++) {
    const t = from + (sweep * i) / steps;

    out.push({ x: c.x + Math.cos(t) * r, y: c.y + Math.sin(t) * r });
  }

  return { points: out, closed };
}

export interface RulerSnapResult {
  from: { x: number; y: number };
  to: { x: number; y: number };
}

/** Pure: project a stroke (scene px) onto the first edge it lies along; null when it is not along one. */
export function snapStrokeToEdges(
  points: ReadonlyArray<{ x: number; y: number }>,
  edges: readonly SceneEdge[],
  minLength: number,
): RulerSnapResult | null {
  if (points.length < 2) return null;

  let best: { edge: SceneEdge; worst: number } | null = null;

  for (const edge of edges) {
    const dx = edge.b.x - edge.a.x;
    const dy = edge.b.y - edge.a.y;

    if (edge.length < 1) continue;

    let worst = 0;

    for (const p of points) {
      const dist = Math.abs((p.x - edge.a.x) * dy - (p.y - edge.a.y) * dx) / edge.length;

      if (dist > worst) worst = dist;
    }

    if (worst <= edge.tolerance && (!best || worst < best.worst)) best = { edge, worst };
  }

  if (!best) return null;

  const { a, b, length } = best.edge;
  const ux = (b.x - a.x) / length;
  const uy = (b.y - a.y) / length;
  const along = (p: { x: number; y: number }) => (p.x - a.x) * ux + (p.y - a.y) * uy;
  let lo = Infinity;
  let hi = -Infinity;

  for (const p of points) {
    const t = along(p);

    if (t < lo) lo = t;
    if (t > hi) hi = t;
  }

  if (hi - lo < minLength) return null;

  // Forward along the stroke's own direction, so a stroke drawn right-to-left still starts where it began.
  const first = along(points[0]!);
  const last = along(points[points.length - 1]!);
  const [s, e] = first <= last ? [lo, hi] : [hi, lo];

  return { from: { x: a.x + ux * s, y: a.y + uy * s }, to: { x: a.x + ux * e, y: a.y + uy * e } };
}

function clientToScene(brush: LowLatencyPencilBrush, x: number, y: number): { x: number; y: number } | null {
  const canvas = brush.canvas;
  const el = canvas.upperCanvasEl;
  const rect = el.getBoundingClientRect();

  if (!rect.width || !rect.height) return null;

  const cx = (x - rect.left) * (canvas.getWidth() / rect.width);
  const cy = (y - rect.top) * (canvas.getHeight() / rect.height);
  const point = new Point(cx, cy).transform(invert(canvas.viewportTransform ?? [1, 0, 0, 1, 0, 0]));

  return { x: point.x, y: point.y };
}

function invert(m: readonly number[]): [number, number, number, number, number, number] {
  const [a = 1, b = 0, c = 0, d = 1, e = 0, f = 0] = m;
  const det = a * d - b * c || 1;

  return [d / det, -b / det, -c / det, a / det, (c * f - d * e) / det, (b * e - a * f) / det];
}

/**
 * Ruler straight-edge: a stroke drawn along a ruler side commits as a straight line on that side, like a
 * pencil against a real ruler. Chains to an `inner` interceptor (hold-to-snap shapes), which keeps
 * working everywhere the ruler is not involved.
 */
export class RulerSnapInterceptor implements StrokeInterceptor {
  constructor(
    private readonly host: { getEdges(): readonly RulerEdge[] | null; getOpacity(): number },
    private readonly inner: StrokeInterceptor | null,
  ) {}

  strokeStart(brush: LowLatencyPencilBrush, pointer: Point, e: TEvent['e']): void {
    this.inner?.strokeStart(brush, pointer, e);
  }

  strokeSample(brush: LowLatencyPencilBrush, pointer: Point, e: TEvent['e'] | undefined): boolean {
    return this.inner?.strokeSample(brush, pointer, e) ?? false;
  }

  strokeFinalize(brush: LowLatencyPencilBrush): boolean {
    // A hold-to-snap shape (or a √) the teacher asked for wins; it also clears its own hold state.
    if (this.inner?.strokeFinalize(brush)) return true;

    const edges = this.host.getEdges();

    if (edges?.length) {
      const zoom = brush.canvas.getZoom() || 1;
      const sceneEdges: SceneEdge[] = [];
      const sceneCircles: SceneCircle[] = [];

      for (const edge of edges) {
        if (edge.kind === 'circle') {
          const c = clientToScene(brush, edge.cx, edge.cy);
          const rim = clientToScene(brush, edge.cx + edge.r, edge.cy);

          if (c && rim) sceneCircles.push({ c, r: Math.hypot(rim.x - c.x, rim.y - c.y), tolerance: edge.snapPx / zoom });

          continue;
        }

        const a = clientToScene(brush, edge.x1, edge.y1);
        const b = clientToScene(brush, edge.x2, edge.y2);

        if (a && b) sceneEdges.push({ a, b, length: Math.hypot(b.x - a.x, b.y - a.y), tolerance: edge.snapPx / zoom });
      }

      const live = brush.liveStrokePoints;
      let arc: { points: { x: number; y: number }[]; closed: boolean } | null = null;

      for (const circle of sceneCircles) {
        arc = snapStrokeToCircle(live, circle, MIN_STROKE_PX / zoom);
        if (arc) break;
      }

      const snap = arc ? null : snapStrokeToEdges(live, sceneEdges, MIN_STROKE_PX / zoom);

      if (arc || snap) {
        const canvas = brush.canvas;
        const points = arc ? arc.points : [snap!.from, snap!.to];
        const closed = arc?.closed ?? false;
        // A nib-swept brush (calligraphy) commits its filled outline swept along the straight edge or arc.
        const nib = (brush as unknown as { outlinePathDataFor?: unknown }).outlinePathDataFor
          ? (brush as unknown as Parameters<typeof createSnappedBrushObject>[2])
          : null;
        const kind = arc ? 'smooth' : 'line';
        const swept = nib
          ? createSnappedBrushObject(
              { kind, geometry: { type: 'poly', closed, points } },
              { color: String(brush.color), opacity: this.host.getOpacity() },
              nib,
            )
          : null;
        const style = {
          stroke: String(brush.color),
          strokeWidth: brush.width,
          fill: '',
          opacity: this.host.getOpacity(),
          strokeLineCap: 'round' as const,
          strokeLineJoin: 'round' as const,
          strokeDashArray: brush.strokeDashArray ?? undefined,
          strokeUniform: true,
        };
        const line = swept ?? (closed ? new Polygon(points, style) : new Polyline(points, style));

        (line as unknown as Record<string, unknown>)[SNAPPED_SHAPE_PROP] = kind;
        applySnappedShapeControls(line);

        if (canvas.contextTop) canvas.clearContext(canvas.contextTop);

        // Mirror what Fabric's own finalize leaves behind, minus the path (as shape-snap does).
        (brush as unknown as { _reset?: () => void })._reset?.();
        canvas.add(line);
        line.setCoords();
        canvas.requestRenderAll();

        return true;
      }
    }

    return false;
  }
}
