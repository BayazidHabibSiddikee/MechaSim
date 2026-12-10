import React, { useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Cable,
  Cpu,
  FileText,
  GitBranch,
  GripVertical,
  Hammer,
  PanelRightClose,
  PanelRightOpen,
  Plus,
  Trash2,
} from 'lucide-react';
import { CircuitComponent, SimulationSnapshot } from '../types/circuit';
import {
  ForceValue,
  LadderNode,
  PLCMemory,
  PLCProgram,
  ScanTelemetry,
} from '../plc/types';
import {
  LintWarning,
  addParallelBranch,
  createEmptyRung,
  findNodeInTree,
  insertAfterNode,
  insertBeforeNode,
  isOutputNodeKind,
  moveNodeInTree,
  moveNodeToAdjacentRung,
  moveRung,
  relocateNodeInProgram,
  removeNodeFromTree,
  reorderRung,
  updateNodeInTree,
} from '../plc/editorUtils';
import { insertPlcMacroIntoProgram } from '../plc/macros';
import type { BuildPlcDeploymentOptions } from '../plc/buildPlc';
import { detectIoAddressConflicts, extractPhysicalIoDevices } from '../plc/ioMapping';
import { PlcTimingSample, analyzeTimingSequence } from '../plc/timingDiagram';
import { PlcBuildModal } from './PlcBuildModal';
import { PlcIoMappingDashboard } from './PlcIoMappingDashboard';
import { PlcReportModal } from './PlcReportModal';
import { PlcTimingDiagramView } from './PlcTimingDiagramView';
import { PlcWatchConsole } from './PlcWatchConsole';
import type { PlcLibraryElementKind } from './PlcLibraryPanel';

export type PlcSubTab = 'ladder' | 'io_mapping' | 'timing';

export interface LadderEditorProps {
  program: PLCProgram;
  memory: PLCMemory;
  telemetry: ScanTelemetry;
  warnings: LintWarning[];
  forces: Record<string, ForceValue>;
  plcRunning: boolean;
  components?: CircuitComponent[];
  simSnapshot?: SimulationSnapshot | null;
  timingHistory?: PlcTimingSample[];
  timingRecording?: boolean;
  activeTab?: PlcSubTab;
  onActiveTabChange?: (tab: PlcSubTab) => void;
  selectedNodeId?: string | null;
  onSelectedNodeIdChange?: (nodeId: string | null) => void;
  watchConsoleOpen?: boolean;
  onToggleWatchConsole?: () => void;
  onChangeProgram: (next: PLCProgram) => void;
  onTogglePlcRun?: () => void;
  onSingleScan?: () => void;
  onResetPlc?: () => void;
  onSetForce: (address: string, mode: ForceValue) => void;
  onClearForces?: () => void;
  onLoadTemplate: (templateId: string) => void;
  onSetTimingRecording?: (recording: boolean) => void;
  onClearTimingHistory?: () => void;
  onUpdateComponentProperties?: (
    compId: string,
    patch: Record<string, number | string | boolean>
  ) => void;
  onSelectCircuitComponent?: (compId: string) => void;
  onBuildDeployTo2D?: (
    options: Omit<BuildPlcDeploymentOptions, 'existingComponents' | 'existingConnections'>
  ) => void;
  plcTargets?: Array<{ id: string; name: string; modelLabel: string }>;
  activePlcTargetId?: string;
  onSelectPlcTarget?: (targetId: string) => void;
  physicalPlcTarget?: boolean;
}

type LeafNode = Exclude<LadderNode, { kind: 'SERIES' | 'PARALLEL' }>;

const CONTACT_SWAP_KINDS: LeafNode['kind'][] = ['NO', 'NC', 'R_TRIG', 'F_TRIG'];
const COIL_SWAP_KINDS: LeafNode['kind'][] = ['COIL', 'SET', 'RESET', 'CTU_RESET'];
const TIMER_SWAP_KINDS: LeafNode['kind'][] = ['TON', 'TOF'];

/**
 * Unified vertical wire geometry across EVERY node in a rung so horizontal bus lines,
 * SVG leads, parallel drop rails, and function block IN/Q pins align to the exact pixel:
 * - Header label zone (alias + address): 30px
 * - Horizontal wire datum inside symbol band: y = 20px (=> 50px from top of node)
 */
const WIRE_DATUM_TOP = 49;

const wireColor = (active?: boolean) => (active ? '#16a34a' : 'var(--fs-border-strong)');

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

