import React, { useState } from 'react';
import {
  Activity,
  BarChart3,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Crosshair,
  Layers,
  Play,
  RefreshCw,
  SlidersHorizontal,
  Square,
  TrendingUp,
} from 'lucide-react';
import {
  SpiceAnalysisKind,
  SpiceEditorAnalysisConfig,
  SpiceIntegrationMethod,
  SpiceSimulationRunResult,
  createDefaultSpiceAnalysisConfig,
} from '../engine/spiceAdapter';

export interface SpiceAnalysisToolbarProps {
  config: SpiceEditorAnalysisConfig;
  onChangeConfig: (updater: (prev: SpiceEditorAnalysisConfig) => SpiceEditorAnalysisConfig) => void;
  isRunning: boolean;
  progressPercent: number;
  probeMode?: boolean;
  onToggleProbeMode?: () => void;
  probedTraceCount: number;
  lastRun: SpiceSimulationRunResult | null;
  currentCircuitHash: string;
  availableSourceRefs: string[];
  onRunSpice: () => void;
  onCancelSpice: () => void;
  onOpenWaveformWindow: () => void;
  onOpenMonteCarlo: () => void;
  onOpenValidationLab: () => void;
  onOpenPcbWorkspace: () => void;
}

export const SpiceAnalysisToolbar: React.FC<SpiceAnalysisToolbarProps> = ({
  config,
  onChangeConfig,
  isRunning,
  progressPercent,
  probeMode,
  onToggleProbeMode,
  probedTraceCount,
  lastRun,
  currentCircuitHash,
  availableSourceRefs,
  onRunSpice,
  onCancelSpice,
  onOpenWaveformWindow,
  onOpenMonteCarlo,
  onOpenValidationLab,
  onOpenPcbWorkspace,
}) => {
  const [settingsExpanded, setSettingsExpanded] = useState(false);
  const isStale = Boolean(lastRun && lastRun.circuitHash !== currentCircuitHash);
  const hasErrors = Boolean(lastRun && lastRun.result.errors.length > 0);
  const converged = Boolean(lastRun && lastRun.result.converged && !hasErrors);
  const hasCustomSettings =
    config.tranMaxStepUs > 0 ||
    config.useInitialConditions ||
    config.integrationMethod !== 'auto' ||
    config.tempC !== 27 ||
    config.saveOperatingPoint;

  return (
    <div
      data-testid="spice-analysis-toolbar"
      className="flex flex-col bg-[var(--fs-surface)] border-b border-[var(--fs-border)] text-xs shrink-0"
    >
      <div className="flex items-center gap-2 px-3 py-1.5 overflow-x-auto">
        <div className="flex items-center gap-1.5 font-semibold text-[var(--fs-text-1)] shrink-0">
          <div className="w-6 h-6 rounded bg-[var(--fs-accent-soft)] border border-[var(--fs-accent-border)] flex items-center justify-center text-[var(--fs-accent-text)]">
            <Activity className="w-3.5 h-3.5" />
          </div>
          <span className="tracking-tight">SPICE</span>
        </div>

        {/* Analysis mode selector */}
        <select
          value={config.kind}
          onChange={(e) =>
            onChangeConfig((prev) => ({ ...prev, kind: e.target.value as SpiceAnalysisKind }))
          }
          aria-label="SPICE analysis mode"
          data-testid="spice-analysis-mode-select"
          className="bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1 text-xs font-medium text-[var(--fs-text-1)] focus:outline-none cursor-pointer"
        >
          <option value="op">.OP DC Operating Point</option>
          <option value="dc">.DC Parameter Sweep</option>
          <option value="ac">.AC Small-Signal Bode</option>
          <option value="tran">.TRAN Transient Time-Domain</option>
        </select>

        {/* Inline analysis-specific parameters */}
        {config.kind === 'tran' && (
          <div className="flex items-center gap-1.5 font-mono tabular-nums text-[11px] text-[var(--fs-text-2)] shrink-0">
            <label className="flex items-center gap-1">
              <span>tStop(ms)</span>
              <input
                type="number"
                min={0.05}
                step={1}
                value={config.tranStopMs}
                onChange={(e) => {
                  const v = Math.max(0.05, Number(e.target.value) || 20);
                  onChangeConfig((p) => ({
                    ...p,
                    tranStopMs: v,
                    tranStepMs: Number(Math.max(0.001, v / 200).toPrecision(2)),
                  }));
                }}
                aria-label="Transient stop time in milliseconds"
                className="w-16 bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-1.5 py-0.5 text-[var(--fs-text-1)]"
              />
            </label>
            <select
              value={config.tranSourceMode}
              onChange={(e) =>
                onChangeConfig((p) => ({
                  ...p,
                  tranSourceMode: e.target.value === 'steady' ? 'steady' : 'step',
                }))
              }
              aria-label="DC source transient startup behavior"
              className="bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-1.5 py-0.5 text-[var(--fs-text-1)] cursor-pointer"
            >
              <option value="step">Step Startup (0→V)</option>
              <option value="steady">Steady DC</option>
            </select>
          </div>
        )}

        {config.kind === 'ac' && (
          <div className="flex items-center gap-1.5 font-mono tabular-nums text-[11px] text-[var(--fs-text-2)] shrink-0">
            <label className="flex items-center gap-1">
              <span>f0(Hz)</span>
              <input
                type="number"
                min={0.01}
                value={config.acStartHz}
                onChange={(e) =>
                  onChangeConfig((p) => ({
                    ...p,
                    acStartHz: Math.max(0.01, Number(e.target.value) || 1),
                  }))
                }
                aria-label="AC start frequency Hz"
                className="w-16 bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-1.5 py-0.5 text-[var(--fs-text-1)]"
              />
            </label>
            <label className="flex items-center gap-1">
              <span>f1(Hz)</span>
              <input
                type="number"
                min={1}
                value={config.acStopHz}
                onChange={(e) =>
                  onChangeConfig((p) => ({
                    ...p,
                    acStopHz: Math.max(1, Number(e.target.value) || 1_000_000),
                  }))
                }
                aria-label="AC stop frequency Hz"
                className="w-20 bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-1.5 py-0.5 text-[var(--fs-text-1)]"
              />
            </label>
          </div>
        )}

        {config.kind === 'dc' && (
          <div className="flex items-center gap-1.5 font-mono tabular-nums text-[11px] text-[var(--fs-text-2)] shrink-0">
            {availableSourceRefs.length > 0 && (
              <select
                value={config.sweepSourceRef || availableSourceRefs[0]}
                onChange={(e) =>
                  onChangeConfig((p) => ({ ...p, sweepSourceRef: e.target.value }))
                }
                aria-label="DC sweep source"
                className="bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-1.5 py-0.5 text-[var(--fs-text-1)] cursor-pointer"
              >
                {availableSourceRefs.map((ref) => (
                  <option key={ref} value={ref}>
                    {ref}
                  </option>
                ))}
              </select>
            )}
            <label className="flex items-center gap-1">
              <span>V</span>
              <input
                type="number"
                step={0.5}
                value={config.dcStart}
                onChange={(e) =>
                  onChangeConfig((p) => ({ ...p, dcStart: Number(e.target.value) || 0 }))
                }
                aria-label="DC sweep start voltage"
                className="w-14 bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-1.5 py-0.5 text-[var(--fs-text-1)]"
              />
              <span>→</span>
              <input
                type="number"
                step={0.5}
                value={config.dcStop}
                onChange={(e) =>
                  onChangeConfig((p) => ({ ...p, dcStop: Number(e.target.value) || 12 }))
                }
                aria-label="DC sweep stop voltage"
                className="w-14 bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-1.5 py-0.5 text-[var(--fs-text-1)]"
              />
            </label>
          </div>
        )}

        {/* Expandable SPICE Solver Settings Toggle */}
        <button
          type="button"
          data-testid="spice-settings-toggle-btn"
          aria-expanded={settingsExpanded}
          onClick={() => setSettingsExpanded((v) => !v)}
          title="Configure stop time, maximum timestep, UIC, numerical solver method, temperature, and saved operating point"
          className={`inline-flex items-center gap-1 px-2 py-1 rounded border font-medium cursor-pointer whitespace-nowrap shrink-0 transition-colors ${
            settingsExpanded || hasCustomSettings
              ? 'border-sky-500/50 bg-sky-500/15 text-sky-300'
              : 'border-[var(--fs-border-strong)] bg-[var(--fs-surface-alt)] hover:bg-[var(--fs-elevated)] text-[var(--fs-text-2)]'
          }`}
        >
          <SlidersHorizontal className="w-3 h-3" />
          <span>Settings</span>
          {settingsExpanded ? (
            <ChevronUp className="w-3 h-3" />
          ) : (
            <ChevronDown className="w-3 h-3" />
          )}
        </button>

        {/* Run / Cancel button */}
        {isRunning ? (
          <button
            type="button"
            data-testid="toolbar-cancel-spice-btn"
            onClick={onCancelSpice}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-rose-600 hover:bg-rose-500 text-white font-semibold cursor-pointer whitespace-nowrap shrink-0 font-mono tabular-nums"
          >
            <Square className="w-3 h-3" />
            <span>Cancel ({progressPercent}%)</span>
          </button>
        ) : (
          <button
            type="button"
            data-testid="toolbar-run-spice-btn"
            onClick={onRunSpice}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-[var(--fs-accent)] hover:opacity-90 text-white font-semibold cursor-pointer whitespace-nowrap shrink-0"
          >
            <Play className="w-3.5 h-3.5" />
            <span>Run SPICE</span>
          </button>
        )}

        {/* Results / Waveform Launcher */}
        <button
          type="button"
          data-testid="toolbar-open-waveform-btn"
          onClick={onOpenWaveformWindow}
          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded border border-[var(--fs-border-strong)] bg-[var(--fs-surface-alt)] hover:bg-[var(--fs-elevated)] text-[var(--fs-text-1)] font-medium cursor-pointer whitespace-nowrap shrink-0 font-mono tabular-nums"
          title="Open waveform plots, netlist, and measurements"
        >
          <TrendingUp className="w-3.5 h-3.5 text-[var(--fs-accent-text)]" />
          <span>Results ({probedTraceCount})</span>
        </button>

        {/* Convergence / Staleness Readout */}
        {lastRun && (
          <div
            data-testid="spice-convergence-status"
            className="hidden xl:flex items-center gap-1.5 ml-auto font-mono tabular-nums text-[10.5px] shrink-0"
          >
            {hasErrors ? (
              <span className="text-rose-400 font-semibold">
                ERROR · {lastRun.result.errors[0]}
              </span>
            ) : converged ? (
              <span className={isStale ? 'text-amber-400 font-semibold' : 'text-[var(--fs-ok-text)] font-semibold'}>
                {isStale ? (
                  <span className="inline-flex items-center gap-1">
                    <RefreshCw className="w-3 h-3" />
                    STALE · CIRCUIT EDITED
                  </span>
                ) : (
                  `CONVERGED · ${lastRun.result.kind.toUpperCase()} · ${lastRun.result.iterations} iters · ${lastRun.elapsedMs.toFixed(0)} ms`
                )}
              </span>
            ) : (
              <span className="text-amber-400 font-semibold">
                {lastRun.result.cancelled ? 'CANCELLED' : 'NON-CONVERGED'}
              </span>
            )}
          </div>
        )}
      </div>

      {/* Expandable SPICE Solver Settings Panel */}
      {settingsExpanded && (
        <div
          data-testid="spice-settings-panel"
          className="px-3 py-2 border-t border-[var(--fs-border)] bg-[var(--fs-surface-alt)] flex flex-wrap items-center gap-x-4 gap-y-2 font-mono tabular-nums text-[11px] text-[var(--fs-text-2)]"
        >
          <label className="flex items-center gap-1.5">
            <span className="text-[var(--fs-text-3)]">Stop time (ms)</span>
            <input
              type="number"
              min={0.05}
              step={1}
              data-testid="spice-setting-tstop"
              value={config.tranStopMs}
              onChange={(e) => {
                const v = Math.max(0.05, Number(e.target.value) || 20);
                onChangeConfig((p) => ({
                  ...p,
                  tranStopMs: v,
                  tranStepMs: Number(Math.max(0.001, v / 200).toPrecision(2)),
                }));
              }}
              className="w-18 bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-1.5 py-0.5 text-[var(--fs-text-1)]"
            />
          </label>

          <label
            className="flex items-center gap-1.5"
            title="Maximum internal integration timestep in microseconds (0 = automatic from source dynamics)"
          >
            <span className="text-[var(--fs-text-3)]">Max timestep (µs)</span>
            <input
              type="number"
              min={0}
              step={1}
              data-testid="spice-setting-tmax"
              value={config.tranMaxStepUs}
              onChange={(e) =>
                onChangeConfig((p) => ({
                  ...p,
                  tranMaxStepUs: Math.max(0, Number(e.target.value) || 0),
                }))
              }
              className="w-18 bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-1.5 py-0.5 text-[var(--fs-text-1)]"
            />
            <span className="text-[10px] text-[var(--fs-text-3)]">
              {config.tranMaxStepUs === 0 ? '(Auto)' : 'µs'}
            </span>
          </label>

          <label className="flex items-center gap-1.5">
            <span className="text-[var(--fs-text-3)]">Solver method</span>
            <select
              data-testid="spice-setting-method"
              value={config.integrationMethod}
              onChange={(e) =>
                onChangeConfig((p) => ({
                  ...p,
                  integrationMethod: e.target.value as SpiceIntegrationMethod,
                }))
              }
              className="bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-1.5 py-0.5 text-[var(--fs-text-1)] cursor-pointer"
            >
              <option value="auto">Auto (BE → Trapezoidal)</option>
              <option value="trapezoidal">Trapezoidal</option>
              <option value="backward_euler">Backward Euler</option>
              <option value="gear2">Gear-2 (BDF2)</option>
            </select>
          </label>

          <label className="flex items-center gap-1.5">
            <span className="text-[var(--fs-text-3)]">Temp (°C)</span>
            <input
              type="number"
              min={-55}
              max={175}
              step={1}
              data-testid="spice-setting-temp"
              value={config.tempC}
              onChange={(e) =>
                onChangeConfig((p) => ({
                  ...p,
                  tempC: Math.max(-55, Math.min(175, Number(e.target.value) ?? 27)),
                }))
              }
              className="w-16 bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-1.5 py-0.5 text-[var(--fs-text-1)]"
            />
          </label>

          <label
            className="inline-flex items-center gap-1.5 cursor-pointer text-[var(--fs-text-1)]"
            title="Skip initial DC operating point solve and start transient from explicit C/L IC= values (.TRAN ... UIC)"
          >
            <input
              type="checkbox"
              data-testid="spice-setting-uic"
              checked={config.useInitialConditions}
              onChange={(e) =>
                onChangeConfig((p) => ({ ...p, useInitialConditions: e.target.checked }))
              }
            />
            <span>Initial conditions (UIC)</span>
          </label>

          <label
            className="inline-flex items-center gap-1.5 cursor-pointer text-[var(--fs-text-1)]"
            title="Cache converged DC operating point node voltages to warm-start subsequent nonlinear solves"
          >
            <input
              type="checkbox"
              data-testid="spice-setting-save-op"
              checked={config.saveOperatingPoint}
              onChange={(e) =>
                onChangeConfig((p) => ({ ...p, saveOperatingPoint: e.target.checked }))
              }
            />
            <span>Save operating point</span>
          </label>

          {hasCustomSettings && (
            <button
              type="button"
              onClick={() =>
                onChangeConfig((p) => ({
                  ...createDefaultSpiceAnalysisConfig(),
                  kind: p.kind,
                  sweepSourceRef: p.sweepSourceRef,
                }))
              }
              className="ml-auto px-2 py-0.5 rounded border border-[var(--fs-border-strong)] bg-[var(--fs-surface)] hover:bg-[var(--fs-elevated)] text-[10.5px] text-[var(--fs-text-2)] cursor-pointer"
            >
              Reset Defaults
            </button>
          )}
        </div>
      )}
    </div>
  );
};

