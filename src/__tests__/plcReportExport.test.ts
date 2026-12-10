import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { LadderEditor } from '../components/LadderEditor';
import { PlcReportModal } from '../components/PlcReportModal';
import { PLC_TEMPLATES, lintPLCProgram } from '../plc/editorUtils';
import { PLCEngine } from '../plc/PLCEngine';
import {
  buildPlcReportData,
  buildPlcReportFilename,
  formatPlcReportCsv,
  generatePlcReportPdf,
} from '../plc/reportExport';
import { PLCProgram } from '../plc/types';
import { CircuitComponent } from '../types/circuit';

function verifyPdfXrefIntegrity(pdfBytes: Uint8Array): { objCount: number; pageCount: number } {
  const text = new TextDecoder('latin1').decode(pdfBytes);
  expect(text.startsWith('%PDF-1.4\n')).toBe(true);
  expect(text.trimEnd().endsWith('%%EOF')).toBe(true);

  const startxrefMatch = /startxref\s+(\d+)\s+%%EOF/.exec(text);
  expect(startxrefMatch).not.toBeNull();
  const xrefOffset = Number(startxrefMatch![1]);
  expect(text.slice(xrefOffset, xrefOffset + 4)).toBe('xref');

  const sizeMatch = /\/Size\s+(\d+)/.exec(text.slice(xrefOffset));
  expect(sizeMatch).not.toBeNull();
  const size = Number(sizeMatch![1]);

  const entryMatches = Array.from(
    text.slice(xrefOffset).matchAll(/^(\d{10}) (\d{5}) ([fn]) \r?\n?/gm)
  );
  expect(entryMatches.length).toBe(size);

  for (let i = 1; i < entryMatches.length; i++) {
    const offset = Number(entryMatches[i][1]);
    expect(entryMatches[i][3]).toBe('n');
    expect(text.slice(offset, offset + `${i} 0 obj`.length)).toBe(`${i} 0 obj`);
  }

  const pageCountMatch = /\/Type \/Pages \/Kids \[[^\]]+\] \/Count (\d+)/.exec(text);
  expect(pageCountMatch).not.toBeNull();

  return { objCount: size - 1, pageCount: Number(pageCountMatch![1]) };
}

