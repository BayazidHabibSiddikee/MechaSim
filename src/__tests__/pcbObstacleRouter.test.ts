import { describe, expect, it } from 'vitest';
import { findObstacleAwarePcbRoute } from '../core/ecad/pcbObstacleRouter';

const base = {
  widthMm: 30,
  heightMm: 20,
  gridPitchMm: 1,
  clearanceMm: 0.2,
  traceWidthMm: 0.35,
  routingAngleMode: '45deg' as const,
  layer: 'F.Cu' as const,
  netName: 'NET_A',
  start: { id: 'start', xMm: 4, yMm: 10, netName: 'NET_A', widthMm: 1, heightMm: 1, drillMm: 1 },
  end: { id: 'end', xMm: 26, yMm: 10, netName: 'NET_A', widthMm: 1, heightMm: 1, drillMm: 1 },
  pads: [],
  traces: [],
  vias: [],
};

describe('obstacle-aware PCB autorouter', () => {
  it('detours around a foreign-net pad instead of crossing its clearance envelope', () => {
    const route = findObstacleAwarePcbRoute({
      ...base,
      pads: [{ id: 'block-pad', xMm: 15, yMm: 10, netName: 'NET_B', widthMm: 2, heightMm: 2, drillMm: 0 }],
    });
    expect(route).not.toBeNull();
    expect(route!.some((point) => Math.abs(point.yMm - 10) > 1.5)).toBe(true);
    expect(route!.every((point) => !(Math.abs(point.xMm - 15) <= 1.5 && Math.abs(point.yMm - 10) <= 1.5))).toBe(true);
  });

  it('respects rotated rectangular pad copper extents', () => {
    const route = findObstacleAwarePcbRoute({
      ...base,
      pads: [{
        id: 'rotated-pad',
        xMm: 15,
        yMm: 10,
        netName: 'NET_B',
        widthMm: 5,
        heightMm: 1,
        drillMm: 0,
        shape: 'rect',
        rotationDeg: 90,
      }],
    });
    expect(route).not.toBeNull();
    expect(route!.some((point) => Math.abs(point.yMm - 10) > 3)).toBe(true);
  });

  it('routes around mounting-hole copper keepouts', () => {
    const route = findObstacleAwarePcbRoute({
      ...base,
      keepouts: [{ xMm: 15, yMm: 10, radiusMm: 2 }],
    });
    expect(route).not.toBeNull();
    expect(route!.some((point) => Math.hypot(point.xMm - 15, point.yMm - 10) > 3)).toBe(true);
  });

  it('routes around existing different-net copper tracks', () => {
    const route = findObstacleAwarePcbRoute({
      ...base,
      traces: [{
        netName: 'NET_B',
        layer: 'F.Cu',
        widthMm: 0.5,
        points: [{ xMm: 15, yMm: 6 }, { xMm: 15, yMm: 14 }],
      }],
    });
    expect(route).not.toBeNull();
    expect(route!.some((point) => Math.abs(point.yMm - 10) > 1)).toBe(true);
  });

  it('keeps routes clear of vias and inside board-edge clearance', () => {
    const route = findObstacleAwarePcbRoute({
      ...base,
      start: { ...base.start, xMm: 3, yMm: 3 },
      end: { ...base.end, xMm: 27, yMm: 3 },
      vias: [{ xMm: 15, yMm: 3, netName: 'NET_B', outerDiaMm: 1.2 }],
    });
    expect(route).not.toBeNull();
    const edge = base.clearanceMm + base.traceWidthMm / 2;
    expect(route!.every((point) =>
      point.xMm >= edge && point.yMm >= edge &&
      point.xMm <= base.widthMm - edge && point.yMm <= base.heightMm - edge
    )).toBe(true);
    expect(route!.some((point) => Math.abs(point.yMm - 3) > 1)).toBe(true);
  });

  it('returns null when the board is too narrow to fit a legal route', () => {
    const route = findObstacleAwarePcbRoute({
      ...base,
      widthMm: 5,
      heightMm: 5,
      start: { ...base.start, xMm: 2, yMm: 2 },
      end: { ...base.end, xMm: 3, yMm: 3 },
      pads: [{ id: 'wall', xMm: 2.5, yMm: 2.5, netName: 'NET_B', widthMm: 8, heightMm: 8, drillMm: 0 }],
    });
    expect(route).toBeNull();
  });
});
