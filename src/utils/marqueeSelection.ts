import {
  CircuitComponent,
  CircuitConnection,
  Point,
  WireSegmentRef,
} from '../types/circuit';

export interface MarqueeBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export interface MarqueeSelectionResult {
  compIds: string[];
  connIds: string[];
  wireSegments: WireSegmentRef[];
}

export function normalizeMarqueeBox(start: Point, end: Point): MarqueeBounds {
  return {
    minX: Math.min(start.x, end.x),
    minY: Math.min(start.y, end.y),
    maxX: Math.max(start.x, end.x),
    maxY: Math.max(start.y, end.y),
  };
}

/**
 * Computes the world-space axis-aligned bounding box of a component,
 * accounting accurately for component rotation around its center.
 */
export function getComponentWorldBounds(comp: CircuitComponent): MarqueeBounds {
  const rot = ((comp.rotation || 0) % 360 + 360) % 360;
  if (rot === 0) {
    return {
      minX: comp.x,
      minY: comp.y,
      maxX: comp.x + comp.width,
      maxY: comp.y + comp.height,
    };
  }
  if (rot === 180) {
    return {
      minX: comp.x,
      minY: comp.y,
      maxX: comp.x + comp.width,
      maxY: comp.y + comp.height,
    };
  }

  const cx = comp.x + comp.width / 2;
  const cy = comp.y + comp.height / 2;
  if (rot === 90 || rot === 270) {
    const hw = comp.height / 2;
    const hh = comp.width / 2;
    return {
      minX: cx - hw,
      minY: cy - hh,
      maxX: cx + hw,
      maxY: cy + hh,
    };
  }

  const rad = (rot * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const hw = comp.width / 2;
  const hh = comp.height / 2;
  const corners = [
    { dx: -hw, dy: -hh },
    { dx: hw, dy: -hh },
    { dx: hw, dy: hh },
    { dx: -hw, dy: hh },
  ];
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const c of corners) {
    const wx = cx + c.dx * cos - c.dy * sin;
    const wy = cy + c.dx * sin + c.dy * cos;
    if (wx < minX) minX = wx;
    if (wx > maxX) maxX = wx;
    if (wy < minY) minY = wy;
    if (wy > maxY) maxY = wy;
  }
  return { minX, minY, maxX, maxY };
}

export function boxesOverlap(a: MarqueeBounds, b: MarqueeBounds): boolean {
  return a.maxX >= b.minX && a.minX <= b.maxX && a.maxY >= b.minY && a.minY <= b.maxY;
}

/**
 * Exact Liang-Barsky parametric line-segment vs AABB intersection test.
 * Returns true if any portion of segment `[a, b]` lies inside or on the boundary of `box`.
 */
export function segmentIntersectsBox(a: Point, b: Point, box: MarqueeBounds): boolean {
  const dx = b.x - a.x;
  const dy = b.y - a.y;

  let t0 = 0;
  let t1 = 1;

  const checks: Array<[number, number]> = [
    [-dx, a.x - box.minX],
    [dx, box.maxX - a.x],
    [-dy, a.y - box.minY],
    [dy, box.maxY - a.y],
  ];

  for (const [p, q] of checks) {
    if (Math.abs(p) < 1e-9) {
      if (q < 0) return false;
    } else {
      const r = q / p;
      if (p < 0) {
        if (r > t1) return false;
        if (r > t0) t0 = r;
      } else {
        if (r < t0) return false;
        if (r < t1) t1 = r;
      }
    }
  }

  return t0 <= t1;
}

/**
 * Computes all components and wire segments intersecting the given marquee box.
 */
