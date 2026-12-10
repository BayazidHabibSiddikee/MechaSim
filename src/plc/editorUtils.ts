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
  const bitWrites = new Map<string, { rungId: string; nodeId: string; kind: 'COIL' | 'SET' | 'RESET' }[]>();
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
      const address = node.address.trim().toUpperCase();
      const list = bitWrites.get(address) ?? [];
      list.push({ rungId, nodeId: node.id, kind: node.kind });
      bitWrites.set(address, list);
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
        const address = node.address.trim().toUpperCase();
        const list = timerDefs.get(address) ?? [];
        list.push({ rungId, nodeId: node.id });
        timerDefs.set(address, list);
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
        const address = node.address.trim().toUpperCase();
        const list = counterDefs.get(address) ?? [];
        list.push({ rungId, nodeId: node.id });
        counterDefs.set(address, list);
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

  for (const [address, hits] of bitWrites.entries()) {
    const kinds = new Set(hits.map((hit) => hit.kind));
    if (hits.length > 1 && kinds.has('COIL')) {
      const mixedWriters = kinds.size > 1;
      const message = mixedWriters
        ? `Mixed output writers on ${address} (${[...kinds].join(', ')}): scan-order arbitration applies; COIL writes on every scan, while SET/RESET write only when energized. Prefer one output-writing strategy.`
        : `Double-coil conflict on ${address}: last executed coil wins in rung/tree order. Combine conditions into one coil.`;
      hits.forEach((h) =>
        warnings.push({
          rungId: h.rungId,
          nodeId: h.nodeId,
          severity: 'warning',
          message,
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

/** Reorders a rung before or after a target rung immutably */
export function reorderRung(
  rungs: PLCRung[],
  sourceRungId: string,
  targetRungId: string,
  position: 'before' | 'after' = 'before'
): PLCRung[] {
  if (sourceRungId === targetRungId) return rungs;
  const sourceIdx = rungs.findIndex((r) => r.id === sourceRungId);
  const initialTargetIdx = rungs.findIndex((r) => r.id === targetRungId);
  if (sourceIdx < 0 || initialTargetIdx < 0) return rungs;

  const next = [...rungs];
  const [picked] = next.splice(sourceIdx, 1);
  const targetIdx = next.findIndex((r) => r.id === targetRungId);
  if (targetIdx < 0) return rungs;

  const insertIdx = position === 'before' ? targetIdx : targetIdx + 1;
  next.splice(insertIdx, 0, picked);

  if (insertIdx === sourceIdx) return rungs;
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

/** Moves a node one step left or right within its enclosing SERIES chain (or into parent SERIES). */
export function moveNodeInTree(
  root: LadderNode,
  targetId: string,
  direction: 'left' | 'right'
): { nextRoot: LadderNode; moved: boolean } {
  if (root.kind === 'SERIES') {
    const idx = root.children.findIndex((c) => c.id === targetId);
    if (idx !== -1) {
      const swapIdx = direction === 'left' ? idx - 1 : idx + 1;
      if (swapIdx < 0 || swapIdx >= root.children.length) {
        return { nextRoot: root, moved: false };
      }
      const nextChildren = [...root.children];
      const [picked] = nextChildren.splice(idx, 1);
      nextChildren.splice(swapIdx, 0, picked);
      return { nextRoot: { ...root, children: nextChildren }, moved: true };
    }
    let anyMoved = false;
    const nextChildren = root.children.map((c) => {
      const res = moveNodeInTree(c, targetId, direction);
      if (res.moved) anyMoved = true;
      return res.nextRoot;
    });
    return {
      nextRoot: anyMoved ? { ...root, children: nextChildren } : root,
      moved: anyMoved,
    };
  }

  if (root.kind === 'PARALLEL') {
    let anyMoved = false;
    const nextBranches = root.branches.map((b) => {
      const res = moveNodeInTree(b, targetId, direction);
      if (res.moved) anyMoved = true;
      return res.nextRoot;
    });
    return {
      nextRoot: anyMoved ? { ...root, branches: nextBranches } : root,
      moved: anyMoved,
    };
  }

  return { nextRoot: root, moved: false };
}

/** Relocates an existing ladder node onto another rung or before/after a target node. */
export function relocateNodeInProgram(
  program: PLCProgram,
  sourceNodeId: string,
  targetRungId: string,
  targetNodeId?: string,
  position: 'before' | 'after' = 'after'
): PLCProgram {
  if (targetNodeId && sourceNodeId === targetNodeId) return program;

  let sourceNode: LadderNode | null = null;
  let sourceRungId: string | null = null;
  for (const r of program.rungs) {
    const hit = findNodeInTree(r.root, sourceNodeId);
    if (hit) {
      sourceNode = hit;
      sourceRungId = r.id;
      break;
    }
  }
  if (!sourceNode || !sourceRungId) return program;

  // Prevent dropping a PARALLEL/SERIES container inside itself
  if (targetNodeId && findNodeInTree(sourceNode, targetNodeId)) {
    return program;
  }

  // Remove from source rung
  let nextRungs = program.rungs
    .map((r) => {
      if (r.id !== sourceRungId) return r;
      const trimmed = removeNodeFromTree(r.root, sourceNodeId);
      if (!trimmed) {
        // Keep target rung alive as empty placeholder only if moving to same rung; otherwise drop empty source rung
        return r.id === targetRungId
          ? {
              ...r,
              root: sourceNode!,
            }
          : null;
      }
      return { ...r, root: trimmed };
    })
    .filter((r): r is PLCRung => r !== null);

  if (!nextRungs.some((r) => r.id === targetRungId)) {
    return program;
  }

  // If moving within the single-node same rung without another target, no-op
  if (sourceRungId === targetRungId && !targetNodeId) {
    const targetRung = program.rungs.find((r) => r.id === targetRungId);
    if (targetRung && targetRung.root.id === sourceNodeId) {
      return program;
    }
  }

  nextRungs = nextRungs.map((r) => {
    if (r.id !== targetRungId) return r;
    if (targetNodeId && findNodeInTree(r.root, targetNodeId)) {
      return {
        ...r,
        root:
          position === 'before'
            ? insertBeforeNode(r.root, targetNodeId, sourceNode!)
            : insertAfterNode(r.root, targetNodeId, sourceNode!),
      };
    }
    // Appending onto rung: insert before trailing output coil when moving a contact/timer, else at end
    if (r.root.kind === 'SERIES' && r.root.children.length > 0 && !isOutputNodeKind(sourceNode!.kind)) {
      const firstOutput = r.root.children.find((c) => isOutputNodeKind(c.kind));
      if (firstOutput) {
        return {
          ...r,
          root: insertBeforeNode(r.root, firstOutput.id, sourceNode!),
        };
      }
    }
    if (isOutputNodeKind(r.root.kind) && !isOutputNodeKind(sourceNode!.kind)) {
      return {
        ...r,
        root: insertBeforeNode(r.root, r.root.id, sourceNode!),
      };
    }
    return {
      ...r,
      root: {
        id: makeShortId('ser'),
        kind: 'SERIES',
        children: r.root.kind === 'SERIES' ? [...r.root.children, sourceNode!] : [r.root, sourceNode!],
      },
    };
  });

  return { ...program, rungs: nextRungs };
}

/** Moves a ladder node into the previous or next rung in the program. */
export function moveNodeToAdjacentRung(
  program: PLCProgram,
  nodeId: string,
  direction: 'up' | 'down'
): PLCProgram {
  const srcIdx = program.rungs.findIndex((r) => Boolean(findNodeInTree(r.root, nodeId)));
  if (srcIdx < 0) return program;
  const targetIdx = direction === 'up' ? srcIdx - 1 : srcIdx + 1;
  if (targetIdx < 0 || targetIdx >= program.rungs.length) return program;
  return relocateNodeInProgram(program, nodeId, program.rungs[targetIdx].id);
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
    title: 'MTE 3205 6-Cyl Carton Machine',
    subtitle: 'A+ B+ B- C+ D+ D- C- E+ E- A- F+ F- · CTU C1(12) + TON T1(6s)',
    program: {
      name: 'MTE 3205 Carton Packaging Machine',
      symbolTable: {
        'I0.0': 'START_PB',
        'I0.1': 'STOP_NC',
        'I0.2': 'ESTOP_NC',
        'I0.3': 'REED_a0',
        'I0.4': 'REED_a1',
        'I0.5': 'REED_b0',
        'I0.6': 'REED_b1',
        'I0.7': 'REED_c0',
        'I1.0': 'REED_c1',
        'I1.1': 'REED_d0',
        'I1.2': 'REED_d1',
        'I1.3': 'REED_e0',
        'I1.4': 'REED_e1',
        'I1.5': 'REED_f0',
        'I1.6': 'REED_f1',
        'Q0.0': 'Y1_A_EXT',
        'Q0.1': 'Y2_A_RET',
        'Q0.2': 'Y3_B_EXT',
        'Q0.3': 'Y4_B_RET',
        'Q0.4': 'Y5_C_EXT',
        'Q0.5': 'Y6_C_RET',
        'Q0.6': 'Y7_D_EXT',
        'Q0.7': 'Y8_D_RET',
        'Q1.0': 'Y9_E_EXT',
        'Q1.1': 'Y10_E_RET',
        'Q1.2': 'Y11_F_EXT',
        'Q1.3': 'Y12_F_RET',
        'M0.0': 'STEP_1_A+',
        'M0.1': 'STEP_2_B+',
        'M0.2': 'STEP_3_B-',
        'M0.3': 'STEP_4_C+',
        'M0.4': 'STEP_5_D+',
        'M0.5': 'STEP_6_D-',
        'M0.6': 'STEP_7_C-',
        'M0.7': 'STEP_8_E+',
        'M1.0': 'STEP_9_E-',
        'M1.1': 'STEP_10_A-',
        'M1.2': 'STEP_11_F+',
        'M1.3': 'STEP_12_F-',
        C1: 'BATCH_12',
        T1: 'PAUSE_6S',
      },
      rungs: [
        {
          id: 'mte_r_latch',
          comment: 'Run Latch (M1.7): Start & Stop(NC) & E-Stop(NC)',
          root: {
            id: 'mte_s_latch',
            kind: 'SERIES',
            children: [
              {
                id: 'mte_p_latch',
                kind: 'PARALLEL',
                branches: [
                  { id: 'mte_l_st', kind: 'NO', address: 'I0.0' },
                  { id: 'mte_l_seal', kind: 'NO', address: 'M1.7' },
                ],
              },
              { id: 'mte_l_sp', kind: 'NO', address: 'I0.1' },
              { id: 'mte_l_es', kind: 'NO', address: 'I0.2' },
              { id: 'mte_l_coil', kind: 'COIL', address: 'M1.7' },
            ],
          },
        },
        {
          id: 'mte_r_cnt',
          comment: 'Count completed 12-step cycles on f0 after Step 12 (F-), PV = 12',
          root: {
            id: 'mte_s_cnt',
            kind: 'SERIES',
            children: [
              { id: 'mte_c_m13', kind: 'NO', address: 'M1.3' },
              { id: 'mte_c_f0', kind: 'NO', address: 'I1.5' },
              { id: 'mte_ctu', kind: 'CTU', address: 'C1', preset: 12 },
            ],
          },
        },
        {
          id: 'mte_r_pause',
          comment: '6.0s Batch Pause Timer (T1) when C1.Q=1 -> auto CTU_RESET C1',
          root: {
            id: 'mte_s_pause',
            kind: 'SERIES',
            children: [
              { id: 'mte_p_cq', kind: 'NO', address: 'C1.Q' },
              { id: 'mte_p_run', kind: 'NO', address: 'M1.7' },
              { id: 'mte_ton', kind: 'TON', address: 'T1', presetMs: 6000 },
              { id: 'mte_crst', kind: 'CTU_RESET', address: 'C1' },
            ],
          },
        },
        {
          id: 'mte_r_idle',
          comment: 'Cycle Active flag M1.5 (any step M0.0..M1.3 active)',
          root: {
            id: 'mte_s_idle',
            kind: 'SERIES',
            children: [
              {
                id: 'mte_idle_or',
                kind: 'PARALLEL',
                branches: [
                  { id: 'mi_00', kind: 'NO', address: 'M0.0' },
                  { id: 'mi_01', kind: 'NO', address: 'M0.1' },
                  { id: 'mi_02', kind: 'NO', address: 'M0.2' },
                  { id: 'mi_03', kind: 'NO', address: 'M0.3' },
                  { id: 'mi_04', kind: 'NO', address: 'M0.4' },
                  { id: 'mi_05', kind: 'NO', address: 'M0.5' },
                  { id: 'mi_06', kind: 'NO', address: 'M0.6' },
                  { id: 'mi_07', kind: 'NO', address: 'M0.7' },
                  { id: 'mi_10', kind: 'NO', address: 'M1.0' },
                  { id: 'mi_11', kind: 'NO', address: 'M1.1' },
                  { id: 'mi_12', kind: 'NO', address: 'M1.2' },
                  { id: 'mi_13', kind: 'NO', address: 'M1.3' },
                ],
              },
              { id: 'mte_idle_coil', kind: 'COIL', address: 'M1.5' },
            ],
          },
        },
        {
          id: 'mte_r_end',
          comment: 'Finish Step 12 at f0 -> RESET M1.3',
          root: {
            id: 'mte_s_end',
            kind: 'SERIES',
            children: [
              { id: 'mte_e_m', kind: 'NO', address: 'M1.3' },
              { id: 'mte_e_f0', kind: 'NO', address: 'I1.5' },
              { id: 'mte_e_rst', kind: 'RESET', address: 'M1.3' },
            ],
          },
        },
        {
          id: 'mte_r_step12',
          comment: 'Step 12 (F-): M1.2 & f1 -> SET M1.3, RESET M1.2',
          root: {
            id: 'mte_s_12',
            kind: 'SERIES',
            children: [
              { id: 'mte_12_m', kind: 'NO', address: 'M1.2' },
              { id: 'mte_12_s', kind: 'NO', address: 'I1.6' },
              {
                id: 'mte_12_out',
                kind: 'PARALLEL',
                branches: [
                  { id: 'mte_12_set', kind: 'SET', address: 'M1.3' },
                  { id: 'mte_12_rst', kind: 'RESET', address: 'M1.2' },
                ],
              },
            ],
          },
        },
        {
          id: 'mte_r_step11',
          comment: 'Step 11 (F+): M1.1 & a0 -> SET M1.2, RESET M1.1',
          root: {
            id: 'mte_s_11',
            kind: 'SERIES',
            children: [
              { id: 'mte_11_m', kind: 'NO', address: 'M1.1' },
              { id: 'mte_11_s', kind: 'NO', address: 'I0.3' },
              {
                id: 'mte_11_out',
                kind: 'PARALLEL',
                branches: [
                  { id: 'mte_11_set', kind: 'SET', address: 'M1.2' },
                  { id: 'mte_11_rst', kind: 'RESET', address: 'M1.1' },
                ],
              },
            ],
          },
        },
        {
          id: 'mte_r_step10',
          comment: 'Step 10 (A-): M1.0 & e0 -> SET M1.1, RESET M1.0',
          root: {
            id: 'mte_s_10',
            kind: 'SERIES',
            children: [
              { id: 'mte_10_m', kind: 'NO', address: 'M1.0' },
              { id: 'mte_10_s', kind: 'NO', address: 'I1.3' },
              {
                id: 'mte_10_out',
                kind: 'PARALLEL',
                branches: [
                  { id: 'mte_10_set', kind: 'SET', address: 'M1.1' },
                  { id: 'mte_10_rst', kind: 'RESET', address: 'M1.0' },
                ],
              },
            ],
          },
        },
        {
          id: 'mte_r_step9',
          comment: 'Step 9 (E-): M0.7 & e1 -> SET M1.0, RESET M0.7',
          root: {
            id: 'mte_s_9',
            kind: 'SERIES',
            children: [
              { id: 'mte_9_m', kind: 'NO', address: 'M0.7' },
              { id: 'mte_9_s', kind: 'NO', address: 'I1.4' },
              {
                id: 'mte_9_out',
                kind: 'PARALLEL',
                branches: [
                  { id: 'mte_9_set', kind: 'SET', address: 'M1.0' },
                  { id: 'mte_9_rst', kind: 'RESET', address: 'M0.7' },
                ],
              },
            ],
          },
        },
        {
          id: 'mte_r_step8',
          comment: 'Step 8 (E+): M0.6 & c0 -> SET M0.7, RESET M0.6',
          root: {
            id: 'mte_s_8',
            kind: 'SERIES',
            children: [
              { id: 'mte_8_m', kind: 'NO', address: 'M0.6' },
              { id: 'mte_8_s', kind: 'NO', address: 'I0.7' },
              {
                id: 'mte_8_out',
                kind: 'PARALLEL',
                branches: [
                  { id: 'mte_8_set', kind: 'SET', address: 'M0.7' },
                  { id: 'mte_8_rst', kind: 'RESET', address: 'M0.6' },
                ],
              },
            ],
          },
        },
        {
          id: 'mte_r_step7',
          comment: 'Step 7 (C- before E+): M0.5 & d0 -> SET M0.6, RESET M0.5',
          root: {
            id: 'mte_s_7',
            kind: 'SERIES',
            children: [
              { id: 'mte_7_m', kind: 'NO', address: 'M0.5' },
              { id: 'mte_7_s', kind: 'NO', address: 'I1.1' },
              {
                id: 'mte_7_out',
                kind: 'PARALLEL',
                branches: [
                  { id: 'mte_7_set', kind: 'SET', address: 'M0.6' },
                  { id: 'mte_7_rst', kind: 'RESET', address: 'M0.5' },
                ],
              },
            ],
          },
        },
        {
          id: 'mte_r_step6',
          comment: 'Step 6 (D-): M0.4 & d1 -> SET M0.5, RESET M0.4',
          root: {
            id: 'mte_s_6',
            kind: 'SERIES',
            children: [
              { id: 'mte_6_m', kind: 'NO', address: 'M0.4' },
              { id: 'mte_6_s', kind: 'NO', address: 'I1.2' },
              {
                id: 'mte_6_out',
                kind: 'PARALLEL',
                branches: [
                  { id: 'mte_6_set', kind: 'SET', address: 'M0.5' },
                  { id: 'mte_6_rst', kind: 'RESET', address: 'M0.4' },
                ],
              },
            ],
          },
        },
        {
          id: 'mte_r_step5',
          comment: 'Step 5 (D+): M0.3 & c1 -> SET M0.4, RESET M0.3',
          root: {
            id: 'mte_s_5',
            kind: 'SERIES',
            children: [
              { id: 'mte_5_m', kind: 'NO', address: 'M0.3' },
              { id: 'mte_5_s', kind: 'NO', address: 'I1.0' },
              {
                id: 'mte_5_out',
                kind: 'PARALLEL',
                branches: [
                  { id: 'mte_5_set', kind: 'SET', address: 'M0.4' },
                  { id: 'mte_5_rst', kind: 'RESET', address: 'M0.3' },
                ],
              },
            ],
          },
        },
        {
          id: 'mte_r_step4',
          comment: 'Step 4 (C+): M0.2 & b0 -> SET M0.3, RESET M0.2',
          root: {
            id: 'mte_s_4',
            kind: 'SERIES',
            children: [
              { id: 'mte_4_m', kind: 'NO', address: 'M0.2' },
              { id: 'mte_4_s', kind: 'NO', address: 'I0.5' },
              {
                id: 'mte_4_out',
                kind: 'PARALLEL',
                branches: [
                  { id: 'mte_4_set', kind: 'SET', address: 'M0.3' },
                  { id: 'mte_4_rst', kind: 'RESET', address: 'M0.2' },
                ],
              },
            ],
          },
        },
        {
          id: 'mte_r_step3',
          comment: 'Step 3 (B-): M0.1 & b1 -> SET M0.2, RESET M0.1',
          root: {
            id: 'mte_s_3',
            kind: 'SERIES',
            children: [
              { id: 'mte_3_m', kind: 'NO', address: 'M0.1' },
              { id: 'mte_3_s', kind: 'NO', address: 'I0.6' },
              {
                id: 'mte_3_out',
                kind: 'PARALLEL',
                branches: [
                  { id: 'mte_3_set', kind: 'SET', address: 'M0.2' },
                  { id: 'mte_3_rst', kind: 'RESET', address: 'M0.1' },
                ],
              },
            ],
          },
        },
        {
          id: 'mte_r_step2',
          comment: 'Step 2 (B+): M0.0 & a1 -> SET M0.1, RESET M0.0',
          root: {
            id: 'mte_s_2',
            kind: 'SERIES',
            children: [
              { id: 'mte_2_m', kind: 'NO', address: 'M0.0' },
              { id: 'mte_2_s', kind: 'NO', address: 'I0.4' },
              {
                id: 'mte_2_out',
                kind: 'PARALLEL',
                branches: [
                  { id: 'mte_2_set', kind: 'SET', address: 'M0.1' },
                  { id: 'mte_2_rst', kind: 'RESET', address: 'M0.0' },
                ],
              },
            ],
          },
        },
        {
          id: 'mte_r_step1',
          comment: 'Step 1 (A+): Run Latch & f0 & !C1.Q & Idle -> SET M0.0',
          root: {
            id: 'mte_s_1',
            kind: 'SERIES',
            children: [
              { id: 'mte_1_run', kind: 'NO', address: 'M1.7' },
              { id: 'mte_1_f0', kind: 'NO', address: 'I1.5' },
              { id: 'mte_1_nc', kind: 'NC', address: 'C1.Q' },
              { id: 'mte_1_idle', kind: 'NC', address: 'M1.5' },
              { id: 'mte_1_set', kind: 'SET', address: 'M0.0' },
            ],
          },
        },
        { id: 'mte_q00', comment: 'Q0.0 = Y1 (A+)', root: { id: 'mq00', kind: 'SERIES', children: [{ id: 'mq00_m', kind: 'NO', address: 'M0.0' }, { id: 'mq00_c', kind: 'COIL', address: 'Q0.0' }] } },
        { id: 'mte_q01', comment: 'Q0.1 = Y2 (A-)', root: { id: 'mq01', kind: 'SERIES', children: [{ id: 'mq01_m', kind: 'NO', address: 'M1.1' }, { id: 'mq01_c', kind: 'COIL', address: 'Q0.1' }] } },
        { id: 'mte_q02', comment: 'Q0.2 = Y3 (B+)', root: { id: 'mq02', kind: 'SERIES', children: [{ id: 'mq02_m', kind: 'NO', address: 'M0.1' }, { id: 'mq02_c', kind: 'COIL', address: 'Q0.2' }] } },
        { id: 'mte_q03', comment: 'Q0.3 = Y4 (B-)', root: { id: 'mq03', kind: 'SERIES', children: [{ id: 'mq03_m', kind: 'NO', address: 'M0.2' }, { id: 'mq03_c', kind: 'COIL', address: 'Q0.3' }] } },
        { id: 'mte_q04', comment: 'Q0.4 = Y5 (C+)', root: { id: 'mq04', kind: 'SERIES', children: [{ id: 'mq04_m', kind: 'NO', address: 'M0.3' }, { id: 'mq04_c', kind: 'COIL', address: 'Q0.4' }] } },
        { id: 'mte_q05', comment: 'Q0.5 = Y6 (C-)', root: { id: 'mq05', kind: 'SERIES', children: [{ id: 'mq05_m', kind: 'NO', address: 'M0.6' }, { id: 'mq05_c', kind: 'COIL', address: 'Q0.5' }] } },
        { id: 'mte_q06', comment: 'Q0.6 = Y7 (D+)', root: { id: 'mq06', kind: 'SERIES', children: [{ id: 'mq06_m', kind: 'NO', address: 'M0.4' }, { id: 'mq06_c', kind: 'COIL', address: 'Q0.6' }] } },
        { id: 'mte_q07', comment: 'Q0.7 = Y8 (D-)', root: { id: 'mq07', kind: 'SERIES', children: [{ id: 'mq07_m', kind: 'NO', address: 'M0.5' }, { id: 'mq07_c', kind: 'COIL', address: 'Q0.7' }] } },
        { id: 'mte_q10', comment: 'Q1.0 = Y9 (E+)', root: { id: 'mq10', kind: 'SERIES', children: [{ id: 'mq10_m', kind: 'NO', address: 'M0.7' }, { id: 'mq10_c', kind: 'COIL', address: 'Q1.0' }] } },
        { id: 'mte_q11', comment: 'Q1.1 = Y10 (E-)', root: { id: 'mq11', kind: 'SERIES', children: [{ id: 'mq11_m', kind: 'NO', address: 'M1.0' }, { id: 'mq11_c', kind: 'COIL', address: 'Q1.1' }] } },
        { id: 'mte_q12', comment: 'Q1.2 = Y11 (F+)', root: { id: 'mq12', kind: 'SERIES', children: [{ id: 'mq12_m', kind: 'NO', address: 'M1.2' }, { id: 'mq12_c', kind: 'COIL', address: 'Q1.2' }] } },
        { id: 'mte_q13', comment: 'Q1.3 = Y12 (F-)', root: { id: 'mq13', kind: 'SERIES', children: [{ id: 'mq13_m', kind: 'NO', address: 'M1.3' }, { id: 'mq13_c', kind: 'COIL', address: 'Q1.3' }] } },
        { id: 'mte_q14', comment: 'Q1.4 = Batch Pause Lamp (C1.Q)', root: { id: 'mq14', kind: 'SERIES', children: [{ id: 'mq14_c1', kind: 'NO', address: 'C1.Q' }, { id: 'mq14_c', kind: 'COIL', address: 'Q1.4' }] } },
        { id: 'mte_q15', comment: 'Q1.5 = Machine Run Lamp (M1.7)', root: { id: 'mq15', kind: 'SERIES', children: [{ id: 'mq15_m', kind: 'NO', address: 'M1.7' }, { id: 'mq15_c', kind: 'COIL', address: 'Q1.5' }] } },
      ],
    },
  },
];
