import { describe, expect, it } from 'vitest';
import { executePlcScanCycle, PLC_16_INPUT_PORTS, PLC_16_OUTPUT_PORTS, PLC_INPUT_PORTS } from '../engine/plcEngine';
import { compilePlcTextProgram } from '../plc/structuredTextCompiler';
import { PLCEngine } from '../plc/PLCEngine';
import { lintPLCProgram } from '../plc/editorUtils';
import { PLCProgram } from '../plc/types';

describe('shared PLC compiler and runtime', () => {
  it('compiles compact PLC text into the same rung AST used by the ladder workspace', () => {
    const compiled = compilePlcTextProgram([
      'M0 = (I0.0 OR M0) AND I0.1',
      'TON(T1, M0 AND I0.2, 0.1)',
      'CTU(C1, R_TRIG(I0.3), 2, I0.4)',
      'Q0.0 = M0 AND T1.Q',
    ].join('\n'));

    expect(compiled.diagnostics).toEqual([]);
    expect(compiled.program.rungs).toHaveLength(4);
    expect(compiled.program.rungs[0].condition).toBe('(I0.0 OR M0) AND I0.1');
    expect(compiled.program.rungs[2].root.kind).toBe('CTU');
    if (compiled.program.rungs[2].root.kind === 'CTU') {
      expect(compiled.program.rungs[2].root.resetExpression).toBe('I0.4');
    }
  });

  it('runs text programs through the same scan engine, including TON state and 24V outputs', () => {
    const program = [
      'M0 = (I0.0 OR M0) AND I0.1',
      'TON(T1, M0, 0.1)',
      'Q0.0 = M0 AND T1.Q',
    ].join('\n');

    let memory = executePlcScanCycle(program, { 'I0.0': 24, 'I0.1': 24 }, undefined, 0.05);
    expect(memory.markers.M0).toBe(true);
    expect(memory.timers.T1?.acc).toBeCloseTo(0.05);
    expect(memory.outputs['Q0.0']).toBe(false);

    memory = executePlcScanCycle(program, { 'I0.0': 0, 'I0.1': 24 }, memory, 0.05);
    expect(memory.timers.T1?.done).toBe(true);
    expect(memory.outputs['Q0.0']).toBe(true);
    expect(memory.scanCount).toBe(2);
  });

  it('keeps iterative solver passes from advancing timers, counters, edges, or scan telemetry', () => {
    const program = 'TON(T1, I0.0, 0.1)\nQ0.0 = T1.Q';
    let memory = executePlcScanCycle(program, { 'I0.0': 24 }, undefined, 0.05);
    const scanCount = memory.scanCount;
    memory = executePlcScanCycle(program, { 'I0.0': 24 }, memory, 0.05, true, false);
    expect(memory.timers.T1?.acc).toBeCloseTo(0.05);
    expect(memory.scanCount).toBe(scanCount);
    expect(memory.outputs['Q0.0']).toBe(false);
  });

  it('fails closed on malformed expressions, unsupported statements, and out-of-range I/O', () => {
    const malformed = compilePlcTextProgram('Q0.0 = I0.0 AND (I0.1');
    expect(malformed.diagnostics[0]?.code).toBe('INVALID_EXPRESSION');

    const concatenated = compilePlcTextProgram('Q0.0 = I0.0ANDI0.1');
    expect(concatenated.diagnostics[0]?.code).toBe('INVALID_EXPRESSION');

    const symbolic = compilePlcTextProgram('Q0.0 = I0.0&I0.1');
    expect(symbolic.diagnostics).toEqual([]);

    const unsupported = compilePlcTextProgram('PWM(Q0.0, 1000)');
    expect(unsupported.diagnostics[0]?.code).toBe('UNSUPPORTED_STATEMENT');

    const outOfRange = compilePlcTextProgram('Q0.0 = I1.0', {
      inputPorts: PLC_INPUT_PORTS,
    });
    expect(outOfRange.diagnostics[0]?.code).toBe('IO_OUT_OF_RANGE');

    const stopped = executePlcScanCycle('Q0.0 = I0.0\nUNSUPPORTED()', { 'I0.0': 24 }, undefined, 0.05);
    expect(stopped.outputs['Q0.0']).toBe(false);
    expect(stopped.errors?.length).toBeGreaterThan(0);
  });

  it('preserves 16I/16O program addresses and cold power-loss semantics', () => {
    const compiled = compilePlcTextProgram('Q1.7 = I1.7', {
      inputPorts: PLC_16_INPUT_PORTS,
      outputPorts: PLC_16_OUTPUT_PORTS,
    });
    expect(compiled.diagnostics).toEqual([]);

    let memory = executePlcScanCycle(
      'SET(M1.7, I1.7)\nQ1.7 = M1.7',
      { 'I1.7': 24 },
      undefined,
      0.05,
      true,
      true,
      PLC_16_INPUT_PORTS,
      PLC_16_OUTPUT_PORTS
    );
    expect(memory.outputs['Q1.7']).toBe(true);
    const scanCount = memory.scanCount;

    memory = executePlcScanCycle(
      'SET(M1.7, I1.7)\nQ1.7 = M1.7',
      {},
      memory,
      0.05,
      false,
      true,
      PLC_16_INPUT_PORTS,
      PLC_16_OUTPUT_PORTS
    );
    expect(memory.outputs['Q1.7']).toBe(false);
    expect(memory.markers['M1.7']).toBe(false);
    expect(memory.scanCount).toBe(scanCount);
  });

  it('sanitizes non-finite persisted timer and counter state before scanning', () => {
    const corrupted = executePlcScanCycle('# empty program', {}, undefined, 0);
    corrupted.timers.T1 = { acc: Number.POSITIVE_INFINITY, done: true, preset: Number.POSITIVE_INFINITY };
    corrupted.counters.C1 = {
      acc: Number.POSITIVE_INFINITY,
      done: true,
      preset: Number.POSITIVE_INFINITY,
      prevClk: false,
    };

    const recovered = executePlcScanCycle(
      'TON(T1, I0.0, 0.1)\nCTU(C1, I0.1, 2)',
      { 'I0.0': 24, 'I0.1': 0 },
      corrupted,
      0.01
    );

    expect(recovered.timers.T1?.acc).toBeCloseTo(0.01);
    expect(recovered.timers.T1?.done).toBe(false);
    expect(recovered.counters.C1?.acc).toBe(0);
    expect(recovered.counters.C1?.done).toBe(false);
    expect(Number.isFinite(recovered.timers.T1?.acc)).toBe(true);
    expect(Number.isFinite(recovered.counters.C1?.acc)).toBe(true);
  });

  it('migrates lowercase legacy timer and counter state keys without losing progress', () => {
    const legacy = executePlcScanCycle('# empty program', {}, undefined, 0);
    legacy.timers.t1 = { acc: 0.05, done: false, preset: 0.1 };
    legacy.counters.c1 = { acc: 4, done: false, preset: 10, prevClk: true };

    const resumed = executePlcScanCycle(
      'TON(T1, I0.0, 0.1)\nCTU(C1, I0.1, 10)',
      { 'I0.0': 24, 'I0.1': 24 },
      legacy,
      0.01
    );

    expect(resumed.timers.T1?.acc).toBeCloseTo(0.06);
    expect(resumed.counters.C1?.acc).toBe(4);
    expect(resumed.counters.C1?.done).toBe(false);
    expect(resumed.timers).not.toHaveProperty('t1');
    expect(resumed.counters).not.toHaveProperty('c1');
  });

  it('does not energize out-of-range I/O even when a caller supplies extra voltage channels', () => {
    const plc = new PLCEngine(8, 8);
    plc.start();
    const program: PLCProgram = {
      rungs: [{
        id: 'invalid-address',
        root: {
          id: 'series',
          kind: 'SERIES',
          children: [
            { id: 'invalid-input', kind: 'NO', address: 'I1.0' },
            { id: 'invalid-output', kind: 'COIL', address: 'Q1.0' },
          ],
        },
      }],
    };

    const outputs = plc.scan(program, { 'I1.0': 24 }, 50);
    expect(outputs['Q0.0']).toBe(0);
    expect(outputs['Q1.0']).toBeUndefined();
    expect(plc.memory.I['I1.0']).toBeUndefined();
    expect(plc.memory.Q['Q1.0']).toBeUndefined();
  });

  it('keeps standalone ladder scans on the same input thresholds and timer semantics', () => {
    const plc = new PLCEngine(8, 8);
    plc.start();
    const program: PLCProgram = {
      rungs: [{
        id: 'r1',
        root: {
          id: 's1',
          kind: 'SERIES',
          children: [
            { id: 'input', kind: 'NO', address: 'I0.0' },
            { id: 'timer', kind: 'TON', address: 'T1', presetMs: 100 },
            { id: 'coil', kind: 'COIL', address: 'Q0.0' },
          ],
        },
      }],
    };

    plc.scan(program, { 'I0.0': 15 }, 50);
    expect(plc.memory.T.T1.elapsedMs).toBe(50);
    plc.scan(program, { 'I0.0': 10 }, 50);
    expect(plc.memory.T.T1.elapsedMs).toBe(100);
    expect(plc.memory.Q['Q0.0']).toBe(true);
  });

  it('does not mutate TOF or CTU state during intermediate electrical solver passes', () => {
    const plc = new PLCEngine(8, 8);
    plc.start();
    const program: PLCProgram = {
      rungs: [
        {
          id: 'off-delay',
          root: {
            id: 'tof-series',
            kind: 'SERIES',
            children: [
              { id: 'tof-input', kind: 'NO', address: 'I0.0' },
              { id: 'tof', kind: 'TOF', address: 'T1', presetMs: 100 },
              { id: 'tof-output', kind: 'COIL', address: 'Q0.0' },
            ],
          },
        },
        {
          id: 'counter-reset',
          root: { id: 'counter', kind: 'CTU', address: 'C1', preset: 1, resetExpression: 'I0.1' },
        },
      ],
    };

    plc.scan(program, { 'I0.0': 24, 'I0.1': 0 }, 50);
    plc.scan(program, { 'I0.0': 0, 'I0.1': 0 }, 50);
    expect(plc.memory.T.T1.elapsedMs).toBe(50);
    expect(plc.memory.C.C1.count).toBe(1);

    plc.scan(program, { 'I0.0': 24, 'I0.1': 24 }, 50, false);
    expect(plc.memory.T.T1.elapsedMs).toBe(50);
    expect(plc.memory.C.C1.count).toBe(1);
    expect(plc.memory.C.C1.q).toBe(true);
    expect(plc.memory.Q['Q0.0']).toBe(true);

    plc.scan(program, { 'I0.0': 24, 'I0.1': 24 }, 50, true);
    expect(plc.memory.T.T1.elapsedMs).toBe(0);
    expect(plc.memory.C.C1.count).toBe(0);
    expect(plc.memory.C.C1.q).toBe(false);
  });

});


