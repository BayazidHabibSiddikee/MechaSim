import React from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Cpu,
  Loader2,
  ShieldCheck,
  Upload,
} from 'lucide-react';

export type UploadProgressPhase = 'Idle' | 'Validating' | 'Uploading' | 'Success' | 'Error';

export interface FirmwareUploadProgressProps {
  targetName: string;
  targetChip: string;
  stage: string;
  progressPct: number;
  active: boolean;
  error: string | null;
  logs: string[];
  artifactLabel?: string;
}

const VALIDATING_STAGES = new Set(['VALIDATE', 'VALIDATING', 'PREPARE', 'CHECK']);
const UPLOADING_STAGES = new Set([
  'OPEN',
  'RESET',
  'SYNC',
  'ID',
  'SIGNATURE',
  'ATTACH',
  'ERASE',
  'PROGRAM',
  'VERIFY',
  'UPLOAD',
  'UPLOADING',
]);
const SUCCESS_STAGES = new Set(['DONE', 'SUCCESS']);

/**
 * Maps internal bootloader / flasher stage codes into high-level UI upload states:
 * Idle, Validating, Uploading, Success, or Error.
 */
export function resolveUploadProgressPhase(
  stage: string,
  active: boolean,
  error: string | null
): UploadProgressPhase {
  const norm = stage.trim().toUpperCase();
  if (error || norm === 'ERROR' || norm === 'ARCH_MISMATCH') {
    return 'Error';
  }
  if (SUCCESS_STAGES.has(norm)) {
    return 'Success';
  }
  if (VALIDATING_STAGES.has(norm)) {
    return 'Validating';
  }
  if (UPLOADING_STAGES.has(norm)) {
    return 'Uploading';
  }
  if (norm === 'PROBE' || norm === 'READY' || norm === 'IDLE' || norm === '') {
    return 'Idle';
  }
  return active ? 'Uploading' : 'Idle';
}

