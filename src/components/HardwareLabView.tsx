import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertCircle,
  AlertTriangle,
  Binary,
  Check,
  CheckCircle2,
  Copy,
  Cpu,
  Download,
  FileCode2,
  FolderOpen,
  Gauge,
  HardDrive,
  Play,
  Plug,
  Radio,
  RefreshCw,
  RotateCcw,
  Send,
  SlidersHorizontal,
  Terminal,
  Trash2,
  Unplug,
  Upload,
  Usb,
  Wrench,
  Zap,
} from 'lucide-react';
import {
  CircuitComponent,
  ComponentSimState,
  SimulationSnapshot,
} from '../types/circuit';
import {
  MCU_BOARD_SPECS,
  McuBoardType,
  isMcuBoardType,
} from '../engine/mcuEngine';
import { MCU_SKETCH_PRESETS } from '../engine/mcuFirmwareCompiler';
import { McuPatchMode } from '../engine/mcuCycleSimulator';
import {
  CompiledFirmwareArtifacts,
  MCU_TARGET_BINARY_META,
  ParsedExternalFirmware,
  compileFirmwareArtifacts,
  formatHexDump,
  parseExternalFirmwareFile,
} from '../engine/firmwareArtifacts';
import {
  BootloaderProbeResult,
  PhysicalSerialMonitorHandle,
  WebSerialPortLike,
  flashArtifactsOverWebSerial,
  flashBinaryImageOverWebSerial,
  getAuthorizedSerialPorts,
  identifyUsbSerialDevice,
  isRunningInRestrictedIframe,
  isWebSerialAvailable,
  openPhysicalSerialMonitor,
  probeHardwareBootloader,
  pulseBoardReset,
  requestPhysicalSerialPort,
} from '../core/mcu/webSerialFlasher';
import {
  EFFICIENCY_BIAS_MAX_PCT,
  EFFICIENCY_BIAS_MIN_PCT,
  EFFICIENCY_TOLERANCE_MAX_PCT,
  HardwareRealismConfig,
  REALISM_PRESETS,
  adjustEfficiencyBias,
  buildRealismConfigFromPreset,
  resolveComponentEfficiency,
} from '../engine/efficiencySystem';
import { McuCodeEditor } from './McuCodeEditor';

interface HardwareLabViewProps {
  components: CircuitComponent[];
  simSnapshot: SimulationSnapshot | null;
  simRunning: boolean;
  selectedMcuId: string | null;
  hardwareRealism: HardwareRealismConfig;
  onSelectMcuId: (id: string | null) => void;
  onUpdateComponentProperties: (
    compId: string,
    patch: Record<string, number | string | boolean>
  ) => void;
  onUploadMcuFirmware: (
    compId: string,
    patch: Record<string, number | string | boolean>,
    patchMode?: McuPatchMode
  ) => void;
  onClearMcuSerial: (compId: string) => void;
  onUpdateHardwareRealism: (config: HardwareRealismConfig) => void;
  onOpenSimCanvas?: () => void;
  onStatus?: (msg: string) => void;
}

type FirmwareSourceTab = 'sketch' | 'binary';
type SerialViewTab = 'usb' | 'sim' | 'plotter' | 'pins';

const ALL_MCU_BOARD_TYPES = Object.keys(MCU_BOARD_SPECS) as McuBoardType[];
const PLOT_COLORS = ['#38bdf8', '#34d399', '#fbbf24', '#f472b6'];

interface PlotSample {
  seq: number;
  values: number[];
}

function extractPlotValues(line: string): number[] {
  const matches = line.match(/-?\d+(?:\.\d+)?/g);
  if (!matches || matches.length === 0) return [];
  const nums = matches
    .map((m) => Number(m))
    .filter((n) => Number.isFinite(n))
    .slice(0, 4);
  return nums;
}

