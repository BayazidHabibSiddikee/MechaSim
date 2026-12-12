import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { LadderEditor } from '../components/LadderEditor';
import { PlcWatchConsole } from '../components/PlcWatchConsole';
import { PLC_TEMPLATES } from '../plc/editorUtils';
import { PLCEngine } from '../plc/PLCEngine';
import {
  buildPlcWatchEntries,
  collectProgramBitReferences,
  diffPlcWatchMemory,
  filterPlcWatchEntries,
} from '../plc/watchUtils';
import { CircuitComponent } from '../types/circuit';

describe('Real-Time PLC Watch Console', () => {
  it('collects rung references and builds live Input, Output, and Internal Bit watch entries', () => {
    const program = PLC_TEMPLATES[0].program;
    const refs = collectProgramBitReferences(program);
    expect(refs['I0.0']).toEqual([1]);
    expect(refs['M0.0']).toEqual([1, 2, 3]);
    expect(refs['Q0.0']).toEqual([2]);
    expect(refs['Q0.1']).toEqual([3]);

    const engine = new PLCEngine(8, 8);
    engine.start();
    engine.scan(program, { 'I0.0': 24, 'I0.1': 24, 'I0.2': 24, 'I0.3': 0 }, 50);
    const memory = engine.snapshotMemory();

    const components: CircuitComponent[] = [
      {
        id: 'pb_start',
        type: 'pressure_switch',
        name: 'Start PB',
        x: 100,
        y: 100,
        width: 50,
        height: 40,
        rotation: 0,
        properties: { plc_input: 'I0.0' },
      },
      {
        id: 'sol_ext',
        type: 'valve_4_2',
        name: 'Cylinder Extend Valve',
        x: 200,
        y: 100,
        width: 70,
        height: 50,
        rotation: 0,
        properties: { plc_output: 'Q0.0' },
      },
    ];

    const built = buildPlcWatchEntries({
      program,
      memory,
      forces: { 'I0.4': 'FORCE_1' },
      components,
    });

    const i0 = built.inputs.find((e) => e.address === 'I0.0');
    expect(i0?.value).toBe(true);
    expect(i0?.referencedInProgram).toBe(true);
    expect(i0?.deviceLabel).toContain('Start PB');

    const q0 = built.outputs.find((e) => e.address === 'Q0.0');
    expect(q0?.value).toBe(true);
    expect(q0?.deviceLabel).toContain('Cylinder Extend Valve');

    const m0 = built.internals.find((e) => e.address === 'M0.0');
    expect(m0?.value).toBe(true);
    expect(m0?.rungNumbers).toEqual([1, 2, 3]);

    const forcedInput = built.inputs.find((e) => e.address === 'I0.4');
    expect(forcedInput?.force).toBe('FORCE_1');
  });

  it('filters entries by query, active state, used status, and pins prioritized bits first', () => {
    const program = PLC_TEMPLATES[0].program;
    const engine = new PLCEngine(8, 8);
    engine.start();
    engine.scan(program, { 'I0.0': 24, 'I0.1': 24, 'I0.2': 24, 'I0.3': 0 }, 50);
    const built = buildPlcWatchEntries({
      program,
      memory: engine.snapshotMemory(),
      forces: {},
    });

    const activeOnly = filterPlcWatchEntries(built.outputs, { onlyActive: true });
    expect(activeOnly.map((e) => e.address)).toEqual(['Q0.0']);

    const usedOnly = filterPlcWatchEntries(built.internals, { onlyUsed: true });
    expect(usedOnly.every((e) => e.referencedInProgram || e.value)).toBe(true);
    expect(usedOnly.some((e) => e.address === 'M0.0')).toBe(true);

    const searchAndPin = filterPlcWatchEntries(built.inputs, {
      pinnedAddresses: new Set(['I0.3']),
    });
    expect(searchAndPin[0].address).toBe('I0.3');

    const byAlias = filterPlcWatchEntries(built.inputs, { query: 'START' });
    expect(byAlias.some((e) => e.address === 'I0.0')).toBe(true);
  });

  it('diffs consecutive PLC memory snapshots into ordered live scan bit transitions', () => {
    const program = PLC_TEMPLATES[0].program;
    const engine = new PLCEngine(8, 8);
    engine.start();

    const prevMem = engine.snapshotMemory();
    engine.scan(program, { 'I0.0': 24, 'I0.1': 24, 'I0.2': 24, 'I0.3': 0 }, 50);
    const nextMem = engine.snapshotMemory();

    const diffs = diffPlcWatchMemory(prevMem, nextMem, 1, program.symbolTable, {});
    expect(diffs.some((d) => d.address === 'I0.0' && !d.prev && d.next && d.source === 'scan')).toBe(
      true
    );
    expect(diffs.some((d) => d.address === 'Q0.0' && !d.prev && d.next)).toBe(true);
    expect(diffs.some((d) => d.address === 'M0.0' && !d.prev && d.next)).toBe(true);
  });

  it('renders PlcWatchConsole inside LadderEditor showing Inputs, Outputs, Internal Bits, Timers, and live Scan count', () => {
    const program = PLC_TEMPLATES[0].program;
    const engine = new PLCEngine(8, 8);
    engine.start();
    engine.scan(program, { 'I0.0': 24, 'I0.1': 24, 'I0.2': 24, 'I0.3': 24 }, 500);
    const memory = engine.snapshotMemory();
    const telemetry = { ...engine.lastTelemetry };

    const html = renderToStaticMarkup(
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

    expect(html).not.toContain('data-testid="toggle-plc-watch-btn"');
    expect(html).toContain('data-testid="plc-watch-console"');
    expect(html).toContain('data-testid="plc-watch-scan-status"');
    expect(html).toContain('Scanning');
    expect(html).toContain('Scans: 1');
    expect(html).toContain('data-testid="plc-watch-col-inputs"');
    expect(html).toContain('data-testid="plc-watch-col-outputs"');
    expect(html).toContain('data-testid="plc-watch-col-internals"');
    expect(html).toContain('Inputs (I)');
    expect(html).toContain('Outputs (Q)');
    expect(html).toContain('Internal Bits (M)');
    expect(html).toContain('data-testid="plc-watch-state-I0.0"');
    expect(html).toContain('data-testid="plc-watch-state-Q0.0"');
    expect(html).toContain('data-testid="plc-watch-state-M0.0"');
    expect(html).toContain('1 ON');
    expect(html).toContain('data-testid="plc-watch-timer-T1"');
    expect(html).toContain('500 / 2000 ms');

    // Controlled watchConsoleOpen={false} hides body while keeping header bar
    const controlledClosedHtml = renderToStaticMarkup(
      React.createElement(LadderEditor, {
        program,
        memory,
        telemetry,
        warnings: [],
        forces: {},
        plcRunning: false,
        watchConsoleOpen: false,
        onToggleWatchConsole: vi.fn(),
        onChangeProgram: vi.fn(),
        onSetForce: vi.fn(),
        onLoadTemplate: vi.fn(),
      })
    );
    expect(controlledClosedHtml).toContain('data-testid="plc-watch-console"');
    expect(controlledClosedHtml).not.toContain('data-testid="plc-watch-col-inputs"');

    // Standalone collapsed header check
    const collapsedHtml = renderToStaticMarkup(
      React.createElement(PlcWatchConsole, {
        open: false,
        onToggleOpen: vi.fn(),
        program,
        memory,
        telemetry,
        forces: {},
        plcRunning: false,
        onSetForce: vi.fn(),
      })
    );
    expect(collapsedHtml).toContain('PLC Watch');
    expect(collapsedHtml).toContain('Idle');
    expect(collapsedHtml).not.toContain('data-testid="plc-watch-col-inputs"');
  });
});
