import type { LadderNode, PLCProgram } from './types';
import type { PlcLibraryElementKind } from '../components/PlcLibraryPanel';
import {
  addParallelBranch,
  createEmptyRung,
  findNodeInTree,
  insertAfterNode,
  insertBeforeNode,
  isOutputNodeKind,
} from './editorUtils';

export function findFirstLeafNodeId(node: LadderNode): string | null {
  if (node.kind === 'SERIES') {
    for (const child of node.children) {
      const hit = findFirstLeafNodeId(child);
      if (hit) return hit;
    }
    return null;
  }
  if (node.kind === 'PARALLEL') {
    for (const branch of node.branches) {
      const hit = findFirstLeafNodeId(branch);
      if (hit) return hit;
    }
    return null;
  }
  return node.id;
}

function findLastLeafNodeId(node: LadderNode): string | null {
  if (node.kind === 'SERIES') {
    for (let i = node.children.length - 1; i >= 0; i--) {
      const hit = findLastLeafNodeId(node.children[i]);
      if (hit) return hit;
    }
    return null;
  }
  if (node.kind === 'PARALLEL') {
    for (let i = node.branches.length - 1; i >= 0; i--) {
      const hit = findLastLeafNodeId(node.branches[i]);
      if (hit) return hit;
    }
    return null;
  }
  return node.id;
}

export function insertPlcElementIntoProgram(
  program: PLCProgram,
  kind: PlcLibraryElementKind,
  selectedNodeId: string | null,
  options?: { targetRungId?: string; targetNodeId?: string; insertPos?: 'auto' | 'before' | 'after' }
): { nextProgram: PLCProgram; insertedNodeId: string } {
  const id = `${kind === 'OR_BRANCH' ? 'b' : 'n'}_${Math.random().toString(36).slice(2, 8)}`;
  let rungs = program.rungs;
  if (rungs.length === 0) rungs = [createEmptyRung(0)];

  let targetRung = options?.targetRungId
    ? rungs.find((rung) => rung.id === options.targetRungId) ?? null
    : null;
  let anchorNode: LadderNode | null = null;
  const lookupId = options?.targetNodeId ?? selectedNodeId;
  if (lookupId) {
    for (const rung of rungs) {
      const hit = findNodeInTree(rung.root, lookupId);
      if (hit && (!targetRung || rung.id === targetRung.id)) {
        targetRung = rung;
        anchorNode = hit;
        break;
      }
    }
  }

  targetRung ??= rungs[rungs.length - 1];
  if (!anchorNode) {
    const fallbackId = findLastLeafNodeId(targetRung.root);
    if (fallbackId) anchorNode = findNodeInTree(targetRung.root, fallbackId);
  }

  if (kind === 'OR_BRANCH') {
    const branchTargetId =
      anchorNode && !isOutputNodeKind(anchorNode.kind)
        ? anchorNode.id
        : findFirstLeafNodeId(targetRung.root) ?? targetRung.root.id;
    const nextRungs = rungs.map((rung) =>
      rung.id === targetRung!.id
        ? { ...rung, root: addParallelBranch(rung.root, branchTargetId, { id, kind: 'NO', address: 'M0.0' }) }
        : rung
    );
    return { nextProgram: { ...program, rungs: nextRungs }, insertedNodeId: id };
  }

  const newNode: LadderNode =
    kind === 'TON' || kind === 'TOF'
      ? { id, kind, address: kind === 'TON' ? 'T1' : 'T2', presetMs: 1500 }
      : kind === 'CTU'
        ? { id, kind: 'CTU', address: 'C1', preset: 3 }
        : kind === 'CTU_RESET'
          ? { id, kind: 'CTU_RESET', address: 'C1' }
          : kind === 'COIL'
            ? { id, kind: 'COIL', address: 'Q0.0' }
            : kind === 'SET' || kind === 'RESET'
              ? { id, kind, address: 'M0.0' }
              : kind === 'NC'
                ? { id, kind: 'NC', address: 'I0.1' }
                : { id, kind, address: 'I0.0' };

  const insertPos = options?.insertPos ?? 'auto';
  const anchorId = anchorNode?.id ?? targetRung.root.id;
  const useBefore =
    insertPos === 'before' ||
    (insertPos === 'auto' && Boolean(anchorNode && isOutputNodeKind(anchorNode.kind)) && !isOutputNodeKind(kind));
  const nextRungs = rungs.map((rung) =>
    rung.id === targetRung!.id
      ? { ...rung, root: useBefore ? insertBeforeNode(rung.root, anchorId, newNode) : insertAfterNode(rung.root, anchorId, newNode) }
      : rung
  );
  return { nextProgram: { ...program, rungs: nextRungs }, insertedNodeId: id };
}
