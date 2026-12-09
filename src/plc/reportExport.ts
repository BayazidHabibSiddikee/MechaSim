import { CircuitComponent, SimulationSnapshot } from '../types/circuit';
import { compileLadderProgramToPlcCode } from './buildPlc';
import { LintWarning } from './editorUtils';
import { extractPhysicalIoDevices } from './ioMapping';
import { ForceValue, LadderNode, PLCMemory, PLCProgram, ScanTelemetry } from './types';
import { buildPlcWatchEntries } from './watchUtils';

export type PlcCrossRefDomain =
  | 'Input (I)'
  | 'Output (Q)'
  | 'Internal Bit (M)'
  | 'Timer (T)'
  | 'Counter (C)'
  | 'Other';

export interface PlcRungReportRow {
  rungNumber: number;
  rungId: string;
  comment: string;
  compiledLogic: string;
  instructionCount: number;
  energized: boolean;
}

export interface PlcTagCrossRefRow {
  address: string;
  domain: PlcCrossRefDomain;
  symbolAlias: string;
  mappedDevices: string;
  readRungs: number[];
  writeRungs: number[];
  usageDetails: string[];
  referenceCount: number;
  liveState: string;
  force: ForceValue;
}

export interface PlcBitMemoryRow {
  address: string;
  domain: 'I' | 'Q' | 'M';
  value: boolean;
  stateLabel: '1' | '0';
  force: ForceValue;
  alias: string;
  mappedDevice: string;
  referencedInProgram: boolean;
  rungNumbers: number[];
}

export interface PlcTimerMemoryRow {
  address: string;
  kind: 'TON' | 'TOF' | 'TIMER';
  alias: string;
  q: boolean;
  elapsedMs: number;
  presetMs: number;
  progressPct: number;
  rungNumbers: number[];
}

export interface PlcCounterMemoryRow {
  address: string;
  alias: string;
  q: boolean;
  count: number;
  preset: number;
  prevIn: boolean;
  rungNumbers: number[];
}

export interface PlcDiagnosticReportRow {
  rungNumber: number | null;
  severity: 'error' | 'warning';
  nodeId: string;
  message: string;
}

export interface PlcReportData {
  programState: {
    programName: string;
    generatedAtIso: string;
    executionMode: 'RUN' | 'STOP';
    scanCount: number;
    lastScanMs: number;
    rungCount: number;
    totalInstructions: number;
    errorCount: number;
    warningCount: number;
    activeForceCount: number;
    compiledStText: string;
  };
  rungs: PlcRungReportRow[];
  crossReferences: PlcTagCrossRefRow[];
  variableMemory: {
    bits: PlcBitMemoryRow[];
    timers: PlcTimerMemoryRow[];
    counters: PlcCounterMemoryRow[];
  };
  diagnostics: PlcDiagnosticReportRow[];
}

export interface PlcReportExportOptions {
  includeUnusedMemorySlots?: boolean;
}

const READ_NODE_KINDS = new Set<LadderNode['kind']>(['NO', 'NC', 'R_TRIG', 'F_TRIG']);
const WRITE_NODE_KINDS = new Set<LadderNode['kind']>([
  'COIL',
  'SET',
  'RESET',
  'TON',
  'TOF',
  'CTU',
  'CTU_RESET',
]);

function comparePlcAddresses(a: string, b: string): number {
  const rank = (s: string) => {
    const ch = s[0]?.toUpperCase();
    if (ch === 'I') return 0;
    if (ch === 'Q') return 1;
    if (ch === 'M') return 2;
    if (ch === 'T') return 3;
    if (ch === 'C') return 4;
    return 5;
  };
  const ra = rank(a);
  const rb = rank(b);
  if (ra !== rb) return ra - rb;
  const ma = /^[IQMTC](\d+)(?:\.(\d+))?/i.exec(a);
  const mb = /^[IQMTC](\d+)(?:\.(\d+))?/i.exec(b);
  if (ma && mb) {
    const major = Number(ma[1]) - Number(mb[1]);
    if (major !== 0) return major;
    return Number(ma[2] ?? 0) - Number(mb[2] ?? 0);
  }
  return a.localeCompare(b);
}

function resolveCrossRefDomain(address: string): PlcCrossRefDomain {
  const clean = address.trim().toUpperCase();
  if (clean.startsWith('I')) return 'Input (I)';
  if (clean.startsWith('Q')) return 'Output (Q)';
  if (clean.startsWith('M')) return 'Internal Bit (M)';
  if (clean.startsWith('T')) return 'Timer (T)';
  if (clean.startsWith('C')) return 'Counter (C)';
  return 'Other';
}

interface NodeRefOccurrence {
  address: string;
  rungNumber: number;
  kind: LadderNode['kind'];
  isRead: boolean;
  isWrite: boolean;
  presetMs?: number;
  preset?: number;
}