export const FirmwareUploadProgress: React.FC<FirmwareUploadProgressProps> = ({
  targetName,
  targetChip,
  stage,
  progressPct,
  active,
  error,
  logs,
  artifactLabel,
}) => {
  const phase = resolveUploadProgressPhase(stage, active, error);
  const normStage = stage.trim().toUpperCase();
  const clampedPct = Math.round(Math.min(100, Math.max(0, progressPct)));

  const failedDuringValidation = phase === 'Error' && normStage === 'ARCH_MISMATCH';
  const failedDuringUpload = phase === 'Error' && !failedDuringValidation;

  const stepValidatingState: 'pending' | 'active' | 'done' | 'error' =
    phase === 'Validating'
      ? 'active'
      : phase === 'Uploading' || phase === 'Success' || failedDuringUpload
        ? 'done'
        : failedDuringValidation
          ? 'error'
          : 'pending';

  const stepUploadingState: 'pending' | 'active' | 'done' | 'error' =
    phase === 'Uploading'
      ? 'active'
      : phase === 'Success'
        ? 'done'
        : failedDuringUpload
          ? 'error'
          : 'pending';

  const stepSuccessState: 'pending' | 'done' =
    phase === 'Success' ? 'done' : 'pending';

  const barFillClass =
    phase === 'Error'
      ? 'bg-rose-500'
      : phase === 'Success'
        ? 'bg-emerald-500'
        : phase === 'Validating'
          ? 'bg-amber-400'
          : phase === 'Uploading'
            ? 'bg-gradient-to-r from-[#00979D] to-cyan-400'
            : 'bg-slate-600/40';

  const statusBadgeClass =
    phase === 'Error'
      ? 'border-[var(--fs-err-border)] bg-[var(--fs-err-soft)] text-[var(--fs-err-text)]'
      : phase === 'Success'
        ? 'border-[var(--fs-ok-border)] bg-[var(--fs-ok-soft)] text-[var(--fs-ok-text)]'
        : phase === 'Validating'
          ? 'border-[var(--fs-warn-border)] bg-[var(--fs-warn-soft)] text-[var(--fs-warn-text)]'
          : phase === 'Uploading'
            ? 'border-[var(--fs-accent-border)] bg-[var(--fs-accent-soft)] text-[var(--fs-accent-text)]'
            : 'border-[var(--fs-border)] bg-[var(--fs-input)] text-[var(--fs-text-3)]';

  const stepChipClass = (state: 'pending' | 'active' | 'done' | 'error') => {
    switch (state) {
      case 'done':
        return 'border-[var(--fs-ok-border)] bg-[var(--fs-ok-soft)] text-[var(--fs-ok-text)] font-semibold';
      case 'active':
        return phase === 'Validating'
          ? 'border-[var(--fs-warn-border)] bg-[var(--fs-warn-soft)] text-[var(--fs-warn-text)] font-bold'
          : 'border-[var(--fs-accent-border)] bg-[var(--fs-accent-soft)] text-[var(--fs-accent-text)] font-bold';
      case 'error':
        return 'border-[var(--fs-err-border)] bg-[var(--fs-err-soft)] text-[var(--fs-err-text)] font-semibold';
      default:
        return 'border-[var(--fs-border)] bg-[var(--fs-input)] text-[var(--fs-text-3)]';
    }
  };

  return (
    <div
      data-testid="firmware-upload-progress"
      data-upload-phase={phase}
      className="rounded-lg border border-[var(--fs-border-strong)] bg-[var(--fs-surface-alt)] p-2.5 space-y-2"
    >
      {/* Top Status & Target Header */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <span
            className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[10px] font-semibold shrink-0 ${statusBadgeClass}`}
          >
            {phase === 'Validating' && <ShieldCheck className="w-3 h-3" />}
            {phase === 'Uploading' && <Loader2 className="w-3 h-3 animate-spin" />}
            {phase === 'Success' && <CheckCircle2 className="w-3 h-3" />}
            {phase === 'Error' && <AlertCircle className="w-3 h-3" />}
            {phase === 'Idle' && <Cpu className="w-3 h-3" />}
            <span>{phase}</span>
          </span>

          <span className="text-[11px] font-medium text-[var(--fs-text-1)] truncate">
            {phase === 'Validating' && `Checking image for ${targetName}...`}
            {phase === 'Uploading' && `Flashing ${targetName} (${normStage})...`}
            {phase === 'Success' && `Uploaded to ${targetName}`}
            {phase === 'Error' &&
              (failedDuringValidation
                ? `Validation failed for ${targetName}`
                : `Upload failed on ${targetName}`)}
            {phase === 'Idle' && `Target: ${targetName} (${targetChip})`}
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0 font-mono text-[10px]">
          {artifactLabel && (
            <span className="hidden sm:inline text-[var(--fs-text-3)] truncate max-w-[140px]">
              {artifactLabel}
            </span>
          )}
          <span
            className={
              phase === 'Success'
                ? 'text-[var(--fs-ok-text)] font-semibold'
                : phase === 'Error'
                  ? 'text-[var(--fs-err-text)] font-semibold'
                  : phase === 'Uploading'
                    ? 'text-[var(--fs-accent-text)] font-semibold'
                    : phase === 'Validating'
                      ? 'text-[var(--fs-warn-text)] font-semibold'
                      : 'text-[var(--fs-text-3)]'
            }
          >
            {clampedPct}%
          </span>
        </div>
      </div>

      {/* Continuous Visual Progress Bar */}
      <div
        role="progressbar"
        aria-label={`Firmware upload progress: ${phase}`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={clampedPct}
        className="h-2 w-full rounded-full bg-[var(--fs-input)] border border-[var(--fs-border)] overflow-hidden"
      >
        <div
          className={`h-full transition-all duration-200 ease-out ${barFillClass}`}
          style={{ width: `${clampedPct}%` }}
        />
      </div>

      {/* Discrete Phase Pipeline: Validating -> Uploading -> Success */}
      <div className="grid grid-cols-[1fr_auto_1fr_auto_1fr] items-center gap-1 text-[10px] font-mono">
        <div
          data-step="Validating"
          data-state={stepValidatingState}
          className={`flex items-center justify-center gap-1 px-1.5 py-1 rounded border transition-colors ${stepChipClass(
            stepValidatingState
          )}`}
        >
          {stepValidatingState === 'done' ? (
            <CheckCircle2 className="w-3 h-3 text-[var(--fs-ok-text)] shrink-0" />
          ) : stepValidatingState === 'error' ? (
            <AlertCircle className="w-3 h-3 text-[var(--fs-err-text)] shrink-0" />
          ) : (
            <ShieldCheck
              className={`w-3 h-3 shrink-0 ${
                stepValidatingState === 'active' ? 'text-[var(--fs-warn-text)]' : ''
              }`}
            />
          )}
          <span>Validating</span>
        </div>

        <div
          className={`w-3 h-0.5 rounded ${
            stepValidatingState === 'done' ? 'bg-emerald-500/70' : 'bg-[var(--fs-border-strong)]'
          }`}
        />

        <div
          data-step="Uploading"
          data-state={stepUploadingState}
          className={`flex items-center justify-center gap-1 px-1.5 py-1 rounded border transition-colors ${stepChipClass(
            stepUploadingState
          )}`}
        >
          {stepUploadingState === 'done' ? (
            <CheckCircle2 className="w-3 h-3 text-[var(--fs-ok-text)] shrink-0" />
          ) : stepUploadingState === 'error' ? (
            <AlertCircle className="w-3 h-3 text-[var(--fs-err-text)] shrink-0" />
          ) : stepUploadingState === 'active' ? (
            <Loader2 className="w-3 h-3 animate-spin text-[var(--fs-accent-text)] shrink-0" />
          ) : (
            <Upload className="w-3 h-3 shrink-0" />
          )}
          <span>Uploading</span>
        </div>

        <div
          className={`w-3 h-0.5 rounded ${
            stepUploadingState === 'done' ? 'bg-emerald-500/70' : 'bg-[var(--fs-border-strong)]'
          }`}
        />

        <div
          data-step="Success"
          data-state={stepSuccessState}
          className={`flex items-center justify-center gap-1 px-1.5 py-1 rounded border transition-colors ${stepChipClass(
            stepSuccessState
          )}`}
        >
          <CheckCircle2
            className={`w-3 h-3 shrink-0 ${
              stepSuccessState === 'done' ? 'text-[var(--fs-ok-text)]' : ''
            }`}
          />
          <span>Success</span>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded border border-[var(--fs-err-border)] bg-[var(--fs-err-soft)] px-2 py-1 text-[11px] text-[var(--fs-err-text)] font-mono"
        >
          {error}
        </div>
      )}

      {logs.length > 0 && (
        <div className="max-h-20 overflow-y-auto rounded bg-[#080d16] border border-[var(--fs-border)] p-1.5 font-mono text-[10px] text-slate-300 space-y-0.5">
          {logs.slice(-6).map((ln, idx) => (
            <div key={idx}>{ln}</div>
          ))}
        </div>
      )}
    </div>
  );
};
