import React, { useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Cpu,
  Info,
  Loader2,
  ShieldCheck,
  Terminal,
  Upload,
  X,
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
  onDismiss?: () => void;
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

type StepState = 'pending' | 'active' | 'done' | 'error';

interface UploadExplanation {
  summary: string;
  nextStep?: string;
}

export function buildUploadExplanation(params: {
  phase: UploadProgressPhase;
  normStage: string;
  targetName: string;
  targetChip: string;
  error: string | null;
  logs: string[];
  artifactLabel?: string;
}): UploadExplanation {
  const { phase, normStage, targetName, targetChip, error, logs, artifactLabel } = params;
  const joinedLogs = logs.join(' ').toLowerCase();
  const isSimFlash =
    joinedLogs.includes('simulator') ||
    joinedLogs.includes('hot-patch') ||
    joinedLogs.includes('[sim]');

  if (phase === 'Validating') {
    return {
      summary: `Checking firmware format, memory layout, and target compatibility for ${targetName} (${targetChip}) before flashing.`,
    };
  }

  if (phase === 'Uploading') {
    if (normStage === 'OPEN' || normStage === 'RESET' || normStage === 'SYNC') {
      return {
        summary: `Opening the serial link and pulsing reset lines to enter ${targetChip} bootloader sync mode.`,
      };
    }
    if (normStage === 'ID' || normStage === 'SIGNATURE' || normStage === 'ATTACH') {
      return {
        summary: `Handshaking with the ${targetChip} bootloader and confirming chip signature.`,
      };
    }
    if (normStage === 'ERASE') {
      return {
        summary: `Erasing existing flash sectors on ${targetName} to make room for the new image.`,
      };
    }
    if (normStage === 'VERIFY') {
      return {
        summary: `Reading back flash checksums to verify every byte written to ${targetName}.`,
      };
    }
    return {
      summary: isSimFlash
        ? `Compiling and loading firmware instructions into the simulated ${targetName} core.`
        : `Streaming compiled firmware blocks to ${targetName} flash memory.`,
    };
  }

  if (phase === 'Success') {
    const artifactText = artifactLabel ? ` (${artifactLabel})` : '';
    if (isSimFlash) {
      return {
        summary: `Your sketch compiled cleanly and was loaded into the simulated ${targetName}${artifactText}.`,
        nextStep:
          'Press Run (F5) in the top bar or open Serial Monitor below to watch live pin states and UART output.',
      };
    }
    return {
      summary: `Firmware${artifactText} was verified and written cleanly to ${targetName}. The microcontroller has rebooted into your new code.`,
      nextStep: 'Open Serial Monitor to inspect live UART output from your board.',
    };
  }

  if (phase === 'Error') {
    const errLower = (error ?? '').toLowerCase();

    if (normStage === 'ARCH_MISMATCH' || errLower.includes('mismatch')) {
      return {
        summary: `Upload was blocked because this firmware image targets a different chip architecture than ${targetName} (${targetChip}).`,
        nextStep:
          'Select the matching board in the top bar, or enable "Allow anyway" in the warning banner if you intend to override.',
      };
    }

    if (
      errLower.includes('web serial') ||
      errLower.includes('iframe') ||
      errLower.includes('permissions policy') ||
      errLower.includes('not supported') ||
      errLower.includes('navigator.serial')
    ) {
      return {
        summary:
          'Direct USB flashing was blocked because Web Serial is unavailable in this browser or embedded frame.',
        nextStep:
          'Click "Run in Sim" to test your code here immediately, or open Tools → Export Compiled Binary (.hex/.bin) to flash from desktop Chrome/Edge.',
      };
    }

    if (
      errLower.includes('no port') ||
      errLower.includes('cancel') ||
      errLower.includes('aborted') ||
      errLower.includes('notfounderror') ||
      errLower.includes('no usb')
    ) {
      return {
        summary: 'No USB board was selected, so the upload stopped before opening a serial connection.',
        nextStep:
          'Connect your microcontroller via USB, click "Select Port" in the toolbar, pick your device, and try Upload again.',
      };
    }

    if (errLower.includes('compiler') || errLower.includes('fix sketch')) {
      return {
        summary: 'Your C++ sketch has build errors, so a flashable binary could not be created.',
        nextStep: 'Review the red error lines below the editor, fix the syntax issue, and click Verify.',
      };
    }

    if (errLower.includes('rp2040') || errLower.includes('uf2') || errLower.includes('bootsel')) {
      return {
        summary: 'RP2040 boards flash as a USB Mass Storage drive rather than over a serial bootloader.',
        nextStep:
          'Hold the BOOTSEL button while plugging in USB, then drag the downloaded .uf2 file onto the RPI-RP2 drive.',
      };
    }

    if (
      errLower.includes('failed to open') ||
      errLower.includes('already open') ||
      errLower.includes('sync') ||
      errLower.includes('timeout') ||
      errLower.includes('bootloader') ||
      errLower.includes('busy')
    ) {
      return {
        summary: `Could not establish a bootloader link with ${targetName} — the port may be busy in another app or the chip did not enter flash mode.`,
        nextStep:
          'Close other serial monitors (like Arduino IDE), hold BOOT while clicking Upload on ESP32 boards, and retry.',
      };
    }

    if (errLower.includes('binary') || errLower.includes('.hex') || errLower.includes('.bin')) {
      return {
        summary: 'No compiled binary file is loaded yet for the Flash Binary tab.',
        nextStep: 'Click "Browse File..." to choose a .hex, .bin, .uf2, or .elf image, then click Upload.',
      };
    }

    return {
      summary: `Flashing stopped unexpectedly while communicating with ${targetName}.`,
      nextStep: 'Check the error detail below and inspect the flash log for the exact bootloader response.',
    };
  }

  return {
    summary: `Target ${targetName} (${targetChip}) is ready for verification or firmware upload.`,
  };
}

function parseLogLine(line: string): { tag: string | null; body: string } {
  const match = /^\[([A-Z0-9_ -]+)\]\s*(.*)$/.exec(line.trim());
  if (!match) return { tag: null, body: line };
  return { tag: match[1], body: match[2] };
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
  onDismiss,
}) => {
  const phase = resolveUploadProgressPhase(stage, active, error);
  const normStage = stage.trim().toUpperCase();
  const clampedPct = Math.round(Math.min(100, Math.max(0, progressPct)));

  const [logsExpandedOverride, setLogsExpandedOverride] = useState<boolean | null>(null);
  const [copiedLogs, setCopiedLogs] = useState(false);

  const logsOpen =
    logsExpandedOverride !== null ? logsExpandedOverride : active || phase === 'Error';

  const explanation = buildUploadExplanation({
    phase,
    normStage,
    targetName,
    targetChip,
    error,
    logs,
    artifactLabel,
  });

  const failedDuringValidation = phase === 'Error' && normStage === 'ARCH_MISMATCH';
  const failedDuringUpload = phase === 'Error' && !failedDuringValidation;

  const stepValidatingState: StepState =
    phase === 'Validating'
      ? 'active'
      : phase === 'Uploading' || phase === 'Success' || failedDuringUpload
        ? 'done'
        : failedDuringValidation
          ? 'error'
          : 'pending';

  const stepUploadingState: StepState =
    phase === 'Uploading'
      ? 'active'
      : phase === 'Success'
        ? 'done'
        : failedDuringUpload
          ? 'error'
          : 'pending';

  const stepSuccessState: StepState = phase === 'Success' ? 'done' : 'pending';

  const cardAccentClass =
    phase === 'Error'
      ? 'border-rose-500/40 border-l-[3px] border-l-rose-500'
      : phase === 'Success'
        ? 'border-emerald-500/40 border-l-[3px] border-l-emerald-500'
        : phase === 'Validating'
          ? 'border-amber-500/40 border-l-[3px] border-l-amber-500'
          : phase === 'Uploading'
            ? 'border-sky-500/45 border-l-[3px] border-l-sky-500'
            : 'border-[var(--fs-border-strong)] border-l-[3px] border-l-[var(--fs-border-strong)]';

  const iconWellClass =
    phase === 'Error'
      ? 'bg-rose-500/12 text-[var(--fs-err-text)] ring-1 ring-rose-500/30'
      : phase === 'Success'
        ? 'bg-emerald-500/12 text-[var(--fs-ok-text)] ring-1 ring-emerald-500/30'
        : phase === 'Validating'
          ? 'bg-amber-500/12 text-[var(--fs-warn-text)] ring-1 ring-amber-500/30'
          : phase === 'Uploading'
            ? 'bg-sky-500/12 text-[var(--fs-accent-text)] ring-1 ring-sky-500/30'
            : 'bg-[var(--fs-elevated)] text-[var(--fs-text-3)] ring-1 ring-[var(--fs-border)]';

  const explanationBoxClass =
    phase === 'Error'
      ? 'border-rose-500/30 bg-rose-500/[0.07]'
      : phase === 'Success'
        ? 'border-emerald-500/25 bg-emerald-500/[0.06]'
        : phase === 'Validating'
          ? 'border-amber-500/25 bg-amber-500/[0.06]'
          : phase === 'Uploading'
            ? 'border-sky-500/25 bg-sky-500/[0.06]'
            : 'border-[var(--fs-border)] bg-[var(--fs-surface-alt)]';

  const barFillClass =
    phase === 'Error'
      ? 'bg-rose-500'
      : phase === 'Success'
        ? 'bg-emerald-500'
        : phase === 'Validating'
          ? 'bg-amber-500'
          : phase === 'Uploading'
            ? 'bg-sky-500'
            : 'bg-[var(--fs-border-strong)]';

  const pctTextClass =
    phase === 'Success'
      ? 'text-[var(--fs-ok-text)]'
      : phase === 'Error'
        ? 'text-[var(--fs-err-text)]'
        : phase === 'Uploading'
          ? 'text-[var(--fs-accent-text)]'
          : phase === 'Validating'
            ? 'text-[var(--fs-warn-text)]'
            : 'text-[var(--fs-text-3)]';

  const headline =
    phase === 'Validating'
      ? `Checking image for ${targetName}`
      : phase === 'Uploading'
        ? `Flashing ${targetName}`
        : phase === 'Success'
          ? `Uploaded to ${targetName}`
          : phase === 'Error'
            ? failedDuringValidation
              ? `Validation failed for ${targetName}`
              : `Upload failed on ${targetName}`
            : `Ready to flash ${targetName}`;

  const stepNodeClass = (state: StepState, isValidatingStep = false) => {
    switch (state) {
      case 'done':
        return 'text-[var(--fs-ok-text)] font-medium';
      case 'active':
        return isValidatingStep
          ? 'text-[var(--fs-warn-text)] font-semibold'
          : 'text-[var(--fs-accent-text)] font-semibold';
      case 'error':
        return 'text-[var(--fs-err-text)] font-semibold';
      default:
        return 'text-[var(--fs-text-4)]';
    }
  };

  const stepDotClass = (state: StepState, isValidatingStep = false) => {
    switch (state) {
      case 'done':
        return 'bg-emerald-500/15 text-[var(--fs-ok-text)] ring-1 ring-emerald-500/35';
      case 'active':
        return isValidatingStep
          ? 'bg-amber-500/15 text-[var(--fs-warn-text)] ring-1 ring-amber-500/40'
          : 'bg-sky-500/15 text-[var(--fs-accent-text)] ring-1 ring-sky-500/40';
      case 'error':
        return 'bg-rose-500/15 text-[var(--fs-err-text)] ring-1 ring-rose-500/40';
      default:
        return 'bg-[var(--fs-elevated)] text-[var(--fs-text-4)] ring-1 ring-[var(--fs-border)]';
    }
  };

  const handleCopyLogs = () => {
    if (logs.length === 0) return;
    void navigator.clipboard?.writeText(logs.join('\n'));
    setCopiedLogs(true);
    window.setTimeout(() => setCopiedLogs(false), 1500);
  };

  return (
    <div
      data-testid="firmware-upload-progress"
      data-upload-phase={phase}
      className={`rounded-lg border bg-[var(--fs-surface)] shadow-sm overflow-hidden transition-colors duration-200 ${cardAccentClass}`}
    >
      {/* Top Header Row: Status Icon + Title/Metadata on left, Percentage + Log Toggle + Dismiss on right */}
      <div className="px-3.5 py-2.5 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div
            className={`w-7 h-7 rounded-md flex items-center justify-center shrink-0 ${iconWellClass}`}
            aria-hidden="true"
          >
            {phase === 'Validating' && <ShieldCheck className="w-4 h-4" />}
            {phase === 'Uploading' && <Loader2 className="w-4 h-4 animate-spin" />}
            {phase === 'Success' && <CheckCircle2 className="w-4 h-4" />}
            {phase === 'Error' && <AlertCircle className="w-4 h-4" />}
            {phase === 'Idle' && <Cpu className="w-4 h-4" />}
          </div>

          <div className="min-w-0 flex flex-col">
            <div className="flex items-center gap-2 min-w-0">
              <span className="text-xs font-semibold text-[var(--fs-text-1)] truncate">
                {headline}
              </span>
              {phase === 'Uploading' && normStage && (
                <span className="text-[10px] font-mono text-[var(--fs-accent-text)] shrink-0">
                  {normStage}
                </span>
              )}
            </div>
            <div className="flex items-center gap-1.5 text-[11px] font-mono tabular-nums text-[var(--fs-text-3)] min-w-0">
              <span className="shrink-0">{phase}</span>
              <span className="text-[var(--fs-text-4)]" aria-hidden="true">·</span>
              <span className="truncate">{targetChip}</span>
              {artifactLabel && (
                <>
                  <span className="hidden sm:inline text-[var(--fs-text-4)]" aria-hidden="true">·</span>
                  <span className="hidden sm:inline truncate max-w-[180px] text-[var(--fs-text-2)]">
                    {artifactLabel}
                  </span>
                </>
              )}
            </div>
          </div>
        </div>

        {/* Right Metrics & Actions */}
        <div className="flex items-center gap-2.5 shrink-0">
          {logs.length > 0 && (
            <button
              type="button"
              onClick={() => setLogsExpandedOverride(!logsOpen)}
              aria-expanded={logsOpen}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-[var(--fs-border)] bg-[var(--fs-surface-alt)] hover:bg-[var(--fs-elevated)] text-[11px] font-mono text-[var(--fs-text-2)] transition-colors cursor-pointer whitespace-nowrap"
            >
              <Terminal className="w-3 h-3 text-[var(--fs-text-3)] shrink-0" />
              <span className="hidden sm:inline">Log</span>
              <span className="tabular-nums text-[var(--fs-text-3)]">({logs.length})</span>
              {logsOpen ? (
                <ChevronUp className="w-3 h-3 text-[var(--fs-text-3)]" />
              ) : (
                <ChevronDown className="w-3 h-3 text-[var(--fs-text-3)]" />
              )}
            </button>
          )}

          <span
            className={`text-sm font-mono font-bold tabular-nums tracking-tight min-w-[3ch] text-right ${pctTextClass}`}
          >
            {clampedPct}%
          </span>

          {onDismiss && !active && (
            <>
              <div className="h-4 w-px bg-[var(--fs-border)] shrink-0" aria-hidden="true" />
              <button
                type="button"
                onClick={onDismiss}
                aria-label="Dismiss upload status"
                title="Dismiss upload status"
                className="w-6 h-6 inline-flex items-center justify-center rounded-md text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated)] transition-colors cursor-pointer shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </>
          )}
        </div>
      </div>

      {/* Progress Track, Pipeline & Plain-English Explanation */}
      <div className="px-3.5 pb-3 space-y-2.5">
        <div
          role="progressbar"
          aria-label={`Firmware upload progress: ${phase}`}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={clampedPct}
          className="h-1.5 w-full rounded-full bg-[var(--fs-elevated)] overflow-hidden"
        >
          <div
            className={`h-full rounded-full transition-all duration-200 ease-out ${barFillClass}`}
            style={{ width: `${clampedPct}%` }}
          />
        </div>

        {/* Horizontal Step Pipeline: Validating -> Uploading -> Success */}
        <div className="flex items-center gap-2 text-[11px] font-mono">
          <div
            data-step="Validating"
            data-state={stepValidatingState}
            className={`inline-flex items-center gap-1.5 shrink-0 transition-colors ${stepNodeClass(
              stepValidatingState,
              true
            )}`}
          >
            <span
              className={`w-4 h-4 rounded-full inline-flex items-center justify-center shrink-0 ${stepDotClass(
                stepValidatingState,
                true
              )}`}
            >
              {stepValidatingState === 'done' ? (
                <Check className="w-2.5 h-2.5" />
              ) : stepValidatingState === 'error' ? (
                <AlertCircle className="w-2.5 h-2.5" />
              ) : (
                <ShieldCheck className="w-2.5 h-2.5" />
              )}
            </span>
            <span>Validating</span>
          </div>

          <div
            aria-hidden="true"
            className={`h-px flex-1 transition-colors ${
              stepValidatingState === 'done' ? 'bg-emerald-500/50' : 'bg-[var(--fs-border)]'
            }`}
          />

          <div
            data-step="Uploading"
            data-state={stepUploadingState}
            className={`inline-flex items-center gap-1.5 shrink-0 transition-colors ${stepNodeClass(
              stepUploadingState
            )}`}
          >
            <span
              className={`w-4 h-4 rounded-full inline-flex items-center justify-center shrink-0 ${stepDotClass(
                stepUploadingState
              )}`}
            >
              {stepUploadingState === 'done' ? (
                <Check className="w-2.5 h-2.5" />
              ) : stepUploadingState === 'error' ? (
                <AlertCircle className="w-2.5 h-2.5" />
              ) : stepUploadingState === 'active' ? (
                <Loader2 className="w-2.5 h-2.5 animate-spin" />
              ) : (
                <Upload className="w-2.5 h-2.5" />
              )}
            </span>
            <span>Uploading</span>
          </div>

          <div
            aria-hidden="true"
            className={`h-px flex-1 transition-colors ${
              stepUploadingState === 'done' ? 'bg-emerald-500/50' : 'bg-[var(--fs-border)]'
            }`}
          />

          <div
            data-step="Success"
            data-state={stepSuccessState}
            className={`inline-flex items-center gap-1.5 shrink-0 transition-colors ${stepNodeClass(
              stepSuccessState
            )}`}
          >
            <span
              className={`w-4 h-4 rounded-full inline-flex items-center justify-center shrink-0 ${stepDotClass(
                stepSuccessState
              )}`}
            >
              <Check className="w-2.5 h-2.5" />
            </span>
            <span>Success</span>
          </div>
        </div>

        {/* Clear Human Explanation of What Happened + Next Step */}
        <div
          data-testid="upload-status-explanation"
          role={phase === 'Error' ? 'alert' : 'status'}
          className={`rounded-md border px-3 py-2 text-xs leading-relaxed space-y-1 ${explanationBoxClass}`}
        >
          <div className="flex items-start gap-2">
            {phase === 'Error' ? (
              <AlertCircle className="w-3.5 h-3.5 text-[var(--fs-err-text)] shrink-0 mt-0.5" />
            ) : phase === 'Success' ? (
              <CheckCircle2 className="w-3.5 h-3.5 text-[var(--fs-ok-text)] shrink-0 mt-0.5" />
            ) : (
              <Info className="w-3.5 h-3.5 text-[var(--fs-accent-text)] shrink-0 mt-0.5" />
            )}
            <div className="min-w-0 space-y-0.5">
              <p className="text-[var(--fs-text-1)] font-medium">{explanation.summary}</p>
              {explanation.nextStep && (
                <p className="text-[11px] text-[var(--fs-text-3)]">{explanation.nextStep}</p>
              )}
            </div>
          </div>

          {error && (
            <div className="pt-1.5 mt-1 border-t border-rose-500/20 font-mono text-[11px] text-[var(--fs-err-text)] break-words">
              Detail: {error}
            </div>
          )}
        </div>
      </div>

      {/* Collapsible Monospace Flash Console Output */}
      {logs.length > 0 && logsOpen && (
        <div className="border-t border-[var(--fs-border)] bg-[#080d16]">
          <div className="px-3.5 py-1.5 border-b border-slate-800/80 flex items-center justify-between text-[10px] font-mono text-slate-400">
            <span>Flash Output</span>
            <button
              type="button"
              onClick={handleCopyLogs}
              className="inline-flex items-center gap-1 text-slate-400 hover:text-slate-200 transition-colors cursor-pointer"
            >
              {copiedLogs ? (
                <>
                  <Check className="w-3 h-3 text-emerald-400" />
                  <span className="text-emerald-400">Copied</span>
                </>
              ) : (
                <>
                  <Copy className="w-3 h-3" />
                  <span>Copy</span>
                </>
              )}
            </button>
          </div>
          <div className="max-h-24 overflow-y-auto px-3.5 py-2 font-mono text-[10.5px] leading-5 text-slate-300 space-y-0.5 tabular-nums">
            {logs.slice(-8).map((ln, idx) => {
              const parsed = parseLogLine(ln);
              return (
                <div key={idx} className="flex items-start gap-2">
                  {parsed.tag ? (
                    <>
                      <span
                        className={`shrink-0 font-semibold ${
                          parsed.tag === 'ERROR' || parsed.tag === 'ARCH_MISMATCH'
                            ? 'text-rose-400'
                            : parsed.tag === 'DONE' || parsed.tag === 'SUCCESS'
                              ? 'text-emerald-400'
                              : parsed.tag === 'VALIDATE'
                                ? 'text-amber-300'
                                : 'text-sky-400'
                        }`}
                      >
                        [{parsed.tag}]
                      </span>
                      <span className="text-slate-300 min-w-0 break-words">{parsed.body}</span>
                    </>
                  ) : (
                    <span className="min-w-0 break-words">{ln}</span>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