function walkRungNodes(
  node: LadderNode,
  rungNumber: number,
  nodePower: ScanTelemetry['nodePower'],
  outRefs: NodeRefOccurrence[],
  stats: { leafCount: number; anyOutputEnergized: boolean }
): void {
  if (node.kind === 'SERIES') {
    for (const c of node.children) walkRungNodes(c, rungNumber, nodePower, outRefs, stats);
    return;
  }
  if (node.kind === 'PARALLEL') {
    for (const b of node.branches) walkRungNodes(b, rungNumber, nodePower, outRefs, stats);
    return;
  }

  stats.leafCount += 1;
  if (WRITE_NODE_KINDS.has(node.kind) && nodePower[node.id]?.out) {
    stats.anyOutputEnergized = true;
  }

  if ('address' in node && typeof node.address === 'string') {
    const clean = node.address.trim().toUpperCase().replace(/\.Q$/i, '');
    if (clean) {
      outRefs.push({
        address: clean,
        rungNumber,
        kind: node.kind,
        isRead: READ_NODE_KINDS.has(node.kind),
        isWrite: WRITE_NODE_KINDS.has(node.kind),
        presetMs: node.kind === 'TON' || node.kind === 'TOF' ? node.presetMs : undefined,
        preset: node.kind === 'CTU' ? node.preset : undefined,
      });
    }
  }
}