export function computeMarqueeSelection(
  box: MarqueeBounds,
  components: CircuitComponent[],
  connections: CircuitConnection[]
): MarqueeSelectionResult {
  const compIds: string[] = [];
  for (const comp of components) {
    if (boxesOverlap(getComponentWorldBounds(comp), box)) {
      compIds.push(comp.id);
    }
  }

  const connIds: string[] = [];
  const seenConns = new Set<string>();
  const wireSegments: WireSegmentRef[] = [];

  for (const conn of connections) {
    if (conn.points.length < 2) continue;
    for (let i = 0; i < conn.points.length - 1; i++) {
      if (segmentIntersectsBox(conn.points[i], conn.points[i + 1], box)) {
        wireSegments.push({ connId: conn.id, segmentIndex: i });
        if (!seenConns.has(conn.id)) {
          seenConns.add(conn.id);
          connIds.push(conn.id);
        }
      }
    }
  }

  return { compIds, connIds, wireSegments };
}

/**
 * Merges a new marquee hit result into an existing multi-selection (for Shift+Drag additive selection).
 */
export function mergeMarqueeSelection(
  existingCompIds: string[],
  existingConnIds: string[],
  existingSegments: WireSegmentRef[],
  hit: MarqueeSelectionResult
): MarqueeSelectionResult {
  const compSet = new Set(existingCompIds);
  const compIds = [...existingCompIds];
  for (const id of hit.compIds) {
    if (!compSet.has(id)) {
      compSet.add(id);
      compIds.push(id);
    }
  }

  const connSet = new Set(existingConnIds);
  const connIds = [...existingConnIds];
  for (const id of hit.connIds) {
    if (!connSet.has(id)) {
      connSet.add(id);
      connIds.push(id);
    }
  }

  const segKey = (s: WireSegmentRef) => `${s.connId}:${s.segmentIndex}`;
  const segSet = new Set(existingSegments.map(segKey));
  const wireSegments = [...existingSegments];
  for (const seg of hit.wireSegments) {
    const k = segKey(seg);
    if (!segSet.has(k)) {
      segSet.add(k);
      wireSegments.push(seg);
    }
  }

  return { compIds, connIds, wireSegments };
}

export interface NormalizedMixedSelection {
  compIds: string[];
  primaryCompId: string | null;
  connIds: string[];
  primaryConnId: string | null;
  wireSegments: WireSegmentRef[];
}

/**
 * Deduplicates and normalizes mixed component + wire + wire-segment selections
 * for deterministic `selectMixedItems` React state updates.
 */
export function normalizeMixedSelection(selection: {
  compIds: ReadonlyArray<string>;
  connIds: ReadonlyArray<string>;
  wireSegments?: ReadonlyArray<WireSegmentRef>;
}): NormalizedMixedSelection {
  const compIds: string[] = [];
  const compSeen = new Set<string>();
  for (const id of selection.compIds) {
    if (id && !compSeen.has(id)) {
      compSeen.add(id);
      compIds.push(id);
    }
  }

  const connIds: string[] = [];
  const connSeen = new Set<string>();
  for (const id of selection.connIds) {
    if (id && !connSeen.has(id)) {
      connSeen.add(id);
      connIds.push(id);
    }
  }

  const wireSegments: WireSegmentRef[] = [];
  const segSeen = new Set<string>();
  for (const seg of selection.wireSegments ?? []) {
    if (!seg.connId) continue;
    const key = `${seg.connId}:${seg.segmentIndex}`;
    if (!segSeen.has(key)) {
      segSeen.add(key);
      wireSegments.push({ connId: seg.connId, segmentIndex: seg.segmentIndex });
    }
    if (!connSeen.has(seg.connId)) {
      connSeen.add(seg.connId);
      connIds.push(seg.connId);
    }
  }

  return {
    compIds,
    primaryCompId: compIds.length > 0 ? compIds[compIds.length - 1] : null,
    connIds,
    primaryConnId: connIds.length > 0 ? connIds[connIds.length - 1] : null,
    wireSegments,
  };
}

/**
 * Returns the 4 world-space corner points of a component after rotation around its center.
 */
