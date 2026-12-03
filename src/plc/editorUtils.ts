import { BitAddress, LadderNode, PLCProgram, PLCRung, PLCTemplate } from './types';

export interface LintWarning {
  rungId: string;
  nodeId: string;
  severity: 'warning' | 'error';
  message: string;
}

function makeShortId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID().slice(0, 6)}`;
  }
  return `${prefix}-${Math.random().toString(36).slice(2, 8)}`;
}

const OUTPUT_KINDS = new Set<LadderNode['kind']>(['COIL', 'SET', 'RESET', 'CTU_RESET']);
const VALID_BIT_ADDR_RE = /^(?:(?:I|Q|M)\d+\.\d+|(?:T|C)\d+(?:\.Q)?)$/i;
const VALID_TIMER_ADDR_RE = /^T\d+$/i;
const VALID_COUNTER_ADDR_RE = /^C\d+$/i;

export function isOutputNodeKind(kind: LadderNode['kind']): boolean {
  return OUTPUT_KINDS.has(kind);
}

/**
 * Industry-grade IEC 61131-3 Ladder Linter:
 * - Double-coil conflict detection on COIL instructions
 * - Invalid writes to physical inputs (I0.x)
 * - Post-output contact/function block placement in SERIES rungs
 * - Malformed bit / timer / counter addresses & duplicate TON/TOF or CTU instances
 */
export function lintPLCProgram(program: PLCProgram): LintWarning[] {
  const warnings: LintWarning[] = [];
  const coilWrites = new Map<BitAddress, { rungId: string; nodeId: string }[]>();
  const timerDefs = new Map<BitAddress, { rungId: string; nodeId: string }[]>();
  const counterDefs = new Map<BitAddress, { rungId: string; nodeId: string }[]>();

  const walk = (node: LadderNode, rungId: string) => {
    if (node.kind === 'COIL' || node.kind === 'SET' || node.kind === 'RESET') {
      if (node.address.startsWith('I')) {
        warnings.push({
          rungId,
          nodeId: node.id,
          severity: 'error',
          message: `Cannot write to physical input ${node.address}.`,
        });
      }
      if (!VALID_BIT_ADDR_RE.test(node.address.trim())) {
        warnings.push({
          rungId,
          nodeId: node.id,
          severity: 'error',
          message: `Invalid output address "${node.address || '(empty)'}" — use Q0.x or M0.x.`,
        });
      }
      if (node.kind === 'COIL') {
        const list = coilWrites.get(node.address) ?? [];
        list.push({ rungId, nodeId: node.id });
        coilWrites.set(node.address, list);
      }
    } else if (node.kind === 'NO' || node.kind === 'NC' || node.kind === 'R_TRIG' || node.kind === 'F_TRIG') {
      if (!VALID_BIT_ADDR_RE.test(node.address.trim())) {
        warnings.push({
          rungId,
          nodeId: node.id,
          severity: 'error',
          message: `Invalid contact address "${node.address || '(empty)'}" — use I0.x, Q0.x, M0.x, T1, or C1.`,
        });
      }
    } else if (node.kind === 'TON' || node.kind === 'TOF') {
      if (!VALID_TIMER_ADDR_RE.test(node.address.trim())) {
        warnings.push({
          rungId,
          nodeId: node.id,
          severity: 'error',
          message: `Invalid timer address "${node.address || '(empty)'}" — use T1, T2, ...`,
        });
      } else {
        const list = timerDefs.get(node.address) ?? [];
        list.push({ rungId, nodeId: node.id });
        timerDefs.set(node.address, list);
      }
    } else if (node.kind === 'CTU' || node.kind === 'CTU_RESET') {
      if (!VALID_COUNTER_ADDR_RE.test(node.address.trim())) {
        warnings.push({
          rungId,
          nodeId: node.id,
          severity: 'error',
          message: `Invalid counter address "${node.address || '(empty)'}" — use C1, C2, ...`,
        });
      } else if (node.kind === 'CTU') {
        const list = counterDefs.get(node.address) ?? [];
        list.push({ rungId, nodeId: node.id });
        counterDefs.set(node.address, list);
      }
    }

    if (node.kind === 'SERIES') {
      let seenOutput = false;
      for (const c of node.children) {
        if (seenOutput && !OUTPUT_KINDS.has(c.kind)) {
          warnings.push({
            rungId,
            nodeId: c.id,
            severity: 'warning',
            message: `${c.kind} placed after output instruction in SERIES — place contacts before coils.`,
          });
        }
        if (OUTPUT_KINDS.has(c.kind)) {
          seenOutput = true;
        }
        walk(c, rungId);
      }
    }
    if (node.kind === 'PARALLEL') node.branches.forEach((b) => walk(b, rungId));
  };

  program.rungs.forEach((r) => walk(r.root, r.id));

  for (const [address, hits] of coilWrites.entries()) {
    if (hits.length > 1) {
      hits.forEach((h) =>
        warnings.push({
          rungId: h.rungId,
          nodeId: h.nodeId,
          severity: 'warning',
          message: `Double-coil conflict on ${address}: last rung overwrites earlier rungs. Use SET/RESET or OR logic.`,
        })
      );
    }
  }

  for (const [address, hits] of timerDefs.entries()) {
    if (hits.length > 1) {
      hits.forEach((h) =>
        warnings.push({
          rungId: h.rungId,
          nodeId: h.nodeId,
          severity: 'warning',
          message: `Duplicate timer address ${address} across multiple blocks — assign distinct T1, T2, ...`,
        })
      );
    }
  }

  for (const [address, hits] of counterDefs.entries()) {
    if (hits.length > 1) {
      hits.forEach((h) =>
        warnings.push({
          rungId: h.rungId,
          nodeId: h.nodeId,
          severity: 'warning',
          message: `Duplicate counter CTU address ${address} — assign distinct C1, C2, ...`,
        })
      );
    }
  }

  return warnings;
}

/** Immutably updates a node by ID anywhere in a rung tree */
export function updateNodeInTree(
  root: LadderNode,
  targetId: string,
  updater: (node: LadderNode) => LadderNode
): LadderNode {
  if (root.id === targetId) return updater(root);
  if (root.kind === 'SERIES') {
    return { ...root, children: root.children.map((c) => updateNodeInTree(c, targetId, updater)) };
  }
  if (root.kind === 'PARALLEL') {
    return { ...root, branches: root.branches.map((b) => updateNodeInTree(b, targetId, updater)) };
  }
  return root;
}

/** Finds a node by ID anywhere in a rung tree */
export function findNodeInTree(root: LadderNode, targetId: string): LadderNode | null {
  if (root.id === targetId) return root;
  if (root.kind === 'SERIES') {
    for (const c of root.children) {
      const hit = findNodeInTree(c, targetId);
      if (hit) return hit;
    }
  }
  if (root.kind === 'PARALLEL') {
    for (const b of root.branches) {
      const hit = findNodeInTree(b, targetId);
      if (hit) return hit;
    }
  }
  return null;
}

/** Wraps an existing node in a PARALLEL OR-branch with a new contact */
export function addParallelBranch(
  root: LadderNode,
  targetId: string,
  newBranch: LadderNode
): LadderNode {
  return updateNodeInTree(root, targetId, (node) => {
    if (node.kind === 'PARALLEL') {
      return { ...node, branches: [...node.branches, newBranch] };
    }
    return {
      id: makeShortId('par'),
      kind: 'PARALLEL',
      branches: [node, newBranch],
    };
  });
}

/** Inserts a new element immediately BEFORE targetId in a SERIES chain */
export function insertBeforeNode(
  root: LadderNode,
  targetId: string,
  newNode: LadderNode
): LadderNode {
  if (root.id === targetId) {
    return { id: makeShortId('ser'), kind: 'SERIES', children: [newNode, root] };
  }
  if (root.kind === 'SERIES') {
    const nextChildren: LadderNode[] = [];
    for (const child of root.children) {
      if (child.id === targetId) {
        nextChildren.push(newNode, child);
      } else {
        nextChildren.push(insertBeforeNode(child, targetId, newNode));
      }
    }
    return { ...root, children: nextChildren };
  }
  if (root.kind === 'PARALLEL') {
    return {
      ...root,
      branches: root.branches.map((b) =>
        b.id === targetId
          ? { id: makeShortId('ser'), kind: 'SERIES', children: [newNode, b] }
          : insertBeforeNode(b, targetId, newNode)
      ),
    };
  }
  return root;
}

/** Inserts a new element immediately after targetId in a SERIES chain */
export function insertAfterNode(
  root: LadderNode,
  targetId: string,
  newNode: LadderNode
): LadderNode {
  if (root.id === targetId) {
    return { id: makeShortId('ser'), kind: 'SERIES', children: [root, newNode] };
  }
  if (root.kind === 'SERIES') {
    const nextChildren: LadderNode[] = [];
    for (const child of root.children) {
      if (child.id === targetId) {
        nextChildren.push(child, newNode);
      } else {
        nextChildren.push(insertAfterNode(child, targetId, newNode));
      }
    }
    return { ...root, children: nextChildren };
  }
  if (root.kind === 'PARALLEL') {
    return {
      ...root,
      branches: root.branches.map((b) =>
        b.id === targetId
          ? { id: makeShortId('ser'), kind: 'SERIES', children: [b, newNode] }
          : insertAfterNode(b, targetId, newNode)
      ),
    };
  }
  return root;
}

/** Moves a rung up or down in the rung list immutably */
export function moveRung(rungs: PLCRung[], rungId: string, direction: 'up' | 'down'): PLCRung[] {
  const idx = rungs.findIndex((r) => r.id === rungId);
  if (idx < 0) return rungs;
  const swapIdx = direction === 'up' ? idx - 1 : idx + 1;
  if (swapIdx < 0 || swapIdx >= rungs.length) return rungs;
  const next = [...rungs];
  const [picked] = next.splice(idx, 1);
  next.splice(swapIdx, 0, picked);
  return next;
}

/** Removes a node by ID cleanly, collapsing single-child SERIES/PARALLEL wrappers */
export function removeNodeFromTree(root: LadderNode, targetId: string): LadderNode | null {
  if (root.id === targetId) return null;
  if (root.kind === 'SERIES') {
    const remaining = root.children
      .map((c) => removeNodeFromTree(c, targetId))
      .filter((c): c is LadderNode => c !== null);
    if (remaining.length === 0) return null;
    if (remaining.length === 1) return remaining[0];
    return { ...root, children: remaining };
  }
  if (root.kind === 'PARALLEL') {
    const remaining = root.branches
      .map((b) => removeNodeFromTree(b, targetId))
      .filter((b): b is LadderNode => b !== null);
    if (remaining.length === 0) return null;
    if (remaining.length === 1) return remaining[0];
    return { ...root, branches: remaining };
  }
  return root;
}

export function createEmptyRung(index: number): PLCRung {
  return {
    id: makeShortId('rung'),
    comment: `Network ${index + 1}`,
    root: {
      id: makeShortId('ser'),
      kind: 'SERIES',
      children: [
        { id: makeShortId('no'), kind: 'NO', address: 'I0.0' },
        { id: makeShortId('coil'), kind: 'COIL', address: 'Q0.0' },
      ],
    },
  };
}

/** Ready-to-run FluidSIM Electro-Pneumatic / Electro-Hydraulic PLC Lab Templates */
export const PLC_TEMPLATES: PLCTemplate[] = [
  {
    id: 'extend_dwell_retract',
    title: 'A+ → 2s Dwell → A- Cycle',
    subtitle: 'Self-holding Run Latch + Limit Switches a0/a1 + TON 2s Dwell',
    program: {
      name: 'Electro-Pneumatic Dwell Cycle',
      symbolTable: {
        'I0.0': 'START_PB',
        'I0.1': 'ESTOP_NC',
        'I0.2': 'CYL_a0',
        'I0.3': 'CYL_a1',
        'M0.0': 'CYCLE_RUN',
        'Q0.0': 'SOL_Y1',
        'Q0.1': 'SOL_Y2',
        T1: 'DWELL_2S',
      },
      rungs: [
        {
          id: 'r_latch',
          comment: 'Self-Holding Cycle Start / E-Stop Latch',
          root: {
            id: 's_latch',
            kind: 'SERIES',
            children: [
              {
                id: 'p_latch',
                kind: 'PARALLEL',
                branches: [
                  { id: 'n_start', kind: 'NO', address: 'I0.0' },
                  { id: 'n_seal', kind: 'NO', address: 'M0.0' },
                ],
              },
              { id: 'n_estop', kind: 'NO', address: 'I0.1' },
              { id: 'n_m0', kind: 'COIL', address: 'M0.0' },
            ],
          },
        },
        {
          id: 'r_ext',
          comment: 'Extend Cylinder (A+) when at Home Limit a0',
          root: {
            id: 's_ext',
            kind: 'SERIES',
            children: [
              { id: 'n_m0_e', kind: 'NO', address: 'M0.0' },
              { id: 'n_a0', kind: 'NO', address: 'I0.2' },
              { id: 'n_y1', kind: 'COIL', address: 'Q0.0' },
            ],
          },
        },
        {
          id: 'r_ret',
          comment: 'Dwell 2.0s at a1, then Retract Cylinder (A-)',
          root: {
            id: 's_ret',
            kind: 'SERIES',
            children: [
              { id: 'n_m0_r', kind: 'NO', address: 'M0.0' },
              { id: 'n_a1', kind: 'NO', address: 'I0.3' },
              { id: 'n_ton1', kind: 'TON', address: 'T1', presetMs: 2000 },
              { id: 'n_y2', kind: 'COIL', address: 'Q0.1' },
            ],
          },
        },
      ],
    },
  },
  {
    id: 'two_hand_safety',
    title: 'Two-Hand Press Safety',
    subtitle: 'Dual Start Buttons (I0.0 & I0.1) + Guard Interlock -> Solenoid Y1',
    program: {
      name: 'Two-Hand Press Safety',
      symbolTable: {
        'I0.0': 'LEFT_BTN',
        'I0.1': 'RIGHT_BTN',
        'I0.2': 'GUARD_OK',
        'Q0.0': 'SOL_Y1',
      },
      rungs: [
        {
          id: 'r_safe',
          comment: 'Press Extend requires Both Hands + Closed Safety Guard',
          root: {
            id: 's_safe',
            kind: 'SERIES',
            children: [
              { id: 'n_lh', kind: 'NO', address: 'I0.0' },
              { id: 'n_rh', kind: 'NO', address: 'I0.1' },
              { id: 'n_gd', kind: 'NO', address: 'I0.2' },
              { id: 'n_q0', kind: 'COIL', address: 'Q0.0' },
            ],
          },
        },
      ],
    },
  },
  {
    id: 'batch_counter',
    title: 'CTU Batch Stroke Counter',
    subtitle: 'Count 3 Cylinder Strokes (C1) -> Batch Complete Lamp (Q0.1)',
    program: {
      name: 'CTU Batch Counter',
      symbolTable: {
        'I0.0': 'CYCLE_PB',
        'I0.1': 'RESET_PB',
        'I0.3': 'CYL_a1',
        'Q0.0': 'SOL_Y1',
        'Q0.1': 'BATCH_DONE',
        C1: 'STROKE_CNT',
      },
      rungs: [
        {
          id: 'r_drive',
          comment: 'Drive Solenoid Y1 from Cycle Pushbutton',
          root: {
            id: 's_drive',
            kind: 'SERIES',
            children: [
              { id: 'n_pb', kind: 'NO', address: 'I0.0' },
              { id: 'n_not_done', kind: 'NC', address: 'Q0.1' },
              { id: 'n_sol', kind: 'COIL', address: 'Q0.0' },
            ],
          },
        },
        {
          id: 'r_cnt',
          comment: 'Count Full Extensions at Limit Switch a1 (Preset = 3)',
          root: {
            id: 's_cnt',
            kind: 'SERIES',
            children: [
              { id: 'n_a1c', kind: 'NO', address: 'I0.3' },
              { id: 'n_ctu', kind: 'CTU', address: 'C1', preset: 3 },
              { id: 'n_done', kind: 'COIL', address: 'Q0.1' },
            ],
          },
        },
        {
          id: 'r_rst',
          comment: 'Reset Batch Counter on I0.1',
          root: {
            id: 's_rst',
            kind: 'SERIES',
            children: [
              { id: 'n_rpb', kind: 'NO', address: 'I0.1' },
              { id: 'n_crst', kind: 'CTU_RESET', address: 'C1' },
            ],
          },
        },
      ],
    },
  },
  {
    id: 'mte3205_carton_machine',
    title: 'MTE 3205 Carton Packaging Machine (16I/16O)',
    subtitle: '12-Step 6-Cylinder Carton Erector & Sealer with CTU C1=12 & TON T1=6.0s',
    program: {
      name: 'MTE 3205 Carton Machine',
      symbolTable: {
        'I0.0': 'START_NO',
        'I0.1': 'STOP_NC',
        'I0.2': 'ESTOP_NC',
        'I0.3': 'C1_a0',
        'I0.4': 'C1_a1',
        'I0.5': 'C2_b0',
        'I0.6': 'C2_b1',
        'I0.7': 'C3_c0',
        'I1.0': 'C3_c1',
        'I1.1': 'C4_d0',
        'I1.2': 'C4_d1',
        'I1.3': 'C5_e0',
        'I1.4': 'C5_e1',
        'I1.5': 'C6_f0',
        'I1.6': 'C6_f1',
        'Q0.0': 'SOL_1Y1_A_EXT',
        'Q0.1': 'SOL_1Y2_A_RET',
        'Q0.2': 'SOL_2Y1_B_EXT',
        'Q0.3': 'SOL_2Y2_B_RET',
        'Q0.4': 'SOL_3Y1_C_EXT',
        'Q0.5': 'SOL_3Y2_C_RET',
        'Q0.6': 'SOL_4Y1_D_EXT',
        'Q0.7': 'SOL_4Y2_D_RET',
        'Q1.0': 'SOL_5Y1_E_EXT',
        'Q1.1': 'SOL_5Y2_E_RET',
        'Q1.2': 'SOL_6Y1_F_EXT',
        'Q1.3': 'SOL_6Y2_F_RET',
        'Q1.4': 'BATCH_PAUSE_LAMP',
        'Q1.5': 'SYS_RUN_LAMP',
        'M1.7': 'SYS_RUN_LATCH',
      },
      rungs: [
        {
          id: 'mte_r_latch',
          comment: 'Master Run Latch M1.7 (Start I0.0 + Seal-In M1.7 + Stop NC I0.1 + E-Stop NC I0.2)',
          root: {
            id: 's_mte_latch',
            kind: 'SERIES',
            children: [
              {
                id: 'p_mte_start',
                kind: 'PARALLEL',
                branches: [
                  { id: 'n_mte_i00', kind: 'NO', address: 'I0.0' },
                  { id: 'n_mte_m17_seal', kind: 'NO', address: 'M1.7' },
                ],
              },
              { id: 'n_mte_i01', kind: 'NO', address: 'I0.1' },
              { id: 'n_mte_i02', kind: 'NO', address: 'I0.2' },
              { id: 'n_mte_m17_coil', kind: 'COIL', address: 'M1.7' },
            ],
          },
        },
        {
          id: 'mte_r_run_lamp',
          comment: 'System Run Indicator Lamp Q1.5',
          root: {
            id: 's_mte_lamp',
            kind: 'SERIES',
            children: [
              { id: 'n_mte_m17_l', kind: 'NO', address: 'M1.7' },
              { id: 'n_mte_q15', kind: 'COIL', address: 'Q1.5' },
            ],
          },
        },
        {
          id: 'mte_r_step1_done',
          comment: 'Latch Step 2 Marker M0.1 when Cylinder A reaches a1 (I0.4)',
          root: {
            id: 's_mte_s1',
            kind: 'SERIES',
            children: [
              { id: 'n_mte_s1_run', kind: 'NO', address: 'M1.7' },
              { id: 'n_mte_s1_a1', kind: 'NO', address: 'I0.4' },
              { id: 'n_mte_s1_set', kind: 'SET', address: 'M0.1' },
            ],
          },
        },
        {
          id: 'mte_r_step2_done',
          comment: 'Latch Step 3 Marker M0.2 when Cylinder B reaches b1 (I0.6)',
          root: {
            id: 's_mte_s2',
            kind: 'SERIES',
            children: [
              { id: 'n_mte_s2_run', kind: 'NO', address: 'M1.7' },
              { id: 'n_mte_s2_m01', kind: 'NO', address: 'M0.1' },
              { id: 'n_mte_s2_b1', kind: 'NO', address: 'I0.6' },
              { id: 'n_mte_s2_set', kind: 'SET', address: 'M0.2' },
            ],
          },
        },
        {
          id: 'mte_r_q00',
          comment: 'Step 1 Output: Cylinder A Extend (Q0.0 = A+)',
          root: {
            id: 's_mte_q00',
            kind: 'SERIES',
            children: [
              { id: 'n_mte_q00_run', kind: 'NO', address: 'M1.7' },
              { id: 'n_mte_q00_nc_c1', kind: 'NC', address: 'C1.Q' },
              { id: 'n_mte_q00_a0', kind: 'NO', address: 'I0.3' },
              { id: 'n_mte_q00_nc_m01', kind: 'NC', address: 'M0.1' },
              { id: 'n_mte_q00_coil', kind: 'COIL', address: 'Q0.0' },
            ],
          },
        },
        {
          id: 'mte_r_q01',
          comment: 'Step 10 Output: Cylinder A Retract (Q0.1 = A-)',
          root: {
            id: 's_mte_q01',
            kind: 'SERIES',
            children: [
              { id: 'n_mte_q01_run', kind: 'NO', address: 'M1.7' },
              { id: 'n_mte_q01_m11', kind: 'NO', address: 'M1.1' },
              { id: 'n_mte_q01_nc_m12', kind: 'NC', address: 'M1.2' },
              { id: 'n_mte_q01_coil', kind: 'COIL', address: 'Q0.1' },
            ],
          },
        },
        {
          id: 'mte_r_q02',
          comment: 'Step 2 Output: Cylinder B Extend (Q0.2 = B+)',
          root: {
            id: 's_mte_q02',
            kind: 'SERIES',
            children: [
              { id: 'n_mte_q02_run', kind: 'NO', address: 'M1.7' },
              { id: 'n_mte_q02_m01', kind: 'NO', address: 'M0.1' },
              { id: 'n_mte_q02_nc_m02', kind: 'NC', address: 'M0.2' },
              { id: 'n_mte_q02_coil', kind: 'COIL', address: 'Q0.2' },
            ],
          },
        },
        {
          id: 'mte_r_ctu',
          comment: 'Batch Counter CTU C1 (PV = 12 cartons)',
          root: {
            id: 's_mte_ctu',
            kind: 'SERIES',
            children: [
              { id: 'n_mte_ctu_m13', kind: 'NO', address: 'M1.3' },
              { id: 'n_mte_ctu_f0', kind: 'NO', address: 'I1.5' },
              { id: 'n_mte_ctu_box', kind: 'CTU', address: 'C1', preset: 12 },
              { id: 'n_mte_q14_coil', kind: 'COIL', address: 'Q1.4' },
            ],
          },
        },
        {
          id: 'mte_r_ton',
          comment: 'Batch Pause Timer TON T1 (PT = 6.0 s)',
          root: {
            id: 's_mte_ton',
            kind: 'SERIES',
            children: [
              { id: 'n_mte_ton_c1q', kind: 'NO', address: 'C1.Q' },
              { id: 'n_mte_ton_box', kind: 'TON', address: 'T1', presetMs: 6000 },
              { id: 'n_mte_crst', kind: 'CTU_RESET', address: 'C1' },
            ],
          },
        },
      ],
    },
  },
];