export function buildPlcReportData({
  program,
  memory,
  telemetry,
  warnings,
  forces,
  plcRunning,
  components = [],
  simSnapshot = null,
  generatedAt = new Date(),
}: {
  program: PLCProgram;
  memory: PLCMemory;
  telemetry: ScanTelemetry;
  warnings: LintWarning[];
  forces: Record<string, ForceValue>;
  plcRunning: boolean;
  components?: CircuitComponent[];
  simSnapshot?: SimulationSnapshot | null;
  generatedAt?: Date;
}): PlcReportData {
  const programName = program.name?.trim() || 'Untitled PLC Program';
  const compiledStText = compileLadderProgramToPlcCode(program);
  const symbolTable = program.symbolTable ?? {};

  const rungIndexById = new Map<string, number>();
  const allOccurrences: NodeRefOccurrence[] = [];
  const rungs: PlcRungReportRow[] = [];
  let totalInstructions = 0;

  program.rungs.forEach((rung, idx) => {
    const rungNumber = idx + 1;
    rungIndexById.set(rung.id, rungNumber);
    const stats = { leafCount: 0, anyOutputEnergized: false };
    walkRungNodes(rung.root, rungNumber, telemetry.nodePower, allOccurrences, stats);
    totalInstructions += stats.leafCount;

    const singleRungCode = compileLadderProgramToPlcCode({
      name: programName,
      rungs: [rung],
    })
      .split('\n')
      .filter((line) => !line.startsWith('//'))
      .join(' ; ')
      .trim();

    rungs.push({
      rungNumber,
      rungId: rung.id,
      comment: rung.comment?.trim() || `Network ${rungNumber}`,
      compiledLogic: singleRungCode || '(No output instructions)',
      instructionCount: stats.leafCount,
      energized: stats.anyOutputEnergized,
    });
  });

  // 2D Physical device mapping lookup
  const devices = extractPhysicalIoDevices(components, simSnapshot);
  const mappedDevicesByAddr = new Map<string, string[]>();
  for (const dev of devices) {
    if (!dev.effectiveAddress) continue;
    const addr = dev.effectiveAddress.trim().toUpperCase();
    const label = `${dev.compName} (${dev.portName}, ${dev.domain})`;
    const list = mappedDevicesByAddr.get(addr) ?? [];
    list.push(label);
    mappedDevicesByAddr.set(addr, list);
  }

  // Watch entries for I / Q / M memory table
  const watchBuilt = buildPlcWatchEntries({
    program,
    memory,
    forces,
    components,
    simSnapshot,
  });

  const bits: PlcBitMemoryRow[] = [
    ...watchBuilt.inputs,
    ...watchBuilt.outputs,
    ...watchBuilt.internals,
  ].map((entry) => ({
    address: entry.address,
    domain: entry.domain,
    value: entry.value,
    stateLabel: entry.value ? '1' : '0',
    force: entry.force,
    alias: entry.alias ?? '',
    mappedDevice: entry.deviceLabel ?? '',
    referencedInProgram: entry.referencedInProgram,
    rungNumbers: entry.rungNumbers,
  }));

  // Timers & Counters enriched from both live memory & rung definitions
  const timerMap = new Map<string, PlcTimerMemoryRow>();
  for (const [rawAddr, t] of Object.entries(memory.T)) {
    const addr = rawAddr.trim().toUpperCase();
    const elapsedMs = Math.round(t.elapsedMs ?? 0);
    const presetMs = Math.max(1, Math.round(t.presetMs ?? 1000));
    timerMap.set(addr, {
      address: addr,
      kind: 'TIMER',
      alias: symbolTable[addr] ?? '',
      q: Boolean(t.q),
      elapsedMs,
      presetMs,
      progressPct: Math.min(100, Math.round((elapsedMs / presetMs) * 100)),
      rungNumbers: [],
    });
  }

  const counterMap = new Map<string, PlcCounterMemoryRow>();
  for (const [rawAddr, c] of Object.entries(memory.C)) {
    const addr = rawAddr.trim().toUpperCase();
    counterMap.set(addr, {
      address: addr,
      alias: symbolTable[addr] ?? '',
      q: Boolean(c.q),
      count: Math.round(c.count ?? 0),
      preset: Math.max(1, Math.round(c.preset ?? 1)),
      prevIn: Boolean(c.prevIn),
      rungNumbers: [],
    });
  }

  // Cross-reference aggregation
  const crossRefMap = new Map<
    string,
    {
      readRungs: Set<number>;
      writeRungs: Set<number>;
      usageDetails: string[];
      count: number;
    }
  >();

  const ensureCrossRef = (addr: string) => {
    let rec = crossRefMap.get(addr);
    if (!rec) {
      rec = { readRungs: new Set(), writeRungs: new Set(), usageDetails: [], count: 0 };
      crossRefMap.set(addr, rec);
    }
    return rec;
  };

  for (const occ of allOccurrences) {
    const rec = ensureCrossRef(occ.address);
    rec.count += 1;
    if (occ.isRead) rec.readRungs.add(occ.rungNumber);
    if (occ.isWrite) rec.writeRungs.add(occ.rungNumber);
    rec.usageDetails.push(`R${occ.rungNumber}:${occ.kind}`);

    if (occ.kind === 'TON' || occ.kind === 'TOF') {
      const existing = timerMap.get(occ.address);
      if (existing) {
        existing.kind = occ.kind;
        if (!existing.rungNumbers.includes(occ.rungNumber)) {
          existing.rungNumbers.push(occ.rungNumber);
        }
      } else {
        const presetMs = Math.max(1, Math.round(occ.presetMs ?? 1000));
        timerMap.set(occ.address, {
          address: occ.address,
          kind: occ.kind,
          alias: symbolTable[occ.address] ?? '',
          q: false,
          elapsedMs: 0,
          presetMs,
          progressPct: 0,
          rungNumbers: [occ.rungNumber],
        });
      }
    } else if (occ.kind === 'CTU' || occ.kind === 'CTU_RESET') {
      const existing = counterMap.get(occ.address);
      if (existing) {
        if (!existing.rungNumbers.includes(occ.rungNumber)) {
          existing.rungNumbers.push(occ.rungNumber);
        }
      } else {
        counterMap.set(occ.address, {
          address: occ.address,
          alias: symbolTable[occ.address] ?? '',
          q: false,
          count: 0,
          preset: Math.max(1, Math.round(occ.preset ?? 1)),
          prevIn: false,
          rungNumbers: [occ.rungNumber],
        });
      }
    }
  }

  // Also include addresses present in symbolTable, active forces, or physical 2D bindings
  for (const addr of Object.keys(symbolTable)) {
    const clean = addr.trim().toUpperCase().replace(/\.Q$/i, '');
    if (clean) ensureCrossRef(clean);
  }
  for (const [addr, mode] of Object.entries(forces)) {
    if (mode !== 'AUTO') {
      const clean = addr.trim().toUpperCase();
      if (clean) ensureCrossRef(clean);
    }
  }
  for (const addr of mappedDevicesByAddr.keys()) {
    ensureCrossRef(addr);
  }

  const getLiveStateLabel = (addr: string): string => {
    if (addr.startsWith('I')) return memory.I[addr] ? '1 (ON)' : '0 (OFF)';
    if (addr.startsWith('Q')) return memory.Q[addr] ? '1 (ON)' : '0 (OFF)';
    if (addr.startsWith('M')) return memory.M[addr] ? '1 (ON)' : '0 (OFF)';
    if (addr.startsWith('T')) {
      const t = timerMap.get(addr);
      return t ? `${t.q ? 'DONE' : 'IDLE'} (${t.elapsedMs}/${t.presetMs}ms)` : 'IDLE';
    }
    if (addr.startsWith('C')) {
      const c = counterMap.get(addr);
      return c ? `${c.q ? 'REACHED' : 'COUNT'} (${c.count}/${c.preset})` : 'COUNT (0)';
    }
    return '-';
  };

  const crossReferences: PlcTagCrossRefRow[] = Array.from(crossRefMap.entries())
    .sort(([a], [b]) => comparePlcAddresses(a, b))
    .map(([address, rec]) => ({
      address,
      domain: resolveCrossRefDomain(address),
      symbolAlias: symbolTable[address] ?? '',
      mappedDevices: (mappedDevicesByAddr.get(address) ?? []).join('; '),
      readRungs: Array.from(rec.readRungs).sort((a, b) => a - b),
      writeRungs: Array.from(rec.writeRungs).sort((a, b) => a - b),
      usageDetails: rec.usageDetails,
      referenceCount: rec.count,
      liveState: getLiveStateLabel(address),
      force: forces[address] ?? 'AUTO',
    }));

  const timers = Array.from(timerMap.values()).sort((a, b) =>
    comparePlcAddresses(a.address, b.address)
  );
  const counters = Array.from(counterMap.values()).sort((a, b) =>
    comparePlcAddresses(a.address, b.address)
  );

  const diagnostics: PlcDiagnosticReportRow[] = warnings.map((w) => ({
    rungNumber: rungIndexById.get(w.rungId) ?? null,
    severity: w.severity,
    nodeId: w.nodeId,
    message: w.message,
  }));

  const activeForceCount = Object.values(forces).filter((f) => f !== 'AUTO').length;

  return {
    programState: {
      programName,
      generatedAtIso: generatedAt.toISOString(),
      executionMode: plcRunning ? 'RUN' : 'STOP',
      scanCount: telemetry.scanCount,
      lastScanMs: telemetry.lastScanMs,
      rungCount: program.rungs.length,
      totalInstructions,
      errorCount: warnings.filter((w) => w.severity === 'error').length,
      warningCount: warnings.filter((w) => w.severity === 'warning').length,
      activeForceCount,
      compiledStText,
    },
    rungs,
    crossReferences,
    variableMemory: {
      bits,
      timers,
      counters,
    },
    diagnostics,
  };
}

