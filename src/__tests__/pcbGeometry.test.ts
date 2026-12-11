import { describe, expect, it } from 'vitest';
import { pointToPadCopperDistance, segmentToPadCopperDistance, padToPadCopperDistance, padCopperBoundarySamples } from '../core/ecad/pcbGeometry';
import { importKiCadPcb } from '../core/ecad/kicadBridge';
import { exportGerberBundle } from '../engine/ultiboardPcbEngine';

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

  it('preserves custom polygonal Edge.Cuts and filled copper-zone Gerber regions', () => {
    const pcb = `(kicad_pcb
      (version 20240108)
      (general (thickness 1.6))
      (title_block (title "Polygon_Outline_Zone_Export"))
      (layers (0 "F.Cu" signal) (31 "B.Cu" signal) (44 "Edge.Cuts" user))
      (net 1 "GND")
      (gr_poly
        (pts (xy 0 0) (xy 50 0) (xy 42 40) (xy 8 40))
        (stroke (width 0.1) (type solid)) (fill none) (layer "Edge.Cuts")
      )
      (zone
        (net 1) (net_name "GND") (layer "F.Cu")
        (polygon (pts (xy 5 5) (xy 35 5) (xy 35 30) (xy 5 30)))
        (filled_polygon (layer "F.Cu") (pts (xy 5 5) (xy 35 5) (xy 35 30) (xy 5 30)))
      )
    )`;
    const imported = importKiCadPcb(pcb);
    expect(imported.layout.fabricationBlockers).toEqual([]);
    expect(imported.layout.boardOutlineLoops).toHaveLength(1);
    expect(imported.layout.copperZones).toHaveLength(1);
    const files = exportGerberBundle(imported.layout);
    const topCopper = files.find((file) => file.filename.endsWith('.GTL'))!;
    const outline = files.find((file) => file.filename.endsWith('.GKO'))!;
    expect(topCopper.content).toContain('G36*');
    expect(topCopper.content).toContain('G37*');
    expect(outline.content).toContain('X500000Y0D01*');
    expect(outline.content).not.toContain('X500000Y400000D01*');
  });

  it('converts KiCad three-point Edge.Cuts arcs into closed CAM outline segments', () => {
    const pcb = `(kicad_pcb
      (version 20240108)
      (general (thickness 1.6))
      (title_block (title "Arc_Outline_Export"))
      (gr_line (start 0 0) (end 40 0) (stroke (width 0.1) (type solid)) (layer "Edge.Cuts"))
      (gr_arc (start 40 0) (mid 60 20) (end 40 40) (stroke (width 0.1) (type solid)) (layer "Edge.Cuts"))
      (gr_line (start 40 40) (end 0 40) (stroke (width 0.1) (type solid)) (layer "Edge.Cuts"))
      (gr_line (start 0 40) (end 0 0) (stroke (width 0.1) (type solid)) (layer "Edge.Cuts"))
    )`;
    const imported = importKiCadPcb(pcb);
    expect(imported.layout.fabricationBlockers).toEqual([]);
    expect(imported.layout.boardOutlineLoops).toHaveLength(1);
    expect(imported.layout.boardOutlineLoops?.[0].points.length).toBeGreaterThan(20);
    const outline = exportGerberBundle(imported.layout).find((file) => file.filename.endsWith('.GKO'))!;
    expect(outline.content).toContain('X600000Y200000D01*');
    expect(outline.content).toContain('X400000Y400000D01*');
  });

  it('blocks fabrication export for unfilled or keepout copper zones', () => {
    const pcb = `(kicad_pcb
      (version 20240108)
      (general (thickness 1.6))
      (title_block (title "Unfilled_Zone_Export_Gate"))
      (gr_rect (start 0 0) (end 50 50) (stroke (width 0.1) (type solid)) (fill none) (layer "Edge.Cuts"))
      (net 1 "GND")
      (zone (net 1) (net_name "GND") (layer "F.Cu"))
    )`;
    const imported = importKiCadPcb(pcb);
    expect(imported.layout.fabricationBlockers?.some((reason) => reason.includes('no filled_polygon'))).toBe(true);
    expect(() => exportGerberBundle(imported.layout)).toThrow(/no filled_polygon/);
  });

  it('imports KiCad NPTH pads as mechanical holes rather than copper terminals', () => {
    const pcb = `(kicad_pcb
      (version 20240108)
      (general (thickness 1.6))
      (title_block (title "NPTH_Import_Test"))
      (gr_rect (start 0 0) (end 50 50) (stroke (width 0.1) (type solid)) (fill none) (layer "Edge.Cuts"))
      (net 1 "GND")
      (footprint "Test:Connector" (layer "F.Cu") (at 20 20 90)
        (property "Reference" "J1")
        (property "Value" "Connector")
        (pad "MH" np_thru_hole circle (at 2 0) (size 3.2 3.2) (drill 3.2) (layers "*.Mask"))
        (pad "1" thru_hole circle (at -2 0) (size 1.6 1.6) (drill 0.8) (layers "*.Cu" "*.Mask") (net 1 "GND"))
      )
    )`;
    const imported = importKiCadPcb(pcb);
    expect(imported.layout.mountingHoles).toHaveLength(1);
    expect(imported.layout.mountingHoles[0]).toMatchObject({
      xMm: 20, yMm: 18, drillDiaMm: 3.2, annularDiaMm: 3.2,
    });
    expect(imported.layout.footprints[0].pads).toHaveLength(1);
    expect(imported.layout.footprints[0].pads[0].portLabel).toBe('1');
    const files = exportGerberBundle(imported.layout);
    const pth = files.find((file) => file.filename.endsWith('_PTH.DRL'))!;
    const npth = files.find((file) => file.filename.endsWith('_NPTH.DRL'))!;
    expect(pth.content).toContain('C0.800');
    expect(npth.content).toContain('C3.200');
    expect(npth.content).toContain('X20.000Y18.000');
  });

  it('samples the true obround boundary for custom-outline DRC', () => {
    const obround = { xMm: 0, yMm: 0, shape: 'oval' as const, widthMm: 4, heightMm: 2 };
    const boundary = padCopperBoundarySamples(obround);
    expect(boundary).toHaveLength(96);
    expect(Math.max(...boundary.map((point) => point.xMm))).toBeCloseTo(2, 2);
    expect(Math.max(...boundary.map((point) => point.yMm))).toBeCloseTo(1, 5);
    expect(boundary.some((point) => Math.abs(point.xMm - 1) < 1e-6 && Math.abs(point.yMm - 1) < 1e-6)).toBe(true);
  });

  it('models KiCad oval pads as obround capsules rather than ellipses', () => {
    const obround = { xMm: 0, yMm: 0, shape: 'oval' as const, widthMm: 4, heightMm: 2 };
    // The point lies inside the straight-sided shoulder of a 4x2 obround.
    // An elliptical approximation incorrectly classifies it as outside.
    expect(pointToPadCopperDistance({ xMm: 1.2, yMm: 0.9 }, obround)).toBe(0);
    expect(pointToPadCopperDistance({ xMm: 1.2, yMm: 1.1 }, obround)).toBeCloseTo(0.118, 2);
    expect(segmentToPadCopperDistance(
      { xMm: -2, yMm: 1.1 }, { xMm: 2, yMm: 1.1 }, obround
    )).toBeCloseTo(0.1, 1);
    const nearbyCircle = { xMm: 3, yMm: 0, shape: 'circle' as const, widthMm: 1, heightMm: 1 };
    expect(padToPadCopperDistance(obround, nearbyCircle)).toBeCloseTo(0.5, 5);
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

  it('detects overlapping nested rectangular pads even when their edges do not intersect', () => {
    const outer = { xMm: 10, yMm: 10, shape: 'rect' as const, widthMm: 8, heightMm: 6, rotationDeg: 30 };
    const inner = { xMm: 10, yMm: 10, shape: 'rect' as const, widthMm: 2, heightMm: 1, rotationDeg: 30 };
    expect(padToPadCopperDistance(outer, inner)).toBe(0);
    expect(padToPadCopperDistance(inner, outer)).toBe(0);
  });

  it('uses pad shape geometry instead of center-to-center bounding boxes', () => {
    const a = { xMm: 10, yMm: 10, shape: 'rect' as const, widthMm: 4, heightMm: 1, rotationDeg: 90 };
    const b = { xMm: 10, yMm: 12, shape: 'circle' as const, widthMm: 1, heightMm: 1 };
    expect(padToPadCopperDistance(a, b)).toBeCloseTo(0, 2);
  });
});
