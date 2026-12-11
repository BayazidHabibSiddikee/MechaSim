import { padToPadCopperDistance, pointToPadCopperDistance, segmentToPadCopperDistance } from './pcbGeometry';
import type { PcbDrcViolation, PcbLayoutResult, PcbTraceSegment } from '../../engine/ultiboardPcbEngine';

type CopperLayout = Pick<PcbLayoutResult, 'config' | 'footprints' | 'traces' | 'vias'>;
type Point = { xMm: number; yMm: number };

function pointToSegmentDistance(point: Point, start: Point, end: Point): number {
  const dx = end.xMm - start.xMm;
  const dy = end.yMm - start.yMm;
  const lengthSq = dx * dx + dy * dy;
  if (lengthSq <= 1e-12) return Math.hypot(point.xMm - start.xMm, point.yMm - start.yMm);
  const t = Math.max(0, Math.min(1,
    ((point.xMm - start.xMm) * dx + (point.yMm - start.yMm) * dy) / lengthSq
  ));
  return Math.hypot(
    point.xMm - (start.xMm + t * dx),
    point.yMm - (start.yMm + t * dy)
  );
}

function orientation(a: Point, b: Point, c: Point): number {
  return (b.xMm - a.xMm) * (c.yMm - a.yMm) - (b.yMm - a.yMm) * (c.xMm - a.xMm);
}

function segmentsIntersect(a: Point, b: Point, c: Point, d: Point): boolean {
  const o1 = orientation(a, b, c);
  const o2 = orientation(a, b, d);
  const o3 = orientation(c, d, a);
  const o4 = orientation(c, d, b);
  const eps = 1e-9;
  if (((o1 > eps && o2 < -eps) || (o1 < -eps && o2 > eps)) &&
      ((o3 > eps && o4 < -eps) || (o3 < -eps && o4 > eps))) return true;
  return (
    pointToSegmentDistance(c, a, b) <= eps ||
    pointToSegmentDistance(d, a, b) <= eps ||
    pointToSegmentDistance(a, c, d) <= eps ||
    pointToSegmentDistance(b, c, d) <= eps
  );
}

function segmentDistance(a: Point, b: Point, c: Point, d: Point): number {
  if (segmentsIntersect(a, b, c, d)) return 0;
  return Math.min(
    pointToSegmentDistance(a, c, d),
    pointToSegmentDistance(b, c, d),
    pointToSegmentDistance(c, a, b),
    pointToSegmentDistance(d, a, b)
  );
}

function makeWarning(id: string, message: string, point: Point): PcbDrcViolation {
  return {
    id: `drc_copper_clearance_${id}`,
    severity: 'warning',
    ruleCode: 'COPPER_CLEARANCE',
    message,
    xMm: Number(point.xMm.toFixed(2)),
    yMm: Number(point.yMm.toFixed(2)),
  };
}

/**
 * Reports geometric copper-spacing problems across different nets.
 *
 * The obstacle-aware router avoids modeled pads and tracks, while this
 * independent post-route pass catches missed geometry and imported-board
 * conflicts. Fabrication export remains gated by the full DRC report.
 */
