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
    const normalized = Math.sqrt((local.xMm / a) ** 2 + (local.yMm / b) ** 2);
    const radial = Math.hypot(local.xMm, local.yMm);
    if (radial < 1e-12) return Math.min(a, b);
    const boundaryRadius = radial / Math.max(normalized, 1e-12);
    return Math.max(0, radial - boundaryRadius);
  }
  const dx = Math.max(Math.abs(local.xMm) - rx, 0);
  const dy = Math.max(Math.abs(local.yMm) - ry, 0);
  return Math.hypot(dx, dy);
}

export function segmentToPadCopperDistance(
  start: PcbGeometryPoint,
  end: PcbGeometryPoint,
  pad: PcbGeometryPad
): number {
  const a = toPadLocal(start, pad), b = toPadLocal(end, pad);
  const distanceAt = (t: number) => pointToPadCopperDistance({
    xMm: a.xMm + (b.xMm - a.xMm) * t,
    yMm: a.yMm + (b.yMm - a.yMm) * t,
  }, { xMm: 0, yMm: 0, shape: pad.shape, widthMm: pad.widthMm, heightMm: pad.heightMm });
  let lo = 0, hi = 1;
  for (let i = 0; i < 48; i++) {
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

export function padToPadCopperDistance(a: PcbGeometryPad, b: PcbGeometryPad): number {
  const aCorners = padCopperCorners(a);
  const bCorners = padCopperCorners(b);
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
  if (!aCorners.length && !bCorners.length) {
    const centerDistance = Math.hypot(a.xMm - b.xMm, a.yMm - b.yMm);
    best = Math.max(0, centerDistance - Math.max(a.widthMm, a.heightMm) / 2 - Math.max(b.widthMm, b.heightMm) / 2);
  } else if (!aCorners.length && best > 1e-9) {
    best = Math.min(best, Math.max(0, pointToPadCopperDistance(a, b) - Math.max(a.widthMm, a.heightMm) / 2));
  } else if (!bCorners.length && best > 1e-9) {
    best = Math.min(best, Math.max(0, pointToPadCopperDistance(b, a) - Math.max(b.widthMm, b.heightMm) / 2));
  }
  return best;
}
