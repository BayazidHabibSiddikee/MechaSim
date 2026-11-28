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
  Network,
  Play,
  Plug,
  Radio,
  RefreshCw,
  RotateCcw,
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
  CircuitConnection,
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
  FirmwareTargetValidationResult,
  MCU_TARGET_BINARY_META,
  ParsedExternalFirmware,
  compileFirmwareArtifacts,
  formatHexDump,
  parseExternalFirmwareFile,
  validateExternalFirmwareTarget,
  validateSketchTargetCompatibility,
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
import { FirmwareUploadProgress } from './FirmwareUploadProgress';
import {
  HardwareSerialTerminal,
  SerialLogCategory,
  SerialTerminalEntry,
} from './HardwareSerialTerminal';
import { HardwarePinMappingTable } from './HardwarePinMappingTable';
import { BusProtocolMonitor } from './BusProtocolMonitor';
import {
  BusDecoderState,
  BusPacket,
  BusProtocolType,
  createBusDecoderState,
  decodeWaveformBurst,
  discoverMcuBusTopology,
  generateI2cWaveformSamples,
  generateSpiWaveformSamples,
  sampleBusLinesFromSnapshot,
  stepBusLogicSample,
} from '../engine/busProtocolDecoder';

interface HardwareLabViewProps {
  components: CircuitComponent[];
  connections?: CircuitConnection[];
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
  onHardResetMcu?: (compId: string) => void;
  onUpdateHardwareRealism: (config: HardwareRealismConfig) => void;
  onOpenSimCanvas?: () => void;
  onStatus?: (msg: string) => void;
}

