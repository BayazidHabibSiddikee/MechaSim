import { CircuitComponent, CircuitConnection, Point, PortSide } from '../types/circuit';

export interface ObstacleBox {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface WireCrossing {
  x: number;
  y: number;
  /** Index of the wire (in the connections array) that will draw the jump-over arc */
  jumpingConnId: string;
  /** Segment index within jumpingConnId.points */
  segmentIndex: number;
}

export interface WireJunctionDot {
  x: number;
  y: number;
  key: string;
}

export interface WireSnapTarget {
  conn: CircuitConnection;
  pos: Point;
  segmentIndex: number;
  isHoriz: boolean;
}

/** Snap a single scalar coordinate to the active grid spacing when enabled. */
export function snapCoord(value: number, gridSize: number, enabled = true): number {
  if (!enabled || gridSize <= 1) return Math.round(value);
  return Math.round(value / gridSize) * gridSize;
}

/** Snap a 2D point to the active grid spacing when enabled. */
export function snapPointToGrid(pt: Point, gridSize: number, enabled = true): Point {
  return {
    x: snapCoord(pt.x, gridSize, enabled),
    y: snapCoord(pt.y, gridSize, enabled),
  };
}

function exitVector(side?: PortSide): Point {
  switch (side) {
    case 'top':
      return { x: 0, y: -1 };
    case 'bottom':
      return { x: 0, y: 1 };
    case 'left':
      return { x: -1, y: 0 };
    case 'right':
      return { x: 1, y: 0 };
    default:
      return { x: 0, y: 0 };
  }
}

/** Remove collinear redundant intermediate vertices from an orthogonal polyline. */
export function simplifyOrthogonalPoints(pts: Point[]): Point[] {
  if (pts.length <= 2) return pts;
  const dedup: Point[] = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    const prev = dedup[dedup.length - 1];
    if (Math.hypot(pts[i].x - prev.x, pts[i].y - prev.y) > 0.5) {
      dedup.push(pts[i]);
    }
  }
  if (dedup.length <= 2) return dedup;
  const out: Point[] = [dedup[0]];
  for (let i = 1; i < dedup.length - 1; i++) {
    const a = out[out.length - 1];
    const b = dedup[i];
    const c = dedup[i + 1];
    const sameX = Math.abs(a.x - b.x) < 0.5 && Math.abs(b.x - c.x) < 0.5;
    const sameY = Math.abs(a.y - b.y) < 0.5 && Math.abs(b.y - c.y) < 0.5;
    if (!sameX && !sameY) {
      out.push(b);
    }
  }
  out.push(dedup[dedup.length - 1]);
  return out;
}

/** Check whether an axis-aligned segment intersects a padded obstacle rectangle. */
export function segmentIntersectsBox(a: Point, b: Point, box: ObstacleBox, pad = 6): boolean {
  const minX = Math.min(a.x, b.x);
  const maxX = Math.max(a.x, b.x);
  const minY = Math.min(a.y, b.y);
  const maxY = Math.max(a.y, b.y);

  const bx1 = box.x - pad;
  const by1 = box.y - pad;
  const bx2 = box.x + box.w + pad;
  const by2 = box.y + box.h + pad;

  return maxX > bx1 && minX < bx2 && maxY > by1 && minY < by2;
}

function pointInsideBox(p: Point, box: ObstacleBox, pad = 4): boolean {
  return (
    p.x > box.x - pad &&
    p.x < box.x + box.w + pad &&
    p.y > box.y - pad &&
    p.y < box.y + box.h + pad
  );
}

/**
 * Grid-aligned Manhattan fallback router (fast, zero clamping bug, grid-snapped bends).
 */
