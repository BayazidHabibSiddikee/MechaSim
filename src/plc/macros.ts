import { LadderNode, PLCProgram, PLCRung } from './types';

export type PlcMacroCategory = 'safety' | 'motor_control' | 'sequencing' | 'timing';

export interface PlcLadderMacro {
  id: string;
  name: string;
  category: PlcMacroCategory;
  badge: string;
  rungsPreview: string;
  description: string;
  symbolAliases: Record<string, string>;
  buildRungs: () => PLCRung[];
}

function makeMacroId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID().slice(0, 6)}`;
  }
  return `${prefix}_${Math.random().toString(36).slice(2, 8)}`;
}

function findFirstLeafId(node: LadderNode): string | null {
  if (node.kind === 'SERIES') {
    for (const child of node.children) {
      const hit = findFirstLeafId(child);
      if (hit) return hit;
    }
    return null;
  }
  if (node.kind === 'PARALLEL') {
    for (const branch of node.branches) {
      const hit = findFirstLeafId(branch);
      if (hit) return hit;
    }
    return null;
  }
  return node.id;
}

/**
 * Pre-built IEC 61131-3 Ladder Macros for common industrial safety, motor interlock,
 * sequencing, and timing control tasks. Each macro generates fresh IDs on every drop.
 */
export const PLC_LADDER_MACROS: PlcLadderMacro[] = [
  {
    id: 'estop_latch',
    name: 'Emergency Stop Latch',
    category: 'safety',
    badge: '2 Rungs · Safety',
    rungsPreview: '(RESET | SAFE_OK) & ESTOP_NC ─(SAFE_OK) · !SAFE_OK ─(FAULT_LAMP)',
    description:
      'Fail-safe E-Stop seal-in latch requiring manual Reset after NC E-Stop clears, plus fault indicator lamp.',
    symbolAliases: {
      'I0.1': 'ESTOP_NC',
      'I0.2': 'SAFE_RESET',
      'M0.7': 'SAFE_OK',
      'Q0.7': 'ESTOP_LAMP',
    },
    buildRungs: () => [
      {
        id: makeMacroId('mac_rung'),
        comment: 'Emergency Stop Safety Latch (Requires Reset after E-Stop)',
        root: {
          id: makeMacroId('ser'),
          kind: 'SERIES',
          children: [
            {
              id: makeMacroId('par'),
              kind: 'PARALLEL',
              branches: [
                { id: makeMacroId('no'), kind: 'NO', address: 'I0.2' },
                { id: makeMacroId('no'), kind: 'NO', address: 'M0.7' },
              ],
            },
            { id: makeMacroId('no'), kind: 'NO', address: 'I0.1' },
            { id: makeMacroId('coil'), kind: 'COIL', address: 'M0.7' },
          ],
        },
      },
      {
        id: makeMacroId('mac_rung'),
        comment: 'E-Stop Tripped Fault Beacon (Active when SAFE_OK is 0)',
        root: {
          id: makeMacroId('ser'),
          kind: 'SERIES',
          children: [
            { id: makeMacroId('nc'), kind: 'NC', address: 'M0.7' },
            { id: makeMacroId('coil'), kind: 'COIL', address: 'Q0.7' },
          ],
        },
      },
    ],
  },
  {
    id: 'motor_start_stop_interlock',
    name: 'Motor Start/Stop Interlock',
    category: 'motor_control',
    badge: '1 Rung · Motor',
    rungsPreview: '(START | MTR_FWD) & STOP_NC & OL_OK & !MTR_REV ─(MTR_FWD)',
    description:
      'Classic 3-wire self-holding motor starter with NC stop, thermal overload, and reverse-contactor interlock.',
    symbolAliases: {
      'I0.0': 'START_PB',
      'I0.1': 'STOP_NC',
      'I0.4': 'OL_RELAY',
      'Q0.0': 'MTR_FWD',
      'Q0.1': 'MTR_REV',
    },
    buildRungs: () => [
      {
        id: makeMacroId('mac_rung'),
        comment: 'Motor Start/Stop Seal-In with Overload & Reverse Interlock',
        root: {
          id: makeMacroId('ser'),
          kind: 'SERIES',
          children: [
            {
              id: makeMacroId('par'),
              kind: 'PARALLEL',
              branches: [
                { id: makeMacroId('no'), kind: 'NO', address: 'I0.0' },
                { id: makeMacroId('no'), kind: 'NO', address: 'Q0.0' },
              ],
            },
            { id: makeMacroId('no'), kind: 'NO', address: 'I0.1' },
            { id: makeMacroId('no'), kind: 'NO', address: 'I0.4' },
            { id: makeMacroId('nc'), kind: 'NC', address: 'Q0.1' },
            { id: makeMacroId('coil'), kind: 'COIL', address: 'Q0.0' },
          ],
        },
      },
    ],
  },
  {
    id: 'fwd_rev_interlock',
    name: 'Fwd / Rev Reversing Interlock',
    category: 'motor_control',
    badge: '2 Rungs · Interlock',
    rungsPreview: 'FWD & !REV ─(Q0.0) · REV & !FWD ─(Q0.1)',
    description:
      'Mutually interlocked forward and reverse motor/valve rungs preventing simultaneous opposing actuation.',
    symbolAliases: {
      'I0.0': 'FWD_PB',
      'I0.1': 'REV_PB',
      'I0.2': 'STOP_NC',
      'Q0.0': 'CMD_FWD',
      'Q0.1': 'CMD_REV',
    },
    buildRungs: () => [
      {
        id: makeMacroId('mac_rung'),
        comment: 'Forward Run Latch Interlocked Against Reverse (Q0.1)',
        root: {
          id: makeMacroId('ser'),
          kind: 'SERIES',
          children: [
            {
              id: makeMacroId('par'),
              kind: 'PARALLEL',
              branches: [
                { id: makeMacroId('no'), kind: 'NO', address: 'I0.0' },
                { id: makeMacroId('no'), kind: 'NO', address: 'Q0.0' },
              ],
            },
            { id: makeMacroId('no'), kind: 'NO', address: 'I0.2' },
            { id: makeMacroId('nc'), kind: 'NC', address: 'Q0.1' },
            { id: makeMacroId('coil'), kind: 'COIL', address: 'Q0.0' },
          ],
        },
      },
      {
        id: makeMacroId('mac_rung'),
        comment: 'Reverse Run Latch Interlocked Against Forward (Q0.0)',
        root: {
          id: makeMacroId('ser'),
          kind: 'SERIES',
          children: [
            {
              id: makeMacroId('par'),
              kind: 'PARALLEL',
              branches: [
                { id: makeMacroId('no'), kind: 'NO', address: 'I0.1' },
                { id: makeMacroId('no'), kind: 'NO', address: 'Q0.1' },
              ],
            },
            { id: makeMacroId('no'), kind: 'NO', address: 'I0.2' },
            { id: makeMacroId('nc'), kind: 'NC', address: 'Q0.0' },
            { id: makeMacroId('coil'), kind: 'COIL', address: 'Q0.1' },
          ],
        },
      },
    ],
  },
  {
    id: 'two_hand_safety_interlock',
    name: 'Two-Hand Press Interlock',
    category: 'safety',
    badge: '1 Rung · Safety',
    rungsPreview: 'LEFT_PB & RIGHT_PB & GUARD_OK ─(PRESS_SOL)',
    description:
      'Requires simultaneous dual-hand pushbuttons and closed safety guard to energize hydraulic/pneumatic press.',
    symbolAliases: {
      'I0.0': 'LEFT_PB',
      'I0.1': 'RIGHT_PB',
      'I0.2': 'GUARD_OK',
      'Q0.0': 'PRESS_SOL',
    },
    buildRungs: () => [
      {
        id: makeMacroId('mac_rung'),
        comment: 'Two-Hand Anti-Tiedown Press Safety Interlock',
        root: {
          id: makeMacroId('ser'),
          kind: 'SERIES',
          children: [
            { id: makeMacroId('no'), kind: 'NO', address: 'I0.0' },
            { id: makeMacroId('no'), kind: 'NO', address: 'I0.1' },
            { id: makeMacroId('no'), kind: 'NO', address: 'I0.2' },
            { id: makeMacroId('coil'), kind: 'COIL', address: 'Q0.0' },
          ],
        },
      },
    ],
  },
  {
    id: 'auto_dwell_timer',
    name: 'Dwell Timer Return (TON)',
    category: 'timing',
    badge: '1 Rung · Timer',
    rungsPreview: 'CYCLE_RUN & LIMIT_a1 ─[TON T1 2s]─(SOL_RET)',
    description:
      'Holds actuator at end-stroke limit a1 for 2.0 s using TON before energizing return solenoid Q0.1.',
    symbolAliases: {
      'M0.0': 'CYCLE_RUN',
      'I0.3': 'LIMIT_a1',
      T1: 'DWELL_2S',
      'Q0.1': 'SOL_RET',
    },
    buildRungs: () => [
      {
        id: makeMacroId('mac_rung'),
        comment: 'End-Stroke Dwell Timer (2.0s TON -> Retract Solenoid)',
        root: {
          id: makeMacroId('ser'),
          kind: 'SERIES',
          children: [
            { id: makeMacroId('no'), kind: 'NO', address: 'M0.0' },
            { id: makeMacroId('no'), kind: 'NO', address: 'I0.3' },
            { id: makeMacroId('ton'), kind: 'TON', address: 'T1', presetMs: 2000 },
            { id: makeMacroId('coil'), kind: 'COIL', address: 'Q0.1' },
          ],
        },
      },
    ],
  },
  {
    id: 'one_shot_set_reset',
    name: 'One-Shot Edge Set / Reset',
    category: 'sequencing',
    badge: '2 Rungs · Edge',
    rungsPreview: '|P| TRIG_IN ─(S M0.1) · RST_PB ─(R M0.1)',
    description:
      'Rising-edge (R_TRIG) pulse latches step flag M0.1 ON until an independent reset input clears it.',
    symbolAliases: {
      'I0.0': 'TRIG_IN',
      'I0.1': 'RST_PB',
      'M0.1': 'STEP_LATCH',
    },
    buildRungs: () => [
      {
        id: makeMacroId('mac_rung'),
        comment: 'Rising-Edge One-Shot Set Latch',
        root: {
          id: makeMacroId('ser'),
          kind: 'SERIES',
          children: [
            { id: makeMacroId('rtrig'), kind: 'R_TRIG', address: 'I0.0' },
            { id: makeMacroId('set'), kind: 'SET', address: 'M0.1' },
          ],
        },
      },
      {
        id: makeMacroId('mac_rung'),
        comment: 'Reset Step Latch',
        root: {
          id: makeMacroId('ser'),
          kind: 'SERIES',
          children: [
            { id: makeMacroId('no'), kind: 'NO', address: 'I0.1' },
            { id: makeMacroId('rst'), kind: 'RESET', address: 'M0.1' },
          ],
        },
      },
    ],
  },
  {
    id: 'batch_counter_reset',
    name: 'Batch Counter + Auto Reset',
    category: 'sequencing',
    badge: '2 Rungs · Counter',
    rungsPreview: 'PART_SENS ─[CTU C1 PV=5]─(BATCH_DONE) · CNT_RST ─(CR C1)',
    description:
      'Counts 5 rising part pulses via CTU C1 to signal Batch Complete, with dedicated counter reset rung.',
    symbolAliases: {
      'I0.3': 'PART_SENS',
      'I0.4': 'CNT_RST',
      C1: 'BATCH_CNT',
      'Q0.2': 'BATCH_DONE',
    },
    buildRungs: () => [
      {
        id: makeMacroId('mac_rung'),
        comment: 'Count 5 Part Pulses -> Batch Complete Output',
        root: {
          id: makeMacroId('ser'),
          kind: 'SERIES',
          children: [
            { id: makeMacroId('no'), kind: 'NO', address: 'I0.3' },
            { id: makeMacroId('ctu'), kind: 'CTU', address: 'C1', preset: 5 },
            { id: makeMacroId('coil'), kind: 'COIL', address: 'Q0.2' },
          ],
        },
      },
      {
        id: makeMacroId('mac_rung'),
        comment: 'Reset Batch Counter C1',
        root: {
          id: makeMacroId('ser'),
          kind: 'SERIES',
          children: [
            { id: makeMacroId('no'), kind: 'NO', address: 'I0.4' },
            { id: makeMacroId('cturst'), kind: 'CTU_RESET', address: 'C1' },
          ],
        },
      },
    ],
  },
];

export function getPlcLadderMacro(macroId: string): PlcLadderMacro | undefined {
  return PLC_LADDER_MACROS.find((m) => m.id === macroId);
}

export function filterPlcMacros(
  macros: ReadonlyArray<PlcLadderMacro>,
  query: string
): PlcLadderMacro[] {
  const q = query.trim().toLowerCase();
  if (!q) return [...macros];
  return macros.filter(
    (m) =>
      m.name.toLowerCase().includes(q) ||
      m.category.toLowerCase().includes(q) ||
      m.badge.toLowerCase().includes(q) ||
      m.rungsPreview.toLowerCase().includes(q) ||
      m.description.toLowerCase().includes(q)
  );
}

/**
 * Inserts a pre-built Ladder Macro's rungs into `program` immutably (before/after `targetRungId`
 * or appended to the end) and merges default symbol aliases without overwriting existing user tags.
 */
export function insertPlcMacroIntoProgram(
  program: PLCProgram,
  macroId: string,
  options?: { targetRungId?: string; position?: 'before' | 'after' }
): {
  nextProgram: PLCProgram;
  insertedRungIds: string[];
  firstInsertedNodeId: string | null;
} {
  const macro = getPlcLadderMacro(macroId);
  if (!macro) {
    return { nextProgram: program, insertedRungIds: [], firstInsertedNodeId: null };
  }

  const macroRungs = macro.buildRungs();
  const insertedRungIds = macroRungs.map((r) => r.id);
  const firstInsertedNodeId = macroRungs[0] ? findFirstLeafId(macroRungs[0].root) : null;

  const nextRungs = [...program.rungs];
  if (options?.targetRungId) {
    const targetIdx = nextRungs.findIndex((r) => r.id === options.targetRungId);
    if (targetIdx >= 0) {
      const insertAt = options.position === 'before' ? targetIdx : targetIdx + 1;
      nextRungs.splice(insertAt, 0, ...macroRungs);
    } else {
      nextRungs.push(...macroRungs);
    }
  } else {
    nextRungs.push(...macroRungs);
  }

  const nextSymbolTable: Record<string, string> = { ...(program.symbolTable ?? {}) };
  for (const [addr, alias] of Object.entries(macro.symbolAliases)) {
    if (!nextSymbolTable[addr]) {
      nextSymbolTable[addr] = alias;
    }
  }

  return {
    nextProgram: {
      ...program,
      symbolTable: nextSymbolTable,
      rungs: nextRungs,
    },
    insertedRungIds,
    firstInsertedNodeId,
  };
}