function escapeCsvCell(value: string | number | boolean): string {
  const str = String(value ?? '');
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function csvRow(cells: Array<string | number | boolean>): string {
  return cells.map(escapeCsvCell).join(',');
}

export function filterReportBitRows(
  bits: PlcBitMemoryRow[],
  includeUnusedMemorySlots = true
): PlcBitMemoryRow[] {
  if (includeUnusedMemorySlots) return bits;
  return bits.filter(
    (b) =>
      b.referencedInProgram ||
      b.alias !== '' ||
      b.mappedDevice !== '' ||
      b.value ||
      b.force !== 'AUTO'
  );
}

/**
 * Formats the complete PLC program state, ladder rungs, tag cross-reference list,
 * and variable memory table into a structured RFC-4180 CSV report.
 */
export function formatPlcReportCsv(
  report: PlcReportData,
  options: PlcReportExportOptions = {}
): string {
  const includeUnused = options.includeUnusedMemorySlots ?? true;
  const bitRows = filterReportBitRows(report.variableMemory.bits, includeUnused);
  const lines: string[] = [];

  lines.push('[PROGRAM_STATE]');
  lines.push(csvRow(['field', 'value']));
  lines.push(csvRow(['program_name', report.programState.programName]));
  lines.push(csvRow(['generated_at', report.programState.generatedAtIso]));
  lines.push(csvRow(['execution_mode', report.programState.executionMode]));
  lines.push(csvRow(['scan_count', report.programState.scanCount]));
  lines.push(csvRow(['last_scan_ms', report.programState.lastScanMs.toFixed(3)]));
  lines.push(csvRow(['rung_count', report.programState.rungCount]));
  lines.push(csvRow(['total_instructions', report.programState.totalInstructions]));
  lines.push(csvRow(['active_forces', report.programState.activeForceCount]));
  lines.push(csvRow(['errors', report.programState.errorCount]));
  lines.push(csvRow(['warnings', report.programState.warningCount]));

  lines.push('');
  lines.push('[LADDER_RUNGS]');
  lines.push(csvRow(['rung_number', 'rung_id', 'comment', 'instructions', 'energized', 'compiled_logic']));
  for (const r of report.rungs) {
    lines.push(
      csvRow([
        r.rungNumber,
        r.rungId,
        r.comment,
        r.instructionCount,
        r.energized ? 'TRUE' : 'FALSE',
        r.compiledLogic,
      ])
    );
  }

  lines.push('');
  lines.push('[TAG_CROSS_REFERENCE]');
  lines.push(
    csvRow([
      'address',
      'domain',
      'symbol_alias',
      'mapped_2d_devices',
      'read_rungs',
      'write_rungs',
      'usage_details',
      'ref_count',
      'force_override',
      'live_state',
    ])
  );
  for (const row of report.crossReferences) {
    lines.push(
      csvRow([
        row.address,
        row.domain,
        row.symbolAlias,
        row.mappedDevices,
        row.readRungs.map((n) => `R${n}`).join(' '),
        row.writeRungs.map((n) => `R${n}`).join(' '),
        row.usageDetails.join('; '),
        row.referenceCount,
        row.force,
        row.liveState,
      ])
    );
  }

  lines.push('');
  lines.push('[VARIABLE_MEMORY_BITS]');
  lines.push(
    csvRow([
      'address',
      'domain',
      'bit_value',
      'state_label',
      'force_override',
      'symbol_alias',
      'mapped_2d_device',
      'referenced_in_program',
      'rungs',
    ])
  );
  for (const b of bitRows) {
    lines.push(
      csvRow([
        b.address,
        b.domain,
        b.value ? 'TRUE' : 'FALSE',
        b.stateLabel,
        b.force,
        b.alias,
        b.mappedDevice,
        b.referencedInProgram ? 'YES' : 'NO',
        b.rungNumbers.map((n) => `R${n}`).join(' '),
      ])
    );
  }

  lines.push('');
  lines.push('[TIMERS_AND_COUNTERS]');
  lines.push(
    csvRow(['address', 'type', 'symbol_alias', 'output_q', 'current_value', 'preset_value', 'unit', 'rungs'])
  );
  for (const t of report.variableMemory.timers) {
    lines.push(
      csvRow([
        t.address,
        t.kind,
        t.alias,
        t.q ? '1' : '0',
        t.elapsedMs,
        t.presetMs,
        'ms',
        t.rungNumbers.map((n) => `R${n}`).join(' '),
      ])
    );
  }
  for (const c of report.variableMemory.counters) {
    lines.push(
      csvRow([
        c.address,
        'CTU',
        c.alias,
        c.q ? '1' : '0',
        c.count,
        c.preset,
        'counts',
        c.rungNumbers.map((n) => `R${n}`).join(' '),
      ])
    );
  }

  if (report.diagnostics.length > 0) {
    lines.push('');
    lines.push('[DIAGNOSTICS]');
    lines.push(csvRow(['severity', 'rung_number', 'node_id', 'message']));
    for (const d of report.diagnostics) {
      lines.push(csvRow([d.severity.toUpperCase(), d.rungNumber ?? '-', d.nodeId, d.message]));
    }
  }

  return lines.join('\n') + '\n';
}

export function buildPlcReportFilename(
  programName: string | undefined,
  ext: 'csv' | 'pdf'
): string {
  const slug =
    (programName || 'plc-program')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'plc-program';
  return `fluidsim-plc-report-${slug}.${ext}`;
}

// ============================================================================
// Pure TypeScript PDF 1.4 Generator (Zero Browser Popup / Zero External Deps)
// ============================================================================

const PDF_PAGE_W = 612; // US Letter width (pt)
const PDF_PAGE_H = 792; // US Letter height (pt)
const PDF_MARGIN_X = 36;
const PDF_TOP_Y = 748;
const PDF_BOTTOM_Y = 44;
const PDF_CONTENT_W = PDF_PAGE_W - PDF_MARGIN_X * 2; // 540 pt

type PdfFontId = 'F1' | 'F2' | 'F3' | 'F4'; // F1=Helvetica, F2=Helvetica-Bold, F3=Courier, F4=Courier-Bold

function sanitizePdfAscii(raw: string): string {
  return raw
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\u00b7/g, '-')
    .replace(/\u2192/g, '->')
    .replace(/[^\x20-\x7E]/g, ' ');
}

