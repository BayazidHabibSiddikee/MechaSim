export type PcbGeometryPoint = { xMm: number; yMm: number };
export type PcbGeometryPad = PcbGeometryPoint & {
  shape: 'circle' | 'rect' | 'oval';
  widthMm: number;
  heightMm: number;
  rotationDeg?: number;
};

export function toPadLocal(point: PcbGeometryPoint, pad: PcbGeometryPad): PcbGeometryPoint {
  const angle = -((pad.rotationDeg ?? 0) * Math.PI) / 180;
  const dx = point.xMm - pad.xMm, dy = point.yMm - pad.yMm;
  return {
    xMm: dx * Math.cos(angle) - dy * Math.sin(angle),
    yMm: dx * Math.sin(angle) + dy * Math.cos(angle),
  };
}

export function pointToPadCopperDistance(point: PcbGeometryPoint, pad: PcbGeometryPad): number {
  const local = toPadLocal(point, pad);
  const rx = Math.max(0, pad.widthMm / 2), ry = Math.max(0, pad.heightMm / 2);
  if (pad.shape === 'circle') return Math.max(0, Math.hypot(local.xMm, local.yMm) - Math.max(rx, ry));
  if (pad.shape === 'oval') {
    const a = Math.max(rx, 1e-9), b = Math.max(ry, 1e-9);
    const px = Math.abs(local.xMm), py = Math.abs(local.yMm);
    if ((px / a) ** 2 + (py / b) ** 2 <= 1) return 0;
    if (px < 1e-12) return Math.max(0, py - b);
    if (py < 1e-12) return Math.max(0, px - a);
    // Find the nearest point on the ellipse boundary by minimizing Euclidean
    // distance over its first quadrant. The radial approximation is not the
    // true shortest distance except on the principal axes.
    const distanceAt = (theta: number) =>
      (a * Math.cos(theta) - px) ** 2 + (b * Math.sin(theta) - py) ** 2;
    let lo = 0, hi = Math.PI / 2;
    const ratio = (Math.sqrt(5) - 1) / 2;
    let left = hi - ratio * (hi - lo), right = lo + ratio * (hi - lo);
    let leftValue = distanceAt(left), rightValue = distanceAt(right);
    for (let i = 0; i < 48; i++) {
      if (leftValue <= rightValue) {
        hi = right; right = left; rightValue = leftValue;
        left = hi - ratio * (hi - lo); leftValue = distanceAt(left);
      } else {
        lo = left; left = right; leftValue = rightValue;
        right = lo + ratio * (hi - lo); rightValue = distanceAt(right);
      }
    }
    return Math.sqrt(Math.max(0, Math.min(distanceAt(lo), distanceAt(hi), distanceAt((lo + hi) / 2))));
  }
  const dx = Math.max(Math.abs(local.xMm) - rx, 0);
  const dy = Math.max(Math.abs(local.yMm) - ry, 0);
  return Math.hypot(dx, dy);
}

function pointToSegmentDistance(point: PcbGeometryPoint, start: PcbGeometryPoint, end: PcbGeometryPoint): number {
  const dx = end.xMm - start.xMm, dy = end.yMm - start.yMm;
  const lengthSq = dx * dx + dy * dy;
  if (lengthSq <= 1e-12) return Math.hypot(point.xMm - start.xMm, point.yMm - start.yMm);
  const t = Math.max(0, Math.min(1, ((point.xMm - start.xMm) * dx + (point.yMm - start.yMm) * dy) / lengthSq));
  return Math.hypot(point.xMm - (start.xMm + t * dx), point.yMm - (start.yMm + t * dy));
}

function segmentSegmentDistance(a: PcbGeometryPoint, b: PcbGeometryPoint, c: PcbGeometryPoint, d: PcbGeometryPoint): number {
  const orient = (p: PcbGeometryPoint, q: PcbGeometryPoint, r: PcbGeometryPoint) =>
    (q.xMm - p.xMm) * (r.yMm - p.yMm) - (q.yMm - p.yMm) * (r.xMm - p.xMm);
  const o1 = orient(a, b, c), o2 = orient(a, b, d), o3 = orient(c, d, a), o4 = orient(c, d, b);
  if (((o1 > 1e-9 && o2 < -1e-9) || (o1 < -1e-9 && o2 > 1e-9)) &&
      ((o3 > 1e-9 && o4 < -1e-9) || (o3 < -1e-9 && o4 > 1e-9))) return 0;
  return Math.min(pointToSegmentDistance(a, c, d), pointToSegmentDistance(b, c, d),
    pointToSegmentDistance(c, a, b), pointToSegmentDistance(d, a, b));
}

