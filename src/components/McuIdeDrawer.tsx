import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertCircle,
  Binary,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronDown,
  Copy,
  Cpu,
  Database,
  Download,
  FileCode2,
  FileText,
  FolderOpen,
  HardDrive,
  Indent,
  LineChart,
  Loader2,
  Maximize2,
  Minimize2,
  Music,
  Pause,
  Play,
  Plug,
  RefreshCw,
  StepForward,
  Terminal,
  Unplug,
  Upload,
  Usb,
  X,
  Zap,
} from 'lucide-react';
import { CircuitComponent, ComponentSimState } from '../types/circuit';
import { MCU_BOARD_SPECS, isMcuBoardType } from '../engine/mcuEngine';
import { MCU_SKETCH_PRESETS } from '../engine/mcuFirmwareCompiler';
import { McuPatchMode, buildProgramDisassembly } from '../engine/mcuCycleSimulator';
import {
  CompiledFirmwareArtifacts,
  compileFirmwareArtifacts,
  formatHexDump,
} from '../engine/firmwareArtifacts';
import {
  PhysicalSerialMonitorHandle,
  flashArtifactsOverWebSerial,
  isWebSerialAvailable,
  openPhysicalSerialMonitor,
  requestPhysicalSerialPort,
} from '../core/mcu/webSerialFlasher';
import { McuCodeEditor } from './McuCodeEditor';
import { FirmwareUploadProgress } from './FirmwareUploadProgress';
import { SerialMonitorTerminal } from './SerialMonitorTerminal';
import { CpuStateTracker, CpuStatusFlagsStrip } from './CpuStateTracker';
import { McuMemoryViewer } from './McuMemoryViewer';
import { McuPeripheralMonitorDrawer } from './McuPeripheralMonitorDrawer';
import { McuAudioMapperPanel } from './McuAudioMapperPanel';

type EditorTabId = 'source' | 'pins' | 'hex' | 'elf';
type WorkbenchBottomTab =
  | 'output'
  | 'serial'
  | 'plotter'
  | 'cpu'
  | 'memory'
  | 'cycles'
  | 'audio'
  | 'hardware';
type ActivityPanelId = 'examples' | 'files' | 'board';
type UploadTargetMode = 'sim' | 'usb';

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
  onClearSerial?: (compId: string) => void;
  onOpenHardwareLab?: (compId: string) => void;
  onClose: () => void;
}

const PLOT_COLORS = ['#38bdf8', '#34d399', '#fbbf24', '#f472b6'];

