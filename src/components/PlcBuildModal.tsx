import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Code2,
  Cpu,
  Droplets,
  Hammer,
  Layers,
  Wind,
  X,
  Zap,
} from 'lucide-react';
import { CircuitComponent } from '../types/circuit';
import { LintWarning } from '../plc/editorUtils';
import { PLCProgram } from '../plc/types';
import {
  BuildPlcDeploymentOptions,
  Plc2DDeployTarget,
  Plc2DStationBundle,
  analyzePlcBuildReadiness,
} from '../plc/buildPlc';

export interface PlcBuildModalProps {
  open: boolean;
  program: PLCProgram;
  warnings: LintWarning[];
  components: CircuitComponent[];
  onChangeProgramName: (name: string) => void;
  onClose: () => void;
  onDeploy: (options: Omit<BuildPlcDeploymentOptions, 'existingComponents' | 'existingConnections'>) => void;
}

const BUNDLE_OPTIONS: Array<{
  id: Plc2DStationBundle;
  title: string;
  subtitle: string;
  badge: string;
  icon: React.ReactNode;
}> = [
  {
    id: 'pneumatic_stage',
    title: 'Pneumatic PLC Station',
    subtitle: '24V/0V rails, switches/reeds, solenoids + 5/2 valve, air supply & cylinder 1A1',
    badge: 'Pneumatic',
    icon: <Wind className="w-4 h-4 text-[var(--fs-accent-text)]" />,
  },
  {
    id: 'hydraulic_stage',
    title: 'Hydraulic PLC Station',
    subtitle: '24V/0V rails, switches/reeds, solenoids + 4/2 valve, pump, relief, tank & cylinder',
    badge: 'Hydraulic',
    icon: <Droplets className="w-4 h-4 text-[var(--fs-accent-text)]" />,
  },
  {
    id: 'plc_io',
    title: 'PLC + 24V/0V + Field I/O',
    subtitle: 'Power rails, input switches/E-Stop/reeds & output solenoids/lamps wired to PLC',
    badge: 'Control I/O',
    icon: <Zap className="w-4 h-4 text-[var(--fs-accent-text)]" />,
  },
  {
    id: 'plc_only',
    title: 'PLC Module Only',
    subtitle: 'Standalone IEC 61131-3 PLC block ready to wire manually on your 2D sheet',
    badge: 'Minimal',
    icon: <Cpu className="w-4 h-4 text-[var(--fs-accent-text)]" />,
  },
];