function downloadBlob(data: Uint8Array | string, filename: string, mime = 'application/octet-stream') {
  const part: BlobPart = typeof data === 'string' ? data : new Uint8Array(data).buffer;
  const blob = new Blob([part], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function buildPinsHeaderText(boardType: McuBoardType): string {
  const spec = MCU_BOARD_SPECS[boardType];
  const meta = MCU_TARGET_BINARY_META[boardType];
  const pinLines = spec.pins
    .filter((p) => p.role === 'gpio' || p.role === 'adc' || p.role === 'pwm' || p.role === 'led')
    .map((p) => `#define PIN_${p.label.replace(/[^A-Za-z0-9]/g, '_')} ${p.physicalPin}`)
    .join('\n');
  return [
    `// Auto-generated pinout header for ${spec.modelName}`,
    `// Target MCU: ${meta.mcuChip} · FQBN: ${meta.fqbn}`,
    `#pragma once`,
    `#define F_CPU ${spec.clockMhz * 1_000_000}UL`,
    `#define LOGIC_VOLTAGE_MV ${Math.round(spec.logicVoltage * 1000)}`,
    '',
    pinLines,
    '',
  ].join('\n');
}

export const HardwareLabView: React.FC<HardwareLabViewProps> = ({
  components,
  simSnapshot,
  simRunning,
  selectedMcuId,
  hardwareRealism,
  onSelectMcuId,
  onUpdateComponentProperties,
  onUploadMcuFirmware,
  onClearMcuSerial,
  onUpdateHardwareRealism,
  onOpenSimCanvas,
  onStatus,
}) => {
  const mcuComponents = useMemo(
    () => components.filter((c) => isMcuBoardType(c.type)),
    [components]
  );

  const linkedMcu = useMemo(() => {
    if (!selectedMcuId) return null;
    return mcuComponents.find((c) => c.id === selectedMcuId) ?? null;
  }, [mcuComponents, selectedMcuId]);

  const [standaloneBoard, setStandaloneBoard] = useState<McuBoardType>('esp32_devkit');

  useEffect(() => {
    if (selectedMcuId && !mcuComponents.some((c) => c.id === selectedMcuId)) {
      onSelectMcuId(mcuComponents[0]?.id ?? null);
    }
  }, [mcuComponents, selectedMcuId, onSelectMcuId]);

  const boardType: McuBoardType =
    linkedMcu && isMcuBoardType(linkedMcu.type) ? linkedMcu.type : standaloneBoard;
  const spec = MCU_BOARD_SPECS[boardType];
  const meta = MCU_TARGET_BINARY_META[boardType];
  const presets = MCU_SKETCH_PRESETS[boardType] ?? [];
  const simState: ComponentSimState | undefined = linkedMcu
    ? simSnapshot?.componentStates[linkedMcu.id]
    : undefined;

  const [firmwareTab, setFirmwareTab] = useState<FirmwareSourceTab>('sketch');
  const [showPinsHeader, setShowPinsHeader] = useState(false);
  const [draftCode, setDraftCode] = useState<string>(() =>
    String(linkedMcu?.properties.uploaded_firmware ?? spec.defaultFirmware)
  );
  const [draftFilename, setDraftFilename] = useState<string>(() =>
    String(linkedMcu?.properties.firmware_filename ?? presets[0]?.filename ?? 'sketch.ino')
  );

  // Sync draft code/filename when switching linked MCU or board
  const linkedRev = Number(linkedMcu?.properties.firmware_revision ?? 0);
  useEffect(() => {
    if (linkedMcu && isMcuBoardType(linkedMcu.type)) {
      const mSpec = MCU_BOARD_SPECS[linkedMcu.type];
      const mPresets = MCU_SKETCH_PRESETS[linkedMcu.type] ?? [];
      setDraftCode(String(linkedMcu.properties.uploaded_firmware ?? mSpec.defaultFirmware));
      setDraftFilename(
        String(linkedMcu.properties.firmware_filename ?? mPresets[0]?.filename ?? 'sketch.ino')
      );
    } else {
      const sSpec = MCU_BOARD_SPECS[standaloneBoard];
      const sPresets = MCU_SKETCH_PRESETS[standaloneBoard] ?? [];
      setDraftCode(sSpec.defaultFirmware);
      setDraftFilename(sPresets[0]?.filename ?? 'sketch.ino');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [linkedMcu?.id, linkedRev, standaloneBoard]);

  const compiledBundle = useMemo(
    () => compileFirmwareArtifacts(draftCode, boardType),
    [draftCode, boardType]
  );
  const compileResult = compiledBundle.compileResult;
  const artifacts: CompiledFirmwareArtifacts | null = compiledBundle.artifacts;

  // External binary upload state (.bin / .hex / .uf2 / .elf)
  const [externalFw, setExternalFw] = useState<ParsedExternalFirmware | null>(null);
  const [externalFwError, setExternalFwError] = useState<string | null>(null);
  const [customFlashOffsetHex, setCustomFlashOffsetHex] = useState<string>(
    `0x${(boardType === 'esp8266_nodemcu' ? 0x00000 : meta.bootloader === 'esp_slip' ? 0x10000 : meta.flashBase).toString(16)}`
  );

  useEffect(() => {
    const defOff =
      meta.bootloader === 'esp_slip'
        ? boardType === 'esp8266_nodemcu'
          ? 0x00000
          : 0x10000
        : meta.flashBase;
    setCustomFlashOffsetHex(`0x${defOff.toString(16)}`);
  }, [boardType, meta.bootloader, meta.flashBase]);

  // Web Serial + USB Hardware state
  const webSerialAvailable = isWebSerialAvailable();
  const restrictedIframe = isRunningInRestrictedIframe();
  const [authorizedPorts, setAuthorizedPorts] = useState<WebSerialPortLike[]>([]);
  const [selectedPortIdx, setSelectedPortIdx] = useState<number>(0);
  const [baudRate, setBaudRate] = useState<number>(meta.defaultBaud || 115200);
  const [probeResult, setProbeResult] = useState<BootloaderProbeResult | null>(null);
  const [flashState, setFlashState] = useState<{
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

  const [serialHandle, setSerialHandle] = useState<PhysicalSerialMonitorHandle | null>(null);
  const serialHandleRef = useRef<PhysicalSerialMonitorHandle | null>(null);
  serialHandleRef.current = serialHandle;

  const [usbSerialLines, setUsbSerialLines] = useState<string[]>([]);
  const [serialViewTab, setSerialViewTab] = useState<SerialViewTab>('usb');
  const [txInput, setTxInput] = useState('');
  const [plotSamples, setPlotSamples] = useState<PlotSample[]>([]);
  const plotSeqRef = useRef(0);
  const [copiedCli, setCopiedCli] = useState(false);

  const sketchFileRef = useRef<HTMLInputElement>(null);
  const binaryFileRef = useRef<HTMLInputElement>(null);
  const usbScrollRef = useRef<HTMLDivElement>(null);

  const refreshAuthorizedPorts = useCallback(async () => {
    const ports = await getAuthorizedSerialPorts();
    setAuthorizedPorts(ports);
    setSelectedPortIdx((idx) => (ports.length === 0 ? 0 : Math.min(idx, ports.length - 1)));
  }, []);

  useEffect(() => {
    void refreshAuthorizedPorts();
  }, [refreshAuthorizedPorts]);

  useEffect(() => {
    return () => {
      if (serialHandleRef.current) {
        void serialHandleRef.current.close();
      }
    };
  }, []);

  useEffect(() => {
    if (usbScrollRef.current) {
      usbScrollRef.current.scrollTop = usbScrollRef.current.scrollHeight;
    }
  }, [usbSerialLines, serialViewTab]);

  const appendFlashLog = useCallback((msg: string) => {
    const stamp = new Date().toLocaleTimeString([], { hour12: false });
    setFlashState((prev) => ({
      ...prev,
      logs: [...prev.logs.slice(-49), `[${stamp}] ${msg}`],
    }));
  }, []);

  const ingestSerialLine = useCallback((line: string) => {
    setUsbSerialLines((prev) => [...prev.slice(-249), line]);
    const vals = extractPlotValues(line);
    if (vals.length > 0) {
      plotSeqRef.current += 1;
      const seq = plotSeqRef.current;
      setPlotSamples((prev) => [...prev.slice(-99), { seq, values: vals }]);
    }
  }, []);

  const ensureSelectedPort = async (): Promise<WebSerialPortLike> => {
    const existing = authorizedPorts[selectedPortIdx];
    if (existing) return existing;
    const port = await requestPhysicalSerialPort();
    await refreshAuthorizedPorts();
    return port;
  };

  const handlePairUsbPort = async () => {
    try {
      const port = await requestPhysicalSerialPort();
      const ports = await getAuthorizedSerialPorts();
      setAuthorizedPorts(ports.length > 0 ? ports : [port]);
      const matchIdx = ports.findIndex((p) => p === port);
      setSelectedPortIdx(matchIdx >= 0 ? matchIdx : Math.max(0, ports.length - 1));
      const info = identifyUsbSerialDevice(port.getInfo?.());
      appendFlashLog(`Paired USB port: ${info.label}`);
      onStatus?.(`Paired USB device: ${info.label}`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setFlashState((prev) => ({ ...prev, error: msg }));
      appendFlashLog(`Pair error: ${msg}`);
    }
  };

  const handleProbeBootloader = async () => {
    setProbeResult(null);
    setFlashState((prev) => ({ ...prev, active: true, stage: 'PROBE', error: null }));
    try {
      if (serialHandleRef.current) {
        await serialHandleRef.current.close();
        setSerialHandle(null);
      }
      const port = await ensureSelectedPort();
      appendFlashLog(`Probing ${meta.mcuChip} bootloader (${meta.bootloader}) @ ${baudRate} baud...`);
      const res = await probeHardwareBootloader(port, meta, baudRate);
      setProbeResult(res);
      appendFlashLog(`Bootloader OK: ${res.chipDescription} — ${res.details}`);
      setFlashState((prev) => ({ ...prev, active: false, stage: 'READY', progressPct: 100 }));
      onStatus?.(`Detected ${res.chipDescription}`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setFlashState((prev) => ({ ...prev, active: false, stage: 'ERROR', error: msg }));
      appendFlashLog(`Probe failed: ${msg}`);
    }
  };

  const parseFlashOffset = (): number | undefined => {
    const trimmed = customFlashOffsetHex.trim();
    if (!trimmed) return undefined;
    const parsed = Number.parseInt(trimmed, trimmed.toLowerCase().startsWith('0x') ? 16 : 10);
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : undefined;
  };

  const handleFlashHardware = async () => {
    setFlashState({
      active: true,
      progressPct: 4,
      stage: 'PREPARE',
      logs: [`Preparing ${firmwareTab === 'binary' ? 'external binary' : 'compiled sketch'} for ${spec.modelName}...`],
      error: null,
    });

    try {
      if (firmwareTab === 'binary' && !externalFw) {
        throw new Error('Upload a .bin, .hex, .uf2, or .elf firmware file first.');
      }
      if (firmwareTab === 'sketch' && (!compileResult.ok || !artifacts)) {
        throw new Error('Fix sketch compiler errors before flashing real hardware.');
      }

      if (meta.bootloader === 'rp2040_uf2') {
        if (firmwareTab === 'sketch' && artifacts?.uf2Bytes) {
          downloadBlob(artifacts.uf2Bytes, `${(draftFilename || 'firmware').replace(/\.[^.]+$/, '')}.uf2`);
          throw new Error(
            'RP2040 uses USB Mass Storage (RPI-RP2). Downloaded .uf2 file — hold BOOTSEL, plug USB, and drop onto RPI-RP2 drive.'
          );
        }
        throw new Error('RP2040 flashes by copying a .uf2 file onto the RPI-RP2 USB mass storage drive.');
      }

      if (serialHandleRef.current) {
        await serialHandleRef.current.close();
        setSerialHandle(null);
      }

      const port = await ensureSelectedPort();
      const offsetOpt = parseFlashOffset();

      if (firmwareTab === 'binary' && externalFw) {
        await flashBinaryImageOverWebSerial(
          port,
          meta,
          externalFw.flashImage,
          baudRate,
          (ev) => {
            setFlashState((prev) => ({
              ...prev,
              progressPct: ev.progressPct,
              stage: ev.stage,
              logs: [...prev.logs.slice(-49), `[${ev.stage}] ${ev.message}`],
            }));
          },
          { flashOffset: offsetOpt ?? externalFw.baseAddress }
        );
      } else if (artifacts) {
        await flashArtifactsOverWebSerial(
          port,
          artifacts,
          baudRate,
          (ev) => {
            setFlashState((prev) => ({
              ...prev,
              progressPct: ev.progressPct,
              stage: ev.stage,
              logs: [...prev.logs.slice(-49), `[${ev.stage}] ${ev.message}`],
            }));
          },
          offsetOpt !== undefined ? { flashOffset: offsetOpt } : undefined
        );
      }

      setFlashState((prev) => ({ ...prev, active: false, progressPct: 100, stage: 'DONE' }));
      onStatus?.(`Flashed firmware to physical ${spec.modelName}`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setFlashState((prev) => ({
        ...prev,
        active: false,
        stage: 'ERROR',
        error: msg,
        logs: [...prev.logs.slice(-49), `[ERROR] ${msg}`],
      }));
    }
  };

  const handleToggleSerialMonitor = async () => {
    if (serialHandle) {
      await serialHandle.close();
      setSerialHandle(null);
      appendFlashLog('Closed USB Serial Monitor.');
      return;
    }

    try {
      const port = await ensureSelectedPort();
      const handle = await openPhysicalSerialMonitor(
        port,
        baudRate,
        (line) => ingestSerialLine(line),
        (errMsg) => appendFlashLog(`Serial RX error: ${errMsg}`)
      );
      setSerialHandle(handle);
      setSerialViewTab('usb');
      appendFlashLog(`Opened Serial Monitor (${handle.label} @ ${baudRate} baud)`);
      onStatus?.(`Serial Monitor connected @ ${baudRate} baud`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setFlashState((prev) => ({ ...prev, error: msg }));
      appendFlashLog(`Serial open failed: ${msg}`);
    }
  };

  const handleResetHardware = async () => {
    try {
      if (serialHandle) {
        await serialHandle.sendResetPulse('run');
        appendFlashLog('Sent DTR/RTS reset pulse over open serial stream.');
        return;
      }
      const port = await ensureSelectedPort();
      await port.open({ baudRate, dataBits: 8, stopBits: 1, parity: 'none' });
      try {
        await pulseBoardReset(port, 'run');
        appendFlashLog('Sent DTR/RTS hardware reset pulse.');
      } finally {
        await port.close().catch(() => {});
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      appendFlashLog(`Reset failed: ${msg}`);
    }
  };

  const handleSendSerialTx = async (overrideText?: string) => {
    const text = (overrideText ?? txInput).trim();
    if (!text) return;
    if (!serialHandle) {
      appendFlashLog('Connect USB Serial Monitor before transmitting.');
      return;
    }
    try {
      await serialHandle.sendLine(text);
      ingestSerialLine(`> ${text}`);
      if (!overrideText) setTxInput('');
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      appendFlashLog(`TX error: ${msg}`);
    }
  };

  const handleFlashToSim = (patchMode: McuPatchMode) => {
    if (!linkedMcu || !compileResult.ok || !artifacts) return;
    const nextRev = Number(linkedMcu.properties.firmware_revision ?? 1) + 1;
    onUploadMcuFirmware(
      linkedMcu.id,
      {
        uploaded_firmware: draftCode,
        firmware_filename: draftFilename || 'sketch.ino',
        firmware_revision: nextRev,
        patch_mode: patchMode,
        mode: 'firmware',
      },
      patchMode
    );
    appendFlashLog(
      `${patchMode === 'hot' ? 'Hot-patched' : 'Flashed'} rev #${nextRev} (${artifacts.flashImage.length} B) to circuit MCU ${linkedMcu.name}`
    );
  };

  const handleImportSketchFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    setDraftCode(text);
    setDraftFilename(file.name);
    setFirmwareTab('sketch');
    e.target.value = '';
  };

  const handleImportBinaryFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const buf = await file.arrayBuffer();
      const parsed = parseExternalFirmwareFile(file.name, new Uint8Array(buf), boardType);
      setExternalFw(parsed);
      setExternalFwError(null);
      setCustomFlashOffsetHex(`0x${parsed.baseAddress.toString(16)}`);
      setFirmwareTab('binary');
      appendFlashLog(`Loaded external binary: ${parsed.summary}`);
    } catch (err) {
      setExternalFw(null);
      setExternalFwError(err instanceof Error ? err.message : String(err));
    }
    e.target.value = '';
  };

  // Real-life efficiency telemetry for the selected/previewed MCU
  const previewMcuComp = useMemo<CircuitComponent>(() => {
    if (linkedMcu) return linkedMcu;
    return {
      id: `hw_preview_${boardType}`,
      type: boardType,
      name: spec.modelName,
      x: 0,
      y: 0,
      width: spec.defaultSize[0],
      height: spec.defaultSize[1],
      rotation: 0,
      properties: {
        efficiency: 90,
        efficiency_tolerance: hardwareRealism.globalTolerancePct,
        efficiency_bias: hardwareRealism.globalBiasPct,
      },
    };
  }, [linkedMcu, boardType, spec.modelName, spec.defaultSize, hardwareRealism.globalTolerancePct, hardwareRealism.globalBiasPct]);

  const resolvedMcuEff = useMemo(
    () =>
      resolveComponentEfficiency(
        previewMcuComp,
        90,
        hardwareRealism,
        simSnapshot?.time ?? 0,
        simRunning ? 0.35 : 0
      ),
    [previewMcuComp, hardwareRealism, simSnapshot?.time, simRunning]
  );

  const effectiveCoreVolt = spec.logicVoltage * resolvedMcuEff.voltageFactor;
  const predictedBrownout =
    Boolean(simState?.brownout) || effectiveCoreVolt < spec.logicVoltage * 0.72;

  const simSerialLines = useMemo(
    () => simState?.mcuConsole ?? simState?.mcuMemory?.consoleLines ?? [],
    [simState]
  );

  const selectedPort = authorizedPorts[selectedPortIdx] ?? null;
  const selectedPortDesc = selectedPort
    ? identifyUsbSerialDevice(selectedPort.getInfo?.())
    : null;

  const activeHexDump = useMemo(() => {
    if (firmwareTab === 'binary' && externalFw) {
      return formatHexDump(externalFw.flashImage, externalFw.baseAddress, 512);
    }
    if (artifacts) {
      return formatHexDump(artifacts.flashImage, artifacts.meta.flashBase, 512);
    }
    return '';
  }, [firmwareTab, externalFw, artifacts]);

  const baseName = (draftFilename || 'firmware').replace(/\.[^.]+$/, '');

  return (
    <div className="flex-1 min-w-0 min-h-0 flex flex-col bg-[var(--fs-bg)] text-[var(--fs-text-1)] overflow-hidden">
      <input
        ref={sketchFileRef}
        type="file"
        accept=".ino,.cpp,.c,.h,.txt"
        onChange={handleImportSketchFile}
        className="hidden"
      />
      <input
        ref={binaryFileRef}
        type="file"
        accept=".bin,.hex,.uf2,.elf"
        onChange={handleImportBinaryFile}
        className="hidden"
      />

      {/* Top Target & Hardware Mode Bar */}
      <div className="px-4 py-2.5 bg-[var(--fs-surface)] border-b border-[var(--fs-border)] flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div className="flex flex-wrap items-center gap-2.5 min-w-0">
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 rounded-md bg-cyan-500/15 border border-cyan-500/40 flex items-center justify-center shrink-0">
              <Usb className="w-4 h-4 text-cyan-300" />
            </div>
            <div>
              <div className="text-xs font-semibold text-[var(--fs-text-1)] flex items-center gap-2">
                <span>Hardware Lab &amp; USB MCU Flasher</span>
                <span className="px-1.5 py-0.5 rounded text-[10px] font-mono bg-cyan-500/15 border border-cyan-500/35 text-cyan-300">
                  {meta.mcuChip}
                </span>
              </div>
              <div className="text-[11px] text-[var(--fs-text-3)]">
                Flash compiled C++ sketches or external .bin/.hex/.uf2/.elf binaries directly over USB Serial &amp; test live with ± hardware realism
              </div>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-1.5 text-[11px] text-[var(--fs-text-2)]">
            <span className="text-[var(--fs-text-3)]">Target:</span>
            <select
              aria-label="Select Hardware Target MCU"
              value={linkedMcu ? `comp:${linkedMcu.id}` : `board:${standaloneBoard}`}
              onChange={(e) => {
                const v = e.target.value;
                if (v.startsWith('comp:')) {
                  onSelectMcuId(v.slice(5));
                } else {
                  onSelectMcuId(null);
                  setStandaloneBoard(v.slice(6) as McuBoardType);
                }
              }}
              className="bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1 text-xs text-[var(--fs-text-1)] focus:outline-none focus:border-cyan-400"
            >
              {mcuComponents.length > 0 && (
                <optgroup label="Circuit Schematic MCUs">
                  {mcuComponents.map((c) => {
                    const bSpec = isMcuBoardType(c.type) ? MCU_BOARD_SPECS[c.type] : null;
                    return (
                      <option key={c.id} value={`comp:${c.id}`}>
                        {c.name} ({bSpec?.modelName ?? c.type})
                      </option>
                    );
                  })}
                </optgroup>
              )}
              <optgroup label="Standalone Hardware Boards (Direct USB)">
                {ALL_MCU_BOARD_TYPES.map((bt) => (
                  <option key={bt} value={`board:${bt}`}>
                    Standalone: {MCU_BOARD_SPECS[bt].modelName}
                  </option>
                ))}
              </optgroup>
            </select>
          </label>

          {onOpenSimCanvas && (
            <button
              type="button"
              onClick={onOpenSimCanvas}
              className="px-2.5 py-1 rounded border border-[var(--fs-border-strong)] bg-[var(--fs-elevated)] hover:bg-[var(--fs-elevated-hover)] text-[11px] font-medium text-[var(--fs-text-2)] hover:text-[var(--fs-text-1)] cursor-pointer"
            >
              Back to 2D Schematic
            </button>
          )}
        </div>
      </div>

      {/* Main 2-Column Hardware Workbench */}
      <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 overflow-hidden">
        {/* LEFT PANE (7 cols): Firmware Editor / External Binary + Build Artifacts */}
        <div className="lg:col-span-7 min-h-0 flex flex-col border-b lg:border-b-0 lg:border-r border-[var(--fs-border)] overflow-hidden">
          {/* Firmware Source Mode Switcher */}
          <div className="px-3 py-2 bg-[var(--fs-surface-alt)] border-b border-[var(--fs-border)] flex flex-wrap items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-1 bg-[var(--fs-input)] p-0.5 rounded border border-[var(--fs-border)]">
              <button
                type="button"
                onClick={() => setFirmwareTab('sketch')}
                className={`flex items-center gap-1.5 px-2.5 py-1 rounded text-xs font-medium cursor-pointer transition-colors ${
                  firmwareTab === 'sketch'
                    ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-500/40'
                    : 'text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)]'
                }`}
              >
                <FileCode2 className="w-3.5 h-3.5" />
                <span>Sketch IDE (.ino / .cpp)</span>
              </button>
              <button
                type="button"
                onClick={() => setFirmwareTab('binary')}
                className={`flex items-center gap-1.5 px-2.5 py-1 rounded text-xs font-medium cursor-pointer transition-colors ${
                  firmwareTab === 'binary'
                    ? 'bg-emerald-500/20 text-emerald-200 border border-emerald-500/40'
                    : 'text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)]'
                }`}
              >
                <Binary className="w-3.5 h-3.5" />
                <span>Upload Binary (.bin / .hex / .uf2 / .elf)</span>
              </button>
            </div>

            {firmwareTab === 'sketch' ? (
              <div className="flex flex-wrap items-center gap-1.5">
                <select
                  aria-label="Load Board Sketch Preset"
                  value=""
                  onChange={(e) => {
                    const preset = presets.find((p) => p.id === e.target.value);
                    if (preset) {
                      setDraftCode(preset.code);
                      setDraftFilename(preset.filename);
                      setShowPinsHeader(false);
                    }
                  }}
                  className="bg-[var(--fs-input)] border border-[var(--fs-border)] rounded px-2 py-1 text-[11px] text-[var(--fs-text-1)] focus:outline-none"
                >
                  <option value="" disabled>
                    Load {spec.packageLabel} preset...
                  </option>
                  {presets.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.label}
                    </option>
                  ))}
                </select>

                <button
                  type="button"
                  onClick={() => sketchFileRef.current?.click()}
                  className="flex items-center gap-1 px-2 py-1 rounded border border-[var(--fs-border-strong)] bg-[var(--fs-elevated)] hover:bg-[var(--fs-elevated-hover)] text-[11px] text-[var(--fs-text-2)] cursor-pointer"
                >
                  <FolderOpen className="w-3 h-3" />
                  <span>Import .ino</span>
                </button>

                <button
                  type="button"
                  onClick={() => setShowPinsHeader((v) => !v)}
                  className={`px-2 py-1 rounded border text-[11px] font-mono cursor-pointer ${
                    showPinsHeader
                      ? 'border-cyan-500/50 bg-cyan-500/15 text-cyan-200'
                      : 'border-[var(--fs-border)] bg-[var(--fs-input)] text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)]'
                  }`}
                >
                  include/pins.h
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => binaryFileRef.current?.click()}
                className="flex items-center gap-1.5 px-2.5 py-1 rounded border border-emerald-500/50 bg-emerald-500/15 hover:bg-emerald-500/25 text-xs font-medium text-emerald-200 cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>Choose .bin / .hex / .uf2 / .elf</span>
              </button>
            )}
          </div>

          {/* Code / Binary Workspace Body */}
          {firmwareTab === 'sketch' ? (
            <div className="flex-1 min-h-0 flex flex-col p-3 gap-2.5 overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <div className="flex items-center gap-2 font-mono">
                  <span className="text-[var(--fs-text-3)]">File:</span>
                  <input
                    type="text"
                    aria-label="Sketch filename"
                    value={draftFilename}
                    onChange={(e) => setDraftFilename(e.target.value)}
                    className="w-40 bg-[var(--fs-input)] border border-[var(--fs-border)] rounded px-2 py-0.5 text-[11px] text-[var(--fs-text-1)] focus:outline-none focus:border-cyan-400"
                  />
                  {compileResult.ok && artifacts ? (
                    <span className="inline-flex items-center gap-1 text-emerald-300">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      {artifacts.flashImage.length} B Flash · SRAM {compileResult.sramBytes} B · CRC {artifacts.crc32Hex}
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-rose-300">
                      <AlertCircle className="w-3.5 h-3.5" />
                      {compileResult.errors.length} compiler error(s)
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-1.5">
                  {linkedMcu && (
                    <>
                      <button
                        type="button"
                        disabled={!compileResult.ok}
                        onClick={() => handleFlashToSim('reboot')}
                        className="flex items-center gap-1 px-2.5 py-1 rounded bg-sky-600 hover:bg-sky-500 disabled:opacity-40 text-white text-[11px] font-semibold cursor-pointer"
                      >
                        <Play className="w-3 h-3" />
                        <span>Flash Sim</span>
                      </button>
                      <button
                        type="button"
                        disabled={!compileResult.ok}
                        onClick={() => handleFlashToSim('hot')}
                        className="flex items-center gap-1 px-2 py-1 rounded border border-amber-500/40 bg-amber-500/15 hover:bg-amber-500/25 disabled:opacity-40 text-amber-200 text-[11px] font-medium cursor-pointer"
                      >
                        <Zap className="w-3 h-3" />
                        <span>Hot-Patch</span>
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    disabled={flashState.active || !compileResult.ok}
                    onClick={() => void handleFlashHardware()}
                    className="flex items-center gap-1 px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white text-[11px] font-semibold cursor-pointer"
                  >
                    <Upload className="w-3 h-3" />
                    <span>Flash USB Board</span>
                  </button>
                </div>
              </div>

              <div className="flex-1 min-h-[220px] flex flex-col overflow-hidden">
                {showPinsHeader ? (
                  <pre className="flex-1 overflow-auto rounded border border-[var(--fs-border-strong)] bg-[#080d16] p-3 font-mono text-xs leading-5 text-cyan-200">
                    {buildPinsHeaderText(boardType)}
                  </pre>
                ) : (
                  <McuCodeEditor
                    value={draftCode}
                    onChange={setDraftCode}
                    errors={compileResult.errors}
                    languageLabel={`${spec.modelName} C++`}
                    onFlashShortcut={() => handleFlashToSim('reboot')}
                  />
                )}
              </div>

              {!compileResult.ok && compileResult.errors.length > 0 && (
                <div className="max-h-24 overflow-y-auto rounded border border-rose-500/40 bg-rose-500/10 p-2 text-[11px] font-mono text-rose-200 space-y-1 shrink-0">
                  {compileResult.errors.map((err, i) => (
                    <div key={i}>
                      Ln {err.line}: {err.message}
                    </div>
                  ))}
                </div>
              )}

              {/* Export Compiled Machine Binaries & CLI */}
              {artifacts && (
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-[var(--fs-border)] text-[11px] shrink-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[var(--fs-text-3)]">Export Build:</span>
                    <button
                      type="button"
                      onClick={() => downloadBlob(artifacts.intelHex, `${baseName}.hex`, 'text/plain')}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-[var(--fs-border)] bg-[var(--fs-input)] hover:bg-[var(--fs-elevated)] font-mono cursor-pointer"
                    >
                      <Download className="w-3 h-3" /> .hex
                    </button>
                    <button
                      type="button"
                      onClick={() => downloadBlob(artifacts.flashImage, `${baseName}.bin`)}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-[var(--fs-border)] bg-[var(--fs-input)] hover:bg-[var(--fs-elevated)] font-mono cursor-pointer"
                    >
                      <Download className="w-3 h-3" /> .bin
                    </button>
                    <button
                      type="button"
                      onClick={() => downloadBlob(artifacts.elfBytes, `${baseName}.elf`)}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-[var(--fs-border)] bg-[var(--fs-input)] hover:bg-[var(--fs-elevated)] font-mono cursor-pointer"
                    >
                      <Download className="w-3 h-3" /> .elf
                    </button>
                    {artifacts.uf2Bytes && (
                      <button
                        type="button"
                        onClick={() => {
                          if (artifacts.uf2Bytes) downloadBlob(artifacts.uf2Bytes, `${baseName}.uf2`);
                        }}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-[var(--fs-border)] bg-[var(--fs-input)] hover:bg-[var(--fs-elevated)] font-mono cursor-pointer"
                      >
                        <Download className="w-3 h-3" /> .uf2
                      </button>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard?.writeText(meta.cliFlashHint);
                      setCopiedCli(true);
                      window.setTimeout(() => setCopiedCli(false), 1600);
                    }}
                    title={meta.cliFlashHint}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-[var(--fs-border)] bg-[var(--fs-input)] hover:bg-[var(--fs-elevated)] font-mono text-[10px] text-[var(--fs-text-2)] cursor-pointer"
                  >
                    {copiedCli ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                    <span>{copiedCli ? 'Copied CLI' : 'Copy CLI Flash Cmd'}</span>
                  </button>
                </div>
              )}
            </div>
          ) : (
            /* External Binary Upload Panel (.bin / .hex / .uf2 / .elf) */
            <div className="flex-1 min-h-0 flex flex-col p-3 gap-3 overflow-y-auto">
              <div className="rounded-lg border border-dashed border-[var(--fs-border-strong)] bg-[var(--fs-surface)] p-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
                <div className="space-y-1">
                  <div className="text-xs font-semibold text-[var(--fs-text-1)] flex items-center gap-1.5">
                    <HardDrive className="w-4 h-4 text-emerald-400" />
                    <span>Load Compiled Firmware Image from Arduino IDE / PlatformIO / ESP-IDF</span>
                  </div>
                  <p className="text-[11px] text-[var(--fs-text-3)]">
                    Supports Intel HEX (<code className="font-mono">.hex</code>), raw flash binary (<code className="font-mono">.bin</code>), RP2040/ESP32-S3 <code className="font-mono">.uf2</code>, and 32-bit <code className="font-mono">.elf</code>.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => binaryFileRef.current?.click()}
                  className="shrink-0 flex items-center gap-1.5 px-3 py-1.5 rounded bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold cursor-pointer"
                >
                  <FolderOpen className="w-3.5 h-3.5" />
                  <span>Browse Image...</span>
                </button>
              </div>

              {externalFwError && (
                <div className="rounded border border-rose-500/40 bg-rose-500/10 p-2.5 text-xs text-rose-200 flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                  <span>{externalFwError}</span>
                </div>
              )}

              {externalFw ? (
                <div className="rounded-lg border border-emerald-500/35 bg-emerald-500/5 p-3 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-200 font-mono text-[10px] uppercase">
                        .{externalFw.format}
                      </span>
                      <span className="text-xs font-semibold text-[var(--fs-text-1)] font-mono">
                        {externalFw.fileName}
                      </span>
                    </div>
                    <span className="text-[11px] font-mono text-emerald-300">
                      CRC32 {externalFw.crc32Hex}
                    </span>
                  </div>
                  <div className="text-[11px] text-[var(--fs-text-2)] font-mono">
                    {externalFw.summary}
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-[var(--fs-border)]">
                    <label className="flex items-center gap-2 text-[11px]">
                      <span className="text-[var(--fs-text-3)]">Flash Address Offset:</span>
                      <input
                        type="text"
                        value={customFlashOffsetHex}
                        onChange={(e) => setCustomFlashOffsetHex(e.target.value)}
                        className="w-28 bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1 font-mono text-xs text-[var(--fs-text-1)]"
                      />
                    </label>
                    <button
                      type="button"
                      disabled={flashState.active}
                      onClick={() => void handleFlashHardware()}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white text-xs font-semibold cursor-pointer"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      <span>Flash {externalFw.sizeBytes} B to Hardware</span>
                    </button>
                  </div>
                </div>
              ) : (
                <div className="text-[11px] text-[var(--fs-text-3)] font-mono">
                  No external binary loaded yet. Showing compiled sketch memory map preview below:
                </div>
              )}

              {activeHexDump && (
                <div className="flex-1 min-h-[160px] flex flex-col">
                  <div className="text-[10px] uppercase tracking-wider text-[var(--fs-text-3)] mb-1 font-semibold">
                    Flash Memory Preview (First 512 Bytes)
                  </div>
                  <pre className="flex-1 overflow-auto rounded border border-[var(--fs-border)] bg-[#080d16] p-2.5 font-mono text-[11px] leading-4 text-slate-300">
                    {activeHexDump}
                  </pre>
                </div>
              )}
            </div>
          )}
        </div>

        {/* RIGHT PANE (5 cols): USB Hardware Programmer + ± Efficiency Realism + Serial Monitor & Plotter */}
        <div className="lg:col-span-5 min-h-0 flex flex-col overflow-y-auto bg-[var(--fs-surface)]">
          {/* Section 1: Physical USB Connection & Bootloader */}
          <div className="p-3 border-b border-[var(--fs-border)] space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--fs-text-1)]">
                <Wrench className="w-3.5 h-3.5 text-cyan-400" />
                <span>USB Hardware Programmer ({meta.bootloader})</span>
              </div>
              <button
                type="button"
                onClick={() => void refreshAuthorizedPorts()}
                title="Refresh authorized USB serial ports"
                className="inline-flex items-center gap-1 text-[10px] text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)] cursor-pointer"
              >
                <RefreshCw className="w-3 h-3" />
                <span>Refresh</span>
              </button>
            </div>

            {!webSerialAvailable && (
              <div className="rounded border border-amber-500/40 bg-amber-500/10 p-2 text-[11px] text-amber-200 space-y-1">
                <div className="flex items-center gap-1.5 font-semibold">
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                  <span>
                    {restrictedIframe
                      ? 'Web Serial blocked inside preview iframe'
                      : 'Web Serial API unavailable in this browser'}
                  </span>
                </div>
                <p className="text-[10px] text-amber-100/80">
                  Open this app in desktop Chrome or Edge over localhost/HTTPS to flash directly over USB, or export <code className="font-mono">.bin/.hex</code> and run: <code className="font-mono">{meta.cliFlashHint}</code>
                </p>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Paired USB Serial Port"
                value={authorizedPorts.length === 0 ? '' : String(selectedPortIdx)}
                onChange={(e) => setSelectedPortIdx(Number(e.target.value))}
                disabled={authorizedPorts.length === 0}
                className="flex-1 min-w-[160px] bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1 text-xs text-[var(--fs-text-1)]"
              >
                {authorizedPorts.length === 0 ? (
                  <option value="">No USB port paired yet</option>
                ) : (
                  authorizedPorts.map((p, i) => {
                    const id = identifyUsbSerialDevice(p.getInfo?.());
                    return (
                      <option key={i} value={String(i)}>
                        #{i + 1}: {id.label}
                      </option>
                    );
                  })
                )}
              </select>

              <select
                aria-label="Serial Baud Rate"
                value={baudRate}
                onChange={(e) => setBaudRate(Number(e.target.value))}
                className="w-24 bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1 text-xs font-mono text-[var(--fs-text-1)]"
              >
                {[9600, 57600, 115200, 230400, 460800, 921600].map((b) => (
                  <option key={b} value={b}>
                    {b}
                  </option>
                ))}
              </select>

              <button
                type="button"
                onClick={() => void handlePairUsbPort()}
                disabled={!webSerialAvailable}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-cyan-500/45 bg-cyan-500/15 hover:bg-cyan-500/25 disabled:opacity-40 text-xs font-medium text-cyan-200 cursor-pointer"
              >
                <Plug className="w-3.5 h-3.5" />
                <span>Pair USB</span>
              </button>
            </div>

            {selectedPortDesc && (
              <div className="text-[10px] font-mono text-[var(--fs-text-3)]">
                Bridge: <span className="text-cyan-300">{selectedPortDesc.chipName}</span> · Vendor: {selectedPortDesc.vendorName}
              </div>
            )}

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
              <button
                type="button"
                disabled={flashState.active || !webSerialAvailable}
                onClick={() => void handleProbeBootloader()}
                className="flex items-center justify-center gap-1 px-2 py-1.5 rounded border border-[var(--fs-border-strong)] bg-[var(--fs-elevated)] hover:bg-[var(--fs-elevated-hover)] disabled:opacity-40 text-[11px] font-medium cursor-pointer"
              >
                <Radio className="w-3 h-3 text-sky-400" />
                <span>Probe MCU</span>
              </button>
              <button
                type="button"
                disabled={flashState.active || !webSerialAvailable}
                onClick={() => void handleFlashHardware()}
                className="flex items-center justify-center gap-1 px-2 py-1.5 rounded bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white text-[11px] font-semibold cursor-pointer"
              >
                <Upload className="w-3 h-3" />
                <span>Flash</span>
              </button>
              <button
                type="button"
                disabled={!webSerialAvailable}
                onClick={() => void handleToggleSerialMonitor()}
                className={`flex items-center justify-center gap-1 px-2 py-1.5 rounded border text-[11px] font-medium disabled:opacity-40 cursor-pointer ${
                  serialHandle
                    ? 'border-rose-500/50 bg-rose-500/15 text-rose-200'
                    : 'border-emerald-500/40 bg-emerald-500/15 text-emerald-200'
                }`}
              >
                {serialHandle ? <Unplug className="w-3 h-3" /> : <Terminal className="w-3 h-3" />}
                <span>{serialHandle ? 'Disconnect' : 'Monitor'}</span>
              </button>
              <button
                type="button"
                disabled={!webSerialAvailable}
                onClick={() => void handleResetHardware()}
                className="flex items-center justify-center gap-1 px-2 py-1.5 rounded border border-[var(--fs-border-strong)] bg-[var(--fs-elevated)] hover:bg-[var(--fs-elevated-hover)] disabled:opacity-40 text-[11px] font-medium cursor-pointer"
              >
                <RotateCcw className="w-3 h-3 text-amber-400" />
                <span>Reset MCU</span>
              </button>
            </div>

            {probeResult && (
              <div className="rounded border border-emerald-500/35 bg-emerald-500/10 px-2.5 py-1.5 text-[11px] font-mono text-emerald-200">
                Detected: {probeResult.chipDescription} ({probeResult.bootloader})
                {probeResult.chipIdHex ? ` · ID ${probeResult.chipIdHex}` : ''}
              </div>
            )}

            {(flashState.active || flashState.progressPct > 0 || flashState.error || flashState.logs.length > 0) && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[10px] font-mono">
                  <span className={flashState.error ? 'text-rose-300' : 'text-cyan-300'}>
                    {flashState.stage}
                  </span>
                  <span>{flashState.progressPct}%</span>
                </div>
                <div className="h-1.5 rounded bg-[var(--fs-input)] overflow-hidden">
                  <div
                    className={`h-full transition-all duration-150 ${
                      flashState.error ? 'bg-rose-500' : 'bg-emerald-400'
                    }`}
                    style={{ width: `${Math.min(100, Math.max(0, flashState.progressPct))}%` }}
                  />
                </div>
                {flashState.error && (
                  <div className="text-[11px] text-rose-300 font-mono">{flashState.error}</div>
                )}
                {flashState.logs.length > 0 && (
                  <div className="max-h-20 overflow-y-auto rounded bg-[#080d16] border border-[var(--fs-border)] p-1.5 font-mono text-[10px] text-slate-300 space-y-0.5">
                    {flashState.logs.slice(-6).map((ln, idx) => (
                      <div key={idx}>{ln}</div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Section 2: Real-Life ± Hardware Efficiency System */}
          <div className="p-3 border-b border-[var(--fs-border)] space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--fs-text-1)]">
                <Gauge className="w-3.5 h-3.5 text-amber-400" />
                <span>Real-Life ± Hardware Efficiency System</span>
              </div>
              <label className="inline-flex items-center gap-1.5 text-[11px] cursor-pointer">
                <input
                  type="checkbox"
                  checked={hardwareRealism.enabled}
                  onChange={(e) =>
                    onUpdateHardwareRealism({
                      ...hardwareRealism,
                      enabled: e.target.checked,
                      preset: e.target.checked
                        ? hardwareRealism.preset === 'ideal'
                          ? 'custom'
                          : hardwareRealism.preset
                        : 'ideal',
                    })
                  }
                  className="accent-amber-400"
                />
                <span className="font-medium text-[var(--fs-text-2)]">Enable ± Variance</span>
              </label>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-1">
              {REALISM_PRESETS.map((p) => {
                const active = hardwareRealism.preset === p.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    title={p.description}
                    onClick={() => onUpdateHardwareRealism(buildRealismConfigFromPreset(p.id, hardwareRealism.seed))}
                    className={`px-2 py-1 rounded border text-[10px] font-medium transition-colors cursor-pointer ${
                      active
                        ? 'border-amber-500/60 bg-amber-500/20 text-amber-200'
                        : 'border-[var(--fs-border)] bg-[var(--fs-input)] text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)]'
                    }`}
                  >
                    {p.shortLabel}
                  </button>
                );
              })}
            </div>

            <div className="grid grid-cols-2 gap-2 text-[11px]">
              <label className="space-y-1">
                <div className="flex justify-between font-mono text-[10px] text-[var(--fs-text-3)]">
                  <span>Global ± Tolerance</span>
                  <span className="text-[var(--fs-text-1)]">±{hardwareRealism.globalTolerancePct.toFixed(1)}%</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={EFFICIENCY_TOLERANCE_MAX_PCT}
                  step={0.5}
                  value={hardwareRealism.globalTolerancePct}
                  onChange={(e) =>
                    onUpdateHardwareRealism({
                      ...hardwareRealism,
                      enabled: true,
                      preset: 'custom',
                      globalTolerancePct: Number(e.target.value),
                    })
                  }
                  className="w-full accent-amber-400"
                />
              </label>

              <label className="space-y-1">
                <div className="flex justify-between font-mono text-[10px] text-[var(--fs-text-3)]">
                  <span>Global ± Bias Trim</span>
                  <span className="text-[var(--fs-text-1)]">
                    {hardwareRealism.globalBiasPct >= 0 ? '+' : ''}
                    {hardwareRealism.globalBiasPct.toFixed(1)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={EFFICIENCY_BIAS_MIN_PCT}
                  max={EFFICIENCY_BIAS_MAX_PCT}
                  step={0.5}
                  value={hardwareRealism.globalBiasPct}
                  onChange={(e) =>
                    onUpdateHardwareRealism({
                      ...hardwareRealism,
                      enabled: true,
                      preset: 'custom',
                      globalBiasPct: Number(e.target.value),
                    })
                  }
                  className="w-full accent-amber-400"
                />
              </label>
            </div>

            {/* Live Effective MCU Rail / Brownout Readout */}
            <div className="rounded border border-[var(--fs-border)] bg-[var(--fs-input)] p-2 space-y-1.5 text-[11px] font-mono">
              <div className="flex items-center justify-between">
                <span className="text-[var(--fs-text-3)]">Effective η:</span>
                <span className="text-amber-300 font-semibold">
                  {resolvedMcuEff.effectivePct.toFixed(1)}% ({resolvedMcuEff.deltaPct >= 0 ? '+' : ''}
                  {resolvedMcuEff.deltaPct.toFixed(1)}%)
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-[var(--fs-text-3)]">Logic Rail / Noise:</span>
                <span className={predictedBrownout ? 'text-rose-300 font-semibold' : 'text-emerald-300'}>
                  {effectiveCoreVolt.toFixed(2)}V / {spec.logicVoltage.toFixed(1)}V · ±{(resolvedMcuEff.noiseAmplitude * 100).toFixed(1)}% ADC
                </span>
              </div>

              {predictedBrownout && (
                <div className="rounded bg-rose-500/15 border border-rose-500/40 px-2 py-1 text-[10px] text-rose-200 flex items-center gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                  <span>Brownout risk: effective rail &lt; 72% of {spec.logicVoltage}V</span>
                </div>
              )}

              {linkedMcu && (
                <div className="pt-1 border-t border-[var(--fs-border)] flex flex-wrap items-center justify-between gap-1">
                  <span className="text-[10px] text-[var(--fs-text-3)] inline-flex items-center gap-1">
                    <SlidersHorizontal className="w-3 h-3" /> {linkedMcu.name} Trim:
                  </span>
                  <div className="flex items-center gap-1">
                    {[-5, -1, 0, 1, 5].map((step) => (
                      <button
                        key={step}
                        type="button"
                        onClick={() => {
                          const nextBias =
                            step === 0
                              ? 0
                              : adjustEfficiencyBias(
                                  Number(linkedMcu.properties.efficiency_bias ?? 0),
                                  step
                                );
                          onUpdateComponentProperties(linkedMcu.id, {
                            efficiency_bias: nextBias,
                          });
                        }}
                        className="px-1.5 py-0.5 rounded border border-[var(--fs-border)] bg-[var(--fs-surface)] hover:bg-[var(--fs-elevated)] text-[10px] cursor-pointer"
                      >
                        {step === 0 ? '0%' : step > 0 ? `+${step}%` : `${step}%`}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Section 3: Live Test Bench (USB Monitor, Sim Serial, SVG Plotter, Pin Matrix) */}
          <div className="flex-1 min-h-[240px] flex flex-col overflow-hidden">
            <div className="px-3 py-1.5 bg-[var(--fs-surface-alt)] border-b border-[var(--fs-border)] flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-1">
                {(
                  [
                    { id: 'usb', label: `USB Serial (${usbSerialLines.length})`, icon: Terminal },
                    { id: 'sim', label: `Sim Console (${simSerialLines.length})`, icon: Cpu },
                    { id: 'plotter', label: 'Plotter', icon: Activity },
                    { id: 'pins', label: 'Pin Telemetry', icon: Zap },
                  ] as const
                ).map((t) => {
                  const Icon = t.icon;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setSerialViewTab(t.id)}
                      className={`inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium cursor-pointer ${
                        serialViewTab === t.id
                          ? 'bg-[var(--fs-accent-soft)] text-[var(--fs-accent-text)] border border-[var(--fs-accent-border)]'
                          : 'text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)]'
                      }`}
                    >
                      <Icon className="w-3 h-3" />
                      <span>{t.label}</span>
                    </button>
                  );
                })}
              </div>

              {(serialViewTab === 'usb' || serialViewTab === 'sim' || serialViewTab === 'plotter') && (
                <button
                  type="button"
                  onClick={() => {
                    if (serialViewTab === 'usb') setUsbSerialLines([]);
                    else if (serialViewTab === 'plotter') setPlotSamples([]);
                    else if (linkedMcu) onClearMcuSerial(linkedMcu.id);
                  }}
                  title="Clear output"
                  className="p-1 rounded text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)] cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {serialViewTab === 'usb' && (
              <div className="flex-1 min-h-0 flex flex-col">
                <div
                  ref={usbScrollRef}
                  className="flex-1 overflow-y-auto bg-[#080d16] p-2.5 font-mono text-[11px] leading-5 text-emerald-300 space-y-0.5"
                >
                  {usbSerialLines.length === 0 ? (
                    <div className="text-slate-500">
                      Pair a USB board and click &quot;Monitor&quot; to inspect live UART telemetry &amp; send commands.
                    </div>
                  ) : (
                    usbSerialLines.map((line, idx) => (
                      <div
                        key={idx}
                        className={line.startsWith('>') ? 'text-cyan-300' : 'text-emerald-300'}
                      >
                        {line}
                      </div>
                    ))
                  )}
                </div>

                <div className="p-2 border-t border-[var(--fs-border)] bg-[var(--fs-surface-alt)] space-y-1.5 shrink-0">
                  <div className="flex items-center gap-1.5">
                    <input
                      type="text"
                      aria-label="Send UART Command"
                      value={txInput}
                      onChange={(e) => setTxInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          void handleSendSerialTx();
                        }
                      }}
                      placeholder={serialHandle ? 'Type UART command and press Enter...' : 'Connect Serial Monitor to send commands...'}
                      className="flex-1 bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1 text-xs font-mono text-[var(--fs-text-1)]"
                    />
                    <button
                      type="button"
                      onClick={() => void handleSendSerialTx()}
                      disabled={!serialHandle || !txInput.trim()}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-cyan-600 hover:bg-cyan-500 disabled:opacity-40 text-white text-xs font-medium cursor-pointer"
                    >
                      <Send className="w-3 h-3" />
                      <span>Send</span>
                    </button>
                  </div>
                  <div className="flex items-center gap-1 text-[10px]">
                    <span className="text-[var(--fs-text-3)]">Quick Test:</span>
                    {['STATUS', 'PING', 'HELP'].map((cmd) => (
                      <button
                        key={cmd}
                        type="button"
                        disabled={!serialHandle}
                        onClick={() => void handleSendSerialTx(cmd)}
                        className="px-1.5 py-0.5 rounded border border-[var(--fs-border)] bg-[var(--fs-input)] hover:bg-[var(--fs-elevated)] disabled:opacity-40 font-mono cursor-pointer"
                      >
                        {cmd}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {serialViewTab === 'sim' && (
              <div className="flex-1 overflow-y-auto bg-[#080d16] p-2.5 font-mono text-[11px] leading-5 text-sky-300 space-y-0.5">
                {!linkedMcu ? (
                  <div className="text-slate-500">
                    Standalone mode active — place or select an MCU on the 2D schematic to stream simulated UART logs here.
                  </div>
                ) : simSerialLines.length === 0 ? (
                  <div className="text-slate-500">
                    No simulated serial lines yet. Press Start (F5) to run {linkedMcu.name}.
                  </div>
                ) : (
                  simSerialLines.map((line, idx) => <div key={idx}>{line}</div>)
                )}
              </div>
            )}

            {serialViewTab === 'plotter' && (
              <div className="flex-1 flex flex-col p-2.5 bg-[#080d16] gap-2 overflow-hidden">
                <div className="flex items-center justify-between text-[10px] font-mono text-slate-400">
                  <span>Multi-Channel USB Serial Plotter ({plotSamples.length} samples)</span>
                  <div className="flex items-center gap-2">
                    {PLOT_COLORS.map((col, idx) => (
                      <span key={idx} className="inline-flex items-center gap-1">
                        <span className="w-2 h-2 rounded-full" style={{ backgroundColor: col }} />
                        CH{idx + 1}
                      </span>
                    ))}
                  </div>
                </div>
                {plotSamples.length < 2 ? (
                  <div className="flex-1 flex items-center justify-center text-xs font-mono text-slate-500">
                    Stream comma-separated numbers over USB Serial (e.g. &quot;12.4, 3.28&quot;) to plot waveforms.
                  </div>
                ) : (
                  <SerialPlotterSvg samples={plotSamples} />
                )}
              </div>
            )}

            {serialViewTab === 'pins' && (
              <div className="flex-1 overflow-y-auto p-2.5 grid grid-cols-2 sm:grid-cols-3 gap-1.5 content-start bg-[#080d16]">
                {spec.pins
                  .filter((p) => p.role === 'gpio' || p.role === 'adc' || p.role === 'pwm' || p.role === 'led')
                  .slice(0, 18)
                  .map((pin) => {
                    const liveVoltage = simState?.portVoltages?.[pin.label];
                    const isHigh = typeof liveVoltage === 'number' && liveVoltage >= spec.logicVoltage * 0.5;
                    return (
                      <div
                        key={pin.label}
                        className="rounded border border-slate-800 bg-[#0b1220] px-2 py-1.5 flex items-center justify-between text-[11px] font-mono"
                      >
                        <div>
                          <div className="text-slate-200 font-semibold">{pin.label}</div>
                          <div className="text-[10px] text-slate-500 uppercase">P{pin.physicalPin} · {pin.role}</div>
                        </div>
                        <span
                          className={`px-1.5 py-0.5 rounded text-[10px] ${
                            liveVoltage === undefined
                              ? 'bg-slate-800 text-slate-400'
                              : isHigh
                                ? 'bg-emerald-500/20 text-emerald-300'
                                : 'bg-slate-800 text-slate-300'
                          }`}
                        >
                          {liveVoltage !== undefined ? `${liveVoltage.toFixed(2)}V` : 'IDLE'}
                        </span>
                      </div>
                    );
                  })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

const SerialPlotterSvg: React.FC<{ samples: PlotSample[] }> = ({ samples }) => {
  const width = 460;
  const height = 160;
  const pad = 12;

  let minV = Infinity;
  let maxV = -Infinity;
  let maxCh = 1;
  for (const s of samples) {
    maxCh = Math.max(maxCh, s.values.length);
    for (const v of s.values) {
      if (v < minV) minV = v;
      if (v > maxV) maxV = v;
    }
  }
  if (!Number.isFinite(minV) || !Number.isFinite(maxV)) {
    minV = 0;
    maxV = 1;
  }
  if (Math.abs(maxV - minV) < 1e-6) {
    minV -= 1;
    maxV += 1;
  }

  const polylines = Array.from({ length: maxCh }, (_, ch) => {
    const pts: string[] = [];
    samples.forEach((s, idx) => {
      const v = s.values[ch];
      if (v === undefined) return;
      const x = pad + (idx / Math.max(1, samples.length - 1)) * (width - pad * 2);
      const y = height - pad - ((v - minV) / (maxV - minV)) * (height - pad * 2);
      pts.push(`${x.toFixed(1)},${y.toFixed(1)}`);
    });
    return { ch, points: pts.join(' '), color: PLOT_COLORS[ch % PLOT_COLORS.length] };
  });

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      className="w-full flex-1 min-h-[120px] rounded border border-slate-800 bg-[#05080f]"
      preserveAspectRatio="none"
    >
      <line x1={pad} y1={pad} x2={width - pad} y2={pad} stroke="#1e293b" strokeDasharray="3 3" />
      <line x1={pad} y1={height / 2} x2={width - pad} y2={height / 2} stroke="#1e293b" strokeDasharray="3 3" />
      <line x1={pad} y1={height - pad} x2={width - pad} y2={height - pad} stroke="#1e293b" strokeDasharray="3 3" />
      {polylines.map(
        (pl) =>
          pl.points && (
            <polyline
              key={pl.ch}
              fill="none"
              stroke={pl.color}
              strokeWidth={1.8}
              points={pl.points}
            />
          )
      )}
      <text x={pad} y={pad + 9} fill="#94a3b8" fontSize="9" fontFamily="monospace">
        {maxV.toFixed(2)}
      </text>
      <text x={pad} y={height - pad - 2} fill="#94a3b8" fontSize="9" fontFamily="monospace">
        {minV.toFixed(2)}
      </text>
    </svg>
  );
};
