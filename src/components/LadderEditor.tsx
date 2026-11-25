import React, { useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Cable,
  Cpu,
  GitBranch,
  Play,
  Plus,
  RotateCcw,
  Square,
  StepForward,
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
  PLC_TEMPLATES,
  addParallelBranch,
  createEmptyRung,
  findNodeInTree,
  insertAfterNode,
  insertBeforeNode,
  isOutputNodeKind,
  moveRung,
  removeNodeFromTree,
  updateNodeInTree,
} from '../plc/editorUtils';
import { detectIoAddressConflicts, extractPhysicalIoDevices } from '../plc/ioMapping';
import { PlcTimingSample, analyzeTimingSequence } from '../plc/timingDiagram';
import { PlcIoMappingDashboard } from './PlcIoMappingDashboard';
import { PlcTimingDiagramView } from './PlcTimingDiagramView';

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
  onChangeProgram: (next: PLCProgram) => void;
  onTogglePlcRun: () => void;
  onSingleScan: () => void;
  onResetPlc: () => void;
  onSetForce: (address: string, mode: ForceValue) => void;
  onLoadTemplate: (templateId: string) => void;
  onSetTimingRecording?: (recording: boolean) => void;
  onClearTimingHistory?: () => void;
  onUpdateComponentProperties?: (
    compId: string,
    patch: Record<string, number | string | boolean>
  ) => void;
  onSelectCircuitComponent?: (compId: string) => void;
}

type LeafNode = Exclude<LadderNode, { kind: 'SERIES' | 'PARALLEL' }>;
type InsertableKind = LeafNode['kind'];

const CONTACT_SWAP_KINDS: LeafNode['kind'][] = ['NO', 'NC', 'R_TRIG', 'F_TRIG'];
const COIL_SWAP_KINDS: LeafNode['kind'][] = ['COIL', 'SET', 'RESET', 'CTU_RESET'];
const TIMER_SWAP_KINDS: LeafNode['kind'][] = ['TON', 'TOF'];

/**
 * Unified vertical wire geometry across EVERY node in a rung so horizontal bus lines,
 * SVG leads, parallel drop rails, and function block IN/Q pins align to the exact pixel:
 * - Header label zone (alias + address): 30px
 * - Horizontal wire datum inside symbol band: y = 20px  (=> 50px from top of node)
 */
const WIRE_DATUM_TOP = 49; // 2px wire spans y=[49..51], exact centerline = 50px

const wireColor = (active?: boolean) => (active ? '#22c55e' : '#475569');

