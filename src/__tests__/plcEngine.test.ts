import { describe, expect, it } from 'vitest';
import { PLCEngine } from '../plc/PLCEngine';
import {
  PLC_TEMPLATES,
  addParallelBranch,
  findNodeInTree,
  insertAfterNode,
  insertBeforeNode,
  lintPLCProgram,
  moveRung,
  removeNodeFromTree,
  updateNodeInTree,
} from '../plc/editorUtils';
import { PLCProgram } from '../plc/types';
import {
  buildAutoAssignIoPatches,
  buildSyncTagsToSymbolTable,
  detectIoAddressConflicts,
  extractPhysicalIoDevices,
  extractProgramAddressUsage,
  resolveEffectivePlcInputs,
  resolvePlcOutputPatches,
} from '../plc/ioMapping';
import {
  PlcTimingSample,
  analyzeTimingSequence,
  buildTimingTracks,
  capturePlcTimingSample,
  extractTimingTransitions,
} from '../plc/timingDiagram';
import { CircuitComponent, SimulationSnapshot } from '../types/circuit';

describe('IEC 61131-3 PLCEngine & Ladder Logic Suite', () => {
  it('enforces IEC 61131-2 input voltage hysteresis (5V..15V deadband)', () => {
    const plc = new PLCEngine();
    plc.start();
    const prog: PLCProgram = {
      name: 'Hysteresis Test',
      symbolTable: {},
      rungs: [
        {
          id: 'r1',
          comment: 'Direct I0.0 -> Q0.0',
          root: {
            id: 's1',
            kind: 'SERIES',
            children: [
              { id: 'c1', kind: 'NO', address: 'I0.0' },
              { id: 'q1', kind: 'COIL', address: 'Q0.0' },
            ],
          },
        },
      ],
    };

    // 10V starts in deadband -> remains LOW (0V)
    expect(plc.scan(prog, { 'I0.0': 10 }, 10)['Q0.0']).toBe(0);
    // 16V exceeds 15V threshold -> transitions HIGH (24V)
    expect(plc.scan(prog, { 'I0.0': 16 }, 10)['Q0.0']).toBe(24);
    // Drop back to 10V -> holds previous HIGH state in deadband
    expect(plc.scan(prog, { 'I0.0': 10 }, 10)['Q0.0']).toBe(24);
    // Drop to 4V (<= 5V) -> transitions LOW (0V)
    expect(plc.scan(prog, { 'I0.0': 4 }, 10)['Q0.0']).toBe(0);
  });

  it('evaluates SERIES without short-circuiting so downstream COILs drop and TONs reset', () => {
    const plc = new PLCEngine();
    plc.start();
    const prog: PLCProgram = {
      name: 'Non-Short-Circuit SERIES',
      symbolTable: {},
      rungs: [
        {
          id: 'r1',
          comment: 'I0.0 -> TON(500ms) -> Q0.0',
          root: {
            id: 's1',
            kind: 'SERIES',
            children: [
              { id: 'n1', kind: 'NO', address: 'I0.0' },
              { id: 't1', kind: 'TON', address: 'T1', presetMs: 500 },
              { id: 'q1', kind: 'COIL', address: 'Q0.0' },
            ],
          },
        },
      ],
    };

    // Energize for 500ms -> TON completes and Q0.0 energizes
    for (let i = 0; i < 5; i++) {
      plc.scan(prog, { 'I0.0': 24 }, 100);
    }
    expect(plc.memory.T['T1'].q).toBe(true);
    expect(plc.memory.T['T1'].elapsedMs).toBe(500);
    expect(plc.memory.Q['Q0.0']).toBe(true);

    // Drop upstream contact I0.0 -> TON must immediately reset and Q0.0 must drop to 0V
    const out = plc.scan(prog, { 'I0.0': 0 }, 100);
    expect(plc.memory.T['T1'].elapsedMs).toBe(0);
    expect(plc.memory.T['T1'].q).toBe(false);
    expect(out['Q0.0']).toBe(0);
  });

  it('evaluates PARALLEL branches without short-circuiting so secondary branch side-effects run', () => {
    const plc = new PLCEngine();
    plc.start();
    const prog: PLCProgram = {
      name: 'Non-Short-Circuit PARALLEL',
      symbolTable: {},
      rungs: [
        {
          id: 'r1',
          comment: 'Parallel branches with timer on second branch',
          root: {
            id: 's1',
            kind: 'SERIES',
            children: [
              {
                id: 'p1',
                kind: 'PARALLEL',
                branches: [
                  { id: 'b1', kind: 'NO', address: 'I0.0' },
                  {
                    id: 'b2',
                    kind: 'SERIES',
                    children: [
                      { id: 'b2_in', kind: 'NO', address: 'I0.1' },
                      { id: 'b2_ton', kind: 'TON', address: 'T2', presetMs: 200 },
                    ],
                  },
                ],
              },
              { id: 'q1', kind: 'COIL', address: 'Q0.0' },
            ],
          },
        },
      ],
    };

    // Branch 1 is TRUE immediately, but Branch 2 must still accumulate T2
    plc.scan(prog, { 'I0.0': 24, 'I0.1': 24 }, 100);
    plc.scan(prog, { 'I0.0': 24, 'I0.1': 24 }, 100);
    expect(plc.memory.Q['Q0.0']).toBe(true);
    expect(plc.memory.T['T2'].elapsedMs).toBe(200);
    expect(plc.memory.T['T2'].q).toBe(true);
  });

  it('handles CTU rising-edge counting, preset completion, and CTU_RESET', () => {
    const plc = new PLCEngine();
    plc.start();
    const batchProg = PLC_TEMPLATES.find((t) => t.id === 'batch_counter')!.program;

    // 3 rising pulses on I0.3 (CYL_a1)
    for (let pulse = 1; pulse <= 3; pulse++) {
      // Hold HIGH across two scans — should only increment once per rising edge
      plc.scan(batchProg, { 'I0.0': 0, 'I0.1': 0, 'I0.3': 24 }, 10);
      plc.scan(batchProg, { 'I0.0': 0, 'I0.1': 0, 'I0.3': 24 }, 10);
      expect(plc.memory.C['C1'].count).toBe(pulse);
      expect(plc.memory.Q['Q0.1']).toBe(pulse >= 3);
      // Release LOW
      plc.scan(batchProg, { 'I0.0': 0, 'I0.1': 0, 'I0.3': 0 }, 10);
    }

    // Trigger reset pushbutton I0.1
    plc.scan(batchProg, { 'I0.0': 0, 'I0.1': 24, 'I0.3': 0 }, 10);
    expect(plc.memory.C['C1'].count).toBe(0);
    expect(plc.memory.C['C1'].q).toBe(false);
  });

  it('drops all physical outputs to 0V in fail-safe STOP mode and honors I/O Forces in RUN mode', () => {
    const plc = new PLCEngine();
    plc.start();
    const prog: PLCProgram = {
      name: 'Force & Stop Test',
      symbolTable: {},
      rungs: [
        {
          id: 'r1',
          comment: 'Simple latch',
          root: {
            id: 's1',
            kind: 'SERIES',
            children: [
              { id: 'c1', kind: 'NO', address: 'I0.0' },
              { id: 'q1', kind: 'COIL', address: 'Q0.0' },
            ],
          },
        },
      ],
    };

    // Force I0.0 HIGH even though physical voltage is 0V
    plc.setForce('I0.0', 'FORCE_1');
    expect(plc.scan(prog, { 'I0.0': 0 }, 10)['Q0.0']).toBe(24);

    // Stop PLC -> fail-safe must drop Q0.0 to 0V immediately
    plc.stop();
    const stoppedOut = plc.scan(prog, { 'I0.0': 24 }, 10);
    expect(stoppedOut['Q0.0']).toBe(0);
    expect(plc.memory.Q['Q0.0']).toBe(false);
  });

  it('lints double-coil conflicts and invalid writes to physical inputs I0.x, while allowing SET/RESET pairs', () => {
    const badProgram: PLCProgram = {
      name: 'Lint Check',
      symbolTable: {},
      rungs: [
        {
          id: 'r1',
          comment: 'First coil write to Q0.0',
          root: {
            id: 's1',
            kind: 'SERIES',
            children: [
              { id: 'c1', kind: 'NO', address: 'I0.0' },
              { id: 'q1', kind: 'COIL', address: 'Q0.0' },
            ],
          },
        },
        {
          id: 'r2',
          comment: 'Duplicate coil write to Q0.0 + illegal write to I0.2',
          root: {
            id: 's2',
            kind: 'SERIES',
            children: [
              { id: 'c2', kind: 'NO', address: 'I0.1' },
              { id: 'q2', kind: 'COIL', address: 'Q0.0' },
              { id: 'bad_in', kind: 'SET', address: 'I0.2' },
            ],
          },
        },
        {
          id: 'r3',
          comment: 'Valid SET/RESET pair on Q0.1',
          root: {
            id: 's3',
            kind: 'SERIES',
            children: [
              { id: 'set_q1', kind: 'SET', address: 'Q0.1' },
              { id: 'rst_q1', kind: 'RESET', address: 'Q0.1' },
            ],
          },
        },
      ],
    };

    const warnings = lintPLCProgram(badProgram);
    const doubleCoilWarnings = warnings.filter((w) => w.message.includes('Double-coil conflict on Q0.0'));
    const inputWriteErrors = warnings.filter((w) => w.severity === 'error' && w.message.includes('I0.2'));
    const q1Warnings = warnings.filter((w) => w.message.includes('Q0.1'));

    expect(doubleCoilWarnings).toHaveLength(2);
    expect(inputWriteErrors).toHaveLength(1);
    expect(q1Warnings).toHaveLength(0);
  });

  it('executes closed-loop electro-pneumatic cycle (A+ -> 2s Dwell -> A-) without solenoid deadlock', () => {
    const plc = new PLCEngine();
    plc.start();
    const dwellProg = PLC_TEMPLATES.find((t) => t.id === 'extend_dwell_retract')!.program;

    // Physical plant state: double-acting cylinder stroke 0..100mm driven by bistable 5/2 valve
    let strokeMm = 0;
    let valveDir = 0; // +1 = extend (Y1), -1 = retract (Y2)
    let reachedFullExtension = false;
    let retractedAfterDwell = false;

    for (let tick = 0; tick < 400; tick++) {
      const startPressed = tick < 5 ? 24 : 0; // Momentary 50ms Start pushbutton
      const eStopHealthy = 24; // NC E-Stop closed = 24V
      const a0 = strokeMm <= 2 ? 24 : 0;
      const a1 = strokeMm >= 98 ? 24 : 0;

      const out = plc.scan(
        dwellProg,
        { 'I0.0': startPressed, 'I0.1': eStopHealthy, 'I0.2': a0, 'I0.3': a1 },
        10
      );

      const y1 = out['Q0.0'] >= 15;
      const y2 = out['Q0.1'] >= 15;

      // Safety invariant: opposing solenoids Y1 and Y2 must never deadlock simultaneously
      expect(y1 && y2).toBe(false);

      if (y1) valveDir = 1;
      else if (y2) valveDir = -1;

      if (valveDir === 1) strokeMm = Math.min(100, strokeMm + 2); // 0.5s full extend
      else if (valveDir === -1) strokeMm = Math.max(0, strokeMm - 2); // 0.5s full retract

      if (strokeMm >= 98) reachedFullExtension = true;
      if (reachedFullExtension && strokeMm <= 2 && tick > 250) {
        retractedAfterDwell = true;
      }
    }

    expect(reachedFullExtension).toBe(true);
    expect(retractedAfterDwell).toBe(true);
  });

  it('performs immutable AST mutations cleanly (update, insertAfter, addParallelBranch, remove)', () => {
    const root = PLC_TEMPLATES[0].program.rungs[1].root;
    const found = findNodeInTree(root, 'n_a0');
    expect(found?.kind).toBe('NO');

    // Update contact kind NO -> NC
    const updated = updateNodeInTree(root, 'n_a0', (n) =>
      n.kind === 'NO' ? { ...n, kind: 'NC' } : n
    );
    expect(findNodeInTree(updated, 'n_a0')?.kind).toBe('NC');
    expect(findNodeInTree(root, 'n_a0')?.kind).toBe('NO'); // Original untouched

    // Insert element after n_a0
    const inserted = insertAfterNode(updated, 'n_a0', {
      id: 'n_extra',
      kind: 'NO',
      address: 'I0.4',
    });
    expect(findNodeInTree(inserted, 'n_extra')).not.toBeNull();

    // Wrap n_extra in a parallel OR branch
    const branched = addParallelBranch(inserted, 'n_extra', {
      id: 'n_or',
      kind: 'NO',
      address: 'M0.1',
    });
    expect(findNodeInTree(branched, 'n_or')).not.toBeNull();

    // Remove n_or -> collapses back cleanly
    const collapsed = removeNodeFromTree(branched, 'n_or');
    expect(collapsed).not.toBeNull();
    expect(findNodeInTree(collapsed!, 'n_or')).toBeNull();
    expect(findNodeInTree(collapsed!, 'n_extra')).not.toBeNull();

    // Insert before coil -> places contact upstream of coil in SERIES
    const withPreContact = insertBeforeNode(PLC_TEMPLATES[0].program.rungs[1].root, 'n_y1', {
      id: 'n_pre',
      kind: 'R_TRIG',
      address: 'I0.4',
    });
    expect(withPreContact.kind).toBe('SERIES');
    if (withPreContact.kind === 'SERIES') {
      const preIdx = withPreContact.children.findIndex((c) => c.id === 'n_pre');
      const coilIdx = withPreContact.children.findIndex((c) => c.id === 'n_y1');
      expect(preIdx).toBeGreaterThanOrEqual(0);
      expect(preIdx).toBeLessThan(coilIdx);
    }

    // Reorder rungs cleanly
    const reordered = moveRung(PLC_TEMPLATES[0].program.rungs, 'r_latch', 'down');
    expect(reordered[0].id).toBe('r_ext');
    expect(reordered[1].id).toBe('r_latch');
  });

  it('evaluates R_TRIG, F_TRIG, and TOF off-delay timers accurately and lints post-output / duplicate instances', () => {
    const plc = new PLCEngine();
    plc.start();
    const prog: PLCProgram = {
      name: 'Edge & TOF',
      symbolTable: {},
      rungs: [
        {
          id: 'r_edge',
          comment: 'R_TRIG latches Q0.0, F_TRIG pulses Q0.2 via TOF',
          root: {
            id: 's1',
            kind: 'SERIES',
            children: [
              { id: 'rt', kind: 'R_TRIG', address: 'I0.0' },
              { id: 's_q0', kind: 'SET', address: 'Q0.0' },
            ],
          },
        },
        {
          id: 'r_tof',
          comment: 'TOF holds Q0.1 200ms after I0.1 falls',
          root: {
            id: 's2',
            kind: 'SERIES',
            children: [
              { id: 'i1', kind: 'NO', address: 'I0.1' },
              { id: 'tof1', kind: 'TOF', address: 'T1', presetMs: 200 },
              { id: 'q1', kind: 'COIL', address: 'Q0.1' },
            ],
          },
        },
        {
          id: 'r_ft',
          comment: 'Falling edge pulse on M0.0',
          root: {
            id: 's3',
            kind: 'SERIES',
            children: [
              { id: 'ft', kind: 'F_TRIG', address: 'I0.0' },
              { id: 'm0', kind: 'COIL', address: 'M0.0' },
            ],
          },
        },
      ],
    };

    // Scan 1: I0.0 goes HIGH -> R_TRIG fires once (sets Q0.0), F_TRIG=0; I0.1 HIGH -> TOF Q0.1 ON
    plc.scan(prog, { 'I0.0': 24, 'I0.1': 24 }, 50);
    expect(plc.memory.Q['Q0.0']).toBe(true);
    expect(plc.memory.M['M0.0']).toBe(false);
    expect(plc.memory.Q['Q0.1']).toBe(true);

    // Drop both inputs: F_TRIG fires for 1 scan, TOF holds Q0.1 for 200ms
    plc.scan(prog, { 'I0.0': 0, 'I0.1': 0 }, 100);
    expect(plc.memory.M['M0.0']).toBe(true);
    expect(plc.memory.Q['Q0.1']).toBe(true); // 100ms < 200ms off-delay

    plc.scan(prog, { 'I0.0': 0, 'I0.1': 0 }, 50);
    expect(plc.memory.M['M0.0']).toBe(false); // 1-scan pulse cleared
    expect(plc.memory.Q['Q0.1']).toBe(true); // 150ms < 200ms off-delay

    plc.scan(prog, { 'I0.0': 0, 'I0.1': 0 }, 60);
    expect(plc.memory.Q['Q0.1']).toBe(false); // 210ms >= 200ms elapsed -> TOF drops Q0.1

    // Linter catches post-output contact placement and duplicate timer T1
    const lintProg: PLCProgram = {
      name: 'Bad Structure',
      symbolTable: {},
      rungs: [
        ...prog.rungs,
        {
          id: 'r_bad',
          comment: 'Contact after coil & duplicate T1',
          root: {
            id: 's_bad',
            kind: 'SERIES',
            children: [
              { id: 'c_ok', kind: 'COIL', address: 'Q0.2' },
              { id: 'c_after', kind: 'NO', address: 'I0.0' },
              { id: 'dup_t1', kind: 'TON', address: 'T1', presetMs: 500 },
            ],
          },
        },
      ],
    };
    const lintWarnings = lintPLCProgram(lintProg);
    expect(lintWarnings.some((w) => w.message.includes('placed after output instruction'))).toBe(true);
    expect(lintWarnings.some((w) => w.message.includes('Duplicate timer address T1'))).toBe(true);
  });

  it('extracts physical I/O devices, ladder cross-references, and detects address conflicts', () => {
    const comps: CircuitComponent[] = [
      {
        id: 'sw1',
        type: 'switch_push',
        name: 'Start PB',
        x: 0,
        y: 0,
        rotation: 0,
        width: 48,
        height: 32,
        properties: { actuated: true, tag: 'START PB' },
      },
      {
        id: 's1',
        type: 'inductive_sensor',
        name: 'Part Detect',
        x: 0,
        y: 60,
        rotation: 0,
        width: 64,
        height: 44,
        properties: { plc_input: 'I0.4', tag: 'B_PART', actuated: true },
      },
      {
        id: 's2',
        type: 'optical_sensor',
        name: 'Pallet Optical',
        x: 0,
        y: 120,
        rotation: 0,
        width: 64,
        height: 44,
        properties: { plc_input: 'I0.4', tag: 'B_PALLET', actuated: false },
      },
      {
        id: 'v1',
        type: 'valve_4_3',
        name: 'Main 4/3 Valve',
        x: 120,
        y: 0,
        rotation: 0,
        width: 112,
        height: 56,
        properties: { solenoid_a: 'Y1', solenoid_b: 'Y2', plc_output: 'Q0.2', plc_output_b: 'Q0.3' },
      },
    ];

    const devices = extractPhysicalIoDevices(comps);
    expect(devices.map((d) => `${d.key}:${d.effectiveAddress}`)).toEqual([
      'sw1:input:I0.0',
      's1:input:I0.4',
      's2:input:I0.4',
      'v1:extend:Q0.2',
      'v1:retract:Q0.3',
    ]);

    const conflicts = detectIoAddressConflicts(devices);
    expect(Object.keys(conflicts)).toEqual(['I0.4']);
    expect(conflicts['I0.4']).toHaveLength(2);

    const usage = extractProgramAddressUsage(PLC_TEMPLATES[0].program);
    expect(usage['I0.0']?.length).toBeGreaterThan(0);
    expect(usage['Q0.0']?.some((r) => r.kind === 'COIL')).toBe(true);
  });

  it('auto-assigns unassigned field devices to free I/O channels and syncs device tags', () => {
    const comps: CircuitComponent[] = [
      {
        id: 's_pinned',
        type: 'inductive_sensor',
        name: 'Pinned Proximity',
        x: 0,
        y: 0,
        rotation: 0,
        width: 64,
        height: 44,
        properties: { plc_input: 'I0.4', tag: 'B_PINNED' },
      },
      {
        id: 's_free',
        type: 'laser_sensor',
        name: 'Laser Height',
        x: 0,
        y: 80,
        rotation: 0,
        width: 64,
        height: 44,
        properties: { plc_input: '', tag: 'B_LASER' },
      },
      {
        id: 'lamp1',
        type: 'lamp',
        name: 'Cycle Done Lamp',
        x: 120,
        y: 0,
        rotation: 0,
        width: 40,
        height: 40,
        properties: { plc_output: '', tag: 'H_DONE' },
      },
    ];

    const devices = extractPhysicalIoDevices(comps);
    const { compPatches, nextSymbolTable, assignedCount } = buildAutoAssignIoPatches(devices, {
      'I0.4': 'CUSTOM_ALIAS',
    });

    expect(assignedCount).toBe(2);
    expect(compPatches['s_pinned']).toBeUndefined();
    expect(compPatches['s_free']?.plc_input).toBe('I0.5');
    expect(compPatches['lamp1']?.plc_output).toBe('Q0.0');
    expect(nextSymbolTable['I0.4']).toBe('CUSTOM_ALIAS'); // Preserves existing alias
    expect(nextSymbolTable['I0.5']).toBe('B_LASER');
    expect(nextSymbolTable['Q0.0']).toBe('H_DONE');

    const { nextSymbolTable: synced } = buildSyncTagsToSymbolTable(devices, {});
    expect(synced['I0.4']).toBe('B_PINNED');
  });

  it('honors explicit plc_input and plc_output mappings in runtime scan helpers while keeping legacy defaults', () => {
    const cyl: CircuitComponent = {
      id: 'cyl1',
      type: 'cylinder_double',
      name: 'Cylinder A',
      x: 300,
      y: 0,
      rotation: 0,
      width: 120,
      height: 48,
      properties: {},
    };
    const sensorA: CircuitComponent = {
      id: 'sA',
      type: 'inductive_sensor',
      name: 'Inductive A',
      x: 0,
      y: 0,
      rotation: 0,
      width: 64,
      height: 44,
      properties: { plc_input: 'I0.6', actuated: true },
    };
    const sensorB: CircuitComponent = {
      id: 'sB',
      type: 'optical_sensor',
      name: 'Optical B (Shared)',
      x: 0,
      y: 60,
      rotation: 0,
      width: 64,
      height: 44,
      properties: { plc_input: 'I0.6', actuated: false },
    };
    const valveCustom: CircuitComponent = {
      id: 'v_custom',
      type: 'valve_4_3',
      name: 'Station 2 Valve',
      x: 150,
      y: 0,
      rotation: 0,
      width: 112,
      height: 56,
      properties: { plc_output: 'Q0.4', plc_output_b: 'Q0.5', valve_pos: 0, actuated: false },
    };
    const pumpComp: CircuitComponent = {
      id: 'p1',
      type: 'gear_pump',
      name: 'Main Pump',
      x: 0,
      y: 200,
      rotation: 0,
      width: 56,
      height: 56,
      properties: { plc_output: 'Q0.6', running: false },
    };

    const snap: SimulationSnapshot = {
      time: 1,
      componentStates: {
        cyl1: {
          position: 0,
          velocity: 0,
          forceNetN: 0,
          pressureA: 0,
          pressureB: 0,
          flowRate: 0,
          portPressures: {},
        },
        sA: { flowRate: 0, portPressures: {}, actuated: true, energized: true, open: true },
        sB: { flowRate: 0, portPressures: {}, actuated: false, energized: false, open: false },
      },
      connectionStates: {},
    };

    const inputs = resolveEffectivePlcInputs([cyl, sensorA, sensorB], snap);
    // Shared pin I0.6 OR-merges sA(HIGH) and sB(LOW) -> 24V
    expect(inputs['I0.6']).toBe(24);
    // Primary cylinder home reed fallback I0.2 remains intact
    expect(inputs['I0.2']).toBe(24);
    expect(inputs['I0.3']).toBe(0);

    const patches = resolvePlcOutputPatches([valveCustom, pumpComp], {
      'Q0.4': 0,
      'Q0.5': 24,
      'Q0.6': 24,
    });
    expect(patches).toEqual([
      { compId: 'v_custom', patch: { valve_pos: -1, actuated: true } },
      { compId: 'p1', patch: { running: true } },
    ]);

    // Legacy fallback: unmapped first valve still responds to Q0.0 / Q0.1
    const legacyValve: CircuitComponent = {
      id: 'v_legacy',
      type: 'valve_5_2_bistable',
      name: 'Legacy 5/2',
      x: 0,
      y: 0,
      rotation: 0,
      width: 112,
      height: 56,
      properties: { valve_pos: 0, actuated: false },
    };
    const legacyPatches = resolvePlcOutputPatches([legacyValve], { 'Q0.0': 24, 'Q0.1': 0 });
    expect(legacyPatches).toEqual([
      { compId: 'v_legacy', patch: { valve_pos: 1, actuated: true } },
    ]);
  });

  it('captures timing waveforms comparing sensors vs active rungs and extracts clean edge transitions', () => {
    const plc = new PLCEngine();
    plc.start();
    const prog = PLC_TEMPLATES[0].program; // extend_dwell_retract
    const samples: PlcTimingSample[] = [];
    let t = 0;

    // Scan 1-2: Start PB pressed while at home a0 (I0.2=24V) -> Rung 1 latches M0.0 & Rung 2 activates Q0.0
    for (let i = 1; i <= 4; i++) {
      const startV = i <= 2 ? 24 : 0;
      const a0V = i <= 3 ? 24 : 0;
      const a1V = i === 4 ? 24 : 0;
      plc.scan(prog, { 'I0.0': startV, 'I0.1': 24, 'I0.2': a0V, 'I0.3': a1V }, 50);
      t += 50;
      samples.push(
        capturePlcTimingSample({
          scanIndex: plc.lastTelemetry.scanCount,
          timeMs: t,
          dtMs: 50,
          plcRunning: true,
          memory: plc.snapshotMemory(),
          program: prog,
          telemetry: plc.lastTelemetry,
        })
      );
    }

    const tracks = buildTimingTracks(prog, [], samples);
    const diStart = tracks.find((tr) => tr.id === 'DI:I0.0');
    const rungExt = tracks.find((tr) => tr.id === 'RUNG:r_ext');
    const doY1 = tracks.find((tr) => tr.id === 'DO:Q0.0');

    expect(diStart?.readValue(samples[0])).toBe(true);
    expect(rungExt?.readValue(samples[0])).toBe(true);
    expect(doY1?.readValue(samples[0])).toBe(true);
    // Once a0 drops on scan 4, Extend rung and Q0.0 drop cleanly
    expect(rungExt?.readValue(samples[3])).toBe(false);
    expect(doY1?.readValue(samples[3])).toBe(false);

    const edges = extractTimingTransitions(samples, tracks);
    expect(edges.some((e) => e.address === 'I0.3' && e.edge === 'rising')).toBe(true);
    expect(edges.some((e) => e.address === 'NW 2' && e.edge === 'falling')).toBe(true);

    // Nominal cycle without overlapping opposing coils/glitches reports zero faults
    const faults = analyzeTimingSequence(prog, [], samples);
    expect(faults).toHaveLength(0);
  });

  it('detects opposing coils, double-coil scan overwrites, sensor paradoxes, glitches, and sequence stalls', () => {
    const plc = new PLCEngine();
    plc.start();

    // Faulty ladder program: NW1 drives Q0.0 ON via I0.0, NW2 overwrites Q0.0 OFF when I0.4=0; NW3 drives Q0.1 ON via I0.5
    const faultyProg: PLCProgram = {
      name: 'Faulty Race Program',
      symbolTable: { 'Q0.0': 'SOL_Y1', 'Q0.1': 'SOL_Y2', 'I0.2': 'CYL_a0', 'I0.3': 'CYL_a1' },
      rungs: [
        {
          id: 'r1',
          comment: 'Set Y1 on Start',
          root: {
            id: 's1',
            kind: 'SERIES',
            children: [
              { id: 'c_start', kind: 'NO', address: 'I0.0' },
              { id: 'coil_y1_a', kind: 'COIL', address: 'Q0.0' },
            ],
          },
        },
        {
          id: 'r2',
          comment: 'Double-coil overwrite Y1',
          root: {
            id: 's2',
            kind: 'SERIES',
            children: [
              { id: 'c_perm', kind: 'NO', address: 'I0.4' },
              { id: 'coil_y1_b', kind: 'COIL', address: 'Q0.0' },
            ],
          },
        },
        {
          id: 'r3',
          comment: 'Drive Y2 simultaneously',
          root: {
            id: 's3',
            kind: 'SERIES',
            children: [
              { id: 'c_ret', kind: 'NO', address: 'I0.5' },
              { id: 'coil_y2', kind: 'COIL', address: 'Q0.1' },
            ],
          },
        },
      ],
    };

    const samples: PlcTimingSample[] = [];
    const pushScan = (inputs: Record<string, number>, timeMs: number) => {
      plc.scan(faultyProg, inputs, 50);
      samples.push(
        capturePlcTimingSample({
          scanIndex: plc.lastTelemetry.scanCount,
          timeMs,
          dtMs: 50,
          plcRunning: true,
          memory: plc.snapshotMemory(),
          program: faultyProg,
          telemetry: plc.lastTelemetry,
        })
      );
    };

    // Scan 1 (50ms): Double-coil race (I0.0=24 sets Q0.0, I0.4=0 overwrites Q0.0=0)
    pushScan({ 'I0.0': 24, 'I0.4': 0, 'I0.5': 0, 'I0.2': 24, 'I0.3': 0 }, 50);
    // Scan 2 (100ms): Single-scan glitch on Q0.0 + opposing coils Q0.0 & Q0.1 + reed sensor paradox I0.2 & I0.3
    pushScan({ 'I0.0': 24, 'I0.4': 24, 'I0.5': 24, 'I0.2': 24, 'I0.3': 24 }, 100);
    // Scan 3 (150ms): Q0.0 drops (completing 1-scan glitch), Q0.1 stays HIGH
    pushScan({ 'I0.0': 0, 'I0.4': 0, 'I0.5': 24, 'I0.2': 0, 'I0.3': 24 }, 150);
    // Scan 4 (5500ms): Long idle stall with Q0.1 still energized
    pushScan({ 'I0.0': 0, 'I0.4': 0, 'I0.5': 24, 'I0.2': 0, 'I0.3': 24 }, 5500);

    const faults = analyzeTimingSequence(faultyProg, [], samples);
    const kinds = new Set(faults.map((f) => f.kind));

    expect(kinds.has('double_coil_race')).toBe(true);
    expect(kinds.has('opposing_outputs')).toBe(true);
    expect(kinds.has('sensor_paradox')).toBe(true);
    expect(kinds.has('short_glitch')).toBe(true);
    expect(kinds.has('sequence_stall')).toBe(true);
  });

  it('treats missing input channels as 0V and uses the same inclusive 5V/15V thresholds as 2D PLC', () => {
    const plc = new PLCEngine(8, 8);
    plc.start();
    const program: PLCProgram = {
      name: 'Input boundary and disconnect',
      rungs: [{
        id: 'r1',
        root: {
          id: 's1',
          kind: 'SERIES',
          children: [
            { id: 'i0', kind: 'NO', address: 'I0.0' },
            { id: 'q0', kind: 'COIL', address: 'Q0.0' },
          ],
        },
      }],
    };

    expect(plc.scan(program, { 'I0.0': 15 }, 10)['Q0.0']).toBe(24);
    expect(plc.scan(program, { 'I0.0': 10 }, 10)['Q0.0']).toBe(24);
    expect(plc.scan(program, { 'I0.0': 5 }, 10)['Q0.0']).toBe(0);
    expect(plc.scan(program, { 'I0.0': 24 }, 10)['Q0.0']).toBe(24);
    expect(plc.scan(program, {}, 10)['Q0.0']).toBe(0);
    expect(plc.memory.I['I0.0']).toBe(false);
  });

  it('clamps negative and non-finite scan deltas without corrupting TON state', () => {
    const plc = new PLCEngine(8, 8);
    plc.start();
    const program: PLCProgram = {
      name: 'Invalid scan delta',
      rungs: [{
        id: 'r1',
        root: {
          id: 's1',
          kind: 'SERIES',
          children: [
            { id: 'i0', kind: 'NO', address: 'I0.0' },
            { id: 't1', kind: 'TON', address: 'T1', presetMs: 100 },
            { id: 'q0', kind: 'COIL', address: 'Q0.0' },
          ],
        },
      }],
    };

    plc.scan(program, { 'I0.0': 24 }, 50);
    plc.scan(program, { 'I0.0': 24 }, -500);
    expect(plc.memory.T.T1.elapsedMs).toBe(50);
    plc.scan(program, { 'I0.0': 24 }, Number.NaN);
    expect(plc.memory.T.T1.elapsedMs).toBe(50);
    plc.scan(program, { 'I0.0': 24 }, Number.POSITIVE_INFINITY);
    expect(plc.memory.T.T1.elapsedMs).toBe(50);
    plc.scan(program, { 'I0.0': 24 }, 50);
    expect(plc.memory.T.T1.elapsedMs).toBe(100);
    expect(plc.memory.Q['Q0.0']).toBe(true);
  });

  it('keeps forced marker values authoritative when ladder rungs write the same marker', () => {
    const plc = new PLCEngine(8, 8);
    plc.start();
    const program: PLCProgram = {
      name: 'Marker force override',
      rungs: [
        {
          id: 'write-marker',
          root: {
            id: 'write-series',
            kind: 'SERIES',
            children: [
              { id: 'input', kind: 'NO', address: 'I0.0' },
              { id: 'marker', kind: 'COIL', address: 'M0.0' },
            ],
          },
        },
        {
          id: 'read-marker',
          root: {
            id: 'read-series',
            kind: 'SERIES',
            children: [
              { id: 'marker-contact', kind: 'NO', address: 'M0.0' },
              { id: 'output', kind: 'COIL', address: 'Q0.0' },
            ],
          },
        },
      ],
    };

    plc.setForce('M0.0', 'FORCE_1');
    expect(plc.scan(program, { 'I0.0': 0 }, 10)['Q0.0']).toBe(24);
    expect(plc.memory.M['M0.0']).toBe(true);

    plc.setForce('M0.0', 'FORCE_0');
    expect(plc.scan(program, { 'I0.0': 24 }, 10)['Q0.0']).toBe(0);
    expect(plc.memory.M['M0.0']).toBe(false);
  });

});


describe('PLC output writer diagnostics', () => {
  it('warns when a non-retentive COIL is mixed with latched SET/RESET writers', () => {
    const program: PLCProgram = {
      rungs: [
        { id: 'coil-rung', root: { id: 'coil', kind: 'COIL', address: 'Q0.3' } },
        { id: 'set-rung', root: { id: 'set', kind: 'SET', address: ' q0.3 ' } },
        { id: 'reset-rung', root: { id: 'reset', kind: 'RESET', address: 'Q0.3' } },
        { id: 'latch-set', root: { id: 'latch-set-node', kind: 'SET', address: 'Q0.4' } },
        { id: 'latch-reset', root: { id: 'latch-reset-node', kind: 'RESET', address: 'Q0.4' } },
      ],
    };

    const warnings = lintPLCProgram(program);
    const mixed = warnings.filter((warning) => warning.message.includes('Mixed output writers on Q0.3'));

    expect(mixed).toHaveLength(3);
    expect(mixed.every((warning) => warning.severity === 'warning')).toBe(true);
    // A SET/RESET pair is a normal latch pattern; its rung order defines priority.
    expect(warnings.some((warning) => warning.message.includes('Q0.4'))).toBe(false);
  });
});
