import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Binary,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Cpu,
  Download,
  ExternalLink,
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
  Wrench,
  X,
  Zap,
} from 'lucide-react';
import { triggerBinaryDownload, triggerTextDownload } from '../utils/download';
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
import { HardwareSerialMonitorOverlay } from './HardwareSerialMonitorOverlay';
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
  onToggleSimRunning?: () => void;
  onLoadCircuitPreset?: (presetKey: string) => void;
  onOpenFullIde?: (compId: string) => void;
  onOpenSpicePcb?: (tab?: 'spice' | 'montecarlo' | 'pcb' | 'inverter') => void;
  onStatus?: (msg: string) => void;
  initialSerialOverlayOpen?: boolean;
}

const MCU_CIRCUIT_PROJECT_EXAMPLES: ReadonlyArray<{ id: string; label: string }> = [
  { id: 'mcu_hydraulic_lcd_press', label: 'Project: Hydraulic Press + 16×2 LCD (Arduino)' },
  { id: 'mcu_pneumatic_oled_sorter', label: 'Project: Pneumatic Sorter + OLED (ESP32)' },
  { id: 'mcu_electro_fluid_fault_monitor', label: 'Project: Electro-Fluid Fault Alarm + LCD' },
  { id: 'esp32_relay_hydraulic', label: 'Project: ESP32 Relay Hydraulic Cylinder' },
  { id: 'arduino_opto_relay_lab', label: 'Project: Arduino Opto-Relay Mechatronic Lab' },
];

type FirmwareSourceTab = 'sketch' | 'binary';
type SerialViewTab = 'terminal' | 'sim' | 'plotter' | 'pins' | 'bus' | 'realism';

const ALL_MCU_BOARD_TYPES = Object.keys(MCU_BOARD_SPECS) as McuBoardType[];
const PLOT_COLORS = ['#38bdf8', '#34d399', '#fbbf24', '#f472b6'];

interface PlotSample {
  seq: number;
  values: number[];
}

export function extractPlotValues(line: string): number[] {
  const matches = line.match(/-?\d+(?:\.\d+)?/g);
  if (!matches || matches.length === 0) return [];
  const nums = matches
    .map((m) => Number(m))
    .filter((n) => Number.isFinite(n))
    .slice(0, 4);
  return nums;
}