describe('PLC timer and counter boundary semantics', () => {
  it('TON completes exactly at its preset, resets immediately on loss of power, and starts a fresh interval', () => {
    const plc = new PLCEngine(8, 8);
    plc.start();
    const program: PLCProgram = {
      rungs: [{
        id: 'ton-boundary',
        root: { id: 'ton', kind: 'TON', address: 'T1', presetMs: 100 },
      }],
    };

    plc.scan(program, { 'I0.0': 24 }, 99);
    // The rung is unconditional, so TON receives power for this scan.
    expect(plc.memory.T.T1.elapsedMs).toBe(99);
    expect(plc.memory.T.T1.q).toBe(false);

    plc.scan(program, {}, 1);
    expect(plc.memory.T.T1.elapsedMs).toBe(100);
    expect(plc.memory.T.T1.q).toBe(true);

    const unpowered: PLCProgram = {
      rungs: [{
        id: 'ton-boundary',
        root: { id: 'ton', kind: 'TON', address: 'T1', presetMs: 100 },
        condition: 'I0.0',
      }],
    };
    plc.scan(unpowered, { 'I0.0': 0 }, 10);
    expect(plc.memory.T.T1.elapsedMs).toBe(0);
    expect(plc.memory.T.T1.q).toBe(false);

    plc.scan(unpowered, { 'I0.0': 24 }, 40);
    expect(plc.memory.T.T1.elapsedMs).toBe(40);
    expect(plc.memory.T.T1.q).toBe(false);
  });

  it('TON preserves elapsed time when its preset changes and recomputes done immediately', () => {
    const plc = new PLCEngine(8, 8);
    plc.start();
    const makeProgram = (presetMs: number): PLCProgram => ({
      rungs: [{
        id: 'ton-dynamic-preset',
        condition: 'I0.0',
        root: { id: 'ton', kind: 'TON', address: 'T1', presetMs },
      }],
    });

    plc.scan(makeProgram(100), { 'I0.0': 24 }, 50);
    expect(plc.memory.T.T1).toEqual({ elapsedMs: 50, presetMs: 100, q: false });

    plc.scan(makeProgram(200), { 'I0.0': 24 }, 50);
    expect(plc.memory.T.T1).toEqual({ elapsedMs: 100, presetMs: 200, q: false });

    // Shortening PT below ET makes Q true without adding another scan interval.
    plc.scan(makeProgram(100), { 'I0.0': 24 }, 0);
    expect(plc.memory.T.T1).toEqual({ elapsedMs: 100, presetMs: 100, q: true });
  });

  it('TON enforces its minimum preset and bounds invalid or excessive scan deltas', () => {
    const plc = new PLCEngine(8, 8);
    plc.start();
    const program: PLCProgram = {
      rungs: [{
        id: 'ton-minimum',
        root: { id: 'ton', kind: 'TON', address: 'T1', presetMs: 0 },
      }],
    };

    plc.scan(program, {}, Number.NaN);
    expect(plc.memory.T.T1.presetMs).toBe(10);
    expect(plc.memory.T.T1.elapsedMs).toBe(0);
    expect(plc.memory.T.T1.q).toBe(false);

    plc.scan(program, {}, 5000);
    expect(plc.memory.T.T1.elapsedMs).toBe(10);
    expect(plc.memory.T.T1.q).toBe(true);
  });

  it('bounds extremely large timer presets before they can overflow elapsed-time arithmetic', () => {
    const plc = new PLCEngine(8, 8);
    plc.start();
    const program: PLCProgram = {
      rungs: [{
        id: 'ton-large-preset',
        root: { id: 'ton', kind: 'TON', address: 'T1', presetMs: Number.MAX_VALUE },
      }],
    };

    plc.scan(program, {}, 1000);
    expect(plc.memory.T.T1.presetMs).toBe(Number.MAX_SAFE_INTEGER);
    expect(plc.memory.T.T1.elapsedMs).toBe(1000);
    expect(plc.memory.T.T1.q).toBe(false);

    const compiled = compilePlcTextProgram('TON(T2, TRUE, 1e308)');
    expect(compiled.diagnostics).toEqual([]);
    expect(compiled.program.rungs[0]?.root.kind).toBe('TON');
    if (compiled.program.rungs[0]?.root.kind === 'TON') {
      expect(compiled.program.rungs[0].root.presetMs).toBe(Number.MAX_SAFE_INTEGER);
    }
  });

  it('TOF holds its output for the exact off-delay interval and resets the interval on re-energization', () => {
    const plc = new PLCEngine(8, 8);
    plc.start();
    const program: PLCProgram = {
      rungs: [{
        id: 'tof-boundary',
        condition: 'I0.0',
        root: { id: 'tof', kind: 'TOF', address: 'T1', presetMs: 100 },
      }],
    };

    plc.scan(program, { 'I0.0': 24 }, 10);
    expect(plc.memory.T.T1.q).toBe(true);
    expect(plc.memory.T.T1.elapsedMs).toBe(0);

    plc.scan(program, { 'I0.0': 0 }, 99);
    expect(plc.memory.T.T1.q).toBe(true);
    expect(plc.memory.T.T1.elapsedMs).toBe(99);

    plc.scan(program, { 'I0.0': 0 }, 1);
    expect(plc.memory.T.T1.q).toBe(false);
    expect(plc.memory.T.T1.elapsedMs).toBe(100);

    plc.scan(program, { 'I0.0': 24 }, 10);
    expect(plc.memory.T.T1.q).toBe(true);
    expect(plc.memory.T.T1.elapsedMs).toBe(0);

    plc.scan(program, { 'I0.0': 0 }, 40);
    expect(plc.memory.T.T1.q).toBe(true);
    expect(plc.memory.T.T1.elapsedMs).toBe(40);
  });

  it('CTU counts one rising edge per activation and requires a low scan before counting again', () => {
    const plc = new PLCEngine(8, 8);
    plc.start();
    const program: PLCProgram = {
      rungs: [{
        id: 'ctu-edge-count',
        condition: 'I0.0',
        root: { id: 'ctu', kind: 'CTU', address: 'C1', preset: 2 },
      }],
    };

    plc.scan(program, { 'I0.0': 24 }, 10);
    expect(plc.memory.C.C1.count).toBe(1);
    expect(plc.memory.C.C1.q).toBe(false);

    plc.scan(program, { 'I0.0': 24 }, 10);
    plc.scan(program, { 'I0.0': 24 }, 10);
    expect(plc.memory.C.C1.count).toBe(1);

    plc.scan(program, { 'I0.0': 0 }, 10);
    plc.scan(program, { 'I0.0': 24 }, 10);
    expect(plc.memory.C.C1.count).toBe(2);
    expect(plc.memory.C.C1.q).toBe(true);
  });

  it('CTU reset has priority over a simultaneous count edge and requires a fresh edge afterward', () => {
    const plc = new PLCEngine(8, 8);
    plc.start();
    const program: PLCProgram = {
      rungs: [{
        id: 'ctu-reset-priority',
        condition: 'I0.0',
        root: {
          id: 'ctu',
          kind: 'CTU',
          address: 'C1',
          preset: 2,
          resetExpression: 'I0.1',
        },
      }],
    };

    plc.scan(program, { 'I0.0': 24, 'I0.1': 0 }, 10);
    expect(plc.memory.C.C1.count).toBe(1);
    plc.scan(program, { 'I0.0': 0, 'I0.1': 0 }, 10);

    // Reset and a new count edge arrive in the same committed scan.
    plc.scan(program, { 'I0.0': 24, 'I0.1': 24 }, 10);
    expect(plc.memory.C.C1.count).toBe(0);
    expect(plc.memory.C.C1.q).toBe(false);

    // Holding count input high after reset must not create another edge.
    plc.scan(program, { 'I0.0': 24, 'I0.1': 0 }, 10);
    expect(plc.memory.C.C1.count).toBe(0);

    plc.scan(program, { 'I0.0': 0, 'I0.1': 0 }, 10);
    plc.scan(program, { 'I0.0': 24, 'I0.1': 0 }, 10);
    expect(plc.memory.C.C1.count).toBe(1);
  });

  it('normalizes invalid CTU presets and prevents count overflow beyond safe integers', () => {
    const plc = new PLCEngine(8, 8);
    plc.start();
    plc.memory.C.C1 = {
      count: Number.MAX_SAFE_INTEGER,
      preset: 10,
      q: true,
      prevIn: false,
    };
    const program: PLCProgram = {
      rungs: [{
        id: 'ctu-safe-integer',
        condition: 'I0.0',
        root: { id: 'ctu', kind: 'CTU', address: 'C1', preset: Number.NaN },
      }],
    };

    plc.scan(program, { 'I0.0': 24 }, 10);
    expect(plc.memory.C.C1.preset).toBe(1);
    expect(plc.memory.C.C1.count).toBe(Number.MAX_SAFE_INTEGER);
    expect(plc.memory.C.C1.q).toBe(true);
  });

  it('keeps all timer and counter memory unchanged during intermediate solver passes', () => {
    const plc = new PLCEngine(8, 8);
    plc.start();
    const committedProgram: PLCProgram = {
      rungs: [
        { id: 'ton', condition: 'I0.0', root: { id: 'ton-node', kind: 'TON', address: 'T1', presetMs: 100 } },
        { id: 'tof', condition: 'I0.1', root: { id: 'tof-node', kind: 'TOF', address: 'T2', presetMs: 100 } },
        { id: 'ctu', condition: 'I0.2', root: { id: 'ctu-node', kind: 'CTU', address: 'C1', preset: 2, resetExpression: 'I0.3' } },
      ],
    };

    // A preview-only first pass must not even allocate timer/counter state.
    plc.scan(committedProgram, { 'I0.0': 24, 'I0.1': 24, 'I0.2': 24 }, 20, false);
    expect(plc.memory.T).toEqual({});
    expect(plc.memory.C).toEqual({});

    plc.scan(committedProgram, { 'I0.0': 24, 'I0.1': 24, 'I0.2': 24, 'I0.3': 0 }, 20);
    const committedTimers = structuredClone(plc.memory.T);
    const committedCounters = structuredClone(plc.memory.C);
    const committedEdges = { ...plc.memory.edges };

    const previewProgram: PLCProgram = {
      rungs: [
        { id: 'ton', condition: 'I0.0', root: { id: 'ton-node', kind: 'TON', address: 'T1', presetMs: 200 } },
        { id: 'tof', condition: 'I0.1', root: { id: 'tof-node', kind: 'TOF', address: 'T2', presetMs: 200 } },
        { id: 'ctu', condition: 'I0.2', root: { id: 'ctu-node', kind: 'CTU', address: 'C1', preset: 5, resetExpression: 'I0.3' } },
      ],
    };
    plc.scan(previewProgram, { 'I0.0': 0, 'I0.1': 0, 'I0.2': 0, 'I0.3': 24 }, 500, false);

    expect(plc.memory.T).toEqual(committedTimers);
    expect(plc.memory.C).toEqual(committedCounters);
    expect(plc.memory.edges).toEqual(committedEdges);
  });

  it('TOF preview reflects a shortened preset without committing timer state', () => {
    const plc = new PLCEngine(8, 8);
    plc.start();
    const initial: PLCProgram = {
      rungs: [{
        id: 'tof-preset-boundary',
        condition: 'I0.0',
        root: { id: 'tof', kind: 'TOF', address: 'T1', presetMs: 100 },
      }],
    };

    plc.scan(initial, { 'I0.0': 24 }, 10);
    plc.scan(initial, { 'I0.0': 0 }, 80);
    expect(plc.memory.T.T1).toEqual({ elapsedMs: 80, presetMs: 100, q: true });
    const committedState = { ...plc.memory.T.T1 };

    const shortenedPreset: PLCProgram = {
      rungs: [{
        id: 'tof-preset-boundary',
        condition: 'I0.0',
        root: { id: 'tof', kind: 'TOF', address: 'T1', presetMs: 60 },
      }],
    };
    plc.scan(shortenedPreset, { 'I0.0': 0 }, 500, false);

    expect(plc.lastTelemetry.nodePower.tof.out).toBe(false);
    expect(plc.memory.T.T1).toEqual(committedState);

    // The next committed scan applies the new preset to persistent state.
    plc.scan(shortenedPreset, { 'I0.0': 0 }, 0);
    expect(plc.memory.T.T1).toEqual({ elapsedMs: 60, presetMs: 60, q: false });
  });

  it('lints duplicate timer and counter instances case-insensitively', () => {
    const program: PLCProgram = {
      rungs: [
        { id: 'timer-upper', root: { id: 'timer-upper-node', kind: 'TON', address: 'T1', presetMs: 100 } },
        { id: 'timer-lower', root: { id: 'timer-lower-node', kind: 'TOF', address: ' t1 ', presetMs: 100 } },
        { id: 'counter-upper', root: { id: 'counter-upper-node', kind: 'CTU', address: 'C1', preset: 2 } },
        { id: 'counter-lower', root: { id: 'counter-lower-node', kind: 'CTU', address: 'c1', preset: 2 } },
      ],
    };

    const warnings = lintPLCProgram(program);
    expect(warnings.filter((warning) => warning.message.includes('Duplicate timer address T1'))).toHaveLength(2);
    expect(warnings.filter((warning) => warning.message.includes('Duplicate counter CTU address C1'))).toHaveLength(2);
  });

  it('commits each timer and counter address at most once in a scan', () => {
    const plc = new PLCEngine(8, 8);
    plc.start();
    const duplicateInstances: PLCProgram = {
      rungs: [
        { id: 'ton-first', condition: 'I0.0', root: { id: 'ton-first-node', kind: 'TON', address: 'T1', presetMs: 100 } },
        { id: 'ton-second', condition: 'I0.0', root: { id: 'ton-second-node', kind: 'TON', address: ' t1 ', presetMs: 100 } },
        { id: 'ctu-first', condition: 'I0.2', root: { id: 'ctu-first-node', kind: 'CTU', address: 'C1', preset: 2 } },
        { id: 'ctu-second', condition: 'I0.1', root: { id: 'ctu-second-node', kind: 'CTU', address: 'c1', preset: 2 } },
      ],
    };

    plc.scan(duplicateInstances, { 'I0.0': 24, 'I0.1': 24, 'I0.2': 0 }, 50);
    expect(plc.memory.T.T1.elapsedMs).toBe(50);
    expect(Object.keys(plc.memory.T)).toEqual(['T1']);
    // The first C1 invocation is unpowered, so the duplicate invocation later
    // in the scan cannot consume the same counter instance again.
    expect(plc.memory.C.C1.count).toBe(0);
    expect(Object.keys(plc.memory.C)).toEqual(['C1']);

    // A new scan gets a fresh commit boundary for each stateful instance.
    plc.scan(duplicateInstances, { 'I0.0': 24, 'I0.1': 24, 'I0.2': 0 }, 50);
    expect(plc.memory.T.T1.elapsedMs).toBe(100);
    expect(plc.memory.C.C1.count).toBe(0);
  });

  it('CTU updates done state when the preset changes without inventing a count edge', () => {
    const plc = new PLCEngine(8, 8);
    plc.start();
    const atTwo: PLCProgram = {
      rungs: [{
        id: 'ctu-dynamic-preset',
        condition: 'I0.0',
        root: { id: 'ctu', kind: 'CTU', address: 'C1', preset: 2 },
      }],
    };
    const atOne: PLCProgram = {
      rungs: [{
        id: 'ctu-dynamic-preset',
        condition: 'I0.0',
        root: { id: 'ctu', kind: 'CTU', address: 'C1', preset: 1 },
      }],
    };

    plc.scan(atTwo, { 'I0.0': 24 }, 10);
    expect(plc.memory.C.C1.count).toBe(1);
    expect(plc.memory.C.C1.q).toBe(false);

    plc.scan(atOne, { 'I0.0': 24 }, 10);
    expect(plc.memory.C.C1.count).toBe(1);
    expect(plc.memory.C.C1.q).toBe(true);
  });
});