export function findLastLeafNodeId(node: LadderNode): string | null {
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

function findFirstNodeIdByAddress(node: LadderNode, targetAddr: string): string | null {
  if (node.kind === 'SERIES') {
    for (const child of node.children) {
      const hit = findFirstNodeIdByAddress(child, targetAddr);
      if (hit) return hit;
    }
    return null;
  }
  if (node.kind === 'PARALLEL') {
    for (const branch of node.branches) {
      const hit = findFirstNodeIdByAddress(branch, targetAddr);
      if (hit) return hit;
    }
    return null;
  }
  if ('address' in node && node.address.trim().toUpperCase().replace(/\.Q$/i, '') === targetAddr) {
    return node.id;
  }
  return null;
}

/**
 * Pure helper used by both Left PLC Library clicks and drag-and-drop onto any rung.
 * Inserts a new IEC 61131-3 element into `program` cleanly and returns the updated program + new node ID.
 */
export function insertPlcElementIntoProgram(
  program: PLCProgram,
  kind: PlcLibraryElementKind,
  selectedNodeId: string | null,
  options?: { targetRungId?: string; targetNodeId?: string; insertPos?: 'auto' | 'before' | 'after' }
): { nextProgram: PLCProgram; insertedNodeId: string } {
  const id = `${kind === 'OR_BRANCH' ? 'b' : 'n'}_${Math.random().toString(36).slice(2, 8)}`;

  // Ensure at least one rung exists
  let rungs = program.rungs;
  if (rungs.length === 0) {
    rungs = [createEmptyRung(0)];
  }

  // Locate target rung + anchor node
  let targetRung = options?.targetRungId
    ? rungs.find((r) => r.id === options.targetRungId) ?? null
    : null;
  let anchorNode: LadderNode | null = null;

  const lookupId = options?.targetNodeId ?? selectedNodeId;
  if (lookupId) {
    for (const rung of rungs) {
      const hit = findNodeInTree(rung.root, lookupId);
      if (hit) {
        if (!targetRung || rung.id === targetRung.id) {
          targetRung = rung;
          anchorNode = hit;
          break;
        }
      }
    }
  }

  if (!targetRung) {
    targetRung = rungs[rungs.length - 1];
  }

  if (!anchorNode) {
    // Pick last leaf on target rung (or first contact before outputs)
    const fallbackId = findLastLeafNodeId(targetRung.root);
    if (fallbackId) {
      anchorNode = findNodeInTree(targetRung.root, fallbackId);
    }
  }

  if (kind === 'OR_BRANCH') {
    const branchTargetId =
      anchorNode && !isOutputNodeKind(anchorNode.kind)
        ? anchorNode.id
        : findFirstLeafNodeId(targetRung.root) ?? targetRung.root.id;
    const nextRungs = rungs.map((r) =>
      r.id === targetRung!.id
        ? {
            ...r,
            root: addParallelBranch(r.root, branchTargetId, {
              id,
              kind: 'NO',
              address: 'M0.0',
            }),
          }
        : r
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
    (insertPos === 'auto' &&
      Boolean(anchorNode && isOutputNodeKind(anchorNode.kind)) &&
      !isOutputNodeKind(kind));

  const nextRungs = rungs.map((r) =>
    r.id === targetRung!.id
      ? {
          ...r,
          root: useBefore
            ? insertBeforeNode(r.root, anchorId, newNode)
            : insertAfterNode(r.root, anchorId, newNode),
        }
      : r
  );

  return { nextProgram: { ...program, rungs: nextRungs }, insertedNodeId: id };
}

/**
 * Splits a top-level SERIES rung into left-hand input logic and right-aligned output coils,
 * preserving linear rendering whenever an out-of-order contact follows a coil.
 */
function splitTrailingOutputs(node: LadderNode): {
  leftNode: LadderNode | null;
  rightOutputs: LadderNode[];
} {
  if (node.kind !== 'SERIES') {
    if (isOutputNodeKind(node.kind)) {
      return { leftNode: null, rightOutputs: [node] };
    }
    return { leftNode: node, rightOutputs: [] };
  }

  let splitIdx = node.children.length;
  while (splitIdx > 0 && isOutputNodeKind(node.children[splitIdx - 1].kind)) {
    splitIdx--;
  }

  if (splitIdx === node.children.length) {
    return { leftNode: node, rightOutputs: [] };
  }

  const leftChildren = node.children.slice(0, splitIdx);
  const rightOutputs = node.children.slice(splitIdx);

  if (leftChildren.some((c) => isOutputNodeKind(c.kind))) {
    return { leftNode: node, rightOutputs: [] };
  }

  if (leftChildren.length === 0) {
    return { leftNode: null, rightOutputs };
  }
  if (leftChildren.length === 1) {
    return { leftNode: leftChildren[0], rightOutputs };
  }
  return {
    leftNode: { ...node, children: leftChildren },
    rightOutputs,
  };
}

const LadderLeafSymbol: React.FC<{
  node: LeafNode;
  rungId: string;
  powerIn: boolean;
  powerOut: boolean;
  memory: PLCMemory;
  symbolTable?: Record<string, string>;
  forces?: Record<string, ForceValue>;
  hasWarning: boolean;
  selected: boolean;
  dropHintSide?: 'before' | 'after' | null;
  onClick: () => void;
  onDragStartNode?: (nodeId: string) => void;
  onDragEndNode?: () => void;
  onDragHoverNode?: (rungId: string, nodeId: string, side: 'before' | 'after') => void;
  onDragLeaveNode?: (nodeId: string) => void;
  onDropOnNode?: (
    rungId: string,
    targetNodeId: string,
    side: 'before' | 'after',
    e: React.DragEvent<HTMLElement>
  ) => void;
}> = ({
  node,
  rungId,
  powerIn,
  powerOut,
  memory,
  symbolTable,
  forces,
  hasWarning,
  selected,
  dropHintSide,
  onClick,
  onDragStartNode,
  onDragEndNode,
  onDragHoverNode,
  onDragLeaveNode,
  onDropOnNode,
}) => {
  const addr = 'address' in node ? node.address : '';
  const alias = addr && symbolTable?.[addr];
  const isForced = Boolean(addr && forces?.[addr] && forces[addr] !== 'AUTO');
  const inStroke = wireColor(powerIn);
  const outStroke = wireColor(powerOut);
  const bodyStroke = powerOut
    ? '#16a34a'
    : powerIn
      ? 'var(--fs-text-1)'
      : 'var(--fs-text-3)';
  const isBlock = node.kind === 'TON' || node.kind === 'TOF' || node.kind === 'CTU';

  const renderLabelBand = (widthClass: string) => (
    <div className={`h-[30px] ${widthClass} flex flex-col items-center justify-end pb-1 px-0.5`}>
      <span
        className={`text-[9.5px] leading-none font-mono truncate max-w-full ${
          alias ? 'text-[var(--fs-accent-text)]' : 'text-transparent'
        }`}
      >
        {alias || '.'}
      </span>
      <span
        className={`text-[11px] leading-tight font-mono font-semibold flex items-center gap-1 ${
          powerOut
            ? 'text-[var(--fs-ok-text)]'
            : hasWarning
              ? 'text-[var(--fs-warn-text)]'
              : 'text-[var(--fs-text-1)]'
        }`}
      >
        <span>{addr || node.kind}</span>
        {isForced && <span className="text-[9px] text-[var(--fs-warn-text)] font-bold">F</span>}
      </span>
    </div>
  );

  const renderGlyph = () => {
    switch (node.kind) {
      case 'NO':
      case 'NC':
      case 'R_TRIG':
      case 'F_TRIG': {
        const edgeLabel = node.kind === 'R_TRIG' ? 'P' : node.kind === 'F_TRIG' ? 'N' : '';
        return (
          <svg
            width="72"
            height="40"
            viewBox="0 0 72 40"
            className="block overflow-visible"
          >
            <line x1="0" y1="20" x2="24" y2="20" stroke={inStroke} strokeWidth="2" />
            {powerOut && (
              <rect x="24" y="10" width="24" height="20" fill="rgba(22, 163, 74, 0.16)" rx="1" />
            )}
            <line x1="24" y1="9" x2="24" y2="31" stroke={bodyStroke} strokeWidth="2.25" />
            <line x1="48" y1="9" x2="48" y2="31" stroke={bodyStroke} strokeWidth="2.25" />
            {node.kind === 'NC' && (
              <line x1="20" y1="30" x2="52" y2="10" stroke={bodyStroke} strokeWidth="2" />
            )}
            {edgeLabel && (
              <text
                x="36"
                y="24"
                textAnchor="middle"
                fill={powerOut ? '#16a34a' : 'var(--fs-accent-text)'}
                fontSize="12"
                fontWeight="700"
                fontFamily="IBM Plex Mono, monospace"
              >
                {edgeLabel}
              </text>
            )}
            <line x1="48" y1="20" x2="72" y2="20" stroke={outStroke} strokeWidth="2" />
          </svg>
        );
      }

      case 'COIL':
      case 'SET':
      case 'RESET':
      case 'CTU_RESET': {
        const badge =
          node.kind === 'SET'
            ? 'S'
            : node.kind === 'RESET'
              ? 'R'
              : node.kind === 'CTU_RESET'
                ? 'CR'
                : '';
        return (
          <svg
            width="72"
            height="40"
            viewBox="0 0 72 40"
            className="block overflow-visible"
          >
            <line x1="0" y1="20" x2="19" y2="20" stroke={inStroke} strokeWidth="2" />
            {powerOut && (
              <ellipse cx="36" cy="20" rx="14" ry="11" fill="rgba(22, 163, 74, 0.16)" />
            )}
            <path d="M25 8 C17 14 17 26 25 32" fill="none" stroke={outStroke} strokeWidth="2.25" />
            <path d="M47 8 C55 14 55 26 47 32" fill="none" stroke={outStroke} strokeWidth="2.25" />
            {badge && (
              <text
                x="36"
                y="24"
                textAnchor="middle"
                fill={powerOut ? '#16a34a' : 'var(--fs-text-2)'}
                fontSize={badge.length > 1 ? '10.5' : '12.5'}
                fontWeight="700"
                fontFamily="IBM Plex Mono, monospace"
              >
                {badge}
              </text>
            )}
            <line x1="53" y1="20" x2="72" y2="20" stroke={outStroke} strokeWidth="2" />
          </svg>
        );
      }

      case 'TON':
      case 'TOF': {
        const t = memory.T[node.address];
        const elapsed = Math.round(t?.elapsedMs ?? 0);
        const pct = Math.min(100, Math.round((elapsed / Math.max(1, node.presetMs)) * 100));
        const running = Boolean(powerIn && !t?.q && elapsed > 0);
        return (
          <div className="flex items-start w-[148px]">
            <div
              className="w-3.5 h-[2px] mt-[19px] shrink-0"
              style={{ backgroundColor: inStroke }}
            />
            <div
              className={`w-[120px] rounded border bg-[var(--fs-surface)] overflow-hidden ${
                t?.q
                  ? 'border-emerald-500/80'
                  : running
                    ? 'border-[var(--fs-accent)]'
                    : 'border-[var(--fs-border-strong)]'
              }`}
            >
              <div className="h-[14px] px-1.5 flex items-center justify-between bg-[var(--fs-surface-alt)] border-b border-[var(--fs-border)] text-[9px] font-mono">
                <span className="font-bold text-[var(--fs-text-1)]">{node.kind}</span>
                <span
                  className={
                    t?.q
                      ? 'text-[var(--fs-ok-text)] font-semibold'
                      : running
                        ? 'text-[var(--fs-accent-text)] font-semibold'
                        : 'text-[var(--fs-text-4)]'
                  }
                >
                  {t?.q ? 'DONE' : running ? 'TIMING' : 'IDLE'}
                </span>
              </div>
              <div className="h-[14px] px-1.5 flex items-center justify-between text-[9px] font-mono font-semibold">
                <span className={powerIn ? 'text-[var(--fs-ok-text)]' : 'text-[var(--fs-text-3)]'}>IN</span>
                <span className={powerOut ? 'text-[var(--fs-ok-text)]' : 'text-[var(--fs-text-3)]'}>Q</span>
              </div>
              <div className="px-1.5 pb-1 pt-0.5 flex items-center justify-between text-[9.5px] font-mono tabular-nums border-t border-[var(--fs-border)]">
                <span className="text-[var(--fs-text-3)]">PT {node.presetMs}</span>
                <span className={t?.q ? 'text-[var(--fs-ok-text)] font-semibold' : 'text-[var(--fs-text-1)]'}>
                  {elapsed}ms
                </span>
              </div>
              <div className="h-[3px] w-full bg-[var(--fs-elevated)]">
                <div
                  className={`h-full transition-none ${
                    t?.q ? 'bg-emerald-500' : node.kind === 'TOF' ? 'bg-[var(--fs-accent)]' : 'bg-amber-500'
                  }`}
                  style={{ width: `${pct}%` }}
                />
              </div>
            </div>
            <div
              className="w-3.5 h-[2px] mt-[19px] shrink-0"
              style={{ backgroundColor: outStroke }}
            />
          </div>
        );
      }

      case 'CTU': {
        const c = memory.C[node.address];
        const cv = c?.count ?? 0;
        const pct = Math.min(100, Math.round((cv / Math.max(1, node.preset)) * 100));
        return (
          <div className="flex items-start w-[148px]">
            <div
              className="w-3.5 h-[2px] mt-[19px] shrink-0"
              style={{ backgroundColor: inStroke }}
            />
            <div
              className={`w-[120px] rounded border bg-[var(--fs-surface)] overflow-hidden ${
                c?.q ? 'border-emerald-500/80' : 'border-[var(--fs-border-strong)]'
              }`}
            >
              <div className="h-[14px] px-1.5 flex items-center justify-between bg-[var(--fs-surface-alt)] border-b border-[var(--fs-border)] text-[9px] font-mono">
                <span className="font-bold text-[var(--fs-text-1)]">CTU</span>
                <span className={c?.q ? 'text-[var(--fs-ok-text)] font-semibold' : 'text-[var(--fs-text-4)]'}>
                  {c?.q ? 'REACHED' : 'COUNT'}
                </span>
              </div>
              <div className="h-[14px] px-1.5 flex items-center justify-between text-[9px] font-mono font-semibold">
                <span className={powerIn ? 'text-[var(--fs-ok-text)]' : 'text-[var(--fs-text-3)]'}>CU</span>
                <span className={powerOut ? 'text-[var(--fs-ok-text)]' : 'text-[var(--fs-text-3)]'}>Q</span>
              </div>
              <div className="px-1.5 pb-1 pt-0.5 flex items-center justify-between text-[9.5px] font-mono tabular-nums border-t border-[var(--fs-border)]">
                <span className="text-[var(--fs-text-3)]">PV {node.preset}</span>
                <span className={c?.q ? 'text-[var(--fs-ok-text)] font-semibold' : 'text-[var(--fs-text-1)]'}>
                  CV {cv}
                </span>
              </div>
              <div className="h-[3px] w-full bg-[var(--fs-elevated)]">
                <div
                  className={`h-full transition-none ${c?.q ? 'bg-emerald-500' : 'bg-[var(--fs-accent)]'}`}
                  style={{ width: `${pct}%` }}
                />
              </div>
            </div>
            <div
              className="w-3.5 h-[2px] mt-[19px] shrink-0"
              style={{ backgroundColor: outStroke }}
            />
          </div>
        );
      }

      default:
        return null;
    }
  };

  return (
    <div
      draggable
      data-ladder-node={node.id}
      onDragStart={(e) => {
        e.stopPropagation();
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('application/x-plc-move-node', node.id);
        e.dataTransfer.setData('text/plain', node.id);
        onDragStartNode?.(node.id);
      }}
      onDragEnd={() => onDragEndNode?.()}
      onDragOver={(e) => {
        const types = Array.from(e.dataTransfer.types);
        if (
          types.includes('application/x-plc-move-node') ||
          types.includes('application/x-plc-kind')
        ) {
          e.preventDefault();
          e.stopPropagation();
          const rect = e.currentTarget.getBoundingClientRect();
          const side: 'before' | 'after' =
            e.clientX - rect.left < rect.width / 2 ? 'before' : 'after';
          onDragHoverNode?.(rungId, node.id, side);
        }
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
          onDragLeaveNode?.(node.id);
        }
      }}
      onDrop={(e) => {
        const types = Array.from(e.dataTransfer.types);
        if (
          types.includes('application/x-plc-move-node') ||
          types.includes('application/x-plc-kind')
        ) {
          e.preventDefault();
          e.stopPropagation();
          const rect = e.currentTarget.getBoundingClientRect();
          const side: 'before' | 'after' =
            e.clientX - rect.left < rect.width / 2 ? 'before' : 'after';
          onDropOnNode?.(rungId, node.id, side, e);
        }
      }}
      onClick={onClick}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onClick();
        }
      }}
      title={`Click to select ${node.kind} (${addr || node.kind}) · Drag onto any slot or rung to move`}
      className={`group relative flex flex-col items-center rounded transition-colors cursor-grab active:cursor-grabbing ${
        selected
          ? 'ring-2 ring-[var(--fs-accent)] bg-[var(--fs-accent-soft)]'
          : 'hover:bg-[var(--fs-elevated)]'
      }`}
    >
      {dropHintSide === 'before' && (
        <span
          aria-hidden="true"
          className="absolute -left-1 top-2 bottom-2 w-1 rounded-full bg-[var(--fs-accent)] pointer-events-none z-20"
        />
      )}
      {dropHintSide === 'after' && (
        <span
          aria-hidden="true"
          className="absolute -right-1 top-2 bottom-2 w-1 rounded-full bg-[var(--fs-accent)] pointer-events-none z-20"
        />
      )}
      {renderLabelBand(isBlock ? 'w-[148px]' : 'w-[72px]')}
      {renderGlyph()}
      {hasWarning && (
        <span
          title="PLC linter diagnostic on this node"
          className="absolute top-0.5 right-0.5 px-1 rounded bg-amber-500 text-[9px] font-mono font-bold text-white leading-tight"
        >
          !
        </span>
      )}
    </div>
  );
};

