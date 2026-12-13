import { strToU8, zipSync } from 'fflate';
import { PcbFootprint, PcbLayoutResult, PcbPad } from '../../engine/ultiboardPcbEngine';
import { exportPcbLayoutToKiCadPcb, getKiCadLocalPadPosition } from './kicadBridge';

const escapeSExprText = (value: string) => {
  if (/[\u0000-\u001f\u007f]/.test(value)) {
    throw new Error('KiCad text fields cannot contain control characters.');
  }
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
};

export interface KiCadProjectBundle {
  filename: string;
  content: Uint8Array;
}

function safeProjectName(raw: string): string {
  return raw
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48) || 'MechaSim_Board';
}

function makeFootprintModule(footprint: PcbFootprint, moduleName: string): string {
  const halfW = footprint.widthMm / 2;
  const halfH = footprint.heightMm / 2;
  const lines = [
    `(footprint "${escapeSExprText(moduleName)}" (version 20240108) (generator "mechasim")`,
    `  (layer "F.Cu")`,
    `  (descr "MechaSim generated package estimate; replace with the selected manufacturer's verified footprint before fabrication.")`,
    `  (property "Reference" "REF**" (at 0 ${(-halfH - 1.5).toFixed(2)} 0) (layer "F.SilkS") (effects (font (size 1 1) (thickness 0.15))))`,
    `  (property "Value" "${escapeSExprText(footprint.designator)}" (at 0 ${(halfH + 1.5).toFixed(2)} 0) (layer "F.Fab") (effects (font (size 1 1) (thickness 0.15))))`,
    `  (fp_rect (start ${(-halfW).toFixed(2)} ${(-halfH).toFixed(2)}) (end ${halfW.toFixed(2)} ${halfH.toFixed(2)}) (stroke (width 0.12) (type default)) (fill none) (layer "F.Fab"))`,
    `  (fp_rect (start ${(-halfW - 0.25).toFixed(2)} ${(-halfH - 0.25).toFixed(2)}) (end ${(halfW + 0.25).toFixed(2)} ${(halfH + 0.25).toFixed(2)}) (stroke (width 0.05) (type default)) (fill none) (layer "F.CrtYd"))`,
  ];
  for (const pad of footprint.pads) lines.push(renderPad(pad, footprint));
  lines.push(')');
  return lines.join('\n');
}

function renderPad(pad: PcbPad, footprint: PcbFootprint): string {
  const pos = getKiCadLocalPadPosition(footprint, pad);
  const padType = pad.drillMm > 0 ? 'thru_hole' : 'smd';
  const layers = pad.drillMm > 0 ? '"*.Cu" "*.Mask"' : '"F.Cu" "F.Paste" "F.Mask"';
  const drill = pad.drillMm > 0 ? ` (drill ${pad.drillMm})` : '';
  return `  (pad "${pad.pinNumber}" ${padType} ${pad.shape} (at ${pos.xMm} ${pos.yMm}) (size ${pad.widthMm} ${pad.heightMm})${drill} (layers ${layers}) (pinfunction "${escapeSExprText(pad.portLabel)}"))`;
}

/**
 * Exports a portable KiCad project containing the board, project settings,
 * and a board-specific library of the exact estimated geometry used by the
 * board. The library is explicitly marked as estimated; Gerber fabrication
 * remains blocked until exact manufacturer packages and pin maps are verified.
 */
export function exportPcbLayoutToKiCadProjectBundle(layout: PcbLayoutResult): KiCadProjectBundle {
  const projectName = safeProjectName(layout.config.boardName);
  const libraryNickname = `MechaSim_${projectName}_Generated`;
  const moduleByComponentId: Record<string, string> = Object.create(null) as Record<string, string>;
  const files: Record<string, Uint8Array> = {};

  layout.footprints.forEach((footprint, index) => {
    const designator = safeProjectName(footprint.designator);
    const moduleName = `${String(index + 1).padStart(3, '0')}_${designator}`;
    moduleByComponentId[footprint.compId] = moduleName;
    files[`${projectName}.pretty/${moduleName}.kicad_mod`] = strToU8(
      makeFootprintModule(footprint, moduleName)
    );
  });

  const board = exportPcbLayoutToKiCadPcb(layout, {
    footprintLibraryNickname: libraryNickname,
    footprintNameByComponentId: moduleByComponentId,
  });
  files[`${projectName}.kicad_pcb`] = strToU8(board.content);
  files[`${projectName}.kicad_pro`] = strToU8('{}\n');
  files['fp-lib-table'] = strToU8(
    `(fp_lib_table\n  (version 7)\n  (lib (name "${libraryNickname}") (type "KiCad") (uri "\${KIPRJMOD}/${projectName}.pretty") (options "") (descr "MechaSim generated layout estimates; not verified manufacturer footprints"))\n)\n`
  );
  files['README.txt'] = strToU8(
    [
      'MechaSim KiCad project bundle',
      '',
      'Open the .kicad_pro file to load the board-specific generated footprint library.',
      'Footprints are layout estimates and are not verified against manufacturer datasheets.',
      'Review each exact part number, package, pin mapping, copper rule, and board outline in KiCad.',
      'MechaSim keeps generated-layout Gerber export blocked until package data is verified.',
      '',
    ].join('\n')
  );

  return {
    filename: `${projectName}_KiCad_Project.zip`,
    content: zipSync(files, { level: 6 }),
  };
}
