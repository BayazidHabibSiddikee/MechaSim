import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Cable,
  Crosshair,
  Link2,
  Link2Off,
  RefreshCw,
  Search,
  Sparkles,
  Unlink,
  X,
} from 'lucide-react';
import { CircuitComponent, SimulationSnapshot } from '../types/circuit';
import { ForceValue, PLCMemory, PLCProgram } from '../plc/types';
import {
  PLC_DI_CHANNELS,
  PLC_DO_CHANNELS,
  PLC_MARKER_CHANNELS,
  PhysicalIoDevice,
  PhysicalIoDirection,
  ProgramAddressRef,
  buildAutoAssignIoPatches,
  buildSyncTagsToSymbolTable,
  detectIoAddressConflicts,
  extractPhysicalIoDevices,
  extractProgramAddressUsage,
  sanitizePlcTag,
} from '../plc/ioMapping';

export interface PlcIoMappingDashboardProps {
  program: PLCProgram;
  memory: PLCMemory;
  forces: Record<string, ForceValue>;
  components?: CircuitComponent[];
  simSnapshot?: SimulationSnapshot | null;
  onChangeProgram: (next: PLCProgram) => void;
  onSetForce: (address: string, mode: ForceValue) => void;
  onUpdateComponentProperties?: (
    compId: string,
    patch: Record<string, number | string | boolean>
  ) => void;
  onSelectCircuitComponent?: (compId: string) => void;
  onJumpToLadderNode: (nodeId: string) => void;
}

type MappingFilter = 'all' | 'di' | 'do' | 'memory';

interface WireSegment {
  key: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  busX: number;
  direction: PhysicalIoDirection;
  active: boolean;
  conflict: boolean;
  isAutoDefault: boolean;
  highlighted: boolean;
  dimmed: boolean;
}

/**
 * Generates an orthogonal-rounded industrial PLC harness path between left lug (x1, y1)
 * and right lug (x2, y2) routed through lane X-coordinate `busX`.
 */
function buildHarnessPath(x1: number, y1: number, x2: number, y2: number, busX: number): string {
  const dy = y2 - y1;
  if (Math.abs(dy) < 2) {
    return `M ${x1} ${y1} L ${x2} ${y2}`;
  }
  const r = Math.min(8, Math.abs(dy) / 2, Math.max(0, (busX - x1) * 0.45), Math.max(0, (x2 - busX) * 0.45));
  const dir = dy > 0 ? 1 : -1;
  return [
    `M ${x1} ${y1}`,
    `L ${busX - r} ${y1}`,
    `Q ${busX} ${y1} ${busX} ${y1 + dir * r}`,
    `L ${busX} ${y2 - dir * r}`,
    `Q ${busX} ${y2} ${busX + r} ${y2}`,
    `L ${x2} ${y2}`,
  ].join(' ');
}

