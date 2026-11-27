import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Cpu,
  Download,
  FileCode2,
  Pause,
  Play,
  StepForward,
  Terminal,
  Upload,
  Wrench,
  X,
  Zap,
} from 'lucide-react';
import { CircuitComponent, ComponentSimState } from '../types/circuit';
import { MCU_BOARD_SPECS, isMcuBoardType } from '../engine/mcuEngine';
import {
  MCU_SKETCH_PRESETS,
  McuCompileResult,
  compileMcuFirmware,
} from '../engine/mcuFirmwareCompiler';
import { McuPatchMode, buildProgramDisassembly } from '../engine/mcuCycleSimulator';

interface McuIdeDrawerProps {
  component: CircuitComponent | null;
  simState?: ComponentSimState;
  simRunning: boolean;
  workerActive?: boolean;
  onUploadFirmware: (
    compId: string,
    patch: Record<string, number | string | boolean>,
    patchMode?: McuPatchMode
  ) => void;
  onStepInstruction?: (compId: string) => void;
  onToggleHalt?: (compId: string, halted: boolean) => void;
  onClose: () => void;
}

export const McuIdeDrawer: React.FC<McuIdeDrawerProps> = ({
  component,
  simState,
  simRunning,
  workerActive = false,
  onUploadFirmware,
  onStepInstruction,
  onToggleHalt,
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
  const cpuHalted = Boolean(simState?.mcuMemory?.halted ?? component?.properties.cpu_halted);

  const [draftCode, setDraftCode] = useState(savedCode);
  const [draftFilename, setDraftFilename] = useState(savedFilename);
  const [compileResult, setCompileResult] = useState<McuCompileResult | null>(null);
  const [uploadStatus, setUploadStatus] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const [monitorTab, setMonitorTab] = useState<'serial' | 'cycles'>('serial');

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

  const handleCompileAndUpload = (patchMode: McuPatchMode = 'reboot') => {
    const res = compileMcuFirmware(draftCode, boardType);
    setCompileResult(res);
    if (!res.ok) {
      setUploadStatus(null);
      return;
    }
    const nextRev = savedRevision + 1;
    onUploadFirmware(
      component.id,
      {
        uploaded_firmware: draftCode,
        firmware_filename: draftFilename || 'sketch.ino',
        firmware_revision: nextRev,
        patch_mode: patchMode,
        mode: 'firmware',
      },
      patchMode
    );
    setDirty(false);
    setUploadStatus(
      patchMode === 'hot'
        ? `Hot-patched rev #${nextRev} live (${res.programBytes} B Flash · SRAM preserved)`
        : `Flashed rev #${nextRev} (${res.programBytes} B Flash · ${res.sramBytes} B SRAM) to ${spec.modelName}`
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
            onClick={() => handleCompileAndUpload('hot')}
            title="Apply compiled firmware patch live without resetting MCU SRAM or rebooting"
            className="flex items-center gap-1 px-2.5 py-1 rounded border border-cyan-500/45 bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-200 text-[11px] font-semibold transition-colors cursor-pointer"
          >
            <Zap className="w-3 h-3" />
            <span>Hot-Patch Live</span>
          </button>

          <button
            type="button"
            onClick={() => handleCompileAndUpload('reboot')}
            className="flex items-center gap-1.5 px-3 py-1 rounded bg-[var(--fs-accent)] hover:bg-[var(--fs-accent-hover)] text-white text-[11px] font-semibold transition-colors cursor-pointer"
          >
            <Cpu className="w-3.5 h-3.5" />
            <span>{dirty ? 'Compile & Flash*' : 'Compile & Upload'}</span>
          </button>
        </div>

        {/* Instruction-Cycle Simulator Bar */}
        <div className="px-4 py-1.5 border-b border-[var(--fs-border)] bg-[#0f1623] flex flex-wrap items-center justify-between gap-2 text-[10px] font-mono shrink-0">
          <div className="flex items-center gap-3 tabular-nums flex-wrap">
            <span className="text-[var(--fs-text-3)]">
              CORE{' '}
              <span
                className={
                  simState?.mcuMemory?.phase === 'HALTED'
                    ? 'text-amber-300 font-semibold'
                    : simState?.mcuMemory?.phase === 'FAULT'
                      ? 'text-rose-400 font-semibold'
                      : simState?.mcuMemory?.phase === 'DELAY_WAIT'
                        ? 'text-sky-300 font-semibold'
                        : simState?.energized
                          ? 'text-emerald-300 font-semibold'
                          : 'text-[var(--fs-text-4)]'
                }
              >
                {simState?.mcuMemory?.phase ?? (simRunning ? 'READY' : 'IDLE')}
              </span>
            </span>
            <span className="text-[var(--fs-text-3)]">
              PC{' '}
              <span className="text-slate-200">
                {simState?.mcuMemory?.segment ?? 'SETUP'}[{simState?.mcuMemory?.pc ?? 0}]
              </span>
            </span>
            <span className="text-[var(--fs-text-3)]">
              CYC <span className="text-cyan-300">{simState?.mcuMemory?.cycleCount ?? 0}</span>
            </span>
            <span className="text-[var(--fs-text-3)]">
              INS <span className="text-slate-200">{simState?.mcuMemory?.instructionCount ?? 0}</span>
            </span>
            <span className="text-[var(--fs-text-4)]">
              {workerActive ? 'Parallel Worker' : 'Sync Co-Sim'}
            </span>
          </div>

          <div className="flex items-center gap-1.5">
            {onToggleHalt && (
              <button
                type="button"
                onClick={() => onToggleHalt(component.id, !cpuHalted)}
                className="flex items-center gap-1 px-2 py-0.5 rounded border border-[var(--fs-border-strong)] bg-[var(--fs-elevated)] hover:bg-[var(--fs-elevated-hover)] text-[var(--fs-text-1)] cursor-pointer"
                title={cpuHalted ? 'Resume MCU instruction execution' : 'Halt MCU instruction core'}
              >
                {cpuHalted ? <Play className="w-2.5 h-2.5 text-emerald-400" /> : <Pause className="w-2.5 h-2.5 text-amber-400" />}
                <span>{cpuHalted ? 'Resume' : 'Halt'}</span>
              </button>
            )}
            {onStepInstruction && (
              <button
                type="button"
                onClick={() => onStepInstruction(component.id)}
                className="flex items-center gap-1 px-2 py-0.5 rounded border border-[var(--fs-border-strong)] bg-[var(--fs-elevated)] hover:bg-[var(--fs-elevated-hover)] text-[var(--fs-text-1)] cursor-pointer"
                title="Execute 1 instruction cycle (Fetch -> Decode -> Execute)"
              >
                <StepForward className="w-2.5 h-2.5 text-cyan-400" />
                <span>Step Instr</span>
              </button>
            )}
          </div>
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

          {/* Serial Monitor / Cycle Trace Switcher */}
          <div>
            <div className="flex items-center justify-between mb-1">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setMonitorTab('serial')}
                  className={`flex items-center gap-1 px-2 py-0.5 rounded text-[10px] uppercase tracking-wider font-semibold cursor-pointer ${
                    monitorTab === 'serial'
                      ? 'bg-[var(--fs-elevated)] text-emerald-300 border border-[var(--fs-border-strong)]'
                      : 'text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)]'
                  }`}
                >
                  <Terminal className="w-3 h-3 text-emerald-400" />
                  <span>Serial ({serialLines.length})</span>
                </button>
                <button
                  type="button"
                  onClick={() => setMonitorTab('cycles')}
                  className={`flex items-center gap-1 px-2 py-0.5 rounded text-[10px] uppercase tracking-wider font-semibold cursor-pointer ${
                    monitorTab === 'cycles'
                      ? 'bg-[var(--fs-elevated)] text-cyan-300 border border-[var(--fs-border-strong)]'
                      : 'text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)]'
                  }`}
                >
                  <Cpu className="w-3 h-3 text-cyan-400" />
                  <span>Cycle Trace &amp; Vars</span>
                </button>
              </div>
              <span className="text-[10px] font-mono tabular-nums text-[var(--fs-text-4)] truncate max-w-[240px]">
                {simState?.mcuMemory?.lastInstrText ?? 'Ready'}
              </span>
            </div>

            {monitorTab === 'serial' ? (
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
            ) : (
              (() => {
                const disasm =
                  simState?.mcuDisassembly ??
                  (compileResult?.program ? buildProgramDisassembly(compileResult.program) : []);
                const activePc = simState?.mcuMemory?.pc ?? 0;
                const activeSeg = simState?.mcuMemory?.segment ?? 'SETUP';
                const vars = Object.entries(simState?.mcuMemory?.vars ?? {});
                return (
                  <div className="h-24 grid grid-cols-3 gap-2">
                    <div className="col-span-2 overflow-y-auto rounded border border-[var(--fs-border-strong)] bg-[#080d15] px-2 py-1 font-mono text-[10px] space-y-0.5">
                      {disasm.length === 0 ? (
                        <div className="text-slate-500">Compile firmware to inspect IR instructions.</div>
                      ) : (
                        disasm.map((row, i) => {
                          const isCurrent = row.segment === activeSeg && row.index === activePc;
                          return (
                            <div
                              key={`${row.segment}_${row.index}_${i}`}
                              className={`flex items-center justify-between gap-2 px-1 rounded ${
                                isCurrent ? 'bg-cyan-500/20 text-cyan-200 font-semibold' : 'text-slate-300'
                              }`}
                            >
                              <span className="truncate">
                                {row.segment[0]}[{String(row.index).padStart(2, '0')}] {row.text}
                              </span>
                              <span className="text-slate-500 shrink-0">{row.cycles}c</span>
                            </div>
                          );
                        })
                      )}
                    </div>
                    <div className="overflow-y-auto rounded border border-[var(--fs-border-strong)] bg-[#080d15] px-2 py-1 font-mono text-[10px] space-y-0.5">
                      <div className="text-slate-400 uppercase text-[9px] pb-0.5 border-b border-slate-800">
                        SRAM Vars
                      </div>
                      {vars.length === 0 ? (
                        <div className="text-slate-600">No vars</div>
                      ) : (
                        vars.map(([k, v]) => (
                          <div key={k} className="flex items-center justify-between gap-1 text-slate-200">
                            <span className="truncate text-slate-400">{k}</span>
                            <span className="truncate text-amber-300">{String(v)}</span>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                );
              })()
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
