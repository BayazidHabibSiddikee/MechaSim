import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Cpu,
  GitBranch,
  Play,
  Plus,
  RotateCcw,
  Square,
  StepForward,
  Trash2,
} from 'lucide-react';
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

export interface LadderEditorProps {
  program: PLCProgram;
  memory: PLCMemory;
  telemetry: ScanTelemetry;
  warnings: LintWarning[];
  forces: Record<string, ForceValue>;
  plcRunning: boolean;
  onChangeProgram: (next: PLCProgram) => void;
  onTogglePlcRun: () => void;
  onSingleScan: () => void;
  onResetPlc: () => void;
  onSetForce: (address: string, mode: ForceValue) => void;
  onLoadTemplate: (templateId: string) => void;
}

type LeafNode = Exclude<LadderNode, { kind: 'SERIES' | 'PARALLEL' }>;
type InsertableKind = LeafNode['kind'];

const CONTACT_SWAP_KINDS: LeafNode['kind'][] = ['NO', 'NC', 'R_TRIG', 'F_TRIG'];
const COIL_SWAP_KINDS: LeafNode['kind'][] = ['COIL', 'SET', 'RESET', 'CTU_RESET'];
const TIMER_SWAP_KINDS: LeafNode['kind'][] = ['TON', 'TOF'];