const LadderNodeView: React.FC<{
  node: LadderNode;
  rungId: string;
  memory: PLCMemory;
  telemetry: ScanTelemetry;
  warningNodeIds: Set<string>;
  symbolTable?: Record<string, string>;
  forces?: Record<string, ForceValue>;
  selectedNodeId: string | null;
  dropNodeHint?: { nodeId: string; side: 'before' | 'after' } | null;
  onSelectNode: (id: string) => void;
  onDragStartNode?: (nodeId: string) => void;
  onDragEndNode?: () => void;
  onDragHoverNode?: (rungId: string, nodeId: string, side: 'before' | 'after') => void;
  onDragLeaveNode?: (nodeId: string) => void;
  onDropOnNode?: (
    rungId: string,
    targetNodeId: string,
    side: 'before' | 'after',
    e: React.DragEvent<HTMLElement>
  ) => void;
}> = ({
  node,
  rungId,
  memory,
  telemetry,
  warningNodeIds,
  symbolTable,
  forces,
  selectedNodeId,
  dropNodeHint,
  onSelectNode,
  onDragStartNode,
  onDragEndNode,
  onDragHoverNode,
  onDragLeaveNode,
  onDropOnNode,
}) => {
  const power = telemetry.nodePower[node.id] ?? { in: false, out: false };

  if (node.kind === 'SERIES') {
    return (
      <div className="flex items-start">
        {node.children.map((child, idx) => {
          const childPower = telemetry.nodePower[child.id] ?? { in: false, out: false };
          return (
            <React.Fragment key={child.id}>
              {idx > 0 && (
                <div
                  className="h-[2px] w-3.5 shrink-0"
                  style={{
                    marginTop: WIRE_DATUM_TOP,
                    backgroundColor: wireColor(childPower.in),
                  }}
                />
              )}
              <LadderNodeView
                node={child}
                rungId={rungId}
                memory={memory}
                telemetry={telemetry}
                warningNodeIds={warningNodeIds}
                symbolTable={symbolTable}
                forces={forces}
                selectedNodeId={selectedNodeId}
                dropNodeHint={dropNodeHint}
                onSelectNode={onSelectNode}
                onDragStartNode={onDragStartNode}
                onDragEndNode={onDragEndNode}
                onDragHoverNode={onDragHoverNode}
                onDragLeaveNode={onDragLeaveNode}
                onDropOnNode={onDropOnNode}
              />
            </React.Fragment>
          );
        })}
      </div>
    );
  }

  if (node.kind === 'PARALLEL') {
    const branchRailInColor = wireColor(power.in);
    const branchRailOutColor = wireColor(power.out);

    return (
      <div className="flex flex-col">
        {node.branches.map((branch, idx) => {
          const isFirst = idx === 0;
          const isLast = idx === node.branches.length - 1;
          const bPower = telemetry.nodePower[branch.id] ?? { in: false, out: false };

          return (
            <div key={branch.id} className="flex items-stretch">
              <div className="relative w-3.5 shrink-0">
                {!isFirst && !isLast && (
                  <div
                    className="absolute top-0 bottom-0 left-0 w-[2px]"
                    style={{ backgroundColor: branchRailInColor }}
                  />
                )}
                {isFirst && !isLast && (
                  <div
                    className="absolute bottom-0 left-0 w-[2px]"
                    style={{ top: WIRE_DATUM_TOP, backgroundColor: branchRailInColor }}
                  />
                )}
                {!isFirst && isLast && (
                  <div
                    className="absolute top-0 left-0 w-[2px]"
                    style={{ height: WIRE_DATUM_TOP + 2, backgroundColor: branchRailInColor }}
                  />
                )}
                <div
                  className="absolute left-0 right-0 h-[2px]"
                  style={{ top: WIRE_DATUM_TOP, backgroundColor: wireColor(bPower.in) }}
                />
              </div>

              <div className={`flex items-start flex-1 ${isLast ? 'pb-0' : 'pb-2'}`}>
                <LadderNodeView
                  node={branch}
                  rungId={rungId}
                  memory={memory}
                  telemetry={telemetry}
                  warningNodeIds={warningNodeIds}
                  symbolTable={symbolTable}
                  forces={forces}
                  selectedNodeId={selectedNodeId}
                  dropNodeHint={dropNodeHint}
                  onSelectNode={onSelectNode}
                  onDragStartNode={onDragStartNode}
                  onDragEndNode={onDragEndNode}
                  onDragHoverNode={onDragHoverNode}
                  onDragLeaveNode={onDragLeaveNode}
                  onDropOnNode={onDropOnNode}
                />
                <div
                  className="h-[2px] flex-1 min-w-[12px]"
                  style={{
                    marginTop: WIRE_DATUM_TOP,
                    backgroundColor: wireColor(bPower.out),
                  }}
                />
              </div>

              <div className="relative w-3.5 shrink-0">
                {!isFirst && !isLast && (
                  <div
                    className="absolute top-0 bottom-0 right-0 w-[2px]"
                    style={{ backgroundColor: branchRailOutColor }}
                  />
                )}
                {isFirst && !isLast && (
                  <div
                    className="absolute bottom-0 right-0 w-[2px]"
                    style={{ top: WIRE_DATUM_TOP, backgroundColor: branchRailOutColor }}
                  />
                )}
                {!isFirst && isLast && (
                  <div
                    className="absolute top-0 right-0 w-[2px]"
                    style={{ height: WIRE_DATUM_TOP + 2, backgroundColor: branchRailOutColor }}
                  />
                )}
                <div
                  className="absolute left-0 right-0 h-[2px]"
                  style={{ top: WIRE_DATUM_TOP, backgroundColor: wireColor(bPower.out) }}
                />
              </div>
            </div>
          );
        })}
      </div>
    );
  }

  return (
    <LadderLeafSymbol
      node={node}
      rungId={rungId}
      powerIn={power.in}
      powerOut={power.out}
      memory={memory}
      symbolTable={symbolTable}
      forces={forces}
      hasWarning={warningNodeIds.has(node.id)}
      selected={selectedNodeId === node.id}
      dropHintSide={dropNodeHint?.nodeId === node.id ? dropNodeHint.side : null}
      onClick={() => onSelectNode(node.id)}
      onDragStartNode={onDragStartNode}
      onDragEndNode={onDragEndNode}
      onDragHoverNode={onDragHoverNode}
      onDragLeaveNode={onDragLeaveNode}
      onDropOnNode={onDropOnNode}
    />
  );
};