export function findPcbCopperClearanceWarnings(layout: CopperLayout): PcbDrcViolation[] {
  const minClearance = Math.max(0, layout.config.clearanceMinMm);
  const warnings: PcbDrcViolation[] = [];
  const seen = new Set<string>();
  const add = (warning: PcbDrcViolation) => {
    if (seen.has(warning.id)) return;
    seen.add(warning.id);
    warnings.push(warning);
  };

  const segments: Array<{ trace: PcbTraceSegment; start: Point; end: Point; index: number }> = [];
  for (const trace of layout.traces) {
    for (let i = 1; i < trace.points.length; i++) {
      segments.push({ trace, start: trace.points[i - 1], end: trace.points[i], index: i - 1 });
    }
  }

  // Track-to-track spacing is checked only on the same copper layer and across nets.
  for (let i = 0; i < segments.length; i++) {
    const a = segments[i];
    for (let j = i + 1; j < segments.length; j++) {
      const b = segments[j];
      if (a.trace.layer !== b.trace.layer || a.trace.netName === b.trace.netName) continue;
      const requiredCenterDistance = minClearance + (a.trace.widthMm + b.trace.widthMm) / 2;
      const distance = segmentDistance(a.start, a.end, b.start, b.end);
      if (distance + 1e-6 >= requiredCenterDistance) continue;
      add(makeWarning(
        `tracks_${a.trace.id}_${a.index}_${b.trace.id}_${b.index}`,
        `Copper clearance between ${a.trace.netName} and ${b.trace.netName} on ${a.trace.layer} is ${Math.max(0, distance - (a.trace.widthMm + b.trace.widthMm) / 2).toFixed(2)} mm; minimum is ${minClearance.toFixed(2)} mm.`,
        { xMm: (a.start.xMm + a.end.xMm + b.start.xMm + b.end.xMm) / 4, yMm: (a.start.yMm + a.end.yMm + b.start.yMm + b.end.yMm) / 4 }
      ));
    }
  }

  // Pad-to-track checks respect SMD top-layer access and through-hole dual-layer access.
  for (const footprint of layout.footprints) {
    for (const pad of footprint.pads) {
      if (!pad.netName) continue;
      for (const segment of segments) {
        if (segment.trace.netName === pad.netName) continue;
        if (pad.drillMm === 0 && segment.trace.layer !== 'F.Cu') continue;
        const distance = segmentToPadCopperDistance(segment.start, segment.end, pad);
        const required = minClearance + segment.trace.widthMm / 2;
        if (distance + 1e-6 >= required) continue;
        add(makeWarning(
          `pad_track_${pad.id}_${segment.trace.id}_${segment.index}`,
          `Copper track ${segment.trace.netName} is within ${Math.max(0, distance - segment.trace.widthMm / 2).toFixed(2)} mm of pad ${footprint.designator}:${pad.portLabel} (${pad.netName}); minimum is ${minClearance.toFixed(2)} mm.`,
          pad
        ));
      }
    }
  }

  // Pad-to-pad clearance uses rotated rectangle outlines and shape-aware round-pad radii.
  const pads = layout.footprints.flatMap((footprint) =>
    footprint.pads.filter((pad) => Boolean(pad.netName)).map((pad) => ({ footprint, pad }))
  );
  for (let i = 0; i < pads.length; i++) {
    const a = pads[i];
    for (let j = i + 1; j < pads.length; j++) {
      const b = pads[j];
      if (a.pad.netName === b.pad.netName) continue;
      const distance = padToPadCopperDistance(a.pad, b.pad);
      if (distance + 1e-6 >= minClearance) continue;
      add(makeWarning(
        `pads_${a.pad.id}_${b.pad.id}`,
        `Pads ${a.footprint.designator}:${a.pad.portLabel} and ${b.footprint.designator}:${b.pad.portLabel} on different nets have ${distance.toFixed(2)} mm clearance; minimum is ${minClearance.toFixed(2)} mm.`,
        { xMm: (a.pad.xMm + b.pad.xMm) / 2, yMm: (a.pad.yMm + b.pad.yMm) / 2 }
      ));
    }
  }

  // A through-via occupies both copper layers, so check its annulus against
  // every foreign-net pad (SMD on F.Cu, through-hole on both layers).
  for (const via of layout.vias) {
    for (const footprint of layout.footprints) {
      for (const pad of footprint.pads) {
        if (!pad.netName || pad.netName === via.netName) continue;
        const distance = pointToPadCopperDistance(via, pad);
        const required = minClearance + via.outerDiaMm / 2;
        if (distance + 1e-6 >= required) continue;
        add(makeWarning(
          `via_pad_${via.id}_${pad.id}`,
          `Via ${via.id} and pad ${footprint.designator}:${pad.portLabel} on different nets have ${Math.max(0, distance - via.outerDiaMm / 2).toFixed(2)} mm copper clearance; minimum is ${minClearance.toFixed(2)} mm.`,
          via
        ));
      }
    }
  }

  // Via-to-track and via-to-via spacing applies to both copper layers.
  for (const via of layout.vias) {
    for (const segment of segments) {
      if (via.netName === segment.trace.netName) continue;
      const distance = pointToSegmentDistance(via, segment.start, segment.end);
      const required = minClearance + via.outerDiaMm / 2 + segment.trace.widthMm / 2;
      if (distance + 1e-6 >= required) continue;
      add(makeWarning(
        `via_track_${via.id}_${segment.trace.id}_${segment.index}`,
        `Via ${via.id} and track ${segment.trace.id} on different nets have ${Math.max(0, distance - via.outerDiaMm / 2 - segment.trace.widthMm / 2).toFixed(2)} mm clearance; minimum is ${minClearance.toFixed(2)} mm.`,
        via
      ));
    }
  }
  for (let i = 0; i < layout.vias.length; i++) {
    const a = layout.vias[i];
    for (let j = i + 1; j < layout.vias.length; j++) {
      const b = layout.vias[j];
      if (a.netName === b.netName) continue;
      const distance = Math.hypot(a.xMm - b.xMm, a.yMm - b.yMm) - (a.outerDiaMm + b.outerDiaMm) / 2;
      if (distance + 1e-6 >= minClearance) continue;
      add(makeWarning(
        `vias_${a.id}_${b.id}`,
        `Vias ${a.id} and ${b.id} on different nets have ${Math.max(0, distance).toFixed(2)} mm copper clearance; minimum is ${minClearance.toFixed(2)} mm.`,
        { xMm: (a.xMm + b.xMm) / 2, yMm: (a.yMm + b.yMm) / 2 }
      ));
    }
  }

  return warnings;
}