/**
 * Splits a top-level SERIES rung into left-hand input logic and right-aligned output coils,
 * preserving linear rendering whenever an out-of-order contact follows a coil (so lint warnings
 * remain spatially accurate).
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

  // If any earlier child in leftChildren is an output (misordered rung), keep inline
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
  powerIn: boolean;
  powerOut: boolean;
  memory: PLCMemory;
  symbolTable?: Record<string, string>;
  forces?: Record<string, ForceValue>;
  hasWarning: boolean;
  selected: boolean;
  onClick: () => void;
}> = ({
  node,
  powerIn,
  powerOut,
  memory,
  symbolTable,
  forces,
  hasWarning,
  selected,
  onClick,
}) => {
  const addr = 'address' in node ? node.address : '';
  const alias = addr && symbolTable?.[addr];
  const isForced = Boolean(addr && forces?.[addr] && forces[addr] !== 'AUTO');
  const inStroke = wireColor(powerIn);
  const outStroke = wireColor(powerOut);
  const bodyStroke = powerOut ? '#22c55e' : powerIn ? '#94a3b8' : '#475569';
  const isBlock = node.kind === 'TON' || node.kind === 'TOF' || node.kind === 'CTU';

  const renderLabelBand = (widthClass: string) => (
    <div className={`h-[30px] ${widthClass} flex flex-col items-center justify-end pb-1 px-0.5`}>
      <span
        className={`text-[9.5px] leading-none font-mono truncate max-w-full ${
          alias ? 'text-sky-300/90' : 'text-transparent'
        }`}
      >
        {alias || '.'}
      </span>
      <span
        className={`text-[11px] leading-tight font-mono font-semibold flex items-center gap-1 ${
          powerOut
            ? 'text-emerald-400'
            : hasWarning
              ? 'text-amber-300'
              : 'text-slate-200'
        }`}
      >
        <span>{addr || node.kind}</span>
        {isForced && <span className="text-[9px] text-amber-400 font-bold">F</span>}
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
            {/* Left incoming wire (y=20 -> 50px datum) */}
            <line x1="0" y1="20" x2="24" y2="20" stroke={inStroke} strokeWidth="2" />
            {/* Energized internal continuity highlight when conducting */}
            {powerOut && (
              <rect x="24" y="10" width="24" height="20" fill="rgba(34, 197, 94, 0.14)" rx="1" />
            )}
            {/* IEC contact plates */}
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
                fill={powerOut ? '#22c55e' : '#38bdf8'}
                fontSize="12"
                fontWeight="700"
                fontFamily="IBM Plex Mono, monospace"
              >
                {edgeLabel}
              </text>
            )}
            {/* Right outgoing wire (y=20 -> 50px datum) */}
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
            {/* Left incoming wire */}
            <line x1="0" y1="20" x2="19" y2="20" stroke={inStroke} strokeWidth="2" />
            {powerOut && (
              <ellipse cx="36" cy="20" rx="14" ry="11" fill="rgba(34, 197, 94, 0.15)" />
            )}
            {/* IEC coil arcs */}
            <path d="M25 8 C17 14 17 26 25 32" fill="none" stroke={outStroke} strokeWidth="2.25" />
            <path d="M47 8 C55 14 55 26 47 32" fill="none" stroke={outStroke} strokeWidth="2.25" />
            {badge && (
              <text
                x="36"
                y="24"
                textAnchor="middle"
                fill={powerOut ? '#22c55e' : '#cbd5e1'}
                fontSize={badge.length > 1 ? '10.5' : '12.5'}
                fontWeight="700"
                fontFamily="IBM Plex Mono, monospace"
              >
                {badge}
              </text>
            )}
            {/* Right return wire */}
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
            {/* Left IN wire aligned precisely to y=20 inside symbol band */}
            <div
              className="w-3.5 h-[2px] mt-[19px] shrink-0"
              style={{ backgroundColor: inStroke }}
            />
            <div
              className={`w-[120px] rounded border bg-[#11151C] overflow-hidden ${
                t?.q
                  ? 'border-emerald-500/80'
                  : running
                    ? 'border-sky-500/70'
                    : 'border-[#333D4D]'
              }`}
            >
              {/* Top header strip (14px): matches IN/Q row below so wire hits y=20 inside 14..26px */}
              <div className="h-[14px] px-1.5 flex items-center justify-between bg-[#191F29] border-b border-[#252D3B] text-[9px] font-mono">
                <span className="font-bold text-slate-200">{node.kind}</span>
                <span
                  className={
                    t?.q
                      ? 'text-emerald-400 font-semibold'
                      : running
                        ? 'text-sky-300 font-semibold'
                        : 'text-slate-500'
                  }
                >
                  {t?.q ? 'DONE' : running ? 'TIMING' : 'IDLE'}
                </span>
              </div>
              {/* IN / Q pin row (14px -> centered around y=21px matching the 20px wire datum) */}
              <div className="h-[14px] px-1.5 flex items-center justify-between text-[9px] font-mono font-semibold">
                <span className={powerIn ? 'text-emerald-400' : 'text-slate-400'}>IN</span>
                <span className={powerOut ? 'text-emerald-400' : 'text-slate-400'}>Q</span>
              </div>
              {/* Preset / Elapsed timing telemetry */}
              <div className="px-1.5 pb-1 pt-0.5 flex items-center justify-between text-[9.5px] font-mono tabular-nums border-t border-[#1E2430]">
                <span className="text-slate-400">PT {node.presetMs}</span>
                <span className={t?.q ? 'text-emerald-300 font-semibold' : 'text-slate-200'}>
                  {elapsed}ms
                </span>
              </div>
              <div className="h-[3px] w-full bg-[#1C222C]">
                <div
                  className={`h-full transition-none ${
                    t?.q ? 'bg-emerald-400' : node.kind === 'TOF' ? 'bg-sky-400' : 'bg-amber-400'
                  }`}
                  style={{ width: `${pct}%` }}
                />
              </div>
            </div>
            {/* Right Q wire aligned precisely to y=20 */}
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
              className={`w-[120px] rounded border bg-[#11151C] overflow-hidden ${
                c?.q ? 'border-emerald-500/80' : 'border-[#333D4D]'
              }`}
            >
              <div className="h-[14px] px-1.5 flex items-center justify-between bg-[#191F29] border-b border-[#252D3B] text-[9px] font-mono">
                <span className="font-bold text-slate-200">CTU</span>
                <span className={c?.q ? 'text-emerald-400 font-semibold' : 'text-slate-500'}>
                  {c?.q ? 'REACHED' : 'COUNT'}
                </span>
              </div>
              <div className="h-[14px] px-1.5 flex items-center justify-between text-[9px] font-mono font-semibold">
                <span className={powerIn ? 'text-emerald-400' : 'text-slate-400'}>CU</span>
                <span className={powerOut ? 'text-emerald-400' : 'text-slate-400'}>Q</span>
              </div>
              <div className="px-1.5 pb-1 pt-0.5 flex items-center justify-between text-[9.5px] font-mono tabular-nums border-t border-[#1E2430]">
                <span className="text-slate-400">PV {node.preset}</span>
                <span className={c?.q ? 'text-emerald-300 font-semibold' : 'text-slate-200'}>
                  CV {cv}
                </span>
              </div>
              <div className="h-[3px] w-full bg-[#1C222C]">
                <div
                  className={`h-full transition-none ${c?.q ? 'bg-emerald-400' : 'bg-sky-400'}`}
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
    <button
      type="button"
      onClick={onClick}
      className={`group relative flex flex-col items-center rounded transition-colors cursor-pointer ${
        selected
          ? 'ring-1 ring-sky-400 bg-sky-500/12'
          : 'hover:bg-slate-800/45'
      }`}
    >
      {renderLabelBand(isBlock ? 'w-[148px]' : 'w-[72px]')}
      {renderGlyph()}
      {hasWarning && (
        <span
          title="PLC linter diagnostic on this node"
          className="absolute top-0.5 right-0.5 px-1 rounded bg-amber-500/90 text-[9px] font-mono font-bold text-slate-950 leading-tight"
        >
          !
        </span>
      )}
    </button>
  );
};

