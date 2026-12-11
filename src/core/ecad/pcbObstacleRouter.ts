import { pointToPadCopperDistance } from './pcbGeometry';
type Point = { xMm: number; yMm: number };
type Pad = Point & { id: string; netName: string | null; widthMm: number; heightMm: number; drillMm: number; shape?: 'circle' | 'rect' | 'oval'; rotationDeg?: number };
type Trace = { netName: string; layer: 'F.Cu' | 'B.Cu'; widthMm: number; points: Point[] };
type Via = Point & { netName: string; outerDiaMm: number };
type RouterInput = {
  widthMm: number;
  heightMm: number;
  gridPitchMm: number;
  clearanceMm: number;
  traceWidthMm: number;
  routingAngleMode: '45deg' | 'orthogonal';
  layer: 'F.Cu' | 'B.Cu';
  netName: string;
  start: Pad;
  end: Pad;
  pads: Pad[];
  traces: Trace[];
  vias: Via[];
  keepouts?: Array<Point & { radiusMm: number }>;
};
type Cell = { x: number; y: number; g: number; f: number; parent: number; direction: number };

class MinHeap {
  private items: Cell[] = [];
  get size(): number { return this.items.length; }
  push(value: Cell): void {
    this.items.push(value);
    let i = this.items.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (this.items[p].f <= value.f) break;
      this.items[i] = this.items[p]; i = p;
    }
    this.items[i] = value;
  }
  pop(): Cell | undefined {
    if (!this.items.length) return undefined;
    const root = this.items[0];
    const last = this.items.pop()!;
    if (this.items.length) {
      let i = 0;
      while (true) {
        const left = i * 2 + 1, right = left + 1;
        if (left >= this.items.length) break;
        const child = right < this.items.length && this.items[right].f < this.items[left].f ? right : left;
        if (this.items[child].f >= last.f) break;
        this.items[i] = this.items[child]; i = child;
      }
      this.items[i] = last;
    }
    return root;
  }
}

function pointSegmentDistance(p: Point, a: Point, b: Point): number {
  const dx = b.xMm - a.xMm, dy = b.yMm - a.yMm;
  const lengthSq = dx * dx + dy * dy;
  if (lengthSq < 1e-12) return Math.hypot(p.xMm - a.xMm, p.yMm - a.yMm);
  const t = Math.max(0, Math.min(1, ((p.xMm - a.xMm) * dx + (p.yMm - a.yMm) * dy) / lengthSq));
  return Math.hypot(p.xMm - (a.xMm + t * dx), p.yMm - (a.yMm + t * dy));
}

function pointBlocked(p: Point, input: RouterInput, cellInflation: number): boolean {
  const edge = input.clearanceMm + input.traceWidthMm / 2 + cellInflation;
  if (p.xMm < edge || p.yMm < edge || p.xMm > input.widthMm - edge || p.yMm > input.heightMm - edge) return true;

  for (const pad of input.pads) {
    if (pad.drillMm === 0 && input.layer !== 'F.Cu') continue;
    if (pad.netName === input.netName || pad.id === input.start.id || pad.id === input.end.id) continue;
    const padDistance = pointToPadCopperDistance(p, {
      xMm: pad.xMm,
      yMm: pad.yMm,
      shape: pad.shape ?? 'rect',
      widthMm: pad.widthMm,
      heightMm: pad.heightMm,
      rotationDeg: pad.rotationDeg,
    });
    if (padDistance <= input.clearanceMm + input.traceWidthMm / 2 + cellInflation) return true;
  }
  for (const trace of input.traces) {
    if (trace.layer !== input.layer || trace.netName === input.netName) continue;
    const radius = input.clearanceMm + (input.traceWidthMm + trace.widthMm) / 2 + cellInflation;
    for (let i = 1; i < trace.points.length; i++) {
      if (pointSegmentDistance(p, trace.points[i - 1], trace.points[i]) <= radius) return true;
    }
  }
  for (const via of input.vias) {
    if (via.netName === input.netName) continue;
    if (Math.hypot(p.xMm - via.xMm, p.yMm - via.yMm) <= via.outerDiaMm / 2 + input.clearanceMm + input.traceWidthMm / 2 + cellInflation) return true;
  }
  for (const keepout of input.keepouts ?? []) {
    if (Math.hypot(p.xMm - keepout.xMm, p.yMm - keepout.yMm) <= keepout.radiusMm + input.clearanceMm + input.traceWidthMm / 2 + cellInflation) return true;
  }
  return false;
}