function pdfEscapeText(raw: string): string {
  return sanitizePdfAscii(raw)
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

function truncateToChars(raw: string, maxChars: number): string {
  const clean = sanitizePdfAscii(raw);
  if (clean.length <= maxChars) return clean;
  if (maxChars <= 3) return clean.slice(0, maxChars);
  return `${clean.slice(0, maxChars - 3)}...`;
}

function wrapLines(raw: string, maxChars: number): string[] {
  const clean = sanitizePdfAscii(raw).trim();
  if (!clean) return ['-'];
  const words = clean.split(/\s+/);
  const lines: string[] = [];
  let current = '';
  for (const w of words) {
    if (!current) {
      if (w.length <= maxChars) {
        current = w;
      } else {
        for (let i = 0; i < w.length; i += maxChars) {
          lines.push(w.slice(i, i + maxChars));
        }
      }
    } else if (current.length + 1 + w.length <= maxChars) {
      current = `${current} ${w}`;
    } else {
      lines.push(current);
      if (w.length <= maxChars) {
        current = w;
      } else {
        for (let i = 0; i < w.length; i += maxChars) {
          const slice = w.slice(i, i + maxChars);
          if (i + maxChars >= w.length) current = slice;
          else lines.push(slice);
        }
      }
    }
  }
  if (current) lines.push(current);
  return lines.length > 0 ? lines : ['-'];
}

interface PdfColSpec {
  label: string;
  width: number;
  maxChars: number;
  font?: PdfFontId;
  align?: 'left' | 'right';
}

class PdfDocWriter {
  private pages: string[][] = [[]];
  private y = PDF_TOP_Y;

  private get cmds(): string[] {
    return this.pages[this.pages.length - 1];
  }

  private ensureSpace(neededHeight: number): void {
    if (this.y - neededHeight < PDF_BOTTOM_Y) {
      this.pages.push([]);
      this.y = PDF_TOP_Y;
    }
  }

  private drawText(
    x: number,
    y: number,
    text: string,
    font: PdfFontId,
    size: number,
    rgb: [number, number, number] = [0.1, 0.14, 0.2]
  ): void {
    this.cmds.push(
      `BT /${font} ${size} Tf ${rgb[0].toFixed(3)} ${rgb[1].toFixed(3)} ${rgb[2].toFixed(3)} rg 1 0 0 1 ${x.toFixed(2)} ${y.toFixed(2)} Tm (${pdfEscapeText(text)}) Tj ET`
    );
  }

  private fillRect(
    x: number,
    y: number,
    w: number,
    h: number,
    rgb: [number, number, number]
  ): void {
    this.cmds.push(
      `${rgb[0].toFixed(3)} ${rgb[1].toFixed(3)} ${rgb[2].toFixed(3)} rg ${x.toFixed(2)} ${y.toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re f`
    );
  }

  private strokeLine(
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    rgb: [number, number, number] = [0.82, 0.85, 0.9],
    lineWidth = 0.6
  ): void {
    this.cmds.push(
      `${lineWidth.toFixed(2)} w ${rgb[0].toFixed(3)} ${rgb[1].toFixed(3)} ${rgb[2].toFixed(3)} RG ${x1.toFixed(2)} ${y1.toFixed(2)} m ${x2.toFixed(2)} ${y2.toFixed(2)} l S`
    );
  }

  private strokeRect(
    x: number,
    y: number,
    w: number,
    h: number,
    rgb: [number, number, number] = [0.82, 0.85, 0.9],
    lineWidth = 0.6
  ): void {
    this.cmds.push(
      `${lineWidth.toFixed(2)} w ${rgb[0].toFixed(3)} ${rgb[1].toFixed(3)} ${rgb[2].toFixed(3)} RG ${x.toFixed(2)} ${y.toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re S`
    );
  }

  addTitleBanner(title: string, subtitle: string, metaRight: string): void {
    this.ensureSpace(64);
    const boxH = 52;
    const boxY = this.y - boxH;
    this.fillRect(PDF_MARGIN_X, boxY, PDF_CONTENT_W, boxH, [0.07, 0.1, 0.16]);
    this.drawText(PDF_MARGIN_X + 14, boxY + 32, truncateToChars(title, 54), 'F2', 14, [1, 1, 1]);
    this.drawText(
      PDF_MARGIN_X + 14,
      boxY + 14,
      truncateToChars(subtitle, 72),
      'F1',
      8.5,
      [0.75, 0.82, 0.92]
    );
    this.drawText(
      PDF_MARGIN_X + PDF_CONTENT_W - 175,
      boxY + 32,
      truncateToChars(metaRight, 28),
      'F3',
      8,
      [0.65, 0.85, 0.98]
    );
    this.y = boxY - 14;
  }

  addSummaryGrid(cards: Array<{ label: string; value: string; accent?: [number, number, number] }>): void {
    const cols = 4;
    const gap = 8;
    const cardW = (PDF_CONTENT_W - gap * (cols - 1)) / cols;
    const cardH = 38;
    const rows = Math.ceil(cards.length / cols);
    this.ensureSpace(rows * (cardH + gap) + 6);

    for (let r = 0; r < rows; r++) {
      const rowY = this.y - cardH;
      for (let c = 0; c < cols; c++) {
        const card = cards[r * cols + c];
        if (!card) continue;
        const x = PDF_MARGIN_X + c * (cardW + gap);
        this.fillRect(x, rowY, cardW, cardH, [0.97, 0.98, 0.99]);
        this.strokeRect(x, rowY, cardW, cardH, [0.85, 0.88, 0.93], 0.6);
        this.drawText(x + 8, rowY + 25, truncateToChars(card.label.toUpperCase(), 22), 'F2', 7, [
          0.4,
          0.47,
          0.56,
        ]);
        this.drawText(
          x + 8,
          rowY + 9,
          truncateToChars(card.value, 20),
          'F2',
          10.5,
          card.accent ?? [0.08, 0.12, 0.2]
        );
      }
      this.y = rowY - gap;
    }
    this.y -= 6;
  }

  addSectionHeading(title: string, badge?: string): void {
    this.ensureSpace(34);
    this.y -= 4;
    this.drawText(PDF_MARGIN_X, this.y - 11, title.toUpperCase(), 'F2', 9.5, [0.09, 0.14, 0.22]);
    if (badge) {
      this.drawText(PDF_MARGIN_X + PDF_CONTENT_W - 120, this.y - 11, truncateToChars(badge, 24), 'F3', 8, [
        0.38,
        0.45,
        0.55,
      ]);
    }
    this.strokeLine(PDF_MARGIN_X, this.y - 16, PDF_MARGIN_X + PDF_CONTENT_W, this.y - 16, [0.2, 0.35, 0.58], 1);
    this.y -= 22;
  }

  addTable(cols: PdfColSpec[], rows: string[][], emptyMessage: string): void {
    if (rows.length === 0) {
      this.ensureSpace(22);
      this.drawText(PDF_MARGIN_X + 6, this.y - 12, emptyMessage, 'F1', 8.5, [0.45, 0.5, 0.58]);
      this.y -= 20;
      return;
    }

    const drawHeader = () => {
      const hh = 18;
      this.fillRect(PDF_MARGIN_X, this.y - hh, PDF_CONTENT_W, hh, [0.12, 0.17, 0.25]);
      let cx = PDF_MARGIN_X + 6;
      for (const col of cols) {
        this.drawText(cx, this.y - 12.5, truncateToChars(col.label, col.maxChars), 'F2', 7.5, [
          0.95,
          0.97,
          1,
        ]);
        cx += col.width;
      }
      this.y -= hh;
    };

    this.ensureSpace(36);
    drawHeader();

    rows.forEach((cells, rowIdx) => {
      const wrappedCols = cols.map((col, idx) =>
        wrapLines(cells[idx] ?? '-', col.maxChars)
      );
      const maxLines = Math.max(1, ...wrappedCols.map((l) => l.length));
      const rowH = Math.max(16, maxLines * 10 + 6);

      if (this.y - rowH < PDF_BOTTOM_Y) {
        this.pages.push([]);
        this.y = PDF_TOP_Y;
        drawHeader();
      }

      const rowBottom = this.y - rowH;
      if (rowIdx % 2 === 1) {
        this.fillRect(PDF_MARGIN_X, rowBottom, PDF_CONTENT_W, rowH, [0.97, 0.98, 0.995]);
      }
      this.strokeLine(PDF_MARGIN_X, rowBottom, PDF_MARGIN_X + PDF_CONTENT_W, rowBottom, [0.88, 0.91, 0.95], 0.4);

      let cx = PDF_MARGIN_X + 6;
      cols.forEach((col, cIdx) => {
        const lines = wrappedCols[cIdx];
        const font = col.font ?? 'F1';
        lines.forEach((line, lIdx) => {
          const textY = this.y - 11 - lIdx * 10;
          const isTrueHighlight = line === '1 (ON)' || line === '1' || line === 'DONE' || line === 'RUN';
          const color: [number, number, number] = isTrueHighlight
            ? [0.05, 0.48, 0.25]
            : line.startsWith('FORCE_')
              ? [0.72, 0.36, 0.02]
              : [0.14, 0.19, 0.27];
          this.drawText(cx, textY, line, font, 7.5, color);
        });
        cx += col.width;
      });

      this.y = rowBottom;
    });

    this.y -= 10;
  }

  toPdfBytes(footerTitle: string): Uint8Array {
    const totalPages = this.pages.length;
    for (let i = 0; i < totalPages; i++) {
      const cmds = this.pages[i];
      cmds.push(
        `0.6 w 0.840 0.870 0.920 RG ${PDF_MARGIN_X} 32 m ${PDF_MARGIN_X + PDF_CONTENT_W} 32 l S`,
        `BT /F1 7.5 Tf 0.450 0.500 0.580 rg 1 0 0 1 ${PDF_MARGIN_X} 20 Tm (${pdfEscapeText(
          `FluidSim Studio PLC Report - ${truncateToChars(footerTitle, 46)}`
        )}) Tj ET`,
        `BT /F3 7.5 Tf 0.450 0.500 0.580 rg 1 0 0 1 ${PDF_MARGIN_X + PDF_CONTENT_W - 68} 20 Tm (${pdfEscapeText(
          `Page ${i + 1} of ${totalPages}`
        )}) Tj ET`
      );
    }

    // Object numbering:
    // 1: Catalog
    // 2: Pages
    // 3..6: Fonts (F1..F4)
    // For each page i (0..totalPages-1):
    //   pageObj = 7 + i * 2
    //   contentObj = 8 + i * 2
    const objects: string[] = [];
    const pageObjIds: number[] = [];

    for (let i = 0; i < totalPages; i++) {
      pageObjIds.push(7 + i * 2);
    }

    objects.push('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');
    objects.push(
      `2 0 obj\n<< /Type /Pages /Kids [${pageObjIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${totalPages} >>\nendobj\n`
    );
    objects.push('3 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n');
    objects.push('4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>\nendobj\n');
    objects.push('5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Courier >>\nendobj\n');
    objects.push('6 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Courier-Bold >>\nendobj\n');

    const encoder = new TextEncoder();

    for (let i = 0; i < totalPages; i++) {
      const pageId = 7 + i * 2;
      const contentId = 8 + i * 2;
      const streamBody = `${this.pages[i].join('\n')}\n`;
      const streamByteLen = encoder.encode(streamBody).length;
      objects.push(
        `${pageId} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PDF_PAGE_W} ${PDF_PAGE_H}] /Resources << /Font << /F1 3 0 R /F2 4 0 R /F3 5 0 R /F4 6 0 R >> >> /Contents ${contentId} 0 R >>\nendobj\n`
      );
      objects.push(
        `${contentId} 0 obj\n<< /Length ${streamByteLen} >>\nstream\n${streamBody}endstream\nendobj\n`
      );
    }

    const header = '%PDF-1.4\n';
    const chunks: Uint8Array[] = [encoder.encode(header)];
    let offset = chunks[0].length;
    const offsets: number[] = [0];

    for (const objStr of objects) {
      offsets.push(offset);
      const bytes = encoder.encode(objStr);
      chunks.push(bytes);
      offset += bytes.length;
    }

    const xrefOffset = offset;
    const xrefLines = [`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`];
    for (let i = 1; i < offsets.length; i++) {
      xrefLines.push(`${String(offsets[i]).padStart(10, '0')} 00000 n \n`);
    }
    const trailer = `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
    chunks.push(encoder.encode(xrefLines.join('') + trailer));

    const totalLen = chunks.reduce((sum, c) => sum + c.length, 0);
    const out = new Uint8Array(totalLen);
    let cursor = 0;
    for (const c of chunks) {
      out.set(c, cursor);
      cursor += c.length;
    }
    return out;
  }
}

/**
 * Generates a formatted multi-page PDF 1.4 binary report containing the complete
 * PLC program state, ladder rungs, tag cross-reference list, and variable memory table.
 */
export function generatePlcReportPdf(
  report: PlcReportData,
  options: PlcReportExportOptions = {}
): Uint8Array {
  const includeUnused = options.includeUnusedMemorySlots ?? true;
  const bitRows = filterReportBitRows(report.variableMemory.bits, includeUnused);
  const pdf = new PdfDocWriter();
  const ps = report.programState;

  pdf.addTitleBanner(
    ps.programName,
    `FluidSim Studio - IEC 61131-3 PLC Program, Cross-Reference & Memory Report`,
    ps.generatedAtIso.replace('T', ' ').slice(0, 19) + ' UTC'
  );

  pdf.addSummaryGrid([
    {
      label: 'PLC Mode',
      value: ps.executionMode === 'RUN' ? 'RUN (Scanning)' : 'STOP (Idle)',
      accent: ps.executionMode === 'RUN' ? [0.05, 0.48, 0.25] : [0.35, 0.4, 0.48],
    },
    { label: 'Scan Count', value: `${ps.scanCount} (${ps.lastScanMs.toFixed(2)} ms)` },
    { label: 'Ladder Rungs', value: `${ps.rungCount} (${ps.totalInstructions} instr)` },
    {
      label: 'Diagnostics / Forces',
      value: `${ps.errorCount}E / ${ps.warningCount}W / ${ps.activeForceCount}F`,
      accent: ps.errorCount > 0 ? [0.75, 0.14, 0.14] : undefined,
    },
  ]);

  pdf.addSectionHeading('1. Program State & Ladder Rungs', `${report.rungs.length} networks`);
  pdf.addTable(
    [
      { label: 'Rung', width: 42, maxChars: 6, font: 'F4' },
      { label: 'Comment / Network', width: 130, maxChars: 24, font: 'F1' },
      { label: 'State', width: 52, maxChars: 9, font: 'F3' },
      { label: 'Compiled IEC Logic', width: 316, maxChars: 64, font: 'F3' },
    ],
    report.rungs.map((r) => [
      `R${r.rungNumber}`,
      r.comment,
      r.energized ? 'ACTIVE' : 'IDLE',
      r.compiledLogic,
    ]),
    'No ladder rungs defined in program.'
  );

  pdf.addSectionHeading(
    '2. Tag Cross-Reference List',
    `${report.crossReferences.length} tags`
  );
  pdf.addTable(
    [
      { label: 'Tag', width: 46, maxChars: 8, font: 'F4' },
      { label: 'Alias', width: 78, maxChars: 14, font: 'F3' },
      { label: '2D Device Binding', width: 136, maxChars: 26, font: 'F1' },
      { label: 'Reads', width: 64, maxChars: 12, font: 'F3' },
      { label: 'Writes', width: 64, maxChars: 12, font: 'F3' },
      { label: 'Usage (Rung:Op)', width: 152, maxChars: 30, font: 'F3' },
    ],
    report.crossReferences.map((row) => [
      row.address,
      row.symbolAlias || '-',
      row.mappedDevices || '-',
      row.readRungs.length ? row.readRungs.map((n) => `R${n}`).join(',') : '-',
      row.writeRungs.length ? row.writeRungs.map((n) => `R${n}`).join(',') : '-',
      row.usageDetails.length ? row.usageDetails.join(' ') : '(Unreferenced)',
    ]),
    'No PLC tags referenced yet.'
  );

  pdf.addSectionHeading(
    '3. Variable Memory Table (I / Q / M Bits)',
    `${bitRows.length} channels`
  );
  pdf.addTable(
    [
      { label: 'Addr', width: 44, maxChars: 8, font: 'F4' },
      { label: 'Area', width: 34, maxChars: 5, font: 'F3' },
      { label: 'Val', width: 42, maxChars: 7, font: 'F4' },
      { label: 'Force', width: 62, maxChars: 10, font: 'F3' },
      { label: 'Symbol Alias', width: 92, maxChars: 17, font: 'F3' },
      { label: '2D Device', width: 186, maxChars: 36, font: 'F1' },
      { label: 'Rungs', width: 80, maxChars: 15, font: 'F3' },
    ],
    bitRows.map((b) => [
      b.address,
      b.domain,
      b.value ? '1 (ON)' : '0',
      b.force,
      b.alias || '-',
      b.mappedDevice || '-',
      b.rungNumbers.length ? b.rungNumbers.map((n) => `R${n}`).join(',') : '-',
    ]),
    'No bit memory entries match filter.'
  );

  if (report.variableMemory.timers.length > 0 || report.variableMemory.counters.length > 0) {
    pdf.addSectionHeading(
      '4. Timers & Counters Memory',
      `${report.variableMemory.timers.length}T / ${report.variableMemory.counters.length}C`
    );
    const tcRows: string[][] = [
      ...report.variableMemory.timers.map((t) => [
        t.address,
        t.kind,
        t.alias || '-',
        t.q ? '1 (ON)' : '0',
        `${t.elapsedMs} ms`,
        `${t.presetMs} ms`,
        t.rungNumbers.length ? t.rungNumbers.map((n) => `R${n}`).join(',') : '-',
      ]),
      ...report.variableMemory.counters.map((c) => [
        c.address,
        'CTU',
        c.alias || '-',
        c.q ? '1 (ON)' : '0',
        `${c.count}`,
        `${c.preset}`,
        c.rungNumbers.length ? c.rungNumbers.map((n) => `R${n}`).join(',') : '-',
      ]),
    ];
    pdf.addTable(
      [
        { label: 'Addr', width: 46, maxChars: 8, font: 'F4' },
        { label: 'Type', width: 52, maxChars: 9, font: 'F3' },
        { label: 'Alias', width: 104, maxChars: 19, font: 'F3' },
        { label: 'Out Q', width: 52, maxChars: 8, font: 'F4' },
        { label: 'Current', width: 88, maxChars: 15, font: 'F3' },
        { label: 'Preset', width: 88, maxChars: 15, font: 'F3' },
        { label: 'Rungs', width: 110, maxChars: 20, font: 'F3' },
      ],
      tcRows,
      'No timers or counters.'
    );
  }

  if (report.diagnostics.length > 0) {
    pdf.addSectionHeading('5. Ladder Diagnostics', `${report.diagnostics.length} items`);
    pdf.addTable(
      [
        { label: 'Severity', width: 64, maxChars: 10, font: 'F4' },
        { label: 'Rung', width: 46, maxChars: 8, font: 'F3' },
        { label: 'Message', width: 430, maxChars: 84, font: 'F1' },
      ],
      report.diagnostics.map((d) => [
        d.severity.toUpperCase(),
        d.rungNumber ? `R${d.rungNumber}` : '-',
        d.message,
      ]),
      'No warnings.'
    );
  }

  return pdf.toPdfBytes(ps.programName);
}