function downloadBlob(data: Uint8Array | string, filename: string, mime = 'application/octet-stream') {
  if (typeof data === 'string') {
    triggerTextDownload(data, filename, mime);
  } else {
    triggerBinaryDownload(data, filename, mime);
  }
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

function resolveNonEmptyMcuFirmware(comp: CircuitComponent | null, boardType: McuBoardType): string {
  const fallback = MCU_BOARD_SPECS[boardType].defaultFirmware;
  if (!comp) return fallback;
  const raw = String(comp.properties.uploaded_firmware ?? '');
  return raw.trim().length > 0 ? raw : fallback;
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
  onToggleSimRunning,
  onLoadCircuitPreset,
  onOpenFullIde,
  onOpenSpicePcb,
  onStatus,
  initialSerialOverlayOpen = false,
}) => {
  const mcuComponents = useMemo(
    () => components.filter((c) => isMcuBoardType(c.type)),
    [components]
  );

  const [standaloneBoard, setStandaloneBoard] = useState<McuBoardType>('esp32_devkit');
  const [manualStandalone, setManualStandalone] = useState<boolean>(false);

  // Reset manualStandalone whenever the circuit's MCU component list changes (e.g. loading an example)
  const mcuIdsSignature = useMemo(() => mcuComponents.map((c) => c.id).join(','), [mcuComponents]);
  const prevMcuSigRef = useRef<string>(mcuIdsSignature);
  if (prevMcuSigRef.current !== mcuIdsSignature) {
    prevMcuSigRef.current = mcuIdsSignature;
    if (manualStandalone && mcuComponents.length > 0) {
      setManualStandalone(false);
    }
  }

  const linkedMcu = useMemo(() => {
    if (selectedMcuId) {
      const explicit = mcuComponents.find((c) => c.id === selectedMcuId);
      if (explicit) return explicit;
    }
    if (!manualStandalone && mcuComponents.length > 0) {
      return mcuComponents[0];
    }
    return null;
  }, [mcuComponents, selectedMcuId, manualStandalone]);

  useEffect(() => {
    if (manualStandalone) return;
    if (mcuComponents.length > 0) {
      const hasValidSelection =
        Boolean(selectedMcuId) && mcuComponents.some((c) => c.id === selectedMcuId);
      if (!hasValidSelection) {
        onSelectMcuId(mcuComponents[0].id);
      }
    } else if (selectedMcuId) {
      onSelectMcuId(null);
    }
  }, [mcuComponents, selectedMcuId, manualStandalone, onSelectMcuId]);

  const boardType: McuBoardType =
    linkedMcu && isMcuBoardType(linkedMcu.type) ? linkedMcu.type : standaloneBoard;
  const spec = MCU_BOARD_SPECS[boardType];
  const meta = MCU_TARGET_BINARY_META[boardType];
  const presets = MCU_SKETCH_PRESETS[boardType] ?? [];
  const simState: ComponentSimState | undefined = linkedMcu
    ? simSnapshot?.componentStates[linkedMcu.id]
    : undefined;

  // Connected displays (16x2 LCD / SSD1306 OLED) in the current circuit for live IDE telemetry preview
  const circuitDisplays = useMemo(
    () => components.filter((c) => c.type === 'lcd_1602' || c.type === 'oled_display'),
    [components]
  );

  const [firmwareTab, setFirmwareTab] = useState<FirmwareSourceTab>('sketch');
  const [showPinsHeader, setShowPinsHeader] = useState(false);
  const [draftCode, setDraftCode] = useState<string>(() =>
    resolveNonEmptyMcuFirmware(linkedMcu, boardType)
  );
  const [draftFilename, setDraftFilename] = useState<string>(() => {
    const rawName = String(linkedMcu?.properties.firmware_filename ?? '').trim();
    return rawName.length > 0 ? rawName : (presets[0]?.filename ?? 'sketch.ino');
  });

  // Sync draft code/filename when switching linked MCU or board
  const linkedRev = Number(linkedMcu?.properties.firmware_revision ?? 0);
  const linkedRawFw = String(linkedMcu?.properties.uploaded_firmware ?? '');
  useEffect(() => {
    if (linkedMcu && isMcuBoardType(linkedMcu.type)) {
      const mPresets = MCU_SKETCH_PRESETS[linkedMcu.type] ?? [];
      setDraftCode(resolveNonEmptyMcuFirmware(linkedMcu, linkedMcu.type));
      const rawName = String(linkedMcu.properties.firmware_filename ?? '').trim();
      setDraftFilename(rawName.length > 0 ? rawName : (mPresets[0]?.filename ?? 'sketch.ino'));
    } else {
      const sSpec = MCU_BOARD_SPECS[standaloneBoard];
      const sPresets = MCU_SKETCH_PRESETS[standaloneBoard] ?? [];
      setDraftCode(sSpec.defaultFirmware);
      setDraftFilename(sPresets[0]?.filename ?? 'sketch.ino');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [linkedMcu?.id, linkedRev, linkedRawFw, standaloneBoard]);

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
        setManualStandalone(false);
        onSelectMcuId(matchingComp.id);
      } else {
        setManualStandalone(true);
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
  const [bottomDrawerOpen, setBottomDrawerOpen] = useState<boolean>(true);
  const [serialOverlayOpen, setSerialOverlayOpen] = useState<boolean>(initialSerialOverlayOpen);
  const [moreMenuOpen, setMoreMenuOpen] = useState<boolean>(false);
  const moreMenuRef = useRef<HTMLDivElement>(null);
  const [dismissedSerialHint, setDismissedSerialHint] = useState<boolean>(false);
  const [txInput, setTxInput] = useState('');
  const [hardResetting, setHardResetting] = useState(false);
  const [plotSamples, setPlotSamples] = useState<PlotSample[]>([]);
  const plotSeqRef = useRef(0);
  const [copiedCli, setCopiedCli] = useState(false);

  // Sync default baud rate when switching MCU boards while USB Serial Monitor is disconnected
  useEffect(() => {
    if (!serialHandleRef.current && meta.defaultBaud) {
      setBaudRate(meta.defaultBaud);
    }
  }, [boardType, meta.defaultBaud]);

  useEffect(() => {
    if (!moreMenuOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (moreMenuRef.current && !moreMenuRef.current.contains(e.target as Node)) {
        setMoreMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMoreMenuOpen(false);
    };
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [moreMenuOpen]);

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
      if (linkedMcu) {
        appendTerminalLog('tx', 'SIM_TX', `> ${text}`);
        appendTerminalLog(
          'runtime',
          linkedMcu.name,
          simRunning
            ? `[SIM UART RX] Queued command "${text}" to ${linkedMcu.name} (${baudRate} baud)`
            : `[SIM UART] Buffered "${text}" — start simulation to execute firmware loop`
        );
        const vals = extractPlotValues(text);
        if (vals.length > 0) {
          plotSeqRef.current += 1;
          setPlotSamples((prev) => [...prev.slice(-119), { seq: plotSeqRef.current, values: vals }]);
        }
        if (!overrideText) setTxInput('');
        return;
      }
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

  // Stream simulated runtime debug prints incrementally into the Serial Terminal AND Serial Plotter for the active MCU
  useEffect(() => {
    if (!linkedMcu) return;
    const prevCursor = simCursorByMcuRef.current[selectedMcuKey] ?? 0;
    const startIdx = simSerialLines.length < prevCursor ? 0 : prevCursor;
    if (simSerialLines.length > startIdx) {
      const newLines = simSerialLines.slice(startIdx);
      simCursorByMcuRef.current[selectedMcuKey] = simSerialLines.length;
      const incomingPlotSamples: PlotSample[] = [];
      for (const line of newLines) {
        appendTerminalLog('runtime', linkedMcu.name, line, selectedMcuKey);
        const vals = extractPlotValues(line);
        if (vals.length > 0) {
          plotSeqRef.current += 1;
          incomingPlotSamples.push({ seq: plotSeqRef.current, values: vals });
        }
      }
      if (incomingPlotSamples.length > 0) {
        setPlotSamples((prev) => [...prev, ...incomingPlotSamples].slice(-120));
      }
    } else if (simSerialLines.length < prevCursor) {
      simCursorByMcuRef.current[selectedMcuKey] = simSerialLines.length;
      setPlotSamples([]);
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

  const handleVerifySketch = () => {
    if (firmwareTab === 'binary') {
      if (!externalFw) {
        onStatus?.('Load a .bin, .hex, .uf2, or .elf file to verify.');
        return;
      }
      const msg =
        targetValidation && !targetValidation.compatible
          ? targetValidation.warning ?? 'Target architecture mismatch.'
          : `Verified ${externalFw.fileName} (${externalFw.sizeBytes} B) for ${spec.modelName}.`;
      appendTerminalLog(
        targetValidation && !targetValidation.compatible ? 'error' : 'connection',
        'VERIFY',
        msg
      );
      onStatus?.(msg);
      return;
    }

    if (compileResult.ok && artifacts) {
      const msg = `Sketch verified for ${spec.modelName}: ${artifacts.flashImage.length} B Flash, ${compileResult.sramBytes} B SRAM.`;
      appendTerminalLog('connection', 'VERIFY', msg);
      onStatus?.(msg);
    } else {
      const firstErr = compileResult.errors[0];
      const msg = firstErr
        ? `Compile error on line ${firstErr.line}: ${firstErr.message}`
        : `Sketch has ${compileResult.errors.length} compiler error(s).`;
      appendTerminalLog('error', 'VERIFY', msg);
      onStatus?.(msg);
    }
  };

  const openDrawerTab = (tab: SerialViewTab) => {
    if (bottomDrawerOpen && serialViewTab === tab) {
      setBottomDrawerOpen(false);
    } else {
      setSerialViewTab(tab);
      setBottomDrawerOpen(true);
    }
  };

  const handleClearSerialConsole = useCallback(() => {
    setTerminalLogsByMcu((prev) => ({ ...prev, [selectedMcuKey]: [] }));
    if (linkedMcu) {
      simCursorByMcuRef.current[selectedMcuKey] = 0;
      onClearMcuSerial(linkedMcu.id);
    }
  }, [selectedMcuKey, linkedMcu, onClearMcuSerial]);

  useEffect(() => {
    const onOverlayShortcut = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'm') {
        e.preventDefault();
        setSerialOverlayOpen((v) => !v);
      } else if (e.key === 'Escape' && serialOverlayOpen) {
        setSerialOverlayOpen(false);
      }
    };
    window.addEventListener('keydown', onOverlayShortcut);
    return () => window.removeEventListener('keydown', onOverlayShortcut);
  }, [serialOverlayOpen]);

  const showUploadProgress =
    flashState.active || flashState.stage !== 'IDLE' || Boolean(flashState.error);

  return (
    <div
      data-testid="hardware-lab-view"
      className="relative flex-1 min-w-0 min-h-0 flex flex-col bg-[var(--fs-bg)] text-[var(--fs-text-1)] overflow-hidden"
    >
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

      {/* Row 1: Arduino-IDE-Style Single Action Toolbar */}
      <div className="h-12 px-3 bg-[var(--fs-surface)] border-b border-[var(--fs-border)] flex items-center justify-between gap-3 shrink-0">
        {/* Left: Verify, Upload, Board & Port Picker */}
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={handleVerifySketch}
            title="Verify / Compile sketch (Ctrl+B)"
            aria-label="Verify Sketch"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-[var(--fs-border-strong)] bg-[var(--fs-elevated)] hover:bg-[var(--fs-elevated-hover)] text-xs font-medium text-[var(--fs-text-1)] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Check className="w-3.5 h-3.5 text-[var(--fs-ok-text)] shrink-0" />
            <span>Verify</span>
          </button>

          <button
            type="button"
            disabled={flashState.active || (firmwareTab === 'sketch' && !compileResult.ok)}
            onClick={() => void handleFlashHardware()}
            title="Upload firmware directly to connected USB board"
            aria-label="Upload to USB Board"
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <ArrowRight className="w-3.5 h-3.5 shrink-0" />
            <span>Upload</span>
          </button>

          {linkedMcu && firmwareTab === 'sketch' && (
            <button
              type="button"
              disabled={!compileResult.ok}
              onClick={() => handleFlashToSim('reboot')}
              title={`Load sketch onto ${linkedMcu.name} in the circuit simulation`}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-[var(--fs-accent-border)] bg-[var(--fs-accent-soft)] hover:opacity-90 disabled:opacity-40 text-[var(--fs-accent-text)] text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Play className="w-3.5 h-3.5 shrink-0" />
              <span>Run in Sim</span>
            </button>
          )}

          <div className="h-5 w-px bg-[var(--fs-border)] mx-0.5 shrink-0" />

          {/* Board Selector */}
          <select
            aria-label="Select Hardware Target MCU"
            title="Select board or circuit microcontroller"
            value={linkedMcu ? `comp:${linkedMcu.id}` : `board:${standaloneBoard}`}
            onChange={(e) => {
              const v = e.target.value;
              if (v.startsWith('comp:')) {
                setManualStandalone(false);
                onSelectMcuId(v.slice(5));
              } else {
                setManualStandalone(true);
                onSelectMcuId(null);
                setStandaloneBoard(v.slice(6) as McuBoardType);
              }
            }}
            className="max-w-[230px] bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded-md px-2.5 py-1.5 text-xs font-medium text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)] cursor-pointer truncate"
          >
            {mcuComponents.length > 0 && (
              <optgroup label="Circuit MCUs (Active Schematic)">
                {mcuComponents.map((c) => {
                  const bSpec = isMcuBoardType(c.type) ? MCU_BOARD_SPECS[c.type] : null;
                  return (
                    <option key={c.id} value={`comp:${c.id}`}>
                      {c.name} · {bSpec?.modelName ?? c.type}
                    </option>
                  );
                })}
              </optgroup>
            )}
            <optgroup label="Boards (Direct USB)">
              {ALL_MCU_BOARD_TYPES.map((bt) => (
                <option key={bt} value={`board:${bt}`}>
                  {MCU_BOARD_SPECS[bt].modelName}
                </option>
              ))}
            </optgroup>
          </select>

          {/* USB Port Selector + Pair USB */}
          <div className="hidden md:flex items-center gap-1.5 min-w-0">
            <select
              aria-label="Paired USB Serial Port"
              title={
                selectedPortDesc
                  ? `Connected bridge: ${selectedPortDesc.chipName} (${selectedPortDesc.vendorName})`
                  : 'Select a paired USB serial port'
              }
              value={authorizedPorts.length === 0 ? '' : String(selectedPortIdx)}
              onChange={(e) => setSelectedPortIdx(Number(e.target.value))}
              disabled={authorizedPorts.length === 0}
              className="max-w-[175px] bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded-md px-2 py-1.5 text-xs text-[var(--fs-text-1)] disabled:opacity-60 focus:outline-none focus:border-[var(--fs-accent)] truncate"
            >
              {authorizedPorts.length === 0 ? (
                <option value="">No USB Port</option>
              ) : (
                authorizedPorts.map((p, i) => {
                  const id = identifyUsbSerialDevice(p.getInfo?.());
                  return (
                    <option key={i} value={String(i)}>
                      Port #{i + 1} · {id.chipName}
                    </option>
                  );
                })
              )}
            </select>

            <button
              type="button"
              onClick={() => void handlePairUsbPort()}
              disabled={!webSerialAvailable}
              title={
                webSerialAvailable
                  ? 'Select a physical board connected over USB'
                  : 'Web Serial requires desktop Chrome or Edge outside a restricted iframe'
              }
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-[var(--fs-border-strong)] bg-[var(--fs-elevated)] hover:bg-[var(--fs-elevated-hover)] disabled:opacity-45 text-xs font-medium text-[var(--fs-text-1)] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plug className="w-3.5 h-3.5 text-[var(--fs-accent-text)] shrink-0" />
              <span>Select Port</span>
            </button>
          </div>
        </div>

        {/* Right: Examples, Tools Menu, Serial Monitor / Plotter Icons & Back */}
        <div className="flex items-center gap-1.5 shrink-0">
          <select
            aria-label="Load Board Sketch Preset"
            title="Load a ready-to-run starter sketch or complete MCU mechatronic circuit project"
            value=""
            onChange={(e) => {
              const val = e.target.value;
              if (val.startsWith('circuit:') && onLoadCircuitPreset) {
                setManualStandalone(false);
                onLoadCircuitPreset(val.slice(8));
                setFirmwareTab('sketch');
                setShowPinsHeader(false);
                return;
              }
              const preset = presets.find((p) => p.id === val);
              if (preset) {
                setDraftCode(preset.code);
                setDraftFilename(preset.filename);
                setFirmwareTab('sketch');
                setShowPinsHeader(false);
              }
            }}
            className="hidden sm:block max-w-[185px] bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded-md px-2 py-1.5 text-xs font-medium text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)] cursor-pointer"
          >
            <option value="" disabled>
              Examples...
            </option>
            <optgroup label="Board C++ Sketches">
              {presets.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </optgroup>
            {onLoadCircuitPreset && (
              <optgroup label="MCU Mechatronic Projects">
                {MCU_CIRCUIT_PROJECT_EXAMPLES.map((ex) => (
                  <option key={ex.id} value={`circuit:${ex.id}`}>
                    {ex.label}
                  </option>
                ))}
              </optgroup>
            )}
          </select>

          {onOpenSpicePcb && (
            <button
              type="button"
              data-testid="hardware-open-pcb-btn"
              onClick={() => onOpenSpicePcb('pcb')}
              title="Open 2-Layer PCB Layout, Gerber Export & SPICE Workbench for this board"
              className="hidden md:inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-[var(--fs-accent-border)] bg-[var(--fs-accent-soft)] hover:opacity-90 text-xs font-semibold text-[var(--fs-accent-text)] transition-colors whitespace-nowrap cursor-pointer"
            >
              <Cpu className="w-3.5 h-3.5 shrink-0" />
              <span>PCB / SPICE</span>
            </button>
          )}

          {/* Tools & Export Dropdown (keeps advanced actions 1 click away) */}
          <div ref={moreMenuRef} className="relative">
            <button
              type="button"
              aria-expanded={moreMenuOpen}
              onClick={() => setMoreMenuOpen((o) => !o)}
              title="Open files, export compiled binaries, probe bootloader, or reset board"
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-[var(--fs-border)] bg-[var(--fs-elevated)] hover:bg-[var(--fs-elevated-hover)] text-xs font-medium text-[var(--fs-text-1)] transition-colors whitespace-nowrap cursor-pointer"
            >
              <Wrench className="w-3.5 h-3.5 text-[var(--fs-text-3)] shrink-0" />
              <span className="hidden xl:inline">Tools</span>
              <ChevronDown className="w-3 h-3 text-[var(--fs-text-3)] shrink-0" />
            </button>

            {moreMenuOpen && (
              <div className="absolute right-0 top-full mt-1.5 w-64 bg-[var(--fs-surface)] border border-[var(--fs-border-strong)] rounded-lg shadow-2xl z-40 py-1.5 text-xs">
                <div className="px-3 py-1 text-[10.5px] font-semibold text-[var(--fs-text-4)]">
                  Files &amp; Firmware
                </div>
                <button
                  type="button"
                  onClick={() => {
                    sketchFileRef.current?.click();
                    setMoreMenuOpen(false);
                  }}
                  className="w-full text-left px-3 py-1.5 hover:bg-[var(--fs-elevated)] flex items-center gap-2 cursor-pointer"
                >
                  <FolderOpen className="w-3.5 h-3.5 text-[var(--fs-text-3)] shrink-0" />
                  <span>Open Sketch (.ino / .cpp)...</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setFirmwareTab('binary');
                    setShowPinsHeader(false);
                    binaryFileRef.current?.click();
                    setMoreMenuOpen(false);
                  }}
                  className="w-full text-left px-3 py-1.5 hover:bg-[var(--fs-elevated)] flex items-center gap-2 cursor-pointer"
                >
                  <Binary className="w-3.5 h-3.5 text-[var(--fs-ok-text)] shrink-0" />
                  <span>Load Binary (.bin / .hex / .uf2)...</span>
                </button>

                <div className="my-1 border-t border-[var(--fs-border)]" />
                <div className="px-3 py-1 text-[10.5px] font-semibold text-[var(--fs-text-4)]">
                  Board &amp; USB Actions
                </div>
                <button
                  type="button"
                  disabled={!webSerialAvailable}
                  onClick={() => {
                    void handlePairUsbPort();
                    setMoreMenuOpen(false);
                  }}
                  className="w-full text-left px-3 py-1.5 hover:bg-[var(--fs-elevated)] disabled:opacity-40 flex items-center gap-2 cursor-pointer"
                >
                  <Plug className="w-3.5 h-3.5 text-[var(--fs-accent-text)] shrink-0" />
                  <span>Pair USB Serial Device...</span>
                </button>
                <button
                  type="button"
                  disabled={flashState.active || !webSerialAvailable}
                  onClick={() => {
                    void handleProbeBootloader();
                    setMoreMenuOpen(false);
                  }}
                  className="w-full text-left px-3 py-1.5 hover:bg-[var(--fs-elevated)] disabled:opacity-40 flex items-center gap-2 cursor-pointer"
                >
                  <Radio className="w-3.5 h-3.5 text-[var(--fs-accent-text)] shrink-0" />
                  <span>Probe Bootloader ({meta.bootloader})</span>
                </button>
                <button
                  type="button"
                  disabled={!webSerialAvailable}
                  onClick={() => {
                    void handleResetHardware();
                    setMoreMenuOpen(false);
                  }}
                  className="w-full text-left px-3 py-1.5 hover:bg-[var(--fs-elevated)] disabled:opacity-40 flex items-center gap-2 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5 text-[var(--fs-warn-text)] shrink-0" />
                  <span>Reset Board (DTR/RTS)</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    void refreshAuthorizedPorts();
                    setMoreMenuOpen(false);
                  }}
                  className="w-full text-left px-3 py-1.5 hover:bg-[var(--fs-elevated)] flex items-center gap-2 cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5 text-[var(--fs-text-3)] shrink-0" />
                  <span>Refresh USB Ports</span>
                </button>
                {linkedMcu && (
                  <button
                    type="button"
                    disabled={!compileResult.ok}
                    onClick={() => {
                      handleFlashToSim('hot');
                      setMoreMenuOpen(false);
                    }}
                    className="w-full text-left px-3 py-1.5 hover:bg-[var(--fs-elevated)] disabled:opacity-40 flex items-center gap-2 cursor-pointer"
                  >
                    <Zap className="w-3.5 h-3.5 text-[var(--fs-warn-text)] shrink-0" />
                    <span>Hot-Patch Live Sim (No Reboot)</span>
                  </button>
                )}

                {artifacts && (
                  <>
                    <div className="my-1 border-t border-[var(--fs-border)]" />
                    <div className="px-3 py-1 text-[10.5px] font-semibold text-[var(--fs-text-4)]">
                      Export Compiled Binary
                    </div>
                    <div className="px-3 py-1.5 flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        onClick={() => downloadBlob(artifacts.intelHex, `${baseName}.hex`, 'text/plain')}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded border border-[var(--fs-border)] bg-[var(--fs-input)] hover:bg-[var(--fs-elevated)] font-mono text-[11px] cursor-pointer"
                      >
                        <Download className="w-3 h-3" /> .hex
                      </button>
                      <button
                        type="button"
                        onClick={() => downloadBlob(artifacts.flashImage, `${baseName}.bin`)}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded border border-[var(--fs-border)] bg-[var(--fs-input)] hover:bg-[var(--fs-elevated)] font-mono text-[11px] cursor-pointer"
                      >
                        <Download className="w-3 h-3" /> .bin
                      </button>
                      <button
                        type="button"
                        onClick={() => downloadBlob(artifacts.elfBytes, `${baseName}.elf`)}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded border border-[var(--fs-border)] bg-[var(--fs-input)] hover:bg-[var(--fs-elevated)] font-mono text-[11px] cursor-pointer"
                      >
                        <Download className="w-3 h-3" /> .elf
                      </button>
                      {artifacts.uf2Bytes && (
                        <button
                          type="button"
                          onClick={() => {
                            if (artifacts.uf2Bytes) downloadBlob(artifacts.uf2Bytes, `${baseName}.uf2`);
                          }}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded border border-[var(--fs-border)] bg-[var(--fs-input)] hover:bg-[var(--fs-elevated)] font-mono text-[11px] cursor-pointer"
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
                      className="w-full text-left px-3 py-1.5 hover:bg-[var(--fs-elevated)] flex items-center gap-2 cursor-pointer"
                    >
                      {copiedCli ? (
                        <Check className="w-3.5 h-3.5 text-[var(--fs-ok-text)] shrink-0" />
                      ) : (
                        <Copy className="w-3.5 h-3.5 text-[var(--fs-text-3)] shrink-0" />
                      )}
                      <span>{copiedCli ? 'Copied CLI Command' : 'Copy CLI Flash Command'}</span>
                    </button>
                  </>
                )}
              </div>
            )}
          </div>

          <div className="h-5 w-px bg-[var(--fs-border)] mx-0.5 shrink-0" />

          {/* Arduino-IDE Top-Right Serial Monitor, Overlay & Plotter Quick Toggles */}
          <button
            type="button"
            onClick={() => openDrawerTab('terminal')}
            aria-pressed={bottomDrawerOpen && serialViewTab === 'terminal'}
            title="Toggle Serial Monitor Drawer"
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
              bottomDrawerOpen && serialViewTab === 'terminal'
                ? 'bg-[var(--fs-accent-soft)] border-[var(--fs-accent-border)] text-[var(--fs-accent-text)] font-semibold'
                : 'border-[var(--fs-border)] bg-[var(--fs-elevated)] text-[var(--fs-text-2)] hover:text-[var(--fs-text-1)]'
            }`}
          >
            <Terminal className="w-3.5 h-3.5 shrink-0" />
            <span className="hidden lg:inline">Serial Monitor</span>
          </button>

          <button
            type="button"
            data-testid="toggle-serial-overlay-btn"
            onClick={() => setSerialOverlayOpen((v) => !v)}
            aria-pressed={serialOverlayOpen}
            aria-label="Toggle Serial Monitor Overlay"
            title="Open floating Serial Monitor Overlay (Ctrl+Shift+M)"
            className={`inline-flex items-center gap-1 px-2 py-1.5 rounded-md border text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
              serialOverlayOpen
                ? 'bg-[var(--fs-accent-soft)] border-[var(--fs-accent-border)] text-[var(--fs-accent-text)] font-semibold'
                : 'border-[var(--fs-border)] bg-[var(--fs-elevated)] text-[var(--fs-text-2)] hover:text-[var(--fs-text-1)]'
            }`}
          >
            <ExternalLink className="w-3.5 h-3.5 shrink-0" />
            <span className="hidden xl:inline">Overlay</span>
          </button>

          <button
            type="button"
            onClick={() => openDrawerTab('plotter')}
            aria-pressed={bottomDrawerOpen && serialViewTab === 'plotter'}
            title="Toggle Serial Plotter"
            className={`p-1.5 rounded-md border transition-colors cursor-pointer ${
              bottomDrawerOpen && serialViewTab === 'plotter'
                ? 'bg-[var(--fs-accent-soft)] border-[var(--fs-accent-border)] text-[var(--fs-accent-text)]'
                : 'border-[var(--fs-border)] bg-[var(--fs-elevated)] text-[var(--fs-text-2)] hover:text-[var(--fs-text-1)]'
            }`}
          >
            <Activity className="w-3.5 h-3.5" />
          </button>

          {onOpenSimCanvas && (
            <button
              type="button"
              onClick={onOpenSimCanvas}
              title="Return to 2D Circuit Schematic"
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-[var(--fs-border)] bg-[var(--fs-elevated)] hover:bg-[var(--fs-elevated-hover)] text-xs font-medium text-[var(--fs-text-2)] hover:text-[var(--fs-text-1)] whitespace-nowrap cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden sm:inline">2D Circuit</span>
            </button>
          )}
        </div>
      </div>

      {/* Row 2: Flat Arduino-Style Sketch Tabs & Quiet Build Summary */}
      <div className="h-9 px-3 bg-[var(--fs-surface-alt)] border-b border-[var(--fs-border)] flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-1 h-full min-w-0">
          <div role="button" tabIndex={0}
            onClick={() => {
              setFirmwareTab('sketch');
              setShowPinsHeader(false);
            }}
            className={`h-full flex items-center gap-1.5 px-3 border-b-2 text-xs font-medium transition-colors cursor-pointer ${
              firmwareTab === 'sketch' && !showPinsHeader
                ? 'border-[var(--fs-accent)] text-[var(--fs-text-1)] bg-[var(--fs-bg)] font-semibold'
                : 'border-transparent text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)]'
            }`}
          >
            <FileCode2 className="w-3.5 h-3.5 text-[var(--fs-accent-text)] shrink-0" />
            {firmwareTab === 'sketch' && !showPinsHeader ? (
              <input
                type="text"
                aria-label="Sketch filename"
                value={draftFilename}
                onChange={(e) => setDraftFilename(e.target.value)}
                onClick={(e) => e.stopPropagation()}
                className="w-36 bg-transparent font-mono text-xs text-[var(--fs-text-1)] focus:outline-none focus:underline"
              />
            ) : (
              <span className="font-mono">{draftFilename || 'sketch.ino'}</span>
            )}
          </div>

          <button
            type="button"
            onClick={() => {
              setFirmwareTab('sketch');
              setShowPinsHeader(true);
            }}
            className={`h-full flex items-center gap-1.5 px-3 border-b-2 text-xs font-mono transition-colors whitespace-nowrap cursor-pointer ${
              firmwareTab === 'sketch' && showPinsHeader
                ? 'border-[var(--fs-accent)] text-[var(--fs-text-1)] bg-[var(--fs-bg)] font-semibold'
                : 'border-transparent text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)]'
            }`}
          >
            <span>pins.h</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setFirmwareTab('binary');
              setShowPinsHeader(false);
            }}
            className={`h-full flex items-center gap-1.5 px-3 border-b-2 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
              firmwareTab === 'binary'
                ? 'border-[var(--fs-ok-border)] text-[var(--fs-text-1)] bg-[var(--fs-bg)] font-semibold'
                : 'border-transparent text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)]'
            }`}
          >
            <Binary className="w-3.5 h-3.5 text-[var(--fs-ok-text)] shrink-0" />
            <span>Flash Binary</span>
          </button>
        </div>

        {/* Unboxed Quiet Metadata (MCU chip + compile status) */}
        <div className="flex items-center gap-2 text-[11px] font-mono tabular-nums text-[var(--fs-text-3)] shrink-0">
          <span className="hidden sm:inline">{meta.mcuChip}</span>
          <span className="hidden sm:inline text-[var(--fs-text-4)]" aria-hidden="true">·</span>
          {firmwareTab === 'binary' ? (
            externalFw ? (
              <span className="text-[var(--fs-ok-text)] font-semibold">
                {externalFw.fileName} ({externalFw.sizeBytes} B)
              </span>
            ) : (
              <span>No binary loaded</span>
            )
          ) : compileResult.ok && artifacts ? (
            <span className="inline-flex items-center gap-1 text-[var(--fs-ok-text)] font-semibold">
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
              <span>
                Ready · {artifacts.flashImage.length} B Flash
              </span>
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 text-[var(--fs-err-text)] font-semibold">
              <AlertCircle className="w-3.5 h-3.5 shrink-0" />
              <span>{compileResult.errors.length} error(s)</span>
            </span>
          )}
        </div>
      </div>

      {/* Row 3: Live Circuit MCU & Connected LCD/OLED Telemetry Bar */}
      {linkedMcu && (
        <div
          data-testid="hardware-linked-circuit-bar"
          className="px-3 py-1.5 bg-[var(--fs-surface)] border-b border-[var(--fs-border)] flex flex-wrap items-center justify-between gap-2 text-xs shrink-0"
        >
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded border border-[var(--fs-accent-border)] bg-[var(--fs-accent-soft)] text-[var(--fs-accent-text)] font-mono text-[11px] font-semibold">
              <Cpu className="w-3 h-3 shrink-0" />
              <span>
                Linked Circuit MCU: {linkedMcu.name} ({spec.modelName})
              </span>
            </span>

            {circuitDisplays.map((disp) => {
              const dispState = simSnapshot?.componentStates[disp.id];
              const liveLines = dispState?.displayLines;
              const line1 =
                liveLines && liveLines.length > 0
                  ? liveLines[0]
                  : String(disp.properties.text_line1 ?? 'Ready');
              const line2 =
                liveLines && liveLines.length > 1
                  ? liveLines[1]
                  : String(disp.properties.text_line2 ?? '');
              const isOled = disp.type === 'oled_display';
              return (
                <div
                  key={disp.id}
                  data-testid={`hardware-live-display-${disp.id}`}
                  className={`inline-flex items-center gap-2 px-2.5 py-0.5 rounded border font-mono text-[11px] ${
                    isOled
                      ? 'bg-[#06131f] border-cyan-500/50 text-cyan-300'
                      : 'bg-[#1a2e10] border-lime-500/50 text-lime-300'
                  }`}
                  title={`Live ${disp.name} screen output from circuit simulation`}
                >
                  <span className="text-[9px] uppercase tracking-wider opacity-75 font-bold">
                    {disp.name}:
                  </span>
                  <span className="truncate max-w-[260px]">
                    {line1}
                    {line2 ? ` | ${line2}` : ''}
                  </span>
                </div>
              );
            })}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {onToggleSimRunning && (
              <button
                type="button"
                onClick={onToggleSimRunning}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded border text-[11px] font-semibold transition-colors cursor-pointer ${
                  simRunning
                    ? 'border-[var(--fs-ok-border)] bg-[var(--fs-ok-soft)] text-[var(--fs-ok-text)]'
                    : 'border-[var(--fs-border-strong)] bg-[var(--fs-elevated)] hover:bg-[var(--fs-elevated-hover)] text-[var(--fs-text-1)]'
                }`}
                title={simRunning ? 'Pause circuit simulation' : 'Start live circuit simulation'}
              >
                <Play className="w-3 h-3 shrink-0" />
                <span>{simRunning ? 'Sim Running' : 'Start Sim'}</span>
              </button>
            )}
            {onOpenFullIde && (
              <button
                type="button"
                onClick={() => onOpenFullIde(linkedMcu.id)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[var(--fs-border-strong)] bg-[var(--fs-elevated)] hover:bg-[var(--fs-elevated-hover)] text-[11px] font-medium text-[var(--fs-text-1)] transition-colors cursor-pointer"
                title="Open step-by-step debugger, breakpoints, and full pinout modal"
              >
                <Cpu className="w-3 h-3 text-[var(--fs-accent-text)] shrink-0" />
                <span>Debugger &amp; Pinout</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* Main Full-Width Editor Workspace */}
      <div className="flex-1 min-h-[240px] flex flex-col overflow-hidden">
        {/* Optional Subtle Web Serial Notice (only if unavailable & not dismissed) */}
        {!webSerialAvailable && !dismissedSerialHint && (
          <div className="px-3 py-1.5 bg-[var(--fs-surface-muted)] border-b border-[var(--fs-border)] flex items-center justify-between gap-3 text-[11px] text-[var(--fs-text-2)] shrink-0">
            <div className="flex items-center gap-2 min-w-0 truncate">
              <AlertTriangle className="w-3.5 h-3.5 text-[var(--fs-warn-text)] shrink-0" />
              <span className="truncate">
                {restrictedIframe
                  ? 'Direct USB flashing requires opening this app in its own Chrome or Edge tab — you can still write, verify, simulate, and export .hex/.bin files here.'
                  : 'Direct USB flashing requires Chrome or Edge — you can still write, verify, simulate, and export .hex/.bin files here.'}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setDismissedSerialHint(true)}
              aria-label="Dismiss browser notice"
              className="p-0.5 text-[var(--fs-text-4)] hover:text-[var(--fs-text-1)] cursor-pointer shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Single Clean Architecture Mismatch Alert (only if incompatible) */}
        {targetValidation && !targetValidation.compatible && (
          <div
            role="alert"
            className="mx-3 mt-2.5 rounded-md border border-[var(--fs-warn-border)] bg-[var(--fs-warn-soft)] px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--fs-warn-text)] shrink-0"
          >
            <div className="flex items-center gap-2 min-w-0 font-medium">
              <AlertTriangle className="w-4 h-4 text-[var(--fs-warn-text)] shrink-0" />
              <span className="truncate">
                {targetValidation.warning}
              </span>
            </div>
            <div className="flex items-center gap-3 shrink-0">
              {targetValidation.recommendedBoardType &&
                targetValidation.recommendedBoardType !== boardType && (
                  <button
                    type="button"
                    onClick={() =>
                      handleSwitchToRecommendedBoard(targetValidation.recommendedBoardType!)
                    }
                    className="px-2.5 py-1 rounded border border-[var(--fs-warn-border)] bg-[var(--fs-surface)] hover:bg-[var(--fs-elevated)] text-[11px] font-semibold text-[var(--fs-warn-text)] cursor-pointer"
                  >
                    Switch to {MCU_BOARD_SPECS[targetValidation.recommendedBoardType].modelName}
                  </button>
                )}
              <label className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[var(--fs-warn-text)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={allowMismatchOverride}
                  onChange={(e) => setAllowMismatchOverride(e.target.checked)}
                  className="accent-amber-500"
                />
                <span>Allow anyway</span>
              </label>
            </div>
          </div>
        )}

        {/* Editor or Binary Flasher Body */}
        {firmwareTab === 'sketch' ? (
          <div className="flex-1 min-h-[240px] flex flex-col p-3 gap-2 overflow-hidden">
            <div className="flex-1 min-h-[220px] flex flex-col overflow-hidden">
              {showPinsHeader ? (
                <pre className="flex-1 overflow-auto rounded-md border border-[var(--fs-border-strong)] bg-[#080d16] p-4 font-mono text-xs leading-6 text-cyan-200">
                  {buildPinsHeaderText(boardType)}
                </pre>
              ) : (
                <McuCodeEditor
                  value={draftCode}
                  onChange={setDraftCode}
                  errors={compileResult.errors}
                  languageLabel={`${spec.modelName} C++`}
                  boardType={boardType}
                  mcuComponent={linkedMcu}
                  components={components}
                  connections={connections}
                  onVerifyShortcut={handleVerifySketch}
                  onFlashShortcut={() =>
                    linkedMcu ? handleFlashToSim('reboot') : void handleFlashHardware()
                  }
                />
              )}
            </div>

            {!compileResult.ok && compileResult.errors.length > 0 && (
              <div className="max-h-24 overflow-y-auto rounded-md border border-[var(--fs-err-border)] bg-[var(--fs-err-soft)] px-3 py-2 text-xs font-mono text-[var(--fs-err-text)] space-y-0.5 shrink-0">
                {compileResult.errors.map((err, i) => (
                  <div key={i}>
                    Line {err.line}: {err.message}
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : (
          /* Clean External Binary Flasher Tab (.bin / .hex / .uf2 / .elf) */
          <div className="flex-1 min-h-0 flex flex-col p-4 gap-3 overflow-y-auto">
            <div className="rounded-lg border border-dashed border-[var(--fs-border-strong)] bg-[var(--fs-surface)] p-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
              <div className="space-y-1">
                <div className="text-sm font-semibold text-[var(--fs-text-1)] flex items-center gap-2">
                  <HardDrive className="w-4 h-4 text-[var(--fs-ok-text)]" />
                  <span>Load Compiled Firmware File</span>
                </div>
                <p className="text-xs text-[var(--fs-text-3)]">
                  Pick a <code className="font-mono">.hex</code>, <code className="font-mono">.bin</code>, <code className="font-mono">.uf2</code>, or <code className="font-mono">.elf</code> file built from Arduino IDE, PlatformIO, or ESP-IDF.
                </p>
              </div>
              <button
                type="button"
                onClick={() => binaryFileRef.current?.click()}
                className="shrink-0 inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold cursor-pointer"
              >
                <FolderOpen className="w-3.5 h-3.5" />
                <span>Browse File...</span>
              </button>
            </div>

            {externalFwError && (
              <div className="rounded-md border border-[var(--fs-err-border)] bg-[var(--fs-err-soft)] p-3 text-xs text-[var(--fs-err-text)] flex items-start gap-2">
                <AlertCircle className="w-4 h-4 text-[var(--fs-err-text)] shrink-0 mt-0.5" />
                <span>{externalFwError}</span>
              </div>
            )}

            {externalFw && (
              <div className="rounded-lg border border-[var(--fs-border)] bg-[var(--fs-surface)] p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="font-mono font-semibold text-[var(--fs-text-1)]">
                      {externalFw.fileName}
                    </span>
                    <span className="text-[var(--fs-text-4)]" aria-hidden="true">·</span>
                    <span className="font-mono text-[var(--fs-text-3)]">
                      {externalFw.sizeBytes} B
                    </span>
                    <span className="text-[var(--fs-text-4)]" aria-hidden="true">·</span>
                    <span className="font-mono font-semibold text-[var(--fs-ok-text)]">
                      CRC32 {externalFw.crc32Hex}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <label className="flex items-center gap-1.5 text-xs text-[var(--fs-text-3)]">
                      <span>Offset:</span>
                      <input
                        type="text"
                        value={customFlashOffsetHex}
                        onChange={(e) => setCustomFlashOffsetHex(e.target.value)}
                        className="w-24 bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1 font-mono text-xs text-[var(--fs-text-1)]"
                      />
                    </label>
                    <button
                      type="button"
                      disabled={flashState.active}
                      onClick={() => void handleFlashHardware()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold disabled:opacity-40 cursor-pointer"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      <span>Upload Binary</span>
                    </button>
                  </div>
                </div>

                <div
                  data-testid="binary-extracted-metadata"
                  className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-2 border-t border-[var(--fs-border)] text-[11px] font-mono text-[var(--fs-text-2)]"
                >
                  <div>
                    <span className="text-[var(--fs-text-3)]">Target: </span>
                    <span className="text-[var(--fs-accent-text)] font-semibold">
                      {externalFw.metadata.targetPlatformId}
                    </span>
                  </div>
                  <div>
                    <span className="text-[var(--fs-text-3)]">Arch: </span>
                    <span className="uppercase">{externalFw.metadata.detectedArch}</span>
                  </div>
                  <div>
                    <span className="text-[var(--fs-text-3)]">Base: </span>
                    <span>{externalFw.metadata.baseAddressHex}</span>
                  </div>
                </div>
              </div>
            )}

            {activeHexDump && (
              <div className="flex-1 min-h-[160px] flex flex-col">
                <div className="text-[11px] font-medium text-[var(--fs-text-3)] mb-1">
                  Memory Preview (First 512 Bytes)
                </div>
                <pre className="flex-1 overflow-auto rounded-md border border-[var(--fs-border)] bg-[#080d16] p-3 font-mono text-[11px] leading-5 text-slate-300">
                  {activeHexDump}
                </pre>
              </div>
            )}
          </div>
        )}

        {/* Contextual Upload Progress / Bootloader Probe Strip (only shown when active or after an action) */}
        {(showUploadProgress || probeResult) && (
          <div className="px-3 pb-2 space-y-1.5 shrink-0">
            {probeResult && (
              <div className="rounded-md border border-[var(--fs-ok-border)] bg-[var(--fs-ok-soft)] px-3 py-1.5 text-xs font-mono text-[var(--fs-ok-text)] flex items-center justify-between gap-2">
                <span>
                  Detected {probeResult.chipDescription} ({probeResult.bootloader})
                  {probeResult.chipIdHex ? ` · ID ${probeResult.chipIdHex}` : ''}
                </span>
                <button
                  type="button"
                  onClick={() => setProbeResult(null)}
                  aria-label="Dismiss bootloader probe result"
                  className="text-[var(--fs-ok-text)] opacity-75 hover:opacity-100 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
            {showUploadProgress && (
              <div className="relative">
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
                {!flashState.active && (
                  <button
                    type="button"
                    onClick={() =>
                      setFlashState((prev) => ({ ...prev, stage: 'IDLE', progressPct: 0, error: null }))
                    }
                    aria-label="Dismiss upload status"
                    className="absolute right-2 top-2 p-1 rounded text-[var(--fs-text-4)] hover:text-[var(--fs-text-1)] cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Bottom Collapsible Arduino-IDE Output & Serial Monitor Drawer */}
      <div
        data-testid="hardware-bottom-drawer"
        className={`shrink-0 flex flex-col border-t border-[var(--fs-border-strong)] bg-[var(--fs-surface)] overflow-hidden transition-all ${
          bottomDrawerOpen ? 'h-[32%] min-h-[190px] max-h-[45%]' : 'h-9'
        }`}
      >
        {/* Drawer Header Bar */}
        <div className="h-9 px-3 bg-[var(--fs-surface-alt)] border-b border-[var(--fs-border)] flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-1 h-full overflow-x-auto">
            {(
              [
                {
                  id: 'terminal',
                  label:
                    activeTerminalLogs.length > 0
                      ? `Serial Monitor (${activeTerminalLogs.length})`
                      : 'Serial Monitor',
                  icon: Terminal,
                },
                { id: 'plotter', label: 'Plotter', icon: Activity },
                { id: 'pins', label: 'Pins', icon: Zap },
                {
                  id: 'bus',
                  label:
                    activeBusPackets.length > 0
                      ? `I2C / SPI (${activeBusPackets.length})`
                      : 'I2C / SPI',
                  icon: Network,
                },
                {
                  id: 'realism',
                  label: hardwareRealism.enabled ? 'Realism (ON)' : 'Realism',
                  icon: Gauge,
                },
                ...(linkedMcu
                  ? [{ id: 'sim' as const, label: 'Sim Output', icon: Cpu }]
                  : []),
              ] as const
            ).map((t) => {
              const Icon = t.icon;
              const isActive = bottomDrawerOpen && serialViewTab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => {
                    setSerialViewTab(t.id);
                    setBottomDrawerOpen(true);
                  }}
                  className={`h-full inline-flex items-center gap-1.5 px-2.5 border-b-2 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                    isActive
                      ? 'border-[var(--fs-accent)] text-[var(--fs-text-1)] font-semibold'
                      : 'border-transparent text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)]'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  <span>{t.label}</span>
                </button>
              );
            })}
          </div>

          {/* Right Controls: Baud, Connect/Disconnect Serial, Reset & Collapse */}
          <div className="flex items-center gap-1.5 shrink-0">
            <select
              aria-label="Serial Baud Rate"
              title="Serial communication speed (baud)"
              value={baudRate}
              onChange={(e) => setBaudRate(Number(e.target.value))}
              className="bg-[var(--fs-input)] border border-[var(--fs-border)] rounded px-2 py-0.5 text-[11px] font-mono tabular-nums text-[var(--fs-text-1)] cursor-pointer"
            >
              {[9600, 57600, 115200, 230400, 460800, 921600].map((b) => (
                <option key={b} value={b}>
                  {b} baud
                </option>
              ))}
            </select>

            <button
              type="button"
              disabled={!webSerialAvailable}
              onClick={() => void handleToggleSerialMonitor()}
              title={serialHandle ? 'Disconnect USB Serial Monitor' : 'Connect USB Serial Monitor'}
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[11px] font-semibold disabled:opacity-40 whitespace-nowrap cursor-pointer ${
                serialHandle
                  ? 'border-[var(--fs-err-border)] bg-[var(--fs-err-soft)] text-[var(--fs-err-text)]'
                  : 'border-[var(--fs-ok-border)] bg-[var(--fs-ok-soft)] text-[var(--fs-ok-text)]'
              }`}
            >
              {serialHandle ? <Unplug className="w-3 h-3" /> : <Plug className="w-3 h-3" />}
              <span className="hidden sm:inline">{serialHandle ? 'Disconnect' : 'Connect'}</span>
            </button>

            {(serialViewTab === 'sim' || serialViewTab === 'plotter') && bottomDrawerOpen && (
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

            <button
              type="button"
              onClick={() => setBottomDrawerOpen((o) => !o)}
              title={bottomDrawerOpen ? 'Minimize bottom panel' : 'Expand bottom panel'}
              aria-label={bottomDrawerOpen ? 'Minimize bottom panel' : 'Expand bottom panel'}
              className="p-1 rounded text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated)] cursor-pointer"
            >
              {bottomDrawerOpen ? (
                <ChevronDown className="w-4 h-4" />
              ) : (
                <ChevronUp className="w-4 h-4" />
              )}
            </button>
          </div>
        </div>

        {/* Drawer Body */}
        {bottomDrawerOpen && (
          <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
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
                onClearLogs={handleClearSerialConsole}
                onOpenOverlay={() => setSerialOverlayOpen((v) => !v)}
                overlayOpen={serialOverlayOpen}
              />
            )}

            {serialViewTab === 'sim' && (
              <div className="flex-1 overflow-y-auto bg-[#080d16] p-3 font-mono text-xs leading-5 text-sky-300 space-y-0.5">
                {!linkedMcu ? (
                  <div className="text-slate-500">
                    Standalone mode active — place or select an MCU on the 2D schematic to stream simulated UART logs here.
                  </div>
                ) : simSerialLines.length === 0 ? (
                  <div className="text-slate-500">
                    No simulated serial output yet. Press Start (F5) in the top bar to run {linkedMcu.name}.
                  </div>
                ) : (
                  simSerialLines.map((line, idx) => <div key={idx}>{line}</div>)
                )}
              </div>
            )}

            {serialViewTab === 'plotter' && (
              <div className="flex-1 flex flex-col p-3 bg-[#080d16] gap-2 overflow-hidden">
                <div className="flex items-center justify-between text-[11px] font-mono text-slate-400">
                  <span>Serial Plotter ({plotSamples.length} samples)</span>
                  <div className="flex items-center gap-3">
                    {PLOT_COLORS.map((col, idx) => (
                      <span key={idx} className="inline-flex items-center gap-1.5">
                        <span className="w-2.5 h-0.5 rounded-full" style={{ backgroundColor: col }} />
                        CH{idx + 1}
                      </span>
                    ))}
                  </div>
                </div>
                {plotSamples.length < 2 ? (
                  <div className="flex-1 flex items-center justify-center text-xs font-mono text-slate-500">
                    Print comma-separated numbers over Serial (e.g. &quot;12.4, 3.28&quot;) to plot live graphs.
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

            {serialViewTab === 'realism' && (
              <div className="flex-1 overflow-y-auto p-4 bg-[var(--fs-surface)]">
                <div className="max-w-4xl grid grid-cols-1 md:grid-cols-2 gap-6">
                  {/* Left: Variance Presets & Sliders */}
                  <div className="space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-[var(--fs-text-1)]">
                        Real-World Hardware Tolerance
                      </span>
                      <label className="inline-flex items-center gap-1.5 text-xs cursor-pointer">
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
                          className="accent-amber-500"
                        />
                        <span className="text-[var(--fs-text-2)]">Enable ± Variance</span>
                      </label>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                      {REALISM_PRESETS.map((p) => {
                        const active = hardwareRealism.preset === p.id;
                        return (
                          <button
                            key={p.id}
                            type="button"
                            title={p.description}
                            onClick={() =>
                              onUpdateHardwareRealism(
                                buildRealismConfigFromPreset(p.id, hardwareRealism.seed)
                              )
                            }
                            className={`px-2 py-1.5 rounded border text-xs font-medium transition-colors cursor-pointer ${
                              active
                                ? 'border-[var(--fs-warn-border)] bg-[var(--fs-warn-soft)] text-[var(--fs-warn-text)] font-semibold'
                                : 'border-[var(--fs-border)] bg-[var(--fs-input)] text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)]'
                            }`}
                          >
                            {p.shortLabel}
                          </button>
                        );
                      })}
                    </div>

                    <div className="grid grid-cols-2 gap-4 pt-1">
                      <label className="space-y-1">
                        <div className="flex justify-between font-mono text-[11px] text-[var(--fs-text-3)] tabular-nums">
                          <span>Tolerance</span>
                          <span className="text-[var(--fs-text-1)] font-semibold">
                            ±{hardwareRealism.globalTolerancePct.toFixed(1)}%
                          </span>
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
                          className="w-full accent-amber-500"
                        />
                      </label>

                      <label className="space-y-1">
                        <div className="flex justify-between font-mono text-[11px] text-[var(--fs-text-3)] tabular-nums">
                          <span>Bias Trim</span>
                          <span className="text-[var(--fs-text-1)] font-semibold">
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
                          className="w-full accent-amber-500"
                        />
                      </label>
                    </div>
                  </div>

                  {/* Right: Live Board Rail & Quick Trim */}
                  <div className="space-y-2.5 text-xs font-mono tabular-nums border-t md:border-t-0 md:border-l border-[var(--fs-border)] pt-3 md:pt-0 md:pl-6">
                    <div className="flex items-center justify-between">
                      <span className="text-[var(--fs-text-3)]">Effective Efficiency</span>
                      <span className="text-[var(--fs-warn-text)] font-semibold">
                        {resolvedMcuEff.effectivePct.toFixed(1)}% (
                        {resolvedMcuEff.deltaPct >= 0 ? '+' : ''}
                        {resolvedMcuEff.deltaPct.toFixed(1)}%)
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-[var(--fs-text-3)]">Logic Rail &amp; ADC Noise</span>
                      <span
                        className={
                          predictedBrownout
                            ? 'text-[var(--fs-err-text)] font-semibold'
                            : 'text-[var(--fs-ok-text)] font-semibold'
                        }
                      >
                        {effectiveCoreVolt.toFixed(2)}V / {spec.logicVoltage.toFixed(1)}V · ±
                        {(resolvedMcuEff.noiseAmplitude * 100).toFixed(1)}%
                      </span>
                    </div>

                    {predictedBrownout && (
                      <div className="rounded border border-[var(--fs-err-border)] bg-[var(--fs-err-soft)] px-2.5 py-1.5 text-[11px] text-[var(--fs-err-text)] flex items-center gap-2 font-sans">
                        <AlertTriangle className="w-3.5 h-3.5 text-[var(--fs-err-text)] shrink-0" />
                        <span>Brownout risk: supply rail dropped below 72% of {spec.logicVoltage}V.</span>
                      </div>
                    )}

                    {linkedMcu && (
                      <div className="pt-2 border-t border-[var(--fs-border)] flex flex-wrap items-center justify-between gap-2">
                        <span className="text-[11px] text-[var(--fs-text-3)] inline-flex items-center gap-1.5 font-sans">
                          <SlidersHorizontal className="w-3.5 h-3.5" />
                          <span>{linkedMcu.name} Trim</span>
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
                              className="px-2 py-1 rounded border border-[var(--fs-border)] bg-[var(--fs-input)] hover:bg-[var(--fs-elevated)] text-[11px] cursor-pointer"
                            >
                              {step === 0 ? '0%' : step > 0 ? `+${step}%` : `${step}%`}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Floating Draggable Serial Monitor Overlay for Selected MCU */}
      <HardwareSerialMonitorOverlay
        open={serialOverlayOpen}
        onClose={() => setSerialOverlayOpen(false)}
        targetLabel={linkedMcu ? `${linkedMcu.name} (${spec.modelName})` : spec.modelName}
        usbConnected={Boolean(serialHandle)}
        usbPortLabel={selectedPortDesc?.chipName ?? null}
        baudRate={baudRate}
        onChangeBaudRate={setBaudRate}
        simLinked={Boolean(linkedMcu)}
        simRunning={simRunning}
        entries={activeTerminalLogs}
        txInput={txInput}
        onTxInputChange={setTxInput}
        onSendTx={(override) => void handleSendSerialTx(override)}
        onClearConsole={handleClearSerialConsole}
        onHardReset={() => void handleTerminalHardReset()}
        resetting={hardResetting}
      />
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