export function getComponentWorldCorners(
  comp: CircuitComponent
): [Point, Point, Point, Point] {
  const cx = comp.x + comp.width / 2;
  const cy = comp.y + comp.height / 2;
  const rad = (((comp.rotation || 0) % 360) * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const hw = comp.width / 2;
  const hh = comp.height / 2;
  const local: [Point, Point, Point, Point] = [
    { x: -hw, y: -hh },
    { x: hw, y: -hh },
    { x: hw, y: hh },
    { x: -hw, y: hh },
  ];
  return local.map((p) => ({
    x: cx + p.x * cos - p.y * sin,
    y: cy + p.x * sin + p.y * cos,
  })) as [Point, Point, Point, Point];
}

/**
 * Tests whether a world-space point lies inside or on the boundary of a rotated component.
 */
export function isPointInComponent(pt: Point, comp: CircuitComponent): boolean {
  const cx = comp.x + comp.width / 2;
  const cy = comp.y + comp.height / 2;
  const rad = (((comp.rotation || 0) % 360) * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const dx = pt.x - cx;
  const dy = pt.y - cy;
  const lx = dx * cos + dy * sin;
  const ly = -dx * sin + dy * cos;
  return Math.abs(lx) <= comp.width / 2 + 1e-6 && Math.abs(ly) <= comp.height / 2 + 1e-6;
}

function isPointOnSegment(pt: Point, a: Point, b: Point, eps = 1e-6): boolean {
  const abx = b.x - a.x;
  const aby = b.y - a.y;
  const len = Math.hypot(abx, aby);
  if (len <= eps) {
    return Math.hypot(pt.x - a.x, pt.y - a.y) <= eps;
  }
  const cross = Math.abs(abx * (pt.y - a.y) - aby * (pt.x - a.x));
  if (cross > eps * len) return false;
  return (
    pt.x >= Math.min(a.x, b.x) - eps &&
    pt.x <= Math.max(a.x, b.x) + eps &&
    pt.y >= Math.min(a.y, b.y) - eps &&
    pt.y <= Math.max(a.y, b.y) + eps
  );
}

/**
 * Exact even-odd ray-casting point-in-polygon test (inclusive of polygon edges).
 */
export function isPointInPolygon(pt: Point, polygon: ReadonlyArray<Point>): boolean {
  if (polygon.length < 3) return false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    if (isPointOnSegment(pt, polygon[j], polygon[i])) {
      return true;
    }
  }
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const xi = polygon[i].x;
    const yi = polygon[i].y;
    const xj = polygon[j].x;
    const yj = polygon[j].y;
    const intersects =
      yi > pt.y !== yj > pt.y &&
      pt.x < ((xj - xi) * (pt.y - yi)) / (yj - yi) + xi;
    if (intersects) inside = !inside;
  }
  return inside;
}

/**
 * Exact 2D closed line-segment vs line-segment intersection test (handles crossings, T-junctions, and collinear overlaps).
 */
export function segmentsIntersect(a1: Point, a2: Point, b1: Point, b2: Point): boolean {
  if (
    Math.max(a1.x, a2.x) < Math.min(b1.x, b2.x) - 1e-9 ||
    Math.min(a1.x, a2.x) > Math.max(b1.x, b2.x) + 1e-9 ||
    Math.max(a1.y, a2.y) < Math.min(b1.y, b2.y) - 1e-9 ||
    Math.min(a1.y, a2.y) > Math.max(b1.y, b2.y) + 1e-9
  ) {
    return false;
  }

  const orient = (p: Point, q: Point, r: Point) =>
    (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);

  const o1 = orient(a1, a2, b1);
  const o2 = orient(a1, a2, b2);
  const o3 = orient(b1, b2, a1);
  const o4 = orient(b1, b2, a2);
  const eps = 1e-9;

  if (
    ((o1 > eps && o2 < -eps) || (o1 < -eps && o2 > eps)) &&
    ((o3 > eps && o4 < -eps) || (o3 < -eps && o4 > eps))
  ) {
    return true;
  }

  if (Math.abs(o1) <= eps && isPointOnSegment(b1, a1, a2, 1e-6)) return true;
  if (Math.abs(o2) <= eps && isPointOnSegment(b2, a1, a2, 1e-6)) return true;
  if (Math.abs(o3) <= eps && isPointOnSegment(a1, b1, b2, 1e-6)) return true;
  if (Math.abs(o4) <= eps && isPointOnSegment(a2, b1, b2, 1e-6)) return true;

  return false;
}

