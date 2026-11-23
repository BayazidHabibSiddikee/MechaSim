import { describe, expect, it } from 'vitest';
import { PLCEngine } from '../plc/PLCEngine';
import {
  PLC_TEMPLATES,
  addParallelBranch,
  findNodeInTree,
  insertAfterNode,
  lintPLCProgram,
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
  });
});