describe('PLC scan validation and fail-safe behavior', () => {
  it('rejects a malformed later rung before any part of the scan can mutate state', () => {
    const plc = new PLCEngine(8, 8);
    plc.start();
    const validProgram: PLCProgram = {
      rungs: [
        {
          id: 'healthy-output',
          root: {
            id: 'healthy-series',
            kind: 'SERIES',
            children: [
              { id: 'input', kind: 'NO', address: 'I0.0' },
              { id: 'coil', kind: 'COIL', address: 'Q0.0' },
            ],
          },
        },
        { id: 'healthy-timer', root: { id: 'ton', kind: 'TON', address: 'T1', presetMs: 100 } },
      ],
    };

    plc.scan(validProgram, { 'I0.0': 24 }, 20);
    expect(plc.memory.Q['Q0.0']).toBe(true);
    expect(plc.memory.T.T1.elapsedMs).toBe(20);
    const before = plc.snapshotMemory();
    const scanCount = plc.lastTelemetry.scanCount;

    const malformedProgram: PLCProgram = {
      rungs: [
        {
          id: 'would-write-first',
          root: {
            id: 'would-write-series',
            kind: 'SERIES',
            children: [
              { id: 'new-output-contact', kind: 'NO', address: 'I0.1' },
              { id: 'new-output-coil', kind: 'COIL', address: 'Q0.1' },
            ],
          },
        },
        {
          id: 'malformed-later-rung',
          condition: 'I0.0 AND (',
          root: { id: 'bad-output', kind: 'COIL', address: 'Q0.2' },
        },
      ],
    };

    const outputs = plc.scan(malformedProgram, { 'I0.0': 0, 'I0.1': 24 }, 100);
    expect(Object.values(outputs).every((voltage) => voltage === 0)).toBe(true);
    expect(plc.memory.I).toEqual(before.I); // Validation happens before input sampling.
    expect(plc.memory.T).toEqual(before.T);
    expect(plc.memory.C).toEqual(before.C);
    expect(plc.memory.M).toEqual(before.M);
    expect(plc.memory.Q).toEqual(Object.fromEntries(Object.keys(before.Q).map((key) => [key, false])));
    expect(plc.lastTelemetry.scanCount).toBe(scanCount);
    expect(plc.lastTelemetry.error).toMatch(/Rung malformed-later-rung/);
  });

  it('rejects unavailable contacts, invalid coil targets, duplicate IDs, and unsupported instructions', () => {
    const plc = new PLCEngine(8, 8);
    plc.start();
    const invalidPrograms: PLCProgram[] = [
      { rungs: [{ id: 'bad-input', condition: 'I1.0', root: { id: 'coil-a', kind: 'COIL', address: 'Q0.0' } }] },
      { rungs: [{ id: 'bad-coil', root: { id: 'coil-b', kind: 'COIL', address: 'I0.0' } }] },
      {
        rungs: [{
          id: 'duplicate-nodes',
          root: {
            id: 'duplicate-series',
            kind: 'SERIES',
            children: [
              { id: 'same-node', kind: 'COIL', address: 'Q0.0' },
              { id: 'same-node', kind: 'COIL', address: 'Q0.1' },
            ],
          },
        }],
      },
      { rungs: [{ id: 'unknown-kind', root: { id: 'unknown', kind: 'PWM' } as unknown as PLCProgram['rungs'][number]['root'] }] },
    ];

    for (const program of invalidPrograms) {
      const outputs = plc.scan(program, { 'I0.0': 24 }, 10);
      expect(Object.values(outputs).every((voltage) => voltage === 0)).toBe(true);
      expect(plc.lastTelemetry.error).toBeTruthy();
    }
  });

  it('rejects cyclic or excessively deep ladder trees without recursion failure', () => {
    const plc = new PLCEngine(8, 8);
    plc.start();
    const cyclic = { id: 'cycle', kind: 'SERIES', children: [] as unknown[] };
    cyclic.children.push(cyclic);

    const cyclicProgram = {
      rungs: [{ id: 'cycle-rung', root: cyclic }],
    } as unknown as PLCProgram;
    const cyclicOutputs = plc.scan(cyclicProgram, {}, 10);
    expect(Object.values(cyclicOutputs).every((voltage) => voltage === 0)).toBe(true);
    expect(plc.lastTelemetry.error).toMatch(/cycle or a reused node/);

    let deepNode: unknown = { id: 'deep-leaf', kind: 'COIL', address: 'Q0.0' };
    for (let i = 0; i < 70; i += 1) {
      deepNode = { id: `deep-${i}`, kind: 'SERIES', children: [deepNode] };
    }
    const deepProgram = {
      rungs: [{ id: 'deep-rung', root: deepNode }],
    } as unknown as PLCProgram;
    const deepOutputs = plc.scan(deepProgram, {}, 10);
    expect(Object.values(deepOutputs).every((voltage) => voltage === 0)).toBe(true);
    expect(plc.lastTelemetry.error).toMatch(/64-level safety limit/);
  });

  it('rolls back partial scan state and de-energizes outputs after an unexpected runtime exception', () => {
    const plc = new PLCEngine(8, 8);
    plc.start();
    const program: PLCProgram = {
      rungs: [
        {
          id: 'output',
          root: {
            id: 'output-series',
            kind: 'SERIES',
            children: [
              { id: 'input', kind: 'NO', address: 'I0.0' },
              { id: 'coil', kind: 'COIL', address: 'Q0.0' },
            ],
          },
        },
        { id: 'timer', root: { id: 'ton', kind: 'TON', address: 'T1', presetMs: 100 } },
      ],
    };

    plc.scan(program, { 'I0.0': 24 }, 20);
    const before = plc.snapshotMemory();
    const scanCount = plc.lastTelemetry.scanCount;
    const hostileInputs = new Proxy({}, {
      get: () => { throw new Error('simulated input image failure'); },
    }) as Record<string, number>;

    const outputs = plc.scan(program, hostileInputs, 50);
    expect(Object.values(outputs).every((voltage) => voltage === 0)).toBe(true);
    expect(plc.memory.I).toEqual(before.I);
    expect(plc.memory.M).toEqual(before.M);
    expect(plc.memory.T).toEqual(before.T);
    expect(plc.memory.C).toEqual(before.C);
    expect(plc.memory.Q).toEqual(Object.fromEntries(Object.keys(before.Q).map((key) => [key, false])));
    expect(plc.lastTelemetry.scanCount).toBe(scanCount);
    expect(plc.lastTelemetry.error).toMatch(/Scan aborted: simulated input image failure/);
  });

  it('recovers cleanly on the next valid scan after a rejected program', () => {
    const plc = new PLCEngine(8, 8);
    plc.start();
    const invalid: PLCProgram = {
      rungs: [{ id: 'bad', condition: 'NOT (', root: { id: 'bad-coil', kind: 'COIL', address: 'Q0.0' } }],
    };
    plc.scan(invalid, {}, 10);
    expect(plc.lastTelemetry.error).toBeTruthy();

    const valid: PLCProgram = {
      rungs: [{
        id: 'good',
        root: {
          id: 'good-series',
          kind: 'SERIES',
          children: [
            { id: 'input', kind: 'NO', address: 'I0.0' },
            { id: 'output', kind: 'COIL', address: 'Q0.0' },
          ],
        },
      }],
    };
    expect(plc.scan(valid, { 'I0.0': 24 }, 10)['Q0.0']).toBe(24);
    expect(plc.lastTelemetry.error).toBeUndefined();
    expect(plc.lastTelemetry.scanCount).toBe(1);
  });

  it('surfaces unexpected shared-runtime scan failures through the 2D compatibility adapter', () => {
    const hostileInputs = new Proxy({}, {
      get: () => { throw new Error('compatibility input failure'); },
    }) as Record<string, number>;

    const result = executePlcScanCycle('Q0.0 = I0.0', hostileInputs, undefined, 0.01);
    expect(result.outputs['Q0.0']).toBe(false);
    expect(result.errors?.[0]).toMatch(/Scan aborted: compatibility input failure/);
    expect(result.scanCount).toBe(0);
  });

  it('rejects a non-record input image and prevents forced outputs from bypassing fail-safe shutdown', () => {
    const plc = new PLCEngine(8, 8);
    plc.start();
    plc.setForce('Q0.0', 'FORCE_1');
    const outputs = plc.scan({ rungs: [] }, null as unknown as Record<string, number>, 10);

    expect(outputs['Q0.0']).toBe(0);
    expect(plc.memory.Q['Q0.0']).toBe(false);
    expect(plc.lastTelemetry.error).toMatch(/Input voltage image must be a record/);
  });
});