export const LadderEditor: React.FC<LadderEditorProps> = ({
  program,
  memory,
  telemetry,
  warnings,
  forces,
  plcRunning,
  components = [],
  simSnapshot = null,
  timingHistory = [],
  timingRecording = true,
  activeTab: controlledTab,
  onActiveTabChange,
  selectedNodeId: controlledSelectedNodeId,
  onSelectedNodeIdChange,
  watchConsoleOpen: controlledWatchConsoleOpen,
  onToggleWatchConsole,
  onChangeProgram,
  onTogglePlcRun,
  onSingleScan,
  onSetForce,
  onClearForces,
  onSetTimingRecording,
  onClearTimingHistory,
  onUpdateComponentProperties,
  onSelectCircuitComponent,
  onBuildDeployTo2D,
  plcTargets = [],
  activePlcTargetId = 'virtual',
  onSelectPlcTarget,
  physicalPlcTarget = false,
}) => {
  const [internalTab, setInternalTab] = useState<PlcSubTab>('ladder');
  const [internalSelectedNodeId, setInternalSelectedNodeId] = useState<string | null>(null);
  const [watchGroup, setWatchGroup] = useState<'all' | 'inputs' | 'outputs' | 'timers'>('all');
  const [watchOpen, setWatchOpen] = useState(false);
  const [internalWatchConsoleOpen, setInternalWatchConsoleOpen] = useState(true);
  const [dragHoverRungId, setDragHoverRungId] = useState<string | null>(null);
  const [draggingNodeId, setDraggingNodeId] = useState<string | null>(null);
  const [draggingRungId, setDraggingRungId] = useState<string | null>(null);
  const [dropRungHint, setDropRungHint] = useState<{
    rungId: string;
    position: 'before' | 'after';
  } | null>(null);
  const [dropNodeHint, setDropNodeHint] = useState<{
    nodeId: string;
    side: 'before' | 'after';
  } | null>(null);
  const [macroDropCanvasActive, setMacroDropCanvasActive] = useState(false);
  const [buildModalOpen, setBuildModalOpen] = useState(false);
  const [reportModalOpen, setReportModalOpen] = useState(false);

  const activeTab = controlledTab ?? internalTab;
  const setActiveTab = (next: PlcSubTab) => {
    if (onActiveTabChange) onActiveTabChange(next);
    else setInternalTab(next);
  };

  const selectedNodeId =
    controlledSelectedNodeId !== undefined ? controlledSelectedNodeId : internalSelectedNodeId;
  const setSelectedNodeId = (next: string | null) => {
    if (onSelectedNodeIdChange) onSelectedNodeIdChange(next);
    else setInternalSelectedNodeId(next);
  };

  const watchConsoleOpen =
    controlledWatchConsoleOpen !== undefined
      ? controlledWatchConsoleOpen
      : internalWatchConsoleOpen;
  const toggleWatchConsole = () => {
    if (onToggleWatchConsole) onToggleWatchConsole();
    else setInternalWatchConsoleOpen((v) => !v);
  };

  const warningNodeIds = useMemo(() => new Set(warnings.map((w) => w.nodeId)), [warnings]);

  const ioSummary = useMemo(() => {
    const devs = extractPhysicalIoDevices(components, simSnapshot);
    const conflictCount = Object.keys(detectIoAddressConflicts(devs)).length;
    const mappedCount = devs.filter((d) => Boolean(d.effectiveAddress)).length;
    return { total: devs.length, mappedCount, conflictCount };
  }, [components, simSnapshot]);

  const timingFaultCount = useMemo(
    () => analyzeTimingSequence(program, components, timingHistory).length,
    [program, components, timingHistory]
  );

  const warningsByRung = useMemo(() => {
    const map: Record<string, LintWarning[]> = {};
    for (const w of warnings) {
      if (!map[w.rungId]) map[w.rungId] = [];
      map[w.rungId].push(w);
    }
    return map;
  }, [warnings]);

  const selectedContext = useMemo(() => {
    if (!selectedNodeId) return null;
    for (const rung of program.rungs) {
      const node = findNodeInTree(rung.root, selectedNodeId);
      if (node) return { rung, node };
    }
    return null;
  }, [program, selectedNodeId]);

  const mutateSelectedRung = (fn: (root: LadderNode) => LadderNode | null) => {
    if (!selectedContext) return;
    const nextRungs = program.rungs
      .map((r) => {
        if (r.id !== selectedContext.rung.id) return r;
        const nextRoot = fn(r.root);
        return nextRoot ? { ...r, root: nextRoot } : null;
      })
      .filter((r): r is NonNullable<typeof r> => r !== null);
    onChangeProgram({ ...program, rungs: nextRungs });
  };

  const swapSelectedKind = (nextKind: LeafNode['kind']) => {
    if (!selectedContext) return;
    mutateSelectedRung((root) =>
      updateNodeInTree(root, selectedContext.node.id, (n) => {
        if (n.kind === 'SERIES' || n.kind === 'PARALLEL') return n;
        if (CONTACT_SWAP_KINDS.includes(n.kind) && CONTACT_SWAP_KINDS.includes(nextKind)) {
          return { ...n, kind: nextKind } as LadderNode;
        }
        if (COIL_SWAP_KINDS.includes(n.kind) && COIL_SWAP_KINDS.includes(nextKind)) {
          return { ...n, kind: nextKind } as LadderNode;
        }
        if (TIMER_SWAP_KINDS.includes(n.kind) && TIMER_SWAP_KINDS.includes(nextKind)) {
          return { ...n, kind: nextKind } as LadderNode;
        }
        return n;
      })
    );
  };

  const insertOrBranch = () => {
    if (!selectedContext) return;
    const { nextProgram, insertedNodeId } = insertPlcElementIntoProgram(
      program,
      'OR_BRANCH',
      selectedContext.node.id
    );
    onChangeProgram(nextProgram);
    setSelectedNodeId(insertedNodeId);
  };

  const handleMoveSelectedLeftRight = (direction: 'left' | 'right') => {
    if (!selectedContext) return;
    const res = moveNodeInTree(selectedContext.rung.root, selectedContext.node.id, direction);
    if (!res.moved) return;
    onChangeProgram({
      ...program,
      rungs: program.rungs.map((r) =>
        r.id === selectedContext.rung.id ? { ...r, root: res.nextRoot } : r
      ),
    });
  };

  const handleMoveSelectedRung = (direction: 'up' | 'down') => {
    if (!selectedContext) return;
    const nextProg = moveNodeToAdjacentRung(program, selectedContext.node.id, direction);
    if (nextProg !== program) {
      onChangeProgram(nextProg);
    }
  };

  const handleDropOnNode = (
    targetRungId: string,
    targetNodeId: string,
    side: 'before' | 'after',
    e: React.DragEvent<HTMLElement>
  ) => {
    setDragHoverRungId(null);
    setDropNodeHint(null);
    const movedNodeId = e.dataTransfer.getData('application/x-plc-move-node') || draggingNodeId;
    setDraggingNodeId(null);
    if (movedNodeId) {
      if (movedNodeId === targetNodeId) return;
      onChangeProgram(
        relocateNodeInProgram(program, movedNodeId, targetRungId, targetNodeId, side)
      );
      setSelectedNodeId(movedNodeId);
      return;
    }
    const kind = e.dataTransfer.getData('application/x-plc-kind') as PlcLibraryElementKind;
    if (!kind) return;
    const { nextProgram, insertedNodeId } = insertPlcElementIntoProgram(program, kind, null, {
      targetRungId,
      targetNodeId,
      insertPos: side,
    });
    onChangeProgram(nextProgram);
    setSelectedNodeId(insertedNodeId);
  };

  const updateSymbolAlias = (address: string, alias: string) => {
    const cleanAddr = address.trim().toUpperCase();
    if (!cleanAddr) return;
    const nextTable = { ...(program.symbolTable ?? {}) };
    if (alias.trim() === '') {
      delete nextTable[cleanAddr];
    } else {
      nextTable[cleanAddr] = alias;
    }
    onChangeProgram({ ...program, symbolTable: nextTable });
  };

  const activePhysicalPlc = physicalPlcTarget
    ? components.find((component) => component.id === activePlcTargetId)
    : undefined;
  const ioChannelCount = activePhysicalPlc?.type === 'plc_8i8o' ? 8 : 16;
  const inputChannels = Array.from(
    { length: ioChannelCount },
    (_, index) => `I${Math.floor(index / 8)}.${index % 8}`
  );
  const markerChannels = Array.from(
    { length: 16 },
    (_, index) => `M${Math.floor(index / 8)}.${index % 8}`
  );
  const outputChannels = Array.from(
    { length: ioChannelCount },
    (_, index) => `Q${Math.floor(index / 8)}.${index % 8}`
  );
  const activeForceCount = Object.values(forces).filter((mode) => mode !== 'AUTO').length;

  const visibleForceChannels =
    watchGroup === 'inputs'
      ? inputChannels
      : watchGroup === 'outputs'
        ? [...markerChannels, ...outputChannels]
        : watchGroup === 'timers'
          ? []
          : [...inputChannels.slice(0, 6), ...markerChannels.slice(0, 2), ...outputChannels.slice(0, 4)];

  const timerEntries = Object.entries(memory.T);
  const counterEntries = Object.entries(memory.C);

  const selectedLeaf =
    selectedContext &&
    selectedContext.node.kind !== 'SERIES' &&
    selectedContext.node.kind !== 'PARALLEL'
      ? selectedContext.node
      : null;

  const swapOptions = selectedLeaf
    ? CONTACT_SWAP_KINDS.includes(selectedLeaf.kind)
      ? CONTACT_SWAP_KINDS
      : COIL_SWAP_KINDS.includes(selectedLeaf.kind)
        ? COIL_SWAP_KINDS
        : TIMER_SWAP_KINDS.includes(selectedLeaf.kind)
          ? TIMER_SWAP_KINDS
          : null
    : null;

  const quickAddressChoices = useMemo(() => {
    const list: string[] = [];
    if (!selectedLeaf) return list;
    if (selectedLeaf.kind === 'TON' || selectedLeaf.kind === 'TOF') {
      return ['T1', 'T2', 'T3', 'T4'];
    }
    if (selectedLeaf.kind === 'CTU' || selectedLeaf.kind === 'CTU_RESET') {
      return ['C1', 'C2', 'C3', 'C4'];
    }
    if (isOutputNodeKind(selectedLeaf.kind)) {
      return [...outputChannels, ...markerChannels];
    }
    return [...inputChannels, ...markerChannels, ...outputChannels.slice(0, 4)];
  }, [selectedLeaf]);

  return (
    <div className="flex-1 flex flex-col min-h-0 bg-[var(--fs-bg)] text-[var(--fs-text-1)] overflow-hidden select-none">
      {/* Unified Single-Row PLC Header: Sub-View Switcher + Context Actions (uses top bar Run/Reset) */}
      <div className="h-11 px-3.5 bg-[var(--fs-surface)] border-b border-[var(--fs-border)] flex items-center justify-between gap-3 shrink-0">
        {/* Controller selector + clean segmented PLC mode tabs */}
        <div className="flex items-center gap-2 min-w-0">
          <label className="flex items-center gap-1.5 min-w-0">
            <span className="hidden xl:inline text-[10px] uppercase tracking-wide text-[var(--fs-text-4)] whitespace-nowrap">Controller</span>
            <select
              aria-label="PLC controller target"
              data-testid="plc-controller-target"
              value={activePlcTargetId}
              onChange={(event) => onSelectPlcTarget?.(event.target.value)}
              className="h-8 max-w-[190px] px-2 rounded-md border border-[var(--fs-border)] bg-[var(--fs-surface-alt)] text-[11px] font-medium text-[var(--fs-text-1)] outline-none focus:border-[var(--fs-accent)]"
            >
              <option value="virtual">Virtual PLC · Default</option>
              {plcTargets.map((target) => (
                <option key={target.id} value={target.id}>
                  {target.name} · {target.modelLabel}
                </option>
              ))}
            </select>
          </label>
          {physicalPlcTarget && (
            <span className="hidden lg:inline-flex items-center px-1.5 py-1 rounded border border-[var(--fs-accent-border)] bg-[var(--fs-accent-soft)] text-[9px] font-semibold tracking-wide text-[var(--fs-accent-text)] whitespace-nowrap">
              SCHEMATIC PLC
            </span>
          )}
          <div className="flex items-center p-0.5 bg-[var(--fs-surface-alt)] border border-[var(--fs-border)] rounded-md shrink-0">
          <button
            type="button"
            onClick={() => setActiveTab('ladder')}
            aria-pressed={activeTab === 'ladder'}
            className={`flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === 'ladder'
                ? 'bg-[var(--fs-accent)] text-white shadow-xs'
                : 'text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)]'
            }`}
          >
            <Cpu className="w-3.5 h-3.5 shrink-0" />
            <span>Ladder Diagram</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('io_mapping')}
            aria-pressed={activeTab === 'io_mapping'}
            className={`flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === 'io_mapping'
                ? 'bg-[var(--fs-accent)] text-white shadow-xs'
                : 'text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)]'
            }`}
          >
            <Cable className="w-3.5 h-3.5 shrink-0" />
            <span>I/O Mapping</span>
            {ioSummary.total > 0 && (
              <span
                className={`font-mono tabular-nums text-[10px] ${
                  activeTab === 'io_mapping'
                    ? 'text-white/90'
                    : ioSummary.conflictCount > 0
                      ? 'text-[var(--fs-err-text)] font-semibold'
                      : 'text-[var(--fs-text-4)]'
                }`}
              >
                {ioSummary.mappedCount}/{ioSummary.total}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('timing')}
            aria-pressed={activeTab === 'timing'}
            className={`flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === 'timing'
                ? 'bg-[var(--fs-accent)] text-white shadow-xs'
                : 'text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)]'
            }`}
          >
            <Activity className="w-3.5 h-3.5 shrink-0" />
            <span>Timing Diagram</span>
            {timingFaultCount > 0 && (
              <span
                className={`font-mono tabular-nums text-[10px] font-semibold ${
                  activeTab === 'timing' ? 'text-white' : 'text-[var(--fs-err-text)]'
                }`}
              >
                {timingFaultCount}
              </span>
            )}
          </button>
          </div>
        </div>

        {/* Right: Build to 2D & Ladder Canvas Controls */}
        <div className="flex items-center gap-2 min-w-0">
          {activeTab === 'ladder' && (
            <>
              <span className="hidden md:inline text-[11px] font-mono tabular-nums text-[var(--fs-text-4)] whitespace-nowrap">
                {program.rungs.length} {program.rungs.length === 1 ? 'rung' : 'rungs'}
              </span>
              <button
                type="button"
                onClick={() => {
                  const nextRung = createEmptyRung(program.rungs.length);
                  onChangeProgram({
                    ...program,
                    rungs: [...program.rungs, nextRung],
                  });
                  setSelectedNodeId(findFirstLeafNodeId(nextRung.root));
                }}
                className="flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-[var(--fs-accent-text)] bg-[var(--fs-accent-soft)] hover:bg-[var(--fs-elevated)] border border-[var(--fs-accent-border)] rounded whitespace-nowrap shrink-0 cursor-pointer transition-colors"
              >
                <Plus className="w-3.5 h-3.5 shrink-0" />
                <span>Add Rung</span>
              </button>
              <button
                type="button"
                onClick={() => setWatchOpen((v) => !v)}
                title={watchOpen ? 'Hide I/O Force side drawer' : 'Show I/O Force side drawer'}
                className="flex items-center gap-1 px-2 py-1 text-xs text-[var(--fs-text-2)] hover:text-[var(--fs-text-1)] bg-[var(--fs-surface-alt)] hover:bg-[var(--fs-elevated)] border border-[var(--fs-border)] rounded whitespace-nowrap shrink-0 cursor-pointer transition-colors"
              >
                {watchOpen ? (
                  <PanelRightClose className="w-3.5 h-3.5" />
                ) : (
                  <PanelRightOpen className="w-3.5 h-3.5" />
                )}
                <span className="hidden lg:inline">I/O Force</span>
              </button>
            </>
          )}
          <button
            type="button"
            data-testid="plc-export-report-btn"
            onClick={() => setReportModalOpen(true)}
            title="Export complete PLC program state, tag cross-reference list, and variable memory table as PDF or CSV"
            className="flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-[var(--fs-text-2)] hover:text-[var(--fs-text-1)] bg-[var(--fs-surface-alt)] hover:bg-[var(--fs-elevated)] border border-[var(--fs-border)] rounded whitespace-nowrap shrink-0 cursor-pointer transition-colors"
          >
            <FileText className="w-3.5 h-3.5 shrink-0" />
            <span className="hidden sm:inline">Export Report</span>
          </button>
          <button
            type="button"
            onClick={() => setBuildModalOpen(true)}
            title="Compile ladder logic and build PLC onto the 2D pneumatic or hydraulic canvas"
            className="flex items-center gap-1.5 px-3 py-1 text-xs font-semibold text-white bg-[var(--fs-accent)] hover:bg-[var(--fs-accent-hover)] rounded shadow-xs whitespace-nowrap shrink-0 cursor-pointer transition-colors"
          >
            <Hammer className="w-3.5 h-3.5 shrink-0" />
            <span>Build</span>
          </button>
        </div>
      </div>

      {physicalPlcTarget && (
        <div
          data-testid="plc-physical-force-warning"
          className="flex items-start gap-2 px-3 py-1.5 border-b border-amber-500/30 bg-amber-500/5 text-amber-700 dark:text-amber-300 text-[11px] shrink-0"
        >
          <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
          <span>
            Simulation-only forces for this PLC. They take effect on the next simulation step and clear on PLC power loss, rejected scans, or Clear All.
          </span>
        </div>
      )}

      {telemetry.error && (
        <div
          role="alert"
          className="flex items-start gap-2 px-3 py-2 border-b border-[var(--fs-err-border)] bg-[var(--fs-err-soft)] text-[var(--fs-err-text)] text-xs shrink-0"
        >
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <div className="min-w-0 flex-1">
            <div className="font-semibold">PLC scan rejected — outputs forced low</div>
            <div className="font-mono break-words opacity-90">{telemetry.error}</div>
          </div>
        </div>
      )}

      <div className="flex-1 flex flex-col min-h-0 overflow-hidden">

      {activeTab === 'io_mapping' ? (
        <PlcIoMappingDashboard
          program={program}
          memory={memory}
          forces={forces}
          components={components}
          simSnapshot={simSnapshot}
          controllerId={physicalPlcTarget ? activePlcTargetId : undefined}
          onChangeProgram={onChangeProgram}
          onSetForce={onSetForce}
          onUpdateComponentProperties={onUpdateComponentProperties}
          onSelectCircuitComponent={onSelectCircuitComponent}
          onOpenBuildModal={() => setBuildModalOpen(true)}
          onJumpToLadderNode={(nodeId) => {
            setActiveTab('ladder');
            setSelectedNodeId(nodeId);
          }}
        />
      ) : activeTab === 'timing' ? (
        <PlcTimingDiagramView
          program={program}
          components={components}
          forces={forces}
          plcRunning={plcRunning}
          timingHistory={timingHistory}
          timingRecording={timingRecording}
          onSetTimingRecording={(rec) => onSetTimingRecording?.(rec)}
          onClearTimingHistory={() => onClearTimingHistory?.()}
          onTogglePlcRun={() => onTogglePlcRun?.()}
          onSingleScan={() => onSingleScan?.()}
          onJumpToLadderRung={(rungId) => {
            const rung = program.rungs.find((r) => r.id === rungId);
            setActiveTab('ladder');
            setSelectedNodeId(rung ? findFirstLeafNodeId(rung.root) : null);
          }}
        />
      ) : (
        /* Main Split: Ladder Diagram Canvas + Optional Right I/O Watch & Force Drawer */
        <div className="flex-1 flex min-h-0 overflow-hidden">
          <div
            data-testid="ladder-canvas-dropzone"
            onDragOver={(e) => {
              const types = Array.from(e.dataTransfer.types);
              if (types.includes('application/x-plc-macro')) {
                e.preventDefault();
                e.dataTransfer.dropEffect = 'copy';
                if (!macroDropCanvasActive) setMacroDropCanvasActive(true);
              }
            }}
            onDragLeave={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                setMacroDropCanvasActive(false);
              }
            }}
            onDrop={(e) => {
              const macroId = e.dataTransfer.getData('application/x-plc-macro');
              if (!macroId) return;
              e.preventDefault();
              setMacroDropCanvasActive(false);
              setDropRungHint(null);
              const { nextProgram, firstInsertedNodeId } = insertPlcMacroIntoProgram(
                program,
                macroId
              );
              onChangeProgram(nextProgram);
              if (firstInsertedNodeId) setSelectedNodeId(firstInsertedNodeId);
            }}
            className="flex-1 overflow-auto p-4 space-y-3"
          >
            {/* Contextual Selected Element Inspector */}
            {selectedLeaf && selectedContext ? (
              <div className="rounded-md bg-[var(--fs-surface)] border border-[var(--fs-accent-border)] px-3 py-2 flex flex-wrap items-center gap-2 text-xs">
                <span className="font-mono text-[11px] text-[var(--fs-text-3)]">
                  Selected <strong className="text-[var(--fs-accent-text)]">{selectedLeaf.kind}</strong>
                </span>

                {swapOptions && (
                  <select
                    aria-label="Swap instruction type"
                    value={selectedLeaf.kind}
                    onChange={(e) => swapSelectedKind(e.target.value as LeafNode['kind'])}
                    className="bg-[var(--fs-input)] border border-[var(--fs-border)] rounded px-1.5 py-1 font-mono text-[11px] text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)] cursor-pointer"
                  >
                    {swapOptions.map((k) => (
                      <option key={k} value={k}>
                        {k}
                      </option>
                    ))}
                  </select>
                )}

                {'address' in selectedLeaf && (
                  <>
                    <input
                      type="text"
                      list="ladder-addr-suggestions"
                      value={selectedLeaf.address}
                      onChange={(e) => {
                        const val = e.target.value.toUpperCase();
                        mutateSelectedRung((root) =>
                          updateNodeInTree(root, selectedLeaf.id, (n) =>
                            'address' in n ? { ...n, address: val } : n
                          )
                        );
                      }}
                      aria-label="PLC node address"
                      className="w-20 bg-[var(--fs-input)] border border-[var(--fs-border)] rounded px-2 py-1 font-mono text-xs text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)]"
                    />
                    <datalist id="ladder-addr-suggestions">
                      {quickAddressChoices.map((addr) => (
                        <option key={addr} value={addr}>
                          {program.symbolTable?.[addr] ?? addr}
                        </option>
                      ))}
                    </datalist>
                    <input
                      type="text"
                      placeholder="Tag name (e.g. START_PB)..."
                      aria-label="Symbol table alias"
                      value={program.symbolTable?.[selectedLeaf.address] ?? ''}
                      onChange={(e) => updateSymbolAlias(selectedLeaf.address, e.target.value)}
                      className="w-40 bg-[var(--fs-input)] border border-[var(--fs-border)] rounded px-2 py-1 font-mono text-[11px] text-[var(--fs-accent-text)] placeholder:text-[var(--fs-text-4)] focus:outline-none focus:border-[var(--fs-accent)]"
                    />
                  </>
                )}

                {(selectedLeaf.kind === 'TON' || selectedLeaf.kind === 'TOF') && (
                  <label className="flex items-center gap-1 text-[11px] text-[var(--fs-text-3)]">
                    <span>PT (ms):</span>
                    <input
                      type="number"
                      step={100}
                      min={10}
                      value={selectedLeaf.presetMs}
                      onChange={(e) => {
                        const ms = Math.max(10, Number(e.target.value) || 100);
                        mutateSelectedRung((root) =>
                          updateNodeInTree(root, selectedLeaf.id, (n) =>
                            n.kind === 'TON' || n.kind === 'TOF' ? { ...n, presetMs: ms } : n
                          )
                        );
                      }}
                      className="w-20 bg-[var(--fs-input)] border border-[var(--fs-border)] rounded px-1.5 py-1 font-mono text-xs text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)]"
                    />
                  </label>
                )}

                {selectedLeaf.kind === 'CTU' && (
                  <label className="flex items-center gap-1 text-[11px] text-[var(--fs-text-3)]">
                    <span>Preset (PV):</span>
                    <input
                      type="number"
                      min={1}
                      value={selectedLeaf.preset}
                      onChange={(e) => {
                        const pv = Math.max(1, Number(e.target.value) || 1);
                        mutateSelectedRung((root) =>
                          updateNodeInTree(root, selectedLeaf.id, (n) =>
                            n.kind === 'CTU' ? { ...n, preset: pv } : n
                          )
                        );
                      }}
                      className="w-16 bg-[var(--fs-input)] border border-[var(--fs-border)] rounded px-1.5 py-1 font-mono text-xs text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)]"
                    />
                  </label>
                )}

                <div className="ml-auto flex items-center gap-1.5 flex-wrap">
                  <div className="flex items-center gap-0.5 bg-[var(--fs-surface-alt)] border border-[var(--fs-border)] rounded p-0.5">
                    <button
                      type="button"
                      onClick={() => handleMoveSelectedLeftRight('left')}
                      title="Move selected element left within rung"
                      aria-label="Move element left"
                      className="p-1 rounded text-[var(--fs-text-2)] hover:text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated)] cursor-pointer transition-colors"
                    >
                      <ArrowLeft className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleMoveSelectedLeftRight('right')}
                      title="Move selected element right within rung"
                      aria-label="Move element right"
                      className="p-1 rounded text-[var(--fs-text-2)] hover:text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated)] cursor-pointer transition-colors"
                    >
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                    {program.rungs.length > 1 && (
                      <>
                        <button
                          type="button"
                          onClick={() => handleMoveSelectedRung('up')}
                          title="Move selected element to rung above"
                          aria-label="Move element to rung above"
                          className="p-1 rounded text-[var(--fs-text-2)] hover:text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated)] cursor-pointer transition-colors"
                        >
                          <ArrowUp className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleMoveSelectedRung('down')}
                          title="Move selected element to rung below"
                          aria-label="Move element to rung below"
                          className="p-1 rounded text-[var(--fs-text-2)] hover:text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated)] cursor-pointer transition-colors"
                        >
                          <ArrowDown className="w-3.5 h-3.5" />
                        </button>
                      </>
                    )}
                  </div>

                  {!isOutputNodeKind(selectedLeaf.kind) && (
                    <button
                      type="button"
                      onClick={insertOrBranch}
                      title="Wrap selected contact in a parallel OR branch"
                      className="flex items-center gap-1 px-2 py-1 rounded bg-[var(--fs-surface-alt)] hover:bg-[var(--fs-elevated)] border border-[var(--fs-border)] text-[var(--fs-accent-text)] font-medium text-[11px] cursor-pointer transition-colors"
                    >
                      <GitBranch className="w-3 h-3" />
                      <span>Add OR Branch</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      mutateSelectedRung((root) => removeNodeFromTree(root, selectedLeaf.id));
                      setSelectedNodeId(null);
                    }}
                    title="Delete selected ladder element"
                    className="flex items-center gap-1 px-2 py-1 rounded text-[var(--fs-err-text)] hover:bg-rose-500/12 border border-transparent hover:border-rose-500/35 text-[11px] cursor-pointer transition-colors"
                  >
                    <Trash2 className="w-3 h-3" />
                    <span>Delete</span>
                  </button>
                </div>
              </div>
            ) : (
              <div className="px-3 py-2 rounded-md bg-[var(--fs-surface)] border border-[var(--fs-border)] text-xs text-[var(--fs-text-3)] flex items-center justify-between gap-2">
                <span>
                  Click or drag instructions &amp; <strong className="text-[var(--fs-text-1)] font-medium">Ladder Macros</strong> from the left <strong className="text-[var(--fs-text-1)] font-medium">PLC Library</strong> onto any rung, drag a rung&apos;s grip handle to reorder, or press <strong className="text-[var(--fs-text-1)] font-medium">Build</strong> to generate 2D components.
                </span>
              </div>
            )}

            {/* IEC 61131-3 Ladder Network Canvas */}
            <div className="space-y-3">
              {program.rungs.map((rung, idx) => {
                const rootPower = telemetry.nodePower[rung.root.id] ?? { in: true, out: false };
                const rungWarnings = warningsByRung[rung.id] ?? [];
                const { leftNode, rightOutputs } = splitTrailingOutputs(rung.root);
                const lastLeftPower = leftNode
                  ? (telemetry.nodePower[leftNode.id]?.out ?? false)
                  : true;
                const isDropTarget = dragHoverRungId === rung.id;
                const isDraggingThisRung = draggingRungId === rung.id;
                const rungDropPos =
                  dropRungHint?.rungId === rung.id && draggingRungId !== rung.id
                    ? dropRungHint.position
                    : null;

                return (
                  <div
                    key={rung.id}
                    data-ladder-rung={rung.id}
                    onDragOver={(e) => {
                      const types = Array.from(e.dataTransfer.types);
                      if (
                        types.includes('application/x-plc-move-rung') ||
                        draggingRungId
                      ) {
                        e.preventDefault();
                        e.stopPropagation();
                        e.dataTransfer.dropEffect = 'move';
                        const rect = e.currentTarget.getBoundingClientRect();
                        const position: 'before' | 'after' =
                          e.clientY - rect.top < rect.height / 2 ? 'before' : 'after';
                        if (dragHoverRungId) setDragHoverRungId(null);
                        if (
                          dropRungHint?.rungId !== rung.id ||
                          dropRungHint?.position !== position
                        ) {
                          setDropRungHint({ rungId: rung.id, position });
                        }
                        return;
                      }
                      if (types.includes('application/x-plc-macro')) {
                        e.preventDefault();
                        e.stopPropagation();
                        e.dataTransfer.dropEffect = 'copy';
                        const rect = e.currentTarget.getBoundingClientRect();
                        const position: 'before' | 'after' =
                          e.clientY - rect.top < rect.height / 2 ? 'before' : 'after';
                        if (dragHoverRungId) setDragHoverRungId(null);
                        if (
                          dropRungHint?.rungId !== rung.id ||
                          dropRungHint?.position !== position
                        ) {
                          setDropRungHint({ rungId: rung.id, position });
                        }
                        if (!macroDropCanvasActive) setMacroDropCanvasActive(true);
                        return;
                      }
                      if (
                        types.includes('application/x-plc-kind') ||
                        types.includes('application/x-plc-move-node')
                      ) {
                        e.preventDefault();
                        e.dataTransfer.dropEffect = types.includes('application/x-plc-move-node')
                          ? 'move'
                          : 'copy';
                        if (dragHoverRungId !== rung.id) setDragHoverRungId(rung.id);
                      }
                    }}
                    onDragLeave={(e) => {
                      if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                        if (dragHoverRungId === rung.id) setDragHoverRungId(null);
                        if (dropRungHint?.rungId === rung.id) setDropRungHint(null);
                      }
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      const macroId = e.dataTransfer.getData('application/x-plc-macro');
                      if (macroId) {
                        const rect = e.currentTarget.getBoundingClientRect();
                        const fallbackPos: 'before' | 'after' =
                          e.clientY - rect.top < rect.height / 2 ? 'before' : 'after';
                        const pos =
                          dropRungHint?.rungId === rung.id ? dropRungHint.position : fallbackPos;
                        setMacroDropCanvasActive(false);
                        setDropRungHint(null);
                        setDragHoverRungId(null);
                        const { nextProgram, firstInsertedNodeId } = insertPlcMacroIntoProgram(
                          program,
                          macroId,
                          { targetRungId: rung.id, position: pos }
                        );
                        onChangeProgram(nextProgram);
                        if (firstInsertedNodeId) setSelectedNodeId(firstInsertedNodeId);
                        return;
                      }

                      const movedRungId =
                        e.dataTransfer.getData('application/x-plc-move-rung') || draggingRungId;
                      if (movedRungId) {
                        const rect = e.currentTarget.getBoundingClientRect();
                        const fallbackPos: 'before' | 'after' =
                          e.clientY - rect.top < rect.height / 2 ? 'before' : 'after';
                        const pos =
                          dropRungHint?.rungId === rung.id ? dropRungHint.position : fallbackPos;
                        setDraggingRungId(null);
                        setDropRungHint(null);
                        setDragHoverRungId(null);
                        const nextRungs = reorderRung(program.rungs, movedRungId, rung.id, pos);
                        if (nextRungs !== program.rungs) {
                          onChangeProgram({ ...program, rungs: nextRungs });
                        }
                        return;
                      }

                      setDragHoverRungId(null);
                      setDropNodeHint(null);
                      const movedId =
                        e.dataTransfer.getData('application/x-plc-move-node') || draggingNodeId;
                      setDraggingNodeId(null);
                      if (movedId) {
                        onChangeProgram(relocateNodeInProgram(program, movedId, rung.id));
                        setSelectedNodeId(movedId);
                        return;
                      }
                      const kind = e.dataTransfer.getData('application/x-plc-kind') as PlcLibraryElementKind;
                      if (!kind) return;
                      const { nextProgram, insertedNodeId } = insertPlcElementIntoProgram(
                        program,
                        kind,
                        null,
                        { targetRungId: rung.id }
                      );
                      onChangeProgram(nextProgram);
                      setSelectedNodeId(insertedNodeId);
                    }}
                    className={`relative rounded-md bg-[var(--fs-surface)] border transition-colors ${
                      isDraggingThisRung
                        ? 'opacity-55 border-dashed border-[var(--fs-accent)]'
                        : isDropTarget
                          ? 'border-[var(--fs-accent)] ring-2 ring-[var(--fs-accent-soft)]'
                          : rungDropPos
                            ? 'border-[var(--fs-accent-border)]'
                            : 'border-[var(--fs-border)]'
                    }`}
                  >
                    {rungDropPos === 'before' && (
                      <div
                        data-rung-drop-indicator="before"
                        aria-hidden="true"
                        className="absolute -top-2 left-1 right-1 h-1 rounded-full bg-[var(--fs-accent)] shadow-sm pointer-events-none z-20"
                      />
                    )}
                    {rungDropPos === 'after' && (
                      <div
                        data-rung-drop-indicator="after"
                        aria-hidden="true"
                        className="absolute -bottom-2 left-1 right-1 h-1 rounded-full bg-[var(--fs-accent)] shadow-sm pointer-events-none z-20"
                      />
                    )}
                    {/* Network Header Band */}
                    <div className="px-3 py-1.5 bg-[var(--fs-surface-alt)] border-b border-[var(--fs-border)] rounded-t-md flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 flex-1 min-w-0">
                        <div
                          role="button"
                          tabIndex={0}
                          draggable={program.rungs.length > 1}
                          data-rung-drag-handle={rung.id}
                          aria-label={`Drag to reorder Network ${idx + 1}`}
                          title={
                            program.rungs.length > 1
                              ? `Drag to reorder NW ${String(idx + 1).padStart(2, '0')} (or press ↑ / ↓)`
                              : 'Network 01'
                          }
                          onDragStart={(e) => {
                            if (program.rungs.length <= 1) return;
                            e.stopPropagation();
                            e.dataTransfer.effectAllowed = 'move';
                            e.dataTransfer.setData('application/x-plc-move-rung', rung.id);
                            e.dataTransfer.setData('text/plain', rung.id);
                            setDraggingRungId(rung.id);
                            setDragHoverRungId(null);
                            setDropNodeHint(null);
                          }}
                          onDragEnd={() => {
                            setDraggingRungId(null);
                            setDropRungHint(null);
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'ArrowUp' && idx > 0) {
                              e.preventDefault();
                              onChangeProgram({
                                ...program,
                                rungs: moveRung(program.rungs, rung.id, 'up'),
                              });
                            } else if (e.key === 'ArrowDown' && idx < program.rungs.length - 1) {
                              e.preventDefault();
                              onChangeProgram({
                                ...program,
                                rungs: moveRung(program.rungs, rung.id, 'down'),
                              });
                            }
                          }}
                          className={`flex items-center gap-1 font-mono tabular-nums text-[11px] font-semibold text-[var(--fs-text-2)] bg-[var(--fs-elevated)] border border-[var(--fs-border)] px-1.5 py-0.5 rounded shrink-0 transition-colors ${
                            program.rungs.length > 1
                              ? 'cursor-grab active:cursor-grabbing hover:border-[var(--fs-accent)] hover:text-[var(--fs-text-1)]'
                              : ''
                          }`}
                        >
                          {program.rungs.length > 1 && (
                            <GripVertical className="w-3 h-3 text-[var(--fs-text-4)] shrink-0" />
                          )}
                          <span>NW {String(idx + 1).padStart(2, '0')}</span>
                        </div>
                        <input
                          type="text"
                          aria-label={`Network ${idx + 1} comment`}
                          value={rung.comment ?? ''}
                          placeholder="Describe what this rung does..."
                          onChange={(e) =>
                            onChangeProgram({
                              ...program,
                              rungs: program.rungs.map((r) =>
                                r.id === rung.id ? { ...r, comment: e.target.value } : r
                              ),
                            })
                          }
                          className="text-xs font-medium text-[var(--fs-text-1)] placeholder:text-[var(--fs-text-4)] bg-transparent border border-transparent hover:border-[var(--fs-border)] focus:border-[var(--fs-accent)] focus:bg-[var(--fs-input)] rounded px-1.5 py-0.5 focus:outline-none flex-1 min-w-[120px]"
                        />
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        {rungWarnings.length > 0 && (
                          <span className="text-[10.5px] font-mono text-[var(--fs-warn-text)] flex items-center gap-1">
                            <AlertTriangle className="w-3 h-3" />
                            <span>{rungWarnings.length}</span>
                          </span>
                        )}
                        <span
                          className={`text-[10px] font-mono tabular-nums font-semibold ${
                            rootPower.out ? 'text-[var(--fs-ok-text)]' : 'text-[var(--fs-text-4)]'
                          }`}
                        >
                          {rootPower.out ? 'ENERGIZED' : 'IDLE'}
                        </span>
                        <div className="flex items-center gap-0.5">
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() =>
                              onChangeProgram({
                                ...program,
                                rungs: moveRung(program.rungs, rung.id, 'up'),
                              })
                            }
                            title="Move rung up"
                            className="p-1 text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)] disabled:opacity-30 cursor-pointer"
                          >
                            <ArrowUp className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={idx === program.rungs.length - 1}
                            onClick={() =>
                              onChangeProgram({
                                ...program,
                                rungs: moveRung(program.rungs, rung.id, 'down'),
                              })
                            }
                            title="Move rung down"
                            className="p-1 text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)] disabled:opacity-30 cursor-pointer"
                          >
                            <ArrowDown className="w-3.5 h-3.5" />
                          </button>
                          {program.rungs.length > 1 && (
                            <button
                              type="button"
                              onClick={() =>
                                onChangeProgram({
                                  ...program,
                                  rungs: program.rungs.filter((r) => r.id !== rung.id),
                                })
                              }
                              title="Delete rung"
                              className="p-1 text-[var(--fs-text-3)] hover:text-[var(--fs-err-text)] cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Schematic Rung Body with +24V & 0V Power Busbars */}
                    <div className="px-3.5 py-3 overflow-x-auto bg-[var(--fs-bg)] rounded-b-md">
                      <div className="flex items-stretch min-w-max w-full">
                        {/* Left Power Bus (+24V) */}
                        <div className="flex flex-col items-center shrink-0">
                          <div className="w-[3px] flex-1 bg-emerald-500 rounded-xs" />
                        </div>

                        {/* Horizontal Bus Wire & Schematic Row */}
                        <div className="flex items-start flex-1 min-w-0">
                          <div
                            className="h-[2px] w-3.5 bg-emerald-500 shrink-0"
                            style={{ marginTop: WIRE_DATUM_TOP }}
                          />

                          {leftNode && (
                            <LadderNodeView
                              node={leftNode}
                              rungId={rung.id}
                              memory={memory}
                              telemetry={telemetry}
                              warningNodeIds={warningNodeIds}
                              symbolTable={program.symbolTable}
                              forces={forces}
                              selectedNodeId={selectedNodeId}
                              dropNodeHint={dropNodeHint}
                              onSelectNode={setSelectedNodeId}
                              onDragStartNode={setDraggingNodeId}
                              onDragEndNode={() => {
                                setDraggingNodeId(null);
                                setDropNodeHint(null);
                                setDragHoverRungId(null);
                              }}
                              onDragHoverNode={(rId, nId, side) => {
                                setDragHoverRungId(rId);
                                setDropNodeHint({ nodeId: nId, side });
                              }}
                              onDragLeaveNode={(nId) => {
                                setDropNodeHint((cur) => (cur?.nodeId === nId ? null : cur));
                              }}
                              onDropOnNode={handleDropOnNode}
                            />
                          )}

                          <div
                            className="h-[2px] flex-1 min-w-[28px]"
                            style={{
                              marginTop: WIRE_DATUM_TOP,
                              backgroundColor: wireColor(lastLeftPower),
                            }}
                          />

                          {rightOutputs.length > 0 && (
                            <div className="flex items-start shrink-0">
                              {rightOutputs.map((outNode, outIdx) => {
                                const outPow = telemetry.nodePower[outNode.id] ?? {
                                  in: false,
                                  out: false,
                                };
                                return (
                                  <React.Fragment key={outNode.id}>
                                    {outIdx > 0 && (
                                      <div
                                        className="h-[2px] w-3 shrink-0"
                                        style={{
                                          marginTop: WIRE_DATUM_TOP,
                                          backgroundColor: wireColor(outPow.in),
                                        }}
                                      />
                                    )}
                                    <LadderNodeView
                                      node={outNode}
                                      rungId={rung.id}
                                      memory={memory}
                                      telemetry={telemetry}
                                      warningNodeIds={warningNodeIds}
                                      symbolTable={program.symbolTable}
                                      forces={forces}
                                      selectedNodeId={selectedNodeId}
                                      dropNodeHint={dropNodeHint}
                                      onSelectNode={setSelectedNodeId}
                                      onDragStartNode={setDraggingNodeId}
                                      onDragEndNode={() => {
                                        setDraggingNodeId(null);
                                        setDropNodeHint(null);
                                        setDragHoverRungId(null);
                                      }}
                                      onDragHoverNode={(rId, nId, side) => {
                                        setDragHoverRungId(rId);
                                        setDropNodeHint({ nodeId: nId, side });
                                      }}
                                      onDragLeaveNode={(nId) => {
                                        setDropNodeHint((cur) =>
                                          cur?.nodeId === nId ? null : cur
                                        );
                                      }}
                                      onDropOnNode={handleDropOnNode}
                                    />
                                  </React.Fragment>
                                );
                              })}
                              <div
                                className="h-[2px] w-3 shrink-0"
                                style={{
                                  marginTop: WIRE_DATUM_TOP,
                                  backgroundColor: wireColor(rootPower.out),
                                }}
                              />
                            </div>
                          )}
                        </div>

                        {/* Right Return Bus (0V) */}
                        <div className="flex flex-col items-center shrink-0">
                          <div className="w-[3px] flex-1 bg-[var(--fs-border-strong)] rounded-xs" />
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Dedicated Drop Target at Bottom of Ladder Canvas for Ladder Macros & New Networks */}
            <div
              data-testid="ladder-macro-dropzone"
              className={`rounded-md border border-dashed px-4 py-2.5 text-center text-[11px] transition-colors ${
                macroDropCanvasActive
                  ? 'border-[var(--fs-accent)] bg-[var(--fs-accent-soft)] text-[var(--fs-accent-text)] font-medium'
                  : 'border-[var(--fs-border)] bg-[var(--fs-surface)]/60 text-[var(--fs-text-4)]'
              }`}
            >
              Drop a <strong className="text-[var(--fs-text-2)] font-medium">Ladder Macro</strong> here (or onto any rung) to append pre-built control rungs
            </div>

            {/* Linter Diagnostics */}
            {warnings.length > 0 && (
              <div className="rounded-md bg-amber-500/10 border border-amber-500/35 p-3 space-y-1">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--fs-warn-text)]">
                  <AlertTriangle className="w-3.5 h-3.5" />
                  <span>PLC Linter Diagnostics ({warnings.length})</span>
                </div>
                {warnings.map((w, i) => (
                  <button
                    key={i}
                    type="button"
                    onClick={() => setSelectedNodeId(w.nodeId)}
                    className="block w-full text-left text-[11px] text-[var(--fs-text-2)] hover:text-[var(--fs-text-1)] cursor-pointer"
                  >
                    • {w.severity === 'error' ? '[ERR] ' : ''}
                    {w.message}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Right Docked I/O Watch & Force Table */}
          {watchOpen && (
            <div className="w-[244px] shrink-0 bg-[var(--fs-surface)] border-l border-[var(--fs-border)] flex flex-col overflow-hidden">
              <div className="p-2.5 border-b border-[var(--fs-border)] bg-[var(--fs-surface-alt)] space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-[var(--fs-text-1)]">
                    I/O Watch &amp; Force
                  </span>
                  <div className="flex items-center gap-2">
                    {activeForceCount > 0 && (
                      <span className="text-[10px] font-mono text-amber-600 dark:text-amber-300">
                        {activeForceCount} forced
                      </span>
                    )}
                    {onClearForces && (
                      <button
                        type="button"
                        disabled={activeForceCount === 0}
                        onClick={onClearForces}
                        data-testid="plc-clear-all-forces"
                        className="text-[10px] text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)] disabled:opacity-40 disabled:cursor-not-allowed"
                      >
                        Clear All
                      </button>
                    )}
                  </div>
                </div>
                <div className="grid grid-cols-4 gap-0.5 bg-[var(--fs-input)] p-0.5 rounded border border-[var(--fs-border)] text-[10px] font-medium">
                  {(
                    [
                      ['all', 'Key'],
                      ['inputs', 'DI'],
                      ['outputs', 'M / DO'],
                      ['timers', 'T / C'],
                    ] as const
                  ).map(([id, lbl]) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setWatchGroup(id)}
                      className={`py-1 rounded cursor-pointer transition-colors whitespace-nowrap ${
                        watchGroup === id
                          ? 'bg-[var(--fs-accent)] text-white'
                          : 'text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)]'
                      }`}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex-1 overflow-y-auto divide-y divide-[var(--fs-border)]">
                {visibleForceChannels.map((addr) => {
                  const force = forces[addr] ?? 'AUTO';
                  const val = addr.startsWith('I')
                    ? memory.I[addr]
                    : addr.startsWith('Q')
                      ? memory.Q[addr]
                      : memory.M[addr];
                  const alias = program.symbolTable?.[addr];

                  return (
                    <div
                      key={addr}
                      className="px-2.5 py-1.5 flex items-center justify-between gap-1.5 hover:bg-[var(--fs-surface-alt)] text-[11px]"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 font-mono tabular-nums">
                          <span
                            className={`inline-block w-1.5 h-1.5 rounded-[2px] shrink-0 ${
                              val ? 'bg-emerald-500' : 'bg-[var(--fs-border-strong)]'
                            }`}
                          />
                          <span
                            className={
                              val
                                ? 'text-[var(--fs-ok-text)] font-semibold'
                                : 'text-[var(--fs-text-1)]'
                            }
                          >
                            {addr}
                          </span>
                          <span
                            className={`text-[9.5px] ${
                              val ? 'text-[var(--fs-ok-text)]' : 'text-[var(--fs-text-4)]'
                            }`}
                          >
                            {val ? 'ON' : 'OFF'}
                          </span>
                          {force !== 'AUTO' && (
                            <span className="text-[var(--fs-warn-text)] text-[9.5px] font-bold">
                              F
                            </span>
                          )}
                        </div>
                        {alias && (
                          <div className="text-[10px] font-mono text-[var(--fs-text-3)] truncate pl-3">
                            {alias}
                          </div>
                        )}
                      </div>

                      <div className="flex items-center gap-0.5 shrink-0 font-mono text-[10px] bg-[var(--fs-input)] p-0.5 rounded border border-[var(--fs-border)]">
                        {(['AUTO', 'FORCE_1', 'FORCE_0'] as ForceValue[]).map((m) => (
                          <button
                            key={m}
                            type="button"
                            onClick={() => onSetForce(addr, m)}
                            title={
                              m === 'AUTO'
                                ? `Auto (${addr})`
                                : m === 'FORCE_1'
                                  ? `Force ${addr} ON`
                                  : `Force ${addr} OFF`
                            }
                            className={`px-1.5 py-0.5 rounded cursor-pointer transition-colors ${
                              force === m
                                ? m === 'AUTO'
                                  ? 'bg-[var(--fs-accent-soft)] text-[var(--fs-accent-text)] font-semibold'
                                  : 'bg-amber-600 text-white font-semibold'
                                : 'text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)]'
                            }`}
                          >
                            {m === 'AUTO' ? 'A' : m === 'FORCE_1' ? '1' : '0'}
                          </button>
                        ))}
                      </div>
                    </div>
                  );
                })}

                {(watchGroup === 'all' || watchGroup === 'timers') && (
                  <div>
                    {timerEntries.length > 0 && (
                      <div className="px-2.5 py-1.5 bg-[var(--fs-surface-alt)] text-[10px] font-semibold text-[var(--fs-text-3)]">
                        Timers (TON / TOF)
                      </div>
                    )}
                    {timerEntries.map(([addr, t]) => (
                      <div
                        key={addr}
                        className="px-2.5 py-1.5 flex items-center justify-between text-[11px] font-mono tabular-nums"
                      >
                        <span
                          className={
                            t.q
                              ? 'text-[var(--fs-ok-text)] font-semibold'
                              : 'text-[var(--fs-text-2)]'
                          }
                        >
                          {addr}.Q={t.q ? '1' : '0'}
                        </span>
                        <span className="text-[var(--fs-text-3)]">
                          {Math.round(t.elapsedMs)}/{t.presetMs}ms
                        </span>
                      </div>
                    ))}

                    {counterEntries.length > 0 && (
                      <div className="px-2.5 py-1.5 bg-[var(--fs-surface-alt)] text-[10px] font-semibold text-[var(--fs-text-3)]">
                        Counters (CTU)
                      </div>
                    )}
                    {counterEntries.map(([addr, c]) => (
                      <div
                        key={addr}
                        className="px-2.5 py-1.5 flex items-center justify-between text-[11px] font-mono tabular-nums"
                      >
                        <span
                          className={
                            c.q
                              ? 'text-[var(--fs-ok-text)] font-semibold'
                              : 'text-[var(--fs-text-2)]'
                          }
                        >
                          {addr}.Q={c.q ? '1' : '0'}
                        </span>
                        <span className="text-[var(--fs-text-3)]">
                          CV {c.count}/{c.preset}
                        </span>
                      </div>
                    ))}

                    {watchGroup === 'timers' &&
                      timerEntries.length === 0 &&
                      counterEntries.length === 0 && (
                        <div className="text-[11px] text-[var(--fs-text-4)] py-6 px-3 text-center">
                          Press Run in the top bar to watch live timer &amp; counter progress.
                        </div>
                      )}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}
      </div>

      <PlcWatchConsole
        open={watchConsoleOpen}
        onToggleOpen={toggleWatchConsole}
        program={program}
        memory={memory}
        telemetry={telemetry}
        forces={forces}
        plcRunning={plcRunning}
        components={components}
        simSnapshot={simSnapshot}
        onSetForce={onSetForce}
        onJumpToAddress={(address) => {
          const clean = address.trim().toUpperCase().replace(/\.Q$/i, '');
          for (const rung of program.rungs) {
            const hit = findFirstNodeIdByAddress(rung.root, clean);
            if (hit) {
              setActiveTab('ladder');
              setSelectedNodeId(hit);
              break;
            }
          }
        }}
      />

      <PlcBuildModal
        open={buildModalOpen}
        program={program}
        warnings={warnings}
        components={components}
        onChangeProgramName={(name) => onChangeProgram({ ...program, name })}
        onClose={() => setBuildModalOpen(false)}
        onDeploy={(opts) => {
          onBuildDeployTo2D?.(opts);
        }}
      />

      <PlcReportModal
        open={reportModalOpen}
        program={program}
        memory={memory}
        telemetry={telemetry}
        warnings={warnings}
        forces={forces}
        plcRunning={plcRunning}
        components={components}
        simSnapshot={simSnapshot}
        onClose={() => setReportModalOpen(false)}
      />
    </div>
  );
};