export function routeSimpleOrthogonal(
  p1: Point,
  p2: Point,
  s1?: PortSide,
  s2?: PortSide,
  gridSize = 20
): Point[] {
  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;

  if (Math.abs(dx) < 0.5 || Math.abs(dy) < 0.5) {
    return [p1, p2];
  }
  if (Math.abs(dx) < 2) {
    return [p1, { x: p1.x, y: p2.y }, p2];
  }
  if (Math.abs(dy) < 2) {
    return [p1, { x: p2.x, y: p1.y }, p2];
  }

  const verticalFirst =
    s1 === 'top' || s1 === 'bottom'
      ? true
      : s1 === 'left' || s1 === 'right'
        ? false
        : Math.abs(dy) >= Math.abs(dx);

  if ((s1 === 'top' || s1 === 'bottom') && (s2 === 'top' || s2 === 'bottom')) {
    const midY = snapCoord((p1.y + p2.y) / 2, gridSize, gridSize >= 10);
    return simplifyOrthogonalPoints([p1, { x: p1.x, y: midY }, { x: p2.x, y: midY }, p2]);
  }

  if ((s1 === 'left' || s1 === 'right') && (s2 === 'left' || s2 === 'right')) {
    const midX = snapCoord((p1.x + p2.x) / 2, gridSize, gridSize >= 10);
    return simplifyOrthogonalPoints([p1, { x: midX, y: p1.y }, { x: midX, y: p2.y }, p2]);
  }

  if (verticalFirst) {
    return simplifyOrthogonalPoints([p1, { x: p1.x, y: p2.y }, p2]);
  }
  return simplifyOrthogonalPoints([p1, { x: p2.x, y: p1.y }, p2]);
}

/**
 * Routes a single crisp 1-bend (or straight) orthogonal leg between `a` and `b`,
 * respecting an optional preferred exit axis (`'h'` or `'v'`).
 */
export function routeSegmentOrthogonal(
  a: Point,
  b: Point,
  preferredAxis?: 'h' | 'v'
): Point[] {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  if (Math.abs(dx) < 0.75 || Math.abs(dy) < 0.75) {
    return [a, b];
  }
  const verticalFirst =
    preferredAxis === 'v'
      ? true
      : preferredAxis === 'h'
        ? false
        : Math.abs(dy) >= Math.abs(dx);
  return verticalFirst ? [a, { x: a.x, y: b.y }, b] : [a, { x: b.x, y: a.y }, b];
}

/**
 * Builds a clean, simplified orthogonal polyline from `start` through every user-clicked
 * intermediate waypoint in `waypoints` to `end`.
 * Preserves every locked corner cleanly while honoring start/end port exit directions.
 */
export function buildManualOrthogonalPath(
  start: Point,
  waypoints: Point[],
  end: Point,
  startSide?: PortSide,
  endSide?: PortSide
): Point[] {
  const anchors: Point[] = [start, ...waypoints, end];
  if (anchors.length < 2) return anchors;

  const stitched: Point[] = [anchors[0]];
  let prevAxis: 'h' | 'v' | undefined =
    startSide === 'top' || startSide === 'bottom'
      ? 'v'
      : startSide === 'left' || startSide === 'right'
        ? 'h'
        : undefined;
  let lastVec: Point | null = null;

  for (let i = 0; i < anchors.length - 1; i++) {
    const a = anchors[i];
    const b = anchors[i + 1];
    const isLast = i === anchors.length - 2;

    let axis = prevAxis;
    if (isLast && endSide) {
      // Approach the target port cleanly along its outward normal unless that folds 180° onto the incoming segment
      const approachVert = endSide === 'top' || endSide === 'bottom';
      const approachAxis: 'h' | 'v' = approachVert ? 'h' : 'v';
      let wouldFoldBack = false;
      if (lastVec) {
        if (approachAxis === 'v' && Math.abs(lastVec.x) < 0.75 && lastVec.y * (b.y - a.y) < -0.5) {
          wouldFoldBack = true;
        } else if (approachAxis === 'h' && Math.abs(lastVec.y) < 0.75 && lastVec.x * (b.x - a.x) < -0.5) {
          wouldFoldBack = true;
        }
      }
      axis = wouldFoldBack ? prevAxis : approachAxis;
    }

    const leg = routeSegmentOrthogonal(a, b, axis);
    for (let k = 1; k < leg.length; k++) {
      stitched.push(leg[k]);
    }

    // Track arrival vector & axis so subsequent waypoints turn 90° smoothly without zig-zags
    const lastA = leg[leg.length - 2];
    const lastB = leg[leg.length - 1];
    const segDx = lastB.x - lastA.x;
    const segDy = lastB.y - lastA.y;
    if (Math.hypot(segDx, segDy) >= 0.5) {
      lastVec = { x: segDx, y: segDy };
    }
    if (Math.abs(segDx) >= Math.abs(segDy)) {
      prevAxis = 'v';
    } else {
      prevAxis = 'h';
    }
  }

  return simplifyOrthogonalPoints(stitched);
}