type FirmwareSourceTab = 'sketch' | 'binary';
type SerialViewTab = 'terminal' | 'sim' | 'plotter' | 'pins' | 'bus';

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
  connections = [],
  simSnapshot,
  simRunning,
  selectedMcuId,
  hardwareRealism,
  onSelectMcuId,
  onUpdateComponentProperties,
  onUploadMcuFirmware,
  onClearMcuSerial,
  onHardResetMcu,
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
  const [allowMismatchOverride, setAllowMismatchOverride] = useState<boolean>(false);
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

  useEffect(() => {
    setAllowMismatchOverride(false);
  }, [boardType, firmwareTab, externalFw]);

  const targetValidation = useMemo<FirmwareTargetValidationResult | null>(() => {
    if (firmwareTab === 'binary') {
      if (!externalFw) return null;
      return validateExternalFirmwareTarget(externalFw, boardType);
    }
    return validateSketchTargetCompatibility(draftCode, artifacts, boardType);
  }, [firmwareTab, externalFw, draftCode, artifacts, boardType]);

  const handleSwitchToRecommendedBoard = useCallback(
    (recBoard: McuBoardType) => {
      const matchingComp = mcuComponents.find((c) => c.type === recBoard);
      if (matchingComp) {
        onSelectMcuId(matchingComp.id);
      } else {
        onSelectMcuId(null);
        setStandaloneBoard(recBoard);
      }
      setAllowMismatchOverride(false);
      onStatus?.(`Switched target MCU to ${MCU_BOARD_SPECS[recBoard].modelName}`);
    },
    [mcuComponents, onSelectMcuId, onStatus]
  );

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

  const [serialViewTab, setSerialViewTab] = useState<SerialViewTab>('terminal');
  const [txInput, setTxInput] = useState('');
  const [hardResetting, setHardResetting] = useState(false);
  const [plotSamples, setPlotSamples] = useState<PlotSample[]>([]);
  const plotSeqRef = useRef(0);
  const [copiedCli, setCopiedCli] = useState(false);

  const selectedMcuKey = linkedMcu ? `comp:${linkedMcu.id}` : `board:${standaloneBoard}`;
  const [terminalLogsByMcu, setTerminalLogsByMcu] = useState<Record<string, SerialTerminalEntry[]>>(
    {}
  );
  const terminalSeqRef = useRef(0);
  const seededMcuKeysRef = useRef<Set<string>>(new Set());
  const simCursorByMcuRef = useRef<Record<string, number>>({});
  const lastBrownoutByMcuRef = useRef<Record<string, boolean>>({});
  const busDecoderByMcuRef = useRef<Record<string, BusDecoderState>>({});
  const [busPacketsByMcu, setBusPacketsByMcu] = useState<Record<string, BusPacket[]>>({});

  const sketchFileRef = useRef<HTMLInputElement>(null);
  const binaryFileRef = useRef<HTMLInputElement>(null);
  const simFlashTimersRef = useRef<number[]>([]);

  const clearSimFlashTimers = useCallback(() => {
    for (const tid of simFlashTimersRef.current) {
      window.clearTimeout(tid);
    }
    simFlashTimersRef.current = [];
  }, []);

  useEffect(() => {
    return () => {
      clearSimFlashTimers();
    };
  }, [clearSimFlashTimers]);

  useEffect(() => {
    setFlashState((prev) =>
      prev.active ? prev : { ...prev, progressPct: 0, stage: 'IDLE', error: null }
    );
  }, [boardType, linkedMcu?.id]);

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

  const appendTerminalLog = useCallback(
    (
      category: SerialLogCategory,
      source: string,
      message: string,
      mcuKey: string = selectedMcuKey
    ) => {
      terminalSeqRef.current += 1;
      const id = terminalSeqRef.current;
      const timestamp = new Date().toLocaleTimeString([], { hour12: false });
      setTerminalLogsByMcu((prev) => {
        const existing = prev[mcuKey] ?? [];
        return {
          ...prev,
          [mcuKey]: [...existing.slice(-299), { id, timestamp, category, source, message }],
        };
      });
    },
    [selectedMcuKey]
  );

  const appendFlashLog = useCallback((msg: string) => {
    const stamp = new Date().toLocaleTimeString([], { hour12: false });
    setFlashState((prev) => ({
      ...prev,
      logs: [...prev.logs.slice(-49), `[${stamp}] ${msg}`],
    }));
  }, []);

  const ingestSerialLine = useCallback(
    (line: string) => {
      appendTerminalLog('runtime', 'UART_RX', line);
      const vals = extractPlotValues(line);
      if (vals.length > 0) {
        plotSeqRef.current += 1;
        const seq = plotSeqRef.current;
        setPlotSamples((prev) => [...prev.slice(-99), { seq, values: vals }]);
      }
    },
    [appendTerminalLog]
  );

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
      appendTerminalLog('connection', 'USB', `Paired USB device: ${info.label}`);
      onStatus?.(`Paired USB device: ${info.label}`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setFlashState((prev) => ({ ...prev, error: msg }));
      appendFlashLog(`Pair error: ${msg}`);
      appendTerminalLog('error', 'USB', `USB pairing failed: ${msg}`);
    }
  };

  const handleProbeBootloader = async () => {
    setProbeResult(null);
    setFlashState((prev) => ({ ...prev, active: true, stage: 'PROBE', progressPct: 0, error: null }));
    try {
      if (serialHandleRef.current) {
        await serialHandleRef.current.close();
        setSerialHandle(null);
        appendTerminalLog('connection', 'USB', 'Released serial monitor lock for bootloader probe.');
      }
      const port = await ensureSelectedPort();
      appendFlashLog(`Probing ${meta.mcuChip} bootloader (${meta.bootloader}) @ ${baudRate} baud...`);
      appendTerminalLog(
        'connection',
        'BOOTLOADER',
        `Probing ${meta.mcuChip} (${meta.bootloader}) @ ${baudRate} baud...`
      );
      const res = await probeHardwareBootloader(port, meta, baudRate);
      setProbeResult(res);
      appendFlashLog(`Bootloader OK: ${res.chipDescription} — ${res.details}`);
      appendTerminalLog('connection', 'BOOTLOADER', `Detected ${res.chipDescription} — ${res.details}`);
      setFlashState((prev) => ({ ...prev, active: false, stage: 'READY', progressPct: 0 }));
      onStatus?.(`Detected ${res.chipDescription}`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setFlashState((prev) => ({ ...prev, active: false, stage: 'ERROR', progressPct: 0, error: msg }));
      appendFlashLog(`Probe failed: ${msg}`);
      appendTerminalLog('error', 'BOOTLOADER', `Bootloader probe failed: ${msg}`);
    }
  };

  const parseFlashOffset = (): number | undefined => {
    const trimmed = customFlashOffsetHex.trim();
    if (!trimmed) return undefined;
    const parsed = Number.parseInt(trimmed, trimmed.toLowerCase().startsWith('0x') ? 16 : 10);
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : undefined;
  };

  const handleFlashHardware = async () => {
    clearSimFlashTimers();
    const initialLogs = [
      `Preparing ${firmwareTab === 'binary' ? 'external binary' : 'compiled sketch'} for ${spec.modelName}...`,
      `[VALIDATE] Checking firmware architecture against ${spec.modelName}...`,
    ];
    setFlashState({
      active: true,
      progressPct: 12,
      stage: 'VALIDATE',
      logs: initialLogs,
      error: null,
    });
    appendTerminalLog(
      'connection',
      'UPLOAD',
      `Validating ${firmwareTab === 'binary' ? 'external binary' : 'compiled sketch'} for ${spec.modelName}...`
    );

    try {
      // Allow UI frame paint so 'Validating' progress state is visibly tracked
      await new Promise<void>((resolve) => window.setTimeout(resolve, 90));

      if (firmwareTab === 'binary' && !externalFw) {
        throw new Error('Upload a .bin, .hex, .uf2, or .elf firmware file first.');
      }
      if (firmwareTab === 'sketch' && (!compileResult.ok || !artifacts)) {
        throw new Error('Fix sketch compiler errors before flashing real hardware.');
      }

      // Pre-upload validation gate: verify firmware architecture matches selected MCU before initiating flash
      if (targetValidation && !targetValidation.compatible) {
        if (!allowMismatchOverride) {
          const mismatchMsg =
            targetValidation.warning ??
            `Target architecture mismatch: expected ${targetValidation.expectedLabel}, got ${targetValidation.detectedLabel}.`;
          setFlashState({
            active: false,
            progressPct: 12,
            stage: 'ARCH_MISMATCH',
            error: mismatchMsg,
            logs: [
              ...initialLogs,
              `[ARCH_MISMATCH] Flash aborted: ${mismatchMsg}`,
            ],
          });
          appendTerminalLog('error', 'UPLOAD', `Upload blocked: ${mismatchMsg}`);
          onStatus?.(mismatchMsg);
          return;
        }
        appendFlashLog(
          `[WARN] Architecture mismatch override enabled (${targetValidation.detectedLabel} -> ${targetValidation.expectedLabel}).`
        );
        appendTerminalLog(
          'error',
          'UPLOAD',
          `Mismatch override active (${targetValidation.detectedLabel} -> ${targetValidation.expectedLabel}).`
        );
      } else if (targetValidation) {
        appendFlashLog(
          `[VALIDATE] Target architecture verified: ${targetValidation.detectedLabel}.`
        );
        appendTerminalLog(
          'connection',
          'UPLOAD',
          `Validated target architecture (${targetValidation.detectedLabel}) for ${spec.modelName}.`
        );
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

      setFlashState((prev) => ({
        ...prev,
        stage: 'OPEN',
        progressPct: 18,
      }));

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
              progressPct:
                ev.stage === 'DONE'
                  ? 100
                  : Math.min(99, Math.max(prev.progressPct, Math.max(18, ev.progressPct))),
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
              progressPct:
                ev.stage === 'DONE'
                  ? 100
                  : Math.min(99, Math.max(prev.progressPct, Math.max(18, ev.progressPct))),
              stage: ev.stage,
              logs: [...prev.logs.slice(-49), `[${ev.stage}] ${ev.message}`],
            }));
          },
          offsetOpt !== undefined ? { flashOffset: offsetOpt } : undefined
        );
      }

      setFlashState((prev) => ({ ...prev, active: false, progressPct: 100, stage: 'DONE' }));
      appendTerminalLog(
        'connection',
        'UPLOAD',
        `Upload complete: flashed firmware to physical ${spec.modelName}.`
      );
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
      appendTerminalLog('error', 'UPLOAD', `Upload error: ${msg}`);
    }
  };

  const handleToggleSerialMonitor = async () => {
    if (serialHandle) {
      await serialHandle.close();
      setSerialHandle(null);
      appendFlashLog('Closed USB Serial Monitor.');
      appendTerminalLog('connection', 'USB', 'Serial Monitor disconnected.');
      return;
    }

    try {
      const port = await ensureSelectedPort();
      const handle = await openPhysicalSerialMonitor(
        port,
        baudRate,
        (line) => ingestSerialLine(line),
        (errMsg) => {
          appendFlashLog(`Serial RX error: ${errMsg}`);
          appendTerminalLog('error', 'UART_RX', `Serial RX error: ${errMsg}`);
        }
      );
      setSerialHandle(handle);
      setSerialViewTab('terminal');
      appendFlashLog(`Opened Serial Monitor (${handle.label} @ ${baudRate} baud)`);
      appendTerminalLog(
        'connection',
        'USB',
        `Serial Monitor connected (${handle.label} @ ${baudRate} baud).`
      );
      onStatus?.(`Serial Monitor connected @ ${baudRate} baud`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setFlashState((prev) => ({ ...prev, error: msg }));
      appendFlashLog(`Serial open failed: ${msg}`);
      appendTerminalLog('error', 'USB', `Serial connection failed: ${msg}`);
    }
  };

  const handleResetHardware = async () => {
    try {
      if (serialHandle) {
        await serialHandle.sendResetPulse('run');
        appendFlashLog('Sent DTR/RTS reset pulse over open serial stream.');
        appendTerminalLog('connection', 'USB', 'Sent DTR/RTS reset pulse over open serial stream.');
        return;
      }
      const port = await ensureSelectedPort();
      await port.open({ baudRate, dataBits: 8, stopBits: 1, parity: 'none' });
      try {
        await pulseBoardReset(port, 'run');
        appendFlashLog('Sent DTR/RTS hardware reset pulse.');
        appendTerminalLog('connection', 'USB', 'Sent DTR/RTS hardware reset pulse.');
      } finally {
        await port.close().catch(() => {});
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      appendFlashLog(`Reset failed: ${msg}`);
      appendTerminalLog('error', 'USB', `Hardware reset failed: ${msg}`);
    }
  };

  const handleTerminalHardReset = async () => {
    if (hardResetting) return;
    setHardResetting(true);
    const targetDesc = linkedMcu ? `${linkedMcu.name} (${spec.modelName})` : spec.modelName;
    const resetPinName =
      meta.bootloader === 'stk500v1' || meta.bootloader === 'stk500v2' ? 'RESET' : 'EN/RST';

    appendTerminalLog(
      'connection',
      'RESET',
      `Hard Reset signal asserted on ${targetDesc}: pulling DTR=LOW, RTS=HIGH (${resetPinName} LOW 90ms pulse)...`
    );

    try {
      if (serialHandle) {
        await serialHandle.sendResetPulse('run');
        appendFlashLog(`Hard Reset: pulsed physical DTR/RTS -> ${resetPinName} on open USB serial monitor.`);
        appendTerminalLog(
          'connection',
          'RESET',
          `Physical USB DTR/RTS pulse complete (${resetPinName} released HIGH) — ${targetDesc} rebooted @ ${baudRate} baud.`
        );
      } else if (selectedPort) {
        await selectedPort.open({ baudRate, dataBits: 8, stopBits: 1, parity: 'none' });
        try {
          await pulseBoardReset(selectedPort, 'run');
        } finally {
          await selectedPort.close().catch(() => {});
        }
        appendFlashLog(`Hard Reset: pulsed physical DTR/RTS -> ${resetPinName} on paired USB port.`);
        appendTerminalLog(
          'connection',
          'RESET',
          `Physical USB DTR/RTS pulse complete (${resetPinName} released HIGH) — ${targetDesc} rebooted @ ${baudRate} baud.`
        );
      } else {
        await new Promise<void>((resolve) => window.setTimeout(resolve, 90));
        appendFlashLog(`Hard Reset: simulated physical DTR/RTS -> ${resetPinName} pulse on ${targetDesc}.`);
        appendTerminalLog(
          'connection',
          'RESET',
          `Simulated physical reset complete (${resetPinName} released HIGH, 90ms pulse) — ${targetDesc} reset vector re-triggered.`
        );
      }

      if (linkedMcu) {
        onHardResetMcu?.(linkedMcu.id);
        appendTerminalLog(
          'connection',
          'RESET',
          `MCU core ${linkedMcu.name} restarted from 0x${meta.flashBase.toString(16)} (${meta.mcuChip} setup() queued).`
        );
      }

      onStatus?.(`Hard Reset complete on ${targetDesc}`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      appendFlashLog(`Hard Reset error: ${msg}`);
      appendTerminalLog('error', 'RESET', `Hard Reset signal failed: ${msg}`);
    } finally {
      setHardResetting(false);
    }
  };

  const handleSendSerialTx = async (overrideText?: string) => {
    const text = (overrideText ?? txInput).trim();
    if (!text) return;
    if (!serialHandle) {
      appendFlashLog('Connect USB Serial Monitor before transmitting.');
      appendTerminalLog(
        'error',
        'UART_TX',
        'Cannot transmit UART command: Serial Monitor is not connected.'
      );
      return;
    }
    try {
      await serialHandle.sendLine(text);
      appendTerminalLog('tx', 'UART_TX', `> ${text}`);
      if (!overrideText) setTxInput('');
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      appendFlashLog(`TX error: ${msg}`);
      appendTerminalLog('error', 'UART_TX', `Serial TX error: ${msg}`);
    }
  };

  const handleFlashToSim = (patchMode: McuPatchMode) => {
    if (!linkedMcu || !compileResult.ok || !artifacts) return;
    clearSimFlashTimers();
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

    const actionVerb = patchMode === 'hot' ? 'Hot-patching' : 'Uploading';
    setFlashState((prev) => ({
      active: true,
      progressPct: 18,
      stage: 'VALIDATE',
      error: null,
      logs: [
        ...prev.logs.slice(-46),
        `[VALIDATE] Verifying sketch for ${linkedMcu.name} (${meta.mcuChip})...`,
      ],
    }));

    const t1 = window.setTimeout(() => {
      setFlashState((prev) => ({
        ...prev,
        active: true,
        progressPct: 62,
        stage: 'PROGRAM',
        logs: [
          ...prev.logs.slice(-47),
          `[PROGRAM] ${actionVerb} rev #${nextRev} (${artifacts.flashImage.length} B) to circuit MCU ${linkedMcu.name}...`,
        ],
      }));
    }, 90);

    const t2 = window.setTimeout(() => {
      setFlashState((prev) => ({
        ...prev,
        active: false,
        progressPct: 100,
        stage: 'DONE',
        logs: [
          ...prev.logs.slice(-48),
          `[DONE] ${patchMode === 'hot' ? 'Hot-patched' : 'Flashed'} rev #${nextRev} cleanly to ${linkedMcu.name}.`,
        ],
      }));
      appendTerminalLog(
        'connection',
        'UPLOAD',
        `${patchMode === 'hot' ? 'Hot-patched' : 'Uploaded'} firmware rev #${nextRev} (${artifacts.flashImage.length} B) to ${linkedMcu.name}.`
      );
    }, 200);

    simFlashTimersRef.current = [t1, t2];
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
      // Parse container headers & extract platform metadata strictly from the uploaded binary (no manual board input)
      const parsed = parseExternalFirmwareFile(file.name, new Uint8Array(buf));
      setExternalFw(parsed);
      setExternalFwError(null);
      setAllowMismatchOverride(false);
      const resolvedOffsetHex =
        parsed.baseAddress > 0 || parsed.metadata.detectedArch === 'avr'
          ? parsed.metadata.baseAddressHex
          : `0x${(boardType === 'esp8266_nodemcu' ? 0x00000 : meta.bootloader === 'esp_slip' ? 0x10000 : meta.flashBase).toString(16)}`;
      setCustomFlashOffsetHex(resolvedOffsetHex);
      setFirmwareTab('binary');
      appendFlashLog(
        `[PARSER] Extracted ${parsed.metadata.targetPlatformId} (${parsed.metadata.targetPlatformName}) via ${parsed.metadata.extractionMethod}`
      );
      appendTerminalLog(
        'connection',
        'PARSER',
        `Loaded ${file.name}: ${parsed.metadata.targetPlatformId} (${parsed.metadata.targetPlatformName})`
      );
      const check = validateExternalFirmwareTarget(parsed, boardType);
      if (!check.compatible) {
        const warnMsg = check.warning ?? 'Firmware target mismatch detected.';
        appendFlashLog(`WARNING: ${warnMsg}`);
        appendTerminalLog('error', 'VALIDATE', warnMsg);
        onStatus?.(warnMsg);
      } else {
        appendFlashLog(`Loaded external binary: ${parsed.summary} (verified for ${spec.modelName})`);
      }
    } catch (err) {
      const parseMsg = err instanceof Error ? err.message : String(err);
      setExternalFw(null);
      setExternalFwError(parseMsg);
      appendTerminalLog('error', 'PARSER', `Binary parse failed for ${file.name}: ${parseMsg}`);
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

  // Seed initial connection log whenever a new MCU target is selected in the Hardware Lab
  useEffect(() => {
    if (seededMcuKeysRef.current.has(selectedMcuKey)) return;
    seededMcuKeysRef.current.add(selectedMcuKey);
    appendTerminalLog(
      'connection',
      'TARGET',
      `Selected MCU: ${linkedMcu ? `${linkedMcu.name} (${spec.modelName})` : spec.modelName} · ${meta.mcuChip} @ ${baudRate} baud`,
      selectedMcuKey
    );
  }, [selectedMcuKey, linkedMcu, spec.modelName, meta.mcuChip, baudRate, appendTerminalLog]);

  // Stream simulated runtime debug prints incrementally into the Serial Terminal for the active MCU
  useEffect(() => {
    if (!linkedMcu) return;
    const prevCursor = simCursorByMcuRef.current[selectedMcuKey] ?? 0;
    const startIdx = simSerialLines.length < prevCursor ? 0 : prevCursor;
    if (simSerialLines.length > startIdx) {
      const newLines = simSerialLines.slice(startIdx);
      simCursorByMcuRef.current[selectedMcuKey] = simSerialLines.length;
      for (const line of newLines) {
        appendTerminalLog('runtime', linkedMcu.name, line, selectedMcuKey);
      }
    } else if (simSerialLines.length < prevCursor) {
      simCursorByMcuRef.current[selectedMcuKey] = simSerialLines.length;
    }
  }, [linkedMcu, selectedMcuKey, simSerialLines, appendTerminalLog]);

  // Surface hardware/simulated brownout faults as error events in the Serial Terminal
  useEffect(() => {
    const isBrownout = Boolean(simState?.brownout);
    const wasBrownout = lastBrownoutByMcuRef.current[selectedMcuKey] ?? false;
    lastBrownoutByMcuRef.current[selectedMcuKey] = isBrownout;
    if (isBrownout && !wasBrownout) {
      appendTerminalLog(
        'error',
        'POWER',
        `Brownout fault on ${linkedMcu ? linkedMcu.name : spec.modelName}: supply voltage dropped below safe operating threshold.`,
        selectedMcuKey
      );
    }
  }, [simState?.brownout, selectedMcuKey, linkedMcu, spec.modelName, appendTerminalLog]);

  const activeTerminalLogs = terminalLogsByMcu[selectedMcuKey] ?? [];

  const busTopology = useMemo(
    () => discoverMcuBusTopology(linkedMcu, spec, components, connections),
    [linkedMcu, spec, components, connections]
  );

  const liveBusLevels = useMemo(
    () => sampleBusLinesFromSnapshot(busTopology, spec, simSnapshot, simState),
    [busTopology, spec, simSnapshot, simState]
  );

  // Continuously decode I2C & SPI packets from live digital connections on simulation updates
  useEffect(() => {
    if (!simSnapshot) return;
    if (!busDecoderByMcuRef.current[selectedMcuKey]) {
      busDecoderByMcuRef.current[selectedMcuKey] = createBusDecoderState();
    }
    const decoder = busDecoderByMcuRef.current[selectedMcuKey];
    const emitted = stepBusLogicSample(
      decoder,
      liveBusLevels,
      busTopology,
      simSnapshot.time,
      false
    );
    if (emitted.length > 0) {
      setBusPacketsByMcu((prev) => ({
        ...prev,
        [selectedMcuKey]: [...(prev[selectedMcuKey] ?? []).slice(-199 + emitted.length), ...emitted],
      }));
    }
  }, [selectedMcuKey, simSnapshot, liveBusLevels, busTopology]);

  const activeBusPackets = busPacketsByMcu[selectedMcuKey] ?? [];

  const handleInjectSampleBusPacket = useCallback(
    (protocol: BusProtocolType) => {
      if (!busDecoderByMcuRef.current[selectedMcuKey]) {
        busDecoderByMcuRef.current[selectedMcuKey] = createBusDecoderState();
      }
      const decoder = busDecoderByMcuRef.current[selectedMcuKey];
      const tSec = simSnapshot?.time ?? 0;
      const samples =
        protocol === 'I2C'
          ? generateI2cWaveformSamples(0x3c, false, [0x00, 0xae, 0x4f], true)
          : generateSpiWaveformSamples([0x9f, 0x05, 0xaa], [0xef, 0x40, 0x18]);
      const decoded = decodeWaveformBurst(decoder, samples, busTopology, tSec, true);
      if (decoded.length > 0) {
        setBusPacketsByMcu((prev) => ({
          ...prev,
          [selectedMcuKey]: [
            ...(prev[selectedMcuKey] ?? []).slice(-199 + decoded.length),
            ...decoded,
          ],
        }));
        const pkt = decoded[decoded.length - 1];
        appendTerminalLog(
          'runtime',
          pkt.protocol,
          `Decoded ${pkt.protocol} packet (${pkt.addressHex} ${pkt.direction} ${pkt.ackStatus}): ${pkt.hexSummary}`,
          selectedMcuKey
        );
      }
    },
    [selectedMcuKey, simSnapshot?.time, busTopology, appendTerminalLog]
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

              {targetValidation && !targetValidation.compatible && (
                <div
                  role="alert"
                  className="rounded-lg border border-amber-500/50 bg-amber-500/12 p-2.5 space-y-2 text-xs text-amber-100 shrink-0"
                >
                  <div className="flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                    <div className="flex-1 min-w-0 space-y-1">
                      <div className="font-semibold text-amber-200">
                        Target Architecture Mismatch Detected
                      </div>
                      <div className="text-[11px] text-amber-100/90 leading-relaxed">
                        {targetValidation.warning}
                      </div>
                      <div className="flex flex-wrap items-center gap-2 text-[10px] font-mono text-amber-200/90 pt-0.5">
                        <span className="px-1.5 py-0.5 rounded bg-black/30 border border-amber-500/30">
                          Selected: {targetValidation.expectedLabel}
                        </span>
                        <span className="px-1.5 py-0.5 rounded bg-black/30 border border-amber-500/30">
                          Detected: {targetValidation.detectedLabel}
                        </span>
                      </div>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 pl-6">
                    {targetValidation.recommendedBoardType &&
                    targetValidation.recommendedBoardType !== boardType ? (
                      <button
                        type="button"
                        onClick={() =>
                          handleSwitchToRecommendedBoard(targetValidation.recommendedBoardType!)
                        }
                        className="px-2 py-1 rounded border border-amber-400/60 bg-amber-500/20 hover:bg-amber-500/30 text-[11px] font-medium text-amber-100 cursor-pointer"
                      >
                        Switch Target to {MCU_BOARD_SPECS[targetValidation.recommendedBoardType].modelName}
                      </button>
                    ) : (
                      <span />
                    )}
                    <label className="inline-flex items-center gap-1.5 text-[11px] text-amber-200 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={allowMismatchOverride}
                        onChange={(e) => setAllowMismatchOverride(e.target.checked)}
                        className="accent-amber-400"
                      />
                      <span>Override &amp; allow flash anyway</span>
                    </label>
                  </div>
                </div>
              )}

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

              {targetValidation && !targetValidation.compatible && (
                <div
                  role="alert"
                  className="rounded-lg border border-amber-500/50 bg-amber-500/12 p-3 space-y-2 text-xs text-amber-100 shrink-0"
                >
                  <div className="flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                    <div className="flex-1 min-w-0 space-y-1">
                      <div className="font-semibold text-amber-200">
                        Firmware Target Architecture Mismatch
                      </div>
                      <div className="text-[11px] text-amber-100/90 leading-relaxed">
                        {targetValidation.warning}
                      </div>
                      <div className="flex flex-wrap items-center gap-2 text-[10px] font-mono text-amber-200/90 pt-0.5">
                        <span className="px-1.5 py-0.5 rounded bg-black/30 border border-amber-500/30">
                          Selected MCU: {targetValidation.expectedLabel}
                        </span>
                        <span className="px-1.5 py-0.5 rounded bg-black/30 border border-amber-500/30">
                          Firmware Arch: {targetValidation.detectedLabel}
                          {targetValidation.detectedChipHint
                            ? ` · ${targetValidation.detectedChipHint}`
                            : ''}
                        </span>
                      </div>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 pl-6">
                    {targetValidation.recommendedBoardType &&
                    targetValidation.recommendedBoardType !== boardType ? (
                      <button
                        type="button"
                        onClick={() =>
                          handleSwitchToRecommendedBoard(targetValidation.recommendedBoardType!)
                        }
                        className="px-2.5 py-1 rounded border border-amber-400/60 bg-amber-500/20 hover:bg-amber-500/30 text-[11px] font-semibold text-amber-100 cursor-pointer"
                      >
                        Switch Target to {MCU_BOARD_SPECS[targetValidation.recommendedBoardType].modelName}
                      </button>
                    ) : (
                      <span />
                    )}
                    <label className="inline-flex items-center gap-1.5 text-[11px] text-amber-200 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={allowMismatchOverride}
                        onChange={(e) => setAllowMismatchOverride(e.target.checked)}
                        className="accent-amber-400"
                      />
                      <span>Override &amp; allow flash anyway</span>
                    </label>
                  </div>
                </div>
              )}

              {externalFw ? (
                <div
                  className={`rounded-lg border p-3 space-y-3 ${
                    targetValidation && !targetValidation.compatible
                      ? 'border-amber-500/45 bg-amber-500/5'
                      : 'border-emerald-500/35 bg-emerald-500/5'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-200 font-mono text-[10px] uppercase">
                        .{externalFw.format}
                      </span>
                      <span className="text-xs font-semibold text-[var(--fs-text-1)] font-mono">
                        {externalFw.fileName}
                      </span>
                      <span
                        className={`px-1.5 py-0.5 rounded font-mono text-[10px] border ${
                          targetValidation && !targetValidation.compatible
                            ? 'bg-amber-500/20 border-amber-500/40 text-amber-200'
                            : 'bg-cyan-500/15 border-cyan-500/35 text-cyan-200'
                        }`}
                      >
                        {externalFw.detectedChipHint ?? targetValidation?.detectedLabel ?? externalFw.detectedArch}
                      </span>
                    </div>
                    <span className="text-[11px] font-mono text-emerald-300">
                      CRC32 {externalFw.crc32Hex}
                    </span>
                  </div>
                  <div className="text-[11px] text-[var(--fs-text-2)] font-mono">
                    {externalFw.summary}
                  </div>
                  <div
                    data-testid="binary-extracted-metadata"
                    className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 rounded border border-[var(--fs-border)] bg-black/25 p-2 text-[10px] font-mono"
                  >
                    <div>
                      <span className="text-[var(--fs-text-3)]">Target Platform ID: </span>
                      <span className="text-cyan-300 font-semibold">
                        {externalFw.metadata.targetPlatformId}
                      </span>
                    </div>
                    <div>
                      <span className="text-[var(--fs-text-3)]">Detected Arch: </span>
                      <span className="text-[var(--fs-text-1)] font-semibold uppercase">
                        {externalFw.metadata.detectedArch}
                      </span>
                      <span className="text-[var(--fs-text-3)]">
                        {' '}
                        ({externalFw.metadata.confidence} confidence)
                      </span>
                    </div>
                    <div>
                      <span className="text-[var(--fs-text-3)]">Entry / Base: </span>
                      <span className="text-[var(--fs-text-1)]">
                        {externalFw.metadata.entryPointHex} @ {externalFw.metadata.baseAddressHex}
                      </span>
                    </div>
                    <div>
                      <span className="text-[var(--fs-text-3)]">Parser Source: </span>
                      <span className="text-[var(--fs-text-2)]">
                        {externalFw.metadata.extractionMethod}
                      </span>
                    </div>
                    {(externalFw.metadata.appName || externalFw.metadata.appVersion || externalFw.metadata.idfOrSdkVersion) && (
                      <div className="sm:col-span-2 text-emerald-300">
                        <span className="text-[var(--fs-text-3)]">App Descriptor: </span>
                        {[
                          externalFw.metadata.appName,
                          externalFw.metadata.appVersion ? `v${externalFw.metadata.appVersion}` : undefined,
                          externalFw.metadata.idfOrSdkVersion,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </div>
                    )}
                    <div className="sm:col-span-2 flex items-center justify-between pt-1 border-t border-[var(--fs-border)]">
                      <span className="text-[var(--fs-text-3)]">
                        Auto Check vs {spec.modelName}:
                      </span>
                      {targetValidation?.compatible ? (
                        <span className="inline-flex items-center gap-1 text-emerald-300 font-semibold">
                          <CheckCircle2 className="w-3 h-3" /> Verified Match
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-amber-300 font-semibold">
                          <AlertTriangle className="w-3 h-3" /> Mismatch Detected
                        </span>
                      )}
                    </div>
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
                      className={`flex items-center gap-1.5 px-3 py-1.5 rounded text-white text-xs font-semibold disabled:opacity-40 cursor-pointer ${
                        targetValidation && !targetValidation.compatible && !allowMismatchOverride
                          ? 'bg-amber-600 hover:bg-amber-500'
                          : 'bg-emerald-600 hover:bg-emerald-500'
                      }`}
                    >
                      <Upload className="w-3.5 h-3.5" />
                      <span>
                        {targetValidation && !targetValidation.compatible && !allowMismatchOverride
                          ? 'Validate & Flash'
                          : `Flash ${externalFw.sizeBytes} B to Hardware`}
                      </span>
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

            {targetValidation && !targetValidation.compatible && (
              <div
                role="alert"
                className="rounded border border-amber-500/45 bg-amber-500/12 px-2.5 py-1.5 text-[11px] text-amber-200 flex items-center justify-between gap-2"
              >
                <div className="flex items-center gap-1.5 min-w-0">
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                  <span className="truncate">
                    Arch mismatch: {targetValidation.detectedLabel} vs {spec.modelName}
                  </span>
                </div>
                <span className="shrink-0 font-mono text-[10px] uppercase px-1.5 py-0.5 rounded bg-black/30">
                  {allowMismatchOverride ? 'Override On' : 'Blocked'}
                </span>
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

            <FirmwareUploadProgress
              targetName={linkedMcu ? `${linkedMcu.name} (${spec.modelName})` : spec.modelName}
              targetChip={meta.mcuChip}
              stage={flashState.stage}
              progressPct={flashState.progressPct}
              active={flashState.active}
              error={flashState.error}
              logs={flashState.logs}
              artifactLabel={
                firmwareTab === 'binary' && externalFw
                  ? `${externalFw.fileName} · ${externalFw.sizeBytes} B`
                  : artifacts
                    ? `${draftFilename || 'sketch.ino'} · ${artifacts.flashImage.length} B`
                    : undefined
              }
            />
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

          {/* Section 3: Live Test Bench (Serial Terminal, Sim Serial, Plotter, Pin Mapping, Bus Protocol Monitor) */}
          <div className="flex-1 min-h-[240px] flex flex-col overflow-hidden">
            <div className="px-3 py-1.5 bg-[var(--fs-surface-alt)] border-b border-[var(--fs-border)] flex items-center justify-between gap-2 shrink-0">
              <div className="flex flex-wrap items-center gap-1">
                {(
                  [
                    {
                      id: 'terminal',
                      label: `Serial Terminal (${activeTerminalLogs.length})`,
                      icon: Terminal,
                    },
                    { id: 'sim', label: `Sim Console (${simSerialLines.length})`, icon: Cpu },
                    { id: 'plotter', label: 'Plotter', icon: Activity },
                    { id: 'pins', label: `Pin Mapping (${spec.gpioPins.length})`, icon: Zap },
                    {
                      id: 'bus',
                      label: `Bus Protocol Monitor (${activeBusPackets.length})`,
                      icon: Network,
                    },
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

              {(serialViewTab === 'sim' || serialViewTab === 'plotter') && (
                <button
                  type="button"
                  onClick={() => {
                    if (serialViewTab === 'plotter') setPlotSamples([]);
                    else if (linkedMcu) onClearMcuSerial(linkedMcu.id);
                  }}
                  title="Clear output"
                  className="p-1 rounded text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)] cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {serialViewTab === 'terminal' && (
              <HardwareSerialTerminal
                targetLabel={linkedMcu ? `${linkedMcu.name} (${spec.modelName})` : spec.modelName}
                usbConnected={Boolean(serialHandle)}
                usbPortLabel={selectedPortDesc?.chipName ?? null}
                baudRate={baudRate}
                simLinked={Boolean(linkedMcu)}
                simRunning={simRunning}
                entries={activeTerminalLogs}
                txInput={txInput}
                onTxInputChange={setTxInput}
                onSendTx={(override) => void handleSendSerialTx(override)}
                onHardReset={() => void handleTerminalHardReset()}
                resetting={hardResetting}
                onClearLogs={() => {
                  setTerminalLogsByMcu((prev) => ({ ...prev, [selectedMcuKey]: [] }));
                  if (linkedMcu) {
                    simCursorByMcuRef.current[selectedMcuKey] = 0;
                    onClearMcuSerial(linkedMcu.id);
                  }
                }}
              />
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
              <HardwarePinMappingTable
                targetLabel={linkedMcu ? `${linkedMcu.name} (${spec.modelName})` : spec.modelName}
                spec={spec}
                simState={simState}
                simLinked={Boolean(linkedMcu)}
              />
            )}

            {serialViewTab === 'bus' && (
              <BusProtocolMonitor
                targetLabel={linkedMcu ? `${linkedMcu.name} (${spec.modelName})` : spec.modelName}
                topology={busTopology}
                liveLevels={liveBusLevels}
                packets={activeBusPackets}
                onInjectSamplePacket={handleInjectSampleBusPacket}
                onClearPackets={() => {
                  busDecoderByMcuRef.current[selectedMcuKey] = createBusDecoderState();
                  setBusPacketsByMcu((prev) => ({ ...prev, [selectedMcuKey]: [] }));
                }}
              />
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
