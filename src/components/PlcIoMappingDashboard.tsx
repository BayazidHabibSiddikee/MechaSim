import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Cable,
  Crosshair,
  Hammer,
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
  PLC_MARKER_CHANNELS,
  buildControllerIoBindingsPatch,
  getPlcControllerIoChannelPools,
  PhysicalIoDevice,
  PhysicalIoDirection,
  PhysicalIoDomain,
  ProgramAddressRef,
  buildAutoAssignIoPatches,
  buildSyncTagsToSymbolTable,
  detectControllerOutputConflicts,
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
  /** Physical PLC component ID; omitted for the independent virtual PLC. */
  controllerId?: string;
  onChangeProgram: (next: PLCProgram) => void;
  onSetForce: (address: string, mode: ForceValue) => void;
  onUpdateComponentProperties?: (
    compId: string,
    patch: Record<string, number | string | boolean>
  ) => void;
  onSelectCircuitComponent?: (compId: string) => void;
  onOpenBuildModal?: () => void;
  onJumpToLadderNode: (nodeId: string) => void;
}

type MappingFilter = 'all' | 'di' | 'do' | 'memory';
type DomainFilter = 'all' | PhysicalIoDomain;

const DOMAIN_BADGE_MAP: Record<PhysicalIoDomain, { short: string; label: string; cls: string }> = {
  hydraulic: {
    short: 'HYD',
    label: 'Hydraulic',
    cls: 'bg-amber-500/12 text-[var(--fs-warn-text)] border-amber-500/35',
  },
  pneumatic: {
    short: 'PNEU',
    label: 'Pneumatic',
    cls: 'bg-sky-500/12 text-sky-600 dark:text-sky-300 border-sky-500/35',
  },
  electrical: {
    short: 'ELEC',
    label: 'Electrical',
    cls: 'bg-emerald-500/12 text-[var(--fs-ok-text)] border-emerald-500/35',
  },
};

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
  controllerId,
  onChangeProgram,
  onSetForce,
  onUpdateComponentProperties,
  onSelectCircuitComponent,
  onOpenBuildModal,
  onJumpToLadderNode,
}) => {
  const [filter, setFilter] = useState<MappingFilter>('all');
  const [domainFilter, setDomainFilter] = useState<DomainFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [linkingDeviceKey, setLinkingDeviceKey] = useState<string | null>(null);
  const [draggingDeviceKey, setDraggingDeviceKey] = useState<string | null>(null);
  const [draggingLadderVar, setDraggingLadderVar] = useState<{
    address: string;
    direction: PhysicalIoDirection;
  } | null>(null);
  const [dropHoverDeviceKey, setDropHoverDeviceKey] = useState<string | null>(null);
  const [dropHoverAddr, setDropHoverAddr] = useState<string | null>(null);
  const [hoveredKey, setHoveredKey] = useState<string | null>(null);
  const [hoveredAddr, setHoveredAddr] = useState<string | null>(null);

  const channelPools = useMemo(
    () => getPlcControllerIoChannelPools(components, controllerId),
    [components, controllerId]
  );
  const devices = useMemo(
    () => extractPhysicalIoDevices(components, simSnapshot, controllerId),
    [components, controllerId, simSnapshot]
  );
  const outOfRangeDevices = useMemo(
    () =>
      devices.filter((device) => {
        if (!device.effectiveAddress) return false;
        const pool =
          device.direction === 'DI' ? channelPools.inputChannels : channelPools.outputChannels;
        return !pool.includes(device.effectiveAddress);
      }),
    [channelPools, devices]
  );

  const addressUsage = useMemo(() => extractProgramAddressUsage(program), [program]);
  const conflicts = useMemo(() => detectIoAddressConflicts(devices), [devices]);
  const controllerOutputConflicts = useMemo(
    () => detectControllerOutputConflicts(components),
    [components]
  );
  const selectedOutputConflictCount = useMemo(
    () =>
      new Set(
        devices
          .filter((device) => device.direction === 'DO' && controllerOutputConflicts[device.compId])
          .map((device) => device.compId)
      ).size,
    [controllerOutputConflicts, devices]
  );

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
        (domainFilter === 'all' || d.domain === domainFilter) &&
        matchesQuery([
          d.compName,
          d.category,
          d.portName,
          d.domain,
          d.deviceTag,
          d.effectiveAddress,
          d.effectiveAddress ? program.symbolTable?.[d.effectiveAddress] : '',
        ])
    );
  }, [devices, filter, domainFilter, matchesQuery, program.symbolTable]);

  const visibleDoDevices = useMemo(() => {
    if (filter === 'di' || filter === 'memory') return [];
    return devices.filter(
      (d) =>
        d.direction === 'DO' &&
        (domainFilter === 'all' || d.domain === domainFilter) &&
        matchesQuery([
          d.compName,
          d.category,
          d.portName,
          d.domain,
          d.deviceTag,
          d.effectiveAddress,
          d.effectiveAddress ? program.symbolTable?.[d.effectiveAddress] : '',
        ])
    );
  }, [devices, filter, domainFilter, matchesQuery, program.symbolTable]);

  const visibleDiChannels = useMemo(() => {
    if (filter === 'do' || filter === 'memory') return [];
    return channelPools.inputChannels.filter((addr) => {
      const bound = devicesByAddress[addr] ?? [];
      return matchesQuery([
        addr,
        program.symbolTable?.[addr],
        ...bound.flatMap((b) => [b.compName, b.deviceTag]),
      ]);
    });
  }, [channelPools.inputChannels, filter, devicesByAddress, matchesQuery, program.symbolTable]);

  const visibleDoChannels = useMemo(() => {
    if (filter === 'di' || filter === 'memory') return [];
    return channelPools.outputChannels.filter((addr) => {
      const bound = devicesByAddress[addr] ?? [];
      return matchesQuery([
        addr,
        program.symbolTable?.[addr],
        ...bound.flatMap((b) => [b.compName, b.deviceTag]),
      ]);
    });
  }, [channelPools.outputChannels, filter, devicesByAddress, matchesQuery, program.symbolTable]);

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
      const availableChannels =
        dev.direction === 'DI' ? channelPools.inputChannels : channelPools.outputChannels;
      if (cleanAddr && !availableChannels.includes(cleanAddr)) return;

      if (controllerId) {
        const component = components.find((item) => item.id === dev.compId);
        if (!component) return;
        onUpdateComponentProperties(
          dev.compId,
          buildControllerIoBindingsPatch(component, controllerId, {
            [dev.addressProperty]: cleanAddr,
          })
        );
      } else {
        onUpdateComponentProperties(dev.compId, { [dev.addressProperty]: cleanAddr });
      }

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
    [channelPools, components, controllerId, onUpdateComponentProperties, program, onChangeProgram]
  );

  const handleAutoMap = useCallback(() => {
    if (!onUpdateComponentProperties) return;
    const { compPatches, nextSymbolTable } = buildAutoAssignIoPatches(
      devices,
      program.symbolTable ?? {},
      channelPools.inputChannels,
      channelPools.outputChannels,
      { controllerId, components }
    );
    for (const [compId, patch] of Object.entries(compPatches)) {
      onUpdateComponentProperties(compId, patch);
    }
    onChangeProgram({ ...program, symbolTable: nextSymbolTable });
  }, [channelPools, components, controllerId, devices, onUpdateComponentProperties, onChangeProgram, program]);

  const handleSyncTagsToLadder = useCallback(() => {
    const { nextSymbolTable } = buildSyncTagsToSymbolTable(devices, program.symbolTable ?? {});
    onChangeProgram({ ...program, symbolTable: nextSymbolTable });
  }, [devices, onChangeProgram, program]);

  const handleClearExplicitMaps = useCallback(() => {
    if (!onUpdateComponentProperties) return;
    const patchesByComp: Record<string, Record<string, string>> = {};
    const scopedUpdatesByComp: Record<
      string,
      Partial<Record<'plc_input' | 'plc_output' | 'plc_output_b', string>>
    > = {};
    for (const d of devices) {
      if (!d.explicitAddress) continue;
      if (controllerId) {
        scopedUpdatesByComp[d.compId] = {
          ...(scopedUpdatesByComp[d.compId] ?? {}),
          [d.addressProperty]: '',
        };
      } else {
        if (!patchesByComp[d.compId]) patchesByComp[d.compId] = {};
        patchesByComp[d.compId][d.addressProperty] = '';
      }
    }
    if (controllerId) {
      for (const [compId, updates] of Object.entries(scopedUpdatesByComp)) {
        const component = components.find((item) => item.id === compId);
        if (component) {
          onUpdateComponentProperties(
            compId,
            buildControllerIoBindingsPatch(component, controllerId, updates)
          );
        }
      }
    } else {
      for (const [compId, patch] of Object.entries(patchesByComp)) {
        onUpdateComponentProperties(compId, patch);
      }
    }
    setLinkingDeviceKey(null);
  }, [components, controllerId, devices, onUpdateComponentProperties]);

  const mappedExplicitCount = devices.filter((d) => Boolean(d.explicitAddress)).length;
  const effectiveMappedCount = devices.filter((d) => Boolean(d.effectiveAddress)).length;
  const unmappedCount = devices.length - effectiveMappedCount;
  const conflictCount = Object.keys(conflicts).length + selectedOutputConflictCount;
  const controllerName = controllerId
    ? components.find((component) => component.id === controllerId)?.name || 'Physical PLC'
    : 'Virtual PLC';
  const channelCapacity = channelPools.inputChannels.length;
  const canEditHardware = Boolean(onUpdateComponentProperties);

  return (
    <div className="flex-1 flex flex-col min-h-0 bg-[var(--fs-bg)] text-[var(--fs-text-1)] overflow-hidden select-none">
      <div className="px-4 py-1.5 border-b border-[var(--fs-border)] bg-[var(--fs-surface)] text-[10px] font-mono text-[var(--fs-text-3)] flex items-center justify-between gap-2">
        <span>Mapping target: <strong className="text-[var(--fs-text-1)]">{controllerName}</strong></span>
        <span>{channelCapacity} DI / {channelPools.outputChannels.length} DO · {channelPools.controllerType === 'virtual' ? 'Virtual target' : channelPools.controllerType === 'plc_8i8o' ? '8I/8O hardware' : '16I/16O hardware'}</span>
      </div>
      {/* Compact Single-Row Filter & Batch Actions Bar */}
      <div className="px-4 py-2 bg-[var(--fs-surface-alt)] border-b border-[var(--fs-border)] flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0 flex-wrap">
          <div className="flex items-center p-0.5 bg-[var(--fs-input)] border border-[var(--fs-border)] rounded text-xs shrink-0">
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
                className={`px-2.5 py-1 rounded text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  filter === id
                    ? 'bg-[var(--fs-accent)] text-white'
                    : 'text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="flex items-center p-0.5 bg-[var(--fs-input)] border border-[var(--fs-border)] rounded text-xs shrink-0">
            {(
              [
                ['all', 'All Domains'],
                ['hydraulic', 'Hydraulic'],
                ['pneumatic', 'Pneumatic'],
                ['electrical', 'Electrical'],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                aria-pressed={domainFilter === id}
                onClick={() => setDomainFilter(id)}
                className={`px-2 py-1 rounded text-[11px] font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  domainFilter === id
                    ? 'bg-[var(--fs-accent-soft)] text-[var(--fs-accent-text)] font-semibold'
                    : 'text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="relative shrink-0">
            <Search className="w-3.5 h-3.5 text-[var(--fs-text-4)] absolute left-2 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              aria-label="Filter I/O devices and PLC tags"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter tag, pin, part..."
              className="pl-7 pr-6 py-1 w-44 bg-[var(--fs-input)] border border-[var(--fs-border)] rounded text-xs text-[var(--fs-text-1)] placeholder:text-[var(--fs-text-4)] focus:outline-none focus:border-[var(--fs-accent)]"
            />
            {searchQuery && (
              <button
                type="button"
                aria-label="Clear I/O filter"
                onClick={() => setSearchQuery('')}
                className="absolute right-1.5 top-1/2 -translate-y-1/2 text-[var(--fs-text-4)] hover:text-[var(--fs-text-1)] cursor-pointer"
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </div>

          <span className="text-[11px] font-mono tabular-nums text-[var(--fs-text-3)] whitespace-nowrap">
            {effectiveMappedCount}/{devices.length} linked
            {conflictCount > 0 && (
              <span className="text-[var(--fs-err-text)] font-semibold">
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
            className="flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-white bg-[var(--fs-accent)] hover:bg-[var(--fs-accent-hover)] disabled:opacity-40 disabled:cursor-not-allowed rounded whitespace-nowrap shrink-0 cursor-pointer transition-colors"
          >
            <Sparkles className="w-3.5 h-3.5 shrink-0" />
            <span>Auto-Map</span>
          </button>
          <button
            type="button"
            disabled={effectiveMappedCount === 0}
            onClick={handleSyncTagsToLadder}
            title="Copy physical device tags (e.g. B1, Y1) into PLC Ladder symbol aliases"
            className="flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-[var(--fs-accent-text)] bg-[var(--fs-accent-soft)] hover:bg-[var(--fs-elevated)] disabled:opacity-40 disabled:cursor-not-allowed border border-[var(--fs-accent-border)] rounded whitespace-nowrap shrink-0 cursor-pointer transition-colors"
          >
            <RefreshCw className="w-3.5 h-3.5 shrink-0" />
            <span>Sync Tags</span>
          </button>
          <button
            type="button"
            disabled={!canEditHardware || mappedExplicitCount === 0}
            onClick={handleClearExplicitMaps}
            title="Clear all explicit plc_input / plc_output assignments"
            className="flex items-center gap-1 px-2.5 py-1 text-xs text-[var(--fs-text-2)] bg-[var(--fs-surface)] hover:bg-[var(--fs-elevated)] disabled:opacity-40 disabled:cursor-not-allowed border border-[var(--fs-border)] rounded whitespace-nowrap shrink-0 cursor-pointer transition-colors"
          >
            <Link2Off className="w-3.5 h-3.5 shrink-0" />
            <span>Clear</span>
          </button>
          {onOpenBuildModal && devices.length === 0 && (
            <button
              type="button"
              onClick={onOpenBuildModal}
              title="Build 2D pneumatic/hydraulic switches, sensors, valves & cylinders for this PLC"
              className="flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-500 rounded whitespace-nowrap shrink-0 cursor-pointer transition-colors"
            >
              <Hammer className="w-3.5 h-3.5 shrink-0" />
              <span>Build Components</span>
            </button>
          )}
        </div>
      </div>

      {outOfRangeDevices.length > 0 && (
        <div role="alert" className="px-4 py-2 bg-[var(--fs-err-soft)] border-b border-[var(--fs-err-border)] text-[11px] text-[var(--fs-err-text)] flex items-center gap-2">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
          {outOfRangeDevices.length} mapping(s) exceed this controller's I/O capacity. Reassign them to an available channel; out-of-range addresses are not selectable or used for auto-mapping.
        </div>
      )}
      {selectedOutputConflictCount > 0 && (
        <div role="alert" className="px-4 py-2 bg-[var(--fs-err-soft)] border-b border-[var(--fs-err-border)] text-[11px] text-[var(--fs-err-text)] flex items-center gap-2">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
          {selectedOutputConflictCount} output device(s) are mapped by more than one physical PLC. Remove duplicate controller claims before running the machine; conflicting logical outputs will be blocked.
        </div>
      )}

      {/* Interactive Link-Mode Banner or Quick Guidance */}
      {linkingDevice ? (
        <div className="px-4 py-2 bg-[var(--fs-accent-soft)] border-b border-[var(--fs-accent-border)] flex items-center justify-between text-xs shrink-0">
          <div className="flex items-center gap-2 text-[var(--fs-text-1)]">
            <Cable className="w-3.5 h-3.5 text-[var(--fs-accent-text)] shrink-0" />
            <span>
              Binding <strong className="font-semibold">{linkingDevice.compName}</strong>
              {' ('}
              <span className="font-mono">{linkingDevice.deviceTag || linkingDevice.category}</span>
              {') — Click any '}
              <span className="font-mono font-semibold text-[var(--fs-accent-text)]">
                {linkingDevice.direction === 'DI'
                  ? channelPools.inputChannels[0] + '–' + channelPools.inputChannels[channelPools.inputChannels.length - 1]
                  : channelPools.outputChannels[0] + '–' + channelPools.outputChannels[channelPools.outputChannels.length - 1]}
              </span>
              {' terminal on the right, or press Esc to cancel.'}
            </span>
          </div>
          <button
            type="button"
            onClick={() => setLinkingDeviceKey(null)}
            className="px-2.5 py-0.5 rounded bg-[var(--fs-surface)] hover:bg-[var(--fs-elevated)] border border-[var(--fs-border)] text-[var(--fs-text-1)] text-[11px] cursor-pointer"
          >
            Cancel
          </button>
        </div>
      ) : (
        filter !== 'memory' && (
          <div className="px-4 py-1.5 bg-[var(--fs-surface)] border-b border-[var(--fs-border)] text-[11.5px] text-[var(--fs-text-3)] shrink-0">
            Bind virtual Ladder variables (<span className="font-mono text-[var(--fs-text-1)]">I0.x / Q0.x</span>) to Hydraulic, Pneumatic, or Electrical component ports via bidirectional drag-and-drop, dropdowns, or <strong className="text-[var(--fs-text-1)] font-medium">Auto-Map</strong>.
          </div>
        )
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
        <div className="flex-1 overflow-y-auto p-4 space-y-6">
          {(filter === 'all' || filter === 'di') && (
            <IoPatchBaySection
              direction="DI"
              title="Digital Inputs · Field Sensors & Switches"
              rackTitle={`DI · ${channelPools.inputChannels.length}×24V DC Sink`}
              rackChannels={visibleDiChannels}
              availableChannels={[...channelPools.inputChannels]}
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
              draggingLadderVar={draggingLadderVar}
              dropHoverDeviceKey={dropHoverDeviceKey}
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
              onDragStartLadderVar={(address, dir) =>
                setDraggingLadderVar({ address, direction: dir })
              }
              onDragEndLadderVar={() => {
                setDraggingLadderVar(null);
                setDropHoverDeviceKey(null);
              }}
              onSetDropHoverDeviceKey={setDropHoverDeviceKey}
              onSetDropHoverAddr={setDropHoverAddr}
              onAssignDevice={(dev, addr) => {
                assignDeviceToAddress(dev, addr);
                setLinkingDeviceKey(null);
                setDraggingDeviceKey(null);
                setDraggingLadderVar(null);
                setDropHoverDeviceKey(null);
                setDropHoverAddr(null);
              }}
              onUpdateTagProp={(compId, prop, val) =>
                onUpdateComponentProperties?.(compId, { [prop]: val })
              }
              onUpdateSymbolTag={updateSymbolTag}
              onSetForce={onSetForce}
              onSelectCircuitComponent={onSelectCircuitComponent}
              onOpenBuildModal={onOpenBuildModal}
              onJumpToLadderNode={onJumpToLadderNode}
            />
          )}

          {(filter === 'all' || filter === 'do') && (
            <IoPatchBaySection
              direction="DO"
              title="Digital Outputs · Valves, Solenoids & Drives"
              rackTitle={`DO · ${channelPools.outputChannels.length}×24V DC Source`}
              rackChannels={visibleDoChannels}
              availableChannels={[...channelPools.outputChannels]}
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
              draggingLadderVar={draggingLadderVar}
              dropHoverDeviceKey={dropHoverDeviceKey}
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
              onDragStartLadderVar={(address, dir) =>
                setDraggingLadderVar({ address, direction: dir })
              }
              onDragEndLadderVar={() => {
                setDraggingLadderVar(null);
                setDropHoverDeviceKey(null);
              }}
              onSetDropHoverDeviceKey={setDropHoverDeviceKey}
              onSetDropHoverAddr={setDropHoverAddr}
              onAssignDevice={(dev, addr) => {
                assignDeviceToAddress(dev, addr);
                setLinkingDeviceKey(null);
                setDraggingDeviceKey(null);
                setDraggingLadderVar(null);
                setDropHoverDeviceKey(null);
                setDropHoverAddr(null);
              }}
              onUpdateTagProp={(compId, prop, val) =>
                onUpdateComponentProperties?.(compId, { [prop]: val })
              }
              onUpdateSymbolTag={updateSymbolTag}
              onSetForce={onSetForce}
              onSelectCircuitComponent={onSelectCircuitComponent}
              onOpenBuildModal={onOpenBuildModal}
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
  availableChannels: string[];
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
  draggingLadderVar: { address: string; direction: PhysicalIoDirection } | null;
  dropHoverDeviceKey: string | null;
  dropHoverAddr: string | null;
  hoveredKey: string | null;
  hoveredAddr: string | null;
  onHoverDevice: (key: string | null) => void;
  onHoverAddr: (addr: string | null) => void;
  onToggleLink: (key: string) => void;
  onDragStartDevice: (key: string) => void;
  onDragEndDevice: () => void;
  onDragStartLadderVar: (address: string, direction: PhysicalIoDirection) => void;
  onDragEndLadderVar: () => void;
  onSetDropHoverDeviceKey: (key: string | null) => void;
  onSetDropHoverAddr: (addr: string | null) => void;
  onAssignDevice: (dev: PhysicalIoDevice, addr: string) => void;
  onUpdateTagProp: (compId: string, prop: string, val: string) => void;
  onUpdateSymbolTag: (addr: string, val: string) => void;
  onSetForce: (addr: string, mode: ForceValue) => void;
  onSelectCircuitComponent?: (compId: string) => void;
  onOpenBuildModal?: () => void;
  onJumpToLadderNode: (nodeId: string) => void;
}

const IoPatchBaySection: React.FC<IoPatchBaySectionProps> = ({
  direction,
  title,
  rackTitle,
  rackChannels,
  availableChannels,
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
  draggingLadderVar,
  dropHoverDeviceKey,
  dropHoverAddr,
  hoveredKey,
  hoveredAddr,
  onHoverDevice,
  onHoverAddr,
  onToggleLink,
  onDragStartDevice,
  onDragEndDevice,
  onDragStartLadderVar,
  onDragEndLadderVar,
  onSetDropHoverDeviceKey,
  onSetDropHoverAddr,
  onAssignDevice,
  onUpdateTagProp,
  onUpdateSymbolTag,
  onSetForce,
  onSelectCircuitComponent,
  onOpenBuildModal,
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

  const pool = availableChannels;
  const accentText = direction === 'DI' ? 'text-[var(--fs-ok-text)]' : 'text-[var(--fs-warn-text)]';

  return (
    <section className="space-y-2">
      {/* Section Header */}
      <div className="flex items-center justify-between px-0.5">
        <div className="flex items-center gap-2">
          <h2 className={`text-xs font-semibold tracking-wide ${accentText}`}>{title}</h2>
          <span className="text-[11px] font-mono tabular-nums text-[var(--fs-text-4)]">
            {devices.length} {devices.length === 1 ? 'device' : 'devices'}
          </span>
        </div>
        <span className="text-[11px] font-mono text-[var(--fs-text-4)]">
          {direction === 'DI' ? 'Sensor / Switch → PLC DI' : 'PLC DO → Actuator / Valve'}
        </span>
      </div>

      {/* Scoped 3-Column Patchbay Grid */}
      <div
        ref={bayRef}
        className="relative grid grid-cols-[minmax(240px,1fr)_80px_minmax(385px,1.45fr)] gap-0 items-start"
      >
        {/* SVG Patch Bus Harness Layer */}
        <svg
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 w-full h-full overflow-visible z-20"
        >
          {wireSegments.map((seg) => {
            const path = buildHarnessPath(seg.x1, seg.y1, seg.x2, seg.y2, seg.busX);
            const stroke = seg.conflict
              ? '#e11d48'
              : seg.active
                ? seg.direction === 'DI'
                  ? '#16a34a'
                  : '#d97706'
                : seg.highlighted
                  ? 'var(--fs-accent)'
                  : 'var(--fs-border-strong)';

            return (
              <g
                key={seg.key}
                style={{
                  opacity: seg.dimmed ? 0.2 : seg.highlighted || seg.active ? 1 : 0.85,
                  transition: 'opacity 140ms ease',
                }}
              >
                <path
                  d={path}
                  fill="none"
                  stroke="var(--fs-bg)"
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
            <div className="rounded-md bg-[var(--fs-surface)] border border-[var(--fs-border)] px-4 py-6 text-center space-y-2">
              <div className="text-xs font-medium text-[var(--fs-text-2)]">
                No physical {direction === 'DI' ? 'input' : 'output'} devices in circuit
              </div>
              <p className="text-[11px] text-[var(--fs-text-4)]">
                {direction === 'DI'
                  ? 'Place sensors, limit switches, or pushbuttons in 2D to wire them to I0.0–I0.7.'
                  : 'Place directional valves, solenoids, lamps, or pumps in 2D to wire them to Q0.0–Q0.7.'}
              </p>
              {onOpenBuildModal && (
                <button
                  type="button"
                  onClick={onOpenBuildModal}
                  className="inline-flex items-center gap-1.5 px-3 py-1 rounded text-[11px] font-semibold bg-[var(--fs-accent)] hover:bg-[var(--fs-accent-hover)] text-white cursor-pointer transition-colors"
                >
                  <Hammer className="w-3 h-3" />
                  <span>Build 2D PLC &amp; Components</span>
                </button>
              )}
            </div>
          ) : (
            devices.map((dev) => {
              const isLinking = linkingDevice?.key === dev.key;
              const isConflict = Boolean(dev.effectiveAddress && conflicts[dev.effectiveAddress]);
              const isVarDropTarget =
                Boolean(draggingLadderVar && draggingLadderVar.direction === dev.direction);
              const isVarDropHovered = dropHoverDeviceKey === dev.key && isVarDropTarget;
              const isHighlighted =
                isLinking ||
                isVarDropHovered ||
                hoveredKey === dev.key ||
                (Boolean(dev.effectiveAddress) && hoveredAddr === dev.effectiveAddress);
              const domainBadge = DOMAIN_BADGE_MAP[dev.domain];

              return (
                <div
                  key={dev.key}
                  data-io-device-card={dev.key}
                  draggable={canEditHardware}
                  onDragStart={(e) => {
                    onDragStartDevice(dev.key);
                    e.dataTransfer.setData('text/plain', dev.key);
                    e.dataTransfer.effectAllowed = 'link';
                  }}
                  onDragEnd={onDragEndDevice}
                  onDragOver={(e) => {
                    if (
                      canEditHardware &&
                      ((draggingLadderVar && draggingLadderVar.direction === dev.direction) ||
                        e.dataTransfer.types.includes('application/x-plc-io-var'))
                    ) {
                      e.preventDefault();
                      onSetDropHoverDeviceKey(dev.key);
                    }
                  }}
                  onDragLeave={(e) => {
                    if (
                      !e.currentTarget.contains(e.relatedTarget as Node | null) &&
                      dropHoverDeviceKey === dev.key
                    ) {
                      onSetDropHoverDeviceKey(null);
                    }
                  }}
                  onDrop={(e) => {
                    const droppedVar =
                      e.dataTransfer.getData('application/x-plc-io-var') ||
                      draggingLadderVar?.address;
                    if (droppedVar) {
                      e.preventDefault();
                      onSetDropHoverDeviceKey(null);
                      const isInputVar = droppedVar.startsWith('I');
                      const matchesDir =
                        (isInputVar && dev.direction === 'DI') ||
                        (!isInputVar && dev.direction === 'DO');
                      if (matchesDir && canEditHardware) {
                        onAssignDevice(dev, droppedVar);
                      }
                    }
                  }}
                  onMouseEnter={() => onHoverDevice(dev.key)}
                  onMouseLeave={() => onHoverDevice(null)}
                  className={`relative rounded-md bg-[var(--fs-surface)] border px-3 py-2 transition-colors overflow-visible ${
                    isVarDropHovered
                      ? 'border-[var(--fs-accent)] ring-2 ring-[var(--fs-accent-soft)] bg-[var(--fs-accent-soft)]'
                      : isLinking
                        ? 'border-[var(--fs-accent)] bg-[var(--fs-accent-soft)]'
                        : isConflict
                          ? 'border-rose-500/70'
                          : isHighlighted
                            ? 'border-[var(--fs-border-strong)] bg-[var(--fs-surface-alt)]'
                            : 'border-[var(--fs-border)]'
                  }`}
                >
                  {/* Row 1: Device Title + Domain/Port + Live State + Locate/Bind */}
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span
                          className={`text-[9.5px] font-mono font-semibold px-1 py-0 rounded border shrink-0 ${domainBadge.cls}`}
                          title={`${domainBadge.label} component port`}
                        >
                          {domainBadge.short}
                        </span>
                        <span
                          className={`text-[10px] font-mono font-semibold shrink-0 ${
                            direction === 'DI'
                              ? 'text-[var(--fs-ok-text)]'
                              : 'text-[var(--fs-warn-text)]'
                          }`}
                        >
                          {dev.direction}
                        </span>
                        <span className="text-xs font-semibold text-[var(--fs-text-1)] truncate">
                          {dev.compName}
                        </span>
                      </div>
                      <div className="text-[10.5px] text-[var(--fs-text-3)] mt-0.5 flex items-center gap-1.5 truncate">
                        <span className="truncate font-medium text-[var(--fs-text-2)]">{dev.portName}</span>
                        <span aria-hidden="true">·</span>
                        <span
                          className={`font-mono tabular-nums shrink-0 ${
                            dev.isLiveActive
                              ? direction === 'DI'
                                ? 'text-[var(--fs-ok-text)] font-medium'
                                : 'text-[var(--fs-warn-text)] font-medium'
                              : 'text-[var(--fs-text-4)]'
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
                          className="p-1 rounded bg-[var(--fs-surface-alt)] hover:bg-[var(--fs-elevated)] text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)] border border-[var(--fs-border)] cursor-pointer"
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
                            ? 'bg-[var(--fs-accent)] text-white'
                            : 'bg-[var(--fs-surface-alt)] hover:bg-[var(--fs-elevated)] text-[var(--fs-text-1)] border border-[var(--fs-border)]'
                        }`}
                      >
                        <Link2 className="w-3 h-3 shrink-0" />
                        <span>{isLinking ? 'Picking...' : 'Bind'}</span>
                      </button>
                    </div>
                  </div>

                  {/* Row 2: Device Tag + Ladder Variable Dropdown */}
                  <div className="mt-2 pt-1.5 border-t border-[var(--fs-border)] flex items-center gap-2 pr-1">
                    <label className="flex items-center gap-1.5 flex-1 min-w-0">
                      <span className="text-[10px] font-mono text-[var(--fs-text-4)] shrink-0">
                        Tag
                      </span>
                      <input
                        type="text"
                        aria-label={`${dev.compName} ${dev.slot} tag`}
                        disabled={!canEditHardware}
                        value={dev.deviceTag}
                        placeholder="Tag"
                        onChange={(e) => onUpdateTagProp(dev.compId, dev.tagProperty, e.target.value)}
                        className="w-full min-w-0 bg-[var(--fs-input)] border border-[var(--fs-border)] rounded px-1.5 py-0.5 font-mono text-[11px] uppercase text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)]"
                      />
                    </label>

                    <select
                      aria-label={`${dev.compName} ${dev.slot} PLC address`}
                      disabled={!canEditHardware}
                      value={dev.explicitAddress}
                      onChange={(e) => onAssignDevice(dev, e.target.value)}
                      className="max-w-[165px] bg-[var(--fs-input)] border border-[var(--fs-border)] rounded px-1.5 py-0.5 font-mono text-[11px] text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)] cursor-pointer shrink-0"
                    >
                      <option value="">
                        {dev.autoDefaultAddress ? `Auto (${dev.autoDefaultAddress})` : 'Unassigned'}
                      </option>
                      {pool.map((pin) => {
                        const sym = program.symbolTable?.[pin];
                        const refs = addressUsage[pin];
                        return (
                          <option key={pin} value={pin}>
                            {pin}
                            {sym ? ` · ${sym}` : ''}
                            {refs && refs.length > 0 ? ` (NW${refs[0].rungIndex + 1})` : ''}
                          </option>
                        );
                      })}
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
                              ? 'bg-emerald-500 border-emerald-200'
                              : 'bg-amber-500 border-amber-200'
                            : 'bg-[var(--fs-accent)] border-[var(--fs-accent-border)]'
                        : 'bg-[var(--fs-bg)] border-[var(--fs-border-strong)]'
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
        <div className="rounded-md bg-[var(--fs-surface)] border border-[var(--fs-border)] z-10 overflow-visible">
          {/* Rack Faceplate Header with 8-Bit Live Status Bank */}
          <div className="px-3 py-2 bg-[var(--fs-surface-alt)] border-b border-[var(--fs-border)] flex items-center justify-between gap-2 rounded-t-md">
            <div className="flex items-center gap-2 min-w-0">
              <span className={`font-mono text-xs font-semibold ${accentText}`}>
                {rackTitle}
              </span>
              <span className="text-[10.5px] font-mono text-[var(--fs-text-4)] truncate">
                {availableChannels.length > 0
                  ? availableChannels[0] + '–' + availableChannels[availableChannels.length - 1]
                  : 'No I/O channels'}
              </span>
            </div>

            <div className="flex items-center gap-1 shrink-0" title={availableChannels.length + '-channel status bank'}>
              {availableChannels.map((ch, bitIdx) => {
                const high = direction === 'DI' ? Boolean(memory.I[ch]) : Boolean(memory.Q[ch]);
                return (
                  <div
                    key={ch}
                    className={`w-3.5 h-3.5 rounded-[2px] border flex items-center justify-center font-mono text-[8.5px] tabular-nums ${
                      high
                        ? direction === 'DI'
                          ? 'bg-emerald-500/20 border-emerald-500 text-[var(--fs-ok-text)] font-bold'
                          : 'bg-amber-500/20 border-amber-500 text-[var(--fs-warn-text)] font-bold'
                        : 'bg-[var(--fs-input)] border-[var(--fs-border)] text-[var(--fs-text-4)]'
                    }`}
                  >
                    {bitIdx}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Terminal Rows */}
          <div className="divide-y divide-[var(--fs-border)] overflow-visible">
            {rackChannels.map((addr) => (
              <PlcTerminalRow
                key={addr}
                address={addr}
                direction={direction}
                isHigh={direction === 'DI' ? Boolean(memory.I[addr]) : Boolean(memory.Q[addr])}
                force={forces[addr] ?? 'AUTO'}
                symbolTag={program.symbolTable?.[addr] ?? ''}
                boundDevices={devicesByAddress[addr] ?? []}
                compatibleDevices={allDevices.filter((d) => d.direction === direction)}
                canEditHardware={canEditHardware}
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
                onBindDevice={(dev) => onAssignDevice(dev, addr)}
                onUnbindDevice={(dev) => onAssignDevice(dev, '')}
                onDragStartVar={() => onDragStartLadderVar(addr, direction)}
                onDragEndVar={onDragEndLadderVar}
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
  compatibleDevices: PhysicalIoDevice[];
  canEditHardware: boolean;
  ladderRefs: ProgramAddressRef[];
  hasConflict: boolean;
  activeTargetDevice: PhysicalIoDevice | null;
  isDropHovered: boolean;
  isHighlighted: boolean;
  portRef: (el: HTMLDivElement | null) => void;
  onHover: (hover: boolean) => void;
  onUpdateTag: (next: string) => void;
  onSetForce: (mode: ForceValue) => void;
  onBindDevice: (dev: PhysicalIoDevice) => void;
  onUnbindDevice: (dev: PhysicalIoDevice) => void;
  onDragStartVar: () => void;
  onDragEndVar: () => void;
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
  compatibleDevices,
  canEditHardware,
  ladderRefs,
  hasConflict,
  activeTargetDevice,
  isDropHovered,
  isHighlighted,
  portRef,
  onHover,
  onUpdateTag,
  onSetForce,
  onBindDevice,
  onUnbindDevice,
  onDragStartVar,
  onDragEndVar,
  onClickBind,
  onDragOver,
  onDragLeave,
  onDrop,
  onJumpToLadderNode,
}) => {
  const compatibleTarget = activeTargetDevice?.direction === direction;
  const incompatibleTarget = Boolean(activeTargetDevice && !compatibleTarget);

  return (
    <div
      data-terminal-row={address}
      draggable={canEditHardware}
      onDragStart={(e) => {
        e.dataTransfer.setData('application/x-plc-io-var', address);
        e.dataTransfer.setData('text/plain', address);
        e.dataTransfer.effectAllowed = 'link';
        onDragStartVar();
      }}
      onDragEnd={onDragEndVar}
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
          ? 'bg-[var(--fs-accent-soft)]'
          : compatibleTarget
            ? 'bg-[var(--fs-accent-soft)] hover:bg-[var(--fs-elevated)] cursor-pointer'
            : hasConflict
              ? 'bg-rose-500/10'
              : isHighlighted
                ? 'bg-[var(--fs-elevated)]'
                : 'hover:bg-[var(--fs-surface-alt)]'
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
                ? 'bg-emerald-500 border-emerald-200'
                : 'bg-amber-500 border-amber-200'
              : boundDevices.length > 0
                ? 'bg-[var(--fs-accent)] border-[var(--fs-accent-border)]'
                : 'bg-[var(--fs-bg)] border-[var(--fs-border-strong)]'
        }`}
      />

      {/* Main Row */}
      <div className="flex items-center gap-2">
        <div className="w-[78px] shrink-0 flex items-center gap-1.5 font-mono tabular-nums">
          <span
            className={`inline-block w-2 h-2 rounded-[2px] shrink-0 ${
              isHigh
                ? direction === 'DI'
                  ? 'bg-emerald-500'
                  : 'bg-amber-500'
                : 'bg-[var(--fs-border-strong)]'
            }`}
          />
          <span
            className={`text-xs font-semibold ${
              isHigh
                ? direction === 'DI'
                  ? 'text-[var(--fs-ok-text)]'
                  : 'text-[var(--fs-warn-text)]'
                : 'text-[var(--fs-text-1)]'
            }`}
          >
            {address}
          </span>
          <span
            className={`text-[10px] ${
              isHigh
                ? direction === 'DI'
                  ? 'text-[var(--fs-ok-text)]'
                  : 'text-[var(--fs-warn-text)]'
                : 'text-[var(--fs-text-4)]'
            }`}
          >
            {isHigh ? '24V' : '0V'}
          </span>
        </div>

        <input
          type="text"
          aria-label={`PLC tag for ${address}`}
          value={symbolTag}
          placeholder="Ladder Var Tag..."
          onClick={(e) => e.stopPropagation()}
          onChange={(e) => onUpdateTag(e.target.value)}
          className="flex-1 min-w-[90px] bg-[var(--fs-input)] border border-[var(--fs-border)] rounded px-2 py-0.5 font-mono text-[11px] text-[var(--fs-accent-text)] placeholder:text-[var(--fs-text-4)] focus:outline-none focus:border-[var(--fs-accent)]"
        />

        {compatibleDevices.length > 0 && (
          <select
            aria-label={`Bind component port to ${address}`}
            disabled={!canEditHardware}
            value={boundDevices[0]?.key ?? ''}
            onClick={(e) => e.stopPropagation()}
            onChange={(e) => {
              const selectedKey = e.target.value;
              if (!selectedKey) {
                for (const b of boundDevices) {
                  if (b.explicitAddress) onUnbindDevice(b);
                }
                return;
              }
              const target = compatibleDevices.find((d) => d.key === selectedKey);
              if (target) onBindDevice(target);
            }}
            className="max-w-[165px] bg-[var(--fs-input)] border border-[var(--fs-border)] rounded px-1.5 py-0.5 text-[10.5px] text-[var(--fs-text-2)] focus:outline-none focus:border-[var(--fs-accent)] cursor-pointer shrink-0"
          >
            <option value="">Bind Component Port...</option>
            {compatibleDevices.map((d) => (
              <option key={d.key} value={d.key}>
                {DOMAIN_BADGE_MAP[d.domain].short} · {d.compName} ({d.portName})
              </option>
            ))}
          </select>
        )}

        <div
          onClick={(e) => e.stopPropagation()}
          className="flex items-center gap-0.5 shrink-0 font-mono text-[10px] bg-[var(--fs-input)] p-0.5 rounded border border-[var(--fs-border)]"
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

      {/* Inline Wiring & Ladder Cross-Reference Metadata */}
      {(boundDevices.length > 0 || ladderRefs.length > 0 || hasConflict || compatibleTarget) && (
        <div className="mt-1 pl-[86px] flex items-center justify-between gap-2 flex-wrap text-[10.5px]">
          <div className="flex items-center gap-2 flex-wrap text-[var(--fs-text-3)]">
            {hasConflict && (
              <span className="inline-flex items-center gap-1 text-[var(--fs-err-text)] font-semibold">
                <AlertTriangle className="w-3 h-3" />
                Conflict ({boundDevices.length})
              </span>
            )}
            {boundDevices.map((b, i) => (
              <span
                key={b.key}
                className="inline-flex items-center gap-1 font-mono text-[var(--fs-text-2)]"
              >
                {i > 0 && <span className="text-[var(--fs-text-4)]">·</span>}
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
                    className="text-[var(--fs-text-4)] hover:text-[var(--fs-err-text)] cursor-pointer"
                  >
                    <Unlink className="w-2.5 h-2.5" />
                  </button>
                )}
              </span>
            ))}
            {boundDevices.length === 0 && compatibleTarget && (
              <span className="text-[var(--fs-accent-text)] font-medium">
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
                  className="text-[10px] text-[var(--fs-accent-text)] hover:underline underline-offset-2 cursor-pointer"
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
        <div className="rounded-md bg-[var(--fs-surface)] border border-[var(--fs-border)] overflow-hidden">
          <div className="px-3 py-2 bg-[var(--fs-surface-alt)] border-b border-[var(--fs-border)] flex items-center justify-between">
            <h2 className="text-xs font-semibold text-[var(--fs-accent-text)]">
              Internal Memory Flags (M0.0 – M0.7)
            </h2>
            <span className="text-[11px] font-mono text-[var(--fs-text-4)]">Aux Latch Bits</span>
          </div>
          <div className="divide-y divide-[var(--fs-border)]">
            {visibleMarkers.map((addr) => {
              const val = Boolean(memory.M[addr]);
              const force = forces[addr] ?? 'AUTO';
              const refs = addressUsage[addr] ?? [];
              return (
                <div key={addr} className="px-3 py-2 flex items-center gap-2">
                  <span
                    className={`inline-block w-2 h-2 rounded-[2px] shrink-0 ${
                      val ? 'bg-emerald-500' : 'bg-[var(--fs-border-strong)]'
                    }`}
                  />
                  <span
                    className={`w-10 shrink-0 font-mono text-xs font-semibold ${
                      val ? 'text-[var(--fs-ok-text)]' : 'text-[var(--fs-text-1)]'
                    }`}
                  >
                    {addr}
                  </span>
                  <span
                    className={`w-7 shrink-0 font-mono tabular-nums text-[10px] ${
                      val ? 'text-[var(--fs-ok-text)]' : 'text-[var(--fs-text-4)]'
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
                    className="flex-1 min-w-0 bg-[var(--fs-input)] border border-[var(--fs-border)] rounded px-2 py-0.5 font-mono text-[11px] text-[var(--fs-accent-text)] placeholder:text-[var(--fs-text-4)] focus:outline-none focus:border-[var(--fs-accent)]"
                  />
                  {refs.length > 0 && (
                    <div className="flex items-center gap-1 font-mono text-[10px] shrink-0">
                      {refs.slice(0, 2).map((r, i) => (
                        <button
                          key={`${r.nodeId}-${i}`}
                          type="button"
                          onClick={() => onJumpToLadderNode(r.nodeId)}
                          className="text-[var(--fs-accent-text)] hover:underline cursor-pointer"
                        >
                          NW{r.rungIndex + 1}
                        </button>
                      ))}
                    </div>
                  )}
                  <div className="flex items-center gap-0.5 shrink-0 font-mono text-[10px] bg-[var(--fs-input)] p-0.5 rounded border border-[var(--fs-border)]">
                    {(['AUTO', 'FORCE_1', 'FORCE_0'] as ForceValue[]).map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => onSetForce(addr, m)}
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
          </div>
        </div>

        {/* Timers & Counters Tag Organizer */}
        <div className="space-y-4">
          <div className="rounded-md bg-[var(--fs-surface)] border border-[var(--fs-border)] overflow-hidden">
            <div className="px-3 py-2 bg-[var(--fs-surface-alt)] border-b border-[var(--fs-border)] flex items-center justify-between">
              <h2 className="text-xs font-semibold text-[var(--fs-text-1)]">
                Timer Blocks (TON / TOF)
              </h2>
              <span className="text-[11px] font-mono text-[var(--fs-text-4)]">
                {visibleTimers.length} used
              </span>
            </div>
            {visibleTimers.length === 0 ? (
              <div className="px-3 py-4 text-xs text-[var(--fs-text-4)]">
                No timers referenced in current Ladder program.
              </div>
            ) : (
              <div className="divide-y divide-[var(--fs-border)]">
                {visibleTimers.map((addr) => {
                  const t = memory.T[addr];
                  const refs = addressUsage[addr] ?? [];
                  return (
                    <div key={addr} className="px-3 py-2 flex items-center gap-2">
                      <span
                        className={`w-10 shrink-0 font-mono text-xs font-semibold ${
                          t?.q ? 'text-[var(--fs-ok-text)]' : 'text-[var(--fs-text-1)]'
                        }`}
                      >
                        {addr}
                      </span>
                      <span className="w-24 shrink-0 font-mono tabular-nums text-[11px] text-[var(--fs-text-3)]">
                        {t ? `${Math.round(t.elapsedMs)}/${t.presetMs}ms` : 'Idle'}
                      </span>
                      <input
                        type="text"
                        aria-label={`Timer tag for ${addr}`}
                        value={program.symbolTable?.[addr] ?? ''}
                        placeholder="Timer Tag..."
                        onChange={(e) => onUpdateTag(addr, e.target.value)}
                        className="flex-1 min-w-0 bg-[var(--fs-input)] border border-[var(--fs-border)] rounded px-2 py-0.5 font-mono text-[11px] text-[var(--fs-accent-text)] placeholder:text-[var(--fs-text-4)] focus:outline-none focus:border-[var(--fs-accent)]"
                      />
                      {refs.length > 0 && (
                        <div className="flex items-center gap-1 font-mono text-[10px] shrink-0">
                          {refs.slice(0, 2).map((r, i) => (
                            <button
                              key={`${r.nodeId}-${i}`}
                              type="button"
                              onClick={() => onJumpToLadderNode(r.nodeId)}
                              className="text-[var(--fs-accent-text)] hover:underline cursor-pointer"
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

          <div className="rounded-md bg-[var(--fs-surface)] border border-[var(--fs-border)] overflow-hidden">
            <div className="px-3 py-2 bg-[var(--fs-surface-alt)] border-b border-[var(--fs-border)] flex items-center justify-between">
              <h2 className="text-xs font-semibold text-[var(--fs-text-1)]">Counter Blocks (CTU)</h2>
              <span className="text-[11px] font-mono text-[var(--fs-text-4)]">
                {visibleCounters.length} used
              </span>
            </div>
            {visibleCounters.length === 0 ? (
              <div className="px-3 py-4 text-xs text-[var(--fs-text-4)]">
                No counters referenced in current Ladder program.
              </div>
            ) : (
              <div className="divide-y divide-[var(--fs-border)]">
                {visibleCounters.map((addr) => {
                  const c = memory.C[addr];
                  const refs = addressUsage[addr] ?? [];
                  return (
                    <div key={addr} className="px-3 py-2 flex items-center gap-2">
                      <span
                        className={`w-10 shrink-0 font-mono text-xs font-semibold ${
                          c?.q ? 'text-[var(--fs-ok-text)]' : 'text-[var(--fs-text-1)]'
                        }`}
                      >
                        {addr}
                      </span>
                      <span className="w-24 shrink-0 font-mono tabular-nums text-[11px] text-[var(--fs-text-3)]">
                        {c ? `CV ${c.count}/${c.preset}` : 'Idle'}
                      </span>
                      <input
                        type="text"
                        aria-label={`Counter tag for ${addr}`}
                        value={program.symbolTable?.[addr] ?? ''}
                        placeholder="Counter Tag..."
                        onChange={(e) => onUpdateTag(addr, e.target.value)}
                        className="flex-1 min-w-0 bg-[var(--fs-input)] border border-[var(--fs-border)] rounded px-2 py-0.5 font-mono text-[11px] text-[var(--fs-accent-text)] placeholder:text-[var(--fs-text-4)] focus:outline-none focus:border-[var(--fs-accent)]"
                      />
                      {refs.length > 0 && (
                        <div className="flex items-center gap-1 font-mono text-[10px] shrink-0">
                          {refs.slice(0, 2).map((r, i) => (
                            <button
                              key={`${r.nodeId}-${i}`}
                              type="button"
                              onClick={() => onJumpToLadderNode(r.nodeId)}
                              className="text-[var(--fs-accent-text)] hover:underline cursor-pointer"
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