const LadderNodeView: React.FC<{
  node: LadderNode;
  memory: PLCMemory;
  telemetry: ScanTelemetry;
  warningNodeIds: Set<string>;
  symbolTable?: Record<string, string>;
  forces?: Record<string, ForceValue>;
  selectedNodeId: string | null;
  onSelectNode: (id: string) => void;
}> = ({
  node,
  memory,
  telemetry,
  warningNodeIds,
  symbolTable,
  forces,
  selectedNodeId,
  onSelectNode,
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
                memory={memory}
                telemetry={telemetry}
                warningNodeIds={warningNodeIds}
                symbolTable={symbolTable}
                forces={forces}
                selectedNodeId={selectedNodeId}
                onSelectNode={onSelectNode}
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
              {/* Left Branch Split Junction — anchored strictly to y=50px wire datum */}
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
                {/* Horizontal tap into branch */}
                <div
                  className="absolute left-0 right-0 h-[2px]"
                  style={{ top: WIRE_DATUM_TOP, backgroundColor: wireColor(bPower.in) }}
                />
              </div>

              {/* Branch Schematic Elements (pt-0 guarantees internal wire axis stays at exact y=50px) */}
              <div className={`flex items-start flex-1 ${isLast ? 'pb-0' : 'pb-2'}`}>
                <LadderNodeView
                  node={branch}
                  memory={memory}
                  telemetry={telemetry}
                  warningNodeIds={warningNodeIds}
                  symbolTable={symbolTable}
                  forces={forces}
                  selectedNodeId={selectedNodeId}
                  onSelectNode={onSelectNode}
                />
                <div
                  className="h-[2px] flex-1 min-w-[12px]"
                  style={{
                    marginTop: WIRE_DATUM_TOP,
                    backgroundColor: wireColor(bPower.out),
                  }}
                />
              </div>

              {/* Right Branch Merge Junction — anchored strictly to y=50px wire datum */}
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
      powerIn={power.in}
      powerOut={power.out}
      memory={memory}
      symbolTable={symbolTable}
      forces={forces}
      hasWarning={warningNodeIds.has(node.id)}
      selected={selectedNodeId === node.id}
      onClick={() => onSelectNode(node.id)}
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
  onChangeProgram,
  onTogglePlcRun,
  onSingleScan,
  onResetPlc,
  onSetForce,
  onLoadTemplate,
  onSetTimingRecording,
  onClearTimingHistory,
  onUpdateComponentProperties,
  onSelectCircuitComponent,
}) => {
  const [activeTab, setActiveTab] = useState<'ladder' | 'io_mapping' | 'timing'>('ladder');
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [insertPos, setInsertPos] = useState<'auto' | 'before' | 'after'>('auto');
  const [watchGroup, setWatchGroup] = useState<'all' | 'inputs' | 'outputs' | 'timers'>('all');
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

  const findFirstLeafNodeId = (node: LadderNode): string | null => {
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
  };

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

  const insertSeriesElement = (kind: InsertableKind) => {
    if (!selectedContext) return;
    const id = `n_${Math.random().toString(36).slice(2, 8)}`;
    const newNode: LadderNode =
      kind === 'TON' || kind === 'TOF'
        ? { id, kind, address: 'T1', presetMs: 1500 }
        : kind === 'CTU'
          ? { id, kind: 'CTU', address: 'C1', preset: 3 }
          : kind === 'CTU_RESET'
            ? { id, kind: 'CTU_RESET', address: 'C1' }
            : kind === 'COIL' || kind === 'SET' || kind === 'RESET'
              ? { id, kind, address: 'Q0.0' }
              : { id, kind, address: 'I0.0' };

    const useBefore =
      insertPos === 'before' ||
      (insertPos === 'auto' &&
        isOutputNodeKind(selectedContext.node.kind) &&
        !isOutputNodeKind(kind));

    mutateSelectedRung((root) =>
      useBefore
        ? insertBeforeNode(root, selectedContext.node.id, newNode)
        : insertAfterNode(root, selectedContext.node.id, newNode)
    );
    setSelectedNodeId(id);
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
    const id = `b_${Math.random().toString(36).slice(2, 8)}`;
    mutateSelectedRung((root) =>
      addParallelBranch(root, selectedContext.node.id, { id, kind: 'NO', address: 'M0.0' })
    );
    setSelectedNodeId(id);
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

  const inputChannels = ['I0.0', 'I0.1', 'I0.2', 'I0.3', 'I0.4', 'I0.5', 'I0.6', 'I0.7'];
  const markerChannels = ['M0.0', 'M0.1', 'M0.2', 'M0.3'];
  const outputChannels = ['Q0.0', 'Q0.1', 'Q0.2', 'Q0.3', 'Q0.4', 'Q0.5', 'Q0.6', 'Q0.7'];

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
    <div className="flex-1 flex flex-col min-h-0 bg-[#14171D] overflow-hidden select-none">
      {/* Row 1: PLC View Switcher & CPU Execution Controls (single-row non-wrapping layout) */}
      <div className="h-11 px-4 bg-[#1B1F26] border-b border-[#2B313C] flex items-center justify-between gap-3 shrink-0">
        {/* Left: Sub-View Mode Tabs */}
        <div className="flex items-center p-0.5 bg-[#12151B] border border-[#2E3542] rounded-md shrink-0">
          <button
            type="button"
            onClick={() => setActiveTab('ladder')}
            aria-pressed={activeTab === 'ladder'}
            className={`flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === 'ladder'
                ? 'bg-sky-600/25 text-sky-300 border border-sky-500/50'
                : 'text-slate-400 hover:text-slate-200 border border-transparent'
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
                ? 'bg-emerald-600/25 text-emerald-300 border border-emerald-500/50'
                : 'text-slate-400 hover:text-slate-200 border border-transparent'
            }`}
          >
            <Cable className="w-3.5 h-3.5 shrink-0" />
            <span>I/O Mapping</span>
            {ioSummary.total > 0 && (
              <span
                className={`font-mono tabular-nums text-[10px] ${
                  ioSummary.conflictCount > 0 ? 'text-rose-400 font-semibold' : 'text-slate-400'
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
                ? 'bg-amber-600/25 text-amber-300 border border-amber-500/50'
                : 'text-slate-400 hover:text-slate-200 border border-transparent'
            }`}
          >
            <Activity className="w-3.5 h-3.5 shrink-0" />
            <span>Timing Diagram</span>
            {timingFaultCount > 0 && (
              <span className="font-mono tabular-nums text-[10px] text-rose-400 font-semibold">
                {timingFaultCount}
              </span>
            )}
          </button>
        </div>

        {/* Right: CPU Status + Execution Actions */}
        <div className="flex items-center gap-2 shrink-0">
          <span className="text-[11px] font-mono tabular-nums text-slate-400 whitespace-nowrap">
            <span className={plcRunning ? 'text-emerald-400 font-semibold' : 'text-slate-400'}>
              {plcRunning ? 'RUN' : 'STOP'}
            </span>
            {' · '}Scan #{telemetry.scanCount}
          </span>

          <button
            type="button"
            onClick={onTogglePlcRun}
            className={`flex items-center gap-1.5 px-3 py-1 text-xs font-semibold rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              plcRunning
                ? 'bg-rose-600/90 hover:bg-rose-500 text-white'
                : 'bg-emerald-600 hover:bg-emerald-500 text-white'
            }`}
          >
            {plcRunning ? <Square className="w-3 h-3" /> : <Play className="w-3 h-3" />}
            <span>{plcRunning ? 'PLC STOP' : 'PLC RUN'}</span>
          </button>
          <button
            type="button"
            onClick={onSingleScan}
            title="Execute exactly 1 PLC scan cycle (10ms)"
            className="flex items-center gap-1 px-2.5 py-1 text-xs text-slate-200 bg-[#232933] hover:bg-[#2F3746] rounded border border-[#313948] whitespace-nowrap shrink-0 cursor-pointer"
          >
            <StepForward className="w-3.5 h-3.5 text-sky-400 shrink-0" />
            <span>Step 1 Scan</span>
          </button>
          <button
            type="button"
            onClick={onResetPlc}
            title="Reset PLC memory (I/Q/M/T/C)"
            className="p-1.5 text-slate-300 hover:text-white bg-[#232933] hover:bg-[#2F3746] rounded border border-[#313948] shrink-0 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Row 2 (Ladder view only): Program Title, Template Selector, Add Rung */}
      {activeTab === 'ladder' && (
        <div className="h-9 px-4 bg-[#171B22] border-b border-[#252B36] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <Cpu className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
            <input
              type="text"
              aria-label="PLC program name"
              value={program.name ?? 'IEC 61131-3 Ladder PLC'}
              onChange={(e) => onChangeProgram({ ...program, name: e.target.value })}
              className="bg-transparent border border-transparent hover:border-[#2E3542] focus:border-sky-500 focus:bg-[#12151B] rounded px-1.5 py-0.5 text-xs font-semibold text-white focus:outline-none w-52 truncate"
            />
            <span className="text-[11px] font-mono tabular-nums text-slate-500 whitespace-nowrap">
              {program.rungs.length} {program.rungs.length === 1 ? 'network' : 'networks'}
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <select
              aria-label="PLC template"
              value=""
              onChange={(e) => {
                if (e.target.value) {
                  onLoadTemplate(e.target.value);
                  setSelectedNodeId(null);
                }
              }}
              className="bg-[#12151B] border border-[#2E3542] text-slate-200 text-xs rounded px-2 py-1 focus:outline-none focus:border-sky-500 cursor-pointer"
            >
              <option value="" disabled>
                Load PLC Template...
              </option>
              {PLC_TEMPLATES.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.title}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() =>
                onChangeProgram({
                  ...program,
                  rungs: [...program.rungs, createEmptyRung(program.rungs.length)],
                })
              }
              className="flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-sky-200 bg-sky-600/20 hover:bg-sky-600/30 border border-sky-500/40 rounded whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5 shrink-0" />
              <span>Add Rung</span>
            </button>
          </div>
        </div>
      )}

      {activeTab === 'io_mapping' ? (
        <PlcIoMappingDashboard
          program={program}
          memory={memory}
          forces={forces}
          components={components}
          simSnapshot={simSnapshot}
          onChangeProgram={onChangeProgram}
          onSetForce={onSetForce}
          onUpdateComponentProperties={onUpdateComponentProperties}
          onSelectCircuitComponent={onSelectCircuitComponent}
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
          onTogglePlcRun={onTogglePlcRun}
          onSingleScan={onSingleScan}
          onJumpToLadderRung={(rungId) => {
            const rung = program.rungs.find((r) => r.id === rungId);
            setActiveTab('ladder');
            setSelectedNodeId(rung ? findFirstLeafNodeId(rung.root) : null);
          }}
        />
      ) : (
        /* Main Split: Ladder Diagram Canvas + Right I/O Force & Watch Table */
        <div className="flex-1 flex min-h-0 overflow-hidden">
          {/* Ladder Diagram Scroll Area */}
          <div className="flex-1 overflow-auto p-4 space-y-3">
            {/* Contextual Instruction Editor & Quick Insert Bar */}
            {selectedLeaf && selectedContext ? (
              <div className="rounded-md bg-[#181C24] border border-[#2B313C] px-3 py-2 space-y-2 text-xs">
                {/* Line 1: Selected Node Parameters */}
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-[11px] text-slate-400">
                    Node <strong className="text-sky-300">{selectedLeaf.kind}</strong>
                  </span>

                  {swapOptions && (
                    <select
                      aria-label="Swap instruction type"
                      value={selectedLeaf.kind}
                      onChange={(e) => swapSelectedKind(e.target.value as LeafNode['kind'])}
                      className="bg-[#11141A] border border-[#2E3542] rounded px-1.5 py-0.5 font-mono text-[11px] text-sky-200 focus:outline-none focus:border-sky-500 cursor-pointer"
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
                        className="w-20 bg-[#11141A] border border-[#2E3542] rounded px-2 py-0.5 font-mono text-xs text-white focus:outline-none focus:border-sky-500"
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
                        placeholder="Symbol alias..."
                        aria-label="Symbol table alias"
                        value={program.symbolTable?.[selectedLeaf.address] ?? ''}
                        onChange={(e) => updateSymbolAlias(selectedLeaf.address, e.target.value)}
                        className="w-32 bg-[#11141A] border border-[#2E3542] rounded px-2 py-0.5 font-mono text-[11px] text-sky-200 placeholder:text-slate-600 focus:outline-none focus:border-sky-500"
                      />
                    </>
                  )}

                  {(selectedLeaf.kind === 'TON' || selectedLeaf.kind === 'TOF') && (
                    <label className="flex items-center gap-1 text-[11px] text-slate-400">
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
                        className="w-20 bg-[#11141A] border border-[#2E3542] rounded px-1.5 py-0.5 font-mono text-xs text-white"
                      />
                    </label>
                  )}

                  {selectedLeaf.kind === 'CTU' && (
                    <label className="flex items-center gap-1 text-[11px] text-slate-400">
                      <span>PV:</span>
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
                        className="w-16 bg-[#11141A] border border-[#2E3542] rounded px-1.5 py-0.5 font-mono text-xs text-white"
                      />
                    </label>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      mutateSelectedRung((root) => removeNodeFromTree(root, selectedLeaf.id));
                      setSelectedNodeId(null);
                    }}
                    title="Delete selected ladder element"
                    className="ml-auto flex items-center gap-1 px-2 py-0.5 rounded text-rose-400 hover:bg-rose-500/15 border border-transparent hover:border-rose-500/30 text-[11px] cursor-pointer"
                  >
                    <Trash2 className="w-3 h-3" />
                    <span>Delete</span>
                  </button>
                </div>

                {/* Line 2: Instruction Insert Palette */}
                <div className="pt-1.5 border-t border-[#242A35] flex flex-wrap items-center gap-1">
                  <div className="flex items-center bg-[#11141A] border border-[#2B313C] rounded p-0.5 text-[10px] font-mono mr-1">
                    {(['auto', 'before', 'after'] as const).map((pos) => (
                      <button
                        key={pos}
                        type="button"
                        onClick={() => setInsertPos(pos)}
                        title={
                          pos === 'auto'
                            ? 'Auto: insert contacts before coils, otherwise after selected element'
                            : `Insert new element ${pos} selected element`
                        }
                        className={`px-1.5 py-0.5 rounded uppercase cursor-pointer ${
                          insertPos === pos
                            ? 'bg-sky-600 text-white'
                            : 'text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        {pos}
                      </button>
                    ))}
                  </div>

                  {(
                    [
                      ['NO', '+ NO', 'text-slate-200'],
                      ['NC', '+ NC', 'text-slate-200'],
                      ['R_TRIG', '+ |P|', 'text-sky-300'],
                      ['F_TRIG', '+ |N|', 'text-sky-300'],
                    ] as const
                  ).map(([kind, label, colorCls]) => (
                    <button
                      key={kind}
                      type="button"
                      onClick={() => insertSeriesElement(kind)}
                      className={`px-2 py-0.5 rounded bg-[#222833] hover:bg-[#2C3442] font-mono text-[11px] whitespace-nowrap cursor-pointer ${colorCls}`}
                    >
                      {label}
                    </button>
                  ))}

                  <button
                    type="button"
                    onClick={insertOrBranch}
                    className="flex items-center gap-1 px-2 py-0.5 rounded bg-[#222833] hover:bg-[#2C3442] text-sky-300 font-mono text-[11px] whitespace-nowrap cursor-pointer"
                  >
                    <GitBranch className="w-3 h-3" />
                    OR
                  </button>

                  {(
                    [
                      ['TON', '+ TON'],
                      ['TOF', '+ TOF'],
                      ['CTU', '+ CTU'],
                      ['CTU_RESET', '+ CR'],
                      ['COIL', '+ COIL'],
                      ['SET', '+ SET'],
                      ['RESET', '+ RST'],
                    ] as const
                  ).map(([kind, label]) => (
                    <button
                      key={kind}
                      type="button"
                      onClick={() => insertSeriesElement(kind)}
                      className="px-2 py-0.5 rounded bg-[#222833] hover:bg-[#2C3442] text-slate-200 font-mono text-[11px] whitespace-nowrap cursor-pointer"
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <div className="px-3 py-1.5 rounded-md bg-[#181C23] border border-[#262C37] text-[11px] text-slate-400">
                Select any contact, edge trigger (|P|/|N|), timer (TON/TOF), counter (CTU), or coil
                below to edit its address, assign a symbol tag, or insert elements.
              </div>
            )}

            {/* IEC 61131-3 Ladder Network Canvas */}
            <div className="space-y-2.5">
              {program.rungs.map((rung, idx) => {
                const rootPower = telemetry.nodePower[rung.root.id] ?? { in: true, out: false };
                const rungWarnings = warningsByRung[rung.id] ?? [];
                const { leftNode, rightOutputs } = splitTrailingOutputs(rung.root);
                const lastLeftPower = leftNode
                  ? (telemetry.nodePower[leftNode.id]?.out ?? false)
                  : true;

                return (
                  <div
                    key={rung.id}
                    className="rounded-md bg-[#0E1116] border border-[#2B313C] overflow-hidden"
                  >
                    {/* Network Header Band */}
                    <div className="px-3 py-1.5 bg-[#171B22] border-b border-[#242A35] flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 flex-1 min-w-0">
                        <span className="font-mono tabular-nums text-[11px] font-semibold text-slate-300 bg-[#232933] px-1.5 py-0.5 rounded shrink-0">
                          NW {String(idx + 1).padStart(2, '0')}
                        </span>
                        <input
                          type="text"
                          aria-label={`Network ${idx + 1} comment`}
                          value={rung.comment ?? ''}
                          placeholder="Add rung comment..."
                          onChange={(e) =>
                            onChangeProgram({
                              ...program,
                              rungs: program.rungs.map((r) =>
                                r.id === rung.id ? { ...r, comment: e.target.value } : r
                              ),
                            })
                          }
                          className="text-xs font-medium text-slate-200 bg-transparent border border-transparent hover:border-[#2E3542] focus:border-sky-500 focus:bg-[#11141A] rounded px-1.5 py-0.5 focus:outline-none flex-1 min-w-[120px]"
                        />
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        {rungWarnings.length > 0 && (
                          <span className="text-[10.5px] font-mono text-amber-300 flex items-center gap-1">
                            <AlertTriangle className="w-3 h-3" />
                            <span>{rungWarnings.length}</span>
                          </span>
                        )}
                        <span
                          className={`text-[10px] font-mono tabular-nums font-semibold ${
                            rootPower.out ? 'text-emerald-400' : 'text-slate-500'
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
                            className="p-1 text-slate-500 hover:text-slate-200 disabled:opacity-30 cursor-pointer"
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
                            className="p-1 text-slate-500 hover:text-slate-200 disabled:opacity-30 cursor-pointer"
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
                              className="p-1 text-slate-500 hover:text-rose-400 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Schematic Rung Body with +24V & 0V Power Busbars */}
                    <div className="px-3 py-2.5 overflow-x-auto bg-[#0C0F14]">
                      <div className="flex items-stretch min-w-max w-full">
                        {/* Left Power Bus (+24V) */}
                        <div className="flex flex-col items-center shrink-0">
                          <div className="w-[3px] flex-1 bg-emerald-500 rounded-xs" />
                        </div>

                        {/* Horizontal Bus Wire & Schematic Row */}
                        <div className="flex items-start flex-1 min-w-0">
                          {/* +24V Rail Tap */}
                          <div
                            className="h-[2px] w-3.5 bg-emerald-500 shrink-0"
                            style={{ marginTop: WIRE_DATUM_TOP }}
                          />

                          {/* Left Input Contacts / Branches / Function Blocks */}
                          {leftNode && (
                            <LadderNodeView
                              node={leftNode}
                              memory={memory}
                              telemetry={telemetry}
                              warningNodeIds={warningNodeIds}
                              symbolTable={program.symbolTable}
                              forces={forces}
                              selectedNodeId={selectedNodeId}
                              onSelectNode={setSelectedNodeId}
                            />
                          )}

                          {/* Stretched Horizontal Logic Wire to Right-Aligned Output Coils */}
                          <div
                            className="h-[2px] flex-1 min-w-[28px]"
                            style={{
                              marginTop: WIRE_DATUM_TOP,
                              backgroundColor: wireColor(lastLeftPower),
                            }}
                          />

                          {/* Right-Aligned Output Coils (COIL / SET / RESET / CTU_RESET) */}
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
                                      memory={memory}
                                      telemetry={telemetry}
                                      warningNodeIds={warningNodeIds}
                                      symbolTable={program.symbolTable}
                                      forces={forces}
                                      selectedNodeId={selectedNodeId}
                                      onSelectNode={onSelectNodeProxy(setSelectedNodeId)}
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
                          <div className="w-[3px] flex-1 bg-slate-600 rounded-xs" />
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Double-Coil, Timing, & Address Linter Diagnostics */}
            {warnings.length > 0 && (
              <div className="rounded-md bg-amber-500/10 border border-amber-500/40 p-3 space-y-1">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-300">
                  <AlertTriangle className="w-3.5 h-3.5" />
                  <span>PLC Linter Diagnostics ({warnings.length})</span>
                </div>
                {warnings.map((w, i) => (
                  <button
                    key={i}
                    type="button"
                    onClick={() => setSelectedNodeId(w.nodeId)}
                    className="block w-full text-left text-[11px] text-amber-200/90 hover:text-white cursor-pointer"
                  >
                    • {w.severity === 'error' ? '[ERR] ' : ''}
                    {w.message}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Right Docked I/O Force Table & Timer/Counter Watch Panel */}
          <div className="w-[236px] shrink-0 bg-[#181C23] border-l border-[#2B313C] flex flex-col overflow-hidden">
            <div className="p-2.5 border-b border-[#2B313C] space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-200">I/O Watch &amp; Force</span>
                <span className="text-[10px] font-mono text-slate-500">A / 1 / 0</span>
              </div>
              <div className="grid grid-cols-4 gap-0.5 bg-[#12151B] p-0.5 rounded border border-[#2B313C] text-[10px] font-medium">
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
                        ? 'bg-sky-600 text-white'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-[#232934]">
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
                    className="px-2.5 py-1.5 flex items-center justify-between gap-1.5 hover:bg-[#1D222B] text-[11px]"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 font-mono tabular-nums">
                        <span
                          className={`inline-block w-1.5 h-1.5 rounded-[2px] shrink-0 ${
                            val ? 'bg-emerald-400' : 'bg-slate-600'
                          }`}
                        />
                        <span className={val ? 'text-emerald-400 font-semibold' : 'text-slate-200'}>
                          {addr}
                        </span>
                        <span
                          className={`text-[9.5px] ${
                            val ? 'text-emerald-300/80' : 'text-slate-500'
                          }`}
                        >
                          {val ? 'ON' : 'OFF'}
                        </span>
                        {force !== 'AUTO' && (
                          <span className="text-amber-400 text-[9.5px] font-bold">F</span>
                        )}
                      </div>
                      {alias && (
                        <div className="text-[10px] font-mono text-slate-500 truncate pl-3">
                          {alias}
                        </div>
                      )}
                    </div>

                    <div className="flex items-center gap-0.5 shrink-0 font-mono text-[10px]">
                      {(['AUTO', 'FORCE_1', 'FORCE_0'] as ForceValue[]).map((m) => (
                        <button
                          key={m}
                          type="button"
                          onClick={() => onSetForce(addr, m)}
                          className={`px-1.5 py-0.5 rounded cursor-pointer transition-colors ${
                            force === m
                              ? m === 'AUTO'
                                ? 'bg-sky-600/30 text-sky-300'
                                : 'bg-amber-600 text-white font-semibold'
                              : 'text-slate-500 hover:text-slate-200 hover:bg-[#232933]'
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
                    <div className="px-2.5 py-1.5 bg-[#151820] text-[10px] font-semibold text-slate-400">
                      Timers (TON / TOF)
                    </div>
                  )}
                  {timerEntries.map(([addr, t]) => (
                    <div
                      key={addr}
                      className="px-2.5 py-1.5 flex items-center justify-between text-[11px] font-mono tabular-nums"
                    >
                      <span className={t.q ? 'text-emerald-400 font-semibold' : 'text-slate-300'}>
                        {addr}.Q={t.q ? '1' : '0'}
                      </span>
                      <span className="text-slate-400">
                        {Math.round(t.elapsedMs)}/{t.presetMs}ms
                      </span>
                    </div>
                  ))}

                  {counterEntries.length > 0 && (
                    <div className="px-2.5 py-1.5 bg-[#151820] text-[10px] font-semibold text-slate-400">
                      Counters (CTU)
                    </div>
                  )}
                  {counterEntries.map(([addr, c]) => (
                    <div
                      key={addr}
                      className="px-2.5 py-1.5 flex items-center justify-between text-[11px] font-mono tabular-nums"
                    >
                      <span className={c.q ? 'text-emerald-400 font-semibold' : 'text-slate-300'}>
                        {addr}.Q={c.q ? '1' : '0'}
                      </span>
                      <span className="text-slate-400">
                        CV {c.count}/{c.preset}
                      </span>
                    </div>
                  ))}

                  {watchGroup === 'timers' &&
                    timerEntries.length === 0 &&
                    counterEntries.length === 0 && (
                      <div className="text-[11px] text-slate-500 py-6 px-3 text-center">
                        No active timers or counters scanned yet. Run PLC or Step 1 Scan.
                      </div>
                    )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

function onSelectNodeProxy(setSelectedNodeId: (id: string) => void) {
  return (id: string) => setSelectedNodeId(id);
}
