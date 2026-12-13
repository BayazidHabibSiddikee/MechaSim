import { describe, expect, it } from 'vitest';
import { createPcbDocument, parsePcbDocument, restorePcbEditorOverrides, serializePcbDocument } from '../core/ecad/pcbDocument';
import { buildPcbLayoutFromCircuit, createDefaultPcbBoardConfig } from '../engine/ultiboardPcbEngine';
import { exportPrjArchive, importPrjArchive } from '../core/filesystem/ctFormat';
import { createDefaultFluidSimProject } from '../core/filesystem/projectStore';

describe('versioned PCB document', () => {
  const layout = buildPcbLayoutFromCircuit([], [], createDefaultPcbBoardConfig('TestBoard'));

  it('reopens an independent copy with board geometry and connectivity intact', () => {
    const populated = structuredClone(layout);
    populated.footprints.push({
      compId: 'r1', designator: 'R1', compName: 'Resistor', compType: 'resistor',
      packageStyle: 'SMD-0805', xMm: 20, yMm: 30, widthMm: 2, heightMm: 1,
      rotationDeg: 90, pads: [{ id: 'r1:1', pinNumber: 1, portLabel: '1', netName: 'N1',
        xMm: 20, yMm: 29, shape: 'rect', widthMm: 1, heightMm: 0.8, drillMm: 0 }],
    });
    populated.nets.push({ netName: 'N1', isPowerOrGround: false, padIds: ['r1:1'] });
    populated.traces.push({ id: 't1', netName: 'N1', layer: 'F.Cu', widthMm: 0.25,
      points: [{ xMm: 20, yMm: 29 }, { xMm: 30, yMm: 29 }] });
    const doc = createPcbDocument(populated, 'circuit_1');
    const reopened = parsePcbDocument(serializePcbDocument(doc));
    expect(reopened).toEqual(doc);
    expect(reopened).not.toBe(doc);
    expect(reopened.layout).not.toBe(populated);
  });

  it('persists manual routing intent in a PCB project document', () => {
    const withPads = structuredClone(layout);
    const pad = (id: string) => ({ id, pinNumber: 1, portLabel: '1', netName: 'N1', xMm: 20, yMm: 20,
      shape: 'circle' as const, widthMm: 1, heightMm: 1, drillMm: 0 });
    withPads.footprints = [
      { compId: 'r1', designator: 'R1', compName: 'R1', compType: 'resistor', packageStyle: 'SMD-0805',
        xMm: 20, yMm: 20, widthMm: 2, heightMm: 1, rotationDeg: 0, pads: [pad('r1:1')] },
      { compId: 'r2', designator: 'R2', compName: 'R2', compType: 'resistor', packageStyle: 'SMD-0805',
        xMm: 30, yMm: 20, widthMm: 2, heightMm: 1, rotationDeg: 0, pads: [pad('r2:1')] },
      { compId: 'r3', designator: 'R3', compName: 'R3', compType: 'resistor', packageStyle: 'SMD-0805',
        xMm: 40, yMm: 20, widthMm: 2, heightMm: 1, rotationDeg: 0, pads: [pad('r3:1')] },
    ];
    withPads.nets = [{ netName: 'N1', isPowerOrGround: false, padIds: ['r1:1', 'r2:1', 'r3:1'] }];
    const saved = createPcbDocument(withPads, 'circuit_1', [
      { id: 'route_1', fromPadId: 'r1:1', toPadId: 'r3:1', layer: 'B.Cu', waypoints: [{ xMm: 25.4, yMm: 25.4 }] },
    ]);
    expect(parsePcbDocument(serializePcbDocument(saved)).manualRoutes).toEqual(saved.manualRoutes);
  });

  it('rejects unsupported versions and non-finite geometry', () => {
    expect(() => parsePcbDocument('{"format":"mechasim-pcb","version":2}')).toThrow(/version/);
    const broken = createPcbDocument(layout);
    broken.layout.config.widthMm = -1;
    expect(() => parsePcbDocument(serializePcbDocument(broken))).toThrow(/geometry/);
    expect(() => parsePcbDocument(JSON.stringify({
      ...createPcbDocument(layout),
      layout: { ...layout, footprints: [null] },
    }))).toThrow(/geometry/);
  });

  it('survives a .prj project archive round trip', () => {
    const project = createDefaultFluidSimProject();
    const document = createPcbDocument(layout, project.activeTabId);
    project.pcbDocuments = { [project.activeTabId ?? 'board']: document };
    const bytes = exportPrjArchive(project);
    const reopened = importPrjArchive(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer, 'board.prj');
    expect(reopened.pcbDocuments).toEqual(project.pcbDocuments);
  });

  it('rejects a corrupt board document inside an imported project archive', () => {
    const project = createDefaultFluidSimProject();
    project.pcbDocuments = {
      [project.activeTabId ?? 'board']: {
        format: 'mechasim-pcb',
        version: 1,
        sourceCircuitId: null,
        layout: { config: { widthMm: -1 } },
      },
    } as unknown as typeof project.pcbDocuments;
    const bytes = exportPrjArchive(project);
    expect(() => importPrjArchive(
      bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer,
      'broken.prj'
    )).toThrow(/Invalid PCB document for circuit/);
  });

  it('restores saved placement, rotation and package edits for the editor', () => {
    const edited = structuredClone(layout);
    const original = {
      compId: 'r1', designator: 'R1', compName: 'Resistor', compType: 'resistor',
      packageStyle: 'AXIAL-0.4' as const, xMm: 20, yMm: 30, widthMm: 5, heightMm: 2,
      rotationDeg: 0, pads: [],
    };
    layout.footprints.push(original);
    edited.footprints.push({ ...original, xMm: 25, yMm: 28, rotationDeg: 90, packageStyle: 'SMD-0805' });
    expect(restorePcbEditorOverrides(layout, createPcbDocument(edited))).toEqual({
      footprintOverrides: { r1: 'SMD-0805' },
      placementOverrides: { r1: { dxMm: 5, dyMm: -2, rotDeg: 90 } },
    });
  });
});