describe('PLC lifecycle and hardware regression', () => {
  it('drops outputs on STOP while retaining runtime state for a later START', () => {
    const plc = new PLCEngine(8, 8);
    plc.start();
    const program: PLCProgram = {
      rungs: [
        {
          id: 'output',
          root: {
            id: 'output-series',
            kind: 'SERIES',
            children: [
              { id: 'input', kind: 'NO', address: 'I0.0' },
              { id: 'coil', kind: 'COIL', address: 'Q0.0' },
            ],
          },
        },
        { id: 'timer', root: { id: 'ton', kind: 'TON', address: 'T1', presetMs: 100 } },
      ],
    };

    const first = plc.scan(program, { 'I0.0': 24 }, 50);
    expect(first['Q0.0']).toBe(24);
    expect(plc.memory.T.T1.elapsedMs).toBe(50);
    const scansBeforeStop = plc.lastTelemetry.scanCount;

    plc.stop();
    expect(plc.running).toBe(false);
    expect(plc.memory.Q['Q0.0']).toBe(false);
    expect(plc.memory.T.T1.elapsedMs).toBe(50);

    const stopped = plc.scan(program, { 'I0.0': 24 }, 50);
    expect(stopped['Q0.0']).toBe(0);
    expect(plc.memory.T.T1.elapsedMs).toBe(50);
    expect(plc.lastTelemetry.scanCount).toBe(scansBeforeStop);

    plc.start();
    const resumed = plc.scan(program, { 'I0.0': 24 }, 50);
    expect(resumed['Q0.0']).toBe(24);
    expect(plc.memory.T.T1.elapsedMs).toBe(100);
  });

  it('RESET clears volatile program memory but leaves the controller running', () => {
    const plc = new PLCEngine(8, 8);
    plc.start();
    const program: PLCProgram = {
      rungs: [
        {
          id: 'output',
          root: {
            id: 'output-series',
            kind: 'SERIES',
            children: [
              { id: 'input', kind: 'NO', address: 'I0.0' },
              { id: 'coil', kind: 'COIL', address: 'Q0.0' },
            ],
          },
        },
        { id: 'timer', root: { id: 'ton', kind: 'TON', address: 'T1', presetMs: 100 } },
      ],
    };

    plc.scan(program, { 'I0.0': 24 }, 50);
    expect(plc.memory.Q['Q0.0']).toBe(true);
    expect(plc.memory.T.T1.elapsedMs).toBe(50);

    plc.reset();
    expect(plc.running).toBe(true);
    expect(plc.memory.I['I0.0']).toBe(false);
    expect(plc.memory.Q['Q0.0']).toBe(false);
    expect(plc.memory.T).toEqual({});
    expect(plc.memory.C).toEqual({});
    expect(plc.lastTelemetry.scanCount).toBe(0);
  });

  it('cold power loss clears forces and volatile state but preserves scan diagnostics', () => {
    const plc = new PLCEngine(8, 8);
    plc.start();
    plc.setForce('Q0.0', 'FORCE_1');
    plc.scan({ rungs: [] }, {}, 20);
    expect(plc.memory.Q['Q0.0']).toBe(true);
    expect(plc.lastTelemetry.scanCount).toBe(1);

    plc.powerDown();
    expect(plc.running).toBe(false);
    expect(plc.forces).toEqual({});
    expect(plc.memory.Q['Q0.0']).toBe(false);
    expect(plc.memory.T).toEqual({});
    expect(plc.memory.C).toEqual({});
    expect(plc.lastTelemetry.scanCount).toBe(1);

    plc.start();
    const afterRestart = plc.scan({ rungs: [] }, {}, 20);
    expect(afterRestart['Q0.0']).toBe(0);
  });

  it('does not consume an edge during an intermediate solver pass', () => {
    const plc = new PLCEngine(8, 8);
    plc.start();
    const program: PLCProgram = {
      rungs: [{
        id: 'edge-rung',
        condition: 'R_TRIG(I0.0)',
        root: { id: 'edge-coil', kind: 'COIL', address: 'Q0.0' },
      }],
    };

    expect(plc.scan(program, { 'I0.0': 0 }, 10)['Q0.0']).toBe(0);
    expect(plc.scan(program, { 'I0.0': 24 }, 10, false)['Q0.0']).toBe(24);
    expect(plc.scan(program, { 'I0.0': 24 }, 10, true)['Q0.0']).toBe(24);
    expect(plc.scan(program, { 'I0.0': 24 }, 10, true)['Q0.0']).toBe(0);
  });

  it('accepts force overrides for timer and counter done contacts', () => {
    const plc = new PLCEngine(8, 8);

    plc.setForce(' t1.q ', 'FORCE_1');
    plc.setForce('c2.q', 'FORCE_0');

    expect(plc.forces).toEqual({
      'T1.Q': 'FORCE_1',
      'C2.Q': 'FORCE_0',
    });
    expect(plc.readBit('T1.Q')).toBe(true);
    expect(plc.readBit('C2.Q')).toBe(false);
  });

  it('rejects force-table addresses outside the selected hardware and marker image', () => {
    const plc = new PLCEngine(8, 8);

    plc.setForce('I1.0', 'FORCE_1');
    plc.setForce('Q1.0', 'FORCE_1');
    plc.setForce('M2.0', 'FORCE_1');
    plc.setForce('M8', 'FORCE_1');
    plc.setForce('NOT_AN_ADDRESS', 'FORCE_1');

    // Valid marker aliases and bit addresses remain forceable.
    plc.setForce('M0', 'FORCE_1');
    plc.setForce('M1.7', 'FORCE_1');

    plc.start();
    plc.scan({ rungs: [] }, { 'I1.0': 24 }, 10);

    expect(plc.forces).toEqual({
      M0: 'FORCE_1',
      'M1.7': 'FORCE_1',
    });
    expect(plc.memory.M).not.toHaveProperty('M2.0');
    expect(plc.memory.M).not.toHaveProperty('M8');
  });

  it('drives the upper bank correctly on a 16I/16O controller', () => {
    const plc = new PLCEngine(16, 16);
    plc.start();
    const program: PLCProgram = {
      rungs: [{
        id: 'upper-bank',
        root: {
          id: 'upper-bank-series',
          kind: 'SERIES',
          children: [
            { id: 'input', kind: 'NO', address: 'I1.7' },
            { id: 'coil', kind: 'COIL', address: 'Q1.7' },
          ],
        },
      }],
    };

    const outputs = plc.scan(program, { 'I1.7': 24 }, 10);
    expect(outputs['Q1.7']).toBe(24);
    expect(plc.memory.I['I1.7']).toBe(true);
    expect(plc.memory.Q['Q1.7']).toBe(true);
  });
});


