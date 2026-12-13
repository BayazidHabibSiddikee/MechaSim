import { describe, expect, it } from 'vitest';
import { strFromU8, unzipSync } from 'fflate';
import { buildPcbLayoutFromCircuit, createDefaultPcbBoardConfig } from '../engine/ultiboardPcbEngine';
import { exportPcbLayoutToKiCadPcb, getKiCadLocalPadPosition } from '../core/ecad/kicadBridge';
import { exportPcbLayoutToKiCadProjectBundle } from '../core/ecad/kicadProjectExport';

describe('portable KiCad project export', () => {
  const layout = () => buildPcbLayoutFromCircuit([
    {
      id: 'r_1', type: 'resistor', name: 'R1 10k', x: 40, y: 40, width: 50, height: 30,
      rotation: 0, properties: { value: '10k' },
    },
  ], [], createDefaultPcbBoardConfig('Validation Board'));

  it('exports a project board with matching generated footprint library and local table', () => {
    const result = exportPcbLayoutToKiCadProjectBundle(layout());
    const files = unzipSync(result.content);
    const names = Object.keys(files).sort();
    const board = strFromU8(files['Validation_Board.kicad_pcb']);
    const modulePath = 'Validation_Board.pretty/001_R1.kicad_mod';
    const module = strFromU8(files[modulePath]);
    const libraryTable = strFromU8(files['fp-lib-table']);

    expect(result.filename).toBe('Validation_Board_KiCad_Project.zip');
    expect(names).toEqual(expect.arrayContaining([
      'README.txt',
      'Validation_Board.kicad_pcb',
      'Validation_Board.kicad_pro',
      'Validation_Board.pretty/001_R1.kicad_mod',
      'fp-lib-table',
    ]));
    expect(board).toContain('MechaSim_Validation_Board_Generated:001_R1');
    expect(board).toContain('(fp_rect');
    expect(module).toContain('(footprint "001_R1"');
    expect(module).toContain('generated package estimate');
    expect(module).toContain('(pad "1"');
    expect(libraryTable).toContain('${KIPRJMOD}/Validation_Board.pretty');
    expect(strFromU8(files['README.txt'])).toContain('not verified against manufacturer datasheets');
  });

  it('inverse-rotates absolute pad coordinates to preserve KiCad footprint-local positions', () => {
    const footprint = {
      xMm: 12,
      yMm: 20,
      rotationDeg: 90,
    } as Parameters<typeof getKiCadLocalPadPosition>[0];
    const pad = { xMm: 14, yMm: 20 } as Parameters<typeof getKiCadLocalPadPosition>[1];

    expect(getKiCadLocalPadPosition(footprint, pad)).toEqual({ xMm: 0, yMm: -2 });
  });

  it('keeps prototype-shaped component IDs as ordinary library references', () => {
    const prototypeIdLayout = buildPcbLayoutFromCircuit([
      {
        id: '__proto__', type: 'resistor', name: 'R1 10k', x: 40, y: 40, width: 50, height: 30,
        rotation: 0, properties: { value: '10k' },
      },
    ], [], createDefaultPcbBoardConfig('Prototype ID Board'));
    const bundle = exportPcbLayoutToKiCadProjectBundle(prototypeIdLayout);
    const board = strFromU8(unzipSync(bundle.content)['Prototype_ID_Board.kicad_pcb']);

    expect(board).toContain('MechaSim_Prototype_ID_Board_Generated:001_R1');
  });

  it('rejects control characters in pad labels and board text before writing KiCad S-expressions', () => {
    const padLabelLayout = layout();
    padLabelLayout.footprints[0].pads[0].portLabel = 'Signal\n1';
    expect(() => exportPcbLayoutToKiCadProjectBundle(padLabelLayout)).toThrow(/control characters/);

    const boardNameLayout = layout();
    boardNameLayout.config.boardName = 'Validation\nBoard';
    expect(() => exportPcbLayoutToKiCadPcb(boardNameLayout)).toThrow(/control characters/);
  });
});