/**
 * Computes the axis-aligned bounding box of a polygon, or null if empty.
 */
export function computePolygonBounds(polygon: ReadonlyArray<Point>): MarqueeBounds | null {
  if (polygon.length === 0) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of polygon) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  return { minX, minY, maxX, maxY };
}

/**
 * Returns true if any portion of segment `[a, b]` lies inside or crosses the closed polygon `polygon`.
 */
export function segmentIntersectsPolygon(
  a: Point,
  b: Point,
  polygon: ReadonlyArray<Point>,
  polyBounds?: MarqueeBounds
): boolean {
  if (polygon.length < 3) return false;
  const bounds = polyBounds ?? computePolygonBounds(polygon);
  if (!bounds) return false;
  if (
    Math.max(a.x, b.x) < bounds.minX ||
    Math.min(a.x, b.x) > bounds.maxX ||
    Math.max(a.y, b.y) < bounds.minY ||
    Math.min(a.y, b.y) > bounds.maxY
  ) {
    return false;
  }
  if (isPointInPolygon(a, polygon) || isPointInPolygon(b, polygon)) {
    return true;
  }
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    if (segmentsIntersect(a, b, polygon[j], polygon[i])) {
      return true;
    }
  }
  return false;
}

/**
 * Returns true if the rotated component box intersects or overlaps the closed lasso polygon.
 */
