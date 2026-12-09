import { CircuitData } from '../../types/circuit';
import {
  KiCadFidelitySummary,
  importKiCadPcb,
  importKiCadSchematic,
} from './kicadBridge';
import { importSpiceNetlistToCircuit } from './spiceBridge';
import { importEdifToCircuit } from './edifExporter';
import { PcbLayoutResult } from '../../engine/ultiboardPcbEngine';

export type EcadFileFormat = 'kicad_sch' | 'kicad_pcb' | 'spice' | 'edif';

export interface ParsedEcadSchematicResult {
  kind: 'schematic';
  format: 'kicad_sch' | 'spice' | 'edif';
  formatLabel: string;
  filename: string;
  circuit: CircuitData;
  componentCount: number;
  connectionCount: number;
  warnings: string[];
  fidelitySummary?: KiCadFidelitySummary;
  unmappedLibIds: string[];
}

export interface ParsedEcadPcbResult {
  kind: 'pcb';
  format: 'kicad_pcb';
  formatLabel: string;
  filename: string;
  boardTitle: string;
  layout: PcbLayoutResult;
  footprintCount: number;
  traceCount: number;
  viaCount: number;
  warnings: string[];
}

export type ParsedEcadFileResult = ParsedEcadSchematicResult | ParsedEcadPcbResult;

export const ECAD_FILE_EXTENSIONS = [
  '.kicad_sch',
  '.kicad_pcb',
  '.cir',
  '.sp',
  '.net',
  '.spice',
  '.edf',
  '.edif',
] as const;

export const ECAD_ACCEPT_STRING = [...ECAD_FILE_EXTENSIONS, '.txt'].join(',');

export function isEcadFileName(fileName: string): boolean {
  const lower = fileName.trim().toLowerCase();
  return ECAD_FILE_EXTENSIONS.some((ext) => lower.endsWith(ext));
}

export function detectEcadFormat(text: string, filename = ''): EcadFileFormat | null {
  const lowerFile = filename.trim().toLowerCase();
  if (lowerFile.endsWith('.kicad_pcb')) return 'kicad_pcb';
  if (lowerFile.endsWith('.kicad_sch')) return 'kicad_sch';
  if (lowerFile.endsWith('.edf') || lowerFile.endsWith('.edif')) return 'edif';
  if (
    lowerFile.endsWith('.cir') ||
    lowerFile.endsWith('.net') ||
    lowerFile.endsWith('.sp') ||
    lowerFile.endsWith('.spice')
  ) {
    return 'spice';
  }
  const trimmed = text.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('(kicad_pcb')) return 'kicad_pcb';
  if (trimmed.startsWith('(kicad_sch')) return 'kicad_sch';
  if (trimmed.startsWith('(edif')) return 'edif';
  return 'spice';
}

export function parseEcadFileContent(
  text: string,
  filename = 'imported_design'
): ParsedEcadFileResult {
  const trimmed = text.trim();
  if (!trimmed) {
    throw new Error('The selected file is empty.');
  }

  const fmt = detectEcadFormat(trimmed, filename);
  if (!fmt) {
    throw new Error(`Could not recognize ECAD file format for "${filename}".`);
  }

  if (fmt === 'kicad_pcb') {
    const fallbackTitle = filename.replace(/\.[^.]+$/, '') || 'KiCad_PCB';
    const importedPcb = importKiCadPcb(trimmed, fallbackTitle);
    return {
      kind: 'pcb',
      format: 'kicad_pcb',
      formatLabel: 'KiCad 8/9 2-Layer PCB (.kicad_pcb)',
      filename,
      boardTitle: importedPcb.boardTitle,
      layout: importedPcb.layout,
      footprintCount: importedPcb.footprintCount,
      traceCount: importedPcb.traceCount,
      viaCount: importedPcb.viaCount,
      warnings: importedPcb.warnings,
    };
  }

  if (fmt === 'kicad_sch') {
    const res = importKiCadSchematic(trimmed);
    return {
      kind: 'schematic',
      format: 'kicad_sch',
      formatLabel: 'KiCad 8/9 Schematic (.kicad_sch)',
      filename,
      circuit: res.circuit,
      componentCount: res.componentCount,
      connectionCount: res.connectionCount,
      warnings: res.warnings,
      fidelitySummary: res.fidelitySummary,
      unmappedLibIds: res.unmappedLibIds,
    };
  }

  if (fmt === 'edif') {
    const res = importEdifToCircuit(trimmed);
    return {
      kind: 'schematic',
      format: 'edif',
      formatLabel: 'Proteus / OrCAD EDIF 2.0 (.edf)',
      filename,
      circuit: res.circuit,
      componentCount: res.componentCount,
      connectionCount: res.connectionCount,
      warnings: res.warnings,
      unmappedLibIds: [],
    };
  }

  const defaultName = filename ? filename.replace(/\.[^.]+$/, '') : 'Imported SPICE Netlist';
  const res = importSpiceNetlistToCircuit(trimmed, defaultName);
  return {
    kind: 'schematic',
    format: 'spice',
    formatLabel: 'Multisim / Universal SPICE (.cir)',
    filename,
    circuit: res.circuit,
    componentCount: res.componentCount,
    connectionCount: res.connectionCount,
    warnings: res.warnings,
    unmappedLibIds: [],
  };
}
