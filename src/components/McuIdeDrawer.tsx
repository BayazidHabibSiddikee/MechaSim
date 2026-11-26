import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Cpu,
  Download,
  FileCode2,
  Terminal,
  Upload,
  Wrench,
  X,
} from 'lucide-react';
import { CircuitComponent, ComponentSimState } from '../types/circuit';
import { MCU_BOARD_SPECS, isMcuBoardType } from '../engine/mcuEngine';
import {
  MCU_SKETCH_PRESETS,
  McuCompileResult,
  compileMcuFirmware,
} from '../engine/mcuFirmwareCompiler';

interface McuIdeDrawerProps {
  component: CircuitComponent | null;
  simState?: ComponentSimState;
  simRunning: boolean;
  onUploadFirmware: (
    compId: string,
    patch: Record<string, number | string | boolean>
  ) => void;
  onClose: () => void;
}

export const McuIdeDrawer: React.FC<McuIdeDrawerProps> = ({
  component,
  simState,
  simRunning,
  onUploadFirmware,
  onClose,
}) => {
  const boardType = component && isMcuBoardType(component.type) ? component.type : null;
  const spec = boardType ? MCU_BOARD_SPECS[boardType] : null;
  const presets = boardType ? MCU_SKETCH_PRESETS[boardType] : [];

  const savedCode = String(
    component?.properties.uploaded_firmware ?? spec?.defaultFirmware ?? ''
  );
  const savedFilename = String(
    component?.properties.firmware_filename ?? presets[0]?.filename ?? 'firmware.ino'
  );
  const savedRevision = Number(component?.properties.firmware_revision ?? 1);
  const mcuMode = String(component?.properties.mode ?? 'follow');

  const [draftCode, setDraftCode] = useState(savedCode);
  const [draftFilename, setDraftFilename] = useState(savedFilename);
  const [compileResult, setCompileResult] = useState<McuCompileResult | null>(null);
  const [uploadStatus, setUploadStatus] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const serialEndRef = useRef<HTMLDivElement>(null);

  // Sync draft when switching to a different MCU component or external firmware revision change
  useEffect(() => {
    if (!component || !boardType) return;
    setDraftCode(String(component.properties.uploaded_firmware ?? spec?.defaultFirmware ?? ''));
    setDraftFilename(
      String(component.properties.firmware_filename ?? presets[0]?.filename ?? 'firmware.ino')
    );
    setCompileResult(
      compileMcuFirmware(
        String(component.properties.uploaded_firmware ?? spec?.defaultFirmware ?? ''),
        boardType
      )
    );
    setUploadStatus(null);
    setDirty(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [component?.id, savedRevision]);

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

  const serialLines = useMemo(() => {
    return simState?.mcuConsole ?? simState?.mcuMemory?.consoleLines ?? [];
  }, [simState]);

  useEffect(() => {
    serialEndRef.current?.scrollIntoView({ block: 'nearest' });
  }, [serialLines.length]);

  const lineCount = useMemo(() => draftCode.split(/\r?\n/).length, [draftCode]);

  if (!component || !boardType || !spec) return null;

  const handleVerify = () => {
    const res = compileMcuFirmware(draftCode, boardType);
    setCompileResult(res);
    setUploadStatus(res.ok ? 'Compile succeeded — ready to flash to MCU.' : null);
  };

  const handleCompileAndUpload = () => {
    const res = compileMcuFirmware(draftCode, boardType);
    setCompileResult(res);
    if (!res.ok) {
      setUploadStatus(null);
      return;
    }
    const nextRev = savedRevision + 1;
    onUploadFirmware(component.id, {
      uploaded_firmware: draftCode,
      firmware_filename: draftFilename || 'sketch.ino',
      firmware_revision: nextRev,
      mode: 'firmware',
    });
    setDirty(false);
    setUploadStatus(
      `Flashed rev #${nextRev} (${res.programBytes} B Flash · ${res.sramBytes} B SRAM) to ${spec.modelName}`
    );
  };

  const handleSelectPreset = (presetId: string) => {
    const found = presets.find((p) => p.id === presetId);
    if (!found) return;
    setDraftCode(found.code);
    setDraftFilename(found.filename);
    setDirty(true);
    setUploadStatus(null);
    setCompileResult(compileMcuFirmware(found.code, boardType));
  };

  const handleUploadFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    setDraftCode(text);
    setDraftFilename(file.name);
    setDirty(true);
    setUploadStatus(null);
    setCompileResult(compileMcuFirmware(text, boardType));
    e.target.value = '';
  };

  const handleDownloadSketch = () => {
    const blob = new Blob([draftCode], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = draftFilename.endsWith('.ino') || draftFilename.endsWith('.c') || draftFilename.endsWith('.cpp')
      ? draftFilename
      : `${draftFilename || 'sketch'}.ino`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const flashPct = compileResult
    ? Math.min(100, Math.round((compileResult.programBytes / compileResult.maxFlashBytes) * 1000) / 10)
    : 0;
  const sramPct = compileResult
    ? Math.min(100, Math.round((compileResult.sramBytes / compileResult.maxSramBytes) * 1000) / 10)
    : 0;

  return (
    <div
      role="dialog"
      aria-label="Microcontroller Firmware IDE and Uploader"
      className="fixed inset-0 z-50 flex items-center justify-end bg-black/55 backdrop-blur-[1px]"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-[640px] h-full bg-[var(--fs-surface-muted)] border-l border-[var(--fs-border-strong)] shadow-2xl flex flex-col text-[var(--fs-text-1)]">
        {/* Header */}
        <div className="h-12 px-4 border-b border-[var(--fs-border)] flex items-center justify-between shrink-0 bg-[var(--fs-surface)]">
          <div className="flex items-center gap-2.5 min-w-0">
            <Cpu className="w-4 h-4 text-[var(--fs-accent-text)] shrink-0" />
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-[var(--fs-text-1)] truncate">
                {spec.modelName} — {component.name}
              </h2>
              <div className="text-[10px] font-mono text-[var(--fs-text-3)] truncate">
                {spec.architecture} · {spec.clockMhz} MHz · {spec.logicVoltage}V GPIO · {draftFilename} (rev #{savedRevision})
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <span className="text-[11px] font-mono tabular-nums text-[var(--fs-text-3)]">
              <span className={simRunning ? 'text-[var(--fs-ok-text)] font-semibold' : 'text-[var(--fs-text-3)]'}>
                {simRunning ? 'RUN' : 'HALT'}
              </span>
              {' · '}
              <span className={mcuMode === 'firmware' ? 'text-cyan-400 font-semibold' : 'text-amber-400'}>
                {mcuMode === 'firmware' ? 'C++ FW' : mcuMode.toUpperCase()}
              </span>
            </span>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Microcontroller IDE"
              className="p-1.5 rounded text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated)] transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Sketch Actions Toolbar */}
        <div className="px-4 py-2 border-b border-[var(--fs-border)] bg-[var(--fs-surface-alt)] flex flex-wrap items-center gap-2 shrink-0">
          <div className="flex items-center gap-1.5 flex-1 min-w-[180px]">
            <FileCode2 className="w-3.5 h-3.5 text-[var(--fs-text-3)] shrink-0" />
            <select
              aria-label="Load MCU Sketch Preset"
              value=""
              onChange={(e) => {
                if (e.target.value) handleSelectPreset(e.target.value);
              }}
              className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1 text-xs text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)] cursor-pointer"
            >
              <option value="" disabled>
                Load Sketch Preset ({presets.length})...
              </option>
              {presets.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </select>
          </div>

          <input
            ref={fileInputRef}
            type="file"
            accept=".ino,.c,.cpp,.txt"
            onChange={(e) => void handleUploadFile(e)}
            className="hidden"
          />

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            title="Import .ino, .c, or .cpp file from disk"
            className="flex items-center gap-1 px-2.5 py-1 rounded border border-[var(--fs-border-strong)] bg-[var(--fs-elevated)] hover:bg-[var(--fs-elevated-hover)] text-[11px] font-medium text-[var(--fs-text-1)] cursor-pointer"
          >
            <Upload className="w-3 h-3" />
            <span>Load File</span>
          </button>

          <button
            type="button"
            onClick={handleDownloadSketch}
            title="Download sketch (.ino)"
            className="flex items-center gap-1 px-2 py-1 rounded border border-[var(--fs-border-strong)] bg-[var(--fs-elevated)] hover:bg-[var(--fs-elevated-hover)] text-[11px] font-medium text-[var(--fs-text-2)] cursor-pointer"
          >
            <Download className="w-3 h-3" />
            <span>.ino</span>
          </button>

          <button
            type="button"
            onClick={handleVerify}
            className="flex items-center gap-1 px-2.5 py-1 rounded border border-[var(--fs-border-strong)] bg-[var(--fs-elevated)] hover:bg-[var(--fs-elevated-hover)] text-[11px] font-semibold text-[var(--fs-text-1)] cursor-pointer"
          >
            <Wrench className="w-3 h-3" />
            <span>Verify</span>
          </button>

          <button
            type="button"
            onClick={handleCompileAndUpload}
            className="flex items-center gap-1.5 px-3 py-1 rounded bg-[var(--fs-accent)] hover:bg-[var(--fs-accent-hover)] text-white text-[11px] font-semibold transition-colors cursor-pointer"
          >
            <Cpu className="w-3.5 h-3.5" />
            <span>{dirty ? 'Compile & Flash*' : 'Compile & Upload'}</span>
          </button>
        </div>

        {/* Code Editor Body */}
        <div className="flex-1 min-h-[210px] flex flex-col p-3 gap-2 overflow-hidden">
          <div className="flex items-center justify-between text-[11px] text-[var(--fs-text-3)] shrink-0">
            <span className="font-mono">
              Arduino C / C++ ({spec.inputPins.join(', ')} IN · {spec.outputPins.join(', ')} OUT)
            </span>
            <span className="font-mono tabular-nums">{lineCount} lines</span>
          </div>

          <textarea
            aria-label="MCU C++ Firmware Code Editor"
            value={draftCode}
            onChange={(e) => {
              setDraftCode(e.target.value);
              setDirty(true);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Tab') {
                e.preventDefault();
                const el = e.currentTarget;
                const start = el.selectionStart;
                const end = el.selectionEnd;
                const next = `${draftCode.slice(0, start)}  ${draftCode.slice(end)}`;
                setDraftCode(next);
                setDirty(true);
                requestAnimationFrame(() => {
                  el.selectionStart = start + 2;
                  el.selectionEnd = start + 2;
                });
              }
            }}
            spellCheck={false}
            className="flex-1 w-full min-h-[160px] resize-none rounded border border-[var(--fs-border-strong)] bg-[#0b111b] text-slate-100 font-mono text-xs leading-relaxed p-3 focus:outline-none focus:border-[var(--fs-accent)]"
          />

          {/* Compiler Output / Flash & SRAM Telemetry */}
          {compileResult && (
            <div
              className={`rounded border px-3 py-2 text-[11px] font-mono shrink-0 ${
                compileResult.ok
                  ? 'bg-emerald-500/10 border-emerald-500/40 text-[var(--fs-ok-text)]'
                  : 'bg-rose-500/10 border-rose-500/45 text-[var(--fs-err-text)]'
              }`}
            >
              {compileResult.ok ? (
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-1.5 font-semibold">
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                      <span>
                        {uploadStatus ?? 'Build verified — ready to upload'}
                      </span>
                    </span>
                    <span className="tabular-nums text-[10px]">
                      Flash {compileResult.programBytes}/{compileResult.maxFlashBytes} B ({flashPct}%) · SRAM {compileResult.sramBytes}/{compileResult.maxSramBytes} B ({sramPct}%)
                    </span>
                  </div>
                </div>
              ) : (
                <div className="space-y-1 max-h-20 overflow-y-auto">
                  {compileResult.errors.map((err, idx) => (
                    <div key={idx} className="flex items-start gap-1.5">
                      <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                      <span>
                        Line {err.line}: {err.message}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {mcuMode !== 'firmware' && (
            <div className="rounded border border-amber-500/40 bg-amber-500/10 px-3 py-1.5 text-[11px] text-amber-300 shrink-0">
              Board is currently in <span className="font-mono font-semibold">{mcuMode}</span> mode. Click{' '}
              <span className="font-semibold">Compile &amp; Upload</span> to switch this MCU to your C++ firmware.
            </div>
          )}
        </div>

        {/* Live GPIO Telemetry & Serial Monitor */}
        <div className="border-t border-[var(--fs-border)] bg-[var(--fs-surface-alt)] px-4 py-3 space-y-2.5 shrink-0">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <div className="text-[10px] uppercase tracking-wider font-semibold text-[var(--fs-text-3)] mb-1">
                Inputs (HIGH &ge; {spec.logicHighThresholdV}V)
              </div>
              <div className="grid grid-cols-2 gap-1">
                {spec.inputPins.map((pin) => {
                  const high = Boolean(simState?.plcInputs?.[pin]);
                  return (
                    <div
                      key={pin}
                      className={`flex items-center justify-between px-1.5 py-0.5 rounded border text-[10px] font-mono tabular-nums ${
                        high
                          ? 'bg-emerald-500/15 border-emerald-500/50 text-[var(--fs-ok-text)] font-semibold'
                          : 'bg-[var(--fs-input)] border-[var(--fs-border)] text-[var(--fs-text-4)]'
                      }`}
                    >
                      <span>{pin}</span>
                      <span>{high ? 'HIGH' : 'LOW'}</span>
                    </div>
                  );
                })}
              </div>
            </div>

            <div>
              <div className="text-[10px] uppercase tracking-wider font-semibold text-[var(--fs-text-3)] mb-1">
                Outputs ({spec.logicVoltage}V GPIO / PWM)
              </div>
              <div className="grid grid-cols-2 gap-1">
                {spec.outputPins.map((pin) => {
                  const analogV = simState?.mcuAnalogOutputs?.[pin];
                  const high = Boolean(simState?.plcOutputs?.[pin]);
                  const active = high || (analogV !== undefined && analogV > 0.05);
                  const valText =
                    analogV !== undefined
                      ? `${analogV.toFixed(1)}V`
                      : high
                        ? `${spec.logicVoltage}V`
                        : '0V';
                  return (
                    <div
                      key={pin}
                      className={`flex items-center justify-between px-1.5 py-0.5 rounded border text-[10px] font-mono tabular-nums ${
                        active
                          ? 'bg-amber-500/15 border-amber-500/50 text-[var(--fs-warn-text)] font-semibold'
                          : 'bg-[var(--fs-input)] border-[var(--fs-border)] text-[var(--fs-text-4)]'
                      }`}
                    >
                      <span>{pin}</span>
                      <span>{valText}</span>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Serial Monitor */}
          <div>
            <div className="flex items-center justify-between mb-1">
              <span className="flex items-center gap-1.5 text-[10px] uppercase tracking-wider font-semibold text-[var(--fs-text-3)]">
                <Terminal className="w-3 h-3 text-emerald-400" />
                Serial Monitor (115200 baud)
              </span>
              <span className="text-[10px] font-mono tabular-nums text-[var(--fs-text-4)]">
                {serialLines.length} lines
              </span>
            </div>
            <div className="h-24 overflow-y-auto rounded border border-[var(--fs-border-strong)] bg-[#080d15] px-2.5 py-1.5 font-mono text-[11px] text-emerald-300/95 space-y-0.5">
              {serialLines.length === 0 ? (
                <div className="text-slate-500">
                  No Serial output yet. Call Serial.println(...) in your sketch and run the simulation.
                </div>
              ) : (
                serialLines.map((ln, idx) => (
                  <div key={idx} className="whitespace-pre-wrap break-words leading-snug">
                    {ln}
                  </div>
                ))
              )}
              <div ref={serialEndRef} />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