describe('PLC Program, Tag Cross-Reference & Variable Memory PDF/CSV Report Export', () => {
  it('builds complete program state, tag cross-reference read/write map, and memory tables', () => {
    const base = PLC_TEMPLATES[0].program; // Auto Dwell Cycle (uses I0.0, I0.1, I0.2, I0.3, M0.0, Q0.0, Q0.1, T1)
    const program: PLCProgram = {
      ...base,
      name: 'Auto Dwell, "Press" Station',
      symbolTable: {
        ...base.symbolTable,
        'T1': 'DWELL_TIMER',
      },
      rungs: [
        ...base.rungs,
        {
          id: 'r_cnt',
          comment: 'Cycle Counter, Batch "A"',
          root: {
            id: 'ser_cnt',
            kind: 'SERIES',
            children: [
              { id: 'c_done', kind: 'NO', address: 'Q0.1' },
              { id: 'ctu_1', kind: 'CTU', address: 'C1', preset: 5 },
              { id: 'q_batch', kind: 'COIL', address: 'Q0.2' },
            ],
          },
        },
      ],
    };

    const engine = new PLCEngine(8, 8);
    engine.start();
    engine.scan(program, { 'I0.0': 24, 'I0.1': 24, 'I0.2': 24, 'I0.3': 0 }, 50);
    engine.scan(program, { 'I0.0': 0, 'I0.1': 24, 'I0.2': 0, 'I0.3': 24 }, 1000);
    engine.scan(program, { 'I0.0': 0, 'I0.1': 24, 'I0.2': 0, 'I0.3': 24 }, 1000);
    const memory = engine.snapshotMemory();
    const telemetry = { ...engine.lastTelemetry };

    const components: CircuitComponent[] = [
      {
        id: 'comp_pb',
        type: 'pressure_switch',
        name: 'Cycle Start PB',
        x: 50,
        y: 50,
        width: 50,
        height: 40,
        rotation: 0,
        properties: { plc_input: 'I0.0' },
      },
      {
        id: 'comp_sol',
        type: 'valve_4_2',
        name: 'Extend Solenoid',
        x: 200,
        y: 50,
        width: 70,
        height: 50,
        rotation: 0,
        properties: { plc_output: 'Q0.0' },
      },
    ];

    const warnings = lintPLCProgram(program);
    const report = buildPlcReportData({
      program,
      memory,
      telemetry,
      warnings,
      forces: { 'I0.4': 'FORCE_1' },
      plcRunning: true,
      components,
      generatedAt: new Date('2026-12-08T12:00:00.000Z'),
    });

    expect(report.programState.programName).toBe('Auto Dwell, "Press" Station');
    expect(report.programState.executionMode).toBe('RUN');
    expect(report.programState.scanCount).toBe(3);
    expect(report.programState.rungCount).toBe(4);
    expect(report.programState.activeForceCount).toBe(1);
    expect(report.rungs).toHaveLength(4);

    // Cross-reference verification
    const m0 = report.crossReferences.find((r) => r.address === 'M0.0');
    expect(m0).toBeDefined();
    expect(m0?.readRungs).toEqual([1, 2, 3]);
    expect(m0?.writeRungs).toEqual([1]);
    expect(m0?.usageDetails).toContain('R1:COIL');
    expect(m0?.usageDetails).toContain('R1:NO');

    const i0 = report.crossReferences.find((r) => r.address === 'I0.0');
    expect(i0?.mappedDevices).toContain('Cycle Start PB');
    expect(i0?.readRungs).toEqual([1]);

    const q1 = report.crossReferences.find((r) => r.address === 'Q0.1');
    expect(q1?.writeRungs).toEqual([3]);
    expect(q1?.readRungs).toEqual([4]);

    const t1Ref = report.crossReferences.find((r) => r.address === 'T1');
    expect(t1Ref?.domain).toBe('Timer (T)');
    expect(t1Ref?.writeRungs).toEqual([3]);
    expect(t1Ref?.liveState).toContain('DONE');

    // Memory table verification
    expect(report.variableMemory.bits.find((b) => b.address === 'I0.4')?.force).toBe('FORCE_1');
    expect(report.variableMemory.bits.find((b) => b.address === 'Q0.1')?.value).toBe(true);
    expect(report.variableMemory.timers.find((t) => t.address === 'T1')?.q).toBe(true);
    expect(report.variableMemory.counters.find((c) => c.address === 'C1')?.count).toBe(1);
    expect(report.variableMemory.counters.find((c) => c.address === 'C1')?.preset).toBe(5);
  });

  it('formats RFC-4180 multi-section CSV report and respects unused-slot filtering', () => {
    const base = PLC_TEMPLATES[0].program;
    const program: PLCProgram = {
      ...base,
      name: 'Press, Line "1"',
    };
    const engine = new PLCEngine(8, 8);
    engine.start();
    engine.scan(program, { 'I0.0': 24, 'I0.1': 24, 'I0.2': 24, 'I0.3': 0 }, 50);

    const report = buildPlcReportData({
      program,
      memory: engine.snapshotMemory(),
      telemetry: { ...engine.lastTelemetry },
      warnings: [],
      forces: {},
      plcRunning: true,
      generatedAt: new Date('2026-12-08T12:00:00.000Z'),
    });

    const fullCsv = formatPlcReportCsv(report, { includeUnusedMemorySlots: true });
    expect(fullCsv).toContain('[PROGRAM_STATE]');
    expect(fullCsv).toContain('program_name,"Press, Line ""1"""');
    expect(fullCsv).toContain('[LADDER_RUNGS]');
    expect(fullCsv).toContain('[TAG_CROSS_REFERENCE]');
    expect(fullCsv).toContain('[VARIABLE_MEMORY_BITS]');
    expect(fullCsv).toContain('[TIMERS_AND_COUNTERS]');
    expect(fullCsv).toContain('I0.7,I,FALSE,0,AUTO');

    const compactCsv = formatPlcReportCsv(report, { includeUnusedMemorySlots: false });
    expect(compactCsv).toContain('I0.0,I,TRUE,1,AUTO');
    expect(compactCsv).not.toContain('I0.7,I,FALSE,0,AUTO');

    expect(buildPlcReportFilename('Press, Line "1"', 'csv')).toBe(
      'fluidsim-plc-report-press-line-1.csv'
    );
    expect(buildPlcReportFilename('Press, Line "1"', 'pdf')).toBe(
      'fluidsim-plc-report-press-line-1.pdf'
    );
  });

  it('generates a structurally valid multi-page PDF 1.4 report with exact xref byte offsets', () => {
    // Build a large program with 30 rungs to verify automatic pagination
    const base = PLC_TEMPLATES[0].program;
    const extraRungs = Array.from({ length: 28 }, (_, i) => ({
      id: `r_extra_${i}`,
      comment: `Sequence Step ${i + 1} (Interlock — Verify)`,
      root: {
        id: `ser_extra_${i}`,
        kind: 'SERIES' as const,
        children: [
          { id: `no_extra_${i}`, kind: 'NO' as const, address: `I${Math.floor(i / 8)}.${i % 8}` },
          { id: `q_extra_${i}`, kind: 'COIL' as const, address: `Q${Math.floor(i / 8)}.${i % 8}` },
        ],
      },
    }));

    const program: PLCProgram = {
      ...base,
      name: 'Multi-Page Hydraulic Press Report',
      rungs: [...base.rungs, ...extraRungs],
    };

    const engine = new PLCEngine(16, 16);
    engine.start();
    engine.scan(program, { 'I0.0': 24, 'I0.1': 24, 'I0.2': 24, 'I0.3': 24 }, 2100);

    const report = buildPlcReportData({
      program,
      memory: engine.snapshotMemory(),
      telemetry: { ...engine.lastTelemetry },
      warnings: lintPLCProgram(program),
      forces: { 'I0.4': 'FORCE_1' },
      plcRunning: true,
      generatedAt: new Date('2026-12-08T12:00:00.000Z'),
    });

    const pdfBytes = generatePlcReportPdf(report);
    const { pageCount } = verifyPdfXrefIntegrity(pdfBytes);
    expect(pageCount).toBeGreaterThanOrEqual(2);

    const pdfText = new TextDecoder('latin1').decode(pdfBytes);
    expect(pdfText).toContain('Multi-Page Hydraulic Press Report');
    expect(pdfText).toContain('1. PROGRAM STATE & LADDER RUNGS');
    expect(pdfText).toContain('2. TAG CROSS-REFERENCE LIST');
    expect(pdfText).toContain('3. VARIABLE MEMORY TABLE');
    expect(pdfText).toContain('I0.0');
    expect(pdfText).toContain('Q0.0');
    expect(pdfText).toContain('T1');
    expect(pdfText).toContain('Page 1 of');
  });

  it('renders Export Report button in LadderEditor and interactive PlcReportModal preview', () => {
    const program = PLC_TEMPLATES[0].program;
    const engine = new PLCEngine(8, 8);
    engine.start();
    engine.scan(program, { 'I0.0': 24, 'I0.1': 24, 'I0.2': 24, 'I0.3': 0 }, 50);
    const memory = engine.snapshotMemory();
    const telemetry = { ...engine.lastTelemetry };

    const editorHtml = renderToStaticMarkup(
      React.createElement(LadderEditor, {
        program,
        memory,
        telemetry,
        warnings: [],
        forces: {},
        plcRunning: true,
        onChangeProgram: vi.fn(),
        onSetForce: vi.fn(),
        onLoadTemplate: vi.fn(),
      })
    );
    expect(editorHtml).toContain('data-testid="plc-export-report-btn"');
    expect(editorHtml).toContain('Export Report');

    const modalHtml = renderToStaticMarkup(
      React.createElement(PlcReportModal, {
        open: true,
        program,
        memory,
        telemetry,
        warnings: [],
        forces: { 'I0.4': 'FORCE_1' },
        plcRunning: true,
        onClose: vi.fn(),
      })
    );
    expect(modalHtml).toContain('data-testid="plc-report-modal"');
    expect(modalHtml).toContain('data-testid="plc-report-tab-xref"');
    expect(modalHtml).toContain('data-testid="plc-report-tab-memory"');
    expect(modalHtml).toContain('data-testid="plc-report-tab-program"');
    expect(modalHtml).toContain('data-testid="plc-report-xref-I0.0"');
    expect(modalHtml).toContain('data-testid="plc-report-xref-M0.0"');
    expect(modalHtml).toContain('data-testid="plc-export-csv-btn"');
    expect(modalHtml).toContain('data-testid="plc-export-pdf-btn"');
  });
});
