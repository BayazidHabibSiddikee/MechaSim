import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertCircle,
  Binary,
  Check,
  CheckCircle2,
  Copy,
  Cpu,
  Database,
  Download,
  FileCode2,
  FileText,
  FolderOpen,
  HardDrive,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  Plug,
  StepForward,
  Terminal,
  Unplug,
  Upload,
  Usb,
  Wrench,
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
import { SerialMonitorTerminal } from './SerialMonitorTerminal';
import { CpuStateTracker, CpuStatusFlagsStrip } from './CpuStateTracker';
import { McuMemoryViewer } from './McuMemoryViewer';
import { McuPeripheralMonitorDrawer } from './McuPeripheralMonitorDrawer';

type EditorTabId = 'source' | 'pins' | 'hex' | 'elf';
type WorkbenchBottomTab = 'serial' | 'cpu' | 'memory' | 'cycles' | 'hardware';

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

function downloadBlob(data: BlobPart, filename: string, mime = 'application/octet-stream') {
  const blob = new Blob([data], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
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
  const [dirty, setDirty] = useState(false);
  const [uploadStatus, setUploadStatus] = useState<string | null>(null);

  const [compactDrawer, setCompactDrawer] = useState(false);
  const [peripheralDrawerOpen, setPeripheralDrawerOpen] = useState(true);
  const [activeEditorTab, setActiveEditorTab] = useState<EditorTabId>('source');
  const [bottomTab, setBottomTab] = useState<WorkbenchBottomTab>('serial');
  const [terminalFloating, setTerminalFloating] = useState(false);
  const [terminalExpanded, setTerminalExpanded] = useState(false);

  // Physical Hardware & Web Serial state
  const [serialSource, setSerialSource] = useState<'sim' | 'usb'>('sim');
  const [targetBaud, setTargetBaud] = useState<number>(115200);
  const [usbSerialLines, setUsbSerialLines] = useState<string[]>([]);
  const [usbHandle, setUsbHandle] = useState<PhysicalSerialMonitorHandle | null>(null);
  const [usbStatus, setUsbStatus] = useState<string | null>(null);
  const [flashingState, setFlashingState] = useState<{
    active: boolean;
    progressPct: number;
    stage: string;
    logs: string[];
    error: string | null;
  }>({
    active: false,
    progressPct: 0,
    stage: 'IDLE',
    logs: [],
    error: null,
  });
  const [copiedCli, setCopiedCli] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const usbHandleRef = useRef<PhysicalSerialMonitorHandle | null>(null);
  usbHandleRef.current = usbHandle;

  const compiledBundle = useMemo(() => {
    if (!boardType) return null;
    return compileFirmwareArtifacts(draftCode, boardType);
  }, [draftCode, boardType]);

  const compileResult = compiledBundle?.compileResult ?? null;
  const artifacts: CompiledFirmwareArtifacts | null = compiledBundle?.artifacts ?? null;

  // Sync draft when switching to a different MCU component or external firmware revision change
  useEffect(() => {
    if (!component || !boardType) return;
    setDraftCode(String(component.properties.uploaded_firmware ?? spec?.defaultFirmware ?? ''));
    setDraftFilename(
      String(component.properties.firmware_filename ?? presets[0]?.filename ?? 'firmware.ino')
    );
    setUploadStatus(null);
    setDirty(false);
    setActiveEditorTab('source');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [component?.id, savedRevision]);

  // Sync default baud rate when MCU executes Serial.begin(...)
  const detectedSerialBaud = simState?.mcuMemory?.serialBaud ?? 0;
  useEffect(() => {
    if (detectedSerialBaud > 0) {
      setTargetBaud(detectedSerialBaud);
    }
  }, [detectedSerialBaud]);

  // Clean up any open physical USB serial handle when closing or unmounting
  useEffect(() => {
    if (!component && usbHandleRef.current) {
      void usbHandleRef.current.close();
      setUsbHandle(null);
    }
    return () => {
      if (usbHandleRef.current) {
        void usbHandleRef.current.close();
      }
    };
  }, [component]);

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

  const simSerialLines = useMemo(() => {
    return simState?.mcuConsole ?? simState?.mcuMemory?.consoleLines ?? [];
  }, [simState]);
  const serialBuffer = simState?.mcuMemory?.serialBuffer ?? '';

  if (!component || !boardType || !spec || !compileResult) return null;

  const baseArtifactName = (draftFilename || 'firmware').replace(/\.[^.]+$/, '');
  const webSerialSupported = isWebSerialAvailable();

  const handleVerify = () => {
    setUploadStatus(
      compileResult.ok && artifacts
        ? `Build succeeded (${artifacts.flashImage.length} B Flash, ${artifacts.meta.elfMachineName}, CRC32 ${artifacts.crc32Hex})`
        : null
    );
  };

  const handleCompileAndUpload = (patchMode: McuPatchMode = 'reboot') => {
    if (!compileResult.ok || !artifacts) {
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
        ? `Hot-patched rev #${nextRev} live (${artifacts.flashImage.length} B · CRC32 ${artifacts.crc32Hex})`
        : `Flashed rev #${nextRev} (${artifacts.flashImage.length} B Flash · ${artifacts.meta.mcuChip}) to Simulation Core`
    );
  };

  const handleFlashPhysicalBoard = async () => {
    setBottomTab('hardware');
    if (!compileResult.ok || !artifacts) {
      setFlashingState({
        active: false,
        progressPct: 0,
        stage: 'ERROR',
        logs: ['Compile failed — fix firmware syntax errors before flashing hardware.'],
        error: 'Build contains errors.',
      });
      return;
    }

    if (artifacts.meta.bootloader === 'rp2040_uf2') {
      if (artifacts.uf2Bytes) {
        downloadBlob(new Uint8Array(artifacts.uf2Bytes), `${baseArtifactName}.uf2`, 'application/octet-stream');
        setFlashingState({
          active: false,
          progressPct: 100,
          stage: 'UF2_EXPORTED',
          logs: [
            `Generated RP2040 UF2 firmware image (${artifacts.uf2Bytes.length} B, family 0xE48BFF56).`,
            'Hold BOOTSEL on Raspberry Pi Pico, connect USB, and copy the downloaded .uf2 file onto RPI-RP2.',
          ],
          error: null,
        });
      }
      return;
    }

    if (usbHandle) {
      await usbHandle.close();
      setUsbHandle(null);
    }

    setFlashingState({
      active: true,
      progressPct: 2,
      stage: 'REQUEST_PORT',
      logs: [`Target: ${artifacts.meta.mcuChip} (${artifacts.meta.bootloader.toUpperCase()}) @ ${targetBaud} baud`],
      error: null,
    });

    try {
      const port = await requestPhysicalSerialPort();
      await flashArtifactsOverWebSerial(port, artifacts, targetBaud, (ev) => {
        setFlashingState((prev) => ({
          active: ev.stage !== 'DONE',
          progressPct: ev.progressPct,
          stage: ev.stage,
          logs: [...prev.logs.slice(-30), `[${ev.stage}] ${ev.message}`],
          error: null,
        }));
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setFlashingState((prev) => ({
        active: false,
        progressPct: 0,
        stage: 'ERROR',
        logs: [...prev.logs.slice(-30), `[ERROR] ${msg}`],
        error: msg,
      }));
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
    setUploadStatus(null);
    setActiveEditorTab('source');
  };

  const handleUploadFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    setDraftCode(text);
    setDraftFilename(file.name);
    setDirty(true);
    setUploadStatus(null);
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

  const flashPct = Math.min(
    100,
    Math.round((compileResult.programBytes / compileResult.maxFlashBytes) * 1000) / 10
  );
  const sramPct = Math.min(
    100,
    Math.round((compileResult.sramBytes / compileResult.maxSramBytes) * 1000) / 10
  );

  const explorerFiles: Array<{
    id: EditorTabId;
    label: string;
    subtitle: string;
    icon: React.ReactNode;
    disabled?: boolean;
  }> = [
    {
      id: 'source',
      label: `src/${draftFilename || 'firmware.ino'}`,
      subtitle: dirty ? 'modified' : 'Arduino C++',
      icon: <FileCode2 className="w-3.5 h-3.5 text-sky-400 shrink-0" />,
    },
    {
      id: 'pins',
      label: 'include/pins.h',
      subtitle: 'hardware map',
      icon: <FileText className="w-3.5 h-3.5 text-amber-300 shrink-0" />,
    },
    {
      id: 'hex',
      label: `build/${baseArtifactName}.hex`,
      subtitle: artifacts ? `${artifacts.flashImage.length} B` : 'build err',
      icon: <Binary className="w-3.5 h-3.5 text-emerald-400 shrink-0" />,
      disabled: !artifacts,
    },
    {
      id: 'elf',
      label: `build/${baseArtifactName}.elf`,
      subtitle: artifacts ? `${artifacts.elfBytes.length} B ELF32` : 'build err',
      icon: <Cpu className="w-3.5 h-3.5 text-cyan-300 shrink-0" />,
      disabled: !artifacts,
    },
  ];

  const hexDumpPreview = useMemo(() => {
    if (!artifacts) return '';
    return formatHexDump(artifacts.flashImage, artifacts.meta.flashBase, 2048);
  }, [artifacts]);

  return (
    <div
      role="dialog"
      aria-label="Embedded MCU Development Workbench"
      className={`fixed inset-0 z-50 flex ${
        compactDrawer ? 'items-center justify-end' : 'items-center justify-center p-2 sm:p-4'
      } bg-black/65 backdrop-blur-[2px]`}
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className={`${
          compactDrawer
            ? 'w-full max-w-[700px] h-full border-l'
            : 'w-full max-w-[1440px] h-full max-h-[920px] rounded-xl border'
        } bg-[var(--fs-surface-muted)] border-[var(--fs-border-strong)] shadow-2xl flex flex-col text-[var(--fs-text-1)] overflow-hidden`}
      >
        {/* Top Workbench Header */}
        <div className="h-12 px-4 border-b border-[var(--fs-border)] flex items-center justify-between gap-4 shrink-0 bg-[var(--fs-surface)]">
          <div className="flex items-center gap-3 min-w-0">
            <Cpu className="w-4 h-4 text-cyan-400 shrink-0" />
            <div className="min-w-0">
              <div className="flex items-center gap-2 min-w-0">
                <h2 className="text-sm font-semibold text-[var(--fs-text-1)] truncate">
                  {spec.modelName} — {component.name}
                </h2>
              </div>
              <div className="text-[10px] font-mono tabular-nums text-[var(--fs-text-3)] truncate">
                {artifacts?.meta.mcuChip ?? spec.architecture} · {spec.clockMhz} MHz · {spec.logicVoltage}V GPIO · Base 0x
                {(artifacts?.meta.flashBase ?? 0).toString(16).toUpperCase().padStart(8, '0')} · rev #{savedRevision}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setPeripheralDrawerOpen((v) => !v)}
              aria-pressed={peripheralDrawerOpen}
              title="Toggle live D3 Peripheral Monitor drawer (Timers, PWM, ADC)"
              className={`flex items-center gap-1 px-2.5 py-1 rounded border text-[11px] font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                peripheralDrawerOpen
                  ? 'border-cyan-500/50 bg-cyan-500/15 text-cyan-200'
                  : 'border-[var(--fs-border-strong)] bg-[var(--fs-elevated)] hover:bg-[var(--fs-elevated-hover)] text-[var(--fs-text-1)]'
              }`}
            >
              <Activity className="w-3 h-3 text-cyan-400" />
              <span>Peripherals</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setBottomTab('serial');
                setTerminalFloating((v) => !v);
              }}
              aria-pressed={terminalFloating}
              className={`flex items-center gap-1 px-2.5 py-1 rounded border text-[11px] font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                terminalFloating
                  ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-200'
                  : 'border-[var(--fs-border-strong)] bg-[var(--fs-elevated)] hover:bg-[var(--fs-elevated-hover)] text-[var(--fs-text-1)]'
              }`}
            >
              <Terminal className="w-3 h-3 text-emerald-400" />
              <span>{terminalFloating ? 'Terminal Open' : 'Serial Window'}</span>
            </button>

            {onOpenHardwareLab && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenHardwareLab(component.id);
                }}
                title="Open dedicated USB Hardware Lab & Binary Flasher page"
                className="flex items-center gap-1 px-2.5 py-1 rounded border border-cyan-500/45 bg-cyan-500/15 hover:bg-cyan-500/25 text-[11px] font-medium text-cyan-200 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Usb className="w-3 h-3 text-cyan-300" />
                <span>Hardware Lab</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setCompactDrawer((v) => !v)}
              title={compactDrawer ? 'Expand to full Embedded IDE Workbench' : 'Shrink to compact side drawer'}
              className="hidden md:flex items-center gap-1 px-2.5 py-1 rounded border border-[var(--fs-border-strong)] bg-[var(--fs-elevated)] hover:bg-[var(--fs-elevated-hover)] text-[11px] font-medium text-[var(--fs-text-2)] whitespace-nowrap shrink-0 cursor-pointer"
            >
              {compactDrawer ? <Maximize2 className="w-3 h-3" /> : <Minimize2 className="w-3 h-3" />}
              <span>{compactDrawer ? 'Full Workbench' : 'Side Drawer'}</span>
            </button>

            <span className="text-[11px] font-mono tabular-nums text-[var(--fs-text-3)] whitespace-nowrap shrink-0 hidden sm:inline">
              <span className={simRunning ? 'text-[var(--fs-ok-text)] font-semibold' : 'text-[var(--fs-text-3)]'}>
                {simRunning ? 'SIM RUN' : 'SIM IDLE'}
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

        {/* Build & Toolchain Bar */}
        <div className="px-4 py-2 border-b border-[var(--fs-border)] bg-[var(--fs-surface-alt)] flex flex-wrap items-center gap-2 shrink-0">
          <div className="flex items-center gap-1.5 flex-1 min-w-[180px] max-w-[300px]">
            <FolderOpen className="w-3.5 h-3.5 text-[var(--fs-text-3)] shrink-0" />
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
            accept=".ino,.c,.cpp,.h,.txt"
            onChange={(e) => void handleUploadFile(e)}
            className="hidden"
          />

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="flex items-center gap-1 px-2.5 py-1 rounded border border-[var(--fs-border-strong)] bg-[var(--fs-elevated)] hover:bg-[var(--fs-elevated-hover)] text-[11px] font-medium text-[var(--fs-text-1)] whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Upload className="w-3 h-3" />
            <span>Import File</span>
          </button>

          <button
            type="button"
            onClick={() => downloadBlob(draftCode, draftFilename || 'sketch.ino', 'text/plain;charset=utf-8')}
            className="flex items-center gap-1 px-2 py-1 rounded border border-[var(--fs-border-strong)] bg-[var(--fs-elevated)] hover:bg-[var(--fs-elevated-hover)] text-[11px] font-medium text-[var(--fs-text-2)] whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-3 h-3" />
            <span>.ino</span>
          </button>

          {artifacts && (
            <>
              <button
                type="button"
                onClick={() => downloadBlob(artifacts.intelHex, `${baseArtifactName}.hex`, 'text/plain;charset=utf-8')}
                title="Download compiled Intel HEX firmware image"
                className="flex items-center gap-1 px-2 py-1 rounded border border-[var(--fs-border-strong)] bg-[var(--fs-elevated)] hover:bg-[var(--fs-elevated-hover)] text-[11px] font-mono text-emerald-300 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Download className="w-3 h-3" />
                <span>.hex</span>
              </button>
              <button
                type="button"
                onClick={() => downloadBlob(new Uint8Array(artifacts.elfBytes), `${baseArtifactName}.elf`)}
                title="Download ELF32 executable binary"
                className="hidden sm:flex items-center gap-1 px-2 py-1 rounded border border-[var(--fs-border-strong)] bg-[var(--fs-elevated)] hover:bg-[var(--fs-elevated-hover)] text-[11px] font-mono text-cyan-300 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Download className="w-3 h-3" />
                <span>.elf</span>
              </button>
              <button
                type="button"
                onClick={() => downloadBlob(new Uint8Array(artifacts.flashImage), `${baseArtifactName}.bin`)}
                title="Download raw binary Flash image"
                className="hidden sm:flex items-center gap-1 px-2 py-1 rounded border border-[var(--fs-border-strong)] bg-[var(--fs-elevated)] hover:bg-[var(--fs-elevated-hover)] text-[11px] font-mono text-slate-300 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Download className="w-3 h-3" />
                <span>.bin</span>
              </button>
              {artifacts.uf2Bytes && (
                <button
                  type="button"
                  onClick={() => downloadBlob(new Uint8Array(artifacts.uf2Bytes!), `${baseArtifactName}.uf2`)}
                  title="Download RP2040 UF2 bootloader image"
                  className="flex items-center gap-1 px-2 py-1 rounded border border-emerald-500/40 bg-emerald-500/15 hover:bg-emerald-500/25 text-[11px] font-mono text-emerald-200 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Download className="w-3 h-3" />
                  <span>.uf2</span>
                </button>
              )}
            </>
          )}

          <div className="flex-1" />

          <button
            type="button"
            onClick={handleVerify}
            className="flex items-center gap-1 px-2.5 py-1 rounded border border-[var(--fs-border-strong)] bg-[var(--fs-elevated)] hover:bg-[var(--fs-elevated-hover)] text-[11px] font-semibold text-[var(--fs-text-1)] whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Wrench className="w-3 h-3" />
            <span>Verify Build</span>
          </button>

          <button
            type="button"
            onClick={() => handleCompileAndUpload('hot')}
            title="Apply compiled patch to simulated MCU SRAM without resetting state"
            className="flex items-center gap-1 px-2.5 py-1 rounded border border-cyan-500/45 bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-200 text-[11px] font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer"
          >
            <Zap className="w-3 h-3" />
            <span>Hot-Patch Sim</span>
          </button>

          <button
            type="button"
            onClick={() => handleCompileAndUpload('reboot')}
            className="flex items-center gap-1.5 px-3 py-1 rounded bg-[var(--fs-accent)] hover:bg-[var(--fs-accent-hover)] text-white text-[11px] font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer"
          >
            <Cpu className="w-3.5 h-3.5" />
            <span>{dirty ? 'Compile & Flash Sim*' : 'Compile & Flash Sim'}</span>
          </button>

          <button
            type="button"
            onClick={() => void handleFlashPhysicalBoard()}
            disabled={!compileResult.ok || flashingState.active}
            title="Flash compiled binary directly to real USB hardware via Web Serial / UF2"
            className="flex items-center gap-1.5 px-3 py-1 rounded border border-emerald-500/50 bg-emerald-600/25 hover:bg-emerald-600/40 disabled:opacity-45 text-emerald-100 text-[11px] font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer disabled:cursor-default"
          >
            <Usb className="w-3.5 h-3.5 text-emerald-300" />
            <span>{artifacts?.meta.bootloader === 'rp2040_uf2' ? 'Export .uf2 to Pico' : 'Flash USB Board'}</span>
          </button>
        </div>

        {/* Main 3-Region IDE Workspace + Peripheral Monitor Drawer */}
        <div className="relative flex-1 min-h-0 flex overflow-hidden">
          {/* Left Project & Hardware Inspector Sidebar (visible in full workbench or wide screens) */}
          {!compactDrawer && (
            <aside className="hidden md:flex w-64 shrink-0 border-r border-[var(--fs-border)] bg-[#0b111c] flex-col overflow-y-auto">
              {/* Project Files Tree */}
              <div className="p-3 border-b border-slate-800/80">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 mb-2">
                  Project &amp; Artifacts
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
                        className={`w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded text-left text-[11px] font-mono transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-default ${
                          active
                            ? 'bg-cyan-500/15 text-cyan-200 border border-cyan-500/35'
                            : 'text-slate-300 hover:bg-white/[0.04] border border-transparent'
                        }`}
                      >
                        <span className="flex items-center gap-2 min-w-0">
                          {f.icon}
                          <span className="truncate">{f.label}</span>
                        </span>
                        <span className="text-[9px] text-slate-500 shrink-0 tabular-nums">{f.subtitle}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Memory Footprint */}
              <div className="p-3 border-b border-slate-800/80 space-y-2.5 text-[10px] font-mono tabular-nums">
                <div className="text-[10px] font-sans font-semibold uppercase tracking-wider text-slate-400">
                  Target Memory Map
                </div>
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-slate-300">
                    <span>Flash ({artifacts?.meta.mcuChip ?? spec.architecture})</span>
                    <span>{flashPct}%</span>
                  </div>
                  <div className="h-1.5 rounded bg-slate-800 overflow-hidden">
                    <div className="h-full bg-emerald-400 transition-all" style={{ width: `${flashPct}%` }} />
                  </div>
                  <div className="text-[9px] text-slate-500">
                    {compileResult.programBytes} / {compileResult.maxFlashBytes} B
                    {artifacts ? ` · Image ${artifacts.flashImage.length} B` : ''}
                  </div>
                </div>

                <div className="space-y-1">
                  <div className="flex items-center justify-between text-slate-300">
                    <span>SRAM Allocation</span>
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
              <div className="p-3 space-y-3">
                <div>
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 mb-1.5">
                    Inputs (HIGH &ge; {spec.logicHighThresholdV}V)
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
                              : 'bg-[#080d16] border-slate-800 text-slate-400'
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
                    Outputs ({spec.logicVoltage}V GPIO / PWM)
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
                              : 'bg-[#080d16] border-slate-800 text-slate-400'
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
            </aside>
          )}

          {/* Right/Main Editor + Bottom Workbench Column */}
          <div className="flex-1 min-w-0 flex flex-col overflow-hidden">
            {/* Editor File Tabs */}
            <div className="h-9 px-3 border-b border-[var(--fs-border)] bg-[#0b111c] flex items-center justify-between gap-2 shrink-0 overflow-x-auto">
              <div className="flex items-center gap-1">
                {explorerFiles.map((tab) => {
                  const active = activeEditorTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      disabled={tab.disabled}
                      onClick={() => setActiveEditorTab(tab.id)}
                      className={`flex items-center gap-1.5 px-2.5 py-1 rounded-t text-[11px] font-mono whitespace-nowrap shrink-0 border-b-2 transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-default ${
                        active
                          ? 'bg-[#080d16] text-slate-100 border-cyan-400'
                          : 'text-slate-400 hover:text-slate-200 border-transparent'
                      }`}
                    >
                      {tab.icon}
                      <span>{tab.label}</span>
                    </button>
                  );
                })}
              </div>

              {artifacts && (
                <span className="text-[10px] font-mono tabular-nums text-slate-400 whitespace-nowrap shrink-0 hidden lg:inline">
                  FQBN {artifacts.meta.fqbn} · CRC32 {artifacts.crc32Hex}
                </span>
              )}
            </div>

            {/* Active Editor or Artifact Inspector */}
            <div className="flex-1 min-h-[180px] flex flex-col p-3 gap-2 overflow-hidden">
              {activeEditorTab === 'source' && (
                <McuCodeEditor
                  value={draftCode}
                  onChange={(next) => {
                    setDraftCode(next);
                    setDirty(true);
                  }}
                  errors={compileResult.errors}
                  onVerifyShortcut={handleVerify}
                  onFlashShortcut={() => handleCompileAndUpload('reboot')}
                  languageLabel={`${artifacts?.meta.mcuChip ?? spec.architecture} · C++`}
                />
              )}

              {activeEditorTab === 'pins' && (
                <div className="flex-1 min-h-0 flex flex-col rounded border border-[var(--fs-border-strong)] bg-[#080d16] overflow-hidden">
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
                  <div className="flex flex-col rounded border border-[var(--fs-border-strong)] bg-[#080d16] overflow-hidden min-h-0">
                    <div className="px-3 py-1.5 border-b border-slate-800 bg-[#0b1220] flex items-center justify-between text-[10px] font-mono text-slate-300 shrink-0">
                      <span>Intel HEX Records ({artifacts.intelHex.split('\n').length} records)</span>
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

                  <div className="flex flex-col rounded border border-[var(--fs-border-strong)] bg-[#080d16] overflow-hidden min-h-0">
                    <div className="px-3 py-1.5 border-b border-slate-800 bg-[#0b1220] flex items-center justify-between text-[10px] font-mono text-slate-300 shrink-0">
                      <span>Flash Image Binary Hexdump ({artifacts.flashImage.length} B · CRC32 {artifacts.crc32Hex})</span>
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
                  <div className="flex flex-col rounded border border-[var(--fs-border-strong)] bg-[#080d16] overflow-hidden min-h-0">
                    <div className="px-3 py-1.5 border-b border-slate-800 bg-[#0b1220] flex items-center justify-between text-[10px] font-mono text-slate-300 shrink-0">
                      <span>ELF32 Header &amp; Sections</span>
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
                        <div>Format: ELF32 Little-Endian (ET_EXEC)</div>
                        <div>Machine: {artifacts.elfSummary.machineName}</div>
                        <div>
                          Entry: 0x{artifacts.elfSummary.entryAddress.toString(16).toUpperCase().padStart(8, '0')}
                        </div>
                        <div>ELF Size: {artifacts.elfBytes.length} bytes</div>
                      </div>
                      <div className="border-t border-slate-800 pt-2">
                        <div className="text-[10px] text-slate-400 uppercase mb-1">Section Headers</div>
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

                  <div className="lg:col-span-2 flex flex-col rounded border border-[var(--fs-border-strong)] bg-[#080d16] overflow-hidden min-h-0">
                    <div className="px-3 py-1.5 border-b border-slate-800 bg-[#0b1220] text-[10px] font-mono text-slate-300 shrink-0">
                      Target Machine Disassembly ({artifacts.meta.arch.toUpperCase()} · {artifacts.disassembly.length} ops)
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

              {/* Compiler Status Banner */}
              <div
                className={`rounded border px-3 py-1.5 text-[11px] font-mono shrink-0 ${
                  compileResult.ok
                    ? 'bg-emerald-500/10 border-emerald-500/35 text-[var(--fs-ok-text)]'
                    : 'bg-rose-500/10 border-rose-500/45 text-[var(--fs-err-text)]'
                }`}
              >
                {compileResult.ok ? (
                  <div className="flex flex-wrap items-center justify-between gap-2 tabular-nums">
                    <span className="flex items-center gap-1.5 font-semibold min-w-0">
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">
                        {uploadStatus ??
                          `Compiled ${artifacts?.meta.mcuChip ?? ''} (${artifacts?.flashImage.length ?? 0} B binary, CRC32 ${artifacts?.crc32Hex ?? ''})`}
                      </span>
                    </span>
                    <span className="text-[10px] text-slate-300 shrink-0">
                      Flash {compileResult.programBytes}/{compileResult.maxFlashBytes} B ({flashPct}%) · SRAM{' '}
                      {compileResult.sramBytes}/{compileResult.maxSramBytes} B ({sramPct}%)
                    </span>
                  </div>
                ) : (
                  <div className="space-y-0.5 max-h-16 overflow-y-auto">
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

              {mcuMode !== 'firmware' && (
                <div className="rounded border border-amber-500/40 bg-amber-500/10 px-3 py-1 text-[11px] text-amber-200 shrink-0">
                  Simulated board mode is currently <span className="font-mono font-semibold">{mcuMode}</span>. Click{' '}
                  <span className="font-semibold">Compile &amp; Flash Sim</span> to execute your C++ firmware in the simulation.
                </div>
              )}
            </div>

            {/* Bottom Docked Panel: Serial Monitor Terminal / CPU Cycle Debugger / Hardware Flasher */}
            <div className="border-t border-[var(--fs-border)] bg-[var(--fs-surface-alt)] px-3 py-2 space-y-2 shrink-0">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setBottomTab('serial')}
                    className={`flex items-center gap-1.5 px-2.5 py-1 rounded text-[10px] uppercase tracking-wider font-semibold whitespace-nowrap shrink-0 cursor-pointer ${
                      bottomTab === 'serial'
                        ? 'bg-[var(--fs-elevated)] text-emerald-300 border border-[var(--fs-border-strong)]'
                        : 'text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)]'
                    }`}
                  >
                    <Terminal className="w-3 h-3 text-emerald-400" />
                    <span>
                      Serial Monitor ({serialSource === 'usb' ? usbSerialLines.length : simSerialLines.length})
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setBottomTab('cpu')}
                    className={`flex items-center gap-1.5 px-2.5 py-1 rounded text-[10px] uppercase tracking-wider font-semibold whitespace-nowrap shrink-0 cursor-pointer ${
                      bottomTab === 'cpu'
                        ? 'bg-[var(--fs-elevated)] text-cyan-300 border border-[var(--fs-border-strong)]'
                        : 'text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)]'
                    }`}
                  >
                    <Cpu className="w-3 h-3 text-cyan-400" />
                    <span>CPU State (R0–R31)</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setBottomTab('memory')}
                    className={`flex items-center gap-1.5 px-2.5 py-1 rounded text-[10px] uppercase tracking-wider font-semibold whitespace-nowrap shrink-0 cursor-pointer ${
                      bottomTab === 'memory'
                        ? 'bg-[var(--fs-elevated)] text-indigo-300 border border-[var(--fs-border-strong)]'
                        : 'text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)]'
                    }`}
                  >
                    <Database className="w-3 h-3 text-indigo-400" />
                    <span>Memory Viewer</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setBottomTab('cycles')}
                    className={`flex items-center gap-1.5 px-2.5 py-1 rounded text-[10px] uppercase tracking-wider font-semibold whitespace-nowrap shrink-0 cursor-pointer ${
                      bottomTab === 'cycles'
                        ? 'bg-[var(--fs-elevated)] text-sky-300 border border-[var(--fs-border-strong)]'
                        : 'text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)]'
                    }`}
                  >
                    <Zap className="w-3 h-3 text-sky-400" />
                    <span>Disasm &amp; SRAM</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setBottomTab('hardware')}
                    className={`flex items-center gap-1.5 px-2.5 py-1 rounded text-[10px] uppercase tracking-wider font-semibold whitespace-nowrap shrink-0 cursor-pointer ${
                      bottomTab === 'hardware'
                        ? 'bg-[var(--fs-elevated)] text-amber-300 border border-[var(--fs-border-strong)]'
                        : 'text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)]'
                    }`}
                  >
                    <HardDrive className="w-3 h-3 text-amber-400" />
                    <span>Hardware Target &amp; Flasher</span>
                  </button>
                </div>

                {/* Live CPU Cycle, Register Strip & Core Controls */}
                <div className="flex items-center gap-2 text-[10px] font-mono tabular-nums">
                  <CpuStatusFlagsStrip
                    boardType={boardType}
                    mcuMemory={simState?.mcuMemory}
                    onOpenCpuTab={() => setBottomTab('cpu')}
                  />

                  <span className="text-[var(--fs-text-3)] hidden sm:inline">
                    CORE{' '}
                    <span className={cpuHalted ? 'text-amber-300 font-semibold' : 'text-emerald-300 font-semibold'}>
                      {simState?.mcuMemory?.phase ?? (simRunning ? 'READY' : 'IDLE')}
                    </span>{' '}
                    · {simState?.mcuMemory?.segment ?? 'SETUP'}[{simState?.mcuMemory?.pc ?? 0}] · CYC{' '}
                    {simState?.mcuMemory?.cycleCount ?? 0} · {workerActive ? 'Parallel Worker' : 'Sync'}
                  </span>

                  {onToggleHalt && (
                    <button
                      type="button"
                      onClick={() => onToggleHalt(component.id, !cpuHalted)}
                      className="flex items-center gap-1 px-2 py-0.5 rounded border border-[var(--fs-border-strong)] bg-[var(--fs-elevated)] hover:bg-[var(--fs-elevated-hover)] text-[var(--fs-text-1)] cursor-pointer"
                    >
                      {cpuHalted ? (
                        <Play className="w-2.5 h-2.5 text-emerald-400" />
                      ) : (
                        <Pause className="w-2.5 h-2.5 text-amber-400" />
                      )}
                      <span>{cpuHalted ? 'Resume' : 'Halt'}</span>
                    </button>
                  )}

                  {onStepInstruction && (
                    <button
                      type="button"
                      onClick={() => onStepInstruction(component.id)}
                      className="flex items-center gap-1 px-2 py-0.5 rounded border border-[var(--fs-border-strong)] bg-[var(--fs-elevated)] hover:bg-[var(--fs-elevated-hover)] text-[var(--fs-text-1)] cursor-pointer"
                    >
                      <StepForward className="w-2.5 h-2.5 text-cyan-400" />
                      <span>Step Instr</span>
                    </button>
                  )}
                </div>
              </div>

              {bottomTab === 'serial' &&
                (terminalFloating ? (
                  <div className="rounded border border-dashed border-[var(--fs-border-strong)] bg-[#080d15] px-3 py-3 flex items-center justify-between gap-3 text-[11px]">
                    <span className="text-slate-400">
                      Serial Monitor Terminal is open in a detached window (
                      {serialSource === 'usb' ? usbSerialLines.length : simSerialLines.length} lines).
                    </span>
                    <button
                      type="button"
                      onClick={() => setTerminalFloating(false)}
                      className="px-2.5 py-1 rounded border border-[var(--fs-border-strong)] bg-[var(--fs-elevated)] hover:bg-[var(--fs-elevated-hover)] text-slate-200 text-[10px] font-medium whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Dock Back Here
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

              {bottomTab === 'cycles' &&
                (() => {
                  const disasm =
                    simState?.mcuDisassembly ??
                    (compileResult.program ? buildProgramDisassembly(compileResult.program) : []);
                  const activePc = simState?.mcuMemory?.pc ?? 0;
                  const activeSeg = simState?.mcuMemory?.segment ?? 'SETUP';
                  const vars = Object.entries(simState?.mcuMemory?.vars ?? {});
                  return (
                    <div className={`${terminalExpanded ? 'h-64' : 'h-44'} grid grid-cols-1 md:grid-cols-3 gap-2`}>
                      <div className="md:col-span-2 overflow-y-auto rounded border border-[var(--fs-border-strong)] bg-[#080d15] px-2.5 py-1.5 font-mono text-[11px] space-y-0.5 tabular-nums">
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
                      <div className="overflow-y-auto rounded border border-[var(--fs-border-strong)] bg-[#080d15] px-2.5 py-1.5 font-mono text-[11px] space-y-1 tabular-nums">
                        <div className="text-slate-400 uppercase text-[10px] pb-1 border-b border-slate-800">
                          SRAM Registers &amp; Variables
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

              {bottomTab === 'hardware' && artifacts && (
                <div className="h-44 rounded border border-[var(--fs-border-strong)] bg-[#080d15] p-3 flex flex-col justify-between gap-2 overflow-y-auto text-[11px]">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="space-y-0.5">
                      <div className="font-semibold text-slate-100 flex items-center gap-2">
                        <Usb className="w-3.5 h-3.5 text-emerald-400" />
                        <span>
                          Physical Board Target: {artifacts.meta.mcuChip} · Protocol{' '}
                          <span className="font-mono text-cyan-300">{artifacts.meta.bootloader.toUpperCase()}</span>
                        </span>
                      </div>
                      <div className="text-[10px] font-mono text-slate-400 tabular-nums">
                        Web Serial API:{' '}
                        <span className={webSerialSupported ? 'text-emerald-300' : 'text-amber-300'}>
                          {webSerialSupported ? 'Supported in this browser' : 'Unavailable (sandboxed iframe / non-Chromium browser)'}
                        </span>
                        {artifacts.meta.deviceSignature && (
                          <>
                            {' · Signature '}
                            {artifacts.meta.deviceSignature
                              .map((b) => `0x${b.toString(16).toUpperCase().padStart(2, '0')}`)
                              .join(' ')}
                          </>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-2 flex-wrap">
                      <label className="flex items-center gap-1.5 text-[10px] font-mono text-slate-300">
                        <span>Baud:</span>
                        <select
                          value={targetBaud}
                          onChange={(e) => setTargetBaud(Number(e.target.value))}
                          className="bg-[#0b1220] border border-slate-700 rounded px-1.5 py-0.5 text-[10px] text-slate-100 cursor-pointer"
                        >
                          <option value={9600}>9600</option>
                          <option value={57600}>57600</option>
                          <option value={115200}>115200</option>
                          <option value={230400}>230400</option>
                        </select>
                      </label>

                      <button
                        type="button"
                        onClick={() => void handleConnectPhysicalSerial()}
                        className={`flex items-center gap-1 px-2.5 py-1 rounded border text-[10px] font-semibold cursor-pointer ${
                          usbHandle
                            ? 'border-rose-500/50 bg-rose-500/15 text-rose-200'
                            : 'border-cyan-500/45 bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-200'
                        }`}
                      >
                        {usbHandle ? <Unplug className="w-3 h-3" /> : <Plug className="w-3 h-3" />}
                        <span>{usbHandle ? 'Disconnect USB Serial' : 'Connect USB Serial Monitor'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => void handleFlashPhysicalBoard()}
                        disabled={flashingState.active}
                        className="flex items-center gap-1 px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-[10px] font-semibold cursor-pointer"
                      >
                        <Usb className="w-3 h-3" />
                        <span>
                          {flashingState.active
                            ? `Flashing ${flashingState.progressPct}%`
                            : artifacts.meta.bootloader === 'rp2040_uf2'
                              ? 'Download .uf2 Image'
                              : 'Flash Connected Board'}
                        </span>
                      </button>
                    </div>
                  </div>

                  {/* CLI Flash Fallback Command */}
                  <div className="flex items-center justify-between gap-2 rounded bg-[#0c1422] border border-slate-800 px-2.5 py-1 font-mono text-[10px] text-slate-300">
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

                  {/* Real Hardware Progress / Error Log */}
                  <div className="flex-1 min-h-0 overflow-y-auto rounded bg-[#05080f] border border-slate-800/90 px-2.5 py-1.5 font-mono text-[10px] space-y-0.5">
                    {flashingState.logs.length === 0 && !usbStatus ? (
                      <div className="text-slate-500">
                        Ready to flash real hardware over Web Serial ({artifacts.meta.bootloader}) or download .hex / .elf / .bin / .uf2 build artifacts.
                      </div>
                    ) : (
                      <>
                        {usbStatus && <div className="text-cyan-300">{usbStatus}</div>}
                        {flashingState.logs.map((ln, idx) => (
                          <div
                            key={idx}
                            className={ln.startsWith('[ERROR]') ? 'text-rose-300' : 'text-emerald-300/90'}
                          >
                            {ln}
                          </div>
                        ))}
                      </>
                    )}
                  </div>
                </div>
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