export const PlcBuildModal: React.FC<PlcBuildModalProps> = ({
  open,
  program,
  warnings,
  components,
  onChangeProgramName,
  onClose,
  onDeploy,
}) => {
  const readiness = useMemo(
    () => analyzePlcBuildReadiness(program, warnings, components),
    [program, warnings, components]
  );

  const [plcModel, setPlcModel] = useState<'plc_8i8o' | 'plc_16i16o'>(readiness.recommendedModel);
  const [bundle, setBundle] = useState<Plc2DStationBundle>('pneumatic_stage');
  const [target, setTarget] = useState<Plc2DDeployTarget>(
    readiness.existingPlcs.length > 0 ? 'update_existing' : 'replace_canvas'
  );
  const [targetPlcId, setTargetPlcId] = useState<string>(
    readiness.existingPlcs[0]?.id ?? ''
  );
  const [showCode, setShowCode] = useState(false);

  useEffect(() => {
    if (!open) return;
    setPlcModel(readiness.recommendedModel);
    if (readiness.existingPlcs.length > 0) {
      setTarget('update_existing');
      setTargetPlcId(readiness.existingPlcs[0].id);
    } else {
      setTarget(components.length > 0 ? 'append_canvas' : 'replace_canvas');
      setTargetPlcId('');
    }
  }, [open, readiness.recommendedModel, readiness.existingPlcs, components.length]);

  if (!open) return null;

  const canDeploy = program.rungs.length > 0 && readiness.errors.length === 0;
  const hasExistingPlc = readiness.existingPlcs.length > 0;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Build PLC for 2D Simulation"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-[2px] p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl max-h-[88vh] flex flex-col rounded-xl border border-[var(--fs-border)] bg-[var(--fs-surface)] text-[var(--fs-text-1)] shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-[var(--fs-border)] bg-[var(--fs-surface-alt)] shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-[var(--fs-accent-soft)] border border-[var(--fs-accent-border)] flex items-center justify-center shrink-0">
              <Hammer className="w-4 h-4 text-[var(--fs-accent-text)]" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-[var(--fs-text-1)] truncate">
                Build PLC to 2D Workspace
              </h2>
              <p className="text-[11px] text-[var(--fs-text-3)] truncate">
                Compile ladder logic and deploy a ready-to-wire PLC station for pneumatic or hydraulic control
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Close PLC Build dialog"
            onClick={onClose}
            className="p-1.5 rounded text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated)] cursor-pointer transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {/* Compile Diagnostics + I/O Summary */}
          <div className="rounded-lg border border-[var(--fs-border)] bg-[var(--fs-bg)] p-3 space-y-2.5">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2">
                {readiness.errors.length > 0 ? (
                  <AlertTriangle className="w-4 h-4 text-[var(--fs-err-text)] shrink-0" />
                ) : (
                  <CheckCircle2 className="w-4 h-4 text-[var(--fs-ok-text)] shrink-0" />
                )}
                <span className="text-xs font-semibold">
                  {readiness.errors.length > 0
                    ? `${readiness.errors.length} ladder error(s) — fix before building`
                    : `Ready to build · ${program.rungs.length} rung${program.rungs.length === 1 ? '' : 's'} → ${readiness.lineCount} scan instructions`}
                </span>
              </div>
              {readiness.warnings.length > 0 && (
                <span className="text-[11px] font-mono text-[var(--fs-warn-text)]">
                  {readiness.warnings.length} warning{readiness.warnings.length === 1 ? '' : 's'}
                </span>
              )}
            </div>

            {readiness.errors.length > 0 && (
              <ul className="space-y-1 text-[11px] text-[var(--fs-err-text)] bg-[var(--fs-err-bg)] border border-[var(--fs-err-border)] rounded px-2.5 py-2">
                {readiness.errors.slice(0, 4).map((e) => (
                  <li key={e.nodeId}>• {e.message}</li>
                ))}
              </ul>
            )}

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
              <div className="rounded border border-[var(--fs-border)] bg-[var(--fs-surface-alt)] px-2.5 py-1.5">
                <div className="text-[10px] text-[var(--fs-text-4)] uppercase">Inputs (DI)</div>
                <div className="font-mono font-semibold text-[var(--fs-text-1)] truncate">
                  {readiness.usedInputs.length > 0 ? readiness.usedInputs.join(', ') : 'None (I0.0..)'}
                </div>
              </div>
              <div className="rounded border border-[var(--fs-border)] bg-[var(--fs-surface-alt)] px-2.5 py-1.5">
                <div className="text-[10px] text-[var(--fs-text-4)] uppercase">Outputs (DO)</div>
                <div className="font-mono font-semibold text-[var(--fs-text-1)] truncate">
                  {readiness.usedOutputs.length > 0 ? readiness.usedOutputs.join(', ') : 'None (Q0.0..)'}
                </div>
              </div>
              <div className="rounded border border-[var(--fs-border)] bg-[var(--fs-surface-alt)] px-2.5 py-1.5">
                <div className="text-[10px] text-[var(--fs-text-4)] uppercase">Markers (M)</div>
                <div className="font-mono font-semibold text-[var(--fs-text-1)] truncate">
                  {readiness.usedMarkers.length > 0 ? readiness.usedMarkers.join(', ') : '—'}
                </div>
              </div>
              <div className="rounded border border-[var(--fs-border)] bg-[var(--fs-surface-alt)] px-2.5 py-1.5">
                <div className="text-[10px] text-[var(--fs-text-4)] uppercase">Timers / Counters</div>
                <div className="font-mono font-semibold text-[var(--fs-text-1)] truncate">
                  {[...readiness.usedTimers, ...readiness.usedCounters].join(', ') || '—'}
                </div>
              </div>
            </div>
          </div>

          {/* Station Name & Chassis Selection */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block space-y-1">
              <span className="text-[11px] font-semibold uppercase tracking-wide text-[var(--fs-text-3)]">
                PLC Label on 2D Sheet
              </span>
              <input
                type="text"
                value={program.name ?? ''}
                onChange={(e) => onChangeProgramName(e.target.value)}
                placeholder="e.g. Hydraulic Press PLC"
                className="w-full px-2.5 py-1.5 text-xs rounded border border-[var(--fs-border)] bg-[var(--fs-input)] text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)]"
              />
            </label>

            <div className="space-y-1">
              <span className="text-[11px] font-semibold uppercase tracking-wide text-[var(--fs-text-3)]">
                Hardware Chassis
              </span>
              <div className="grid grid-cols-2 gap-1.5">
                {(
                  [
                    { id: 'plc_8i8o', label: '8I / 8O', sub: 'I0.0–I0.7' },
                    { id: 'plc_16i16o', label: '16I / 16O', sub: 'I0.0–I1.7' },
                  ] as const
                ).map((ch) => {
                  const active = plcModel === ch.id;
                  return (
                    <button
                      key={ch.id}
                      type="button"
                      onClick={() => setPlcModel(ch.id)}
                      className={`px-2.5 py-1.5 rounded border text-left transition-colors cursor-pointer ${
                        active
                          ? 'bg-[var(--fs-accent-soft)] border-[var(--fs-accent-border)] text-[var(--fs-accent-text)]'
                          : 'bg-[var(--fs-surface-alt)] border-[var(--fs-border)] text-[var(--fs-text-2)] hover:bg-[var(--fs-elevated)]'
                      }`}
                    >
                      <div className="flex items-center justify-between text-xs font-semibold">
                        <span>{ch.label}</span>
                        {readiness.recommendedModel === ch.id && (
                          <span className="text-[9px] font-mono uppercase">Rec</span>
                        )}
                      </div>
                      <div className="text-[10px] text-[var(--fs-text-4)] font-mono">{ch.sub}</div>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Target Mode */}
          <div className="space-y-1.5">
            <div className="text-[11px] font-semibold uppercase tracking-wide text-[var(--fs-text-3)]">
              2D Deployment Mode
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <button
                type="button"
                disabled={!hasExistingPlc}
                onClick={() => setTarget('update_existing')}
                className={`px-2.5 py-2 rounded border text-left transition-colors ${
                  !hasExistingPlc
                    ? 'opacity-45 cursor-not-allowed bg-[var(--fs-surface-alt)] border-[var(--fs-border)]'
                    : target === 'update_existing'
                      ? 'bg-[var(--fs-accent-soft)] border-[var(--fs-accent-border)] cursor-pointer'
                      : 'bg-[var(--fs-surface-alt)] border-[var(--fs-border)] hover:bg-[var(--fs-elevated)] cursor-pointer'
                }`}
              >
                <div className="text-xs font-semibold text-[var(--fs-text-1)]">
                  Update Existing PLC
                </div>
                <div className="text-[10.5px] text-[var(--fs-text-3)] mt-0.5">
                  {hasExistingPlc
                    ? `Flash onto ${readiness.existingPlcs.length} PLC on sheet`
                    : 'No PLC placed in 2D yet'}
                </div>
              </button>

              <button
                type="button"
                onClick={() => setTarget('append_canvas')}
                className={`px-2.5 py-2 rounded border text-left transition-colors cursor-pointer ${
                  target === 'append_canvas'
                    ? 'bg-[var(--fs-accent-soft)] border-[var(--fs-accent-border)]'
                    : 'bg-[var(--fs-surface-alt)] border-[var(--fs-border)] hover:bg-[var(--fs-elevated)]'
                }`}
              >
                <div className="text-xs font-semibold text-[var(--fs-text-1)]">
                  Add to Current Sheet
                </div>
                <div className="text-[10.5px] text-[var(--fs-text-3)] mt-0.5">
                  Place beside existing components
                </div>
              </button>

              <button
                type="button"
                onClick={() => setTarget('replace_canvas')}
                className={`px-2.5 py-2 rounded border text-left transition-colors cursor-pointer ${
                  target === 'replace_canvas'
                    ? 'bg-[var(--fs-accent-soft)] border-[var(--fs-accent-border)]'
                    : 'bg-[var(--fs-surface-alt)] border-[var(--fs-border)] hover:bg-[var(--fs-elevated)]'
                }`}
              >
                <div className="text-xs font-semibold text-[var(--fs-text-1)]">
                  Build Clean 2D Sheet
                </div>
                <div className="text-[10.5px] text-[var(--fs-text-3)] mt-0.5">
                  Create fresh circuit on canvas
                </div>
              </button>
            </div>

            {target === 'update_existing' && readiness.existingPlcs.length > 1 && (
              <div className="pt-1">
                <select
                  aria-label="Target 2D PLC"
                  value={targetPlcId}
                  onChange={(e) => setTargetPlcId(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs rounded border border-[var(--fs-border)] bg-[var(--fs-input)] text-[var(--fs-text-1)]"
                >
                  {readiness.existingPlcs.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({p.type === 'plc_16i16o' ? '16I/16O' : '8I/8O'})
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          {/* 2D Station Bundle (for new stations) */}
          {target !== 'update_existing' && (
            <div className="space-y-1.5">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-[var(--fs-text-3)]">
                <Layers className="w-3.5 h-3.5" />
                <span>2D Hardware &amp; Fluid Coupling</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {BUNDLE_OPTIONS.map((opt) => {
                  const selected = bundle === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setBundle(opt.id)}
                      className={`flex items-start gap-2.5 p-2.5 rounded-lg border text-left transition-colors cursor-pointer ${
                        selected
                          ? 'bg-[var(--fs-accent-soft)] border-[var(--fs-accent-border)]'
                          : 'bg-[var(--fs-surface-alt)] border-[var(--fs-border)] hover:bg-[var(--fs-elevated)]'
                      }`}
                    >
                      <div className="w-7 h-7 rounded bg-[var(--fs-input)] border border-[var(--fs-border)] flex items-center justify-center shrink-0 mt-0.5">
                        {opt.icon}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-1.5">
                          <span className="text-xs font-semibold text-[var(--fs-text-1)] truncate">
                            {opt.title}
                          </span>
                          <span className="text-[9.5px] font-mono text-[var(--fs-text-4)] shrink-0">
                            {opt.badge}
                          </span>
                        </div>
                        <p className="text-[10.5px] text-[var(--fs-text-3)] mt-0.5 leading-snug">
                          {opt.subtitle}
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Collapsible Compiled Scan Code */}
          <div className="rounded-lg border border-[var(--fs-border)] overflow-hidden">
            <button
              type="button"
              onClick={() => setShowCode((v) => !v)}
              className="w-full flex items-center justify-between px-3 py-2 text-xs font-medium bg-[var(--fs-surface-alt)] hover:bg-[var(--fs-elevated)] text-[var(--fs-text-2)] cursor-pointer transition-colors"
            >
              <span className="flex items-center gap-1.5">
                {showCode ? (
                  <ChevronDown className="w-3.5 h-3.5" />
                ) : (
                  <ChevronRight className="w-3.5 h-3.5" />
                )}
                <Code2 className="w-3.5 h-3.5 text-[var(--fs-accent-text)]" />
                <span>Compiled Scan-Cycle Instructions</span>
              </span>
              <span className="text-[10.5px] font-mono text-[var(--fs-text-4)]">
                {readiness.lineCount} instructions
              </span>
            </button>
            {showCode && (
              <pre className="p-3 text-[11px] font-mono text-[var(--fs-text-2)] bg-[var(--fs-bg)] overflow-x-auto max-h-48 leading-relaxed border-t border-[var(--fs-border)]">
                {readiness.compiledCode}
              </pre>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between gap-3 px-4 py-3 border-t border-[var(--fs-border)] bg-[var(--fs-surface-alt)] shrink-0">
          <span className="text-[11px] text-[var(--fs-text-3)] truncate">
            Undoable with Ctrl+Z after deploying to 2D
          </span>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1.5 text-xs font-medium rounded border border-[var(--fs-border)] bg-[var(--fs-surface)] hover:bg-[var(--fs-elevated)] text-[var(--fs-text-2)] cursor-pointer transition-colors"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={!canDeploy}
              onClick={() => {
                onDeploy({
                  program,
                  plcModel,
                  bundle,
                  target,
                  targetPlcId: target === 'update_existing' ? targetPlcId : undefined,
                });
                onClose();
              }}
              className={`flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded transition-colors ${
                canDeploy
                  ? 'bg-[var(--fs-accent)] hover:bg-[var(--fs-accent-hover)] text-white cursor-pointer'
                  : 'bg-[var(--fs-elevated)] text-[var(--fs-text-4)] cursor-not-allowed'
              }`}
            >
              <Hammer className="w-3.5 h-3.5" />
              <span>Build &amp; Deploy to 2D</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
