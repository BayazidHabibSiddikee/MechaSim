import { describe, expect, it } from 'vitest';
import { pointToPadCopperDistance, segmentToPadCopperDistance, padToPadCopperDistance } from '../core/ecad/pcbGeometry';

describe('rotated PCB pad geometry', () => {
  it('rotates rectangular pad coordinates before measuring copper distance', () => {
    const pad = { xMm: 10, yMm: 10, shape: 'rect' as const, widthMm: 4, heightMm: 1, rotationDeg: 90 };
    expect(pointToPadCopperDistance({ xMm: 10, yMm: 11.8 }, pad)).toBeCloseTo(0, 5);
    expect(pointToPadCopperDistance({ xMm: 10, yMm: 12.5 }, pad)).toBeGreaterThan(0.4);
  });

  it('measures trace clearance against the rotated rectangle boundary', () => {
    const pad = { xMm: 10, yMm: 10, shape: 'rect' as const, widthMm: 4, heightMm: 1, rotationDeg: 90 };
    const distance = segmentToPadCopperDistance(
      { xMm: 10.8, yMm: 9 }, { xMm: 10.8, yMm: 11 }, pad
    );
    expect(distance).toBeCloseTo(0.3, 2);
  });

  it('subtracts both copper radii for round pad spacing', () => {
    const a = { xMm: 0, yMm: 0, shape: 'circle' as const, widthMm: 2, heightMm: 2 };
    const b = { xMm: 2.5, yMm: 0, shape: 'circle' as const, widthMm: 2, heightMm: 2 };
    expect(padToPadCopperDistance(a, b)).toBeCloseTo(0.5, 3);
  });

  it('uses pad shape geometry instead of center-to-center bounding boxes', () => {
    const a = { xMm: 10, yMm: 10, shape: 'rect' as const, widthMm: 4, heightMm: 1, rotationDeg: 90 };
    const b = { xMm: 10, yMm: 12, shape: 'circle' as const, widthMm: 1, heightMm: 1 };
    expect(padToPadCopperDistance(a, b)).toBeCloseTo(0, 2);
  });
});