describe('PLC bit-write arbitration', () => {
  it('commits the last executed COIL write in deterministic rung order', () => {
    const plc = new PLCEngine(8, 8);
    plc.start();
    const firstThenSecond: PLCProgram = {
      rungs: [
        { id: 'first-writer', condition: 'I0.0', root: { id: 'first-coil', kind: 'COIL', address: 'Q0.0' } },
        { id: 'second-writer', condition: 'I0.1', root: { id: 'second-coil', kind: 'COIL', address: 'Q0.0' } },
      ],
    };

    // The first rung writes TRUE; the later, unpowered coil still writes FALSE.
    expect(plc.scan(firstThenSecond, { 'I0.0': 24, 'I0.1': 0 }, 10)['Q0.0']).toBe(0);

    const secondThenFirst: PLCProgram = {
      rungs: [...firstThenSecond.rungs].reverse(),
    };
    // Reversing the rung order reverses the winner; the result is never timing-dependent.
    expect(plc.scan(secondThenFirst, { 'I0.0': 24, 'I0.1': 0 }, 10)['Q0.0']).toBe(24);
  });

  it('makes earlier staged output writes visible to later rungs in the same scan', () => {
    const plc = new PLCEngine(8, 8);
    plc.start();
    const program: PLCProgram = {
      rungs: [
        { id: 'write-q0', condition: 'I0.0', root: { id: 'coil-q0', kind: 'COIL', address: 'Q0.0' } },
        { id: 'read-q0-write-q1', condition: 'Q0.0', root: { id: 'coil-q1', kind: 'COIL', address: 'Q0.1' } },
      ],
    };

    const outputs = plc.scan(program, { 'I0.0': 24 }, 10);
    expect(outputs['Q0.0']).toBe(24);
    expect(outputs['Q0.1']).toBe(24);
  });

  it('applies SET and RESET in program order, with output forces taking final precedence', () => {
    const plc = new PLCEngine(8, 8);
    plc.start();
    const setThenReset: PLCProgram = {
      rungs: [
        { id: 'set-q0', condition: 'I0.0', root: { id: 'set-node', kind: 'SET', address: 'Q0.0' } },
        { id: 'reset-q0', condition: 'I0.1', root: { id: 'reset-node', kind: 'RESET', address: 'Q0.0' } },
      ],
    };

    expect(plc.scan(setThenReset, { 'I0.0': 24, 'I0.1': 24 }, 10)['Q0.0']).toBe(0);

    const resetThenSet: PLCProgram = { rungs: [...setThenReset.rungs].reverse() };
    expect(plc.scan(resetThenSet, { 'I0.0': 24, 'I0.1': 24 }, 10)['Q0.0']).toBe(24);

    plc.setForce('Q0.0', 'FORCE_0');
    expect(plc.scan(setThenReset, { 'I0.0': 24, 'I0.1': 24 }, 10)['Q0.0']).toBe(0);
    expect(plc.memory.Q['Q0.0']).toBe(false);

    plc.setForce('Q0.0', 'AUTO');
    expect(plc.scan(resetThenSet, { 'I0.0': 24, 'I0.1': 24 }, 10)['Q0.0']).toBe(24);
  });

  it('does not commit SET/RESET state during intermediate solver passes', () => {
    const plc = new PLCEngine(8, 8);
    plc.start();
    const program: PLCProgram = {
      rungs: [
        { id: 'set-q0', condition: 'I0.0', root: { id: 'set-node', kind: 'SET', address: 'Q0.0' } },
      ],
    };

    expect(plc.scan(program, { 'I0.0': 24 }, 10, false)['Q0.0']).toBe(0);
    expect(plc.memory.Q['Q0.0']).toBe(false);
    expect(plc.scan(program, { 'I0.0': 24 }, 10, true)['Q0.0']).toBe(24);
    expect(plc.memory.Q['Q0.0']).toBe(true);
  });
});
