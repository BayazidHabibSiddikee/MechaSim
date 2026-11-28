import React, { useMemo, useState } from 'react';
import { McuBoardSpec } from '../engine/mcuEngine';
import { ComponentSimState } from '../types/circuit';

export type PinLogicState = 'HIGH' | 'LOW' | 'IDLE';
export type PinFilterMode = 'all' | 'active';

export interface PinMappingRow {
  label: string;
  physicalPin: number;
  role: string;
  altFunction?: string;
  mode: 'OUTPUT' | 'INPUT' | 'INPUT_PULLUP' | 'GPIO';
  direction: 'IN' | 'OUT' | 'BIDIR';
  voltage: number | undefined;
  pwmPct?: number;
  state: PinLogicState;
  isDriven: boolean;
}

const GPIO_ROLES = new Set(['gpio', 'adc', 'pwm', 'led']);

export function buildMcuPinMappingRows(
  spec: McuBoardSpec,
  simState?: ComponentSimState
): PinMappingRow[] {
  const inputSet = new Set(spec.inputPins);
  const outputSet = new Set(spec.outputPins);
  const pinModes = simState?.mcuMemory?.pinModes ?? {};
  const portVoltages = simState?.portVoltages ?? {};
  const portLogic = simState?.portLogic ?? {};
  const plcOutputs = simState?.plcOutputs ?? {};
  const plcInputs = simState?.plcInputs ?? {};
  const analogOutputs = simState?.mcuAnalogOutputs ?? simState?.mcuMemory?.analogOutputs ?? {};

  return spec.pins
    .filter((p) => GPIO_ROLES.has(p.role))
    .map((pin) => {
      const explicitMode = pinModes[pin.label];
      const mode: PinMappingRow['mode'] = explicitMode
        ? explicitMode
        : outputSet.has(pin.label)
          ? 'OUTPUT'
          : inputSet.has(pin.label)
            ? 'INPUT'
            : 'GPIO';

      const direction: PinMappingRow['direction'] =
        mode === 'OUTPUT' ? 'OUT' : mode === 'INPUT' || mode === 'INPUT_PULLUP' ? 'IN' : 'BIDIR';

      const rawAnalog = analogOutputs[pin.label];
      const rawVolt = portVoltages[pin.label];
      const hasBoolOut = Object.prototype.hasOwnProperty.call(plcOutputs, pin.label);
      const hasBoolIn = Object.prototype.hasOwnProperty.call(plcInputs, pin.label);
      const hasPortLogic = Object.prototype.hasOwnProperty.call(portLogic, pin.label);

      const voltage =
        typeof rawVolt === 'number'
          ? rawVolt
          : typeof rawAnalog === 'number'
            ? (Math.max(0, Math.min(100, rawAnalog)) / 100) * spec.logicVoltage
            : hasBoolOut
              ? plcOutputs[pin.label]
                ? spec.logicVoltage
                : 0
              : hasBoolIn
                ? plcInputs[pin.label]
                  ? spec.logicVoltage
                  : 0
                : undefined;

      let state: PinLogicState = 'IDLE';
      if (voltage !== undefined) {
        state = voltage >= spec.logicHighThresholdV ? 'HIGH' : 'LOW';
      } else if (hasPortLogic) {
        state = portLogic[pin.label] ? 'HIGH' : 'LOW';
      } else if (hasBoolOut) {
        state = plcOutputs[pin.label] ? 'HIGH' : 'LOW';
      } else if (hasBoolIn) {
        state = plcInputs[pin.label] ? 'HIGH' : 'LOW';
      }

      const isDriven =
        state === 'HIGH' ||
        state === 'LOW' ||
        Boolean(explicitMode) ||
        typeof rawAnalog === 'number';

      return {
        label: pin.label,
        physicalPin: pin.physicalPin,
        role: pin.role,
        altFunction: pin.altFunction,
        mode,
        direction,
        voltage,
        pwmPct: typeof rawAnalog === 'number' ? rawAnalog : undefined,
        state,
        isDriven,
      };
    });
}

export interface HardwarePinMappingTableProps {
  targetLabel: string;
  spec: McuBoardSpec;
  simState?: ComponentSimState;
  simLinked: boolean;
}

