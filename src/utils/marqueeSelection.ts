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