export const PlcIoMappingDashboard: React.FC<PlcIoMappingDashboardProps> = ({
  program,
  memory,
  forces,
  components = [],
  simSnapshot,
  onChangeProgram,
  onSetForce,
  onUpdateComponentProperties,
  onSelectCircuitComponent,
  onJumpToLadderNode,
}) => {
  const [filter, setFilter] = useState<MappingFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [linkingDeviceKey, setLinkingDeviceKey] = useState<string | null>(null);
  const [draggingDeviceKey, setDraggingDeviceKey] = useState<string | null>(null);
  const [dropHoverAddr, setDropHoverAddr] = useState<string | null>(null);
  const [hoveredKey, setHoveredKey] = useState<string | null>(null);
  const [hoveredAddr, setHoveredAddr] = useState<string | null>(null);

  const devices = useMemo(
    () => extractPhysicalIoDevices(components, simSnapshot),
    [components, simSnapshot]
  );

  const addressUsage = useMemo(() => extractProgramAddressUsage(program), [program]);
  const conflicts = useMemo(() => detectIoAddressConflicts(devices), [devices]);

  const devicesByAddress = useMemo(() => {
    const map: Record<string, PhysicalIoDevice[]> = {};
    for (const dev of devices) {
      if (!dev.effectiveAddress) continue;
      if (!map[dev.effectiveAddress]) map[dev.effectiveAddress] = [];
      map[dev.effectiveAddress].push(dev);
    }
    return map;
  }, [devices]);

  const linkingDevice = useMemo(
    () => devices.find((d) => d.key === linkingDeviceKey) ?? null,
    [devices, linkingDeviceKey]
  );

  const draggingDevice = useMemo(
    () => devices.find((d) => d.key === draggingDeviceKey) ?? null,
    [devices, draggingDeviceKey]
  );

  const normalizedQuery = searchQuery.trim().toLowerCase();

  const matchesQuery = useCallback(
    (fields: Array<string | undefined>) => {
      if (!normalizedQuery) return true;
      return fields.some((f) => f && f.toLowerCase().includes(normalizedQuery));
    },
    [normalizedQuery]
  );

  const visibleDiDevices = useMemo(() => {
    if (filter === 'do' || filter === 'memory') return [];
    return devices.filter(
      (d) =>
        d.direction === 'DI' &&
        matchesQuery([
          d.compName,
          d.category,
          d.deviceTag,
          d.effectiveAddress,
          d.effectiveAddress ? program.symbolTable?.[d.effectiveAddress] : '',
        ])
    );
  }, [devices, filter, matchesQuery, program.symbolTable]);

  const visibleDoDevices = useMemo(() => {
    if (filter === 'di' || filter === 'memory') return [];
    return devices.filter(
      (d) =>
        d.direction === 'DO' &&
        matchesQuery([
          d.compName,
          d.category,
          d.deviceTag,
          d.effectiveAddress,
          d.effectiveAddress ? program.symbolTable?.[d.effectiveAddress] : '',
        ])
    );
  }, [devices, filter, matchesQuery, program.symbolTable]);

  const visibleDiChannels = useMemo(() => {
    if (filter === 'do' || filter === 'memory') return [];
    return PLC_DI_CHANNELS.filter((addr) => {
      const bound = devicesByAddress[addr] ?? [];
      return matchesQuery([
        addr,
        program.symbolTable?.[addr],
        ...bound.flatMap((b) => [b.compName, b.deviceTag]),
      ]);
    });
  }, [filter, devicesByAddress, matchesQuery, program.symbolTable]);

  const visibleDoChannels = useMemo(() => {
    if (filter === 'di' || filter === 'memory') return [];
    return PLC_DO_CHANNELS.filter((addr) => {
      const bound = devicesByAddress[addr] ?? [];
      return matchesQuery([
        addr,
        program.symbolTable?.[addr],
        ...bound.flatMap((b) => [b.compName, b.deviceTag]),
      ]);
    });
  }, [filter, devicesByAddress, matchesQuery, program.symbolTable]);

  const timerCounterAddresses = useMemo(() => {
    const timers = new Set<string>(Object.keys(memory.T));
    const counters = new Set<string>(Object.keys(memory.C));
    for (const addr of Object.keys(addressUsage)) {
      if (/^T\d+$/.test(addr)) timers.add(addr);
      if (/^C\d+$/.test(addr)) counters.add(addr);
    }
    return {
      timers: Array.from(timers).sort(),
      counters: Array.from(counters).sort(),
    };
  }, [memory.T, memory.C, addressUsage]);

  useEffect(() => {
    if (!linkingDeviceKey) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLinkingDeviceKey(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [linkingDeviceKey]);

  const updateSymbolTag = useCallback(
    (address: string, tagValue: string) => {
      const cleanAddr = address.trim().toUpperCase();
      if (!cleanAddr) return;
      const nextTable = { ...(program.symbolTable ?? {}) };
      if (tagValue.trim() === '') {
        delete nextTable[cleanAddr];
      } else {
        nextTable[cleanAddr] = tagValue;
      }
      onChangeProgram({ ...program, symbolTable: nextTable });
    },
    [program, onChangeProgram]
  );

  const assignDeviceToAddress = useCallback(
    (dev: PhysicalIoDevice, nextAddr: string) => {
      if (!onUpdateComponentProperties) return;
      const cleanAddr = nextAddr.trim().toUpperCase();
      onUpdateComponentProperties(dev.compId, { [dev.addressProperty]: cleanAddr });

      if (cleanAddr && !program.symbolTable?.[cleanAddr]) {
        const suggested = sanitizePlcTag(dev.deviceTag || dev.compName);
        if (suggested) {
          onChangeProgram({
            ...program,
            symbolTable: { ...(program.symbolTable ?? {}), [cleanAddr]: suggested },
          });
        }
      }
    },
    [onUpdateComponentProperties, program, onChangeProgram]
  );

  const handleAutoMap = useCallback(() => {
    if (!onUpdateComponentProperties) return;
    const { compPatches, nextSymbolTable } = buildAutoAssignIoPatches(
      devices,
      program.symbolTable ?? {}
    );
    for (const [compId, patch] of Object.entries(compPatches)) {
      onUpdateComponentProperties(compId, patch);
    }
    onChangeProgram({ ...program, symbolTable: nextSymbolTable });
  }, [devices, onUpdateComponentProperties, onChangeProgram, program]);

  const handleSyncTagsToLadder = useCallback(() => {
    const { nextSymbolTable } = buildSyncTagsToSymbolTable(devices, program.symbolTable ?? {});
    onChangeProgram({ ...program, symbolTable: nextSymbolTable });
  }, [devices, onChangeProgram, program]);

  const handleClearExplicitMaps = useCallback(() => {
    if (!onUpdateComponentProperties) return;
    const patchesByComp: Record<string, Record<string, string>> = {};
    for (const d of devices) {
      if (!d.explicitAddress) continue;
      if (!patchesByComp[d.compId]) patchesByComp[d.compId] = {};
      patchesByComp[d.compId][d.addressProperty] = '';
    }
    for (const [compId, patch] of Object.entries(patchesByComp)) {
      onUpdateComponentProperties(compId, patch);
    }
    setLinkingDeviceKey(null);
  }, [devices, onUpdateComponentProperties]);

  const mappedExplicitCount = devices.filter((d) => Boolean(d.explicitAddress)).length;
  const effectiveMappedCount = devices.filter((d) => Boolean(d.effectiveAddress)).length;
  const unmappedCount = devices.length - effectiveMappedCount;
  const conflictCount = Object.keys(conflicts).length;
  const canEditHardware = Boolean(onUpdateComponentProperties);

  return (
    <div className="flex-1 flex flex-col min-h-0 bg-[#14171D] overflow-hidden select-none">
      {/* Compact Single-Row Filter & Batch Actions Bar */}
      <div className="px-4 py-2 bg-[#181C23] border-b border-[#2B313C] flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <div className="flex items-center p-0.5 bg-[#111419] border border-[#2B313C] rounded text-xs shrink-0">
            {(
              [
                ['all', 'All I/O'],
                ['di', 'DI Inputs'],
                ['do', 'DO Outputs'],
                ['memory', 'Markers & Blocks'],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setFilter(id)}
                className={`px-2 py-1 rounded text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  filter === id
                    ? 'bg-sky-600 text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="relative shrink-0">
            <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              aria-label="Filter I/O devices and PLC tags"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter tag, pin, part..."
              className="pl-7 pr-6 py-1 w-40 bg-[#111419] border border-[#2E3542] rounded text-xs text-slate-200 placeholder:text-slate-500 focus:outline-none focus:border-sky-500"
            />
            {searchQuery && (
              <button
                type="button"
                aria-label="Clear I/O filter"
                onClick={() => setSearchQuery('')}
                className="absolute right-1.5 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-200 cursor-pointer"
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </div>

          <span className="text-[11px] font-mono tabular-nums text-slate-400 whitespace-nowrap">
            {effectiveMappedCount}/{devices.length} linked
            {conflictCount > 0 && (
              <span className="text-rose-400 font-semibold">
                {' · '}
                {conflictCount} {conflictCount === 1 ? 'conflict' : 'conflicts'}
              </span>
            )}
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            disabled={!canEditHardware || unmappedCount === 0}
            onClick={handleAutoMap}
            title="Assign unassigned schematic inputs and outputs to free I0.x / Q0.x channels"
            className="flex items-center gap-1 px-2 py-1 text-xs font-medium text-emerald-200 bg-emerald-600/15 hover:bg-emerald-600/25 disabled:opacity-40 disabled:cursor-not-allowed border border-emerald-500/40 rounded whitespace-nowrap shrink-0 cursor-pointer transition-colors"
          >
            <Sparkles className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
            <span>Auto-Map</span>
          </button>
          <button
            type="button"
            disabled={effectiveMappedCount === 0}
            onClick={handleSyncTagsToLadder}
            title="Copy physical device tags (e.g. B1, Y1) into PLC Ladder symbol aliases"
            className="flex items-center gap-1 px-2 py-1 text-xs font-medium text-sky-200 bg-sky-600/15 hover:bg-sky-600/25 disabled:opacity-40 disabled:cursor-not-allowed border border-sky-500/40 rounded whitespace-nowrap shrink-0 cursor-pointer transition-colors"
          >
            <RefreshCw className="w-3.5 h-3.5 text-sky-400 shrink-0" />
            <span>Sync Tags</span>
          </button>
          <button
            type="button"
            disabled={!canEditHardware || mappedExplicitCount === 0}
            onClick={handleClearExplicitMaps}
            title="Clear all explicit plc_input / plc_output assignments"
            className="flex items-center gap-1 px-2 py-1 text-xs text-slate-300 bg-[#232933] hover:bg-[#2F3746] disabled:opacity-40 disabled:cursor-not-allowed border border-[#313948] rounded whitespace-nowrap shrink-0 cursor-pointer transition-colors"
          >
            <Link2Off className="w-3.5 h-3.5 shrink-0" />
            <span>Clear</span>
          </button>
        </div>
      </div>

      {/* Interactive Link-Mode Banner */}
      {linkingDevice && (
        <div className="px-4 py-1.5 bg-sky-600/15 border-b border-sky-500/40 flex items-center justify-between text-xs shrink-0">
          <div className="flex items-center gap-2 text-sky-200">
            <Cable className="w-3.5 h-3.5 text-sky-400 shrink-0" />
            <span>
              Binding <strong className="font-semibold text-white">{linkingDevice.compName}</strong>
              {' ('}
              <span className="font-mono">{linkingDevice.deviceTag || linkingDevice.category}</span>
              {') — Click any '}
              <span className="font-mono font-semibold text-white">
                {linkingDevice.direction === 'DI' ? 'I0.0–I0.7' : 'Q0.0–Q0.7'}
              </span>
              {' terminal on the right, or press Esc to cancel.'}
            </span>
          </div>
          <button
            type="button"
            onClick={() => setLinkingDeviceKey(null)}
            className="px-2 py-0.5 rounded bg-[#232933] hover:bg-[#2F3746] text-slate-200 text-[11px] cursor-pointer"
          >
            Cancel
          </button>
        </div>
      )}

      {/* Main Content */}
      {filter === 'memory' ? (
        <MemoryAndBlocksPanel
          program={program}
          memory={memory}
          forces={forces}
          timers={timerCounterAddresses.timers}
          counters={timerCounterAddresses.counters}
          addressUsage={addressUsage}
          searchQuery={normalizedQuery}
          onUpdateTag={updateSymbolTag}
          onSetForce={onSetForce}
          onJumpToLadderNode={onJumpToLadderNode}
        />
      ) : (
        <div className="flex-1 overflow-y-auto p-4 space-y-5">
          {/* Section 1: Digital Inputs Patchbay (Sensors & Switches -> I0.0 - I0.7) */}
          {(filter === 'all' || filter === 'di') && (
            <IoPatchBaySection
              direction="DI"
              title="Digital Input Bus · Field Sensors & Switches"
              rackTitle="DI0 · 8×24V DC Sink"
              rackChannels={visibleDiChannels}
              devices={visibleDiDevices}
              allDevices={devices}
              devicesByAddress={devicesByAddress}
              program={program}
              memory={memory}
              forces={forces}
              conflicts={conflicts}
              addressUsage={addressUsage}
              canEditHardware={canEditHardware}
              linkingDevice={linkingDevice}
              draggingDevice={draggingDevice}
              draggingDeviceKey={draggingDeviceKey}
              dropHoverAddr={dropHoverAddr}
              hoveredKey={hoveredKey}
              hoveredAddr={hoveredAddr}
              onHoverDevice={setHoveredKey}
              onHoverAddr={setHoveredAddr}
              onToggleLink={(key) => setLinkingDeviceKey((prev) => (prev === key ? null : key))}
              onDragStartDevice={setDraggingDeviceKey}
              onDragEndDevice={() => {
                setDraggingDeviceKey(null);
                setDropHoverAddr(null);
              }}
              onSetDropHoverAddr={setDropHoverAddr}
              onAssignDevice={(dev, addr) => {
                assignDeviceToAddress(dev, addr);
                setLinkingDeviceKey(null);
                setDraggingDeviceKey(null);
                setDropHoverAddr(null);
              }}
              onUpdateTagProp={(compId, prop, val) =>
                onUpdateComponentProperties?.(compId, { [prop]: val })
              }
              onUpdateSymbolTag={updateSymbolTag}
              onSetForce={onSetForce}
              onSelectCircuitComponent={onSelectCircuitComponent}
              onJumpToLadderNode={onJumpToLadderNode}
            />
          )}

          {/* Section 2: Digital Outputs Patchbay (Valves, Coils & Drives <- Q0.0 - Q0.7) */}
          {(filter === 'all' || filter === 'do') && (
            <IoPatchBaySection
              direction="DO"
              title="Digital Output Bus · Valves, Solenoids & Drives"
              rackTitle="DO0 · 8×24V DC Source"
              rackChannels={visibleDoChannels}
              devices={visibleDoDevices}
              allDevices={devices}
              devicesByAddress={devicesByAddress}
              program={program}
              memory={memory}
              forces={forces}
              conflicts={conflicts}
              addressUsage={addressUsage}
              canEditHardware={canEditHardware}
              linkingDevice={linkingDevice}
              draggingDevice={draggingDevice}
              draggingDeviceKey={draggingDeviceKey}
              dropHoverAddr={dropHoverAddr}
              hoveredKey={hoveredKey}
              hoveredAddr={hoveredAddr}
              onHoverDevice={setHoveredKey}
              onHoverAddr={setHoveredAddr}
              onToggleLink={(key) => setLinkingDeviceKey((prev) => (prev === key ? null : key))}
              onDragStartDevice={setDraggingDeviceKey}
              onDragEndDevice={() => {
                setDraggingDeviceKey(null);
                setDropHoverAddr(null);
              }}
              onSetDropHoverAddr={setDropHoverAddr}
              onAssignDevice={(dev, addr) => {
                assignDeviceToAddress(dev, addr);
                setLinkingDeviceKey(null);
                setDraggingDeviceKey(null);
                setDropHoverAddr(null);
              }}
              onUpdateTagProp={(compId, prop, val) =>
                onUpdateComponentProperties?.(compId, { [prop]: val })
              }
              onUpdateSymbolTag={updateSymbolTag}
              onSetForce={onSetForce}
              onSelectCircuitComponent={onSelectCircuitComponent}
              onJumpToLadderNode={onJumpToLadderNode}
            />
          )}
        </div>
      )}
    </div>
  );
};

interface IoPatchBaySectionProps {
  direction: PhysicalIoDirection;
  title: string;
  rackTitle: string;
  rackChannels: string[];
  devices: PhysicalIoDevice[];
  allDevices: PhysicalIoDevice[];
  devicesByAddress: Record<string, PhysicalIoDevice[]>;
  program: PLCProgram;
  memory: PLCMemory;
  forces: Record<string, ForceValue>;
  conflicts: Record<string, PhysicalIoDevice[]>;
  addressUsage: Record<string, ProgramAddressRef[]>;
  canEditHardware: boolean;
  linkingDevice: PhysicalIoDevice | null;
  draggingDevice: PhysicalIoDevice | null;
  draggingDeviceKey: string | null;
  dropHoverAddr: string | null;
  hoveredKey: string | null;
  hoveredAddr: string | null;
  onHoverDevice: (key: string | null) => void;
  onHoverAddr: (addr: string | null) => void;
  onToggleLink: (key: string) => void;
  onDragStartDevice: (key: string) => void;
  onDragEndDevice: () => void;
  onSetDropHoverAddr: (addr: string | null) => void;
  onAssignDevice: (dev: PhysicalIoDevice, addr: string) => void;
  onUpdateTagProp: (compId: string, prop: string, val: string) => void;
  onUpdateSymbolTag: (addr: string, val: string) => void;
  onSetForce: (addr: string, mode: ForceValue) => void;
  onSelectCircuitComponent?: (compId: string) => void;
  onJumpToLadderNode: (nodeId: string) => void;
}

const IoPatchBaySection: React.FC<IoPatchBaySectionProps> = ({
  direction,
  title,
  rackTitle,
  rackChannels,
  devices,
  allDevices,
  devicesByAddress,
  program,
  memory,
  forces,
  conflicts,
  addressUsage,
  canEditHardware,
  linkingDevice,
  draggingDevice,
  draggingDeviceKey,
  dropHoverAddr,
  hoveredKey,
  hoveredAddr,
  onHoverDevice,
  onHoverAddr,
  onToggleLink,
  onDragStartDevice,
  onDragEndDevice,
  onSetDropHoverAddr,
  onAssignDevice,
  onUpdateTagProp,
  onUpdateSymbolTag,
  onSetForce,
  onSelectCircuitComponent,
  onJumpToLadderNode,
}) => {
  const bayRef = useRef<HTMLDivElement | null>(null);
  const devicePortRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const terminalPortRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const [wireSegments, setWireSegments] = useState<WireSegment[]>([]);

  const recomputeWires = useCallback(() => {
    const container = bayRef.current;
    if (!container) {
      setWireSegments([]);
      return;
    }
    const cRect = container.getBoundingClientRect();
    const anyFocus = Boolean(hoveredKey || hoveredAddr || linkingDevice);

    const raw: Array<{
      dev: PhysicalIoDevice;
      x1: number;
      y1: number;
      x2: number;
      y2: number;
    }> = [];

    for (const dev of devices) {
      if (!dev.effectiveAddress) continue;
      const fromEl = devicePortRefs.current[dev.key];
      const toEl = terminalPortRefs.current[dev.effectiveAddress];
      if (!fromEl || !toEl) continue;

      const fRect = fromEl.getBoundingClientRect();
      const tRect = toEl.getBoundingClientRect();

      raw.push({
        dev,
        x1: fRect.right - cRect.left - 1,
        y1: fRect.top - cRect.top + fRect.height / 2,
        x2: tRect.left - cRect.left + 1,
        y2: tRect.top - cRect.top + tRect.height / 2,
      });
    }

    // Sort top-to-bottom so vertical bus tracks stagger cleanly without overlapping
    raw.sort((a, b) => a.y1 - b.y1);
    const total = raw.length;

    const segments: WireSegment[] = raw.map((item, idx) => {
      const span = item.x2 - item.x1;
      const laneFraction = total <= 1 ? 0.5 : 0.24 + (idx / (total - 1)) * 0.52;
      const busX = item.x1 + span * laneFraction;
      const highlighted =
        hoveredKey === item.dev.key ||
        hoveredAddr === item.dev.effectiveAddress ||
        linkingDevice?.key === item.dev.key;

      return {
        key: `${item.dev.key}->${item.dev.effectiveAddress}`,
        x1: item.x1,
        y1: item.y1,
        x2: item.x2,
        y2: item.y2,
        busX,
        direction: item.dev.direction,
        active:
          item.dev.direction === 'DI'
            ? item.dev.isLiveActive
            : Boolean(memory.Q[item.dev.effectiveAddress]),
        conflict: Boolean(conflicts[item.dev.effectiveAddress]),
        isAutoDefault: !item.dev.explicitAddress && Boolean(item.dev.autoDefaultAddress),
        highlighted,
        dimmed: anyFocus && !highlighted,
      };
    });

    setWireSegments(segments);
  }, [conflicts, devices, hoveredAddr, hoveredKey, linkingDevice, memory.Q]);

  useLayoutEffect(() => {
    recomputeWires();
  }, [recomputeWires, rackChannels, program.symbolTable]);

  useEffect(() => {
    const container = bayRef.current;
    if (!container) return;
    const ro = new ResizeObserver(() => recomputeWires());
    ro.observe(container);
    window.addEventListener('resize', recomputeWires);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', recomputeWires);
    };
  }, [recomputeWires]);

  const pool = direction === 'DI' ? PLC_DI_CHANNELS : PLC_DO_CHANNELS;
  const accentText = direction === 'DI' ? 'text-emerald-300' : 'text-amber-300';

  return (
    <section className="space-y-2">
      {/* Section Header */}
      <div className="flex items-center justify-between px-0.5">
        <div className="flex items-center gap-2">
          <h2 className={`text-xs font-semibold tracking-wide ${accentText}`}>{title}</h2>
          <span className="text-[11px] font-mono tabular-nums text-slate-500">
            {devices.length} {devices.length === 1 ? 'device' : 'devices'}
          </span>
        </div>
        <span className="text-[11px] font-mono text-slate-500">
          {direction === 'DI' ? 'Sensor / Switch → PLC DI' : 'PLC DO → Actuator / Valve'}
        </span>
      </div>

      {/* Scoped 3-Column Patchbay Grid with Flush Outer Edge Port Lugs */}
      <div
        ref={bayRef}
        className="relative grid grid-cols-[minmax(240px,1fr)_84px_minmax(385px,1.45fr)] gap-0 items-start"
      >
        {/* SVG Patch Bus Harness Layer (rendered above card backgrounds, behind edge lugs) */}
        <svg
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 w-full h-full overflow-visible z-20"
        >
          {wireSegments.map((seg) => {
            const path = buildHarnessPath(seg.x1, seg.y1, seg.x2, seg.y2, seg.busX);
            const stroke = seg.conflict
              ? '#f43f5e'
              : seg.active
                ? seg.direction === 'DI'
                  ? '#10b981'
                  : '#f59e0b'
                : seg.highlighted
                  ? '#38bdf8'
                  : '#64748b';

            return (
              <g
                key={seg.key}
                style={{
                  opacity: seg.dimmed ? 0.18 : seg.highlighted || seg.active ? 1 : 0.85,
                  transition: 'opacity 140ms ease',
                }}
              >
                {/* Dark cable halo so overlapping traces remain readable */}
                <path
                  d={path}
                  fill="none"
                  stroke="#0E1116"
                  strokeWidth={5.5}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <path
                  d={path}
                  fill="none"
                  stroke={stroke}
                  strokeWidth={seg.highlighted ? 2.6 : seg.active ? 2.2 : 1.75}
                  strokeDasharray={seg.isAutoDefault ? '5 4' : undefined}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </g>
            );
          })}
        </svg>

        {/* Left Column: Physical Schematic Devices */}
        <div className="space-y-2 z-10">
          {devices.length === 0 ? (
            <div className="rounded-md bg-[#181C23] border border-[#2B313C] px-4 py-6 text-center space-y-1">
              <div className="text-xs font-medium text-slate-300">
                No physical {direction === 'DI' ? 'input' : 'output'} devices in view
              </div>
              <p className="text-[11px] text-slate-500">
                {direction === 'DI'
                  ? 'Place sensors, limit switches, or pushbuttons in 2D to wire them to I0.0–I0.7.'
                  : 'Place directional valves, solenoids, lamps, or pumps in 2D to wire them to Q0.0–Q0.7.'}
              </p>
            </div>
          ) : (
            devices.map((dev) => {
              const isLinking = linkingDevice?.key === dev.key;
              const isConflict = Boolean(dev.effectiveAddress && conflicts[dev.effectiveAddress]);
              const isHighlighted =
                isLinking ||
                hoveredKey === dev.key ||
                (Boolean(dev.effectiveAddress) && hoveredAddr === dev.effectiveAddress);

              return (
                <div
                  key={dev.key}
                  draggable={canEditHardware}
                  onDragStart={(e) => {
                    onDragStartDevice(dev.key);
                    e.dataTransfer.setData('text/plain', dev.key);
                    e.dataTransfer.effectAllowed = 'link';
                  }}
                  onDragEnd={onDragEndDevice}
                  onMouseEnter={() => onHoverDevice(dev.key)}
                  onMouseLeave={() => onHoverDevice(null)}
                  className={`relative rounded-md bg-[#1A1E26] border px-3 py-2 transition-colors overflow-visible ${
                    isLinking
                      ? 'border-sky-400 bg-sky-500/10'
                      : isConflict
                        ? 'border-rose-500/70'
                        : isHighlighted
                          ? 'border-slate-500 bg-[#1F242E]'
                          : 'border-[#2B313C]'
                  }`}
                >
                  {/* Row 1: Device Title + Live State + Locate/Bind */}
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span
                          className={`text-[10px] font-mono font-semibold shrink-0 ${
                            direction === 'DI' ? 'text-emerald-400' : 'text-amber-400'
                          }`}
                        >
                          {dev.direction}
                        </span>
                        <span className="text-xs font-semibold text-slate-100 truncate">
                          {dev.compName}
                        </span>
                      </div>
                      <div className="text-[10.5px] text-slate-400 mt-0.5 flex items-center gap-1.5 truncate">
                        <span className="truncate">{dev.category}</span>
                        <span aria-hidden="true">·</span>
                        <span
                          className={`font-mono tabular-nums shrink-0 ${
                            dev.isLiveActive
                              ? direction === 'DI'
                                ? 'text-emerald-400'
                                : 'text-amber-400'
                              : 'text-slate-500'
                          }`}
                        >
                          {dev.liveDetail}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      {onSelectCircuitComponent && (
                        <button
                          type="button"
                          onClick={() => onSelectCircuitComponent(dev.compId)}
                          title="Locate component in 2D schematic"
                          className="p-1 rounded bg-[#232933] hover:bg-[#2F3746] text-slate-400 hover:text-white cursor-pointer"
                        >
                          <Crosshair className="w-3.5 h-3.5" />
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={!canEditHardware}
                        onClick={() => onToggleLink(dev.key)}
                        title="Click to bind to a PLC terminal"
                        className={`flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium whitespace-nowrap cursor-pointer transition-colors ${
                          isLinking
                            ? 'bg-sky-600 text-white'
                            : 'bg-[#232933] hover:bg-[#2F3746] text-slate-200 border border-[#313948]'
                        }`}
                      >
                        <Link2 className="w-3 h-3 shrink-0" />
                        <span>{isLinking ? 'Picking...' : 'Bind'}</span>
                      </button>
                    </div>
                  </div>

                  {/* Row 2: Device Tag + Pin Assignment Dropdown */}
                  <div className="mt-2 pt-1.5 border-t border-[#252B36] flex items-center gap-2 pr-1">
                    <label className="flex items-center gap-1.5 flex-1 min-w-0">
                      <span className="text-[10px] font-mono text-slate-500 shrink-0">Tag</span>
                      <input
                        type="text"
                        aria-label={`${dev.compName} ${dev.slot} tag`}
                        disabled={!canEditHardware}
                        value={dev.deviceTag}
                        placeholder="Tag"
                        onChange={(e) => onUpdateTagProp(dev.compId, dev.tagProperty, e.target.value)}
                        className="w-full min-w-0 bg-[#111419] border border-[#2C3340] rounded px-1.5 py-0.5 font-mono text-[11px] uppercase text-slate-100 focus:outline-none focus:border-sky-500"
                      />
                    </label>

                    <select
                      aria-label={`${dev.compName} ${dev.slot} PLC address`}
                      disabled={!canEditHardware}
                      value={dev.explicitAddress}
                      onChange={(e) => onAssignDevice(dev, e.target.value)}
                      className="bg-[#111419] border border-[#2C3340] rounded px-1.5 py-0.5 font-mono text-[11px] text-slate-100 focus:outline-none focus:border-sky-500 cursor-pointer shrink-0"
                    >
                      <option value="">
                        {dev.autoDefaultAddress ? `Auto (${dev.autoDefaultAddress})` : 'Unassigned'}
                      </option>
                      {pool.map((pin) => (
                        <option key={pin} value={pin}>
                          {pin}
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Flush Outer Right-Edge Terminal Port Lug */}
                  <div
                    ref={(el) => {
                      devicePortRefs.current[dev.key] = el;
                    }}
                    data-device-port={dev.key}
                    title={
                      dev.effectiveAddress
                        ? `Wired to ${dev.effectiveAddress}`
                        : 'Unwired terminal'
                    }
                    className={`absolute -right-[6px] top-1/2 -translate-y-1/2 w-3 h-3 rounded-[3px] border-2 z-30 ${
                      dev.effectiveAddress
                        ? isConflict
                          ? 'bg-rose-500 border-rose-200'
                          : dev.isLiveActive
                            ? direction === 'DI'
                              ? 'bg-emerald-400 border-emerald-100'
                              : 'bg-amber-400 border-amber-100'
                            : 'bg-sky-500 border-sky-200'
                        : 'bg-[#14171D] border-[#424C5E]'
                    }`}
                  />
                </div>
              );
            })
          )}
        </div>

        {/* Center Wire Routing Gutter */}
        <div aria-hidden="true" className="h-full min-h-[120px]" />

        {/* Right Column: Compact PLC Hardware Terminal Rack Module */}
        <div className="rounded-md bg-[#171B22] border border-[#2B313C] z-10 overflow-visible">
          {/* Rack Faceplate Header with 8-Bit Live Status Bank */}
          <div className="px-3 py-2 bg-[#1D222B] border-b border-[#2B313C] flex items-center justify-between gap-2 rounded-t-md">
            <div className="flex items-center gap-2 min-w-0">
              <span className={`font-mono text-xs font-semibold ${accentText}`}>
                {rackTitle}
              </span>
              <span className="text-[10.5px] font-mono text-slate-500 truncate">
                {direction === 'DI' ? 'I0.0–I0.7' : 'Q0.0–Q0.7'}
              </span>
            </div>

            {/* 8-channel PLC faceplate LED bank */}
            <div className="flex items-center gap-1 shrink-0" title="8-bit channel status bank">
              {(direction === 'DI' ? PLC_DI_CHANNELS : PLC_DO_CHANNELS).map((ch, bitIdx) => {
                const high = direction === 'DI' ? Boolean(memory.I[ch]) : Boolean(memory.Q[ch]);
                return (
                  <div
                    key={ch}
                    className={`w-3.5 h-3.5 rounded-[2px] border flex items-center justify-center font-mono text-[8.5px] tabular-nums ${
                      high
                        ? direction === 'DI'
                          ? 'bg-emerald-500/25 border-emerald-400 text-emerald-300 font-bold'
                          : 'bg-amber-500/25 border-amber-400 text-amber-300 font-bold'
                        : 'bg-[#111419] border-[#2C3340] text-slate-600'
                    }`}
                  >
                    {bitIdx}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Terminal Rows (No nested cards — clean hairline dividers) */}
          <div className="divide-y divide-[#232934] overflow-visible">
            {rackChannels.map((addr) => (
              <PlcTerminalRow
                key={addr}
                address={addr}
                direction={direction}
                isHigh={direction === 'DI' ? Boolean(memory.I[addr]) : Boolean(memory.Q[addr])}
                force={forces[addr] ?? 'AUTO'}
                symbolTag={program.symbolTable?.[addr] ?? ''}
                boundDevices={devicesByAddress[addr] ?? []}
                ladderRefs={addressUsage[addr] ?? []}
                hasConflict={Boolean(conflicts[addr])}
                activeTargetDevice={linkingDevice ?? draggingDevice}
                isDropHovered={dropHoverAddr === addr}
                isHighlighted={hoveredAddr === addr}
                portRef={(el) => {
                  terminalPortRefs.current[addr] = el;
                }}
                onHover={(hover) => onHoverAddr(hover ? addr : null)}
                onUpdateTag={(val) => onUpdateSymbolTag(addr, val)}
                onSetForce={(mode) => onSetForce(addr, mode)}
                onUnbindDevice={(dev) => onAssignDevice(dev, '')}
                onClickBind={() => {
                  if (linkingDevice && linkingDevice.direction === direction) {
                    onAssignDevice(linkingDevice, addr);
                  }
                }}
                onDragOver={(e) => {
                  if (draggingDevice && draggingDevice.direction === direction) {
                    e.preventDefault();
                    onSetDropHoverAddr(addr);
                  }
                }}
                onDragLeave={() => {
                  if (dropHoverAddr === addr) onSetDropHoverAddr(null);
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  onSetDropHoverAddr(null);
                  const key = e.dataTransfer.getData('text/plain') || draggingDeviceKey;
                  const dropped = allDevices.find((d) => d.key === key);
                  if (dropped && dropped.direction === direction) {
                    onAssignDevice(dropped, addr);
                  }
                }}
                onJumpToLadderNode={onJumpToLadderNode}
              />
            ))}
          </div>
        </div>
      </div>
    </section>
  );
};

interface PlcTerminalRowProps {
  address: string;
  direction: PhysicalIoDirection;
  isHigh: boolean;
  force: ForceValue;
  symbolTag: string;
  boundDevices: PhysicalIoDevice[];
  ladderRefs: ProgramAddressRef[];
  hasConflict: boolean;
  activeTargetDevice: PhysicalIoDevice | null;
  isDropHovered: boolean;
  isHighlighted: boolean;
  portRef: (el: HTMLDivElement | null) => void;
  onHover: (hover: boolean) => void;
  onUpdateTag: (next: string) => void;
  onSetForce: (mode: ForceValue) => void;
  onUnbindDevice: (dev: PhysicalIoDevice) => void;
  onClickBind: () => void;
  onDragOver: (e: React.DragEvent<HTMLDivElement>) => void;
  onDragLeave: () => void;
  onDrop: (e: React.DragEvent<HTMLDivElement>) => void;
  onJumpToLadderNode: (nodeId: string) => void;
}

const PlcTerminalRow: React.FC<PlcTerminalRowProps> = ({
  address,
  direction,
  isHigh,
  force,
  symbolTag,
  boundDevices,
  ladderRefs,
  hasConflict,
  activeTargetDevice,
  isDropHovered,
  isHighlighted,
  portRef,
  onHover,
  onUpdateTag,
  onSetForce,
  onUnbindDevice,
  onClickBind,
  onDragOver,
  onDragLeave,
  onDrop,
  onJumpToLadderNode,
}) => {
  const compatibleTarget = activeTargetDevice?.direction === direction;
  const incompatibleTarget = Boolean(activeTargetDevice && !compatibleTarget);

  return (
    <div role=\"button\" tabIndex={0}
      data-terminal-row={address}
      onMouseEnter={() => onHover(true)}
      onMouseLeave={() => onHover(false)}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
      onClick={() => {
        if (compatibleTarget) onClickBind();
      }}
      className={`relative px-3 py-2 transition-colors overflow-visible ${
        isDropHovered
          ? 'bg-sky-500/18'
          : compatibleTarget
            ? 'bg-sky-500/8 hover:bg-sky-500/16 cursor-pointer'
            : hasConflict
              ? 'bg-rose-500/10'
              : isHighlighted
                ? 'bg-[#202631]'
                : 'hover:bg-[#1B2029]'
      } ${incompatibleTarget ? 'opacity-45' : ''}`}
    >
      {/* Flush Outer Left-Edge Terminal Lug */}
      <div
        ref={portRef}
        data-terminal-port={address}
        className={`absolute -left-[6px] top-1/2 -translate-y-1/2 w-3 h-3 rounded-[3px] border-2 z-30 ${
          hasConflict
            ? 'bg-rose-500 border-rose-200'
            : isHigh
              ? direction === 'DI'
                ? 'bg-emerald-400 border-emerald-100'
                : 'bg-amber-400 border-amber-100'
              : boundDevices.length > 0
                ? 'bg-sky-500 border-sky-200'
                : 'bg-[#14171D] border-[#424C5E]'
        }`}
      />

      {/* Main Row: Channel ID + Voltage + Symbol Tag Input + Force Switch */}
      <div className="flex items-center gap-2">
        <div className="w-[78px] shrink-0 flex items-center gap-1.5 font-mono tabular-nums">
          <span
            className={`inline-block w-2 h-2 rounded-[2px] shrink-0 ${
              isHigh
                ? direction === 'DI'
                  ? 'bg-emerald-400'
                  : 'bg-amber-400'
                : 'bg-slate-600'
            }`}
          />
          <span
            className={`text-xs font-semibold ${
              isHigh
                ? direction === 'DI'
                  ? 'text-emerald-400'
                  : 'text-amber-400'
                : 'text-slate-100'
            }`}
          >
            {address}
          </span>
          <span
            className={`text-[10px] ${
              isHigh
                ? direction === 'DI'
                  ? 'text-emerald-300'
                  : 'text-amber-300'
                : 'text-slate-500'
            }`}
          >
            {isHigh ? '24V' : '0V'}
          </span>
        </div>

        <input
          type="text"
          aria-label={`PLC tag for ${address}`}
          value={symbolTag}
          placeholder="PLC Symbol Tag..."
          onClick={(e) => e.stopPropagation()}
          onChange={(e) => onUpdateTag(e.target.value)}
          className="flex-1 min-w-[96px] bg-[#101318] border border-[#2A313E] rounded px-2 py-0.5 font-mono text-[11px] text-sky-200 placeholder:text-slate-600 focus:outline-none focus:border-sky-500"
        />

        <div role=\"button\" tabIndex={0}
          onClick={(e) => e.stopPropagation()}
          className="flex items-center gap-0.5 shrink-0 font-mono text-[10px] bg-[#111419] p-0.5 rounded border border-[#282F3B]"
        >
          {(['AUTO', 'FORCE_1', 'FORCE_0'] as ForceValue[]).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => onSetForce(m)}
              title={
                m === 'AUTO'
                  ? `Release force on ${address}`
                  : m === 'FORCE_1'
                    ? `Force ${address} ON (1)`
                    : `Force ${address} OFF (0)`
              }
              className={`px-1.5 py-0.5 rounded cursor-pointer transition-colors ${
                force === m
                  ? m === 'AUTO'
                    ? 'bg-sky-600/30 text-sky-300'
                    : 'bg-amber-600 text-white font-semibold'
                  : 'text-slate-500 hover:text-slate-200'
              }`}
            >
              {m === 'AUTO' ? 'A' : m === 'FORCE_1' ? '1' : '0'}
            </button>
          ))}
        </div>
      </div>

      {/* Inline Wiring & Ladder Cross-Reference Metadata (clean text, zero nested boxes) */}
      {(boundDevices.length > 0 || ladderRefs.length > 0 || hasConflict || compatibleTarget) && (
        <div className="mt-1 pl-[86px] flex items-center justify-between gap-2 flex-wrap text-[10.5px]">
          <div className="flex items-center gap-2 flex-wrap text-slate-400">
            {hasConflict && (
              <span className="inline-flex items-center gap-1 text-rose-400 font-semibold">
                <AlertTriangle className="w-3 h-3" />
                Conflict ({boundDevices.length})
              </span>
            )}
            {boundDevices.map((b, i) => (
              <span
                key={b.key}
                className="inline-flex items-center gap-1 font-mono text-slate-300"
              >
                {i > 0 && <span className="text-slate-600">·</span>}
                <span className="truncate max-w-[150px]">
                  {b.compName}
                  {b.deviceTag ? ` (${b.deviceTag})` : ''}
                  {!b.explicitAddress ? ' · Auto' : ''}
                </span>
                {b.explicitAddress && (
                  <button
                    type="button"
                    aria-label={`Unbind ${b.compName} from ${address}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      onUnbindDevice(b);
                    }}
                    title="Unbind explicit PLC address"
                    className="text-slate-500 hover:text-rose-400 cursor-pointer"
                  >
                    <Unlink className="w-2.5 h-2.5" />
                  </button>
                )}
              </span>
            ))}
            {boundDevices.length === 0 && compatibleTarget && (
              <span className="text-sky-300 font-medium">
                {isDropHovered ? 'Release to bind here' : 'Click or drop to bind here'}
              </span>
            )}
          </div>

          {ladderRefs.length > 0 && (
            <div className="flex items-center gap-1.5 flex-wrap font-mono">
              {ladderRefs.map((ref, idx) => (
                <button
                  key={`${ref.nodeId}-${idx}`}
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onJumpToLadderNode(ref.nodeId);
                  }}
                  title={`Jump to Network ${ref.rungIndex + 1} (${ref.kind}) in Ladder Diagram`}
                  className="text-[10px] text-sky-300/90 hover:text-sky-200 hover:underline underline-offset-2 cursor-pointer"
                >
                  NW{ref.rungIndex + 1}:{ref.kind}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

interface MemoryAndBlocksPanelProps {
  program: PLCProgram;
  memory: PLCMemory;
  forces: Record<string, ForceValue>;
  timers: string[];
  counters: string[];
  addressUsage: Record<string, ProgramAddressRef[]>;
  searchQuery: string;
  onUpdateTag: (address: string, tag: string) => void;
  onSetForce: (address: string, mode: ForceValue) => void;
  onJumpToLadderNode: (nodeId: string) => void;
}

const MemoryAndBlocksPanel: React.FC<MemoryAndBlocksPanelProps> = ({
  program,
  memory,
  forces,
  timers,
  counters,
  addressUsage,
  searchQuery,
  onUpdateTag,
  onSetForce,
  onJumpToLadderNode,
}) => {
  const filterItem = (addr: string) => {
    if (!searchQuery) return true;
    const tag = program.symbolTable?.[addr] ?? '';
    return addr.toLowerCase().includes(searchQuery) || tag.toLowerCase().includes(searchQuery);
  };

  const visibleMarkers = PLC_MARKER_CHANNELS.filter(filterItem);
  const visibleTimers = timers.filter(filterItem);
  const visibleCounters = counters.filter(filterItem);

  return (
    <div className="flex-1 overflow-y-auto p-4">
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
        {/* Internal Memory Flags (M0.0 - M0.7) */}
        <div className="rounded-md bg-[#171B22] border border-[#2B313C] overflow-hidden">
          <div className="px-3 py-2 bg-[#1D222B] border-b border-[#2B313C] flex items-center justify-between">
            <h2 className="text-xs font-semibold text-sky-300">Internal Memory Flags (M0.0 – M0.7)</h2>
            <span className="text-[11px] font-mono text-slate-500">Aux Latch Bits</span>
          </div>
          <div className="divide-y divide-[#232934]">
            {visibleMarkers.map((addr) => {
              const val = Boolean(memory.M[addr]);
              const force = forces[addr] ?? 'AUTO';
              const refs = addressUsage[addr] ?? [];
              return (
                <div key={addr} className="px-3 py-2 flex items-center gap-2">
                  <span
                    className={`inline-block w-2 h-2 rounded-[2px] shrink-0 ${
                      val ? 'bg-emerald-400' : 'bg-slate-600'
                    }`}
                  />
                  <span
                    className={`w-10 shrink-0 font-mono text-xs font-semibold ${
                      val ? 'text-emerald-400' : 'text-slate-200'
                    }`}
                  >
                    {addr}
                  </span>
                  <span
                    className={`w-7 shrink-0 font-mono tabular-nums text-[10px] ${
                      val ? 'text-emerald-300' : 'text-slate-500'
                    }`}
                  >
                    {val ? 'ON' : 'OFF'}
                  </span>
                  <input
                    type="text"
                    aria-label={`Memory tag for ${addr}`}
                    value={program.symbolTable?.[addr] ?? ''}
                    placeholder="Memory Flag Tag..."
                    onChange={(e) => onUpdateTag(addr, e.target.value)}
                    className="flex-1 min-w-0 bg-[#101318] border border-[#2A313E] rounded px-2 py-0.5 font-mono text-[11px] text-sky-200 placeholder:text-slate-600 focus:outline-none focus:border-sky-500"
                  />
                  {refs.length > 0 && (
                    <div className="flex items-center gap-1 font-mono text-[10px] shrink-0">
                      {refs.slice(0, 2).map((r, i) => (
                        <button
                          key={`${r.nodeId}-${i}`}
                          type="button"
                          onClick={() => onJumpToLadderNode(r.nodeId)}
                          className="text-sky-300 hover:underline cursor-pointer"
                        >
                          NW{r.rungIndex + 1}
                        </button>
                      ))}
                    </div>
                  )}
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
          </div>
        </div>

        {/* Timers & Counters Tag Organizer */}
        <div className="space-y-4">
          <div className="rounded-md bg-[#171B22] border border-[#2B313C] overflow-hidden">
            <div className="px-3 py-2 bg-[#1D222B] border-b border-[#2B313C] flex items-center justify-between">
              <h2 className="text-xs font-semibold text-slate-200">Timer Blocks (TON / TOF)</h2>
              <span className="text-[11px] font-mono text-slate-500">
                {visibleTimers.length} used
              </span>
            </div>
            {visibleTimers.length === 0 ? (
              <div className="px-3 py-4 text-xs text-slate-500">
                No timers referenced in current Ladder program.
              </div>
            ) : (
              <div className="divide-y divide-[#232934]">
                {visibleTimers.map((addr) => {
                  const t = memory.T[addr];
                  const refs = addressUsage[addr] ?? [];
                  return (
                    <div key={addr} className="px-3 py-2 flex items-center gap-2">
                      <span
                        className={`w-10 shrink-0 font-mono text-xs font-semibold ${
                          t?.q ? 'text-emerald-400' : 'text-slate-200'
                        }`}
                      >
                        {addr}
                      </span>
                      <span className="w-24 shrink-0 font-mono tabular-nums text-[11px] text-slate-400">
                        {t ? `${Math.round(t.elapsedMs)}/${t.presetMs}ms` : 'Idle'}
                      </span>
                      <input
                        type="text"
                        aria-label={`Timer tag for ${addr}`}
                        value={program.symbolTable?.[addr] ?? ''}
                        placeholder="Timer Tag..."
                        onChange={(e) => onUpdateTag(addr, e.target.value)}
                        className="flex-1 min-w-0 bg-[#101318] border border-[#2A313E] rounded px-2 py-0.5 font-mono text-[11px] text-sky-200 placeholder:text-slate-600 focus:outline-none focus:border-sky-500"
                      />
                      {refs.length > 0 && (
                        <div className="flex items-center gap-1 font-mono text-[10px] shrink-0">
                          {refs.slice(0, 2).map((r, i) => (
                            <button
                              key={`${r.nodeId}-${i}`}
                              type="button"
                              onClick={() => onJumpToLadderNode(r.nodeId)}
                              className="text-sky-300 hover:underline cursor-pointer"
                            >
                              NW{r.rungIndex + 1}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="rounded-md bg-[#171B22] border border-[#2B313C] overflow-hidden">
            <div className="px-3 py-2 bg-[#1D222B] border-b border-[#2B313C] flex items-center justify-between">
              <h2 className="text-xs font-semibold text-slate-200">Counter Blocks (CTU)</h2>
              <span className="text-[11px] font-mono text-slate-500">
                {visibleCounters.length} used
              </span>
            </div>
            {visibleCounters.length === 0 ? (
              <div className="px-3 py-4 text-xs text-slate-500">
                No counters referenced in current Ladder program.
              </div>
            ) : (
              <div className="divide-y divide-[#232934]">
                {visibleCounters.map((addr) => {
                  const c = memory.C[addr];
                  const refs = addressUsage[addr] ?? [];
                  return (
                    <div key={addr} className="px-3 py-2 flex items-center gap-2">
                      <span
                        className={`w-10 shrink-0 font-mono text-xs font-semibold ${
                          c?.q ? 'text-emerald-400' : 'text-slate-200'
                        }`}
                      >
                        {addr}
                      </span>
                      <span className="w-24 shrink-0 font-mono tabular-nums text-[11px] text-slate-400">
                        {c ? `CV ${c.count}/${c.preset}` : 'Idle'}
                      </span>
                      <input
                        type="text"
                        aria-label={`Counter tag for ${addr}`}
                        value={program.symbolTable?.[addr] ?? ''}
                        placeholder="Counter Tag..."
                        onChange={(e) => onUpdateTag(addr, e.target.value)}
                        className="flex-1 min-w-0 bg-[#101318] border border-[#2A313E] rounded px-2 py-0.5 font-mono text-[11px] text-sky-200 placeholder:text-slate-600 focus:outline-none focus:border-sky-500"
                      />
                      {refs.length > 0 && (
                        <div className="flex items-center gap-1 font-mono text-[10px] shrink-0">
                          {refs.slice(0, 2).map((r, i) => (
                            <button
                              key={`${r.nodeId}-${i}`}
                              type="button"
                              onClick={() => onJumpToLadderNode(r.nodeId)}
                              className="text-sky-300 hover:underline cursor-pointer"
                            >
                              NW{r.rungIndex + 1}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
