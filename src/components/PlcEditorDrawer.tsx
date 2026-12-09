import React, { useEffect, useMemo } from 'react';
import { Cpu, FileCode2, RotateCcw, X } from 'lucide-react';
import { CircuitComponent, ComponentSimState } from '../types/circuit';
import {
  DEFAULT_PLC_PROGRAM,
  PLC_16_INPUT_PORTS,
  PLC_16_OUTPUT_PORTS,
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

  const is16 = component.type === 'plc_16i16o';
  const inputPorts = is16 ? PLC_16_INPUT_PORTS : PLC_INPUT_PORTS;
  const outputPorts = is16 ? PLC_16_OUTPUT_PORTS : PLC_OUTPUT_PORTS;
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
      <div className="w-full max-w-[540px] h-full bg-[var(--fs-surface-muted)] border-l border-[var(--fs-border-strong)] shadow-2xl flex flex-col text-[var(--fs-text-1)]">
        {/* Header */}
        <div className="h-12 px-4 border-b border-[var(--fs-border)] flex items-center justify-between shrink-0 bg-[var(--fs-surface)]">
          <div className="flex items-center gap-2.5 min-w-0">
            <Cpu className="w-4 h-4 text-[var(--fs-accent-text)] shrink-0" />
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-[var(--fs-text-1)] truncate">
                PLC Program — {component.name}
              </h2>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <span className="text-[11px] font-mono tabular-nums text-[var(--fs-text-3)]">
              <span className={simRunning ? 'text-[var(--fs-ok-text)] font-semibold' : 'text-[var(--fs-text-3)]'}>
                {simRunning ? 'RUN' : 'STOP'}
              </span>
              {simState?.plcScanCount !== undefined ? ` · Scans: ${simState.plcScanCount}` : ''}
            </span>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close PLC Editor"
              className="p-1.5 rounded text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated)] transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Live I/O Diagnostic Strip */}
        <div className="px-4 py-3 border-b border-[var(--fs-border)] bg-[var(--fs-surface-alt)] space-y-2.5 shrink-0">
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-[11px] font-semibold text-[var(--fs-text-2)]">
                Digital Inputs (24V Sourcing · &gt;15V = HIGH)
              </span>
              <span className="text-[10px] font-mono text-[var(--fs-text-4)]">
                {is16 ? 'I0.0 – I1.7' : 'I0.0 – I0.7'}
              </span>
            </div>
            <div className="grid grid-cols-8 gap-1">
              {inputPorts.map((port) => {
                const high = Boolean(plcInputs[port]);
                return (
                  <div
                    key={port}
                    className={`flex flex-col items-center justify-center py-1 rounded border text-[10px] font-mono tabular-nums ${
                      high
                        ? 'bg-emerald-500/20 border-emerald-500/70 text-[var(--fs-ok-text)] font-semibold'
                        : 'bg-[var(--fs-input)] border-[var(--fs-border)] text-[var(--fs-text-4)]'
                    }`}
                  >
                    <span>{is16 ? port.slice(1) : port.slice(2)}</span>
                    <span className="text-[9px]">{high ? '1' : '0'}</span>
                  </div>
                );
              })}
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-[11px] font-semibold text-[var(--fs-text-2)]">
                Digital Outputs (24V Sourcing Drivers)
              </span>
              <span className="text-[10px] font-mono text-[var(--fs-text-4)]">
                {is16 ? 'Q0.0 – Q1.7' : 'Q0.0 – Q0.7'}
              </span>
            </div>
            <div className="grid grid-cols-8 gap-1">
              {outputPorts.map((port) => {
                const high = Boolean(plcOutputs[port]);
                return (
                  <div
                    key={port}
                    className={`flex flex-col items-center justify-center py-1 rounded border text-[10px] font-mono tabular-nums ${
                      high
                        ? 'bg-amber-500/20 border-amber-500/70 text-[var(--fs-warn-text)] font-semibold'
                        : 'bg-[var(--fs-input)] border-[var(--fs-border)] text-[var(--fs-text-4)]'
                    }`}
                  >
                    <span>{is16 ? port.slice(1) : port.slice(2)}</span>
                    <span className="text-[9px]">{high ? '24V' : '0V'}</span>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Live Internal Markers, Timers & Counters */}
          {(activeMarkers.length > 0 || timerEntries.length > 0 || counterEntries.length > 0) && (
            <div className="pt-2 border-t border-[var(--fs-border)] flex flex-wrap items-center gap-2 text-[11px] font-mono">
              {activeMarkers.map(([m]) => (
                <span
                  key={m}
                  className="px-2 py-0.5 rounded bg-[var(--fs-accent-soft)] border border-[var(--fs-accent-border)] text-[var(--fs-accent-text)]"
                >
                  {m}=1
                </span>
              ))}
              {timerEntries.map(([id, t]) => (
                <span
                  key={id}
                  className={`px-2 py-0.5 rounded border tabular-nums ${
                    t.done
                      ? 'bg-emerald-500/15 border-emerald-500/50 text-[var(--fs-ok-text)]'
                      : 'bg-[var(--fs-input)] border-[var(--fs-border)] text-[var(--fs-text-2)]'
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
                      ? 'bg-amber-500/15 border-amber-500/50 text-[var(--fs-warn-text)]'
                      : 'bg-[var(--fs-input)] border-[var(--fs-border)] text-[var(--fs-text-2)]'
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
        <div className="px-4 py-2.5 border-b border-[var(--fs-border)] bg-[var(--fs-surface)] shrink-0">
          <div className="flex items-center justify-between mb-1.5">
            <span className="text-[11px] font-semibold text-[var(--fs-text-2)] flex items-center gap-1.5">
              <FileCode2 className="w-3.5 h-3.5 text-[var(--fs-accent-text)]" />
              Industrial Program Templates
            </span>
            <button
              type="button"
              onClick={() => onUpdateProgram(component.id, DEFAULT_PLC_PROGRAM)}
              className="flex items-center gap-1 text-[11px] text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)] cursor-pointer"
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
                className="text-left px-2.5 py-1.5 rounded border border-[var(--fs-border-strong)] bg-[var(--fs-input)] hover:bg-[var(--fs-elevated)] hover:border-[var(--fs-accent)] transition-colors cursor-pointer"
              >
                <div className="text-[11px] font-medium text-[var(--fs-text-1)] truncate">{preset.name}</div>
              </button>
            ))}
          </div>
        </div>

        {/* Monospace Structured Text / Ladder Rung Editor */}
        <div className="flex-1 min-h-0 flex flex-col p-4">
          <div className="flex items-center justify-between mb-1.5">
            <label
              htmlFor="plc-program-editor"
              className="text-xs font-semibold text-[var(--fs-text-1)]"
            >
              Scan-Cycle Program (Evaluated Top-to-Bottom)
            </label>
            <span className="text-[11px] font-mono text-[var(--fs-text-4)]">{lineCount} lines</span>
          </div>
          <textarea
            id="plc-program-editor"
            value={code}
            spellCheck={false}
            onChange={(e) => onUpdateProgram(component.id, e.target.value)}
            className="flex-1 w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] focus:border-[var(--fs-accent)] rounded-md p-3 font-mono text-xs leading-relaxed text-[var(--fs-text-1)] focus:outline-none resize-none"
          />

          {/* Compact Syntax Reference */}
          <div className="mt-3 p-2.5 rounded-md bg-[var(--fs-surface-alt)] border border-[var(--fs-border)] text-[11px] text-[var(--fs-text-3)] space-y-1">
            <div className="font-semibold text-[var(--fs-text-2)]">Instruction Reference</div>
            <div className="font-mono text-[10.5px] text-[var(--fs-text-3)] leading-relaxed">
              <div>
                <span className="text-[var(--fs-accent-text)]">Q0.0 = (I0.0 OR M0) AND NOT I0.3</span> · Boolean rung
                (AND, OR, XOR, NOT)
              </div>
              <div>
                <span className="text-[var(--fs-ok-text)]">TON(T1, cond, 1.5)</span> /{' '}
                <span className="text-[var(--fs-ok-text)]">TOF(T2, cond, 2.0)</span> · On/Off-delay timers
                (seconds)
              </div>
              <div>
                <span className="text-[var(--fs-warn-text)]">CTU(C1, clk, 12, rst)</span> /{' '}
                <span className="text-[var(--fs-warn-text)]">CTU_RESET(C1, cond)</span> ·{' '}
                <span className="text-[var(--fs-accent-text)]">SET(M0.0, cond)</span> /{' '}
                <span className="text-[var(--fs-accent-text)]">RESET(M0.0, cond)</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