function downloadBlob(data: BlobPart, filename: string, mime = 'application/octet-stream') {
  const blob = new Blob([data], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function autoFormatArduinoSketch(code: string): string {
  const lines = code.split(/\r?\n/);
  const out: string[] = [];
  let indent = 0;
  for (const raw of lines) {
    const trimmed = raw.trim();
    if (!trimmed) {
      out.push('');
      continue;
    }
    const startsWithClose = trimmed.startsWith('}');
    const effectiveIndent = Math.max(0, startsWithClose ? indent - 1 : indent);
    out.push(`${'  '.repeat(effectiveIndent)}${trimmed}`);
    const opens = (trimmed.match(/\{/g) ?? []).length;
    const closes = (trimmed.match(/\}/g) ?? []).length;
    indent = Math.max(0, indent + opens - closes);
  }
  return out.join('\n');
}

function extractPlotValues(line: string): number[] {
  const stripped = line.replace(/^\[[^\]]+\]\s*/, '');
  const matches = stripped.match(/-?\d+(?:\.\d+)?/g);
  if (!matches || matches.length === 0) return [];
  return matches
    .map((m) => Number(m))
    .filter((n) => Number.isFinite(n))
    .slice(0, 4);
}

export const McuIdeDrawer: React.FC<McuIdeDrawerProps> = ({
  component,
  simState,
  simRunning,
  workerActive = false,
  onUploadFirmware,
  onStepInstruction,
  onToggleHalt,
  onClearSerial,
  onOpenHardwareLab,
  onClose,
}) => {
  const boardType = component && isMcuBoardType(component.type) ? component.type : null;
  const spec = boardType ? MCU_BOARD_SPECS[boardType] : null;
  const presets = boardType ? MCU_SKETCH_PRESETS[boardType] : [];

  const rawSavedCode = String(component?.properties.uploaded_firmware ?? '');
  const savedCode =
    rawSavedCode.trim().length > 0 ? rawSavedCode : String(spec?.defaultFirmware ?? '');
  const rawSavedFilename = String(component?.properties.firmware_filename ?? '').trim();
  const savedFilename =
    rawSavedFilename.length > 0 ? rawSavedFilename : String(presets[0]?.filename ?? 'sketch.ino');
  const savedRevision = Number(component?.properties.firmware_revision ?? 1);
  const mcuMode = String(component?.properties.mode ?? 'follow');
  const cpuHalted = Boolean(simState?.mcuMemory?.halted ?? component?.properties.cpu_halted);

  const [draftCode, setDraftCode] = useState(savedCode);
  const [draftFilename, setDraftFilename] = useState(savedFilename);
  const [dirty, setDirty] = useState(false);

  const [compactDrawer, setCompactDrawer] = useState(false);
  const [peripheralDrawerOpen, setPeripheralDrawerOpen] = useState(false);
  const [activityPanel, setActivityPanel] = useState<ActivityPanelId | null>('examples');
  const [activeEditorTab, setActiveEditorTab] = useState<EditorTabId>('source');
  const [bottomTab, setBottomTab] = useState<WorkbenchBottomTab>('output');
  const [terminalFloating, setTerminalFloating] = useState(false);
  const [terminalExpanded, setTerminalExpanded] = useState(false);
  const [exportMenuOpen, setExportMenuOpen] = useState(false);

  // Target & Upload state (Simulated MCU vs Physical USB Board)
  const [uploadTarget, setUploadTarget] = useState<UploadTargetMode>('sim');
  const [serialSource, setSerialSource] = useState<'sim' | 'usb'>('sim');
  const [targetBaud, setTargetBaud] = useState<number>(115200);
  const [usbSerialLines, setUsbSerialLines] = useState<string[]>([]);
  const [usbHandle, setUsbHandle] = useState<PhysicalSerialMonitorHandle | null>(null);
  const [usbStatus, setUsbStatus] = useState<string | null>(null);
  const [compilerOutputLines, setCompilerOutputLines] = useState<string[]>([]);
  const [flashingState, setFlashingState] = useState<{
    active: boolean;
    progressPct: number;
    stage: string;
    logs: string[];
    error: string | null;
    targetLabel?: string;
  }>({
    active: false,
    progressPct: 0,
    stage: 'IDLE',
    logs: [],
    error: null,
  });
  const [copiedCli, setCopiedCli] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const exportMenuRef = useRef<HTMLDivElement>(null);
  const usbHandleRef = useRef<PhysicalSerialMonitorHandle | null>(null);
  const simFlashTimersRef = useRef<number[]>([]);
  usbHandleRef.current = usbHandle;

  const clearSimFlashTimers = useCallback(() => {
    for (const tid of simFlashTimersRef.current) {
      window.clearTimeout(tid);
    }
    simFlashTimersRef.current = [];
  }, []);

  const compiledBundle = useMemo(() => {
    if (!boardType) return null;
    return compileFirmwareArtifacts(draftCode, boardType);
  }, [draftCode, boardType]);

  const compileResult = compiledBundle?.compileResult ?? null;
  const artifacts: CompiledFirmwareArtifacts | null = compiledBundle?.artifacts ?? null;

  // Sync draft when switching to a different MCU component or external firmware revision change
  useEffect(() => {
    if (!component || !boardType) return;
    setDraftCode(savedCode);
    setDraftFilename(savedFilename);
    setDirty(false);
    setActiveEditorTab('source');
    setFlashingState({
      active: false,
      progressPct: 0,
      stage: 'IDLE',
      logs: [],
      error: null,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [component?.id, savedRevision, savedCode]);

  // Sync default baud rate when MCU executes Serial.begin(...)
  const detectedSerialBaud = simState?.mcuMemory?.serialBaud ?? 0;
  useEffect(() => {
    if (detectedSerialBaud > 0) {
      setTargetBaud(detectedSerialBaud);
    }
  }, [detectedSerialBaud]);

  // Clean up any open physical USB serial handle & timers
  useEffect(() => {
    if (!component && usbHandleRef.current) {
      void usbHandleRef.current.close();
      setUsbHandle(null);
    }
    return () => {
      clearSimFlashTimers();
      if (usbHandleRef.current) {
        void usbHandleRef.current.close();
      }
    };
  }, [component, clearSimFlashTimers]);

  // Close Export menu on outside click
  useEffect(() => {
    if (!exportMenuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (exportMenuRef.current && !exportMenuRef.current.contains(e.target as Node)) {
        setExportMenuOpen(false);
      }
    };
    window.addEventListener('mousedown', onPointerDown);
    return () => window.removeEventListener('mousedown', onPointerDown);
  }, [exportMenuOpen]);

  useEffect(() => {
    if (!component) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (exportMenuOpen) {
          setExportMenuOpen(false);
          return;
        }
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [component, exportMenuOpen, onClose]);

  const simSerialLines = useMemo(() => {
    return simState?.mcuConsole ?? simState?.mcuMemory?.consoleLines ?? [];
  }, [simState]);
  const serialBuffer = simState?.mcuMemory?.serialBuffer ?? '';

  const plotterSeries = useMemo(() => {
    const srcLines = (serialSource === 'usb' ? usbSerialLines : simSerialLines).slice(-80);
    const samples: number[][] = [];
    for (const line of srcLines) {
      const vals = extractPlotValues(line);
      if (vals.length > 0) samples.push(vals);
    }
    return samples;
  }, [serialSource, usbSerialLines, simSerialLines]);

  if (!component || !boardType || !spec || !compileResult) return null;

  const baseArtifactName = (draftFilename || 'sketch').replace(/\.[^.]+$/, '');
  const webSerialSupported = isWebSerialAvailable();

  const flashPct = Math.min(
    100,
    Math.round((compileResult.programBytes / compileResult.maxFlashBytes) * 1000) / 10
  );
  const sramPct = Math.min(
    100,
    Math.round((compileResult.sramBytes / compileResult.maxSramBytes) * 1000) / 10
  );

  const buildArduinoCompileReport = (): string[] => {
    const fqbn = artifacts?.meta.fqbn ?? spec.architecture;
    const chip = artifacts?.meta.mcuChip ?? spec.architecture;
    if (!compileResult.ok || !artifacts) {
      return [
        `Compiling sketch "${draftFilename}" for board ${spec.modelName} (${fqbn})...`,
        ...compileResult.errors.map((e) => `${draftFilename}:${e.line}: error: ${e.message}`),
        `Compilation failed with ${compileResult.errors.length} error(s).`,
      ];
    }
    return [
      `Compiling sketch "${draftFilename}" for ${spec.modelName} (${chip})...`,
      `FQBN: ${fqbn} · Clock: ${spec.clockMhz} MHz · CRC32: ${artifacts.crc32Hex}`,
      `Sketch uses ${compileResult.programBytes} bytes (${flashPct}%) of program storage space. Maximum is ${compileResult.maxFlashBytes} bytes.`,
      `Global variables use ${compileResult.sramBytes} bytes (${sramPct}%) of dynamic memory, leaving ${Math.max(0, compileResult.maxSramBytes - compileResult.sramBytes)} bytes for local variables. Maximum is ${compileResult.maxSramBytes} bytes.`,
    ];
  };

  const handleVerify = () => {
    clearSimFlashTimers();
    setBottomTab('output');
    const report = buildArduinoCompileReport();
    setCompilerOutputLines(report);
    if (!compileResult.ok || !artifacts) {
      setFlashingState({
        active: false,
        progressPct: 0,
        stage: 'ERROR',
        logs: report,
        error: `${compileResult.errors.length} compiler error(s) found.`,
        targetLabel: `${component.name} (${spec.modelName})`,
      });
    } else {
      setFlashingState({
        active: false,
        progressPct: 100,
        stage: 'READY',
        logs: report,
        error: null,
        targetLabel: `${component.name} (${spec.modelName})`,
      });
    }
  };

  const handleCompileAndUpload = (patchMode: McuPatchMode = 'reboot') => {
    clearSimFlashTimers();
    setBottomTab('output');
    const report = buildArduinoCompileReport();
    setCompilerOutputLines(report);

    if (!compileResult.ok || !artifacts) {
      setFlashingState({
        active: false,
        progressPct: 0,
        stage: 'ERROR',
        logs: report,
        error: 'Compilation error — fix diagnostics before uploading.',
        targetLabel: `${component.name} (Simulated MCU)`,
      });
      return;
    }

    const nextRev = savedRevision + 1;
    // Dispatch firmware immediately so simulation stays deterministic even on fast drawer close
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

    const simTargetLabel = `${component.name} (${spec.modelName} Sim)`;
    const modeLabel = patchMode === 'hot' ? 'Hot-patching SRAM' : 'Uploading binary image';
    setFlashingState({
      active: true,
      progressPct: 18,
      stage: 'VALIDATE',
      logs: [
        ...report,
        `[VALIDATE] Verified target ${artifacts.meta.mcuChip} (ELF ${artifacts.meta.elfMachineName})`,
      ],
      error: null,
      targetLabel: simTargetLabel,
    });

    const t1 = window.setTimeout(() => {
      setFlashingState((prev) => ({
        ...prev,
        active: true,
        progressPct: 68,
        stage: 'PROGRAM',
        logs: [
          ...prev.logs.slice(-12),
          `[PROGRAM] ${modeLabel} (${artifacts.flashImage.length} B, CRC32 ${artifacts.crc32Hex})...`,
        ],
      }));
    }, 150);

    const t2 = window.setTimeout(() => {
      setFlashingState((prev) => ({
        ...prev,
        active: false,
        progressPct: 100,
        stage: 'DONE',
        logs: [
          ...prev.logs.slice(-12),
          `[DONE] Revision #${nextRev} running on ${component.name} Simulation Core.`,
        ],
      }));
    }, 340);

    simFlashTimersRef.current.push(t1, t2);
  };

  const handleFlashPhysicalBoard = async () => {
    clearSimFlashTimers();
    setBottomTab('output');
    const report = buildArduinoCompileReport();
    setCompilerOutputLines(report);

    if (!compileResult.ok || !artifacts) {
      setFlashingState({
        active: false,
        progressPct: 0,
        stage: 'ERROR',
        logs: [...report, 'Fix compiler errors before uploading to physical USB board.'],
        error: 'Build contains compiler errors.',
        targetLabel: `${spec.modelName} (USB)`,
      });
      return;
    }

    if (artifacts.meta.bootloader === 'rp2040_uf2') {
      if (artifacts.uf2Bytes) {
        downloadBlob(new Uint8Array(artifacts.uf2Bytes), `${baseArtifactName}.uf2`, 'application/octet-stream');
        setFlashingState({
          active: false,
          progressPct: 100,
          stage: 'DONE',
          logs: [
            ...report,
            `Generated RP2040 UF2 firmware image (${artifacts.uf2Bytes.length} B, family 0xE48BFF56).`,
            'Hold BOOTSEL on Raspberry Pi Pico, connect USB, and copy the downloaded .uf2 file onto RPI-RP2.',
          ],
          error: null,
          targetLabel: `${spec.modelName} (UF2 USB Drive)`,
        });
      }
      return;
    }

    if (usbHandle) {
      await usbHandle.close();
      setUsbHandle(null);
    }

    const usbTargetLabel = `${spec.modelName} (USB @ ${targetBaud})`;
    setFlashingState({
      active: true,
      progressPct: 12,
      stage: 'VALIDATE',
      logs: [
        ...report,
        `[VALIDATE] Opening Web Serial programmer (${artifacts.meta.bootloader.toUpperCase()} @ ${targetBaud} baud)...`,
      ],
      error: null,
      targetLabel: usbTargetLabel,
    });

    try {
      const port = await requestPhysicalSerialPort();
      await flashArtifactsOverWebSerial(port, artifacts, targetBaud, (ev) => {
        setFlashingState((prev) => ({
          ...prev,
          active: ev.stage !== 'DONE',
          progressPct: ev.progressPct,
          stage: ev.stage,
          logs: [...prev.logs.slice(-24), `[${ev.stage}] ${ev.message}`],
          error: null,
        }));
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setFlashingState((prev) => ({
        ...prev,
        active: false,
        progressPct: 0,
        stage: 'ERROR',
        logs: [...prev.logs.slice(-24), `[ERROR] ${msg}`],
        error: msg,
      }));
    }
  };

  const handlePrimaryUploadClick = () => {
    if (uploadTarget === 'usb') {
      void handleFlashPhysicalBoard();
    } else {
      handleCompileAndUpload('reboot');
    }
  };

  const handleConnectPhysicalSerial = async () => {
    if (usbHandle) {
      await usbHandle.close();
      setUsbHandle(null);
      setUsbStatus('USB Serial disconnected.');
      return;
    }
    try {
      const port = await requestPhysicalSerialPort();
      const handle = await openPhysicalSerialMonitor(
        port,
        targetBaud,
        (line) => {
          const ts = new Date().toLocaleTimeString('en-US', { hour12: false });
          setUsbSerialLines((prev) => [...prev.slice(-249), `[${ts}] ${line}`]);
        },
        (errMsg) => {
          setUsbStatus(`USB Serial error: ${errMsg}`);
          setUsbHandle(null);
        }
      );
      setUsbHandle(handle);
      setSerialSource('usb');
      setBottomTab('serial');
      setUsbStatus(`Connected to ${handle.label} @ ${targetBaud} baud`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setUsbStatus(msg);
      setBottomTab('hardware');
    }
  };

  const handleSelectPreset = (presetId: string) => {
    const found = presets.find((p) => p.id === presetId);
    if (!found) return;
    setDraftCode(found.code);
    setDraftFilename(found.filename);
    setDirty(true);
    setActiveEditorTab('source');
  };

  const handleAutoFormat = () => {
    const formatted = autoFormatArduinoSketch(draftCode);
    if (formatted !== draftCode) {
      setDraftCode(formatted);
      setDirty(true);
    }
  };

  const handleUploadFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    setDraftCode(text);
    setDraftFilename(file.name);
    setDirty(true);
    setActiveEditorTab('source');
    e.target.value = '';
  };

  const handleCopyCliHint = async () => {
    if (!artifacts) return;
    try {
      await navigator.clipboard.writeText(artifacts.meta.cliFlashHint);
      setCopiedCli(true);
      setTimeout(() => setCopiedCli(false), 1500);
    } catch {
      // clipboard restricted
    }
  };

  const explorerFiles: Array<{
    id: EditorTabId;
    label: string;
    subtitle: string;
    icon: React.ReactNode;
    disabled?: boolean;
  }> = [
    {
      id: 'source',
      label: draftFilename || 'sketch.ino',
      subtitle: dirty ? 'unsaved' : 'Arduino C++',
      icon: <FileCode2 className="w-3.5 h-3.5 text-[#00979D] shrink-0" />,
    },
    {
      id: 'pins',
      label: 'pins.h',
      subtitle: 'pinout header',
      icon: <FileText className="w-3.5 h-3.5 text-amber-300 shrink-0" />,
    },
    {
      id: 'hex',
      label: `${baseArtifactName}.hex`,
      subtitle: artifacts ? `${artifacts.flashImage.length} B` : 'err',
      icon: <Binary className="w-3.5 h-3.5 text-emerald-400 shrink-0" />,
      disabled: !artifacts,
    },
    {
      id: 'elf',
      label: `${baseArtifactName}.elf`,
      subtitle: artifacts ? `${artifacts.elfBytes.length} B ELF` : 'err',
      icon: <Cpu className="w-3.5 h-3.5 text-cyan-300 shrink-0" />,
      disabled: !artifacts,
    },
  ];

  const hexDumpPreview = useMemo(() => {
    if (!artifacts) return '';
    return formatHexDump(artifacts.flashImage, artifacts.meta.flashBase, 2048);
  }, [artifacts]);

  const effectiveOutputLines =
    compilerOutputLines.length > 0 ? compilerOutputLines : buildArduinoCompileReport();

  const toggleActivity = (id: ActivityPanelId) => {
    setActivityPanel((prev) => (prev === id ? null : id));
  };

  return (
    <div
      role="dialog"
      aria-label="Arduino Studio MCU IDE"
      className={`fixed inset-0 z-50 flex ${
        compactDrawer ? 'items-center justify-end' : 'items-center justify-center p-2 sm:p-4'
      } bg-black/70 backdrop-blur-[2px]`}
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className={`${
          compactDrawer
            ? 'w-full max-w-[740px] h-full border-l'
            : 'w-full max-w-[1440px] h-full max-h-[920px] rounded-xl border'
        } bg-[#10141B] border-[#263140] shadow-2xl flex flex-col text-slate-100 overflow-hidden`}
      >
        <input
          ref={fileInputRef}
          type="file"
          accept=".ino,.c,.cpp,.h,.txt"
          onChange={(e) => void handleUploadFile(e)}
          className="hidden"
        />

        {/* Arduino IDE 2.x Top Toolbar */}
        <header className="px-3 py-2 border-b border-[#222B38] bg-[#161B24] flex flex-wrap items-center justify-between gap-3 shrink-0">
          {/* Primary Action Cluster: Verify (✓), Upload (→), Board/Port Selector */}
          <div className="flex flex-wrap items-center gap-2.5 min-w-0">
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={handleVerify}
                title="Verify / Compile Sketch (Ctrl+B)"
                aria-label="Verify Sketch"
                className="w-8 h-8 rounded-full border border-[#00979D]/60 bg-[#00979D]/15 hover:bg-[#00979D]/30 text-[#4FD1C5] flex items-center justify-center transition-colors cursor-pointer shrink-0"
              >
                <Check className="w-4 h-4 stroke-[2.5]" />
              </button>

              <button
                type="button"
                onClick={handlePrimaryUploadClick}
                disabled={flashingState.active}
                title={
                  uploadTarget === 'usb'
                    ? `Compile & Upload to Physical ${spec.modelName} via USB`
                    : `Compile & Upload to Simulated ${component.name} (Ctrl+S)`
                }
                aria-label="Upload Firmware"
                className="relative w-8 h-8 rounded-full bg-[#00979D] hover:bg-[#00B2B9] disabled:opacity-55 text-white flex items-center justify-center shadow-sm transition-colors cursor-pointer shrink-0"
              >
                {flashingState.active ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Upload className="w-4 h-4" />
                )}
              </button>
            </div>

            {/* Arduino Board + Port Selector Bar */}
            <div className="flex items-center gap-1.5 bg-[#0D1117] border border-[#2B3647] rounded-lg px-2.5 py-1 min-w-0">
              <Cpu className="w-3.5 h-3.5 text-[#00979D] shrink-0" />
              <span className="text-xs font-semibold text-slate-100 whitespace-nowrap truncate max-w-[170px]">
                {spec.modelName}
              </span>
              <span className="text-slate-600 text-xs" aria-hidden="true">·</span>
              <select
                aria-label="Select Upload Target Port"
                value={uploadTarget}
                onChange={(e) => {
                  const next = e.target.value as UploadTargetMode;
                  setUploadTarget(next);
                  setSerialSource(next);
                }}
                className="bg-transparent text-xs font-mono text-cyan-300 focus:outline-none cursor-pointer pr-1"
              >
                <option value="sim" className="bg-[#161B24] text-slate-100">
                  Sim: {component.name} ({spec.architecture})
                </option>
                <option value="usb" className="bg-[#161B24] text-slate-100">
                  {usbHandle ? `USB: ${usbHandle.label}` : 'USB: Web Serial Port'}
                </option>
              </select>

              <span className="text-slate-700 text-xs hidden sm:inline" aria-hidden="true">|</span>
              <select
                aria-label="Serial Baud Rate"
                value={targetBaud}
                onChange={(e) => setTargetBaud(Number(e.target.value))}
                className="hidden sm:inline bg-transparent text-[11px] font-mono tabular-nums text-slate-300 focus:outline-none cursor-pointer"
              >
                <option value={9600} className="bg-[#161B24]">9600 baud</option>
                <option value={57600} className="bg-[#161B24]">57600 baud</option>
                <option value={115200} className="bg-[#161B24]">115200 baud</option>
                <option value={921600} className="bg-[#161B24]">921600 baud</option>
              </select>

              {uploadTarget === 'usb' && (
                <button
                  type="button"
                  onClick={() => void handleConnectPhysicalSerial()}
                  className={`ml-1 inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-medium whitespace-nowrap shrink-0 cursor-pointer ${
                    usbHandle
                      ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                      : 'bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-200 border border-cyan-500/35'
                  }`}
                >
                  {usbHandle ? <Unplug className="w-3 h-3" /> : <Plug className="w-3 h-3" />}
                  <span>{usbHandle ? 'Connected' : 'Connect USB'}</span>
                </button>
              )}
            </div>

            {/* Live Hot-Patch + Core Debug Step */}
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => handleCompileAndUpload('hot')}
                title="Patch firmware directly into live SRAM without rebooting simulation state"
                className="flex items-center gap-1 px-2.5 py-1 rounded-md border border-[#2B3647] bg-[#1D2430] hover:bg-[#252E3D] text-cyan-200 text-[11px] font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer"
              >
                <Zap className="w-3 h-3 text-amber-300" />
                <span>Hot-Patch</span>
              </button>

              {onToggleHalt && (
                <button
                  type="button"
                  onClick={() => onToggleHalt(component.id, !cpuHalted)}
                  title={cpuHalted ? 'Resume CPU Clock' : 'Halt CPU Core'}
                  className="flex items-center gap-1 px-2 py-1 rounded-md border border-[#2B3647] bg-[#1D2430] hover:bg-[#252E3D] text-slate-200 text-[11px] font-medium whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {cpuHalted ? (
                    <Play className="w-3 h-3 text-emerald-400" />
                  ) : (
                    <Pause className="w-3 h-3 text-amber-400" />
                  )}
                  <span className="hidden xl:inline">{cpuHalted ? 'Resume' : 'Pause'}</span>
                </button>
              )}

              {onStepInstruction && (
                <button
                  type="button"
                  onClick={() => onStepInstruction(component.id)}
                  title="Single-step one MCU instruction"
                  className="flex items-center gap-1 px-2 py-1 rounded-md border border-[#2B3647] bg-[#1D2430] hover:bg-[#252E3D] text-slate-200 text-[11px] font-medium whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <StepForward className="w-3 h-3 text-cyan-400" />
                  <span className="hidden xl:inline">Step</span>
                </button>
              )}
            </div>
          </div>

          {/* Right Sketch Tools & Window Controls */}
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={handleAutoFormat}
              title="Auto Format C++ Code (Ctrl+T)"
              className="flex items-center gap-1 px-2 py-1 rounded-md border border-[#2B3647] bg-[#1D2430] hover:bg-[#252E3D] text-[11px] font-medium text-slate-200 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Indent className="w-3.5 h-3.5 text-slate-300" />
              <span className="hidden lg:inline">Format</span>
            </button>

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              title="Open .ino / .cpp sketch file from disk"
              className="flex items-center gap-1 px-2 py-1 rounded-md border border-[#2B3647] bg-[#1D2430] hover:bg-[#252E3D] text-[11px] font-medium text-slate-200 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <FolderOpen className="w-3.5 h-3.5 text-slate-300" />
              <span className="hidden lg:inline">Open</span>
            </button>

            {/* Consolidated Export Artifacts Menu */}
            <div ref={exportMenuRef} className="relative">
              <button
                type="button"
                onClick={() => setExportMenuOpen((v) => !v)}
                aria-expanded={exportMenuOpen}
                className="flex items-center gap-1 px-2.5 py-1 rounded-md border border-[#2B3647] bg-[#1D2430] hover:bg-[#252E3D] text-[11px] font-medium text-slate-200 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5 text-[#4FD1C5]" />
                <span>Export</span>
                <ChevronDown className="w-3 h-3 text-slate-400" />
              </button>

              {exportMenuOpen && (
                <div className="absolute right-0 mt-1.5 w-60 rounded-lg border border-[#2E3A4D] bg-[#161C26] shadow-2xl py-1.5 z-40 text-xs">
                  <button
                    type="button"
                    onClick={() => {
                      downloadBlob(draftCode, draftFilename || 'sketch.ino', 'text/plain;charset=utf-8');
                      setExportMenuOpen(false);
                    }}
                    className="w-full px-3 py-1.5 text-left hover:bg-white/[0.06] flex items-center justify-between text-slate-200 cursor-pointer"
                  >
                    <span>Source Sketch</span>
                    <span className="font-mono text-[10px] text-slate-400">.ino</span>
                  </button>
                  {artifacts && (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          downloadBlob(artifacts.intelHex, `${baseArtifactName}.hex`, 'text/plain;charset=utf-8');
                          setExportMenuOpen(false);
                        }}
                        className="w-full px-3 py-1.5 text-left hover:bg-white/[0.06] flex items-center justify-between text-slate-200 cursor-pointer"
                      >
                        <span>Export Compiled Binary</span>
                        <span className="font-mono text-[10px] text-emerald-300">.hex</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          downloadBlob(new Uint8Array(artifacts.flashImage), `${baseArtifactName}.bin`);
                          setExportMenuOpen(false);
                        }}
                        className="w-full px-3 py-1.5 text-left hover:bg-white/[0.06] flex items-center justify-between text-slate-200 cursor-pointer"
                      >
                        <span>Raw Flash Image</span>
                        <span className="font-mono text-[10px] text-slate-400">.bin</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          downloadBlob(new Uint8Array(artifacts.elfBytes), `${baseArtifactName}.elf`);
                          setExportMenuOpen(false);
                        }}
                        className="w-full px-3 py-1.5 text-left hover:bg-white/[0.06] flex items-center justify-between text-slate-200 cursor-pointer"
                      >
                        <span>ELF32 Executable</span>
                        <span className="font-mono text-[10px] text-cyan-300">.elf</span>
                      </button>
                      {artifacts.uf2Bytes && (
                        <button
                          type="button"
                          onClick={() => {
                            downloadBlob(new Uint8Array(artifacts.uf2Bytes!), `${baseArtifactName}.uf2`);
                            setExportMenuOpen(false);
                          }}
                          className="w-full px-3 py-1.5 text-left hover:bg-white/[0.06] flex items-center justify-between text-slate-200 cursor-pointer"
                        >
                          <span>RP2040 Bootloader Image</span>
                          <span className="font-mono text-[10px] text-emerald-300">.uf2</span>
                        </button>
                      )}
                      <div className="my-1 border-t border-[#253042]" />
                      <button
                        type="button"
                        onClick={() => {
                          void handleCopyCliHint();
                          setExportMenuOpen(false);
                        }}
                        className="w-full px-3 py-1.5 text-left hover:bg-white/[0.06] flex items-center justify-between text-cyan-300 cursor-pointer"
                      >
                        <span>{copiedCli ? 'Copied CLI Command' : 'Copy CLI Flash Cmd'}</span>
                        <Copy className="w-3 h-3" />
                      </button>
                    </>
                  )}
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => setBottomTab('plotter')}
              aria-pressed={bottomTab === 'plotter'}
              title="Open Serial Plotter"
              className={`p-1.5 rounded-md border transition-colors cursor-pointer shrink-0 ${
                bottomTab === 'plotter'
                  ? 'border-[#00979D] bg-[#00979D]/20 text-[#4FD1C5]'
                  : 'border-[#2B3647] bg-[#1D2430] hover:bg-[#252E3D] text-slate-300'
              }`}
            >
              <LineChart className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={() => setBottomTab('serial')}
              aria-pressed={bottomTab === 'serial'}
              title="Open Serial Monitor"
              className={`p-1.5 rounded-md border transition-colors cursor-pointer shrink-0 ${
                bottomTab === 'serial'
                  ? 'border-[#00979D] bg-[#00979D]/20 text-[#4FD1C5]'
                  : 'border-[#2B3647] bg-[#1D2430] hover:bg-[#252E3D] text-slate-300'
              }`}
            >
              <Terminal className="w-4 h-4" />
            </button>

            <button
              type="button"
              data-testid="ide-open-audio-mapper-btn"
              onClick={() => setBottomTab('audio')}
              aria-pressed={bottomTab === 'audio'}
              title="Open MP3 & Register / Event Audio Mapper"
              className={`p-1.5 rounded-md border transition-colors cursor-pointer shrink-0 ${
                bottomTab === 'audio'
                  ? 'border-[#00979D] bg-[#00979D]/20 text-[#4FD1C5]'
                  : 'border-[#2B3647] bg-[#1D2430] hover:bg-[#252E3D] text-slate-300'
              }`}
            >
              <Music className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={() => setPeripheralDrawerOpen((v) => !v)}
              aria-pressed={peripheralDrawerOpen}
              title="Toggle Peripheral Monitor (Timers, PWM, ADC)"
              className={`p-1.5 rounded-md border transition-colors cursor-pointer shrink-0 ${
                peripheralDrawerOpen
                  ? 'border-cyan-500/60 bg-cyan-500/20 text-cyan-300'
                  : 'border-[#2B3647] bg-[#1D2430] hover:bg-[#252E3D] text-slate-300'
              }`}
            >
              <Activity className="w-4 h-4" />
            </button>

            {onOpenHardwareLab && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenHardwareLab(component.id);
                }}
                title="Open USB Hardware Lab & Binary Flasher"
                className="flex items-center gap-1 px-2.5 py-1 rounded-md border border-cyan-500/40 bg-cyan-500/15 hover:bg-cyan-500/25 text-[11px] font-medium text-cyan-200 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Usb className="w-3.5 h-3.5 text-cyan-300" />
                <span className="hidden xl:inline">Hardware Lab</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setCompactDrawer((v) => !v)}
              title={compactDrawer ? 'Expand Workbench' : 'Side Drawer Mode'}
              className="hidden md:flex p-1.5 rounded-md border border-[#2B3647] bg-[#1D2430] hover:bg-[#252E3D] text-slate-300 cursor-pointer shrink-0"
            >
              {compactDrawer ? <Maximize2 className="w-3.5 h-3.5" /> : <Minimize2 className="w-3.5 h-3.5" />}
            </button>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close Arduino Studio IDE"
              className="p-1.5 rounded-md text-slate-400 hover:text-white hover:bg-[#252E3D] transition-colors cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </header>

        {/* Main Arduino IDE 2.x Workspace */}
        <div className="relative flex-1 min-h-0 flex overflow-hidden">
          {/* Far-Left Activity Rail */}
          {!compactDrawer && (
            <nav
              aria-label="IDE Activity Bar"
              className="hidden md:flex w-11 shrink-0 border-r border-[#222B38] bg-[#131820] flex-col items-center py-2.5 gap-2"
            >
              <button
                type="button"
                onClick={() => toggleActivity('examples')}
                title="Sketchbook & Examples"
                aria-pressed={activityPanel === 'examples'}
                className={`w-8 h-8 rounded-md flex items-center justify-center transition-colors cursor-pointer ${
                  activityPanel === 'examples'
                    ? 'bg-[#00979D]/20 text-[#4FD1C5] border border-[#00979D]/50'
                    : 'text-slate-400 hover:text-slate-200 hover:bg-white/[0.05]'
                }`}
              >
                <BookOpen className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={() => toggleActivity('files')}
                title="Sketch Files & Compiled Artifacts"
                aria-pressed={activityPanel === 'files'}
                className={`w-8 h-8 rounded-md flex items-center justify-center transition-colors cursor-pointer ${
                  activityPanel === 'files'
                    ? 'bg-[#00979D]/20 text-[#4FD1C5] border border-[#00979D]/50'
                    : 'text-slate-400 hover:text-slate-200 hover:bg-white/[0.05]'
                }`}
              >
                <FolderOpen className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={() => toggleActivity('board')}
                title="Board Memory & Live GPIO Matrix"
                aria-pressed={activityPanel === 'board'}
                className={`w-8 h-8 rounded-md flex items-center justify-center transition-colors cursor-pointer ${
                  activityPanel === 'board'
                    ? 'bg-[#00979D]/20 text-[#4FD1C5] border border-[#00979D]/50'
                    : 'text-slate-400 hover:text-slate-200 hover:bg-white/[0.05]'
                }`}
              >
                <Cpu className="w-4 h-4" />
              </button>
            </nav>
          )}

          {/* Collapsible Left Sidebar */}
          {!compactDrawer && activityPanel !== null && (
            <aside className="hidden md:flex w-64 shrink-0 border-r border-[#222B38] bg-[#0D1117] flex-col overflow-y-auto">
              {activityPanel === 'examples' && (
                <div className="p-3 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                      Example Sketches ({presets.length})
                    </span>
                  </div>
                  <div className="space-y-1.5">
                    {presets.map((p) => {
                      const active = draftFilename === p.filename && draftCode.trim() === p.code.trim();
                      return (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => handleSelectPreset(p.id)}
                          className={`w-full text-left px-2.5 py-2 rounded-md border transition-colors cursor-pointer ${
                            active
                              ? 'bg-[#00979D]/15 border-[#00979D]/50 text-slate-100'
                              : 'bg-[#131820] border-[#1F2733] hover:border-[#2E3A4D] text-slate-300'
                          }`}
                        >
                          <div className="text-xs font-medium truncate">{p.label}</div>
                          <div className="text-[10px] font-mono text-slate-400 truncate mt-0.5">
                            {p.filename}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {activityPanel === 'files' && (
                <div className="p-3 space-y-2">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                    Sketch Workspace
                  </div>
                  <div className="space-y-1">
                    {explorerFiles.map((f) => {
                      const active = activeEditorTab === f.id;
                      return (
                        <button
                          key={f.id}
                          type="button"
                          disabled={f.disabled}
                          onClick={() => setActiveEditorTab(f.id)}
                          className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded text-left text-[11px] font-mono transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-default ${
                            active
                              ? 'bg-[#00979D]/15 text-[#4FD1C5] border border-[#00979D]/45'
                              : 'text-slate-300 hover:bg-white/[0.04] border border-transparent'
                          }`}
                        >
                          <span className="flex items-center gap-2 min-w-0">
                            {f.icon}
                            <span className="truncate">{f.label}</span>
                          </span>
                          <span className="text-[9px] text-slate-500 shrink-0 tabular-nums">
                            {f.subtitle}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {activityPanel === 'board' && (
                <div className="p-3 space-y-4">
                  {/* Flash & SRAM Utilization */}
                  <div className="space-y-2.5 text-[10px] font-mono tabular-nums">
                    <div className="text-[11px] font-sans font-semibold uppercase tracking-wider text-slate-400">
                      Board Memory Map
                    </div>
                    <div className="space-y-1">
                      <div className="flex items-center justify-between text-slate-300">
                        <span>Program Flash</span>
                        <span>{flashPct}%</span>
                      </div>
                      <div className="h-1.5 rounded bg-slate-800 overflow-hidden">
                        <div className="h-full bg-[#00979D] transition-all" style={{ width: `${flashPct}%` }} />
                      </div>
                      <div className="text-[9px] text-slate-500">
                        {compileResult.programBytes} / {compileResult.maxFlashBytes} B
                      </div>
                    </div>

                    <div className="space-y-1">
                      <div className="flex items-center justify-between text-slate-300">
                        <span>Dynamic SRAM</span>
                        <span>{sramPct}%</span>
                      </div>
                      <div className="h-1.5 rounded bg-slate-800 overflow-hidden">
                        <div className="h-full bg-cyan-400 transition-all" style={{ width: `${sramPct}%` }} />
                      </div>
                      <div className="text-[9px] text-slate-500">
                        {compileResult.sramBytes} / {compileResult.maxSramBytes} B
                      </div>
                    </div>
                  </div>

                  {/* Live Pin Matrix */}
                  <div className="space-y-2.5 border-t border-[#1F2733] pt-3">
                    <div>
                      <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 mb-1.5">
                        Digital Inputs (&ge; {spec.logicHighThresholdV}V)
                      </div>
                      <div className="space-y-1">
                        {spec.inputPins.map((pin) => {
                          const high = Boolean(simState?.plcInputs?.[pin]);
                          const volts = simState?.portVoltages?.[pin] ?? 0;
                          return (
                            <div
                              key={pin}
                              className={`flex items-center justify-between px-2 py-1 rounded border text-[10px] font-mono tabular-nums ${
                                high
                                  ? 'bg-emerald-500/15 border-emerald-500/45 text-emerald-200 font-semibold'
                                  : 'bg-[#131820] border-[#1F2733] text-slate-400'
                              }`}
                            >
                              <span>{pin}</span>
                              <span>{high ? `HIGH (${volts.toFixed(1)}V)` : 'LOW'}</span>
                            </div>
                          );
                        })}
                      </div>
                    </div>

                    <div>
                      <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 mb-1.5">
                        GPIO / PWM Outputs ({spec.logicVoltage}V)
                      </div>
                      <div className="space-y-1">
                        {spec.outputPins.map((pin) => {
                          const analogV = simState?.mcuAnalogOutputs?.[pin];
                          const high = Boolean(simState?.plcOutputs?.[pin]);
                          const active = high || (analogV !== undefined && analogV > 0.05);
                          const valText =
                            analogV !== undefined
                              ? `${analogV.toFixed(2)}V PWM`
                              : high
                                ? `${spec.logicVoltage}V HIGH`
                                : '0V LOW';
                          return (
                            <div
                              key={pin}
                              className={`flex items-center justify-between px-2 py-1 rounded border text-[10px] font-mono tabular-nums ${
                                active
                                  ? 'bg-amber-500/15 border-amber-500/45 text-amber-200 font-semibold'
                                  : 'bg-[#131820] border-[#1F2733] text-slate-400'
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
                </div>
              )}
            </aside>
          )}

          {/* Main Code Editor + Bottom Output Dock */}
          <div className="flex-1 min-w-0 flex flex-col overflow-hidden">
            {/* Sketch Tabs Row */}
            <div className="h-9 px-3 border-b border-[#222B38] bg-[#131820] flex items-center justify-between gap-3 shrink-0 overflow-x-auto">
              <div className="flex items-center gap-1">
                {explorerFiles.map((tab) => {
                  const active = activeEditorTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      disabled={tab.disabled}
                      onClick={() => setActiveEditorTab(tab.id)}
                      className={`flex items-center gap-1.5 px-3 py-1 rounded-t text-[11px] font-mono whitespace-nowrap shrink-0 border-b-2 transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-default ${
                        active
                          ? 'bg-[#080d16] text-slate-100 border-[#00979D]'
                          : 'text-slate-400 hover:text-slate-200 border-transparent'
                      }`}
                    >
                      {tab.icon}
                      <span>{tab.label}</span>
                      {tab.id === 'source' && dirty && (
                        <span className="text-amber-300 text-xs leading-none" title="Unsaved changes">
                          *
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center gap-3 text-[10px] font-mono tabular-nums text-slate-400 whitespace-nowrap shrink-0">
                {mcuMode !== 'firmware' && (
                  <span className="text-amber-300">
                    Mode: {mcuMode} (click Upload to flash sketch)
                  </span>
                )}
                <span className="hidden lg:inline">
                  {simRunning ? 'SIM ACTIVE' : 'SIM PAUSED'} · rev #{savedRevision} ·{' '}
                  {artifacts ? `CRC ${artifacts.crc32Hex}` : spec.architecture}
                </span>
              </div>
            </div>

            {/* Active Editor Canvas */}
            <div className="flex-1 min-h-[180px] flex flex-col p-2.5 gap-2 bg-[#0B0F17] overflow-hidden">
              {activeEditorTab === 'source' && (
                <McuCodeEditor
                  value={draftCode}
                  onChange={(next) => {
                    setDraftCode(next);
                    setDirty(true);
                  }}
                  errors={compileResult.errors}
                  boardType={boardType ?? undefined}
                  mcuComponent={component}
                  onVerifyShortcut={handleVerify}
                  onFlashShortcut={handlePrimaryUploadClick}
                  onFormatShortcut={handleAutoFormat}
                  languageLabel={`${artifacts?.meta.mcuChip ?? spec.architecture} · Arduino C++`}
                />
              )}

              {activeEditorTab === 'pins' && (
                <div className="flex-1 min-h-0 flex flex-col rounded border border-[#222B38] bg-[#080d16] overflow-hidden">
                  <div className="px-3 py-1.5 border-b border-slate-800 bg-[#0b1220] flex items-center justify-between text-[10px] font-mono text-slate-400 shrink-0">
                    <span>Auto-generated target pinout &amp; clock definitions</span>
                    <button
                      type="button"
                      onClick={() => downloadBlob(artifacts?.pinsHeader ?? '', 'pins.h', 'text/plain;charset=utf-8')}
                      className="text-cyan-300 hover:underline cursor-pointer"
                    >
                      Download pins.h
                    </button>
                  </div>
                  <pre className="flex-1 min-h-0 overflow-auto p-3 font-mono text-xs leading-relaxed text-amber-200/90">
                    {artifacts?.pinsHeader ?? '// Compile firmware to generate pins.h'}
                  </pre>
                </div>
              )}

              {activeEditorTab === 'hex' && artifacts && (
                <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-2 gap-2.5 overflow-hidden">
                  <div className="flex flex-col rounded border border-[#222B38] bg-[#080d16] overflow-hidden min-h-0">
                    <div className="px-3 py-1.5 border-b border-slate-800 bg-[#0b1220] flex items-center justify-between text-[10px] font-mono text-slate-300 shrink-0">
                      <span>Intel HEX ({artifacts.intelHex.split('\n').length} records)</span>
                      <button
                        type="button"
                        onClick={() =>
                          downloadBlob(artifacts.intelHex, `${baseArtifactName}.hex`, 'text/plain;charset=utf-8')
                        }
                        className="text-emerald-300 hover:underline cursor-pointer"
                      >
                        Save .hex
                      </button>
                    </div>
                    <pre className="flex-1 min-h-0 overflow-auto p-2.5 font-mono text-[11px] leading-relaxed text-emerald-300/90">
                      {artifacts.intelHex}
                    </pre>
                  </div>

                  <div className="flex flex-col rounded border border-[#222B38] bg-[#080d16] overflow-hidden min-h-0">
                    <div className="px-3 py-1.5 border-b border-slate-800 bg-[#0b1220] flex items-center justify-between text-[10px] font-mono text-slate-300 shrink-0">
                      <span>Flash Image ({artifacts.flashImage.length} B · CRC32 {artifacts.crc32Hex})</span>
                      <button
                        type="button"
                        onClick={() =>
                          downloadBlob(new Uint8Array(artifacts.flashImage), `${baseArtifactName}.bin`)
                        }
                        className="text-cyan-300 hover:underline cursor-pointer"
                      >
                        Save .bin
                      </button>
                    </div>
                    <pre className="flex-1 min-h-0 overflow-auto p-2.5 font-mono text-[11px] leading-relaxed text-slate-300">
                      {hexDumpPreview}
                    </pre>
                  </div>
                </div>
              )}

              {activeEditorTab === 'elf' && artifacts && (
                <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-3 gap-2.5 overflow-hidden">
                  <div className="flex flex-col rounded border border-[#222B38] bg-[#080d16] overflow-hidden min-h-0">
                    <div className="px-3 py-1.5 border-b border-slate-800 bg-[#0b1220] flex items-center justify-between text-[10px] font-mono text-slate-300 shrink-0">
                      <span>ELF32 Sections</span>
                      <button
                        type="button"
                        onClick={() =>
                          downloadBlob(new Uint8Array(artifacts.elfBytes), `${baseArtifactName}.elf`)
                        }
                        className="text-cyan-300 hover:underline cursor-pointer"
                      >
                        Save .elf
                      </button>
                    </div>
                    <div className="flex-1 min-h-0 overflow-auto p-3 font-mono text-[11px] space-y-2 text-slate-300 tabular-nums">
                      <div className="space-y-0.5 text-[10px]">
                        <div>Machine: {artifacts.elfSummary.machineName}</div>
                        <div>
                          Entry: 0x{artifacts.elfSummary.entryAddress.toString(16).toUpperCase().padStart(8, '0')}
                        </div>
                        <div>Size: {artifacts.elfBytes.length} B</div>
                      </div>
                      <div className="border-t border-slate-800 pt-2">
                        {artifacts.elfSummary.sections.map((sec, idx) => (
                          <div key={idx} className="flex items-center justify-between text-[10px] py-0.5">
                            <span className="text-cyan-300">{sec.name}</span>
                            <span className="text-slate-400">
                              0x{sec.addr.toString(16).toUpperCase().padStart(8, '0')} · {sec.size} B
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>

                  <div className="lg:col-span-2 flex flex-col rounded border border-[#222B38] bg-[#080d16] overflow-hidden min-h-0">
                    <div className="px-3 py-1.5 border-b border-slate-800 bg-[#0b1220] text-[10px] font-mono text-slate-300 shrink-0">
                      Disassembly ({artifacts.meta.arch.toUpperCase()} · {artifacts.disassembly.length} ops)
                    </div>
                    <div className="flex-1 min-h-0 overflow-auto p-2.5 font-mono text-[11px] space-y-0.5 tabular-nums">
                      {artifacts.disassembly.map((row, idx) => (
                        <div key={idx} className="grid grid-cols-12 gap-2 text-[10px] hover:bg-white/[0.03] px-1 rounded">
                          <span className="col-span-2 text-slate-500">
                            0x{row.address.toString(16).toUpperCase().padStart(6, '0')}
                          </span>
                          <span className="col-span-3 text-emerald-300/90 truncate">{row.bytesHex}</span>
                          <span className="col-span-3 text-cyan-200 font-semibold truncate">{row.mnemonic}</span>
                          <span className="col-span-4 text-slate-400 truncate">; {row.comment}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Bottom Arduino Output & Monitor Dock */}
            <div className="border-t border-[#222B38] bg-[#131820] px-3 py-2 space-y-2 shrink-0">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1 overflow-x-auto">
                  <button
                    type="button"
                    onClick={() => setBottomTab('output')}
                    className={`flex items-center gap-1.5 px-2.5 py-1 rounded text-[11px] font-medium whitespace-nowrap shrink-0 cursor-pointer ${
                      bottomTab === 'output'
                        ? 'bg-[#0D1117] text-[#4FD1C5] border border-[#2B3647]'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {compileResult.ok ? (
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                    ) : (
                      <AlertCircle className="w-3.5 h-3.5 text-rose-400" />
                    )}
                    <span>Output</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setBottomTab('serial')}
                    className={`flex items-center gap-1.5 px-2.5 py-1 rounded text-[11px] font-medium whitespace-nowrap shrink-0 cursor-pointer ${
                      bottomTab === 'serial'
                        ? 'bg-[#0D1117] text-emerald-300 border border-[#2B3647]'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <Terminal className="w-3.5 h-3.5 text-emerald-400" />
                    <span>
                      Serial Monitor ({serialSource === 'usb' ? usbSerialLines.length : simSerialLines.length})
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setBottomTab('plotter')}
                    className={`flex items-center gap-1.5 px-2.5 py-1 rounded text-[11px] font-medium whitespace-nowrap shrink-0 cursor-pointer ${
                      bottomTab === 'plotter'
                        ? 'bg-[#0D1117] text-sky-300 border border-[#2B3647]'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <LineChart className="w-3.5 h-3.5 text-sky-400" />
                    <span>Serial Plotter</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setBottomTab('cpu')}
                    className={`flex items-center gap-1.5 px-2.5 py-1 rounded text-[11px] font-medium whitespace-nowrap shrink-0 cursor-pointer ${
                      bottomTab === 'cpu'
                        ? 'bg-[#0D1117] text-cyan-300 border border-[#2B3647]'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <Cpu className="w-3.5 h-3.5 text-cyan-400" />
                    <span>CPU State</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setBottomTab('memory')}
                    className={`flex items-center gap-1.5 px-2.5 py-1 rounded text-[11px] font-medium whitespace-nowrap shrink-0 cursor-pointer ${
                      bottomTab === 'memory'
                        ? 'bg-[#0D1117] text-indigo-300 border border-[#2B3647]'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <Database className="w-3.5 h-3.5 text-indigo-400" />
                    <span>Memory</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setBottomTab('cycles')}
                    className={`flex items-center gap-1.5 px-2.5 py-1 rounded text-[11px] font-medium whitespace-nowrap shrink-0 cursor-pointer ${
                      bottomTab === 'cycles'
                        ? 'bg-[#0D1117] text-sky-300 border border-[#2B3647]'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <Zap className="w-3.5 h-3.5 text-sky-400" />
                    <span>Disasm &amp; SRAM</span>
                  </button>

                  <button
                    type="button"
                    data-testid="ide-bottom-tab-audio"
                    onClick={() => setBottomTab('audio')}
                    className={`flex items-center gap-1.5 px-2.5 py-1 rounded text-[11px] font-medium whitespace-nowrap shrink-0 cursor-pointer ${
                      bottomTab === 'audio'
                        ? 'bg-[#0D1117] text-[#4FD1C5] border border-[#2B3647]'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <Music className="w-3.5 h-3.5 text-[#4FD1C5]" />
                    <span>Audio &amp; MP3 Mapper</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setBottomTab('hardware')}
                    className={`flex items-center gap-1.5 px-2.5 py-1 rounded text-[11px] font-medium whitespace-nowrap shrink-0 cursor-pointer ${
                      bottomTab === 'hardware'
                        ? 'bg-[#0D1117] text-amber-300 border border-[#2B3647]'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <HardDrive className="w-3.5 h-3.5 text-amber-400" />
                    <span>USB Flasher</span>
                  </button>
                </div>

                {/* CPU Cycle Telemetry + Pop-out Serial */}
                <div className="flex items-center gap-2.5 text-[10px] font-mono tabular-nums">
                  <CpuStatusFlagsStrip
                    boardType={boardType}
                    mcuMemory={simState?.mcuMemory}
                    onOpenCpuTab={() => setBottomTab('cpu')}
                  />
                  <span className="text-slate-400 hidden sm:inline">
                    {simState?.mcuMemory?.segment ?? 'SETUP'}[{simState?.mcuMemory?.pc ?? 0}] · CYC{' '}
                    {simState?.mcuMemory?.cycleCount ?? 0} · {workerActive ? 'Worker' : 'Sync'}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setBottomTab('serial');
                      setTerminalFloating((v) => !v);
                    }}
                    className="px-2 py-0.5 rounded border border-[#2B3647] bg-[#1D2430] hover:bg-[#252E3D] text-slate-200 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    {terminalFloating ? 'Dock Serial' : 'Detach Serial'}
                  </button>
                </div>
              </div>

              {/* Tab 1: Arduino Compiler & Upload Output */}
              {bottomTab === 'output' && (
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-2.5">
                  <div className="lg:col-span-7 h-44 rounded border border-[#222B38] bg-[#080d15] p-2.5 font-mono text-[11px] overflow-y-auto space-y-1 tabular-nums">
                    {effectiveOutputLines.map((line, i) => {
                      const isErr = line.includes('error:') || line.includes('failed');
                      const isOk = line.startsWith('Sketch uses') || line.startsWith('Global variables');
                      return (
                        <div
                          key={i}
                          className={
                            isErr
                              ? 'text-rose-300'
                              : isOk
                                ? 'text-emerald-300'
                                : 'text-slate-300'
                          }
                        >
                          {line}
                        </div>
                      );
                    })}
                  </div>

                  <div className="lg:col-span-5 h-44 overflow-y-auto">
                    <FirmwareUploadProgress
                      targetName={flashingState.targetLabel ?? `${component.name} (${spec.modelName})`}
                      targetChip={artifacts?.meta.mcuChip ?? spec.architecture}
                      stage={flashingState.stage}
                      progressPct={flashingState.progressPct}
                      active={flashingState.active}
                      error={flashingState.error}
                      logs={flashingState.logs}
                      artifactLabel={
                        artifacts ? `${draftFilename || 'sketch.ino'} · ${artifacts.flashImage.length} B` : undefined
                      }
                    />
                  </div>
                </div>
              )}

              {/* Tab 2: Serial Monitor */}
              {bottomTab === 'serial' &&
                (terminalFloating ? (
                  <div className="rounded border border-dashed border-[#2B3647] bg-[#080d15] px-3 py-3 flex items-center justify-between gap-3 text-[11px]">
                    <span className="text-slate-400">
                      Serial Monitor Terminal is detached ({serialSource === 'usb' ? usbSerialLines.length : simSerialLines.length} lines).
                    </span>
                    <button
                      type="button"
                      onClick={() => setTerminalFloating(false)}
                      className="px-2.5 py-1 rounded border border-[#2B3647] bg-[#1D2430] hover:bg-[#252E3D] text-slate-200 text-[10px] font-medium whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Dock Here
                    </button>
                  </div>
                ) : (
                  <SerialMonitorTerminal
                    mcuName={component.name}
                    boardModelName={spec.modelName}
                    mcuMode={mcuMode}
                    lines={serialSource === 'usb' ? usbSerialLines : simSerialLines}
                    partialBuffer={serialSource === 'usb' ? '' : serialBuffer}
                    serialBaud={serialSource === 'usb' ? targetBaud : detectedSerialBaud}
                    simRunning={simRunning}
                    powered={Boolean(simState?.energized ?? component.properties.auto_power !== false)}
                    cpuHalted={cpuHalted}
                    cycleCount={simState?.mcuMemory?.cycleCount ?? 0}
                    floating={false}
                    expanded={terminalExpanded}
                    sourceMode={serialSource}
                    onSourceModeChange={(mode) => setSerialSource(mode)}
                    physicalConnected={Boolean(usbHandle)}
                    physicalPortLabel={usbHandle?.label}
                    onSendPhysicalTx={usbHandle?.sendLine}
                    onToggleFloating={() => setTerminalFloating(true)}
                    onToggleExpanded={() => setTerminalExpanded((v) => !v)}
                    onClear={() => {
                      if (serialSource === 'usb') setUsbSerialLines([]);
                      else onClearSerial?.(component.id);
                    }}
                  />
                ))}

              {/* Tab 3: Serial Plotter */}
              {bottomTab === 'plotter' && (
                <div className="h-44 rounded border border-[#222B38] bg-[#080d15] p-2.5 flex flex-col gap-1.5">
                  <div className="flex items-center justify-between text-[10px] font-mono text-slate-400 shrink-0 tabular-nums">
                    <span>
                      Arduino Serial Plotter ({plotterSeries.length} samples ·{' '}
                      {serialSource === 'usb' ? 'USB Serial' : 'Simulated UART'})
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        if (serialSource === 'usb') setUsbSerialLines([]);
                        else onClearSerial?.(component.id);
                      }}
                      className="inline-flex items-center gap-1 text-slate-300 hover:text-white cursor-pointer"
                    >
                      <RefreshCw className="w-3 h-3" />
                      <span>Clear</span>
                    </button>
                  </div>

                  {plotterSeries.length < 2 ? (
                    <div className="flex-1 flex items-center justify-center text-xs text-slate-500 font-mono">
                      Print numeric values via Serial.println(val) to plot real-time channels.
                    </div>
                  ) : (
                    (() => {
                      const allVals = plotterSeries.flat();
                      const minV = Math.min(...allVals);
                      const maxV = Math.max(...allVals);
                      const span = Math.max(1e-3, maxV - minV);
                      const channelCount = Math.min(
                        4,
                        Math.max(...plotterSeries.map((s) => s.length))
                      );
                      const w = 640;
                      const h = 112;
                      return (
                        <div className="flex-1 min-h-0 flex flex-col gap-1">
                          <svg
                            viewBox={`0 0 ${w} ${h}`}
                            preserveAspectRatio="none"
                            className="w-full flex-1 bg-[#060a11] rounded border border-slate-800/80"
                          >
                            {[0.25, 0.5, 0.75].map((f) => (
                              <line
                                key={f}
                                x1={0}
                                y1={f * h}
                                x2={w}
                                y2={f * h}
                                stroke="#1e293b"
                                strokeWidth={1}
                                strokeDasharray="3 3"
                              />
                            ))}
                            {Array.from({ length: channelCount }).map((_, chIdx) => {
                              const pts = plotterSeries
                                .map((row, idx) => {
                                  const v = row[chIdx];
                                  if (v === undefined) return null;
                                  const px = (idx / Math.max(1, plotterSeries.length - 1)) * w;
                                  const py = h - 8 - ((v - minV) / span) * (h - 16);
                                  return `${px.toFixed(1)},${py.toFixed(1)}`;
                                })
                                .filter((p): p is string => p !== null);
                              if (pts.length < 2) return null;
                              return (
                                <polyline
                                  key={chIdx}
                                  fill="none"
                                  stroke={PLOT_COLORS[chIdx % PLOT_COLORS.length]}
                                  strokeWidth={1.8}
                                  points={pts.join(' ')}
                                />
                              );
                            })}
                          </svg>
                          <div className="flex items-center justify-between text-[10px] font-mono text-slate-400 tabular-nums shrink-0">
                            <span>Range: {minV.toFixed(2)} .. {maxV.toFixed(2)}</span>
                            <span>
                              Latest:{' '}
                              {plotterSeries[plotterSeries.length - 1]
                                ?.map((v, i) => `Ch${i + 1}=${v.toFixed(2)}`)
                                .join(' · ')}
                            </span>
                          </div>
                        </div>
                      );
                    })()
                  )}
                </div>
              )}

              {/* Tab 4: CPU State */}
              {bottomTab === 'cpu' && (
                <CpuStateTracker
                  boardType={boardType}
                  architecture={spec.architecture}
                  clockMhz={spec.clockMhz}
                  powered={Boolean(simState?.energized ?? component.properties.auto_power !== false)}
                  halted={cpuHalted}
                  simRunning={simRunning}
                  mcuMemory={simState?.mcuMemory}
                  disassembly={
                    simState?.mcuDisassembly ??
                    (compileResult.program ? buildProgramDisassembly(compileResult.program) : [])
                  }
                  compact={compactDrawer}
                  onToggleHalt={onToggleHalt ? () => onToggleHalt(component.id, !cpuHalted) : undefined}
                  onStepInstruction={onStepInstruction ? () => onStepInstruction(component.id) : undefined}
                />
              )}

              {/* Tab 5: Memory */}
              {bottomTab === 'memory' && (
                <McuMemoryViewer
                  boardType={boardType}
                  mcuMemory={simState?.mcuMemory}
                  artifacts={artifacts}
                  powered={Boolean(simState?.energized ?? component.properties.auto_power !== false)}
                  compact={compactDrawer}
                  expanded={terminalExpanded}
                />
              )}

              {/* Tab 6: Disasm & SRAM */}
              {bottomTab === 'cycles' &&
                (() => {
                  const disasm =
                    simState?.mcuDisassembly ??
                    (compileResult.program ? buildProgramDisassembly(compileResult.program) : []);
                  const activePc = simState?.mcuMemory?.pc ?? 0;
                  const activeSeg = simState?.mcuMemory?.segment ?? 'SETUP';
                  const vars = Object.entries(simState?.mcuMemory?.vars ?? {});
                  return (
                    <div className="h-44 grid grid-cols-1 md:grid-cols-3 gap-2">
                      <div className="md:col-span-2 overflow-y-auto rounded border border-[#222B38] bg-[#080d15] px-2.5 py-1.5 font-mono text-[11px] space-y-0.5 tabular-nums">
                        {disasm.length === 0 ? (
                          <div className="text-slate-500">Compile firmware to inspect IR instruction stream.</div>
                        ) : (
                          disasm.map((row, i) => {
                            const isCurrent = row.segment === activeSeg && row.index === activePc;
                            return (
                              <div
                                key={`${row.segment}_${row.index}_${i}`}
                                className={`flex items-center justify-between gap-2 px-1.5 py-0.5 rounded ${
                                  isCurrent ? 'bg-cyan-500/20 text-cyan-200 font-semibold' : 'text-slate-300'
                                }`}
                              >
                                <span className="truncate">
                                  {isCurrent ? '-> ' : '   '}
                                  {row.segment[0]}[{String(row.index).padStart(2, '0')}] {row.text}
                                </span>
                                <span className="text-slate-500 shrink-0">{row.cycles} cyc</span>
                              </div>
                            );
                          })
                        )}
                      </div>
                      <div className="overflow-y-auto rounded border border-[#222B38] bg-[#080d15] px-2.5 py-1.5 font-mono text-[11px] space-y-1 tabular-nums">
                        <div className="text-slate-400 uppercase text-[10px] pb-1 border-b border-slate-800">
                          SRAM Variables
                        </div>
                        {vars.length === 0 ? (
                          <div className="text-slate-600 text-[10px]">No active SRAM variables yet</div>
                        ) : (
                          vars.map(([k, v]) => (
                            <div key={k} className="flex items-center justify-between gap-2 text-slate-200 text-[10px]">
                              <span className="truncate text-slate-400">{k}</span>
                              <span className="truncate text-amber-300">{String(v)}</span>
                            </div>
                          ))
                        )}
                      </div>
                    </div>
                  );
                })()}

              {/* Tab 7: USB Hardware Flasher */}
              {bottomTab === 'hardware' && artifacts && (
                <div className="h-44 rounded border border-[#222B38] bg-[#080d15] p-3 grid grid-cols-1 lg:grid-cols-12 gap-3 overflow-y-auto text-[11px]">
                  <div className="lg:col-span-7 flex flex-col justify-between gap-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="font-semibold text-slate-100 flex items-center gap-1.5">
                          <Usb className="w-3.5 h-3.5 text-[#00979D]" />
                          <span>
                            {artifacts.meta.mcuChip} · Bootloader{' '}
                            <span className="font-mono text-cyan-300">{artifacts.meta.bootloader.toUpperCase()}</span>
                          </span>
                        </div>
                        <div className="text-[10px] font-mono text-slate-400 tabular-nums mt-0.5">
                          Web Serial:{' '}
                          <span className={webSerialSupported ? 'text-emerald-300' : 'text-amber-300'}>
                            {webSerialSupported ? 'Available' : 'Unavailable in preview iframe / browser'}
                          </span>
                          {usbStatus ? ` · ${usbStatus}` : ''}
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => void handleConnectPhysicalSerial()}
                          className={`flex items-center gap-1 px-2.5 py-1 rounded border text-[10px] font-semibold whitespace-nowrap shrink-0 cursor-pointer ${
                            usbHandle
                              ? 'border-rose-500/50 bg-rose-500/15 text-rose-200'
                              : 'border-cyan-500/45 bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-200'
                          }`}
                        >
                          {usbHandle ? <Unplug className="w-3 h-3" /> : <Plug className="w-3 h-3" />}
                          <span>{usbHandle ? 'Disconnect USB' : 'Connect USB'}</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => void handleFlashPhysicalBoard()}
                          disabled={flashingState.active}
                          className="flex items-center gap-1 px-2.5 py-1 rounded bg-[#00979D] hover:bg-[#00B2B9] disabled:opacity-50 text-white text-[10px] font-semibold whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          <Usb className="w-3 h-3" />
                          <span>
                            {flashingState.active
                              ? `Uploading ${flashingState.progressPct}%`
                              : artifacts.meta.bootloader === 'rp2040_uf2'
                                ? 'Download .uf2'
                                : 'Upload via USB'}
                          </span>
                        </button>
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2 rounded bg-[#0c1422] border border-slate-800 px-2.5 py-1.5 font-mono text-[10px] text-slate-300">
                      <span className="truncate">$ {artifacts.meta.cliFlashHint}</span>
                      <button
                        type="button"
                        onClick={() => void handleCopyCliHint()}
                        className="flex items-center gap-1 text-cyan-300 hover:text-cyan-200 shrink-0 cursor-pointer"
                      >
                        {copiedCli ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                        <span>{copiedCli ? 'Copied' : 'Copy CLI'}</span>
                      </button>
                    </div>
                  </div>

                  <div className="lg:col-span-5 overflow-y-auto">
                    <FirmwareUploadProgress
                      targetName={flashingState.targetLabel ?? `${spec.modelName} (USB)`}
                      targetChip={artifacts.meta.mcuChip}
                      stage={flashingState.stage}
                      progressPct={flashingState.progressPct}
                      active={flashingState.active}
                      error={flashingState.error}
                      logs={flashingState.logs}
                      artifactLabel={`${draftFilename || 'sketch.ino'} · ${artifacts.flashImage.length} B`}
                    />
                  </div>
                </div>
              )}

              {/* Tab 8: MP3 & Web Audio Register / Event Mapper */}
              {bottomTab === 'audio' && (
                <McuAudioMapperPanel
                  component={component}
                  simState={simState}
                  gpioPins={spec.gpioPins}
                  registerCount={spec.architecture.toLowerCase().includes('arm') ? 16 : 32}
                  onPersistMappings={(patch) => onUploadFirmware(component.id, patch, 'hot')}
                />
              )}
            </div>
          </div>

          {peripheralDrawerOpen && (
            <div
              className={
                compactDrawer
                  ? 'absolute inset-y-0 right-0 z-20 flex h-full max-w-full shadow-2xl'
                  : 'absolute lg:static inset-y-0 right-0 z-20 flex h-full max-w-full shadow-2xl lg:shadow-none shrink-0'
              }
            >
              <McuPeripheralMonitorDrawer
                open={peripheralDrawerOpen}
                boardType={boardType}
                component={component}
                simState={simState}
                simRunning={simRunning}
                onClose={() => setPeripheralDrawerOpen(false)}
              />
            </div>
          )}
        </div>
      </div>

      {terminalFloating && (
        <SerialMonitorTerminal
          mcuName={component.name}
          boardModelName={spec.modelName}
          mcuMode={mcuMode}
          lines={serialSource === 'usb' ? usbSerialLines : simSerialLines}
          partialBuffer={serialSource === 'usb' ? '' : serialBuffer}
          serialBaud={serialSource === 'usb' ? targetBaud : detectedSerialBaud}
          simRunning={simRunning}
          powered={Boolean(simState?.energized ?? component.properties.auto_power !== false)}
          cpuHalted={cpuHalted}
          cycleCount={simState?.mcuMemory?.cycleCount ?? 0}
          floating={true}
          expanded={true}
          sourceMode={serialSource}
          onSourceModeChange={(mode) => setSerialSource(mode)}
          physicalConnected={Boolean(usbHandle)}
          physicalPortLabel={usbHandle?.label}
          onSendPhysicalTx={usbHandle?.sendLine}
          onToggleFloating={() => setTerminalFloating(false)}
          onToggleExpanded={() => setTerminalExpanded((v) => !v)}
          onClear={() => {
            if (serialSource === 'usb') setUsbSerialLines([]);
            else onClearSerial?.(component.id);
          }}
        />
      )}
    </div>
  );
};