/**
 * Finds the nearest point along any existing wire segment within `maxDist` (scene units),
 * snapping the projected point cleanly onto the active grid while staying strictly on the segment.
 */
export function findNearestPointOnConnections(
  pt: Point,
  connections: CircuitConnection[],
  maxDist = 14,
  gridSize = 20,
  snapEnabled = true,
  excludeConnId?: string
): WireSnapTarget | null {
  let best: WireSnapTarget | null = null;
  let bestDist = maxDist;

  for (const conn of connections) {
    if (excludeConnId && conn.id === excludeConnId) continue;
    if (conn.points.length < 2) continue;

    for (let i = 0; i < conn.points.length - 1; i++) {
      const a = conn.points[i];
      const b = conn.points[i + 1];
      const vx = b.x - a.x;
      const vy = b.y - a.y;
      const lenSq = vx * vx + vy * vy;
      if (lenSq < 1) continue;

      const t = Math.max(0, Math.min(1, ((pt.x - a.x) * vx + (pt.y - a.y) * vy) / lenSq));
      let projX = a.x + t * vx;
      let projY = a.y + t * vy;
      const dist = Math.hypot(pt.x - projX, pt.y - projY);

      if (dist < bestDist) {
        const isHoriz = Math.abs(vy) <= Math.abs(vx);
        if (snapEnabled && gridSize > 1) {
          if (Math.abs(vy) < 0.75) {
            const minX = Math.min(a.x, b.x);
            const maxX = Math.max(a.x, b.x);
            const snappedX = snapCoord(projX, gridSize, true);
            if (snappedX >= minX && snappedX <= maxX) {
              projX = snappedX;
            }
            projY = a.y;
          } else if (Math.abs(vx) < 0.75) {
            const minY = Math.min(a.y, b.y);
            const maxY = Math.max(a.y, b.y);
            const snappedY = snapCoord(projY, gridSize, true);
            if (snappedY >= minY && snappedY <= maxY) {
              projY = snappedY;
            }
            projX = a.x;
          }
        }
        bestDist = dist;
        best = {
          conn,
          pos: { x: Math.round(projX * 100) / 100, y: Math.round(projY * 100) / 100 },
          segmentIndex: i,
          isHoriz,
        };
      }
    }
  }

  return best;
}

function projectPointStrictlyOnSegment(
  pt: Point,
  a: Point,
  b: Point,
  tolerance = 2
): number | null {
  const vx = b.x - a.x;
  const vy = b.y - a.y;
  const lenSq = vx * vx + vy * vy;
  if (lenSq < 1) return null;
  const t = ((pt.x - a.x) * vx + (pt.y - a.y) * vy) / lenSq;
  if (t <= 0.001 || t >= 0.999) return null;
  const projX = a.x + t * vx;
  const projY = a.y + t * vy;
  const dist = Math.hypot(pt.x - projX, pt.y - projY);
  if (dist > tolerance) return null;
  // Exclude points sitting directly on segment endpoints
  if (Math.hypot(pt.x - a.x, pt.y - a.y) <= tolerance || Math.hypot(pt.x - b.x, pt.y - b.y) <= tolerance) {
    return null;
  }
  return t;
}

/**
 * Inserts a manual bend point on the nearest wire segment to `clickPt`, preserving
 * all existing bends (both visible polyline corners and any collinear waypoints).
 */