export function componentIntersectsPolygon(
  comp: CircuitComponent,
  polygon: ReadonlyArray<Point>,
  polyBounds?: MarqueeBounds
): boolean {
  if (polygon.length < 3) return false;
  const bounds = polyBounds ?? computePolygonBounds(polygon);
  if (!bounds || !boxesOverlap(getComponentWorldBounds(comp), bounds)) {
    return false;
  }
  const corners = getComponentWorldCorners(comp);
  for (const c of corners) {
    if (isPointInPolygon(c, polygon)) return true;
  }
  for (const v of polygon) {
    if (isPointInComponent(v, comp)) return true;
  }
  for (let cIdx = 0; cIdx < 4; cIdx++) {
    const ca = corners[cIdx];
    const cb = corners[(cIdx + 1) % 4];
    for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
      if (segmentsIntersect(ca, cb, polygon[j], polygon[i])) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Decimates a raw freehand lasso path while preserving start, inflection spacing, and endpoint.
 */
export function simplifyLassoPath(points: ReadonlyArray<Point>, minDistance = 3): Point[] {
  if (points.length <= 2) return points.map((p) => ({ x: p.x, y: p.y }));
  const result: Point[] = [{ x: points[0].x, y: points[0].y }];
  for (let i = 1; i < points.length - 1; i++) {
    const prev = result[result.length - 1];
    const cur = points[i];
    if (Math.hypot(cur.x - prev.x, cur.y - prev.y) >= minDistance) {
      result.push({ x: cur.x, y: cur.y });
    }
  }
  const last = points[points.length - 1];
  const tail = result[result.length - 1];
  if (last.x !== tail.x || last.y !== tail.y) {
    result.push({ x: last.x, y: last.y });
  }
  return result;
}

/**
 * Computes all components and wire segments enclosed by or intersecting a closed lasso polygon.
 */
export function computeLassoSelection(
  polygon: ReadonlyArray<Point>,
  components: CircuitComponent[],
  connections: CircuitConnection[]
): MarqueeSelectionResult {
  if (polygon.length < 3) {
    return { compIds: [], connIds: [], wireSegments: [] };
  }
  const polyBounds = computePolygonBounds(polygon);
  if (!polyBounds) {
    return { compIds: [], connIds: [], wireSegments: [] };
  }

  const compIds: string[] = [];
  for (const comp of components) {
    if (componentIntersectsPolygon(comp, polygon, polyBounds)) {
      compIds.push(comp.id);
    }
  }

  const connIds: string[] = [];
  const seenConns = new Set<string>();
  const wireSegments: WireSegmentRef[] = [];

  for (const conn of connections) {
    if (conn.points.length < 2) continue;
    for (let i = 0; i < conn.points.length - 1; i++) {
      if (segmentIntersectsPolygon(conn.points[i], conn.points[i + 1], polygon, polyBounds)) {
        wireSegments.push({ connId: conn.id, segmentIndex: i });
        if (!seenConns.has(conn.id)) {
          seenConns.add(conn.id);
          connIds.push(conn.id);
        }
      }
    }
  }

  return { compIds, connIds, wireSegments };
}

export type GroupHandleDir = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';

export interface ComponentGeometry {
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
}

export interface GroupScaleResult {
  scaleX: number;
  scaleY: number;
  anchor: Point;
  nextBounds: MarqueeBounds;
}

/**
 * Computes the union world-space axis-aligned bounding box of multiple components.
 * Returns null if the array is empty.
 */
export function computeGroupWorldBounds(components: CircuitComponent[]): MarqueeBounds | null {
  if (components.length === 0) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const comp of components) {
    const b = getComponentWorldBounds(comp);
    if (b.minX < minX) minX = b.minX;
    if (b.minY < minY) minY = b.minY;
    if (b.maxX > maxX) maxX = b.maxX;
    if (b.maxY > maxY) maxY = b.maxY;
  }
  return { minX, minY, maxX, maxY };
}

/**
 * Computes minimum safe X/Y scale factors for a group so no component shrinks below minDim.
 */
export function computeGroupMinScale(
  components: CircuitComponent[],
  minDim = 20
): { minScaleX: number; minScaleY: number } {
  let minScaleX = 0.2;
  let minScaleY = 0.2;
  for (const c of components) {
    const swapAxes = Math.abs(c.rotation || 0) % 180 !== 0;
    const worldW = Math.max(1, swapAxes ? c.height : c.width);
    const worldH = Math.max(1, swapAxes ? c.width : c.height);
    minScaleX = Math.max(minScaleX, Math.min(1, minDim / worldW));
    minScaleY = Math.max(minScaleY, Math.min(1, minDim / worldH));
  }
  return { minScaleX, minScaleY };
}

/**
 * Computes unified or axis-aligned group scale factors and opposite-edge anchor
 * from dragging one of the 8 group transform handles.
 * Corner handles default to uniform proportional scaling; edge handles scale along their axis.
 */
export function computeGroupScaleFromDrag(
  origBounds: MarqueeBounds,
  dir: GroupHandleDir,
  cursorPt: Point,
  options?: {
    uniform?: boolean;
    minScaleX?: number;
    minScaleY?: number;
    maxScale?: number;
  }
): GroupScaleResult {
  const origW = Math.max(1, origBounds.maxX - origBounds.minX);
  const origH = Math.max(1, origBounds.maxY - origBounds.minY);
  const cx = (origBounds.minX + origBounds.maxX) / 2;
  const cy = (origBounds.minY + origBounds.maxY) / 2;

  const hasE = dir.includes('e');
  const hasW = dir.includes('w');
  const hasS = dir.includes('s');
  const hasN = dir.includes('n');
  const isCorner = (hasE || hasW) && (hasS || hasN);

  const anchor: Point = {
    x: hasE ? origBounds.minX : hasW ? origBounds.maxX : cx,
    y: hasS ? origBounds.minY : hasN ? origBounds.maxY : cy,
  };

  const minScaleX = options?.minScaleX ?? 0.2;
  const minScaleY = options?.minScaleY ?? 0.2;
  const maxScale = options?.maxScale ?? 4;
  const uniform = options?.uniform ?? isCorner;

  const rawDx = hasE ? cursorPt.x - anchor.x : hasW ? anchor.x - cursorPt.x : origW;
  const rawDy = hasS ? cursorPt.y - anchor.y : hasN ? anchor.y - cursorPt.y : origH;
  const rawSx = rawDx / origW;
  const rawSy = rawDy / origH;

  let scaleX = 1;
  let scaleY = 1;

  if (uniform) {
    const minUniform = Math.max(minScaleX, minScaleY);
    let rawUniform: number;
    if (isCorner) {
      rawUniform = (rawDx * origW + rawDy * origH) / (origW * origW + origH * origH);
    } else if (hasE || hasW) {
      rawUniform = rawSx;
    } else {
      rawUniform = rawSy;
    }
    const clamped = Math.max(minUniform, Math.min(maxScale, rawUniform));
    scaleX = clamped;
    scaleY = clamped;
  } else {
    scaleX = hasE || hasW ? Math.max(minScaleX, Math.min(maxScale, rawSx)) : 1;
    scaleY = hasS || hasN ? Math.max(minScaleY, Math.min(maxScale, rawSy)) : 1;
  }

  const nextW = origW * scaleX;
  const nextH = origH * scaleY;
  const nextBounds: MarqueeBounds = {
    minX: hasE ? origBounds.minX : hasW ? origBounds.maxX - nextW : cx - nextW / 2,
    maxX: hasE ? origBounds.minX + nextW : hasW ? origBounds.maxX : cx + nextW / 2,
    minY: hasS ? origBounds.minY : hasN ? origBounds.maxY - nextH : cy - nextH / 2,
    maxY: hasS ? origBounds.minY + nextH : hasN ? origBounds.maxY : cy + nextH / 2,
  };

  return { scaleX, scaleY, anchor, nextBounds };
}

/**
 * Scales a map of component geometries uniformly or non-uniformly around `anchor`.
 * Accounts for 90°/270° rotated components so world dimensions scale consistently.
 */
export function scaleComponentGroup(
  origComps: Record<string, ComponentGeometry>,
  anchor: Point,
  scaleX: number,
  scaleY: number
): Record<string, ComponentGeometry> {
  const result: Record<string, ComponentGeometry> = {};
  for (const [id, orig] of Object.entries(origComps)) {
    const cx0 = orig.x + orig.width / 2;
    const cy0 = orig.y + orig.height / 2;
    const cx1 = anchor.x + (cx0 - anchor.x) * scaleX;
    const cy1 = anchor.y + (cy0 - anchor.y) * scaleY;
    const swapAxes = Math.abs(orig.rotation || 0) % 180 !== 0;
    const localSx = swapAxes ? scaleY : scaleX;
    const localSy = swapAxes ? scaleX : scaleY;
    const width = Math.max(16, Math.round(orig.width * localSx));
    const height = Math.max(16, Math.round(orig.height * localSy));
    const x = Math.round(cx1 - width / 2);
    const y = Math.round(cy1 - height / 2);
    result[id] = { x, y, width, height, rotation: orig.rotation };
  }
  return result;
}

/**
 * Rigidly rotates a group of components around `pivot` by `deltaDeg` (multiples of 90°),
 * rotating both component centers and each component's orientation in [0, 90, 180, 270].
 */
export function rotateComponentGroup(
  origComps: Record<string, ComponentGeometry>,
  pivot: Point,
  deltaDeg: number
): Record<string, ComponentGeometry> {
  const rad = (deltaDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const result: Record<string, ComponentGeometry> = {};
  for (const [id, orig] of Object.entries(origComps)) {
    const cx0 = orig.x + orig.width / 2;
    const cy0 = orig.y + orig.height / 2;
    const dx = cx0 - pivot.x;
    const dy = cy0 - pivot.y;
    const cx1 = pivot.x + dx * cos - dy * sin;
    const cy1 = pivot.y + dx * sin + dy * cos;
    const x = Math.round(cx1 - orig.width / 2);
    const y = Math.round(cy1 - orig.height / 2);
    const rotation = ((((orig.rotation || 0) + deltaDeg) % 360) + 360) % 360;
    result[id] = { x, y, width: orig.width, height: orig.height, rotation };
  }
  return result;
}

/**
 * Transforms custom waypoints and T-junction anchors for wires strictly internal
 * to the transformed component set.
 */
export function transformCustomWirePoints(
  connections: CircuitConnection[],
  selectedIds: Set<string>,
  mapPoint: (pt: Point) => Point
): CircuitConnection[] {
  if (selectedIds.size < 2) return connections;
  const roundPt = (p: Point): Point => {
    const mapped = mapPoint(p);
    return { x: Math.round(mapped.x), y: Math.round(mapped.y) };
  };
  return connections.map((conn) => {
    if (!selectedIds.has(conn.from_component) || !selectedIds.has(conn.to_component)) {
      return conn;
    }
    if (!conn.waypoints && !conn.from_junction && !conn.to_junction) {
      return conn;
    }
    return {
      ...conn,
      ...(conn.waypoints ? { waypoints: conn.waypoints.map(roundPt) } : {}),
      ...(conn.from_junction ? { from_junction: roundPt(conn.from_junction) } : {}),
      ...(conn.to_junction ? { to_junction: roundPt(conn.to_junction) } : {}),
    };
  });
}

export type ComponentAlignment = 'left' | 'right' | 'center' | 'top' | 'bottom';

export interface AlignGroupResult {
  origTransforms: Record<string, ComponentGeometry>;
  nextTransforms: Record<string, ComponentGeometry>;
  origPositions: Record<string, Point>;
  nextPositions: Record<string, Point>;
  movedCount: number;
  bounds: MarqueeBounds | null;
}

/**
 * Computes aligned coordinates for a multi-component selection (>= 2 components)
 * using exact rotated world-space bounding boxes (`getComponentWorldBounds`).
 */
export function alignComponentGroup(
  selectedComps: ReadonlyArray<CircuitComponent>,
  alignment: ComponentAlignment
): AlignGroupResult {
  const origTransforms: Record<string, ComponentGeometry> = {};
  const nextTransforms: Record<string, ComponentGeometry> = {};
  const origPositions: Record<string, Point> = {};
  const nextPositions: Record<string, Point> = {};

  if (selectedComps.length < 2) {
    return {
      origTransforms,
      nextTransforms,
      origPositions,
      nextPositions,
      movedCount: 0,
      bounds: selectedComps.length === 1 ? getComponentWorldBounds(selectedComps[0]) : null,
    };
  }

  const groupBounds = computeGroupWorldBounds([...selectedComps]);
  if (!groupBounds) {
    return {
      origTransforms,
      nextTransforms,
      origPositions,
      nextPositions,
      movedCount: 0,
      bounds: null,
    };
  }

  const targetCenterX = (groupBounds.minX + groupBounds.maxX) / 2;
  let movedCount = 0;

  for (const comp of selectedComps) {
    const b = getComponentWorldBounds(comp);
    let dx = 0;
    let dy = 0;
    switch (alignment) {
      case 'left':
        dx = groupBounds.minX - b.minX;
        break;
      case 'right':
        dx = groupBounds.maxX - b.maxX;
        break;
      case 'center':
        dx = targetCenterX - (b.minX + b.maxX) / 2;
        break;
      case 'top':
        dy = groupBounds.minY - b.minY;
        break;
      case 'bottom':
        dy = groupBounds.maxY - b.maxY;
        break;
    }

    const nextX = Math.round(comp.x + dx);
    const nextY = Math.round(comp.y + dy);
    const rot = comp.rotation || 0;

    origTransforms[comp.id] = {
      x: comp.x,
      y: comp.y,
      width: comp.width,
      height: comp.height,
      rotation: rot,
    };
    nextTransforms[comp.id] = {
      x: nextX,
      y: nextY,
      width: comp.width,
      height: comp.height,
      rotation: rot,
    };
    origPositions[comp.id] = { x: comp.x, y: comp.y };
    nextPositions[comp.id] = { x: nextX, y: nextY };

    if (nextX !== comp.x || nextY !== comp.y) {
      movedCount += 1;
    }
  }

  return {
    origTransforms,
    nextTransforms,
    origPositions,
    nextPositions,
    movedCount,
    bounds: groupBounds,
  };
}

