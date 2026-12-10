import { describe, expect, it } from 'vitest';
import { pointToPadCopperDistance, segmentToPadCopperDistance, padToPadCopperDistance } from '../core/ecad/pcbGeometry';
import { importKiCadPcb } from '../core/ecad/kicadBridge';

describe('rotated PCB pad geometry', () => {
  it('imports KiCad local pad rotation combined with footprint rotation', () => {
    const pcb = `(kicad_pcb
      (version 20240108)
      (general (thickness 1.6))
      (title_block (title "Rotated_Pad_Test"))
      (gr_rect (start 0 0) (end 50 50) (stroke (width 0.1) (type solid)) (fill none) (layer "Edge.Cuts"))
      (net 1 "NET_A")
      (footprint "Test:Rotated" (layer "F.Cu") (at 20 20 90)
        (property "Reference" "U1")
        (property "Value" "Rotated")
        (pad "1" smd rect (at 2 0 45) (size 2 1) (layers "F.Cu" "F.Mask") (net 1 "NET_A"))
      )
    )`;
    const imported = importKiCadPcb(pcb);
    const pad = imported.layout.footprints[0].pads[0];
    expect(pad.xMm).toBeCloseTo(20, 2);
    expect(pad.yMm).toBeCloseTo(18, 2);
    expect(pad.rotationDeg).toBe(315);
  });

  it('rotates rectangular pad coordinates before measuring copper distance', () => {
    const pad = { xMm: 10, yMm: 10, shape: 'rect' as const, widthMm: 4, heightMm: 1, rotationDeg: 90 };
    expect(pointToPadCopperDistance({ xMm: 10, yMm: 11.8 }, pad)).toBeCloseTo(0, 5);
    expect(pointToPadCopperDistance({ xMm: 10, yMm: 12.5 }, pad)).toBeGreaterThan(0.4);
  });

  it('returns true Euclidean clearance for oval pads and zero for points inside copper', () => {
    const oval = { xMm: 0, yMm: 0, shape: 'oval' as const, widthMm: 4, heightMm: 2 };
    expect(pointToPadCopperDistance({ xMm: 0, yMm: 2 }, oval)).toBeCloseTo(1, 5);
    expect(pointToPadCopperDistance({ xMm: 3, yMm: 0 }, oval)).toBeCloseTo(1, 5);
    expect(pointToPadCopperDistance({ xMm: 1, yMm: 0.5 }, oval)).toBe(0);
  });

  it('measures trace clearance against the rotated rectangle boundary', () => {
    const pad = { xMm: 10, yMm: 10, shape: 'rect' as const, widthMm: 4, heightMm: 1, rotationDeg: 90 };
    const distance = segmentToPadCopperDistance(
      { xMm: 10.8, yMm: 9 }, { xMm: 10.8, yMm: 11 }, pad
    );
    expect(distance).toBeCloseTo(0.3, 2);
  });

  it('measures oval-to-oval spacing using the actual obround dimensions', () => {
    const a = { xMm: 0, yMm: 0, shape: 'oval' as const, widthMm: 4, heightMm: 1 };
    const b = { xMm: 5, yMm: 0, shape: 'oval' as const, widthMm: 4, heightMm: 1 };
    expect(padToPadCopperDistance(a, b)).toBeCloseTo(1, 2);
    expect(padToPadCopperDistance(a, { ...b, xMm: 3.5 })).toBeCloseTo(0, 2);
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