export function insertWireBendPoint(
  conn: CircuitConnection,
  clickPt: Point,
  gridSize = 20,
  snapEnabled = true
): { bendPoint: Point; segmentIndex: number; waypoints: Point[] } | null {
  if (conn.points.length < 2) return null;
  const hit = findNearestPointOnConnections(clickPt, [conn], Infinity, gridSize, snapEnabled);
  if (!hit) return null;

  const pts = conn.points;
  const segIdx = hit.segmentIndex;
  const segA = pts[segIdx];
  const segB = pts[segIdx + 1];
  const segLen = Math.hypot(segB.x - segA.x, segB.y - segA.y);

  let bendPoint: Point = { ...hit.pos };
  // If snapped right onto a port endpoint of a long enough segment, nudge toward segment interior
  const nearStartPort = segIdx === 0 && Math.hypot(bendPoint.x - pts[0].x, bendPoint.y - pts[0].y) < 3;
  const nearEndPort =
    segIdx === pts.length - 2 &&
    Math.hypot(bendPoint.x - pts[pts.length - 1].x, bendPoint.y - pts[pts.length - 1].y) < 3;

  if ((nearStartPort || nearEndPort) && segLen >= 16) {
    const tFallback = nearStartPort ? 0.25 : 0.75;
    const rawMid = {
      x: segA.x + (segB.x - segA.x) * tFallback,
      y: segA.y + (segB.y - segA.y) * tFallback,
    };
    const snappedMid = snapPointToGrid(rawMid, gridSize, snapEnabled);
    // Keep snapped point strictly on the segment line
    if (Math.abs(segB.y - segA.y) < 0.75) {
      const minX = Math.min(segA.x, segB.x) + 4;
      const maxX = Math.max(segA.x, segB.x) - 4;
      bendPoint = {
        x: snappedMid.x >= minX && snappedMid.x <= maxX ? snappedMid.x : Math.round(rawMid.x),
        y: segA.y,
      };
    } else if (Math.abs(segB.x - segA.x) < 0.75) {
      const minY = Math.min(segA.y, segB.y) + 4;
      const maxY = Math.max(segA.y, segB.y) - 4;
      bendPoint = {
        x: segA.x,
        y: snappedMid.y >= minY && snappedMid.y <= maxY ? snappedMid.y : Math.round(rawMid.y),
      };
    } else {
      bendPoint = rawMid;
    }
  }

  const existingWaypoints = conn.waypoints ?? [];
  const nextWaypoints: Point[] = [];
  const pushDedup = (p: Point) => {
    const prev = nextWaypoints[nextWaypoints.length - 1];
    if (!prev || Math.hypot(prev.x - p.x, prev.y - p.y) > 2) {
      nextWaypoints.push({ x: Math.round(p.x * 100) / 100, y: Math.round(p.y * 100) / 100 });
    }
  };

  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    const segExtras: Array<{ pt: Point; t: number }> = [];

    for (const wp of existingWaypoints) {
      const t = projectPointStrictlyOnSegment(wp, a, b, 2);
      if (t !== null) {
        segExtras.push({ pt: wp, t });
      }
    }

    if (i === segIdx) {
      const vx = b.x - a.x;
      const vy = b.y - a.y;
      const lenSq = vx * vx + vy * vy;
      const tNew = lenSq > 1 ? Math.max(0, Math.min(1, ((bendPoint.x - a.x) * vx + (bendPoint.y - a.y) * vy) / lenSq)) : 0.5;
      segExtras.push({ pt: bendPoint, t: tNew });
    }

    segExtras.sort((u, v) => u.t - v.t);
    for (const item of segExtras) {
      pushDedup(item.pt);
    }

    if (i < pts.length - 2) {
      pushDedup(pts[i + 1]);
    }
  }

  return {
    bendPoint,
    segmentIndex: segIdx,
    waypoints: nextWaypoints,
  };
}

/**
 * Removes a single manual bend point by index. Returns undefined when no bend points remain
 * so the connection cleanly reverts to automatic obstacle-avoiding routing.
 */