export function segmentToPadCopperDistance(
  start: PcbGeometryPoint,
  end: PcbGeometryPoint,
  pad: PcbGeometryPad
): number {
  const a = toPadLocal(start, pad), b = toPadLocal(end, pad);
  const hx = Math.max(0, pad.widthMm / 2), hy = Math.max(0, pad.heightMm / 2);
  if (pad.shape === 'circle') {
    return Math.max(0, pointToSegmentDistance({ xMm: 0, yMm: 0 }, a, b) - Math.max(hx, hy));
  }
  if (pad.shape === 'rect') {
    // Liang–Barsky clipping: if the segment enters the rectangle, copper distance is zero.
    let t0 = 0, t1 = 1;
    const dx = b.xMm - a.xMm, dy = b.yMm - a.yMm;
    const clips: Array<[number, number]> = [[-dx, a.xMm + hx], [dx, hx - a.xMm], [-dy, a.yMm + hy], [dy, hy - a.yMm]];
    for (const [p, q] of clips) {
      if (Math.abs(p) < 1e-12) {
        if (q < 0) { t0 = 2; break; }
        continue;
      }
      const ratio = q / p;
      if (p < 0) t0 = Math.max(t0, ratio);
      else t1 = Math.min(t1, ratio);
      if (t0 > t1) break;
    }
    if (t0 <= t1 && t0 <= 1 && t1 >= 0) return 0;
    const corners = [
      { xMm: -hx, yMm: -hy }, { xMm: hx, yMm: -hy },
      { xMm: hx, yMm: hy }, { xMm: -hx, yMm: hy },
    ];
    let best = Math.min(
      pointToPadCopperDistance(a, { xMm: 0, yMm: 0, shape: 'rect', widthMm: pad.widthMm, heightMm: pad.heightMm }),
      pointToPadCopperDistance(b, { xMm: 0, yMm: 0, shape: 'rect', widthMm: pad.widthMm, heightMm: pad.heightMm })
    );
    for (let i = 0; i < 4; i++) best = Math.min(best, segmentSegmentDistance(a, b, corners[i], corners[(i + 1) % 4]));
    return best;
  }
  const distanceAt = (t: number) => pointToPadCopperDistance({
    xMm: a.xMm + (b.xMm - a.xMm) * t,
    yMm: a.yMm + (b.yMm - a.yMm) * t,
  }, { xMm: 0, yMm: 0, shape: 'oval', widthMm: pad.widthMm, heightMm: pad.heightMm });
  let lo = 0, hi = 1;
  for (let i = 0; i < 24; i++) {
    const m1 = lo + (hi - lo) / 3, m2 = hi - (hi - lo) / 3;
    if (distanceAt(m1) <= distanceAt(m2)) hi = m2;
    else lo = m1;
  }
  return Math.min(distanceAt(0), distanceAt(1), distanceAt((lo + hi) / 2));
}

export function padCopperCorners(pad: PcbGeometryPad): PcbGeometryPoint[] {
  if (pad.shape !== 'rect') return [];
  const hx = pad.widthMm / 2, hy = pad.heightMm / 2;
  const angle = ((pad.rotationDeg ?? 0) * Math.PI) / 180;
  return [[-hx, -hy], [hx, -hy], [hx, hy], [-hx, hy]].map(([x, y]) => ({
    xMm: pad.xMm + x * Math.cos(angle) - y * Math.sin(angle),
    yMm: pad.yMm + x * Math.sin(angle) + y * Math.cos(angle),
  }));
}

function padBoundarySamples(pad: PcbGeometryPad, count = 96): PcbGeometryPoint[] {
  if (pad.shape === 'rect') return padCopperCorners(pad);
  const rx = Math.max(pad.widthMm / 2, 1e-9);
  const ry = pad.shape === 'circle' ? rx : Math.max(pad.heightMm / 2, 1e-9);
  const angle = ((pad.rotationDeg ?? 0) * Math.PI) / 180;
  return Array.from({ length: count }, (_, index) => {
    const theta = (index / count) * Math.PI * 2;
    const x = rx * Math.cos(theta), y = ry * Math.sin(theta);
    return {
      xMm: pad.xMm + x * Math.cos(angle) - y * Math.sin(angle),
      yMm: pad.yMm + x * Math.sin(angle) + y * Math.cos(angle),
    };
  });
}

export function padToPadCopperDistance(a: PcbGeometryPad, b: PcbGeometryPad): number {
  const aCorners = padCopperCorners(a);
  const bCorners = padCopperCorners(b);
  if (!aCorners.length && !bCorners.length) {
    const aSamples = padBoundarySamples(a), bSamples = padBoundarySamples(b);
    let sampledBest = Number.POSITIVE_INFINITY;
    for (const point of aSamples) sampledBest = Math.min(sampledBest, pointToPadCopperDistance(point, b));
    for (const point of bSamples) sampledBest = Math.min(sampledBest, pointToPadCopperDistance(point, a));
    if (pointToPadCopperDistance(a, b) <= 1e-9 || pointToPadCopperDistance(b, a) <= 1e-9) return 0;
    return sampledBest;
  }
  let best = Number.POSITIVE_INFINITY;
  const measureEdges = (corners: PcbGeometryPoint[], target: PcbGeometryPad) => {
    for (let i = 0; i < corners.length; i++) {
      const start = corners[i], end = corners[(i + 1) % corners.length];
      best = Math.min(best, segmentToPadCopperDistance(start, end, target));
      if (best <= 1e-9) return;
    }
  };
  if (aCorners.length) measureEdges(aCorners, b);
  if (bCorners.length && best > 1e-9) measureEdges(bCorners, a);
  if (!aCorners.length && best > 1e-9) {
    const samples = padBoundarySamples(a);
    for (const point of samples) best = Math.min(best, segmentToPadCopperDistance(point, point, b));
  } else if (!bCorners.length && best > 1e-9) {
    const samples = padBoundarySamples(b);
    for (const point of samples) best = Math.min(best, segmentToPadCopperDistance(point, point, a));
  }
  return best;
}