export const HardwarePinMappingTable: React.FC<HardwarePinMappingTableProps> = ({
  targetLabel,
  spec,
  simState,
  simLinked,
}) => {
  const [filterMode, setFilterMode] = useState<PinFilterMode>('all');

  const allRows = useMemo(() => buildMcuPinMappingRows(spec, simState), [spec, simState]);

  const counts = useMemo(() => {
    let high = 0;
    let low = 0;
    let idle = 0;
    for (const r of allRows) {
      if (r.state === 'HIGH') high += 1;
      else if (r.state === 'LOW') low += 1;
      else idle += 1;
    }
    return { total: allRows.length, high, low, idle };
  }, [allRows]);

  const visibleRows = useMemo(
    () => (filterMode === 'active' ? allRows.filter((r) => r.state !== 'IDLE' || r.isDriven) : allRows),
    [allRows, filterMode]
  );

  return (
    <div
      data-testid="hardware-pin-mapping"
      className="flex-1 min-h-0 flex flex-col bg-[#080d16]"
    >
      {/* Header summary bar */}
      <div className="px-2.5 py-1.5 bg-[#0b1220] border-b border-slate-800 flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 text-[10px] font-mono">
          <span className="text-slate-200 font-semibold">Pin Mapping</span>
          <span className="text-slate-500 truncate max-w-[150px]" title={targetLabel}>
            {targetLabel}
          </span>
          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border border-emerald-500/40 bg-emerald-500/15 text-emerald-300">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
            <span>HIGH {counts.high}</span>
          </span>
          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border border-sky-500/35 bg-sky-500/15 text-sky-300">
            <span className="w-1.5 h-1.5 rounded-full bg-sky-400" />
            <span>LOW {counts.low}</span>
          </span>
          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border border-slate-700 bg-slate-800/80 text-slate-400">
            <span className="w-1.5 h-1.5 rounded-full bg-slate-500" />
            <span>IDLE {counts.idle}</span>
          </span>
        </div>

        <div className="flex items-center gap-1 text-[10px] font-mono">
          <button
            type="button"
            onClick={() => setFilterMode('all')}
            className={`px-1.5 py-0.5 rounded border cursor-pointer ${
              filterMode === 'all'
                ? 'border-cyan-500/50 bg-cyan-500/20 text-cyan-200'
                : 'border-slate-800 bg-slate-900 text-slate-400 hover:text-slate-200'
            }`}
          >
            All GPIO ({counts.total})
          </button>
          <button
            type="button"
            onClick={() => setFilterMode('active')}
            className={`px-1.5 py-0.5 rounded border cursor-pointer ${
              filterMode === 'active'
                ? 'border-cyan-500/50 bg-cyan-500/20 text-cyan-200'
                : 'border-slate-800 bg-slate-900 text-slate-400 hover:text-slate-200'
            }`}
          >
            Active ({counts.high + counts.low})
          </button>
        </div>
      </div>

      {/* Color-coded GPIO Pin Mapping Table */}
      <div className="flex-1 overflow-auto">
        {visibleRows.length === 0 ? (
          <div className="p-3 text-[11px] font-mono text-slate-500">
            {simLinked
              ? 'No active HIGH/LOW GPIO pins driven yet. Start simulation (F5) or toggle All GPIO.'
              : 'Standalone mode — link an MCU on the 2D schematic and start simulation to view live HIGH/LOW pin states.'}
          </div>
        ) : (
          <table
            data-testid="hardware-pin-mapping-table"
            className="w-full border-collapse text-left font-mono text-[11px]"
          >
            <thead className="sticky top-0 bg-[#0d1526] text-[10px] uppercase tracking-wide text-slate-400 border-b border-slate-800 z-10">
              <tr>
                <th className="py-1.5 px-2.5 font-semibold">GPIO</th>
                <th className="py-1.5 px-2 font-semibold">Pin #</th>
                <th className="py-1.5 px-2 font-semibold">Mode</th>
                <th className="py-1.5 px-2 font-semibold text-right">Voltage</th>
                <th className="py-1.5 px-2.5 font-semibold text-right">Sim State</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {visibleRows.map((row) => {
                const rowTone =
                  row.state === 'HIGH'
                    ? 'bg-emerald-500/10 text-emerald-100'
                    : row.state === 'LOW'
                      ? 'bg-sky-950/25 text-sky-100'
                      : 'bg-transparent text-slate-300';

                const badgeTone =
                  row.state === 'HIGH'
                    ? 'border-emerald-400/50 bg-emerald-500/25 text-emerald-200'
                    : row.state === 'LOW'
                      ? 'border-sky-500/40 bg-sky-500/15 text-sky-300'
                      : 'border-slate-700 bg-slate-800/80 text-slate-400';

                const dotTone =
                  row.state === 'HIGH'
                    ? 'bg-emerald-400 shadow-[0_0_6px_rgba(52,211,153,0.75)]'
                    : row.state === 'LOW'
                      ? 'bg-sky-400'
                      : 'bg-slate-600';

                return (
                  <tr
                    key={row.label}
                    data-pin-label={row.label}
                    data-pin-state={row.state}
                    className={`${rowTone} hover:bg-slate-800/40 transition-colors`}
                  >
                    <td className="py-1.5 px-2.5">
                      <div className="flex items-center gap-1.5">
                        <span className={`w-2 h-2 rounded-full shrink-0 ${dotTone}`} />
                        <span className="font-semibold">{row.label}</span>
                        {row.altFunction && (
                          <span className="text-[9px] text-slate-500 truncate max-w-[90px]">
                            {row.altFunction}
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="py-1.5 px-2 text-slate-400">
                      {row.physicalPin > 0 ? `P${row.physicalPin}` : 'OB'} ·{' '}
                      <span className="uppercase text-[10px]">{row.role}</span>
                    </td>
                    <td className="py-1.5 px-2">
                      <span className="px-1.5 py-0.5 rounded bg-slate-900/90 border border-slate-700/80 text-[10px] text-slate-300">
                        {row.mode}
                      </span>
                    </td>
                    <td className="py-1.5 px-2 text-right tabular-nums">
                      {row.voltage !== undefined ? `${row.voltage.toFixed(2)}V` : '—'}
                      {row.pwmPct !== undefined && (
                        <span className="ml-1 text-[9px] text-amber-300">
                          ({Math.round(row.pwmPct)}%)
                        </span>
                      )}
                    </td>
                    <td className="py-1.5 px-2.5 text-right">
                      <span
                        className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[10px] font-semibold ${badgeTone}`}
                      >
                        <span className={`w-1.5 h-1.5 rounded-full ${dotTone}`} />
                        <span>{row.state}</span>
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
};