export function removeWireBendPoint(
  waypoints: Point[] | undefined,
  index: number
): Point[] | undefined {
  if (!waypoints || index < 0 || index >= waypoints.length) return waypoints;
  const next = waypoints.filter((_, i) => i !== index).map((p) => ({ ...p }));
  return next.length > 0 ? next : undefined;
}

/**
 * Obstacle-avoiding orthogonal Manhattan / A* schematic wire router:
 * - Exits each port cleanly along its outward side stub (`stubDist`)
 * - Evaluates whether the fast grid-snapped Manhattan route is already obstacle-free
 * - If any component bounding box blocks the direct path, runs a bend-penalized
 *   orthogonal A* search on a snapped routing grid around all component obstacles.
 */
export function routeOrthogonalWireAvoidObstacles(
  p1: Point,
  p2: Point,
  s1?: PortSide,
  s2?: PortSide,
  components: CircuitComponent[] = [],
  gridSize = 20
): Point[] {
  const step = Math.max(10, Math.min(40, gridSize || 20));
  const obstacles: ObstacleBox[] = components
    .filter((c) => c.type !== 'sticky_note' && c.type !== 'text_label')
    .map((c) => {
      const rot = (((c.rotation || 0) % 180) + 180) % 180;
      const isQuarter = Math.abs(rot - 90) < 1;
      const w = isQuarter ? c.height : c.width;
      const h = isQuarter ? c.width : c.height;
      const cx = c.x + c.width / 2;
      const cy = c.y + c.height / 2;
      return {
        id: c.id,
        x: cx - w / 2,
        y: cy - h / 2,
        w,
        h,
      };
    });

  // 1. Fast path: check clean grid-snapped Manhattan route first
  const simple = routeSimpleOrthogonal(p1, p2, s1, s2, step);
  if (obstacles.length === 0) return simple;

  const isPathClear = (pts: Point[]) => {
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      for (const box of obstacles) {
        // Ignore the component box that owns endpoint p1 or p2 on the first/last stub touching its edge
        const isFirstTouch = i === 0 && pointInsideBox(p1, box, 2);
        const isLastTouch = i === pts.length - 2 && pointInsideBox(p2, box, 2);
        if (isFirstTouch || isLastTouch) continue;
        if (segmentIntersectsBox(a, b, box, 4)) return false;
      }
    }
    return true;
  };

  if (isPathClear(simple)) {
    return simple;
  }

  // 2. Compute outward port exit stubs snapped onto the routing grid
  const stub = step;
  const v1 = exitVector(s1);
  const v2 = exitVector(s2);
  const startRaw: Point = { x: p1.x + v1.x * stub, y: p1.y + v1.y * stub };
  const goalRaw: Point = { x: p2.x + v2.x * stub, y: p2.y + v2.y * stub };

  const startG = { x: Math.round(startRaw.x / step), y: Math.round(startRaw.y / step) };
  const goalG = { x: Math.round(goalRaw.x / step), y: Math.round(goalRaw.y / step) };

  // Bounding search window around ports + nearby obstacles
  let minGx = Math.min(startG.x, goalG.x) - 8;
  let maxGx = Math.max(startG.x, goalG.x) + 8;
  let minGy = Math.min(startG.y, goalG.y) - 8;
  let maxGy = Math.max(startG.y, goalG.y) + 8;

  for (const box of obstacles) {
    minGx = Math.min(minGx, Math.floor((box.x - step * 2) / step));
    maxGx = Math.max(maxGx, Math.ceil((box.x + box.w + step * 2) / step));
    minGy = Math.min(minGy, Math.floor((box.y - step * 2) / step));
    maxGy = Math.max(maxGy, Math.ceil((box.y + box.h + step * 2) / step));
  }

  // Keep search space bounded for real-time interactive drag responsiveness (<2ms)
  const MAX_SPAN = 90;
  if (maxGx - minGx > MAX_SPAN) {
    const cx = Math.round((startG.x + goalG.x) / 2);
    minGx = cx - Math.floor(MAX_SPAN / 2);
    maxGx = cx + Math.floor(MAX_SPAN / 2);
  }
  if (maxGy - minGy > MAX_SPAN) {
    const cy = Math.round((startG.y + goalG.y) / 2);
    minGy = cy - Math.floor(MAX_SPAN / 2);
    maxGy = cy + Math.floor(MAX_SPAN / 2);
  }

  const isCellBlocked = (gx: number, gy: number): boolean => {
    if ((gx === startG.x && gy === startG.y) || (gx === goalG.x && gy === goalG.y)) {
      return false;
    }
    const px = gx * step;
    const py = gy * step;
    for (const box of obstacles) {
      if (px > box.x - 6 && px < box.x + box.w + 6 && py > box.y - 6 && py < box.y + box.h + 6) {
        return true;
      }
    }
    return false;
  };

  // Orthogonal A* with bend penalty (direction: 0=none, 1=horiz, 2=vert)
  const DIRS: Array<{ dx: number; dy: number; dir: number }> = [
    { dx: 1, dy: 0, dir: 1 },
    { dx: -1, dy: 0, dir: 1 },
    { dx: 0, dy: 1, dir: 2 },
    { dx: 0, dy: -1, dir: 2 },
  ];

  const keyOf = (x: number, y: number, d: number) => `${x},${y},${d}`;
  const startDir = v1.x !== 0 ? 1 : v1.y !== 0 ? 2 : 0;
  const startKey = keyOf(startG.x, startG.y, startDir);

  interface NodeRec {
    x: number;
    y: number;
    dir: number;
    g: number;
    f: number;
    key: string;
  }

  const open: NodeRec[] = [
    {
      x: startG.x,
      y: startG.y,
      dir: startDir,
      g: 0,
      f: Math.abs(goalG.x - startG.x) + Math.abs(goalG.y - startG.y),
      key: startKey,
    },
  ];
  const gScore = new Map<string, number>([[startKey, 0]]);
  const cameFrom = new Map<string, { prevKey: string; x: number; y: number }>();
  const closed = new Set<string>();

  let foundKey: string | null = null;
  let iterations = 0;
  const MAX_ITER = 2200;

  while (open.length > 0 && iterations < MAX_ITER) {
    iterations++;
    // Pop lowest-f node
    let bestIdx = 0;
    for (let i = 1; i < open.length; i++) {
      if (open[i].f < open[bestIdx].f) bestIdx = i;
    }
    const cur = open[bestIdx];
    open[bestIdx] = open[open.length - 1];
    open.pop();

    if (closed.has(cur.key)) continue;
    closed.add(cur.key);

    if (cur.x === goalG.x && cur.y === goalG.y) {
      foundKey = cur.key;
      break;
    }

    for (const d of DIRS) {
      const nx = cur.x + d.dx;
      const ny = cur.y + d.dy;
      if (nx < minGx || nx > maxGx || ny < minGy || ny > maxGy) continue;
      if (isCellBlocked(nx, ny)) continue;

      const bendCost = cur.dir !== 0 && cur.dir !== d.dir ? 1.4 : 0;
      const nextG = cur.g + 1 + bendCost;
      const nKey = keyOf(nx, ny, d.dir);
      if (closed.has(nKey)) continue;

      const prevBest = gScore.get(nKey);
      if (prevBest === undefined || nextG < prevBest) {
        gScore.set(nKey, nextG);
        cameFrom.set(nKey, { prevKey: cur.key, x: cur.x, y: cur.y });
        const h = Math.abs(goalG.x - nx) + Math.abs(goalG.y - ny);
        open.push({ x: nx, y: ny, dir: d.dir, g: nextG, f: nextG + h, key: nKey });
      }
    }
  }

  if (!foundKey) {
    return simple;
  }

  // Reconstruct grid path
  const gridPts: Point[] = [{ x: goalG.x * step, y: goalG.y * step }];
  let trace = foundKey;
  while (cameFrom.has(trace)) {
    const parent = cameFrom.get(trace)!;
    gridPts.push({ x: parent.x * step, y: parent.y * step });
    trace = parent.prevKey;
  }
  gridPts.reverse();

  // Stitch exact port endpoints cleanly with orthogonal doglegs onto the first/last grid vertices
  const stitched: Point[] = [p1];
  const firstG = gridPts[0];
  if (Math.abs(p1.x - firstG.x) > 0.5 && Math.abs(p1.y - firstG.y) > 0.5) {
    if (v1.y !== 0) stitched.push({ x: p1.x, y: firstG.y });
    else stitched.push({ x: firstG.x, y: p1.y });
  }
  stitched.push(...gridPts);

  const lastG = gridPts[gridPts.length - 1];
  if (Math.abs(p2.x - lastG.x) > 0.5 && Math.abs(p2.y - lastG.y) > 0.5) {
    if (v2.y !== 0) stitched.push({ x: p2.x, y: lastG.y });
    else stitched.push({ x: lastG.x, y: p2.y });
  }
  stitched.push(p2);

  return simplifyOrthogonalPoints(stitched);
}

