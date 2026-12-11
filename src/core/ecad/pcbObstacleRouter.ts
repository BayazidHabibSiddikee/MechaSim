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
  /** First/largest loop is the board perimeter; smaller loops are internal cut-outs. */
  boardOutlineLoops?: Point[][];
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

function polygonArea(loop: Point[]): number {
  let area = 0;
  for (let i = 0; i < loop.length; i++) {
    const a = loop[i], b = loop[(i + 1) % loop.length];
    area += a.xMm * b.yMm - b.xMm * a.yMm;
  }
  return Math.abs(area) / 2;
}

function pointInPolygon(point: Point, loop: Point[]): boolean {
  let inside = false;
  for (let i = 0, j = loop.length - 1; i < loop.length; j = i++) {
    const a = loop[i], b = loop[j];
    if (pointSegmentDistance(point, a, b) <= 1e-9) return true;
    const crosses = (a.yMm > point.yMm) !== (b.yMm > point.yMm);
    if (crosses) {
      const xAtY = ((b.xMm - a.xMm) * (point.yMm - a.yMm)) /
        (b.yMm - a.yMm) + a.xMm;
      if (point.xMm < xAtY) inside = !inside;
    }
  }
  return inside;
}

function pointMeetsOutlineClearance(point: Point, loops: Point[][], clearance: number): boolean {
  if (!loops.length) return true;
  if (!pointInPolygon(point, loops[0])) return false;
  for (const hole of loops.slice(1)) {
    if (pointInPolygon(point, hole)) return false;
  }
  for (const loop of loops) {
    for (let i = 1; i <= loop.length; i++) {
      if (pointSegmentDistance(point, loop[i - 1], loop[i % loop.length]) < clearance) return false;
    }
  }
  return true;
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
  // Raster inflation is kept below half-cell diagonal so narrow legal
  // channels between fine-pitch pads remain representable. Every final path
  // is checked again against exact geometry with a sampling error margin.
  const inflation = step / 6;
  const cols = Math.floor(input.widthMm / step) + 1;
  const rows = Math.floor(input.heightMm / step) + 1;
  if (cols * rows > 500_000) return null;
  const toIndex = (x: number, y: number) => y * cols + x;
  const toPoint = (x: number, y: number): Point => ({ xMm: x * step, yMm: y * step });
  // Normalize once: this is consulted for every raster cell and every exact
  // path sample, so sorting/filtering inside the predicate is prohibitively costly.
  const boardOutlineLoops = (input.boardOutlineLoops ?? [])
    .filter((loop) => loop.length >= 3)
    .sort((a, b) => polygonArea(b) - polygonArea(a));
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
    point.xMm > input.widthMm - edgeKeepIn || point.yMm > input.heightMm - edgeKeepIn ||
    (boardOutlineLoops.length
      ? !pointMeetsOutlineClearance(point, boardOutlineLoops, edgeKeepIn)
      : false)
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
      const x = Math.round((from.xMm + (to.xMm - from.xMm) * t) / step);
      const y = Math.round((from.yMm + (to.yMm - from.yMm) * t) / step);
      // The occupancy grid already includes half-cell clearance inflation,
      // so sampling it is both conservative and much cheaper than rescanning
      // every pad, segment and via for each lead sample.
      if (isBlockedCell(x, y)) return false;
    }
    return true;
  };

  const neighbourDirections = input.routingAngleMode === 'orthogonal'
    ? [[1, 0], [-1, 0], [0, 1], [0, -1]]
    : [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
  const escapeRadius = 16; // 4 mm search around each pad at the 0.25 mm grid
  const candidatesPerSector = 6;
  type EscapeCandidate = { x: number; y: number; index: number; leadCost: number; score: number };
  const findEscapeCandidates = (
    cx: number,
    cy: number,
    origin: Point,
    target: Point
  ): EscapeCandidate[] => {
    const sectors: EscapeCandidate[][] = Array.from({ length: 8 }, () => []);
    for (let radius = 1; radius <= escapeRadius; radius++) {
      for (let dx = -radius; dx <= radius; dx++) {
        for (const dy of [-radius, radius]) {
          const x = cx + dx, y = cy + dy;
          if (x < 0 || y < 0 || x >= cols || y >= rows || isBlockedCell(x, y)) continue;
          if (!leadIsClear(origin, toPoint(x, y))) continue;
          const openNeighbours = neighbourDirections.reduce((count, [nx, ny]) =>
            count + (isBlockedCell(x + nx, y + ny) ? 0 : 1), 0);
          let localOpen = 0;
          for (let oy = -2; oy <= 2; oy++) for (let ox = -2; ox <= 2; ox++) {
            if (!isBlockedCell(x + ox, y + oy)) localOpen++;
          }
          const leadCost = Math.hypot(x - cx, y - cy);
          const targetDistance = Math.hypot(target.xMm / step - x, target.yMm / step - y);
          const score = openNeighbours * 20 + localOpen * 0.5 - leadCost * 2 - targetDistance * 0.005;
          const sector = (Math.floor((Math.atan2(dy, dx) + Math.PI) / (Math.PI / 4)) + 8) % 8;
          const bucket = sectors[sector];
          bucket.push({ x, y, index: toIndex(x, y), leadCost, score });
          bucket.sort((a, b) => b.score - a.score);
          if (bucket.length > candidatesPerSector) bucket.pop();
        }
      }
      for (let dy = -radius + 1; dy < radius; dy++) {
        for (const dx of [-radius, radius]) {
          const x = cx + dx, y = cy + dy;
          if (x < 0 || y < 0 || x >= cols || y >= rows || isBlockedCell(x, y)) continue;
          if (!leadIsClear(origin, toPoint(x, y))) continue;
          const openNeighbours = neighbourDirections.reduce((count, [nx, ny]) =>
            count + (isBlockedCell(x + nx, y + ny) ? 0 : 1), 0);
          let localOpen = 0;
          for (let oy = -2; oy <= 2; oy++) for (let ox = -2; ox <= 2; ox++) {
            if (!isBlockedCell(x + ox, y + oy)) localOpen++;
          }
          const leadCost = Math.hypot(x - cx, y - cy);
          const targetDistance = Math.hypot(target.xMm / step - x, target.yMm / step - y);
          const score = openNeighbours * 20 + localOpen * 0.5 - leadCost * 2 - targetDistance * 0.005;
          const sector = (Math.floor((Math.atan2(dy, dx) + Math.PI) / (Math.PI / 4)) + 8) % 8;
          const bucket = sectors[sector];
          bucket.push({ x, y, index: toIndex(x, y), leadCost, score });
          bucket.sort((a, b) => b.score - a.score);
          if (bucket.length > candidatesPerSector) bucket.pop();
        }
      }
    }
    const unique = new Map<number, EscapeCandidate>();
    for (const candidate of sectors.flat()) {
      const existing = unique.get(candidate.index);
      if (!existing || candidate.score > existing.score) unique.set(candidate.index, candidate);
    }
    return [...unique.values()];
  };

  const startCandidates = findEscapeCandidates(startX, startY, input.start, input.end);
  const endCandidates = findEscapeCandidates(endX, endY, input.end, input.start);
  if (startCandidates.length === 0 || endCandidates.length === 0) return null;

  const directions = input.routingAngleMode === 'orthogonal'
    ? [[1,0],[-1,0],[0,1],[0,-1]]
    : [[1,0],[-1,0],[0,1],[0,-1],[1,1],[1,-1],[-1,1],[-1,-1]];
  const total = cols * rows;
  const best = new Float64Array(total); best.fill(Number.POSITIVE_INFINITY);
  const parent = new Int32Array(total); parent.fill(-1);
  const closed = new Uint8Array(total);
  const heap = new MinHeap();
  const endMask = new Uint8Array(total);
  for (const candidate of endCandidates) endMask[candidate.index] = 1;
  const targetGridX = Math.round(input.end.xMm / step);
  const targetGridY = Math.round(input.end.yMm / step);
  // Exact admissible lower bound to the destination escape square. The
  // previous scalar 2R subtraction collapsed short routes to Dijkstra (h=0)
  // and made each reroute pass repeatedly explore most of the board.
  const heuristic = (x: number, y: number) => {
    const dx = Math.max(0, Math.abs(targetGridX - x) - escapeRadius);
    const dy = Math.max(0, Math.abs(targetGridY - y) - escapeRadius);
    return input.routingAngleMode === 'orthogonal'
      ? dx + dy
      : Math.max(dx, dy) + (Math.SQRT2 - 1) * Math.min(dx, dy);
  };
  for (const candidate of startCandidates) {
    if (candidate.leadCost >= best[candidate.index]) continue;
    best[candidate.index] = candidate.leadCost;
    heap.push({
      x: candidate.x, y: candidate.y,
      g: candidate.leadCost,
      f: candidate.leadCost + heuristic(candidate.x, candidate.y),
      parent: -1, direction: -1,
    });
  }
  let visited = 0;
  while (heap.size && visited < total) {
    const current = heap.pop()!;
    const index = toIndex(current.x, current.y);
    // Ignore superseded heap entries; without this guard an older, more
    // expensive path can close a cell before its improved entry is popped.
    if (closed[index] || current.g > best[index] + 1e-9) continue;
    closed[index] = 1; visited++;
    if (endMask[index] === 1) {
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

      // Exact-shape validation is the authority; the raster is only the search
      // accelerator. Sampling margin covers the maximum half-step between
      // validation points so the smaller occupancy inflation cannot leak an
      // actual clearance violation into the returned route.
      const validationMargin = step / 6 + 1e-4;
      const edgeKeepIn = input.clearanceMm + input.traceWidthMm / 2 + validationMargin;
      const isExactPathClear = (): boolean => {
        for (let segmentIndex = 1; segmentIndex < compact.length; segmentIndex++) {
          const a = compact[segmentIndex - 1], b = compact[segmentIndex];
          const length = Math.hypot(b.xMm - a.xMm, b.yMm - a.yMm);
          const samples = Math.max(1, Math.ceil(length / (step / 3)));
          for (let sample = 0; sample <= samples; sample++) {
            const t = sample / samples;
            const point = {
              xMm: a.xMm + (b.xMm - a.xMm) * t,
              yMm: a.yMm + (b.yMm - a.yMm) * t,
            };
            if (
              point.xMm < edgeKeepIn || point.yMm < edgeKeepIn ||
              point.xMm > input.widthMm - edgeKeepIn ||
              point.yMm > input.heightMm - edgeKeepIn ||
              (boardOutlineLoops.length &&
                !pointMeetsOutlineClearance(point, boardOutlineLoops, edgeKeepIn))
            ) return false;

            for (const pad of input.pads) {
              if (pad.drillMm === 0 && input.layer !== 'F.Cu') continue;
              if (pad.netName === input.netName || pad.id === input.start.id || pad.id === input.end.id) continue;
              if (pointToPadCopperDistance(point, {
                xMm: pad.xMm, yMm: pad.yMm, shape: pad.shape ?? 'rect',
                widthMm: pad.widthMm, heightMm: pad.heightMm, rotationDeg: pad.rotationDeg,
              }) <= input.clearanceMm + input.traceWidthMm / 2 + validationMargin) return false;
            }
            for (const trace of input.traces) {
              if (trace.layer !== input.layer || trace.netName === input.netName) continue;
              const required = input.clearanceMm + (input.traceWidthMm + trace.widthMm) / 2 + validationMargin;
              for (let i = 1; i < trace.points.length; i++) {
                if (pointSegmentDistance(point, trace.points[i - 1], trace.points[i]) <= required) return false;
              }
            }
            for (const via of input.vias) {
              if (via.netName === input.netName) continue;
              if (Math.hypot(point.xMm - via.xMm, point.yMm - via.yMm) <=
                  via.outerDiaMm / 2 + input.clearanceMm + input.traceWidthMm / 2 + validationMargin) return false;
            }
            for (const keepout of input.keepouts ?? []) {
              if (Math.hypot(point.xMm - keepout.xMm, point.yMm - keepout.yMm) <=
                  keepout.radiusMm + input.clearanceMm + input.traceWidthMm / 2 + validationMargin) return false;
            }
          }
        }
        return true;
      };
      if (isExactPathClear()) {
        return compact.map(p => ({ xMm: Number(p.xMm.toFixed(3)), yMm: Number(p.yMm.toFixed(3)) }));
      }
      continue;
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
