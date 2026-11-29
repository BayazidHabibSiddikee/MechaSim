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