/**
 * Computes SVG path strings for every connection with automatic semicircular jump-over
 * bridge arcs whenever a horizontal segment crosses an unrelated vertical wire segment,
 * plus junction dots where multiple wires intentionally meet at a shared node.
 */
export function buildWireVisualTopology(
  connections: CircuitConnection[],
  jumpRadius = 6
): {
  pathByConnId: Record<string, string>;
  crossings: WireCrossing[];
  junctionDots: WireJunctionDot[];
} {
  interface Seg {
    connId: string;
    connIdx: number;
    segIdx: number;
    a: Point;
    b: Point;
    isHoriz: boolean;
    isVert: boolean;
  }

  const segments: Seg[] = [];
  const endpointCount = new Map<string, { x: number; y: number; count: number }>();

  const registerNode = (p: Point) => {
    const key = `${Math.round(p.x)},${Math.round(p.y)}`;
    const cur = endpointCount.get(key);
    if (cur) cur.count += 1;
    else endpointCount.set(key, { x: p.x, y: p.y, count: 1 });
  };

  connections.forEach((conn, connIdx) => {
    if (conn.points.length < 2) return;
    registerNode(conn.points[0]);
    registerNode(conn.points[conn.points.length - 1]);
    for (let i = 0; i < conn.points.length - 1; i++) {
      const a = conn.points[i];
      const b = conn.points[i + 1];
      const isHoriz = Math.abs(a.y - b.y) < 0.75 && Math.abs(a.x - b.x) > 1;
      const isVert = Math.abs(a.x - b.x) < 0.75 && Math.abs(a.y - b.y) > 1;
      segments.push({ connId: conn.id, connIdx, segIdx: i, a, b, isHoriz, isVert });
    }
  });

  // Detect orthogonal non-shared crossings: horizontal segment jumps cleanly over vertical segment
  const crossings: WireCrossing[] = [];
  const jumpsBySegKey = new Map<string, number[]>(); // `${connId}:${segIdx}` -> list of X positions

  const sharesEndpointPort = (c1: CircuitConnection, c2: CircuitConnection) => {
    const a1 = `${c1.from_component}::${c1.from_port}`;
    const b1 = `${c1.to_component}::${c1.to_port}`;
    const a2 = `${c2.from_component}::${c2.from_port}`;
    const b2 = `${c2.to_component}::${c2.to_port}`;
    return a1 === a2 || a1 === b2 || b1 === a2 || b1 === b2;
  };

  for (let i = 0; i < segments.length; i++) {
    const h = segments[i];
    if (!h.isHoriz) continue;
    const hx1 = Math.min(h.a.x, h.b.x);
    const hx2 = Math.max(h.a.x, h.b.x);
    const hy = h.a.y;

    for (let j = 0; j < segments.length; j++) {
      const v = segments[j];
      if (!v.isVert || v.connId === h.connId) continue;
      if (sharesEndpointPort(connections[h.connIdx], connections[v.connIdx])) continue;

      const vx = v.a.x;
      const vy1 = Math.min(v.a.y, v.b.y);
      const vy2 = Math.max(v.a.y, v.b.y);

      const margin = jumpRadius + 3;
      if (vx > hx1 + margin && vx < hx2 - margin && hy > vy1 + 3 && hy < vy2 - 3) {
        const key = `${h.connId}:${h.segIdx}`;
        if (!jumpsBySegKey.has(key)) jumpsBySegKey.set(key, []);
        const list = jumpsBySegKey.get(key)!;
        // Avoid overlapping bridge arcs if two vertical wires are closer than 2*jumpRadius
        if (!list.some((existingX) => Math.abs(existingX - vx) < jumpRadius * 2.2)) {
          list.push(vx);
          crossings.push({
            x: vx,
            y: hy,
            jumpingConnId: h.connId,
            segmentIndex: h.segIdx,
          });
        }
      }
    }
  }

  // Build final SVG path strings with semicircular bridge arcs (`A r r 0 0 sweep ...`)
  const pathByConnId: Record<string, string> = {};
  for (const conn of connections) {
    if (conn.points.length < 2) {
      pathByConnId[conn.id] = '';
      continue;
    }
    const parts: string[] = [`M ${conn.points[0].x} ${conn.points[0].y}`];
    for (let i = 0; i < conn.points.length - 1; i++) {
      const a = conn.points[i];
      const b = conn.points[i + 1];
      const jumps = jumpsBySegKey.get(`${conn.id}:${i}`);
      if (!jumps || jumps.length === 0) {
        parts.push(`L ${b.x} ${b.y}`);
        continue;
      }

      const goingRight = b.x > a.x;
      const sorted = [...jumps].sort((u, v) => (goingRight ? u - v : v - u));
      for (const jx of sorted) {
        const preX = goingRight ? jx - jumpRadius : jx + jumpRadius;
        const postX = goingRight ? jx + jumpRadius : jx - jumpRadius;
        const sweep = goingRight ? 1 : 0; // Always arch cleanly upward (-Y) over the vertical wire
        parts.push(`L ${preX} ${a.y}`);
        parts.push(`A ${jumpRadius} ${jumpRadius} 0 0 ${sweep} ${postX} ${a.y}`);
      }
      parts.push(`L ${b.x} ${b.y}`);
    }
    pathByConnId[conn.id] = parts.join(' ');
  }

  // Build junction dots where 2+ wires converge at a shared endpoint OR where a wire endpoint taps a mid-segment (T-junction)
  const junctionDots: WireJunctionDot[] = [];
  const emittedJunctionKeys = new Set<string>();

  const addJunction = (x: number, y: number) => {
    const key = `${Math.round(x)},${Math.round(y)}`;
    if (emittedJunctionKeys.has(key)) return;
    emittedJunctionKeys.add(key);
    junctionDots.push({ x, y, key });
  };

  for (const [, info] of endpointCount.entries()) {
    if (info.count >= 2) {
      addJunction(info.x, info.y);
    }
  }

  // Detect T-junctions: a wire's start or end point resting strictly on another wire's segment
  for (const conn of connections) {
    if (conn.points.length < 2) continue;
    const endpoints = [conn.points[0], conn.points[conn.points.length - 1]];
    for (const ep of endpoints) {
      for (const seg of segments) {
        if (seg.connId === conn.id) continue;
        if (seg.isHoriz) {
          const minX = Math.min(seg.a.x, seg.b.x);
          const maxX = Math.max(seg.a.x, seg.b.x);
          if (Math.abs(ep.y - seg.a.y) <= 2.5 && ep.x >= minX - 2 && ep.x <= maxX + 2) {
            addJunction(ep.x, seg.a.y);
            break;
          }
        } else if (seg.isVert) {
          const minY = Math.min(seg.a.y, seg.b.y);
          const maxY = Math.max(seg.a.y, seg.b.y);
          if (Math.abs(ep.x - seg.a.x) <= 2.5 && ep.y >= minY - 2 && ep.y <= maxY + 2) {
            addJunction(seg.a.x, ep.y);
            break;
          }
        }
      }
    }
  }

  return { pathByConnId, crossings, junctionDots };
}