const wireColor = (active?: boolean) => (active ? '#22c55e' : '#475569');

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
}> = ({ node, powerIn, powerOut, memory, symbolTable, forces, hasWarning, selected, onClick }) => {
  const addr = 'address' in node ? node.address : '';
  const alias = addr && symbolTable?.[addr];
  const isForced = Boolean(addr && forces?.[addr] && forces[addr] !== 'AUTO');
  const stroke = wireColor(powerOut);
  const inStroke = wireColor(powerIn);

  const renderGlyph = () => {
    switch (node.kind) {
      case 'NO':
      case 'NC':
      case 'R_TRIG':
      case 'F_TRIG': {
        const edgeLabel = node.kind === 'R_TRIG' ? 'P' : node.kind === 'F_TRIG' ? 'N' : '';
        return (
          <svg width="56" height="32" viewBox="0 0 56 32" className="overflow-visible">
            <line x1="0" y1="16" x2="18" y2="16" stroke={inStroke} strokeWidth="2.5" />
            <line x1="18" y1="6" x2="18" y2="26" stroke={stroke} strokeWidth="2.5" />
            <line x1="38" y1="6" x2="38" y2="26" stroke={stroke} strokeWidth="2.5" />
            {node.kind === 'NC' && (
              <line x1="14" y1="26" x2="42" y2="6" stroke={stroke} strokeWidth="2.5" />
            )}
            {edgeLabel && (
              <text
                x="28"
                y="20.5"
                textAnchor="middle"
                fill={powerOut ? '#22c55e' : '#38bdf8'}
                fontSize="12"
                fontWeight="700"
                fontFamily="IBM Plex Mono, monospace"
              >
                {edgeLabel}
              </text>
            )}
            <line x1="38" y1="16" x2="56" y2="16" stroke={stroke} strokeWidth="2.5" />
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
          <svg width="56" height="32" viewBox="0 0 56 32">
            <line x1="0" y1="16" x2="15" y2="16" stroke={inStroke} strokeWidth="2.5" />
            <path d="M20 6 Q12 16 20 26" fill="none" stroke={stroke} strokeWidth="2.5" />
            <path d="M36 6 Q44 16 36 26" fill="none" stroke={stroke} strokeWidth="2.5" />
            {badge && (
              <text
                x="28"
                y="20.5"
                textAnchor="middle"
                fill={stroke}
                fontSize={badge.length > 1 ? '10.5' : '13'}
                fontWeight="700"
                fontFamily="IBM Plex Mono, monospace"
              >
                {badge}
              </text>
            )}
            <line x1="41" y1="16" x2="56" y2="16" stroke={stroke} strokeWidth="2.5" />
          </svg>
        );
      }
      case 'TON':
      case 'TOF': {
        const t = memory.T[node.address];
        const pct = Math.min(100, t ? Math.round((t.elapsedMs / Math.max(1, t.presetMs)) * 100) : 0);
        return (
          <div
            className="flex flex-col items-center rounded border px-2 py-1 text-[10px] font-mono tabular-nums bg-[#14171D]"
            style={{ borderColor: stroke }}
          >
            <span className="font-bold text-slate-200 flex items-center gap-1">
              <span>{node.kind} {node.address}</span>
              <span
                className={`inline-block w-1.5 h-1.5 rounded-full ${
                  t?.q ? 'bg-emerald-400' : 'bg-slate-600'
                }`}
              />
            </span>
            <span className="text-slate-400">
              {Math.round(t?.elapsedMs ?? 0)} / {node.presetMs}ms
            </span>
            <div className="mt-1 h-1 w-16 rounded bg-slate-800 overflow-hidden">
              <div
                className={`h-full ${node.kind === 'TOF' ? 'bg-sky-400' : 'bg-emerald-400'}`}
                style={{ width: `${pct}%` }}
              />
            </div>
          </div>
        );
      }
      case 'CTU': {
        const c = memory.C[node.address];
        return (
          <div
            className="flex flex-col items-center rounded border px-2 py-1 text-[10px] font-mono tabular-nums bg-[#14171D]"
            style={{ borderColor: stroke }}
          >
            <span className="font-bold text-slate-200 flex items-center gap-1">
              <span>CTU {node.address}</span>
              <span
                className={`inline-block w-1.5 h-1.5 rounded-full ${
                  c?.q ? 'bg-emerald-400' : 'bg-slate-600'
                }`}
              />
            </span>
            <span className="text-slate-400">
              CV: {c?.count ?? 0} / PV: {node.preset}
            </span>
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
      className={`group relative flex flex-col items-center px-1 py-1 rounded transition cursor-pointer ${
        selected ? 'ring-1 ring-sky-400 bg-sky-500/15' : 'hover:bg-slate-800/60'
      }`}
    >
      <span className="text-[10px] font-mono text-sky-300 leading-tight h-3 max-w-[84px] truncate">
        {alias || '\u00A0'}
      </span>
      <span className="text-[11px] font-mono text-slate-300 leading-tight mb-0.5 flex items-center gap-1">
        <span>{addr || node.kind}</span>
        {isForced && <span className="text-[9px] text-amber-300 font-bold">[F]</span>}
      </span>
      {renderGlyph()}
      {hasWarning && (
        <span
          title="Linter warning"
          className="absolute -top-1 -right-1 h-3.5 w-3.5 rounded-full bg-amber-500 text-[9px] font-bold text-slate-950 flex items-center justify-center"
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
      <div className="flex items-center">
        {node.children.map((child, idx) => {
          const childPower = telemetry.nodePower[child.id] ?? { in: false, out: false };
          return (
            <React.Fragment key={child.id}>
              {idx > 0 && (
                <div
                  className="h-[2.5px] w-4 shrink-0"
                  style={{ backgroundColor: wireColor(childPower.in) }}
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
    return (
      <div className="flex flex-col">
        {node.branches.map((branch, idx) => {
          const isFirst = idx === 0;
          const isLast = idx === node.branches.length - 1;
          const bPower = telemetry.nodePower[branch.id] ?? { in: false, out: false };

          return (
            <div key={branch.id} className="flex items-stretch">
              <div className="relative w-3 shrink-0 flex items-center">
                {!isFirst && (
                  <div
                    className="absolute top-0 left-0 h-1/2 w-[2.5px]"
                    style={{ backgroundColor: wireColor(power.in) }}
                  />
                )}
                {!isLast && (
                  <div
                    className="absolute bottom-0 left-0 h-1/2 w-[2.5px]"
                    style={{ backgroundColor: wireColor(power.in) }}
                  />
                )}
                <div
                  className="h-[2.5px] w-full"
                  style={{ backgroundColor: wireColor(bPower.in) }}
                />
              </div>

              <div className="py-1 flex items-center flex-1">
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
                  className="h-[2.5px] flex-1 min-w-[12px]"
                  style={{ backgroundColor: wireColor(bPower.out) }}
                />
              </div>

              <div className="relative w-3 shrink-0 flex items-center">
                {!isFirst && (
                  <div
                    className="absolute top-0 right-0 h-1/2 w-[2.5px]"
                    style={{ backgroundColor: wireColor(power.out) }}
                  />
                )}
                {!isLast && (
                  <div
                    className="absolute bottom-0 right-0 h-1/2 w-[2.5px]"
                    style={{ backgroundColor: wireColor(power.out) }}
                  />
                )}
                <div
                  className="h-[2.5px] w-full"
                  style={{ backgroundColor: wireColor(bPower.out) }}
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
  onChangeProgram,
  onTogglePlcRun,
  onSingleScan,
  onResetPlc,
  onSetForce,
  onLoadTemplate,
}) => {
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [insertPos, setInsertPos] = useState<'auto' | 'before' | 'after'>('auto');
  const [watchGroup, setWatchGroup] = useState<'all' | 'inputs' | 'outputs' | 'timers'>('all');
  const warningNodeIds = useMemo(() => new Set(warnings.map((w) => w.nodeId)), [warnings]);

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

  return (
    <div className="flex-1 flex flex-col min-h-0 bg-[#14171D] overflow-hidden select-none">
      {/* PLC Workbench Top Bar */}
      <div className="px-4 py-2 bg-[#1B1F26] border-b border-[#2B313C] flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2.5 flex-wrap">
          <Cpu className="w-4 h-4 text-emerald-400 shrink-0" />
          <input
            type="text"
            aria-label="PLC program name"
            value={program.name ?? 'IEC 61131-3 Ladder PLC'}
            onChange={(e) => onChangeProgram({ ...program, name: e.target.value })}
            className="bg-transparent border border-transparent hover:border-[#2E3542] focus:border-sky-500 focus:bg-[#13161C] rounded px-1.5 py-0.5 text-xs font-semibold text-white focus:outline-none w-48"
          />
          <span className="text-[11px] font-mono tabular-nums text-slate-400">
            <span className={plcRunning ? 'text-emerald-400 font-semibold' : 'text-slate-400'}>
              {plcRunning ? 'RUN' : 'STOP'}
            </span>
            {' · '}Scan #{telemetry.scanCount}
          </span>
          <select
            aria-label="PLC template"
            value=""
            onChange={(e) => {
              if (e.target.value) {
                onLoadTemplate(e.target.value);
                setSelectedNodeId(null);
              }
            }}
            className="bg-[#13161C] border border-[#2E3542] text-slate-200 text-xs rounded px-2 py-1 focus:outline-none focus:border-sky-500 cursor-pointer"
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
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onTogglePlcRun}
            className={`flex items-center gap-1.5 px-3 py-1 text-xs font-semibold rounded transition-colors cursor-pointer ${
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
            className="flex items-center gap-1 px-2.5 py-1 text-xs text-slate-200 bg-[#232933] hover:bg-[#2F3746] rounded border border-[#313948] cursor-pointer"
          >
            <StepForward className="w-3.5 h-3.5 text-sky-400" />
            <span>Step 1 Scan</span>
          </button>
          <button
            type="button"
            onClick={onResetPlc}
            title="Reset PLC memory (I/Q/M/T/C)"
            className="p-1.5 text-slate-300 hover:text-white bg-[#232933] hover:bg-[#2F3746] rounded border border-[#313948] cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
          <div className="h-4 w-px bg-[#2E3542] mx-1" />
          <button
            type="button"
            onClick={() =>
              onChangeProgram({
                ...program,
                rungs: [...program.rungs, createEmptyRung(program.rungs.length)],
              })
            }
            className="flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-sky-200 bg-sky-600/20 hover:bg-sky-600/30 border border-sky-500/40 rounded cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Rung</span>
          </button>
        </div>
      </div>

      {/* Main Split: Ladder Diagram Canvas + Right I/O Force & Node Editor Strip */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        {/* Ladder Diagram Scroll Area */}
        <div className="flex-1 overflow-auto p-4 space-y-3">
          {/* AST Insert & Node Editor Toolbar for Selected Node */}
          {selectedLeaf && selectedContext && (
            <div className="flex flex-wrap items-center gap-2 px-3 py-2 rounded-md bg-[#1B1F26] border border-[#313948] text-xs">
              <span className="text-slate-400 font-mono text-[11px]">
                Selected: <strong className="text-sky-300">{selectedLeaf.kind}</strong>
              </span>

              {swapOptions && (
                <select
                  aria-label="Swap instruction type"
                  value={selectedLeaf.kind}
                  onChange={(e) => swapSelectedKind(e.target.value as LeafNode['kind'])}
                  className="bg-[#13161C] border border-[#313948] rounded px-1.5 py-0.5 font-mono text-[11px] text-sky-200 focus:outline-none focus:border-sky-500 cursor-pointer"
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
                    className="w-20 bg-[#13161C] border border-[#313948] rounded px-2 py-0.5 font-mono text-xs text-white focus:outline-none focus:border-sky-500"
                  />
                  <input
                    type="text"
                    placeholder="Symbol alias..."
                    aria-label="Symbol table alias"
                    value={program.symbolTable?.[selectedLeaf.address] ?? ''}
                    onChange={(e) => updateSymbolAlias(selectedLeaf.address, e.target.value)}
                    className="w-28 bg-[#13161C] border border-[#313948] rounded px-2 py-0.5 font-mono text-[11px] text-sky-200 placeholder:text-slate-600 focus:outline-none focus:border-sky-500"
                  />
                </>
              )}

              {(selectedLeaf.kind === 'TON' || selectedLeaf.kind === 'TOF') && (
                <label className="flex items-center gap-1 text-[11px] text-slate-400">
                  <span>Preset (ms):</span>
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
                    className="w-20 bg-[#13161C] border border-[#313948] rounded px-1.5 py-0.5 font-mono text-xs text-white"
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
                    className="w-16 bg-[#13161C] border border-[#313948] rounded px-1.5 py-0.5 font-mono text-xs text-white"
                  />
                </label>
              )}

              <div className="h-4 w-px bg-[#2E3542]" />

              <div className="flex items-center bg-[#13161C] border border-[#2E3542] rounded p-0.5 text-[10px] font-mono">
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
                      insertPos === pos ? 'bg-sky-600 text-white' : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {pos}
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={() => insertSeriesElement('NO')}
                className="px-2 py-0.5 rounded bg-[#232933] hover:bg-[#2F3746] text-slate-200 font-mono text-[11px] cursor-pointer"
              >
                + NO
              </button>
              <button
                type="button"
                onClick={() => insertSeriesElement('NC')}
                className="px-2 py-0.5 rounded bg-[#232933] hover:bg-[#2F3746] text-slate-200 font-mono text-[11px] cursor-pointer"
              >
                + NC
              </button>
              <button
                type="button"
                onClick={() => insertSeriesElement('R_TRIG')}
                title="Insert Rising Edge Contact |P|"
                className="px-2 py-0.5 rounded bg-[#232933] hover:bg-[#2F3746] text-sky-300 font-mono text-[11px] cursor-pointer"
              >
                + |P|
              </button>
              <button
                type="button"
                onClick={() => insertSeriesElement('F_TRIG')}
                title="Insert Falling Edge Contact |N|"
                className="px-2 py-0.5 rounded bg-[#232933] hover:bg-[#2F3746] text-sky-300 font-mono text-[11px] cursor-pointer"
              >
                + |N|
              </button>
              <button
                type="button"
                onClick={insertOrBranch}
                className="flex items-center gap-1 px-2 py-0.5 rounded bg-[#232933] hover:bg-[#2F3746] text-sky-300 font-mono text-[11px] cursor-pointer"
              >
                <GitBranch className="w-3 h-3" />
                OR
              </button>
              <button
                type="button"
                onClick={() => insertSeriesElement('TON')}
                className="px-2 py-0.5 rounded bg-[#232933] hover:bg-[#2F3746] text-slate-200 font-mono text-[11px] cursor-pointer"
              >
                + TON
              </button>
              <button
                type="button"
                onClick={() => insertSeriesElement('TOF')}
                className="px-2 py-0.5 rounded bg-[#232933] hover:bg-[#2F3746] text-slate-200 font-mono text-[11px] cursor-pointer"
              >
                + TOF
              </button>
              <button
                type="button"
                onClick={() => insertSeriesElement('CTU')}
                className="px-2 py-0.5 rounded bg-[#232933] hover:bg-[#2F3746] text-slate-200 font-mono text-[11px] cursor-pointer"
              >
                + CTU
              </button>
              <button
                type="button"
                onClick={() => insertSeriesElement('CTU_RESET')}
                title="Insert Counter Reset Coil (CR)"
                className="px-2 py-0.5 rounded bg-[#232933] hover:bg-[#2F3746] text-slate-200 font-mono text-[11px] cursor-pointer"
              >
                + CR
              </button>
              <button
                type="button"
                onClick={() => insertSeriesElement('COIL')}
                className="px-2 py-0.5 rounded bg-[#232933] hover:bg-[#2F3746] text-slate-200 font-mono text-[11px] cursor-pointer"
              >
                + COIL
              </button>
              <button
                type="button"
                onClick={() => insertSeriesElement('SET')}
                className="px-2 py-0.5 rounded bg-[#232933] hover:bg-[#2F3746] text-slate-200 font-mono text-[11px] cursor-pointer"
              >
                + SET
              </button>
              <button
                type="button"
                onClick={() => insertSeriesElement('RESET')}
                className="px-2 py-0.5 rounded bg-[#232933] hover:bg-[#2F3746] text-slate-200 font-mono text-[11px] cursor-pointer"
              >
                + RST
              </button>
              <button
                type="button"
                onClick={() => {
                  mutateSelectedRung((root) => removeNodeFromTree(root, selectedLeaf.id));
                  setSelectedNodeId(null);
                }}
                title="Delete selected ladder element"
                className="ml-auto p-1 rounded text-rose-400 hover:bg-rose-500/20 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {!selectedContext && (
            <div className="px-3 py-1.5 rounded-md bg-[#181C23] border border-[#262C37] text-[11px] text-slate-400">
              Click any contact, edge trigger (|P|/|N|), timer (TON/TOF), counter (CTU), or coil below to edit its address, swap instruction type, or insert logic elements.
            </div>
          )}

          {/* Live Power-Flow Ladder Rungs */}
          <div className="flex flex-col gap-3 rounded-lg bg-[#0E1116] p-4 border border-[#2B313C] overflow-x-auto">
            {program.rungs.map((rung, idx) => {
              const rootPower = telemetry.nodePower[rung.root.id] ?? { in: true, out: false };
              return (
                <div key={rung.id} className="flex flex-col">
                  <div className="mb-1 flex items-center justify-between gap-2 text-xs text-slate-400 font-mono">
                    <div className="flex items-center gap-2 flex-1 min-w-0">
                      <span className="rounded bg-[#232933] px-1.5 py-0.5 text-slate-200 shrink-0">
                        NW {idx + 1}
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
                        className="font-sans text-xs text-slate-300 bg-transparent border border-transparent hover:border-[#2B313C] focus:border-sky-500 focus:bg-[#14171D] rounded px-1.5 py-0.5 focus:outline-none flex-1 min-w-[140px]"
                      />
                    </div>
                    <div className="flex items-center gap-0.5 shrink-0">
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

                  <div className="flex items-stretch">
                    {/* Left Power Rail (+24V Logic Bus) */}
                    <div className="w-1 bg-emerald-500 rounded-sm shrink-0" />
                    <div className="flex items-center flex-1 py-2">
                      <div className="h-[2.5px] w-4 bg-emerald-500 shrink-0" />
                      <LadderNodeView
                        node={rung.root}
                        memory={memory}
                        telemetry={telemetry}
                        warningNodeIds={warningNodeIds}
                        symbolTable={program.symbolTable}
                        forces={forces}
                        selectedNodeId={selectedNodeId}
                        onSelectNode={setSelectedNodeId}
                      />
                      <div
                        className="h-[2.5px] flex-1 min-w-[24px]"
                        style={{ backgroundColor: wireColor(rootPower.out) }}
                      />
                    </div>
                    {/* Right Return Rail (0V Logic Bus) */}
                    <div className="w-1 bg-slate-600 rounded-sm shrink-0" />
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
        <div className="w-[264px] shrink-0 bg-[#1B1F26] border-l border-[#2B313C] flex flex-col overflow-hidden">
          <div className="p-3 border-b border-[#2B313C] space-y-2">
            <div>
              <div className="text-xs font-semibold text-slate-200">I/O Force &amp; Watch Table</div>
              <div className="text-[10.5px] text-slate-500 mt-0.5 leading-snug">
                Q0.0→Y1 · Q0.1→Y2 · I0.0→Start · I0.1→E-Stop · I0.2/I0.3→a0/a1 · I0.4–I0.7→Sensors
              </div>
            </div>
            <div className="grid grid-cols-4 gap-1 bg-[#14171D] p-0.5 rounded border border-[#2B313C] text-[10px] font-medium">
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
                  className={`py-1 rounded cursor-pointer transition-colors ${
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

          <div className="flex-1 overflow-y-auto p-3 space-y-1.5">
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
                  className="flex items-center justify-between gap-1.5 px-2 py-1.5 rounded bg-[#14171D] border border-[#262C37] text-[11px]"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 font-mono tabular-nums">
                      <span className={val ? 'text-emerald-400 font-semibold' : 'text-slate-300'}>
                        {addr}
                      </span>
                      {force !== 'AUTO' && (
                        <span className="px-1 rounded bg-amber-500/20 text-amber-300 text-[9px] font-bold">
                          [F]
                        </span>
                      )}
                    </div>
                    {alias && <div className="text-[10px] text-slate-500 truncate">{alias}</div>}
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
              <div className="pt-2 space-y-1.5">
                {timerEntries.length > 0 && (
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                    Timers (TON / TOF)
                  </div>
                )}
                {timerEntries.map(([addr, t]) => (
                  <div
                    key={addr}
                    className="flex items-center justify-between px-2 py-1 rounded bg-[#14171D] border border-[#262C37] text-[11px] font-mono tabular-nums"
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
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 pt-1">
                    Counters (CTU)
                  </div>
                )}
                {counterEntries.map(([addr, c]) => (
                  <div
                    key={addr}
                    className="flex items-center justify-between px-2 py-1 rounded bg-[#14171D] border border-[#262C37] text-[11px] font-mono tabular-nums"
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
                    <div className="text-[11px] text-slate-500 py-4 text-center">
                      No active timers or counters scanned yet. Run PLC or Step 1 Scan.
                    </div>
                  )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

