import React, { useEffect, useMemo } from 'react';
import { Cpu, FileCode2, RotateCcw, X } from 'lucide-react';
import { CircuitComponent, ComponentSimState } from '../types/circuit';
import {
  DEFAULT_PLC_PROGRAM,
  PLC_INPUT_PORTS,
  PLC_OUTPUT_PORTS,
  PLC_PROGRAM_PRESETS,
} from '../engine/plcEngine';

interface PlcEditorDrawerProps {
  component: CircuitComponent | null;
  simState?: ComponentSimState;
  simRunning: boolean;
  onUpdateProgram: (compId: string, code: string) => void;
  onClose: () => void;
}

/**
 * Slide-out Industrial PLC Structured Text / Ladder Logic Editor.
 * Displays live 24V digital I/O LEDs (I0.0..I0.7, Q0.0..Q0.7), internal markers,
 * TON/TOF timer progress, CTU counter counts, and instant template presets.
 */
export const PlcEditorDrawer: React.FC<PlcEditorDrawerProps> = ({
  component,
  simState,
  simRunning,
  onUpdateProgram,
  onClose,
}) => {
  const code = String(component?.properties.program ?? DEFAULT_PLC_PROGRAM);
  const lineCount = useMemo(() => code.split(/\r?\n/).length, [code]);

  useEffect(() => {
    if (!component) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [component, onClose]);

  if (!component) return null;

  const plcInputs = simState?.plcInputs ?? {};
  const plcOutputs = simState?.plcOutputs ?? {};
  const plcMarkers = simState?.plcMarkers ?? {};
  const plcTimers = simState?.plcTimers ?? {};
  const plcCounters = simState?.plcCounters ?? {};
  const timerEntries = Object.entries(plcTimers);
  const counterEntries = Object.entries(plcCounters);
  const activeMarkers = Object.entries(plcMarkers).filter(([, v]) => v);

  return (
    <div
      role="dialog"
      aria-label="PLC Ladder and Structured Text Editor"
      className="fixed inset-0 z-50 flex items-center justify-end bg-black/50 backdrop-blur-[1px]"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-[540px] h-full bg-[#181C23] border-l border-[#313948] shadow-2xl flex flex-col text-slate-100">
        {/* Header */}
        <div className="h-12 px-4 border-b border-[#2B313C] flex items-center justify-between shrink-0 bg-[#1B2028]">
          <div className="flex items-center gap-2.5 min-w-0">
            <Cpu className="w-4 h-4 text-sky-400 shrink-0" />
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-white truncate">
                PLC Program — {component.name}
              </h2>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <span className="text-[11px] font-mono tabular-nums text-slate-400">
              <span className={simRunning ? 'text-emerald-400 font-semibold' : 'text-slate-400'}>
                {simRunning ? 'RUN' : 'STOP'}
              </span>
              {simState?.plcScanCount !== undefined ? ` · Scans: ${simState.plcScanCount}` : ''}
            </span>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close PLC Editor"
              className="p-1.5 rounded text-slate-400 hover:text-white hover:bg-[#262D3A] transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Live I/O Diagnostic Strip */}
        <div className="px-4 py-3 border-b border-[#2B313C] bg-[#14181F] space-y-2.5 shrink-0">
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-[11px] font-semibold text-slate-300">
                Digital Inputs (24V Sourcing · &gt;15V = HIGH)
              </span>
              <span className="text-[10px] font-mono text-slate-500">I0.0 – I0.7</span>
            </div>
            <div className="grid grid-cols-8 gap-1">
              {PLC_INPUT_PORTS.map((port) => {
                const high = Boolean(plcInputs[port]);
                return (
                  <div
                    key={port}
                    className={`flex flex-col items-center justify-center py-1 rounded border text-[10px] font-mono tabular-nums ${
                      high
                        ? 'bg-emerald-500/20 border-emerald-500/70 text-emerald-300 font-semibold'
                        : 'bg-[#1C212A] border-[#2C3340] text-slate-500'
                    }`}
                  >
                    <span>{port.slice(2)}</span>
                    <span className="text-[9px]">{high ? '1' : '0'}</span>
                  </div>
                );
              })}
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-[11px] font-semibold text-slate-300">
                Digital Outputs (24V Sourcing Drivers)
              </span>
              <span className="text-[10px] font-mono text-slate-500">Q0.0 – Q0.7</span>
            </div>
            <div className="grid grid-cols-8 gap-1">
              {PLC_OUTPUT_PORTS.map((port) => {
                const high = Boolean(plcOutputs[port]);
                return (
                  <div
                    key={port}
                    className={`flex flex-col items-center justify-center py-1 rounded border text-[10px] font-mono tabular-nums ${
                      high
                        ? 'bg-amber-500/20 border-amber-500/70 text-amber-300 font-semibold'
                        : 'bg-[#1C212A] border-[#2C3340] text-slate-500'
                    }`}
                  >
                    <span>{port.slice(2)}</span>
                    <span className="text-[9px]">{high ? '24V' : '0V'}</span>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Live Internal Markers, Timers & Counters */}
          {(activeMarkers.length > 0 || timerEntries.length > 0 || counterEntries.length > 0) && (
            <div className="pt-2 border-t border-[#242A35] flex flex-wrap items-center gap-2 text-[11px] font-mono">
              {activeMarkers.map(([m]) => (
                <span
                  key={m}
                  className="px-2 py-0.5 rounded bg-sky-500/15 border border-sky-500/40 text-sky-300"
                >
                  {m}=1
                </span>
              ))}
              {timerEntries.map(([id, t]) => (
                <span
                  key={id}
                  className={`px-2 py-0.5 rounded border tabular-nums ${
                    t.done
                      ? 'bg-emerald-500/15 border-emerald-500/50 text-emerald-300'
                      : 'bg-[#1C212A] border-[#2E3645] text-slate-300'
                  }`}
                >
                  {id}: {t.acc.toFixed(2)}s / {t.preset.toFixed(1)}s{t.done ? ' ✓' : ''}
                </span>
              ))}
              {counterEntries.map(([id, c]) => (
                <span
                  key={id}
                  className={`px-2 py-0.5 rounded border tabular-nums ${
                    c.done
                      ? 'bg-amber-500/15 border-amber-500/50 text-amber-300'
                      : 'bg-[#1C212A] border-[#2E3645] text-slate-300'
                  }`}
                >
                  {id}: {c.acc} / {c.preset}
                  {c.done ? ' ✓' : ''}
                </span>
              ))}
            </div>
          )}
        </div>

        {/* Preset Templates */}
        <div className="px-4 py-2.5 border-b border-[#2B313C] bg-[#1B1F26] shrink-0">
          <div className="flex items-center justify-between mb-1.5">
            <span className="text-[11px] font-semibold text-slate-300 flex items-center gap-1.5">
              <FileCode2 className="w-3.5 h-3.5 text-sky-400" />
              Industrial Program Templates
            </span>
            <button
              type="button"
              onClick={() => onUpdateProgram(component.id, DEFAULT_PLC_PROGRAM)}
              className="flex items-center gap-1 text-[11px] text-slate-400 hover:text-slate-100 cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              Reset Default
            </button>
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            {PLC_PROGRAM_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                title={preset.description}
                onClick={() => onUpdateProgram(component.id, preset.code)}
                className="text-left px-2.5 py-1.5 rounded border border-[#2E3542] bg-[#14171D] hover:bg-[#232933] hover:border-sky-500/60 transition-colors cursor-pointer"
              >
                <div className="text-[11px] font-medium text-slate-200 truncate">{preset.name}</div>
              </button>
            ))}
          </div>
        </div>

        {/* Monospace Structured Text / Ladder Rung Editor */}
        <div className="flex-1 min-h-0 flex flex-col p-4">
          <div className="flex items-center justify-between mb-1.5">
            <label
              htmlFor="plc-program-editor"
              className="text-xs font-semibold text-slate-200"
            >
              Scan-Cycle Program (Evaluated Top-to-Bottom)
            </label>
            <span className="text-[11px] font-mono text-slate-500">{lineCount} lines</span>
          </div>
          <textarea
            id="plc-program-editor"
            value={code}
            spellCheck={false}
            onChange={(e) => onUpdateProgram(component.id, e.target.value)}
            className="flex-1 w-full bg-[#0F1218] border border-[#2F3746] focus:border-sky-500 rounded-md p-3 font-mono text-xs leading-relaxed text-sky-100 focus:outline-none resize-none"
          />

          {/* Compact Syntax Reference */}
          <div className="mt-3 p-2.5 rounded-md bg-[#13171E] border border-[#282F3B] text-[11px] text-slate-400 space-y-1">
            <div className="font-semibold text-slate-300">Instruction Reference</div>
            <div className="font-mono text-[10.5px] text-slate-400 leading-relaxed">
              <div>
                <span className="text-sky-300">Q0.0 = (I0.0 OR M0) AND NOT I0.3</span> · Boolean rung
                (AND, OR, XOR, NOT)
              </div>
              <div>
                <span className="text-emerald-300">TON(T1, cond, 1.5)</span> /{' '}
                <span className="text-emerald-300">TOF(T2, cond, 2.0)</span> · On/Off-delay timers
                (seconds)
              </div>
              <div>
                <span className="text-amber-300">CTU(C1, clk, 3, rst)</span> · Rising-edge up
                counter with optional reset
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
