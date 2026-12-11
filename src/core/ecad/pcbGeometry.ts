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
    // KiCad/Gerber oval pads are obround capsules, not ellipses: a straight
    // center segment with semicircular ends. Measure against that Minkowski sum.
    const radius = Math.min(rx, ry);
    const halfSegment = Math.abs(rx - ry);
    const start = rx >= ry
      ? { xMm: -halfSegment, yMm: 0 }
      : { xMm: 0, yMm: -halfSegment };
    const end = rx >= ry
      ? { xMm: halfSegment, yMm: 0 }
      : { xMm: 0, yMm: halfSegment };
    return Math.max(0, pointToSegmentDistance(local, start, end) - radius);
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
  const radius = Math.min(hx, hy);
  const halfSegment = Math.abs(hx - hy);
  const capsuleStart = hx >= hy
    ? { xMm: -halfSegment, yMm: 0 }
    : { xMm: 0, yMm: -halfSegment };
  const capsuleEnd = hx >= hy
    ? { xMm: halfSegment, yMm: 0 }
    : { xMm: 0, yMm: halfSegment };
  return Math.max(0, segmentSegmentDistance(a, b, capsuleStart, capsuleEnd) - radius);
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

function padCapsuleCenterline(pad: PcbGeometryPad): { start: PcbGeometryPoint; end: PcbGeometryPoint; radius: number } {
  const halfWidth = Math.max(0, pad.widthMm / 2);
  const halfHeight = Math.max(0, pad.heightMm / 2);
  const angle = ((pad.rotationDeg ?? 0) * Math.PI) / 180;
  const radius = pad.shape === 'circle' ? Math.max(halfWidth, halfHeight) : Math.min(halfWidth, halfHeight);
  const halfSegment = pad.shape === 'circle' ? 0 : Math.abs(halfWidth - halfHeight);
  const alongX = halfWidth >= halfHeight;
  const dx = alongX ? Math.cos(angle) * halfSegment : -Math.sin(angle) * halfSegment;
  const dy = alongX ? Math.sin(angle) * halfSegment : Math.cos(angle) * halfSegment;
  return {
    start: { xMm: pad.xMm - dx, yMm: pad.yMm - dy },
    end: { xMm: pad.xMm + dx, yMm: pad.yMm + dy },
    radius,
  };
}

export function padToPadCopperDistance(a: PcbGeometryPad, b: PcbGeometryPad): number {
  const aCorners = padCopperCorners(a);
  const bCorners = padCopperCorners(b);
  if (!aCorners.length && !bCorners.length) {
    const ac = padCapsuleCenterline(a), bc = padCapsuleCenterline(b);
    return Math.max(0, segmentSegmentDistance(ac.start, ac.end, bc.start, bc.end) - ac.radius - bc.radius);
  }

  let best = Number.POSITIVE_INFINITY;
  const measureRectEdges = (corners: PcbGeometryPoint[], target: PcbGeometryPad) => {
    for (let i = 0; i < corners.length; i++) {
      best = Math.min(best, segmentToPadCopperDistance(corners[i], corners[(i + 1) % corners.length], target));
      if (best <= 1e-9) return;
    }
  };
  if (aCorners.length) measureRectEdges(aCorners, b);
  if (bCorners.length && best > 1e-9) measureRectEdges(bCorners, a);
  // Boundary-to-boundary distance alone misses containment: a smaller pad
  // can sit completely inside a larger pad without their edges intersecting.
  // Test centers in both directions for every shape pairing before returning
  // the minimum edge distance.
  if (pointToPadCopperDistance(a, b) <= 1e-9 || pointToPadCopperDistance(b, a) <= 1e-9) return 0;
  return best;
}

/** Returns board-coordinate samples on the actual copper boundary of a pad. */
export function padCopperBoundarySamples(pad: PcbGeometryPad, count = 96): PcbGeometryPoint[] {
  if (pad.shape === 'rect') return padCopperCorners(pad);
  const halfWidth = Math.max(0, pad.widthMm / 2);
  const halfHeight = Math.max(0, pad.heightMm / 2);
  const rotation = ((pad.rotationDeg ?? 0) * Math.PI) / 180;
  const toWorld = (x: number, y: number): PcbGeometryPoint => ({
    xMm: pad.xMm + x * Math.cos(rotation) - y * Math.sin(rotation),
    yMm: pad.yMm + x * Math.sin(rotation) + y * Math.cos(rotation),
  });
  if (pad.shape === 'circle') {
    const radius = Math.max(halfWidth, halfHeight);
    return Array.from({ length: count }, (_, index) => {
      const angle = (index / count) * Math.PI * 2;
      return toWorld(radius * Math.cos(angle), radius * Math.sin(angle));
    });
  }
  const radius = Math.min(halfWidth, halfHeight);
  const halfSegment = Math.abs(halfWidth - halfHeight);
  const samplesPerCap = Math.max(8, Math.floor(count / 2));
  const points: PcbGeometryPoint[] = [];
  if (halfWidth >= halfHeight) {
    for (let i = 0; i < samplesPerCap; i++) {
      const angle = -Math.PI / 2 + (i / (samplesPerCap - 1)) * Math.PI;
      points.push(toWorld(halfSegment + radius * Math.cos(angle), radius * Math.sin(angle)));
    }
    for (let i = 0; i < samplesPerCap; i++) {
      const angle = Math.PI / 2 + (i / (samplesPerCap - 1)) * Math.PI;
      points.push(toWorld(-halfSegment + radius * Math.cos(angle), radius * Math.sin(angle)));
    }
  } else {
    for (let i = 0; i < samplesPerCap; i++) {
      const angle = (i / (samplesPerCap - 1)) * Math.PI;
      points.push(toWorld(radius * Math.cos(angle), halfSegment + radius * Math.sin(angle)));
    }
    for (let i = 0; i < samplesPerCap; i++) {
      const angle = Math.PI + (i / (samplesPerCap - 1)) * Math.PI;
      points.push(toWorld(radius * Math.cos(angle), -halfSegment + radius * Math.sin(angle)));
    }
  }
  return points;
}
