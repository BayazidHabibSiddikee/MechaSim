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
});