/**
 * Grid-based A* router. Obstacles are conservatively inflated by half a cell diagonal,
 * so the generated polyline avoids different-net pads, same-layer tracks, vias and board edges.
 * Returns null when no legal path exists; it never falls back to a straight-line collision.
 */
export function findObstacleAwarePcbRoute(input: RouterInput): Point[] | null {
  // A quarter-millimeter grid preserves narrow legal channels between fine-pitch pads.
  // Increase pitch adaptively on unusually large boards to cap memory and search cost.
  const baseStep = Math.max(0.2, Math.min(0.25, input.gridPitchMm / 8));
  const step = Math.max(baseStep, Math.sqrt((input.widthMm * input.heightMm) / 450_000));
  const inflation = step * Math.SQRT2 / 2;
  const cols = Math.floor(input.widthMm / step) + 1;
  const rows = Math.floor(input.heightMm / step) + 1;
  if (cols * rows > 500_000) return null;
  const toIndex = (x: number, y: number) => y * cols + x;
  const toPoint = (x: number, y: number): Point => ({ xMm: x * step, yMm: y * step });
  // Rasterize obstacle geometry once. Testing every candidate A* cell against
  // every pad and trace segment made larger boards scale poorly.
  const blocked = new Uint8Array(cols * rows);
  const markBounds = (
    minX: number, minY: number, maxX: number, maxY: number,
    predicate: (point: Point) => boolean
  ) => {
    const x0 = Math.max(0, Math.floor(minX / step));
    const y0 = Math.max(0, Math.floor(minY / step));
    const x1 = Math.min(cols - 1, Math.ceil(maxX / step));
    const y1 = Math.min(rows - 1, Math.ceil(maxY / step));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      if (predicate(toPoint(x, y))) blocked[toIndex(x, y)] = 1;
    }
  };
  const edgeKeepIn = input.clearanceMm + input.traceWidthMm / 2 + inflation;
  markBounds(0, 0, input.widthMm, input.heightMm, (point) =>
    point.xMm < edgeKeepIn || point.yMm < edgeKeepIn ||
    point.xMm > input.widthMm - edgeKeepIn || point.yMm > input.heightMm - edgeKeepIn
  );
  for (const pad of input.pads) {
    if ((pad.drillMm === 0 && input.layer !== 'F.Cu') ||
        pad.netName === input.netName || pad.id === input.start.id || pad.id === input.end.id) continue;
    const radius = input.clearanceMm + input.traceWidthMm / 2 + inflation;
    const angle = ((pad.rotationDeg ?? 0) * Math.PI) / 180;
    const extentX = Math.abs(Math.cos(angle)) * pad.widthMm / 2 + Math.abs(Math.sin(angle)) * pad.heightMm / 2;
    const extentY = Math.abs(Math.sin(angle)) * pad.widthMm / 2 + Math.abs(Math.cos(angle)) * pad.heightMm / 2;
    const boundsX = pad.shape === 'circle' ? Math.max(pad.widthMm, pad.heightMm) / 2 : extentX;
    const boundsY = pad.shape === 'circle' ? Math.max(pad.widthMm, pad.heightMm) / 2 : extentY;
    markBounds(pad.xMm - boundsX - radius, pad.yMm - boundsY - radius,
      pad.xMm + boundsX + radius, pad.yMm + boundsY + radius,
      (point) => pointToPadCopperDistance(point, {
        xMm: pad.xMm, yMm: pad.yMm, shape: pad.shape ?? 'rect',
        widthMm: pad.widthMm, heightMm: pad.heightMm, rotationDeg: pad.rotationDeg,
      }) <= radius
    );
  }
  for (const trace of input.traces) {
    if (trace.layer !== input.layer || trace.netName === input.netName) continue;
    const radius = input.clearanceMm + (input.traceWidthMm + trace.widthMm) / 2 + inflation;
    for (let i = 1; i < trace.points.length; i++) {
      const a = trace.points[i - 1], b = trace.points[i];
      markBounds(Math.min(a.xMm, b.xMm) - radius, Math.min(a.yMm, b.yMm) - radius,
        Math.max(a.xMm, b.xMm) + radius, Math.max(a.yMm, b.yMm) + radius,
        (point) => pointSegmentDistance(point, a, b) <= radius
      );
    }
  }
  for (const via of input.vias) {
    if (via.netName === input.netName) continue;
    const radius = via.outerDiaMm / 2 + input.clearanceMm + input.traceWidthMm / 2 + inflation;
    markBounds(via.xMm - radius, via.yMm - radius, via.xMm + radius, via.yMm + radius,
      (point) => Math.hypot(point.xMm - via.xMm, point.yMm - via.yMm) <= radius
    );
  }
  for (const keepout of input.keepouts ?? []) {
    const radius = keepout.radiusMm + input.clearanceMm + input.traceWidthMm / 2 + inflation;
    markBounds(keepout.xMm - radius, keepout.yMm - radius, keepout.xMm + radius, keepout.yMm + radius,
      (point) => Math.hypot(point.xMm - keepout.xMm, point.yMm - keepout.yMm) <= radius
    );
  }
  const isBlockedCell = (x: number, y: number): boolean =>
    x < 0 || y < 0 || x >= cols || y >= rows || blocked[toIndex(x, y)] === 1;
  const startX = Math.max(0, Math.min(cols - 1, Math.round(input.start.xMm / step)));
  const startY = Math.max(0, Math.min(rows - 1, Math.round(input.start.yMm / step)));
  const endX = Math.max(0, Math.min(cols - 1, Math.round(input.end.xMm / step)));
  const endY = Math.max(0, Math.min(rows - 1, Math.round(input.end.yMm / step)));

  const leadIsClear = (from: Point, to: Point): boolean => {
    const distance = Math.hypot(to.xMm - from.xMm, to.yMm - from.yMm);
    const samples = Math.max(1, Math.ceil(distance / (step / 3)));
    for (let i = 1; i <= samples; i++) {
      const t = i / samples;
      const point = {
        xMm: from.xMm + (to.xMm - from.xMm) * t,
        yMm: from.yMm + (to.yMm - from.yMm) * t,
      };
      if (pointBlocked(point, input, inflation)) return false;
    }
    return true;
  };
  // A crowded fine-pitch connector may have no clear lead among the first
  // few grid rings. Search radial escape corridors out to 16 mm rather than
  // rejecting a valid board merely because the nearest free cell is trapped.
  // Each candidate still requires a fully clear straight pad-entry/exit lead.
  const escapeDirections = Array.from({ length: 48 }, (_, index) => {
    const angle = (index / 48) * Math.PI * 2;
    return [Math.cos(angle), Math.sin(angle)] as const;
  });
  const freeDirections = input.routingAngleMode === 'orthogonal'
    ? [[1, 0], [-1, 0], [0, 1], [0, -1]]
    : [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
  const findFree = (
    cx: number,
    cy: number,
    origin: Point,
    target: Point
  ): [number, number] | null => {
    // Do not take the first visible cell around a pad. Several cells can have
    // a clear lead but terminate in a pocket between neighbouring connector
    // pads. Prefer an escape cell with the largest open neighbourhood, then
    // the shortest lead and the closest direction toward the target.
    const candidates = new Map<number, { x: number; y: number; score: number }>();
    for (let radius = 1; radius <= 40; radius++) {
      for (const [dx, dy] of escapeDirections) {
        const x = cx + Math.round(dx * radius), y = cy + Math.round(dy * radius);
        if (x < 0 || y < 0 || x >= cols || y >= rows || isBlockedCell(x, y)) continue;
        const index = toIndex(x, y);
        if (candidates.has(index) || !leadIsClear(origin, toPoint(x, y))) continue;
        const openNeighbours = freeDirections.reduce((count, [nx, ny]) =>
          count + (isBlockedCell(x + nx, y + ny) ? 0 : 1), 0);
        const leadLength = Math.hypot(x - cx, y - cy);
        const targetDistance = Math.hypot(target.xMm / step - x, target.yMm / step - y);
        const score = openNeighbours * 100 - leadLength * 1.5 - targetDistance * 0.02;
        candidates.set(index, { x, y, score });
      }
      // Once we have a completely open escape neighbourhood at this small
      // radius, later rings cannot improve its primary score materially.
      if ([...candidates.values()].some((candidate) => {
        const x = candidate.x, y = candidate.y;
        return freeDirections.every(([nx, ny]) => !isBlockedCell(x + nx, y + ny)) &&
          Math.hypot(x - cx, y - cy) <= radius;
      })) break;
    }
    const best = [...candidates.values()].sort((a, b) => b.score - a.score)[0];
    return best ? [best.x, best.y] : null;
  };
  const start = findFree(startX, startY, input.start, input.end);
  const end = findFree(endX, endY, input.end, input.start);
  if (!start || !end) return null;

  const directions = input.routingAngleMode === 'orthogonal'
    ? [[1,0],[-1,0],[0,1],[0,-1]]
    : [[1,0],[-1,0],[0,1],[0,-1],[1,1],[1,-1],[-1,1],[-1,-1]];
  const total = cols * rows;
  const best = new Float64Array(total); best.fill(Number.POSITIVE_INFINITY);
  const parent = new Int32Array(total); parent.fill(-1);
  const closed = new Uint8Array(total);
  const heap = new MinHeap();
  const startIndex = toIndex(start[0], start[1]), endIndex = toIndex(end[0], end[1]);
  const heuristic = (x: number, y: number) => input.routingAngleMode === 'orthogonal'
    ? Math.abs(end[0] - x) + Math.abs(end[1] - y)
    : Math.max(Math.abs(end[0] - x), Math.abs(end[1] - y)) + (Math.SQRT2 - 1) * Math.min(Math.abs(end[0] - x), Math.abs(end[1] - y));
  best[startIndex] = 0;
  heap.push({ x: start[0], y: start[1], g: 0, f: heuristic(start[0], start[1]), parent: -1, direction: -1 });
  let visited = 0;
  while (heap.size && visited < total) {
    const current = heap.pop()!;
    const index = toIndex(current.x, current.y);
    if (closed[index]) continue;
    closed[index] = 1; visited++;
    if (index === endIndex) {
      const cells: Point[] = [];
      let cursor = index;
      while (cursor >= 0) {
        const x = cursor % cols, y = Math.floor(cursor / cols);
        cells.push(toPoint(x, y));
        cursor = parent[cursor];
      }
      cells.reverse();
      const points: Point[] = [input.start, ...cells, input.end];
      const compact: Point[] = [];
      for (const point of points) {
        while (compact.length >= 2) {
          const a = compact[compact.length - 2], b = compact[compact.length - 1];
          const cross = (b.xMm - a.xMm) * (point.yMm - b.yMm) -
            (b.yMm - a.yMm) * (point.xMm - b.xMm);
          const dot = (b.xMm - a.xMm) * (point.xMm - b.xMm) +
            (b.yMm - a.yMm) * (point.yMm - b.yMm);
          if (Math.abs(cross) > 1e-6 || dot < 0) break;
          compact.pop();
        }
        const last = compact[compact.length - 1];
        if (!last || Math.hypot(point.xMm - last.xMm, point.yMm - last.yMm) > 0.02) compact.push(point);
      }
      return compact.map(p => ({ xMm: Number(p.xMm.toFixed(3)), yMm: Number(p.yMm.toFixed(3)) }));
    }
    for (let d = 0; d < directions.length; d++) {
      const [dx, dy] = directions[d];
      const nx = current.x + dx, ny = current.y + dy;
      if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue;
      const nextIndex = toIndex(nx, ny);
      if (closed[nextIndex]) continue;
      if (isBlockedCell(nx, ny)) continue;
      // Prevent diagonal corner cutting between two blocked orthogonal cells.
      if (dx !== 0 && dy !== 0 &&
          (isBlockedCell(current.x + dx, current.y) ||
           isBlockedCell(current.x, current.y + dy))) continue;
      const g = current.g + (dx !== 0 && dy !== 0 ? Math.SQRT2 : 1);
      if (g >= best[nextIndex]) continue;
      best[nextIndex] = g;
      parent[nextIndex] = index;
      heap.push({ x: nx, y: ny, g, f: g + heuristic(nx, ny), parent: index, direction: d });
    }
  }
  return null;
}
