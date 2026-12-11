import React, { useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  BarChart3,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Cpu,
  Download,
  Eye,
  EyeOff,
  FileCode2,
  FolderOpen,
  Layers,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Sliders,
  Upload,
  X,
  Zap,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { CircuitComponent, CircuitConnection, CircuitData } from '../types/circuit';
import {
  MonteCarloConfig,
  MonteCarloResult,
  SpiceAnalysisMode,
  SpiceSweepConfig,
  SpiceSweepResult,
  SpiceSweptParameterId,
  createDefaultMonteCarloConfig,
  createDefaultSpiceSweepConfig,
  getSweptParameterMetadata,
  runMonteCarloAnalysis,
  runSpiceParameterSweep,
} from '../engine/spiceSweepAndMonteCarlo';
import {
  GerberFileArtifact,
  PcbBoardConfig,
  PcbFootprint,
  PcbLayoutResult,
  PcbTraceSegment,
  buildPcbLayoutFromCircuit,
  createDefaultPcbBoardConfig,
  exportGerberBundle,
  runPcbDrc,
} from '../engine/ultiboardPcbEngine';
import {
  exportCircuitToKiCadSch,
  exportPcbLayoutToKiCadPcb,
  importKiCadPcb,
  importKiCadSchematic,
  runKiCadErc,
} from '../core/ecad/kicadBridge';
import { importSpiceNetlistToCircuit } from '../core/ecad/spiceBridge';
import { findObstacleAwarePcbRoute } from '../core/ecad/pcbObstacleRouter';
import { importEdifToCircuit } from '../core/ecad/edifExporter';
import {
  createDefaultInverterSimConfig,
  runInverterSimulation,
} from '../engine/spwmInverterSolver';
import { InverterSimConfig, InverterSimResult } from '../engine/inverterTypes';
import {
  ErcDiagnostic,
  ModelCoverageReport,
  ReferenceBenchmarkResult,
  ReferenceValidationSuiteResult,
  auditCircuitModelCoverage,
  buildEsp32MotorCoSimPresetCircuit,
  runCircuitErc,
  runReferenceValidationSuite,
} from '../engine/validationLab';

export type WorkbenchTabId = 'spice' | 'montecarlo' | 'pcb' | 'inverter' | 'validation';
export type SpicePcbWorkbenchTab = WorkbenchTabId;
export type PcbViewportSubMode = 'artwork' | 'inspector' | 'gerber';

export interface SpicePcbWorkbenchModalProps {
  open: boolean;
  embedded?: boolean;
  initialTab?: WorkbenchTabId;
  circuitName: string;
  components: CircuitComponent[];
  connections: CircuitConnection[];
  externalKiCadPcb?: { name: string; layout: PcbLayoutResult; seq: number } | null;
  onClose: () => void;
  onStatus?: (msg: string) => void;
  onImportCircuit?: (circuit: CircuitData, summaryMessage: string) => void;
}

const SAMPLE_KICAD_PCB_S_EXPR = `(kicad_pcb
  (version 20240108)
  (generator "pcbnew")
  (general (thickness 1.6))
  (title_block (title "ESP32_MOSFET_Motor_Controller_2L"))
  (layers
    (0 "F.Cu" signal)
    (31 "B.Cu" signal)
    (37 "F.SilkS" user)
    (39 "F.Mask" user)
    (44 "Edge.Cuts" user)
  )
  (net 0 "")
  (net 1 "VCC_12V")
  (net 2 "VCC_3V3")
  (net 3 "GND")
  (net 4 "PWM_GATE")
  (net 5 "GATE_DRV")
  (net 6 "MOTOR_DRAIN")
  (gr_rect (start 0 0) (end 115 78) (stroke (width 0.18) (type solid)) (fill none) (layer "Edge.Cuts"))
  (footprint "Package_DIP:ESP32_DevKitC_DIP28" (layer "F.Cu") (at 26 39 0)
    (property "Reference" "U1")
    (property "Value" "ESP32-WROOM-32")
    (pad "3V3" thru_hole rect (at -7.62 -7.62) (size 1.6 1.6) (drill 0.9) (layers "*.Cu" "*.Mask") (net 2 "VCC_3V3"))
    (pad "GND" thru_hole circle (at -7.62 -5.08) (size 1.6 1.6) (drill 0.9) (layers "*.Cu" "*.Mask") (net 3 "GND"))
    (pad "GPIO18" thru_hole circle (at 7.62 -2.54) (size 1.6 1.6) (drill 0.9) (layers "*.Cu" "*.Mask") (net 4 "PWM_GATE"))
    (pad "GPIO4" thru_hole circle (at 7.62 2.54) (size 1.6 1.6) (drill 0.9) (layers "*.Cu" "*.Mask") (net 2 "VCC_3V3"))
  )
  (footprint "Resistor_SMD:R_0805" (layer "F.Cu") (at 52 36.46 0)
    (property "Reference" "R1")
    (property "Value" "220R_Gate")
    (pad "1" smd roundrect (at -1.6 0) (size 1.4 1.5) (layers "F.Cu" "F.Mask") (net 4 "PWM_GATE"))
    (pad "2" smd roundrect (at 1.6 0) (size 1.4 1.5) (layers "F.Cu" "F.Mask") (net 5 "GATE_DRV"))
  )
  (footprint "Resistor_SMD:R_0805" (layer "F.Cu") (at 52 48 0)
    (property "Reference" "R2")
    (property "Value" "10k_Pulldown")
    (pad "1" smd roundrect (at -1.6 0) (size 1.4 1.5) (layers "F.Cu" "F.Mask") (net 5 "GATE_DRV"))
    (pad "2" smd roundrect (at 1.6 0) (size 1.4 1.5) (layers "F.Cu" "F.Mask") (net 3 "GND"))
  )
  (footprint "Package_TO_SOT_THT:TO-220-3_Vertical" (layer "F.Cu") (at 74 39 0)
    (property "Reference" "Q1")
    (property "Value" "IRLZ44N_NMOS")
    (pad "G" thru_hole rect (at -2.54 2.0) (size 1.7 1.7) (drill 0.95) (layers "*.Cu" "*.Mask") (net 5 "GATE_DRV"))
    (pad "D" thru_hole circle (at 0 2.0) (size 1.7 1.7) (drill 0.95) (layers "*.Cu" "*.Mask") (net 6 "MOTOR_DRAIN"))
    (pad "S" thru_hole circle (at 2.54 2.0) (size 1.7 1.7) (drill 0.95) (layers "*.Cu" "*.Mask") (net 3 "GND"))
  )
  (footprint "Diode_SMD:D_SMA" (layer "F.Cu") (at 74 21 0)
    (property "Reference" "D1")
    (property "Value" "1N5819_Flyback")
    (pad "A" smd roundrect (at -2.0 0) (size 1.5 1.7) (layers "F.Cu" "F.Mask") (net 6 "MOTOR_DRAIN"))
    (pad "K" smd roundrect (at 2.0 0) (size 1.5 1.7) (layers "F.Cu" "F.Mask") (net 1 "VCC_12V"))
  )
  (footprint "Capacitor_SMD:C_0805" (layer "F.Cu") (at 52 21 0)
    (property "Reference" "C1")
    (property "Value" "100nF_Bypass")
    (pad "1" smd roundrect (at -1.6 0) (size 1.4 1.5) (layers "F.Cu" "F.Mask") (net 1 "VCC_12V"))
    (pad "2" smd roundrect (at 1.6 0) (size 1.4 1.5) (layers "F.Cu" "F.Mask") (net 3 "GND"))
  )
  (footprint "TerminalBlock:TerminalBlock_2P_P5.08mm" (layer "F.Cu") (at 96 24 0)
    (property "Reference" "J1")
    (property "Value" "12V_DC_IN")
    (pad "1" thru_hole rect (at -2.54 0) (size 2.1 2.1) (drill 1.1) (layers "*.Cu" "*.Mask") (net 1 "VCC_12V"))
    (pad "2" thru_hole circle (at 2.54 0) (size 2.1 2.1) (drill 1.1) (layers "*.Cu" "*.Mask") (net 3 "GND"))
  )
  (footprint "TerminalBlock:TerminalBlock_2P_P5.08mm" (layer "F.Cu") (at 96 52 0)
    (property "Reference" "J2")
    (property "Value" "DC_MOTOR_OUT")
    (pad "1" thru_hole rect (at -2.54 0) (size 2.1 2.1) (drill 1.1) (layers "*.Cu" "*.Mask") (net 1 "VCC_12V"))
    (pad "2" thru_hole circle (at 2.54 0) (size 2.1 2.1) (drill 1.1) (layers "*.Cu" "*.Mask") (net 6 "MOTOR_DRAIN"))
  )
  (segment (start 33.62 36.46) (end 50.4 36.46) (width 0.35) (layer "F.Cu") (net 4))
  (segment (start 53.6 36.46) (end 64.0 36.46) (width 0.35) (layer "F.Cu") (net 5))
  (segment (start 64.0 36.46) (end 71.46 41.0) (width 0.35) (layer "F.Cu") (net 5))
  (segment (start 50.4 48.0) (end 64.0 36.46) (width 0.35) (layer "B.Cu") (net 5))
  (segment (start 74.0 41.0) (end 74.0 52.0) (width 0.65) (layer "F.Cu") (net 6))
  (segment (start 74.0 52.0) (end 98.54 52.0) (width 0.65) (layer "F.Cu") (net 6))
  (segment (start 72.0 21.0) (end 74.0 41.0) (width 0.5) (layer "B.Cu") (net 6))
  (segment (start 76.0 21.0) (end 93.46 24.0) (width 0.65) (layer "F.Cu") (net 1))
  (segment (start 93.46 24.0) (end 93.46 52.0) (width 0.65) (layer "B.Cu") (net 1))
  (segment (start 50.4 21.0) (end 76.0 21.0) (width 0.5) (layer "F.Cu") (net 1))
  (segment (start 18.38 33.92) (end 18.38 62.0) (width 0.65) (layer "B.Cu") (net 3))
  (segment (start 18.38 62.0) (end 76.54 62.0) (width 0.65) (layer "B.Cu") (net 3))
  (segment (start 76.54 62.0) (end 76.54 41.0) (width 0.65) (layer "B.Cu") (net 3))
  (segment (start 53.6 48.0) (end 76.54 41.0) (width 0.5) (layer "B.Cu") (net 3))
  (segment (start 76.54 41.0) (end 98.54 24.0) (width 0.65) (layer "B.Cu") (net 3))
  (via (at 64.0 36.46) (size 0.9) (drill 0.45) (layers "F.Cu" "B.Cu") (net 5))
  (via (at 74.0 41.0) (size 0.9) (drill 0.45) (layers "F.Cu" "B.Cu") (net 6))
  (via (at 93.46 24.0) (size 0.9) (drill 0.45) (layers "F.Cu" "B.Cu") (net 1))
  (via (at 76.54 41.0) (size 0.9) (drill 0.45) (layers "F.Cu" "B.Cu") (net 3))
)`;

const SAMPLE_SPICE_RF_AMP_DECK = `* MechaSim SPICE3f5 Common-Emitter RF / Analog Amplifier Deck
V1 VCC 0 DC 12V
R1 VCC N_COL 2.2k
R2 VCC N_BASE 15k
L1 N_IN N_BASE 4.7m
C1 N_COL N_OUT 0.47u
R_LOAD N_OUT 0 4.7k
Q1 N_COL N_BASE 0 Q2N2222
.MODEL Q2N2222 NPN(IS=1E-14 BF=180 VAF=100)
.AC DEC 20 10 10MEG
.END`;

function formatFreq(hz: number): string {
  if (hz >= 1e6) return `${(hz / 1e6).toFixed(2)} MHz`;
  if (hz >= 1e3) return `${(hz / 1e3).toFixed(2)} kHz`;
  return `${hz.toFixed(1)} Hz`;
}

function downloadTextFile(filename: string, content: string, mime = 'text/plain;charset=utf-8') {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function exportDomSvgElement(svgEl: SVGSVGElement, filename: string, format: 'svg' | 'png') {
  const serializer = new XMLSerializer();
  let source = serializer.serializeToString(svgEl);
  if (!source.includes('xmlns="http://www.w3.org/2000/svg"')) {
    source = source.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"');
  }
  const svgDeclaration = '<?xml version="1.0" encoding="UTF-8"?>\n';

  if (format === 'svg') {
    downloadTextFile(filename, svgDeclaration + source, 'image/svg+xml;charset=utf-8');
    return;
  }

  const vb = svgEl.viewBox?.baseVal;
  const width = (vb && vb.width > 0 ? vb.width : svgEl.clientWidth || 900) * 2;
  const height = (vb && vb.height > 0 ? vb.height : svgEl.clientHeight || 520) * 2;

  const svgBlob = new Blob([svgDeclaration + source], {
    type: 'image/svg+xml;charset=utf-8',
  });
  const url = URL.createObjectURL(svgBlob);
  const img = new Image();
  img.onload = () => {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#070c15';
      ctx.fillRect(0, 0, width, height);
      ctx.drawImage(img, 0, 0, width, height);
      const pngUrl = canvas.toDataURL('image/png');
      const a = document.createElement('a');
      a.href = pngUrl;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    }
    URL.revokeObjectURL(url);
  };
  img.onerror = () => {
    URL.revokeObjectURL(url);
  };
  img.src = url;
}

export const SpicePcbWorkbenchModal: React.FC<SpicePcbWorkbenchModalProps> = ({
  open,
  embedded = false,
  initialTab = 'spice',
  circuitName,
  components: propComponents,
  connections: propConnections,
  externalKiCadPcb,
  onClose,
  onStatus,
  onImportCircuit,
}) => {
  const [activeTab, setActiveTab] = useState<WorkbenchTabId>(initialTab);
  const [spiceConfig, setSpiceConfig] = useState<SpiceSweepConfig>(() =>
    createDefaultSpiceSweepConfig()
  );
  const [selectedSpiceTraceIdx, setSelectedSpiceTraceIdx] = useState<number>(1);
  const [showNetlistDrawer, setShowNetlistDrawer] = useState<boolean>(false);
  const [spiceSecondaryView, setSpiceSecondaryView] = useState<'phase' | 's11' | 'vswr'>('phase');

  const [mcConfig, setMcConfig] = useState<MonteCarloConfig>(() =>
    createDefaultMonteCarloConfig()
  );

  const cleanInitialBoardName =
    circuitName.replace(/[^A-Za-z0-9_-]/g, '_') || 'MechaSim_Mechatronics_PCB';

  const [pcbConfig, setPcbConfig] = useState<PcbBoardConfig>(() => ({
    ...createDefaultPcbBoardConfig(cleanInitialBoardName),
    excludeFluidComponents: true,
  }));
  const [showTopCopper, setShowTopCopper] = useState<boolean>(true);
  const [showBottomCopper, setShowBottomCopper] = useState<boolean>(true);
  const [showSilkscreen, setShowSilkscreen] = useState<boolean>(true);
  const [showVias, setShowVias] = useState<boolean>(true);
  const [showGrid, setShowGrid] = useState<boolean>(true);
  const [selectedGerberIdx, setSelectedGerberIdx] = useState<number>(0);
  const [pcbSubMode, setPcbSubMode] = useState<PcbViewportSubMode>('artwork');
  const [pcbZoom, setPcbZoom] = useState<number>(1);
  const [selectedFootprintId, setSelectedFootprintId] = useState<string | null>(null);
  const [selectedNetName, setSelectedNetName] = useState<string | null>(null);
  const [selectedTraceId, setSelectedTraceId] = useState<string | null>(null);
  const [selectedTraceVertexIndex, setSelectedTraceVertexIndex] = useState<number>(1);
  const [pcbTraceEdits, setPcbTraceEdits] = useState<Record<string, Array<{ xMm: number; yMm: number }>>>({});
  const [pcbAddedTraces, setPcbAddedTraces] = useState<PcbTraceSegment[]>([]);
  // Monotonic IDs prevent a deleted manual route from colliding with a later one.
  const nextManualTraceIdRef = useRef(1);
  const [routingStartPadId, setRoutingStartPadId] = useState<string | null>(null);
  const [pcbRouteMessage, setPcbRouteMessage] = useState<string>('Click two pads on the same net to place a routed connection.');
  const [pcbRerouteNonce, setPcbRerouteNonce] = useState<number>(0);
  const [pcbHoverCoord, setPcbHoverCoord] = useState<{ xMm: number; yMm: number } | null>(null);

  // Local override circuit when user loads a Quick Preset or imports inside the modal
  const [localCircuitOverride, setLocalCircuitOverride] = useState<CircuitData | null>(null);

  // Imported native KiCad .kicad_pcb override (cleared when user tweaks schematic auto-router rules)
  const [importedKiCadPcbLayout, setImportedKiCadPcbLayout] = useState<PcbLayoutResult | null>(
    null
  );
  const [ecadImportBanner, setEcadImportBanner] = useState<{
    kind: 'ok' | 'warn';
    message: string;
  } | null>(null);

  // Quick Load / File Import drawer
  const [showQuickLoadDrawer, setShowQuickLoadDrawer] = useState<boolean>(false);
  const [showRawPasteInDrawer, setShowRawPasteInDrawer] = useState<boolean>(false);
  const [drawerDragActive, setDrawerDragActive] = useState<boolean>(false);
  const [pasteText, setPasteText] = useState<string>('');
  const ecadFileInputRef = useRef<HTMLInputElement>(null);

  // Tab 4: SPWM H-Bridge Inverter & Dead-Time Lab state
  const [invConfig, setInvConfig] = useState<InverterSimConfig>(() =>
    createDefaultInverterSimConfig()
  );

  // Tab 5: Validation & ERC Lab state
  const [selectedBenchmarkId, setSelectedBenchmarkId] = useState<string>(
    'bench_esp32_mosfet_motor_cosim'
  );
  const [suiteRunSeed, setSuiteRunSeed] = useState<number>(1);

  const spiceSvgRef = useRef<SVGSVGElement>(null);
  const mcEnvelopeSvgRef = useRef<SVGSVGElement>(null);
  const mcHistogramSvgRef = useRef<SVGSVGElement>(null);
  const pcbSvgRef = useRef<SVGSVGElement>(null);
  const invSteadySvgRef = useRef<SVGSVGElement>(null);
  const invGateSvgRef = useRef<SVGSVGElement>(null);

  React.useEffect(() => {
    if (open && initialTab) {
      setActiveTab(initialTab);
    }
  }, [open, initialTab]);

  React.useEffect(() => {
    if (!externalKiCadPcb) return;
    setImportedKiCadPcbLayout(externalKiCadPcb.layout);
    setPcbConfig(externalKiCadPcb.layout.config);
    setSelectedFootprintId(null);
    setSelectedNetName(null);
    setActiveTab('pcb');
    setPcbSubMode('artwork');
    setEcadImportBanner({
      kind: 'ok',
      message: `Imported KiCad PCB "${externalKiCadPcb.name}" (${externalKiCadPcb.layout.footprints.length} footprints, ${externalKiCadPcb.layout.traces.length} copper tracks, ${externalKiCadPcb.layout.vias.length} vias)`,
    });
    setShowQuickLoadDrawer(false);
  }, [externalKiCadPcb]);

  // Active schematic components & connections (local override or props)
  const components = localCircuitOverride ? localCircuitOverride.components : propComponents;
  const connections = localCircuitOverride ? localCircuitOverride.connections : propConnections;
  const activeCircuitTitle = localCircuitOverride?.name || circuitName || 'Untitled Schematic';

  const cleanBoardName = useMemo(
    () => activeCircuitTitle.replace(/[^A-Za-z0-9_-]/g, '_') || 'MechaSim_Mechatronics_PCB',
    [activeCircuitTitle]
  );

  const spiceResult: SpiceSweepResult = useMemo(
    () => runSpiceParameterSweep(components, connections, spiceConfig),
    [components, connections, spiceConfig]
  );

  const mcResult: MonteCarloResult = useMemo(
    () => runMonteCarloAnalysis(components, connections, mcConfig),
    [components, connections, mcConfig]
  );

  const autoRoutedPcbLayout: PcbLayoutResult = useMemo(
    () =>
      buildPcbLayoutFromCircuit(components, connections, {
        ...pcbConfig,
        boardName: cleanBoardName,
      }),
    [components, connections, pcbConfig, cleanBoardName, pcbRerouteNonce]
  );

  const basePcbLayout: PcbLayoutResult = importedKiCadPcbLayout ?? autoRoutedPcbLayout;
  const pcbLayout: PcbLayoutResult = useMemo(() => {
    const traces = [...basePcbLayout.traces, ...pcbAddedTraces].map((trace) => ({
      ...trace,
      points: pcbTraceEdits[trace.id] ?? trace.points,
    }));
    return {
      ...basePcbLayout,
      traces,
      drc: runPcbDrc({ ...basePcbLayout, traces }),
    };
  }, [basePcbLayout, pcbTraceEdits, pcbAddedTraces]);

  React.useEffect(() => {
    setPcbTraceEdits({});
    setPcbAddedTraces([]);
    setRoutingStartPadId(null);
    setSelectedTraceId(null);
    setSelectedTraceVertexIndex(1);
  }, [basePcbLayout]);

  // KiCad-compatible electrical checks are kept separate from geometric PCB DRC.
  const kicadErcReport = useMemo(
    () =>
      runKiCadErc({
        name: activeCircuitTitle,
        components,
        connections,
      }),
    [activeCircuitTitle, components, connections]
  );

  const gerberExportResult = useMemo(() => {
    try {
      return { files: exportGerberBundle(pcbLayout), error: null as string | null };
    } catch (error) {
      return {
        files: [] as GerberFileArtifact[],
        error: error instanceof Error ? error.message : 'Fabrication export validation failed.',
      };
    }
  }, [pcbLayout]);
  const gerberFiles = gerberExportResult.files;
  const gerberExportError = gerberExportResult.error;

  // Only compute 2 MHz RK4 inverter simulation when inverter tab is active
  const invResult: InverterSimResult | null = useMemo(() => {
    if (!open || activeTab !== 'inverter') return null;
    return runInverterSimulation(invConfig);
  }, [open, activeTab, invConfig]);

  // Tab 5: Live Electrical Rule Check (ERC), Model Coverage Audit & Reference Benchmark Suite
  const ercReport = useMemo(() => {
    if (!open) return null;
    return runCircuitErc(components, connections);
  }, [open, components, connections]);

  const coverageReport: ModelCoverageReport | null = useMemo(() => {
    if (!open) return null;
    return auditCircuitModelCoverage(components);
  }, [open, components]);

  const referenceSuiteResult: ReferenceValidationSuiteResult | null = useMemo(() => {
    if (!open) return null;
    void suiteRunSeed;
    return runReferenceValidationSuite();
  }, [open, suiteRunSeed]);

  const applyCircuitToWorkbench = (circuit: CircuitData, summaryMessage: string) => {
    setLocalCircuitOverride(circuit);
    setImportedKiCadPcbLayout(null);
    setSelectedFootprintId(null);
    setSelectedNetName(null);
    onImportCircuit?.(circuit, summaryMessage);
    onStatus?.(summaryMessage);
  };

  // Unified handler for importing raw KiCad (.kicad_sch / .kicad_pcb), SPICE (.cir), or EDIF (.edf) content
  const processImportedEcadContent = (text: string, filename = 'pasted_design') => {
    const trimmed = text.trim();
    if (!trimmed) {
      setEcadImportBanner({
        kind: 'warn',
        message: 'No KiCad or SPICE content provided to import.',
      });
      return;
    }
    const lowerName = filename.toLowerCase();

    try {
      if (lowerName.endsWith('.kicad_pcb') || trimmed.startsWith('(kicad_pcb')) {
        const fallbackTitle = filename.replace(/\.[^.]+$/, '') || cleanBoardName;
        const importedPcb = importKiCadPcb(trimmed, fallbackTitle);
        setImportedKiCadPcbLayout(importedPcb.layout);
        setPcbConfig(importedPcb.layout.config);
        setSelectedFootprintId(null);
        setSelectedNetName(null);
        setActiveTab('pcb');
        setPcbSubMode('artwork');
        const msg = `Imported KiCad PCB "${importedPcb.boardTitle}" (${importedPcb.footprintCount} footprints, ${importedPcb.traceCount} copper segments, ${importedPcb.viaCount} vias)`;
        setEcadImportBanner({
          kind: importedPcb.warnings.length > 0 ? 'warn' : 'ok',
          message:
            importedPcb.warnings.length > 0
              ? `${msg} · ${importedPcb.warnings[0]}`
              : msg,
        });
        setShowQuickLoadDrawer(false);
        onStatus?.(msg);
      } else if (lowerName.endsWith('.kicad_sch') || trimmed.startsWith('(kicad_sch')) {
        const res = importKiCadSchematic(trimmed);
        const msg = `Imported KiCad Schematic "${res.circuit.name}" (${res.componentCount} symbols, ${res.connectionCount} wires connected)`;
        applyCircuitToWorkbench(res.circuit, msg);
        setEcadImportBanner({
          kind: res.warnings.length > 0 ? 'warn' : 'ok',
          message: res.warnings.length > 0 ? `${msg} · ${res.warnings[0]}` : msg,
        });
        setShowQuickLoadDrawer(false);
      } else if (lowerName.endsWith('.edf') || trimmed.startsWith('(edif')) {
        const res = importEdifToCircuit(trimmed);
        const msg = `Imported Proteus/OrCAD EDIF 2.0.0 "${res.circuit.name}" (${res.componentCount} instances, ${res.connectionCount} connections)`;
        applyCircuitToWorkbench(res.circuit, msg);
        setEcadImportBanner({ kind: 'ok', message: msg });
        setShowQuickLoadDrawer(false);
      } else {
        const res = importSpiceNetlistToCircuit(
          trimmed,
          filename.replace(/\.[^.]+$/, '') || 'Imported SPICE Deck'
        );
        const msg = `Imported SPICE Netlist "${res.circuit.name}" (${res.componentCount} components, ${res.connectionCount} connections)`;
        applyCircuitToWorkbench(res.circuit, msg);
        setEcadImportBanner({
          kind: res.warnings.length > 0 ? 'warn' : 'ok',
          message: res.warnings.length > 0 ? `${msg} · ${res.warnings[0]}` : msg,
        });
        setShowQuickLoadDrawer(false);
      }
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : 'Unable to parse ECAD file';
      setEcadImportBanner({
        kind: 'warn',
        message: `Import error (${filename}): ${errMsg}`,
      });
      onStatus?.(`Import error: ${errMsg}`);
    }
  };

  const handleEcadFileImport = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const text = typeof reader.result === 'string' ? reader.result : '';
      processImportedEcadContent(text, file.name);
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleLoadQuickPreset = (presetKind: 'esp32_cosim' | 'kicad_pcb' | 'kicad_sch' | 'spice_rf') => {
    if (presetKind === 'esp32_cosim') {
      const circuit = buildEsp32MotorCoSimPresetCircuit();
      const msg = 'Loaded ESP32 PWM + IRLZ44N MOSFET + 12V Motor Co-Simulation Circuit';
      applyCircuitToWorkbench(circuit, msg);
      setEcadImportBanner({ kind: 'ok', message: msg });
      setShowQuickLoadDrawer(false);
    } else if (presetKind === 'kicad_pcb') {
      processImportedEcadContent(SAMPLE_KICAD_PCB_S_EXPR, 'ESP32_MOSFET_Motor_Controller_2L.kicad_pcb');
    } else if (presetKind === 'kicad_sch') {
      const espCircuit = buildEsp32MotorCoSimPresetCircuit();
      const exported = exportCircuitToKiCadSch(espCircuit, { includePwrFlags: true });
      processImportedEcadContent(exported.content, 'ESP32_Motor_Controller.kicad_sch');
    } else if (presetKind === 'spice_rf') {
      processImportedEcadContent(SAMPLE_SPICE_RF_AMP_DECK, 'Common_Emitter_RF_Amp.cir');
    }
  };

  if (!open) return null;

  const activeSpiceTrace =
    spiceResult.traces[Math.min(selectedSpiceTraceIdx, spiceResult.traces.length - 1)] ??
    spiceResult.traces[0];
  const sweptParamMeta = getSweptParameterMetadata(spiceConfig.sweptParameter);
  const activeGerber =
    gerberFiles[Math.min(selectedGerberIdx, gerberFiles.length - 1)] ?? gerberFiles[0];

  const electricalPartCount =
    spiceResult.extracted.sourceCount +
    spiceResult.extracted.transistorCount +
    spiceResult.extracted.passiveCount;
  const fCuTraceCount = pcbLayout.traces.filter((t) => t.layer === 'F.Cu').length;
  const bCuTraceCount = pcbLayout.traces.filter((t) => t.layer === 'B.Cu').length;
  const selectedFootprint: PcbFootprint | null =
    pcbLayout.footprints.find((f) => f.compId === selectedFootprintId) ?? null;
  const selectedTrace = pcbLayout.traces.find((trace) => trace.id === selectedTraceId) ?? null;
  const handleManualRoutePad = (padId: string) => {
    const pads = pcbLayout.footprints.flatMap((footprint) => footprint.pads);
    const target = pads.find((pad) => pad.id === padId);
    if (!target?.netName) {
      setPcbRouteMessage('That pad is not assigned to a net.');
      return;
    }
    if (!routingStartPadId) {
      setRoutingStartPadId(padId);
      setPcbRouteMessage(`Start pad selected: ${target.portLabel}. Select another pad on ${target.netName}.`);
      return;
    }
    const start = pads.find((pad) => pad.id === routingStartPadId);
    if (!start || start.id === target.id) {
      setRoutingStartPadId(null);
      setPcbRouteMessage('Route start cleared. Select a new start pad.');
      return;
    }
    if (start.netName !== target.netName) {
      setPcbRouteMessage('Manual route rejected: both pads must belong to the same net.');
      return;
    }
    const net = pcbLayout.nets.find((item) => item.netName === target.netName);
    const widthMm = net?.isPowerOrGround ? pcbLayout.config.powerTraceWidthMm : pcbLayout.config.signalTraceWidthMm;
    const layers = start.drillMm > 0 && target.drillMm > 0 ? (['F.Cu', 'B.Cu'] as const) : (['F.Cu'] as const);
    const candidates = layers.map((layer) => ({
      layer,
      points: findObstacleAwarePcbRoute({
        widthMm: pcbLayout.config.widthMm,
        heightMm: pcbLayout.config.heightMm,
        gridPitchMm: pcbLayout.config.gridPitchMm,
        clearanceMm: pcbLayout.config.clearanceMinMm,
        traceWidthMm: widthMm,
        routingAngleMode: pcbLayout.config.routingAngleMode,
        layer,
        netName: target.netName!,
        start,
        end: target,
        pads,
        traces: pcbLayout.traces,
        vias: pcbLayout.vias,
        keepouts: pcbLayout.mountingHoles.map((hole) => ({
          xMm: hole.xMm,
          yMm: hole.yMm,
          radiusMm: hole.annularDiaMm / 2,
        })),
        boardOutlineLoops: pcbLayout.boardOutlineLoops?.map((loop) => loop.points),
      }),
    })).filter((candidate): candidate is { layer: 'F.Cu' | 'B.Cu'; points: Array<{ xMm: number; yMm: number }> } => candidate.points !== null);
    candidates.sort((a, b) => {
      const length = (points: Array<{ xMm: number; yMm: number }>) => points.slice(1).reduce((sum, point, index) => sum + Math.hypot(point.xMm - points[index].xMm, point.yMm - points[index].yMm), 0);
      return length(a.points) - length(b.points);
    });
    const route = candidates[0];
    if (!route) {
      setPcbRouteMessage('No legal route found between these pads. Try another layer or adjust placement/clearance.');
      setRoutingStartPadId(null);
      return;
    }
    const id = `manual_trk_${nextManualTraceIdRef.current++}`;
    setPcbAddedTraces((current) => [...current, { id, netName: target.netName!, layer: route.layer, widthMm, points: route.points }]);
    setSelectedTraceId(id);
    setSelectedTraceVertexIndex(Math.min(1, route.points.length - 2));
    setRoutingStartPadId(null);
    setPcbRouteMessage(`Placed ${route.layer} route ${id} on ${target.netName}.`);
  };
  const moveSelectedTraceVertex = (dx: number, dy: number) => {
    if (!selectedTrace || selectedTrace.points.length < 3) return;
    const index = Math.max(1, Math.min(selectedTrace.points.length - 2, selectedTraceVertexIndex));
    const point = selectedTrace.points[index];
    const nextPoints = selectedTrace.points.map((item, i) => i === index ? {
      xMm: Number(Math.max(0, Math.min(pcbLayout.config.widthMm, point.xMm + dx)).toFixed(3)),
      yMm: Number(Math.max(0, Math.min(pcbLayout.config.heightMm, point.yMm + dy)).toFixed(3)),
    } : item);
    setPcbTraceEdits((current) => ({ ...current, [selectedTrace.id]: nextPoints }));
  };
  const handleTraceVertexDrag = (
    traceId: string,
    vertexIndex: number,
    desiredPoint: { xMm: number; yMm: number }
  ) => {
    const trace = pcbLayout.traces.find((item) => item.id === traceId);
    if (!trace || trace.points.length < 2) return;
    const point = {
      xMm: Number(Math.max(0, Math.min(pcbLayout.config.widthMm, desiredPoint.xMm)).toFixed(3)),
      yMm: Number(Math.max(0, Math.min(pcbLayout.config.heightMm, desiredPoint.yMm)).toFixed(3)),
    };
    if (vertexIndex > 0 && vertexIndex < trace.points.length - 1) {
      setPcbTraceEdits((current) => ({
        ...current,
        [trace.id]: trace.points.map((item, index) => index === vertexIndex ? point : item),
      }));
      return;
    }

    // Endpoints are pad-attached: a dragged endpoint must snap to another pad
    // on this same net, then the full connection is routed again through A*.
    const netPads = pcbLayout.footprints.flatMap((footprint) => footprint.pads)
      .filter((pad) => pad.netName === trace.netName);
    const nearestPad = (
      position: { xMm: number; yMm: number },
      candidates: typeof netPads,
      toleranceMm: number
    ) => {
      const nearest = candidates
        .map((pad) => ({ pad, distance: Math.hypot(pad.xMm - position.xMm, pad.yMm - position.yMm) }))
        .sort((a, b) => a.distance - b.distance)[0];
      return nearest && nearest.distance <= toleranceMm ? nearest.pad : null;
    };
    const endpoint = trace.points[vertexIndex];
    const attachedPad = nearestPad(endpoint, netPads, Math.max(0.8, pcbLayout.config.gridPitchMm * 0.4));
    const targetPad = nearestPad(point, netPads, Math.max(2.0, pcbLayout.config.gridPitchMm * 1.5));
    if (!attachedPad || !targetPad || attachedPad.id === targetPad.id) {
      setPcbRouteMessage('Endpoint drag cancelled: release near a different pad on the same net to preserve electrical connectivity.');
      return;
    }
    const oppositePoint = vertexIndex === 0
      ? trace.points[trace.points.length - 1]
      : trace.points[0];
    const oppositePad = nearestPad(oppositePoint, netPads, Math.max(0.8, pcbLayout.config.gridPitchMm * 0.4));
    if (!oppositePad) {
      setPcbRouteMessage('Endpoint drag cancelled: the other route endpoint is not attached to a known net pad.');
      return;
    }
    const start = vertexIndex === 0 ? targetPad : oppositePad;
    const end = vertexIndex === 0 ? oppositePad : targetPad;
    const otherTraces = pcbLayout.traces.filter((item) => item.id !== trace.id);
    const candidates = (start.drillMm > 0 && end.drillMm > 0 ? ['F.Cu', 'B.Cu'] as const : ['F.Cu'] as const)
      .map((layer) => ({
        layer,
        points: findObstacleAwarePcbRoute({
          widthMm: pcbLayout.config.widthMm,
          heightMm: pcbLayout.config.heightMm,
          gridPitchMm: pcbLayout.config.gridPitchMm,
          clearanceMm: pcbLayout.config.clearanceMinMm,
          traceWidthMm: trace.widthMm,
          routingAngleMode: pcbLayout.config.routingAngleMode,
          layer,
          netName: trace.netName,
          start,
          end,
          pads: pcbLayout.footprints.flatMap((footprint) => footprint.pads),
          traces: otherTraces,
          vias: pcbLayout.vias,
          keepouts: pcbLayout.mountingHoles.map((hole) => ({
            xMm: hole.xMm, yMm: hole.yMm, radiusMm: hole.annularDiaMm / 2,
          })),
          boardOutlineLoops: pcbLayout.boardOutlineLoops?.map((loop) => loop.points),
        }),
      }))
      .filter((candidate): candidate is { layer: 'F.Cu' | 'B.Cu'; points: Array<{ xMm: number; yMm: number }> } =>
        candidate.points !== null
      )
      .sort((a, b) => {
        const length = (points: Array<{ xMm: number; yMm: number }>) =>
          points.slice(1).reduce((sum, item, index) =>
            sum + Math.hypot(item.xMm - points[index].xMm, item.yMm - points[index].yMm), 0);
        return length(a.points) - length(b.points);
      });
    if (!candidates[0]) {
      setPcbRouteMessage('Endpoint drag rejected: no legal obstacle-aware route exists to that same-net pad.');
      return;
    }
    setPcbTraceEdits((current) => ({ ...current, [trace.id]: candidates[0].points }));
    setSelectedTraceVertexIndex(vertexIndex === 0 ? 1 : candidates[0].points.length - 2);
    setPcbRouteMessage(`Rerouted ${trace.id} to ${targetPad.portLabel} on ${trace.netName}; DRC will recalculate.`);
  };

  const resetSelectedTrace = () => {
    if (!selectedTrace) return;
    setPcbTraceEdits((current) => {
      const next = { ...current };
      delete next[selectedTrace.id];
      return next;
    });
    if (selectedTrace.id.startsWith('manual_trk_')) {
      setPcbAddedTraces((current) => current.filter((trace) => trace.id !== selectedTrace.id));
      setSelectedTraceId(null);
      setPcbRouteMessage(`Removed manual route ${selectedTrace.id}.`);
    }
  };

  const nextWorkflowStep: { id: WorkbenchTabId; label: string } | null =
    activeTab === 'validation'
      ? { id: 'spice', label: 'Next: Simulate SPICE' }
      : activeTab === 'spice'
        ? { id: 'montecarlo', label: 'Next: Check Yield' }
        : activeTab === 'montecarlo'
          ? { id: 'pcb', label: 'Next: 2-Layer PCB' }
          : null;

  const stepGuideText =
    activeTab === 'validation'
      ? 'Step 1 · Verify electrical connections (ERC) & component model coverage before simulating.'
      : activeTab === 'spice'
        ? 'Step 2 · Run AC/RF or DC parameter sweeps and inspect gain, phase, or bias curves.'
        : activeTab === 'montecarlo'
          ? 'Step 3 · Verify tolerance margin & manufacturing yield across component variations.'
          : activeTab === 'pcb'
            ? 'Step 4 · Review 2-layer copper routing, confirm DRC pass, and export Gerber or KiCad files.'
            : 'Power Lab · Simulate SPWM H-Bridge switching, dead-time shoot-through & THD.';

  const workbenchShell = (
    <div
      data-testid={embedded ? 'spice-pcb-workbench-modal' : undefined}
      className={
        embedded
          ? 'flex-1 min-w-0 min-h-0 flex flex-col bg-[var(--fs-bg)] text-[var(--fs-text-1)] overflow-hidden'
          : 'w-full max-w-[1440px] h-[93vh] rounded-xl border border-[var(--fs-border-strong)] bg-[var(--fs-surface)] text-[var(--fs-text-1)] shadow-2xl flex flex-col overflow-hidden'
      }
      onClick={embedded ? undefined : (e) => e.stopPropagation()}
    >
      {/* Hidden File Input for Direct KiCad (.kicad_sch / .kicad_pcb), SPICE (.cir), and EDIF (.edf) Import */}
      <input
        ref={ecadFileInputRef}
        type="file"
        accept=".kicad_sch,.kicad_pcb,.cir,.sp,.net,.spice,.edf,.edif,.txt"
        onChange={handleEcadFileImport}
        className="hidden"
        data-testid="workbench-ecad-file-input"
      />

      {/* ===================================================================== */}
      {/* TIER 1: CLEAN HEADER & ESSENTIAL IMPORT ACTIONS                       */}
      {/* ===================================================================== */}
      <div className="px-4 py-2 border-b border-[var(--fs-border)] bg-[var(--fs-surface)] flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-7 h-7 rounded-md bg-[var(--fs-accent-soft)] border border-[var(--fs-accent-border)] flex items-center justify-center text-[var(--fs-accent-text)] shrink-0">
            <Cpu className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="text-sm font-semibold tracking-tight text-[var(--fs-text-1)] truncate">
              SPICE &amp; PCB Studio
            </div>
            <div className="text-[11px] text-[var(--fs-text-3)] font-mono tabular-nums truncate">
              <span className="font-medium text-[var(--fs-text-2)]">{activeCircuitTitle}</span>
              {' · '}
              <span>{components.length} Parts</span>
              {' · '}
              <span>{connections.length} Nets</span>
              {importedKiCadPcbLayout && (
                <span className="text-[var(--fs-ok-text)] font-semibold">
                  {' · '}KiCad PCB ({importedKiCadPcbLayout.config.boardName})
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            data-testid="workbench-quick-load-toggle-btn"
            onClick={() => setShowQuickLoadDrawer((prev) => !prev)}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium border transition-colors cursor-pointer whitespace-nowrap ${
              showQuickLoadDrawer
                ? 'bg-[var(--fs-accent)] text-white border-[var(--fs-accent)]'
                : 'bg-[var(--fs-elevated)] text-[var(--fs-text-1)] border-[var(--fs-border-strong)] hover:bg-[var(--fs-elevated-hover)]'
            }`}
            title="Open file dropzone or load sample KiCad PCB, ESP32 schematic, or SPICE deck"
          >
            <Upload className="w-3.5 h-3.5 text-[var(--fs-accent-text)]" />
            <span>Examples &amp; Dropzone</span>
          </button>

          <button
            type="button"
            data-testid="workbench-import-kicad-btn"
            onClick={() => ecadFileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium border border-[var(--fs-ok-border)] bg-[var(--fs-ok-soft)] text-[var(--fs-ok-text)] hover:opacity-90 transition-opacity cursor-pointer whitespace-nowrap"
            title="Import KiCad 8/9 Schematic (.kicad_sch), KiCad PCB (.kicad_pcb), SPICE Netlist (.cir), or EDIF (.edf)"
          >
            <FolderOpen className="w-3.5 h-3.5" />
            <span>Import File</span>
          </button>

          {!embedded && (
            <button
              type="button"
              data-testid="workbench-Close-btn"
              onClick={onClose}
              className="p-1.5 rounded-md border border-[var(--fs-border)] bg-[var(--fs-surface)] hover:bg-[var(--fs-elevated)] text-[var(--fs-text-2)] hover:text-[var(--fs-text-1)] cursor-pointer"
              title="Close SPICE & PCB Studio"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* ===================================================================== */}
      {/* TIER 2: GUIDED STEP-BY-STEP PIPELINE BAR                              */}
      {/* ===================================================================== */}
      <div className="px-4 py-1.5 border-b border-[var(--fs-border)] bg-[var(--fs-surface-alt)] flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-1 overflow-x-auto">
          <button
            type="button"
            data-testid="workbench-tab-validation"
            onClick={() => setActiveTab('validation')}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              activeTab === 'validation'
                ? 'bg-[var(--fs-accent)] text-white font-semibold'
                : 'text-[var(--fs-text-2)] hover:text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated)]'
            }`}
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>Step 1 · Check &amp; ERC</span>
            {ercReport && (
              <span
                className={`ml-0.5 text-[10px] font-mono ${
                  activeTab === 'validation'
                    ? 'text-white/90'
                    : ercReport.passed
                      ? 'text-[var(--fs-ok-text)]'
                      : 'text-[var(--fs-err-text)]'
                }`}
              >
                {ercReport.passed ? 'OK' : `${ercReport.errorCount}E`}
              </span>
            )}
          </button>

          <ChevronRight className="w-3.5 h-3.5 text-[var(--fs-text-4)] shrink-0" />

          <button
            type="button"
            data-testid="workbench-tab-spice"
            onClick={() => setActiveTab('spice')}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              activeTab === 'spice'
                ? 'bg-[var(--fs-accent)] text-white font-semibold'
                : 'text-[var(--fs-text-2)] hover:text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated)]'
            }`}
          >
            <Activity className="w-3.5 h-3.5" />
            <span>Step 2 · SPICE Sweep</span>
          </button>

          <ChevronRight className="w-3.5 h-3.5 text-[var(--fs-text-4)] shrink-0" />

          <button
            type="button"
            data-testid="workbench-tab-montecarlo"
            onClick={() => setActiveTab('montecarlo')}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              activeTab === 'montecarlo'
                ? 'bg-[var(--fs-accent)] text-white font-semibold'
                : 'text-[var(--fs-text-2)] hover:text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated)]'
            }`}
          >
            <BarChart3 className="w-3.5 h-3.5" />
            <span>Step 3 · Yield</span>
          </button>

          <ChevronRight className="w-3.5 h-3.5 text-[var(--fs-text-4)] shrink-0" />

          <button
            type="button"
            data-testid="workbench-tab-pcb"
            onClick={() => setActiveTab('pcb')}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              activeTab === 'pcb'
                ? 'bg-emerald-600 text-white font-semibold'
                : 'text-[var(--fs-text-2)] hover:text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated)]'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            <span>Step 4 · 2-Layer PCB</span>
            <span
              className={`ml-0.5 text-[10px] font-mono ${
                activeTab === 'pcb'
                  ? 'text-white/90'
                  : pcbLayout.drc.passed
                    ? 'text-[var(--fs-ok-text)]'
                    : 'text-[var(--fs-warn-text)]'
              }`}
            >
              {pcbLayout.drc.passed ? 'DRC OK' : `${pcbLayout.drc.errorCount}E`}
            </span>
          </button>

          <div className="h-4 w-px bg-[var(--fs-border)] mx-1 shrink-0" />

          <button
            type="button"
            data-testid="workbench-tab-inverter"
            onClick={() => setActiveTab('inverter')}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              activeTab === 'inverter'
                ? 'bg-violet-600 text-white font-semibold'
                : 'text-[var(--fs-text-2)] hover:text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated)]'
            }`}
          >
            <Zap className="w-3.5 h-3.5" />
            <span>Power Inverter Lab</span>
          </button>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {localCircuitOverride && (
            <button
              type="button"
              onClick={() => {
                setLocalCircuitOverride(null);
                setImportedKiCadPcbLayout(null);
                setEcadImportBanner(null);
              }}
              className="inline-flex items-center gap-1 px-2 py-1 rounded border border-[var(--fs-border)] bg-[var(--fs-surface)] hover:bg-[var(--fs-elevated)] text-[11px] text-[var(--fs-text-2)] cursor-pointer whitespace-nowrap shrink-0"
              title="Revert workbench back to main canvas circuit"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Reset to Canvas</span>
            </button>
          )}
          {nextWorkflowStep && (
            <button
              type="button"
              data-testid="workbench-next-step-btn"
              onClick={() => setActiveTab(nextWorkflowStep.id)}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[var(--fs-elevated)] hover:bg-[var(--fs-elevated-hover)] border border-[var(--fs-border-strong)] text-xs font-medium text-[var(--fs-text-1)] cursor-pointer whitespace-nowrap shrink-0"
            >
              <span>{nextWorkflowStep.label}</span>
              <ArrowRight className="w-3.5 h-3.5 text-[var(--fs-accent-text)]" />
            </button>
          )}
        </div>
      </div>

      {/* Step Clarification Strip */}
      <div className="px-4 py-1.5 border-b border-[var(--fs-border)] bg-[var(--fs-bg)] text-[11.5px] text-[var(--fs-text-2)] flex items-center justify-between gap-2 shrink-0">
        <span className="truncate">{stepGuideText}</span>
        <span className="hidden md:inline font-mono text-[10.5px] text-[var(--fs-text-4)] shrink-0">
          {spiceResult.extracted.stageTopologySummary}
        </span>
      </div>

        {/* ===================================================================== */}
        {/* FLUID-ONLY CANVAS NOTICE & 1-CLICK ELECTRICAL/PCB PRESET STRIP        */}
        {/* ===================================================================== */}
        {(autoRoutedPcbLayout.usingSyntheticFallback || electricalPartCount === 0) &&
          !importedKiCadPcbLayout && (
            <div
              data-testid="workbench-fluid-fallback-notice"
              className="px-4 py-2 border-b border-[var(--fs-warn-border)] bg-[var(--fs-warn-soft)] text-[var(--fs-warn-text)] flex flex-wrap items-center justify-between gap-2 text-xs shrink-0"
            >
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                <span>
                  Active schematic has <strong>0 electrical components</strong>
                  {autoRoutedPcbLayout.filteredFluidCount
                    ? ` (${autoRoutedPcbLayout.filteredFluidCount} fluid/pneumatic parts excluded from PCB)`
                    : ''}
                  — showing Reference Analog &amp; Mechatronics Driver Deck. Load a real test bench:
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  data-testid="quick-load-esp32-circuit-btn"
                  onClick={() => handleLoadQuickPreset('esp32_cosim')}
                  className="px-2.5 py-1 rounded border border-[var(--fs-border-strong)] bg-[var(--fs-surface)] text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated)] text-[11px] font-semibold cursor-pointer"
                >
                  Load ESP32 + MOSFET Motor Schematic
                </button>
                <button
                  type="button"
                  data-testid="quick-load-kicad-pcb-btn"
                  onClick={() => handleLoadQuickPreset('kicad_pcb')}
                  className="px-2.5 py-1 rounded border border-[var(--fs-border-strong)] bg-[var(--fs-surface)] text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated)] text-[11px] font-semibold cursor-pointer"
                >
                  Load Sample KiCad 9 PCB (.kicad_pcb)
                </button>
                <button
                  type="button"
                  data-testid="quick-load-spice-cir-btn"
                  onClick={() => handleLoadQuickPreset('spice_rf')}
                  className="px-2.5 py-1 rounded border border-[var(--fs-border-strong)] bg-[var(--fs-surface)] text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated)] text-[11px] font-semibold cursor-pointer"
                >
                  Load RF BJT Amplifier (.cir)
                </button>
              </div>
            </div>
          )}

        {/* ===================================================================== */}
        {/* FILE-FIRST IMPORT & QUICK PRESETS DRAWER                              */}
        {/* ===================================================================== */}
        {showQuickLoadDrawer && (
          <div
            data-testid="workbench-quick-load-drawer"
            className="px-4 py-3 border-b border-[var(--fs-border-strong)] bg-[var(--fs-surface-alt)] space-y-3 shrink-0"
          >
            {/* Drag & Drop File Zone + Quick Presets */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-stretch">
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDrawerDragActive(true);
                }}
                onDragLeave={() => setDrawerDragActive(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDrawerDragActive(false);
                  const file = e.dataTransfer.files?.[0];
                  if (!file) return;
                  const reader = new FileReader();
                  reader.onload = () => {
                    const text = typeof reader.result === 'string' ? reader.result : '';
                    processImportedEcadContent(text, file.name);
                  };
                  reader.readAsText(file);
                }}
                onClick={() => ecadFileInputRef.current?.click()}
                className={`lg:col-span-5 rounded-lg border border-dashed p-3 flex items-center justify-between gap-3 transition-colors cursor-pointer ${
                  drawerDragActive
                    ? 'border-[var(--fs-accent)] bg-[var(--fs-accent-soft)]'
                    : 'border-[var(--fs-border-strong)] bg-[var(--fs-surface)] hover:border-[var(--fs-accent)]'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <Upload className="w-4 h-4 text-[var(--fs-accent-text)] shrink-0" />
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-[var(--fs-text-1)] truncate">
                      Drop KiCad, SPICE, or EDIF file here
                    </div>
                    <div className="text-[11px] font-mono text-[var(--fs-text-3)] truncate">
                      .kicad_sch · .kicad_pcb · .cir · .edf
                    </div>
                  </div>
                </div>
                <span className="px-2.5 py-1 rounded bg-[var(--fs-accent)] text-white text-[11px] font-semibold whitespace-nowrap shrink-0">
                  Browse File
                </span>
              </div>

              <div className="lg:col-span-7 flex flex-col justify-center gap-1.5">
                <div className="text-[11px] font-semibold text-[var(--fs-text-2)]">
                  Built-in Engineering Test Benches
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => handleLoadQuickPreset('esp32_cosim')}
                    className="px-2.5 py-1.5 rounded border border-[var(--fs-border-strong)] bg-[var(--fs-surface)] hover:bg-[var(--fs-elevated)] text-[11px] font-semibold cursor-pointer whitespace-nowrap"
                  >
                    1. ESP32 PWM + MOSFET Motor
                  </button>
                  <button
                    type="button"
                    onClick={() => handleLoadQuickPreset('kicad_pcb')}
                    className="px-2.5 py-1.5 rounded border border-[var(--fs-border-strong)] bg-[var(--fs-surface)] hover:bg-[var(--fs-elevated)] text-[11px] font-semibold cursor-pointer whitespace-nowrap"
                  >
                    2. KiCad 9 2-Layer PCB (.kicad_pcb)
                  </button>
                  <button
                    type="button"
                    onClick={() => handleLoadQuickPreset('kicad_sch')}
                    className="px-2.5 py-1.5 rounded border border-[var(--fs-border-strong)] bg-[var(--fs-surface)] hover:bg-[var(--fs-elevated)] text-[11px] font-semibold cursor-pointer whitespace-nowrap"
                  >
                    3. KiCad 9 Schematic (.kicad_sch)
                  </button>
                  <button
                    type="button"
                    onClick={() => handleLoadQuickPreset('spice_rf')}
                    className="px-2.5 py-1.5 rounded border border-[var(--fs-border-strong)] bg-[var(--fs-surface)] hover:bg-[var(--fs-elevated)] text-[11px] font-semibold cursor-pointer whitespace-nowrap"
                  >
                    4. SPICE3f5 RF Amp (.cir)
                  </button>
                </div>
              </div>
            </div>

            {/* Collapsed Optional Raw Paste Disclosure */}
            <div className="pt-1 border-t border-[var(--fs-border)]">
              <button
                type="button"
                aria-expanded={showRawPasteInDrawer}
                onClick={() => setShowRawPasteInDrawer((prev) => !prev)}
                className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)] cursor-pointer"
              >
                {showRawPasteInDrawer ? (
                  <ChevronDown className="w-3.5 h-3.5" />
                ) : (
                  <ChevronRight className="w-3.5 h-3.5" />
                )}
                <span>Advanced: Paste Raw KiCad / SPICE Source Text</span>
              </button>

              {showRawPasteInDrawer && (
                <div className="mt-2 flex flex-col sm:flex-row gap-2">
                  <textarea
                    value={pasteText}
                    onChange={(e) => setPasteText(e.target.value)}
                    rows={4}
                    placeholder="Optional: paste KiCad 8/9 (.kicad_sch or .kicad_pcb), SPICE netlist (.cir), or EDIF 2.0.0 (.edf) source..."
                    className="flex-1 rounded-lg border border-[var(--fs-border-strong)] bg-[var(--fs-input)] p-2 font-mono text-[11px] text-[var(--fs-text-1)] focus:outline-none"
                  />
                  <div className="flex sm:flex-col justify-end gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => setPasteText(SAMPLE_KICAD_PCB_S_EXPR)}
                      className="px-2.5 py-1.5 rounded border border-[var(--fs-border)] bg-[var(--fs-surface)] hover:bg-[var(--fs-elevated)] text-[11px] font-semibold cursor-pointer"
                    >
                      Fill Sample .kicad_pcb
                    </button>
                    <button
                      type="button"
                      onClick={() => setPasteText(SAMPLE_SPICE_RF_AMP_DECK)}
                      className="px-2.5 py-1.5 rounded border border-[var(--fs-border)] bg-[var(--fs-surface)] hover:bg-[var(--fs-elevated)] text-[11px] font-semibold cursor-pointer"
                    >
                      Fill Sample .cir
                    </button>
                    <button
                      type="button"
                      data-testid="workbench-parse-paste-btn"
                      onClick={() => processImportedEcadContent(pasteText, 'pasted_ecad_source')}
                      className="px-3 py-1.5 rounded bg-[var(--fs-accent)] text-white text-xs font-semibold hover:opacity-95 cursor-pointer"
                    >
                      Parse &amp; Apply
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {/* KiCad / SPICE Import Status Banner */}
        {ecadImportBanner && (
          <div
            data-testid="workbench-ecad-import-banner"
            className={`px-4 py-1.5 border-b text-xs flex items-center justify-between gap-2 shrink-0 ${
              ecadImportBanner.kind === 'ok'
                ? 'bg-[var(--fs-ok-soft)] border-[var(--fs-ok-border)] text-[var(--fs-ok-text)]'
                : 'bg-[var(--fs-warn-soft)] border-[var(--fs-warn-border)] text-[var(--fs-warn-text)]'
            }`}
          >
            <div className="flex items-center gap-2 font-mono text-[11px] truncate">
              {ecadImportBanner.kind === 'ok' ? (
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
              ) : (
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              )}
              <span className="truncate">{ecadImportBanner.message}</span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {importedKiCadPcbLayout && (
                <button
                  type="button"
                  onClick={() => {
                    setImportedKiCadPcbLayout(null);
                    setEcadImportBanner(null);
                  }}
                  className="px-2 py-0.5 rounded border border-current/30 hover:bg-black/5 text-[10.5px] font-semibold cursor-pointer"
                >
                  Revert to Schematic Auto-Router
                </button>
              )}
              <button
                type="button"
                onClick={() => setEcadImportBanner(null)}
                className="opacity-75 hover:opacity-100 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* ===================================================================== */}
        {/* TAB 1: TRANSISTOR-LEVEL ANALOG / RF SPICE PARAMETER SWEEPS            */}
        {/* ===================================================================== */}
        {activeTab === 'spice' && (
          <div
            data-testid="workbench-panel-spice"
            className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden"
          >
            {/* Left Parameter Sweep Controls */}
            <div className="w-full lg:w-80 shrink-0 border-b lg:border-b-0 lg:border-r border-[var(--fs-border)] bg-[var(--fs-surface-alt)] p-3.5 overflow-y-auto space-y-3 text-xs">
              <div className="flex items-center gap-1.5 font-bold text-[var(--fs-text-1)]">
                <Sliders className="w-3.5 h-3.5 text-sky-500" />
                <span>SPICE3f5 / RF Sweep Configuration</span>
              </div>

              <div className="space-y-2">
                <label className="block space-y-1">
                  <span className="text-[11px] font-semibold text-[var(--fs-text-2)]">
                    Analysis Domain
                  </span>
                  <select
                    data-testid="spice-mode-select"
                    value={spiceConfig.mode}
                    onChange={(e) =>
                      setSpiceConfig((prev) => ({
                        ...prev,
                        mode: e.target.value as SpiceAnalysisMode,
                      }))
                    }
                    className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded-md px-2.5 py-1.5 text-xs"
                  >
                    <option value="ac_rf">AC Small-Signal / RF Bode &amp; S-Parameters</option>
                    <option value="dc_transfer">DC Non-Linear Transfer Curve (Vin → Vout)</option>
                    <option value="transistor_iv">Transistor Curve Tracer (Vce/Vds → Ic/Id)</option>
                  </select>
                </label>

                <label className="block space-y-1">
                  <span className="text-[11px] font-semibold text-[var(--fs-text-2)]">
                    Swept Parameter Family ({sweptParamMeta.unit})
                  </span>
                  <select
                    data-testid="spice-swept-param-select"
                    value={spiceConfig.sweptParameter}
                    onChange={(e) =>
                      setSpiceConfig((prev) => ({
                        ...prev,
                        sweptParameter: e.target.value as SpiceSweptParameterId,
                      }))
                    }
                    className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded-md px-2.5 py-1.5 text-xs"
                  >
                    <option value="resistance_ohm">Load / Stage Resistance R (Ω)</option>
                    <option value="capacitance_uf">Coupling / Tank Capacitance C (µF)</option>
                    <option value="inductance_mh">RF / Filter Inductance L (mH)</option>
                    <option value="bjt_beta">BJT Forward Current Gain β (hFE)</option>
                    <option value="mosfet_vth">MOSFET Gate Threshold Vth (V)</option>
                    <option value="supply_v">DC Rail Supply Voltage Vcc (V)</option>
                    <option value="temp_c">Junction Temperature Tj (°C)</option>
                  </select>
                </label>

                {spiceConfig.mode === 'ac_rf' ? (
                  <>
                    <div className="grid grid-cols-2 gap-2">
                      <label className="block space-y-1">
                        <span className="text-[11px] text-[var(--fs-text-2)]">Start Freq (Hz)</span>
                        <select
                          data-testid="spice-start-freq-select"
                          value={spiceConfig.startFreqHz}
                          onChange={(e) =>
                            setSpiceConfig((prev) => ({
                              ...prev,
                              startFreqHz: Number(e.target.value),
                            }))
                          }
                          className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1 font-mono text-xs"
                        >
                          <option value={1}>1 Hz</option>
                          <option value={10}>10 Hz</option>
                          <option value={100}>100 Hz</option>
                          <option value={1000}>1 kHz</option>
                        </select>
                      </label>

                      <label className="block space-y-1">
                        <span className="text-[11px] text-[var(--fs-text-2)]">Stop Freq (Hz)</span>
                        <select
                          data-testid="spice-stop-freq-select"
                          value={spiceConfig.stopFreqHz}
                          onChange={(e) =>
                            setSpiceConfig((prev) => ({
                              ...prev,
                              stopFreqHz: Number(e.target.value),
                            }))
                          }
                          className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1 font-mono text-xs"
                        >
                          <option value={100000}>100 kHz</option>
                          <option value={1000000}>1 MHz</option>
                          <option value={10000000}>10 MHz</option>
                          <option value={100000000}>100 MHz (RF)</option>
                        </select>
                      </label>
                    </div>

                    <div className="space-y-1 pt-1">
                      <span className="text-[11px] font-semibold text-[var(--fs-text-2)]">
                        Overlay Plot
                      </span>
                      <div className="grid grid-cols-3 gap-1">
                        {(['phase', 's11', 'vswr'] as const).map((mode) => (
                          <button
                            key={mode}
                            type="button"
                            onClick={() => setSpiceSecondaryView(mode)}
                            className={`px-2 py-1 rounded text-[11px] font-semibold border cursor-pointer ${
                              spiceSecondaryView === mode
                                ? 'bg-[var(--fs-accent-soft)] border-[var(--fs-accent-border)] text-[var(--fs-accent-text)]'
                                : 'bg-[var(--fs-surface)] border-[var(--fs-border)] text-[var(--fs-text-2)]'
                            }`}
                          >
                            {mode === 'phase'
                              ? 'Phase (°)'
                              : mode === 's11'
                                ? 'S11 (dB)'
                                : 'VSWR'}
                          </button>
                        ))}
                      </div>
                    </div>
                  </>
                ) : (
                  <div className="grid grid-cols-2 gap-2">
                    <label className="block space-y-1">
                      <span className="text-[11px] text-[var(--fs-text-2)]">DC Start (V)</span>
                      <input
                        data-testid="spice-dc-start-input"
                        type="number"
                        value={spiceConfig.dcStartV}
                        onChange={(e) =>
                          setSpiceConfig((prev) => ({
                            ...prev,
                            dcStartV: Number(e.target.value) || 0,
                          }))
                        }
                        className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1 font-mono text-xs"
                      />
                    </label>
                    <label className="block space-y-1">
                      <span className="text-[11px] text-[var(--fs-text-2)]">DC Stop (V)</span>
                      <input
                        data-testid="spice-dc-stop-input"
                        type="number"
                        value={spiceConfig.dcStopV}
                        onChange={(e) =>
                          setSpiceConfig((prev) => ({
                            ...prev,
                            dcStopV: Math.max(1, Number(e.target.value) || 12),
                          }))
                        }
                        className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1 font-mono text-xs"
                      />
                    </label>
                  </div>
                )}
              </div>

              <details className="pt-2 border-t border-[var(--fs-border)] group">
                <summary className="text-[11px] font-semibold text-[var(--fs-text-2)] hover:text-[var(--fs-text-1)] cursor-pointer select-none flex items-center justify-between">
                  <span>Advanced Sweep &amp; Stage Baseline</span>
                  <span className="text-[10px] font-mono text-[var(--fs-text-4)]">
                    {spiceConfig.sweepStepCount} traces · {spiceConfig.ambientTempC}°C
                  </span>
                </summary>
                <div className="mt-2 space-y-2">
                  <div className="grid grid-cols-2 gap-2">
                    <label className="block space-y-1">
                      <span className="text-[11px] text-[var(--fs-text-2)]">Family Steps</span>
                      <select
                        data-testid="spice-step-count-select"
                        value={spiceConfig.sweepStepCount}
                        onChange={(e) => {
                          const count = Number(e.target.value);
                          setSpiceConfig((prev) => ({ ...prev, sweepStepCount: count }));
                          setSelectedSpiceTraceIdx(0);
                        }}
                        className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1 font-mono text-xs"
                      >
                        <option value={3}>3 Traces</option>
                        <option value={4}>4 Traces</option>
                        <option value={5}>5 Traces</option>
                        <option value={6}>6 Traces</option>
                      </select>
                    </label>

                    <label className="block space-y-1">
                      <span className="text-[11px] text-[var(--fs-text-2)]">Temp Tj (°C)</span>
                      <input
                        data-testid="spice-temp-input"
                        type="number"
                        value={spiceConfig.ambientTempC}
                        onChange={(e) =>
                          setSpiceConfig((prev) => ({
                            ...prev,
                            ambientTempC: Math.max(-55, Math.min(175, Number(e.target.value) || 27)),
                          }))
                        }
                        className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1 font-mono text-xs"
                      />
                    </label>
                  </div>

                  <div className="grid grid-cols-2 gap-1.5 font-mono text-[11px]">
                    <div className="bg-[var(--fs-surface)] border border-[var(--fs-border)] rounded px-2 py-1">
                      <div className="text-[10px] text-[var(--fs-text-3)]">Supply Vcc</div>
                      <div className="font-semibold tabular-nums">{spiceResult.extracted.supplyVoltageV} V</div>
                    </div>
                    <div className="bg-[var(--fs-surface)] border border-[var(--fs-border)] rounded px-2 py-1">
                      <div className="text-[10px] text-[var(--fs-text-3)]">Stage R / C</div>
                      <div className="font-semibold tabular-nums">
                        {spiceResult.extracted.baseResistanceOhm}Ω · {spiceResult.extracted.baseCapacitanceUf}µF
                      </div>
                    </div>
                    <div className="bg-[var(--fs-surface)] border border-[var(--fs-border)] rounded px-2 py-1">
                      <div className="text-[10px] text-[var(--fs-text-3)]">RF Inductor L</div>
                      <div className="font-semibold tabular-nums">{spiceResult.extracted.baseInductanceMh} mH</div>
                    </div>
                    <div className="bg-[var(--fs-surface)] border border-[var(--fs-border)] rounded px-2 py-1">
                      <div className="text-[10px] text-[var(--fs-text-3)]">BJT β / Vth</div>
                      <div className="font-semibold tabular-nums">
                        β={spiceResult.extracted.bjtBeta} · {spiceResult.extracted.mosfetVthV}V
                      </div>
                    </div>
                  </div>
                </div>
              </details>

              {/* Trace Family Selector */}
              <div className="pt-2 border-t border-[var(--fs-border)] space-y-1.5">
                <div className="text-[11px] font-bold uppercase tracking-wider text-[var(--fs-text-3)]">
                  Stepped Trace Legend (Click to Inspect)
                </div>
                <div className="space-y-1">
                  {spiceResult.traces.map((trace, idx) => (
                    <button
                      key={trace.id}
                      type="button"
                      onClick={() => setSelectedSpiceTraceIdx(idx)}
                      className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-md border text-left transition-colors cursor-pointer ${
                        idx === selectedSpiceTraceIdx
                          ? 'bg-[var(--fs-elevated)] border-[var(--fs-border-strong)] font-semibold'
                          : 'bg-[var(--fs-surface)] border-[var(--fs-border)] hover:bg-[var(--fs-elevated)]'
                      }`}
                    >
                      <span className="inline-flex items-center gap-2 font-mono text-[11px]">
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: trace.color }}
                        />
                        <span>{trace.label}</span>
                      </span>
                      <span className="font-mono text-[10px] text-[var(--fs-text-2)] tabular-nums">
                        {spiceConfig.mode === 'ac_rf'
                          ? `${trace.metrics.peakGainDb} dB`
                          : `${trace.metrics.collectorCurrentMa} mA`}
                      </span>
                    </button>
                  ))}
                </div>
              </div>

              {/* Export Graph & Netlist Actions */}
              <div className="pt-2 border-t border-[var(--fs-border)] space-y-1.5">
                <div className="text-[11px] font-bold uppercase tracking-wider text-[var(--fs-text-3)]">
                  Export &amp; KiCad Interop
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    data-testid="spice-export-svg-btn"
                    onClick={() => {
                      if (spiceSvgRef.current) {
                        exportDomSvgElement(
                          spiceSvgRef.current,
                          `${cleanBoardName}_spice_${spiceConfig.mode}.svg`,
                          'svg'
                        );
                        onStatus?.('Exported SPICE sweep vector graph (.svg)');
                      }
                    }}
                    className="inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-md border border-[var(--fs-border-strong)] bg-[var(--fs-surface)] hover:bg-[var(--fs-elevated)] font-semibold cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5 text-sky-500" />
                    <span>Graph SVG</span>
                  </button>
                  <button
                    type="button"
                    data-testid="spice-export-png-btn"
                    onClick={() => {
                      if (spiceSvgRef.current) {
                        exportDomSvgElement(
                          spiceSvgRef.current,
                          `${cleanBoardName}_spice_${spiceConfig.mode}.png`,
                          'png'
                        );
                        onStatus?.('Exported SPICE sweep high-DPI plot (.png)');
                      }
                    }}
                    className="inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-md border border-[var(--fs-border-strong)] bg-[var(--fs-surface)] hover:bg-[var(--fs-elevated)] font-semibold cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5 text-emerald-500" />
                    <span>Graph PNG</span>
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    data-testid="spice-import-kicad-btn"
                    onClick={() => ecadFileInputRef.current?.click()}
                    className="inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded-md border border-[var(--fs-ok-border)] bg-[var(--fs-ok-soft)] text-[var(--fs-ok-text)] hover:opacity-90 font-semibold cursor-pointer"
                    title="Import KiCad 8/9 Schematic (.kicad_sch) or SPICE Netlist (.cir)"
                  >
                    <FolderOpen className="w-3.5 h-3.5" />
                    <span>Import KiCad/.cir</span>
                  </button>
                  <button
                    type="button"
                    data-testid="spice-export-kicad-sch-btn"
                    onClick={() => {
                      const exported = exportCircuitToKiCadSch(
                        { name: activeCircuitTitle, components, connections },
                        { includePwrFlags: true }
                      );
                      downloadTextFile(exported.filename, exported.content);
                      onStatus?.(`Exported KiCad 8/9 Schematic (${exported.filename})`);
                    }}
                    className="inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded-md border border-[var(--fs-accent-border)] bg-[var(--fs-accent-soft)] text-[var(--fs-accent-text)] hover:opacity-90 font-semibold cursor-pointer"
                    title="Export active circuit to KiCad 8/9 Schematic (.kicad_sch)"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>KiCad .kicad_sch</span>
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    data-testid="spice-export-cir-btn"
                    onClick={() => {
                      downloadTextFile(`${cleanBoardName}.cir`, spiceResult.netlistCir);
                      onStatus?.(`Exported Berkeley SPICE3f5 deck (${cleanBoardName}.cir)`);
                    }}
                    className="inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-md border border-[var(--fs-border-strong)] bg-[var(--fs-surface)] hover:bg-[var(--fs-elevated)] font-semibold cursor-pointer"
                  >
                    <FileCode2 className="w-3.5 h-3.5 text-amber-500" />
                    <span>Export .CIR</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowNetlistDrawer((v) => !v)}
                    className="inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-md border border-[var(--fs-border)] bg-[var(--fs-surface)] hover:bg-[var(--fs-elevated)] text-[var(--fs-text-2)] cursor-pointer"
                  >
                    <FileCode2 className="w-3.5 h-3.5" />
                    <span>{showNetlistDrawer ? 'Hide Deck' : 'View Deck'}</span>
                  </button>
                </div>
              </div>
            </div>

            {/* Right Main Oscilloscope / Bode Plot Canvas & RF KPI Strip */}
            <div className="flex-1 min-w-0 min-h-0 flex flex-col p-4 gap-3 overflow-y-auto">
              {/* Top KPI Cards for Active Selected Trace (Science KPI Card Standard) */}
              {activeSpiceTrace && (
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 shrink-0">
                  <div className="rounded-lg border border-[var(--fs-border)] bg-[var(--fs-surface-alt)] p-2.5">
                    <div className="text-[10px] uppercase tracking-wider text-[var(--fs-text-3)]">
                      Active Trace ({activeSpiceTrace.label})
                    </div>
                    <div className="mt-0.5 flex items-baseline gap-1 font-mono tabular-nums">
                      <span
                        className="text-lg font-bold"
                        style={{ color: activeSpiceTrace.color }}
                      >
                        {activeSpiceTrace.metrics.peakGainDb}
                      </span>
                      <span className="text-xs text-[var(--fs-text-3)]">dB Peak</span>
                    </div>
                  </div>
                  <div className="rounded-lg border border-[var(--fs-border)] bg-[var(--fs-surface-alt)] p-2.5">
                    <div className="text-[10px] uppercase tracking-wider text-[var(--fs-text-3)]">
                      LC Resonant f₀
                    </div>
                    <div className="mt-0.5 text-lg font-bold font-mono tabular-nums text-[var(--fs-text-1)]">
                      {formatFreq(activeSpiceTrace.metrics.resonantFreqHz)}
                    </div>
                  </div>
                  <div className="rounded-lg border border-[var(--fs-border)] bg-[var(--fs-surface-alt)] p-2.5">
                    <div className="text-[10px] uppercase tracking-wider text-[var(--fs-text-3)]">
                      -3 dB Bandwidth
                    </div>
                    <div className="mt-0.5 text-lg font-bold font-mono tabular-nums text-[var(--fs-text-1)]">
                      {formatFreq(activeSpiceTrace.metrics.bandwidth3dBHz)}
                    </div>
                  </div>
                  <div className="rounded-lg border border-[var(--fs-border)] bg-[var(--fs-surface-alt)] p-2.5">
                    <div className="text-[10px] uppercase tracking-wider text-[var(--fs-text-3)]">
                      Min RF Return Loss S11
                    </div>
                    <div className="mt-0.5 flex items-baseline gap-1 font-mono tabular-nums">
                      <span className="text-lg font-bold text-[var(--fs-ok-text)]">
                        {activeSpiceTrace.metrics.minS11Db}
                      </span>
                      <span className="text-xs text-[var(--fs-text-3)]">dB</span>
                    </div>
                  </div>
                  <div className="rounded-lg border border-[var(--fs-border)] bg-[var(--fs-surface-alt)] p-2.5">
                    <div className="text-[10px] uppercase tracking-wider text-[var(--fs-text-3)]">
                      Q-Point Bias (Vq / Iq)
                    </div>
                    <div className="mt-0.5 flex items-baseline gap-1 font-mono tabular-nums">
                      <span className="text-lg font-bold text-[var(--fs-text-1)]">
                        {activeSpiceTrace.metrics.dcOperatingV}
                      </span>
                      <span className="text-xs text-[var(--fs-text-3)]">
                        V · {activeSpiceTrace.metrics.collectorCurrentMa} mA
                      </span>
                    </div>
                  </div>
                </div>
              )}

              {/* Primary Vector SVG Graph */}
              <div className="flex-1 min-h-[340px] rounded-xl border border-[var(--fs-border-strong)] bg-[#070c15] p-3 flex flex-col">
                <SpiceSweepSvgGraph
                  svgRef={spiceSvgRef}
                  result={spiceResult}
                  selectedTraceIdx={selectedSpiceTraceIdx}
                  secondaryView={spiceSecondaryView}
                />
              </div>

              {/* Optional SPICE3f5 Netlist Drawer */}
              {showNetlistDrawer && (
                <div className="rounded-lg border border-[var(--fs-border-strong)] bg-[#080d17] p-3 font-mono text-[11px] text-emerald-300 max-h-48 overflow-y-auto shrink-0">
                  <div className="flex items-center justify-between text-[10px] text-slate-400 pb-1.5 mb-1.5 border-b border-slate-800">
                    <span>BERKELEY SPICE3F5 / RF NETLIST DECK ({cleanBoardName}.cir)</span>
                    <span>Z0 = {spiceConfig.z0Ohm} Ω · Tj = {spiceConfig.ambientTempC} °C</span>
                  </div>
                  <pre className="whitespace-pre-wrap leading-relaxed">{spiceResult.netlistCir}</pre>
                </div>
              )}
            </div>
          </div>
        )}

        {/* ===================================================================== */}
        {/* TAB 2: MONTE CARLO STATISTICAL TOLERANCE & MANUFACTURING YIELD        */}
        {/* ===================================================================== */}
        {activeTab === 'montecarlo' && (
          <div
            data-testid="workbench-panel-montecarlo"
            className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden"
          >
            {/* Left Tolerance & Seed Controls */}
            <div className="w-full lg:w-80 shrink-0 border-b lg:border-b-0 lg:border-r border-[var(--fs-border)] bg-[var(--fs-surface-alt)] p-3.5 overflow-y-auto space-y-3 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-bold text-[var(--fs-text-1)] flex items-center gap-1.5">
                  <BarChart3 className="w-3.5 h-3.5 text-amber-500" />
                  <span>Monte Carlo Setup</span>
                </span>
                <button
                  type="button"
                  data-testid="mc-reroll-seed-btn"
                  onClick={() =>
                    setMcConfig((prev) => ({
                      ...prev,
                      seed: ((prev.seed * 1664525 + 1013904223) >>> 0) % 99999999,
                    }))
                  }
                  className="inline-flex items-center gap-1 px-2 py-1 rounded border border-[var(--fs-border-strong)] bg-[var(--fs-surface)] hover:bg-[var(--fs-elevated)] text-[11px] font-semibold cursor-pointer"
                  title="Generate new deterministic PRNG seed"
                >
                  <RefreshCw className="w-3 h-3 text-amber-500" />
                  <span>Re-Seed</span>
                </button>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <label className="block space-y-1">
                  <span className="text-[11px] text-[var(--fs-text-2)]">Sample Runs (N)</span>
                  <select
                    data-testid="mc-runs-select"
                    value={mcConfig.runs}
                    onChange={(e) =>
                      setMcConfig((prev) => ({ ...prev, runs: Number(e.target.value) }))
                    }
                    className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1 font-mono text-xs"
                  >
                    <option value={40}>40 Runs</option>
                    <option value={100}>100 Runs</option>
                    <option value={200}>200 Runs</option>
                    <option value={400}>400 Runs</option>
                  </select>
                </label>

                <label className="block space-y-1">
                  <span className="text-[11px] text-[var(--fs-text-2)]">Distribution</span>
                  <select
                    data-testid="mc-distribution-select"
                    value={mcConfig.distribution}
                    onChange={(e) =>
                      setMcConfig((prev) => ({
                        ...prev,
                        distribution: e.target.value as 'gaussian' | 'uniform',
                      }))
                    }
                    className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1 text-xs"
                  >
                    <option value="gaussian">3σ Gaussian</option>
                    <option value="uniform">Uniform Worst-Case</option>
                  </select>
                </label>
              </div>

              <label className="block space-y-1">
                <span className="text-[11px] text-[var(--fs-text-2)]">Target Performance Metric</span>
                <select
                  data-testid="mc-analysis-mode-select"
                  value={mcConfig.analysisMode}
                  onChange={(e) =>
                    setMcConfig((prev) => ({
                      ...prev,
                      analysisMode: e.target.value as 'ac_rf' | 'dc_transfer',
                    }))
                  }
                  className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1.5 text-xs"
                >
                  <option value="ac_rf">AC / RF Resonant Center Frequency f₀ (Hz)</option>
                  <option value="dc_transfer">DC Mid-Scale Transfer Output Vout (V)</option>
                </select>
              </label>

              {/* Component Tolerance Sliders */}
              <div className="pt-2 border-t border-[var(--fs-border)] space-y-2">
                <div className="text-[11px] font-bold uppercase tracking-wider text-[var(--fs-text-3)]">
                  Component Lot Tolerances (±%)
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <label className="block space-y-1">
                    <span className="text-[11px] text-[var(--fs-text-2)]">Resistors (±%)</span>
                    <input
                      data-testid="mc-resistor-tol-input"
                      type="number"
                      min={0.1}
                      max={25}
                      step={0.5}
                      value={mcConfig.resistorTolPct}
                      onChange={(e) =>
                        setMcConfig((prev) => ({
                          ...prev,
                          resistorTolPct: Math.max(0.1, Number(e.target.value) || 5),
                        }))
                      }
                      className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1 font-mono text-xs"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-[11px] text-[var(--fs-text-2)]">Capacitors (±%)</span>
                    <input
                      data-testid="mc-capacitor-tol-input"
                      type="number"
                      min={0.5}
                      max={30}
                      step={1}
                      value={mcConfig.capacitorTolPct}
                      onChange={(e) =>
                        setMcConfig((prev) => ({
                          ...prev,
                          capacitorTolPct: Math.max(0.5, Number(e.target.value) || 10),
                        }))
                      }
                      className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1 font-mono text-xs"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-[11px] text-[var(--fs-text-2)]">Inductors (±%)</span>
                    <input
                      data-testid="mc-inductor-tol-input"
                      type="number"
                      min={0.5}
                      max={30}
                      step={1}
                      value={mcConfig.inductorTolPct}
                      onChange={(e) =>
                        setMcConfig((prev) => ({
                          ...prev,
                          inductorTolPct: Math.max(0.5, Number(e.target.value) || 10),
                        }))
                      }
                      className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1 font-mono text-xs"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-[11px] text-[var(--fs-text-2)]">BJT β / Vth (±%)</span>
                    <input
                      data-testid="mc-transistor-tol-input"
                      type="number"
                      min={1}
                      max={50}
                      step={1}
                      value={mcConfig.transistorTolPct}
                      onChange={(e) =>
                        setMcConfig((prev) => ({
                          ...prev,
                          transistorTolPct: Math.max(1, Number(e.target.value) || 15),
                        }))
                      }
                      className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1 font-mono text-xs"
                    />
                  </label>
                </div>

                <label className="block space-y-1">
                  <span className="text-[11px] text-[var(--fs-text-2)]">
                    Pass/Fail Specification Window (±% of Nominal)
                  </span>
                  <input
                    data-testid="mc-spec-limit-input"
                    type="number"
                    min={1}
                    max={40}
                    step={1}
                    value={mcConfig.specLimitPct}
                    onChange={(e) =>
                      setMcConfig((prev) => ({
                        ...prev,
                        specLimitPct: Math.max(1, Number(e.target.value) || 12),
                      }))
                    }
                    className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1 font-mono text-xs"
                  />
                </label>
              </div>

              {/* Sensitivity Pareto Ranking */}
              <div className="pt-2 border-t border-[var(--fs-border)] space-y-1.5">
                <div className="text-[11px] font-bold uppercase tracking-wider text-[var(--fs-text-3)]">
                  Variance Sensitivity Pareto
                </div>
                <div className="space-y-1.5">
                  {mcResult.sensitivities.map((s) => (
                    <div
                      key={s.parameterLabel}
                      className="bg-[var(--fs-surface)] border border-[var(--fs-border)] rounded p-2 space-y-1"
                    >
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="font-semibold">{s.parameterLabel}</span>
                        <span className="font-mono text-amber-500 font-bold tabular-nums">
                          {s.correlationPct}%
                        </span>
                      </div>
                      <div className="text-[10px] text-[var(--fs-text-3)] font-mono">
                        {s.componentName} ({s.nominalValueLabel} ±{s.tolerancePct}%)
                      </div>
                      <div className="w-full h-1.5 rounded-full bg-slate-800 overflow-hidden">
                        <div
                          className="h-full bg-amber-500"
                          style={{ width: `${Math.min(100, s.correlationPct)}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* Right Statistical Yield KPIs + Envelope & Histogram SVG Plots */}
            <div className="flex-1 min-w-0 min-h-0 flex flex-col p-4 gap-3 overflow-y-auto">
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 shrink-0">
                <div className="rounded-lg border border-[var(--fs-border)] bg-[var(--fs-surface-alt)] p-2.5">
                  <div className="text-[10px] uppercase tracking-wider text-[var(--fs-text-3)]">
                    Manufacturing Yield
                  </div>
                  <div
                    className={`mt-0.5 text-lg font-bold font-mono tabular-nums ${
                      mcResult.yieldPct >= 90
                        ? 'text-[var(--fs-ok-text)]'
                        : 'text-[var(--fs-warn-text)]'
                    }`}
                  >
                    {mcResult.yieldPct}% ({mcResult.passCount}/{mcConfig.runs})
                  </div>
                </div>
                <div className="rounded-lg border border-[var(--fs-border)] bg-[var(--fs-surface-alt)] p-2.5">
                  <div className="text-[10px] uppercase tracking-wider text-[var(--fs-text-3)]">
                    Process Capability Cpk
                  </div>
                  <div className="mt-0.5 text-lg font-bold font-mono tabular-nums text-sky-500">
                    {mcResult.cpk.toFixed(2)}
                  </div>
                </div>
                <div className="rounded-lg border border-[var(--fs-border)] bg-[var(--fs-surface-alt)] p-2.5">
                  <div className="text-[10px] uppercase tracking-wider text-[var(--fs-text-3)]">
                    Mean μ ({mcResult.metricUnit})
                  </div>
                  <div className="mt-0.5 text-lg font-bold font-mono tabular-nums text-[var(--fs-text-1)]">
                    {mcResult.metricUnit === 'Hz'
                      ? formatFreq(mcResult.meanMetric)
                      : `${mcResult.meanMetric} V`}
                  </div>
                </div>
                <div className="rounded-lg border border-[var(--fs-border)] bg-[var(--fs-surface-alt)] p-2.5">
                  <div className="text-[10px] uppercase tracking-wider text-[var(--fs-text-3)]">
                    Std Dev σ
                  </div>
                  <div className="mt-0.5 text-lg font-bold font-mono tabular-nums text-[var(--fs-text-1)]">
                    {mcResult.metricUnit === 'Hz'
                      ? formatFreq(mcResult.stdDevMetric)
                      : `${mcResult.stdDevMetric} V`}
                  </div>
                </div>
                <div className="rounded-lg border border-[var(--fs-border)] bg-[var(--fs-surface-alt)] p-2.5">
                  <div className="text-[10px] uppercase tracking-wider text-[var(--fs-text-3)]">
                    ±3σ Envelope Spread
                  </div>
                  <div className="mt-0.5 text-xs font-bold font-mono tabular-nums text-[var(--fs-text-1)]">
                    {mcResult.metricUnit === 'Hz'
                      ? `${formatFreq(mcResult.threeSigmaLow)} .. ${formatFreq(mcResult.threeSigmaHigh)}`
                      : `${mcResult.threeSigmaLow}V .. ${mcResult.threeSigmaHigh}V`}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 xl:grid-cols-2 gap-3 flex-1 min-h-[340px]">
                <div className="rounded-xl border border-[var(--fs-border-strong)] bg-[#070c15] p-3 flex flex-col">
                  <div className="flex items-center justify-between gap-2 pb-1.5">
                    <span className="text-[11px] font-bold text-slate-300 font-mono">
                      Monte Carlo Min/Max &amp; ±1σ Dispersion Fan
                    </span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        data-testid="mc-envelope-export-svg-btn"
                        onClick={() => {
                          if (mcEnvelopeSvgRef.current) {
                            exportDomSvgElement(
                              mcEnvelopeSvgRef.current,
                              `${cleanBoardName}_montecarlo_envelope.svg`,
                              'svg'
                            );
                            onStatus?.('Exported Monte Carlo dispersion fan (.svg)');
                          }
                        }}
                        className="px-2 py-0.5 rounded border border-slate-700 bg-slate-800/80 hover:bg-slate-700 text-[10px] font-semibold text-sky-300 cursor-pointer"
                      >
                        SVG
                      </button>
                      <button
                        type="button"
                        data-testid="mc-envelope-export-png-btn"
                        onClick={() => {
                          if (mcEnvelopeSvgRef.current) {
                            exportDomSvgElement(
                              mcEnvelopeSvgRef.current,
                              `${cleanBoardName}_montecarlo_envelope.png`,
                              'png'
                            );
                            onStatus?.('Exported Monte Carlo dispersion fan (.png)');
                          }
                        }}
                        className="px-2 py-0.5 rounded border border-slate-700 bg-slate-800/80 hover:bg-slate-700 text-[10px] font-semibold text-emerald-300 cursor-pointer"
                      >
                        PNG
                      </button>
                    </div>
                  </div>
                  <MonteCarloEnvelopeSvg svgRef={mcEnvelopeSvgRef} result={mcResult} />
                </div>
                <div className="rounded-xl border border-[var(--fs-border-strong)] bg-[#070c15] p-3 flex flex-col">
                  <div className="flex items-center justify-between gap-2 pb-1.5">
                    <span className="text-[11px] font-bold text-slate-300 font-mono">
                      Statistical Yield Histogram &amp; LSL/USL Spec Limits
                    </span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        data-testid="mc-histogram-export-svg-btn"
                        onClick={() => {
                          if (mcHistogramSvgRef.current) {
                            exportDomSvgElement(
                              mcHistogramSvgRef.current,
                              `${cleanBoardName}_montecarlo_histogram.svg`,
                              'svg'
                            );
                            onStatus?.('Exported Monte Carlo yield histogram (.svg)');
                          }
                        }}
                        className="px-2 py-0.5 rounded border border-slate-700 bg-slate-800/80 hover:bg-slate-700 text-[10px] font-semibold text-sky-300 cursor-pointer"
                      >
                        SVG
                      </button>
                      <button
                        type="button"
                        data-testid="mc-histogram-export-png-btn"
                        onClick={() => {
                          if (mcHistogramSvgRef.current) {
                            exportDomSvgElement(
                              mcHistogramSvgRef.current,
                              `${cleanBoardName}_montecarlo_histogram.png`,
                              'png'
                            );
                            onStatus?.('Exported Monte Carlo yield histogram (.png)');
                          }
                        }}
                        className="px-2 py-0.5 rounded border border-slate-700 bg-slate-800/80 hover:bg-slate-700 text-[10px] font-semibold text-emerald-300 cursor-pointer"
                      >
                        PNG
                      </button>
                    </div>
                  </div>
                  <MonteCarloHistogramSvg svgRef={mcHistogramSvgRef} result={mcResult} />
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ===================================================================== */}
        {/* TAB 3: ULTIBOARD 2-LAYER PCB LAYOUT, DRC & GERBER RS-274X EXPORT      */}
        {/* ===================================================================== */}
        {activeTab === 'pcb' && (
          <div
            data-testid="workbench-panel-pcb"
            className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden"
          >
            {/* Left PCB Design Rules, Layer Toggles & Gerber CAM Bundle */}
            <div className="w-full lg:w-80 shrink-0 border-b lg:border-b-0 lg:border-r border-[var(--fs-border)] bg-[var(--fs-surface-alt)] p-3.5 overflow-y-auto space-y-3 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-bold text-[var(--fs-text-1)] flex items-center gap-1.5">
                  <Layers className="w-3.5 h-3.5 text-emerald-500" />
                  <span>Ultiboard 2-Layer PCB Rules</span>
                </span>
                <span className="font-mono text-[10px] text-[var(--fs-text-2)]">IPC-2221</span>
              </div>

              {/* Filter non-electrical hydraulic/pneumatic cylinders & valves from PCB */}
              <div>
                <label className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded border border-[var(--fs-border)] bg-[var(--fs-surface)] cursor-pointer">
                  <span className="text-[11px] font-medium text-[var(--fs-text-2)]">
                    Exclude Fluid Cylinders/Valves
                  </span>
                  <input
                    type="checkbox"
                    data-testid="pcb-exclude-fluid-toggle"
                    checked={Boolean(pcbConfig.excludeFluidComponents)}
                    onChange={(e) => {
                      setImportedKiCadPcbLayout(null);
                      setPcbConfig((prev) => ({
                        ...prev,
                        excludeFluidComponents: e.target.checked,
                      }));
                    }}
                    className="accent-emerald-500 cursor-pointer"
                  />
                </label>
                {pcbLayout.filteredFluidCount ? (
                  <div className="text-[10px] text-[var(--fs-text-3)] font-mono mt-1 px-1">
                    Filtered {pcbLayout.filteredFluidCount} non-electrical fluid part(s) from PCB
                  </div>
                ) : null}
              </div>

              <details className="pt-2 border-t border-[var(--fs-border)]">
                <summary className="text-[11px] font-semibold text-[var(--fs-text-2)] hover:text-[var(--fs-text-1)] cursor-pointer select-none flex items-center justify-between">
                  <span>Board Size &amp; Trace Rules</span>
                  <span className="text-[10px] font-mono text-[var(--fs-text-4)]">
                    {pcbConfig.widthMm}×{pcbConfig.heightMm}mm
                  </span>
                </summary>
                <div className="mt-2 space-y-2">
                  <div className="grid grid-cols-2 gap-2">
                    <label className="block space-y-1">
                      <span className="text-[11px] text-[var(--fs-text-2)]">Board Width (mm)</span>
                      <input
                        data-testid="pcb-board-width-input"
                        type="number"
                        min={60}
                        max={250}
                        value={pcbConfig.widthMm}
                        onChange={(e) => {
                          setImportedKiCadPcbLayout(null);
                          setPcbConfig((prev) => ({
                            ...prev,
                            widthMm: Math.max(60, Math.min(250, Number(e.target.value) || 120)),
                          }));
                        }}
                        className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1 font-mono text-xs"
                      />
                    </label>
                    <label className="block space-y-1">
                      <span className="text-[11px] text-[var(--fs-text-2)]">Board Height (mm)</span>
                      <input
                        data-testid="pcb-board-height-input"
                        type="number"
                        min={45}
                        max={200}
                        value={pcbConfig.heightMm}
                        onChange={(e) => {
                          setImportedKiCadPcbLayout(null);
                          setPcbConfig((prev) => ({
                            ...prev,
                            heightMm: Math.max(45, Math.min(200, Number(e.target.value) || 85)),
                          }));
                        }}
                        className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1 font-mono text-xs"
                      />
                    </label>
                    <label className="block space-y-1">
                      <span className="text-[11px] text-[var(--fs-text-2)]">Signal Trace (mm)</span>
                      <input
                        data-testid="pcb-signal-width-input"
                        type="number"
                        step={0.05}
                        min={0.15}
                        max={1.5}
                        value={pcbConfig.signalTraceWidthMm}
                        onChange={(e) => {
                          setImportedKiCadPcbLayout(null);
                          setPcbConfig((prev) => ({
                            ...prev,
                            signalTraceWidthMm: Math.max(0.15, Number(e.target.value) || 0.35),
                          }));
                        }}
                        className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1 font-mono text-xs"
                      />
                    </label>
                    <label className="block space-y-1">
                      <span className="text-[11px] text-[var(--fs-text-2)]">Power Trace (mm)</span>
                      <input
                        data-testid="pcb-power-width-input"
                        type="number"
                        step={0.05}
                        min={0.25}
                        max={2.5}
                        value={pcbConfig.powerTraceWidthMm}
                        onChange={(e) => {
                          setImportedKiCadPcbLayout(null);
                          setPcbConfig((prev) => ({
                            ...prev,
                            powerTraceWidthMm: Math.max(0.25, Number(e.target.value) || 0.65),
                          }));
                        }}
                        className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1 font-mono text-xs"
                      />
                    </label>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <label className="block space-y-1">
                      <span className="text-[11px] text-[var(--fs-text-2)]">Auto-Router Knee</span>
                      <select
                        data-testid="pcb-routing-mode-select"
                        value={pcbConfig.routingAngleMode}
                        onChange={(e) => {
                          setImportedKiCadPcbLayout(null);
                          setPcbConfig((prev) => ({
                            ...prev,
                            routingAngleMode: e.target.value as '45deg' | 'orthogonal',
                          }));
                        }}
                        className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1 text-xs"
                      >
                        <option value="45deg">45° Chamfered</option>
                        <option value="orthogonal">90° Manhattan</option>
                      </select>
                    </label>
                    <label className="block space-y-1">
                      <span className="text-[11px] text-[var(--fs-text-2)]">Passive Footprints</span>
                      <button
                        type="button"
                        data-testid="pcb-smd-toggle"
                        onClick={() => {
                          setImportedKiCadPcbLayout(null);
                          setPcbConfig((prev) => ({
                            ...prev,
                            preferSmdPassives: !prev.preferSmdPassives,
                          }));
                        }}
                        className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1 font-semibold text-xs cursor-pointer"
                      >
                        {pcbConfig.preferSmdPassives ? 'SMD-0805 / SOIC' : 'THT Axial / DIP'}
                      </button>
                    </label>
                  </div>
                </div>
              </details>

              {/* Layer Visibility Stackup */}
              <div className="pt-2 border-t border-[var(--fs-border)] space-y-1.5">
                <div className="text-[11px] font-bold uppercase tracking-wider text-[var(--fs-text-3)]">
                  Layer Stackup Visibility
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    data-testid="pcb-layer-fcu-btn"
                    onClick={() => setShowTopCopper((v) => !v)}
                    className={`flex items-center justify-between px-2 py-1.5 rounded border text-[11px] cursor-pointer ${
                      showTopCopper
                        ? 'bg-red-500/15 border-red-500/40 text-[var(--fs-text-1)] font-semibold'
                        : 'bg-[var(--fs-surface)] border-[var(--fs-border)] text-[var(--fs-text-3)]'
                    }`}
                  >
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-xs bg-red-500" />
                      <span>F.Cu ({fCuTraceCount})</span>
                    </span>
                    {showTopCopper ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
                  </button>

                  <button
                    type="button"
                    data-testid="pcb-layer-bcu-btn"
                    onClick={() => setShowBottomCopper((v) => !v)}
                    className={`flex items-center justify-between px-2 py-1.5 rounded border text-[11px] cursor-pointer ${
                      showBottomCopper
                        ? 'bg-sky-500/15 border-sky-500/40 text-[var(--fs-text-1)] font-semibold'
                        : 'bg-[var(--fs-surface)] border-[var(--fs-border)] text-[var(--fs-text-3)]'
                    }`}
                  >
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-xs bg-sky-500" />
                      <span>B.Cu ({bCuTraceCount})</span>
                    </span>
                    {showBottomCopper ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
                  </button>

                  <button
                    type="button"
                    data-testid="pcb-layer-silk-btn"
                    onClick={() => setShowSilkscreen((v) => !v)}
                    className={`flex items-center justify-between px-2 py-1.5 rounded border text-[11px] cursor-pointer ${
                      showSilkscreen
                        ? 'bg-amber-500/15 border-amber-500/40 text-[var(--fs-text-1)] font-semibold'
                        : 'bg-[var(--fs-surface)] border-[var(--fs-border)] text-[var(--fs-text-3)]'
                    }`}
                  >
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-xs bg-amber-400" />
                      <span>F.SilkS ({pcbLayout.footprints.length})</span>
                    </span>
                    {showSilkscreen ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
                  </button>

                  <button
                    type="button"
                    data-testid="pcb-layer-vias-btn"
                    onClick={() => setShowVias((v) => !v)}
                    className={`flex items-center justify-between px-2 py-1.5 rounded border text-[11px] cursor-pointer ${
                      showVias
                        ? 'bg-emerald-500/15 border-emerald-500/40 text-[var(--fs-text-1)] font-semibold'
                        : 'bg-[var(--fs-surface)] border-[var(--fs-border)] text-[var(--fs-text-3)]'
                    }`}
                  >
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-full bg-emerald-400" />
                      <span>Vias ({pcbLayout.vias.length})</span>
                    </span>
                    {showVias ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
                  </button>
                </div>
              </div>

              {/* DRC Status Card */}
              <div className="pt-2 border-t border-[var(--fs-border)] space-y-1.5">
                <div className="text-[11px] font-bold uppercase tracking-wider text-[var(--fs-text-3)]">
                  Design Rule Check (DRC)
                </div>
                <div
                  data-testid="pcb-drc-status-card"
                  className={`rounded-lg border p-2.5 space-y-1.5 ${
                    pcbLayout.drc.passed
                      ? 'bg-[var(--fs-ok-soft)] border-[var(--fs-ok-border)]'
                      : 'bg-[var(--fs-warn-soft)] border-[var(--fs-warn-border)]'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="inline-flex items-center gap-1.5 font-bold text-xs">
                      {pcbLayout.drc.passed ? (
                        <CheckCircle2 className="w-4 h-4 text-[var(--fs-ok-text)]" />
                      ) : (
                        <AlertTriangle className="w-4 h-4 text-[var(--fs-warn-text)]" />
                      )}
                      <span
                        className={
                          pcbLayout.drc.passed
                            ? 'text-[var(--fs-ok-text)]'
                            : 'text-[var(--fs-warn-text)]'
                        }
                      >
                        {pcbLayout.drc.passed
                          ? '● DRC Passed (0 Errors)'
                          : `▲ ${pcbLayout.drc.errorCount} DRC Error(s)`}
                      </span>
                    </span>
                    <span className="font-mono text-[11px] font-bold text-[var(--fs-text-1)]">
                      {pcbLayout.drc.routedCompletionPct}% Routed
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-1 text-[10px] font-mono text-[var(--fs-text-2)]">
                    <div>
                      Nets: {pcbLayout.drc.routedNetCount}/{pcbLayout.drc.totalNetCount}
                    </div>
                    <div>Copper: {pcbLayout.drc.totalTraceLengthMm} mm</div>
                    <div>Footprints: {pcbLayout.footprints.length}</div>
                    <div>Plated Vias: {pcbLayout.drc.viaCount}</div>
                  </div>
                  {pcbLayout.drc.violations.length > 0 && (
                    <div
                      data-testid="pcb-drc-violations-list"
                      className="pt-1.5 mt-1 border-t border-[var(--fs-border)] space-y-1 max-h-28 overflow-y-auto"
                    >
                      {pcbLayout.drc.violations.map((v) => (
                        <div
                          key={v.id}
                          className={`text-[10px] font-mono leading-snug flex items-start gap-1 ${
                            v.severity === 'error'
                              ? 'text-[var(--fs-err-text)]'
                              : 'text-[var(--fs-warn-text)]'
                          }`}
                        >
                          <span className="font-bold shrink-0">[{v.ruleCode}]</span>
                          <span>
                            {v.message} ({v.xMm.toFixed(1)}, {v.yMm.toFixed(1)} mm)
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {/* Electrical Rule Check — intentionally distinct from geometric DRC */}
              <div className="pt-2 border-t border-[var(--fs-border)] space-y-1.5">
                <div className="text-[11px] font-bold uppercase tracking-wider text-[var(--fs-text-3)]">
                  Electrical Rule Check (KiCad ERC)
                </div>
                <div
                  data-testid="pcb-erc-status-card"
                  className={`rounded-lg border p-2.5 space-y-1.5 ${
                    kicadErcReport.passed
                      ? 'bg-[var(--fs-ok-soft)] border-[var(--fs-ok-border)]'
                      : 'bg-[var(--fs-warn-soft)] border-[var(--fs-warn-border)]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 font-bold text-xs">
                      {kicadErcReport.passed ? (
                        <CheckCircle2 className="w-4 h-4 text-[var(--fs-ok-text)]" />
                      ) : (
                        <AlertTriangle className="w-4 h-4 text-[var(--fs-warn-text)]" />
                      )}
                      <span className={kicadErcReport.passed ? 'text-[var(--fs-ok-text)]' : 'text-[var(--fs-warn-text)]'}>
                        {kicadErcReport.passed ? 'ERC Passed' : 'ERC Findings'}
                      </span>
                    </span>
                    <span className="font-mono text-[10px] text-[var(--fs-text-2)]">
                      {kicadErcReport.errorCount}E / {kicadErcReport.warningCount}W
                    </span>
                  </div>
                  <div className="text-[10px] text-[var(--fs-text-2)]">
                    Power-driver, output contention and pin-type checks on the active schematic.
                  </div>
                  {kicadErcReport.violations.length > 0 ? (
                    <div
                      data-testid="pcb-erc-violations-list"
                      className="pt-1.5 mt-1 border-t border-[var(--fs-border)] space-y-1 max-h-32 overflow-y-auto"
                    >
                      {kicadErcReport.violations.map((v) => (
                        <div
                          key={v.id}
                          className={`text-[10px] leading-snug space-y-0.5 ${
                            v.severity === 'error'
                              ? 'text-[var(--fs-err-text)]'
                              : 'text-[var(--fs-warn-text)]'
                          }`}
                        >
                          <div className="font-mono font-bold">
                            [{v.code}] <span className="font-normal">Net: {v.netName}</span>
                          </div>
                          <div>{v.message}</div>
                          <div className="text-[var(--fs-text-3)]">
                            Affected: {v.affectedRefs.join(', ')}
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="text-[10px] text-[var(--fs-text-3)]">No KiCad ERC violations detected.</div>
                  )}
                </div>
              </div>

              {/* RS-274X Gerber & KiCad PCB Actions */}
              <div className="pt-2 border-t border-[var(--fs-border)] space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--fs-text-3)]">
                    PCB Artwork &amp; Gerber CAM
                  </span>
                  <span className="font-mono text-[10px] text-[var(--fs-ok-text)]">7 Files</span>
                </div>

                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    data-testid="pcb-export-svg-btn"
                    onClick={() => {
                      if (pcbSvgRef.current) {
                        exportDomSvgElement(pcbSvgRef.current, `${cleanBoardName}_pcb.svg`, 'svg');
                        onStatus?.('Exported 2-Layer PCB layout vector artwork (.svg)');
                      }
                    }}
                    className="inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-md border border-[var(--fs-border-strong)] bg-[var(--fs-surface)] hover:bg-[var(--fs-elevated)] font-semibold cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5 text-sky-500" />
                    <span>PCB SVG</span>
                  </button>
                  <button
                    type="button"
                    data-testid="pcb-export-png-btn"
                    onClick={() => {
                      if (pcbSvgRef.current) {
                        exportDomSvgElement(pcbSvgRef.current, `${cleanBoardName}_pcb.png`, 'png');
                        onStatus?.('Exported 2-Layer PCB layout high-DPI image (.png)');
                      }
                    }}
                    className="inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-md border border-[var(--fs-border-strong)] bg-[var(--fs-surface)] hover:bg-[var(--fs-elevated)] font-semibold cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5 text-emerald-500" />
                    <span>PCB PNG</span>
                  </button>
                </div>

                {/* Native KiCad .kicad_pcb Import & Export Row */}
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    data-testid="pcb-import-kicad-btn"
                    onClick={() => ecadFileInputRef.current?.click()}
                    className="inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded-md border border-[var(--fs-ok-border)] bg-[var(--fs-ok-soft)] text-[var(--fs-ok-text)] hover:opacity-90 font-semibold cursor-pointer"
                    title="Import KiCad 8/9 PCB (.kicad_pcb) or Schematic (.kicad_sch)"
                  >
                    <FolderOpen className="w-3.5 h-3.5" />
                    <span>Import KiCad PCB</span>
                  </button>
                  <button
                    type="button"
                    data-testid="pcb-export-kicad-pcb-btn"
                    onClick={() => {
                      const exported = exportPcbLayoutToKiCadPcb(pcbLayout);
                      downloadTextFile(exported.filename, exported.content);
                      onStatus?.(`Exported KiCad 8/9 PCB board file (${exported.filename})`);
                    }}
                    className="inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded-md border border-[var(--fs-accent-border)] bg-[var(--fs-accent-soft)] text-[var(--fs-accent-text)] hover:opacity-90 font-semibold cursor-pointer"
                    title="Export 2-layer PCB layout to native KiCad 8/9 (.kicad_pcb)"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>KiCad .kicad_pcb</span>
                  </button>
                </div>

                {gerberExportError && (
                  <div role="alert" data-testid="pcb-gerber-export-blocked" className="rounded border border-amber-500/40 bg-amber-500/5 px-2.5 py-2 text-[11px] text-amber-200">
                    {gerberExportError}
                  </div>
                )}
                <div className="space-y-1 max-h-36 overflow-y-auto pr-0.5">
                  {gerberFiles.map((g, idx) => (
                    <div
                      key={g.filename}
                      onClick={() => {
                        setSelectedGerberIdx(idx);
                        setPcbSubMode('gerber');
                      }}
                      className={`flex items-center justify-between px-2 py-1 rounded border text-[11px] cursor-pointer ${
                        idx === selectedGerberIdx && pcbSubMode === 'gerber'
                          ? 'bg-[var(--fs-elevated)] border-[var(--fs-border-strong)] font-semibold'
                          : 'bg-[var(--fs-surface)] border-[var(--fs-border)] hover:bg-[var(--fs-elevated)]'
                      }`}
                    >
                      <div className="truncate">
                        <div className="font-mono text-[10.5px] truncate">{g.filename}</div>
                        <div className="text-[9.5px] text-[var(--fs-text-3)]">{g.layerLabel}</div>
                      </div>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          downloadTextFile(g.filename, g.content);
                          onStatus?.(`Downloaded ${g.filename}`);
                        }}
                        className="p-1 rounded hover:bg-emerald-500/20 text-[var(--fs-ok-text)] shrink-0 cursor-pointer"
                        title={`Download ${g.filename}`}
                      >
                        <Download className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>

                <button
                  type="button"
                  data-testid="pcb-export-all-gerbers-btn"
                  disabled={gerberFiles.length === 0}
                  onClick={() => {
                    if (gerberFiles.length === 0) return;
                    const combinedManifest = gerberFiles
                      .map(
                        (g) =>
                          `====================================================================\nFILE: ${g.filename} (${g.format} — ${g.layerLabel})\n====================================================================\n${g.content}\n`
                      )
                      .join('\n');
                    downloadTextFile(
                      `${cleanBoardName}_Gerber_CAM_Bundle.txt`,
                      combinedManifest
                    );
                    onStatus?.(
                      `Exported complete 9-file RS-274X Gerber + separated PTH/NPTH Excellon Drill CAM package`
                    );
                  }}
                  className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-md bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-xs shadow-xs cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Export Complete Gerber CAM Bundle</span>
                </button>
              </div>
            </div>

            {/* Right Interactive 2-Layer PCB Layout Canvas + Inspector + Gerber Viewer */}
            <div className="flex-1 min-w-0 min-h-0 flex flex-col p-4 gap-3 overflow-y-auto">
              {/* Top Interactive PCB Viewport Toolbar */}
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--fs-border)] bg-[var(--fs-surface-alt)] px-3 py-2 shrink-0">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setPcbSubMode('artwork')}
                    className={`px-2.5 py-1 rounded text-xs font-semibold cursor-pointer ${
                      pcbSubMode === 'artwork'
                        ? 'bg-emerald-600 text-white'
                        : 'text-[var(--fs-text-2)] hover:bg-[var(--fs-elevated)]'
                    }`}
                  >
                    2D Board Artwork ({pcbLayout.footprints.length} Footprints)
                  </button>
                  <button
                    type="button"
                    onClick={() => setPcbSubMode('inspector')}
                    className={`px-2.5 py-1 rounded text-xs font-semibold cursor-pointer ${
                      pcbSubMode === 'inspector'
                        ? 'bg-emerald-600 text-white'
                        : 'text-[var(--fs-text-2)] hover:bg-[var(--fs-elevated)]'
                    }`}
                  >
                    BOM &amp; Net Inspector ({pcbLayout.nets.length} Nets)
                  </button>
                  <button
                    type="button"
                    onClick={() => setPcbSubMode('gerber')}
                    className={`px-2.5 py-1 rounded text-xs font-semibold cursor-pointer ${
                      pcbSubMode === 'gerber'
                        ? 'bg-emerald-600 text-white'
                        : 'text-[var(--fs-text-2)] hover:bg-[var(--fs-elevated)]'
                    }`}
                  >
                    Gerber RS-274X Preview
                  </button>
                </div>

                <div className="flex items-center gap-2">
                  {/* Live Millimeter Cursor HUD */}
                  <div className="px-2 py-1 rounded border border-[var(--fs-border)] bg-[var(--fs-surface)] font-mono text-[11px] tabular-nums text-[var(--fs-text-2)]">
                    {pcbHoverCoord
                      ? `X: ${pcbHoverCoord.xMm.toFixed(2)} mm · Y: ${pcbHoverCoord.yMm.toFixed(2)} mm`
                      : `Board: ${pcbLayout.config.widthMm} × ${pcbLayout.config.heightMm} mm`}
                  </div>

                  {/* Zoom Controls */}
                  <div className="inline-flex items-center rounded border border-[var(--fs-border)] bg-[var(--fs-surface)]">
                    <button
                      type="button"
                      onClick={() => setPcbZoom((z) => Math.max(0.7, Number((z - 0.15).toFixed(2))))}
                      className="p-1 hover:bg-[var(--fs-elevated)] text-[var(--fs-text-2)] cursor-pointer"
                      title="Zoom Out PCB"
                    >
                      <ZoomOut className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setPcbZoom(1)}
                      className="px-2 py-0.5 font-mono text-[11px] font-semibold text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated)] cursor-pointer"
                      title="Reset Zoom to 100%"
                    >
                      {Math.round(pcbZoom * 100)}%
                    </button>
                    <button
                      type="button"
                      onClick={() => setPcbZoom((z) => Math.min(2.2, Number((z + 0.15).toFixed(2))))}
                      className="p-1 hover:bg-[var(--fs-elevated)] text-[var(--fs-text-2)] cursor-pointer"
                      title="Zoom In PCB"
                    >
                      <ZoomIn className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <button
                    type="button"
                    data-testid="pcb-layer-grid-btn"
                    onClick={() => setShowGrid((v) => !v)}
                    className={`px-2 py-1 rounded border text-[11px] font-mono cursor-pointer ${
                      showGrid
                        ? 'bg-[var(--fs-accent-soft)] border-[var(--fs-accent-border)] text-[var(--fs-accent-text)] font-semibold'
                        : 'bg-[var(--fs-surface)] border-[var(--fs-border)] text-[var(--fs-text-3)]'
                    }`}
                  >
                    2.54mm Grid: {showGrid ? 'ON' : 'OFF'}
                  </button>
                </div>
              </div>

              {/* Net Highlight Filter Strip */}
              {pcbLayout.nets.length > 0 && (
                <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 shrink-0">
                  <span className="text-[10.5px] font-bold uppercase tracking-wider text-[var(--fs-text-3)] shrink-0">
                    Highlight Net:
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedNetName(null);
                      setSelectedFootprintId(null);
                    }}
                    className={`px-2 py-0.5 rounded text-[11px] font-mono border cursor-pointer shrink-0 ${
                      selectedNetName === null && selectedFootprintId === null
                        ? 'bg-[var(--fs-accent)] text-white border-[var(--fs-accent)] font-semibold'
                        : 'bg-[var(--fs-surface-alt)] border-[var(--fs-border)] text-[var(--fs-text-2)] hover:bg-[var(--fs-elevated)]'
                    }`}
                  >
                    All Nets ({pcbLayout.nets.length})
                  </button>
                  {pcbLayout.nets.map((net) => (
                    <button
                      key={net.netName}
                      type="button"
                      onClick={() =>
                        setSelectedNetName((prev) => (prev === net.netName ? null : net.netName))
                      }
                      className={`px-2 py-0.5 rounded text-[11px] font-mono border cursor-pointer shrink-0 ${
                        selectedNetName === net.netName
                          ? 'bg-emerald-600 text-white border-emerald-600 font-semibold'
                          : net.isPowerOrGround
                            ? 'bg-[var(--fs-warn-soft)] border-[var(--fs-warn-border)] text-[var(--fs-warn-text)]'
                            : 'bg-[var(--fs-surface-alt)] border-[var(--fs-border)] text-[var(--fs-text-2)] hover:bg-[var(--fs-elevated)]'
                      }`}
                    >
                      {net.netName} ({net.padIds.length}p)
                    </button>
                  ))}
                </div>
              )}

              <div className="flex flex-wrap items-center gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/5 px-3 py-2 text-xs">
                <span className="font-semibold text-emerald-300">Manual trace placement</span>
                <span className="text-[var(--fs-text-2)]">{pcbRouteMessage}</span>
                {routingStartPadId && <button type="button" onClick={() => { setRoutingStartPadId(null); setPcbRouteMessage('Route start cleared.'); }} className="rounded border border-[var(--fs-border)] px-2 py-1">Cancel</button>}
              </div>
              {selectedTrace && (
                <div className="flex flex-wrap items-center gap-2 rounded-lg border border-sky-500/40 bg-sky-500/5 px-3 py-2 text-xs">
                  <span className="font-mono font-semibold text-sky-300">
                    Editing {selectedTrace.id} · {selectedTrace.netName} · {selectedTrace.layer}
                  </span>
                  <span className="text-[var(--fs-text-3)]">
                    Waypoint {Math.min(selectedTraceVertexIndex + 1, selectedTrace.points.length)} / {selectedTrace.points.length}
                  </span>
                  <button type="button" disabled={selectedTrace.points.length < 3 || selectedTraceVertexIndex <= 1} onClick={() => setSelectedTraceVertexIndex((i) => Math.max(1, i - 1))} className="rounded border border-[var(--fs-border)] px-2 py-1 disabled:opacity-40">Prev</button>
                  <button type="button" disabled={selectedTrace.points.length < 3 || selectedTraceVertexIndex >= selectedTrace.points.length - 2} onClick={() => setSelectedTraceVertexIndex((i) => Math.min(selectedTrace.points.length - 2, i + 1))} className="rounded border border-[var(--fs-border)] px-2 py-1 disabled:opacity-40">Next</button>
                  <span className="text-[var(--fs-text-3)]">Nudge waypoint:</span>
                  {([
                    ['←', -pcbLayout.config.gridPitchMm, 0],
                    ['→', pcbLayout.config.gridPitchMm, 0],
                    ['↑', 0, -pcbLayout.config.gridPitchMm],
                    ['↓', 0, pcbLayout.config.gridPitchMm],
                  ] as const).map(([label, dx, dy]) => (
                    <button key={label} type="button" disabled={selectedTrace.points.length < 3} onClick={() => moveSelectedTraceVertex(dx, dy)} className="rounded border border-[var(--fs-border)] px-2 py-1 disabled:opacity-40">{label}</button>
                  ))}
                  <button type="button" onClick={resetSelectedTrace} className="rounded border border-[var(--fs-warn-border)] px-2 py-1 text-[var(--fs-warn-text)]">{selectedTrace.id.startsWith('manual_trk_') ? 'Delete manual route' : 'Reset route'}</button>
                  {!importedKiCadPcbLayout && (
                    <button type="button" onClick={() => { setPcbTraceEdits({}); setSelectedTraceId(null); setPcbRerouteNonce((value) => value + 1); }} className="rounded border border-sky-500/50 px-2 py-1 text-sky-300">Rebuild autoroutes</button>
                  )}
                  <span className={pcbLayout.drc.passed ? 'text-[var(--fs-ok-text)]' : 'text-[var(--fs-warn-text)]'}>
                    DRC: {pcbLayout.drc.errorCount} errors · {pcbLayout.drc.warningCount} warnings
                  </span>
                </div>
              )}

              {/* Primary 2-Layer PCB SVG Viewport (Always rendered so pcbSvgRef & data-testid="ultiboard-pcb-svg-canvas" are present) */}
              <div
                className={`flex-1 min-h-[360px] rounded-xl border border-[var(--fs-border-strong)] bg-[#050d09] p-3 flex flex-col overflow-auto ${
                  pcbSubMode !== 'artwork' ? 'max-h-[260px]' : ''
                }`}
              >
                <div
                  className="flex-1 min-h-[300px] flex items-center justify-center"
                  style={{
                    transform: `scale(${pcbZoom})`,
                    transformOrigin: 'center center',
                    transition: 'transform 120ms ease-out',
                  }}
                >
                  <UltiboardPcbSvgCanvas
                    svgRef={pcbSvgRef}
                    layout={pcbLayout}
                    showTopCopper={showTopCopper}
                    showBottomCopper={showBottomCopper}
                    showSilkscreen={showSilkscreen}
                    showVias={showVias}
                    showGrid={showGrid}
                    selectedFootprintId={selectedFootprintId}
                    selectedNetName={selectedNetName}
                    selectedTraceId={selectedTraceId}
                    routingStartPadId={routingStartPadId}
                    onSelectPad={handleManualRoutePad}
                    onSelectTrace={(traceId) => {
                      const trace = pcbLayout.traces.find((item) => item.id === traceId);
                      setSelectedTraceId((current) => current === traceId ? null : traceId);
                      setSelectedTraceVertexIndex(trace ? Math.min(1, trace.points.length - 2) : 1);
                    }}
                    onMoveTraceVertex={handleTraceVertexDrag}
                    onSelectFootprint={(compId) =>
                      setSelectedFootprintId((prev) => (prev === compId ? null : compId))
                    }
                    onHoverMm={setPcbHoverCoord}
                  />
                </div>
              </div>

              {/* Selected Footprint Pinout & Net HUD */}
              {selectedFootprint && (
                <div className="rounded-lg border border-[var(--fs-accent-border)] bg-[var(--fs-accent-soft)] p-2.5 text-xs flex flex-wrap items-center justify-between gap-2 shrink-0">
                  <div className="space-y-0.5">
                    <div className="font-bold text-[var(--fs-text-1)] font-mono">
                      Selected Footprint: {selectedFootprint.designator} ({selectedFootprint.compName}) · Package:{' '}
                      <span className="text-[var(--fs-accent-text)]">{selectedFootprint.packageStyle}</span> · Centroid: (
                      {selectedFootprint.xMm.toFixed(2)}, {selectedFootprint.yMm.toFixed(2)} mm)
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 pt-1">
                      {selectedFootprint.pads.map((pad) => (
                        <span
                          key={pad.id}
                          onClick={() => pad.netName && setSelectedNetName(pad.netName)}
                          className="px-2 py-0.5 rounded border border-[var(--fs-border-strong)] bg-[var(--fs-surface)] font-mono text-[10.5px] text-[var(--fs-text-1)] cursor-pointer"
                        >
                          Pin {pad.pinNumber} ({pad.portLabel}) →{' '}
                          <strong className="text-[var(--fs-ok-text)]">
                            {pad.netName ?? 'NC'}
                          </strong>
                        </span>
                      ))}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedFootprintId(null)}
                    className="px-2 py-1 rounded border border-[var(--fs-border-strong)] bg-[var(--fs-surface)] text-[11px] font-semibold cursor-pointer"
                  >
                    Clear Selection
                  </button>
                </div>
              )}

              {/* Sub-Mode 2: BOM & Centroid Placement + Net Inspector Table */}
              {pcbSubMode === 'inspector' && (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 shrink-0">
                  <div className="rounded-lg border border-[var(--fs-border)] bg-[var(--fs-surface-alt)] p-3 space-y-2">
                    <div className="text-xs font-bold text-[var(--fs-text-1)]">
                      IPC Footprint Placement &amp; Centroid Table ({pcbLayout.footprints.length} Parts)
                    </div>
                    <div className="max-h-52 overflow-y-auto">
                      <table className="w-full text-left border-collapse font-mono text-[11px]">
                        <thead>
                          <tr className="border-b border-[var(--fs-border)] text-[var(--fs-text-3)]">
                            <th className="py-1 pr-2">Ref</th>
                            <th className="py-1 pr-2">Component</th>
                            <th className="py-1 pr-2">Package</th>
                            <th className="py-1 pr-2">X (mm)</th>
                            <th className="py-1 pr-2">Y (mm)</th>
                            <th className="py-1">Pins</th>
                          </tr>
                        </thead>
                        <tbody>
                          {pcbLayout.footprints.map((fp) => (
                            <tr
                              key={fp.compId}
                              onClick={() =>
                                setSelectedFootprintId((prev) =>
                                  prev === fp.compId ? null : fp.compId
                                )
                              }
                              className={`border-b border-[var(--fs-border)]/60 cursor-pointer ${
                                selectedFootprintId === fp.compId
                                  ? 'bg-[var(--fs-accent-soft)] font-semibold'
                                  : 'hover:bg-[var(--fs-elevated)]'
                              }`}
                            >
                              <td className="py-1 pr-2 font-bold text-[var(--fs-accent-text)]">
                                {fp.designator}
                              </td>
                              <td className="py-1 pr-2 truncate max-w-[140px]">{fp.compName}</td>
                              <td className="py-1 pr-2">{fp.packageStyle}</td>
                              <td className="py-1 pr-2 tabular-nums">{fp.xMm.toFixed(2)}</td>
                              <td className="py-1 pr-2 tabular-nums">{fp.yMm.toFixed(2)}</td>
                              <td className="py-1 tabular-nums">{fp.pads.length}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  <div className="rounded-lg border border-[var(--fs-border)] bg-[var(--fs-surface-alt)] p-3 space-y-2">
                    <div className="text-xs font-bold text-[var(--fs-text-1)]">
                      Routed Copper Net Topology ({pcbLayout.nets.length} Nets)
                    </div>
                    <div className="max-h-52 overflow-y-auto space-y-1.5">
                      {pcbLayout.nets.map((net) => {
                        const netTraces = pcbLayout.traces.filter((t) => t.netName === net.netName);
                        return (
                          <div
                            key={net.netName}
                            onClick={() =>
                              setSelectedNetName((prev) =>
                                prev === net.netName ? null : net.netName
                              )
                            }
                            className={`p-2 rounded border font-mono text-[11px] cursor-pointer ${
                              selectedNetName === net.netName
                                ? 'bg-[var(--fs-ok-soft)] border-[var(--fs-ok-border)]'
                                : 'bg-[var(--fs-surface)] border-[var(--fs-border)] hover:bg-[var(--fs-elevated)]'
                            }`}
                          >
                            <div className="flex items-center justify-between">
                              <span className="font-bold text-[var(--fs-text-1)]">
                                {net.netName}{' '}
                                {net.isPowerOrGround && (
                                  <span className="text-[10px] text-[var(--fs-warn-text)]">
                                    [PWR/GND]
                                  </span>
                                )}
                              </span>
                              <span className="text-[10px] text-[var(--fs-text-2)]">
                                {net.padIds.length} pads · {netTraces.length} segments
                              </span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}

              {/* Bottom Selected Gerber File Inspector */}
              {(pcbSubMode === 'gerber' || pcbSubMode === 'artwork') && activeGerber && (
                <div className="rounded-lg border border-[var(--fs-border-strong)] bg-[#080d17] p-3 font-mono text-[11px] text-emerald-300 max-h-40 overflow-y-auto shrink-0">
                  <div className="flex items-center justify-between text-[10px] text-slate-400 pb-1.5 mb-1.5 border-b border-slate-800">
                    <span>
                      LIVE CAM PREVIEW: {activeGerber.filename} ({activeGerber.layerLabel} ·{' '}
                      {activeGerber.format})
                    </span>
                    <span>{activeGerber.sizeBytes} bytes</span>
                  </div>
                  <pre className="whitespace-pre-wrap leading-relaxed">{activeGerber.content}</pre>
                </div>
              )}
            </div>
          </div>
        )}

        {/* ===================================================================== */}
        {/* TAB 4: SPWM H-BRIDGE INVERTER, DEAD-TIME & LC FILTER LAB (2 MHz RK4)  */}
        {/* ===================================================================== */}
        {activeTab === 'inverter' && invResult && (
          <div
            data-testid="workbench-panel-inverter"
            className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden"
          >
            {/* Left Inverter Parameters & Question Presets */}
            <div className="w-full lg:w-80 shrink-0 border-b lg:border-b-0 lg:border-r border-[var(--fs-border)] bg-[var(--fs-surface-alt)] p-3.5 overflow-y-auto space-y-3 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-bold text-[var(--fs-text-1)] flex items-center gap-1.5">
                  <Zap className="w-3.5 h-3.5 text-violet-500" />
                  <span>1-Phase H-Bridge SPWM Lab</span>
                </span>
                <span className="font-mono text-[10px] text-[var(--fs-accent-text)]">
                  Δt = 0.5 µs (2 MHz)
                </span>
              </div>

              {/* Quick Question Scenario Presets */}
              <div className="space-y-1.5">
                <div className="text-[11px] font-bold uppercase tracking-wider text-[var(--fs-text-3)]">
                  Homework / Benchmark Scenarios
                </div>
                <div className="grid grid-cols-1 gap-1.5">
                  <button
                    type="button"
                    data-testid="inverter-preset-q1-ideal"
                    onClick={() =>
                      setInvConfig({
                        ...createDefaultInverterSimConfig(),
                        deadTimeSec: 0,
                        filterEnabled: true,
                      })
                    }
                    className="text-left p-2 rounded-lg border border-[var(--fs-border)] bg-[var(--fs-surface)] hover:bg-[var(--fs-elevated)] cursor-pointer"
                  >
                    <div className="font-semibold">Q1 Ideal Unipolar SPWM (t_d = 0 µs)</div>
                    <div className="text-[10.5px] text-[var(--fs-text-3)]">
                      400 V DC → 230 Vrms, 50 Hz, 2 kW Load A (26.45 Ω)
                    </div>
                  </button>
                  <button
                    type="button"
                    data-testid="inverter-preset-q2-deadtime"
                    onClick={() =>
                      setInvConfig({
                        ...createDefaultInverterSimConfig(),
                        deadTimeSec: 2e-6,
                        filterEnabled: true,
                      })
                    }
                    className="text-left p-2 rounded-lg border border-[var(--fs-border)] bg-[var(--fs-surface)] hover:bg-[var(--fs-elevated)] cursor-pointer"
                  >
                    <div className="font-semibold">Q2/Q4 With 2.0 µs Blanked Dead-Time</div>
                    <div className="text-[10.5px] text-[var(--fs-text-3)]">
                      Shows ~14.4 Vrms loss &amp; 3rd-harmonic zero-crossing distortion
                    </div>
                  </button>
                  <button
                    type="button"
                    data-testid="inverter-preset-q3-rl-unfiltered"
                    onClick={() =>
                      setInvConfig({
                        ...createDefaultInverterSimConfig(),
                        deadTimeSec: 2e-6,
                        filterEnabled: false,
                        load: { name: 'Load B (R=20Ω, L=35mH)', rOhm: 20, lHenry: 0.035 },
                      })
                    }
                    className="text-left p-2 rounded-lg border border-[var(--fs-border)] bg-[var(--fs-surface)] hover:bg-[var(--fs-elevated)] cursor-pointer"
                  >
                    <div className="font-semibold">Q3 Unfiltered R-L Load B (20 Ω + 35 mH)</div>
                    <div className="text-[10.5px] text-[var(--fs-text-3)]">
                      Natural inductive current filtering without LC tank
                    </div>
                  </button>
                  <button
                    type="button"
                    data-testid="inverter-preset-q5-compensated"
                    onClick={() =>
                      setInvConfig({
                        ...createDefaultInverterSimConfig(),
                        ma: 0.865,
                        deadTimeSec: 2e-6,
                        filterEnabled: true,
                      })
                    }
                    className="text-left p-2 rounded-lg border border-[var(--fs-border)] bg-[var(--fs-surface)] hover:bg-[var(--fs-elevated)] cursor-pointer"
                  >
                    <div className="font-semibold">Q5 Dead-Time Compensated (ma = 0.865)</div>
                    <div className="text-[10.5px] text-[var(--fs-text-3)]">
                      Recovers 230 Vrms ±5% compliance with 2 µs dead time
                    </div>
                  </button>
                </div>
              </div>

              <div className="pt-2 border-t border-[var(--fs-border)] space-y-2">
                <div className="text-[11px] font-bold uppercase tracking-wider text-[var(--fs-text-3)]">
                  H-Bridge &amp; SPWM Parameters
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <label className="block space-y-1">
                    <span className="text-[11px] text-[var(--fs-text-2)]">DC Bus V_dc (V)</span>
                    <select
                      value={invConfig.vdc}
                      onChange={(e) =>
                        setInvConfig((p) => ({ ...p, vdc: Number(e.target.value) }))
                      }
                      className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1 font-mono text-xs"
                    >
                      <option value={400}>400 V (Nominal)</option>
                      <option value={320}>320 V (Q5 PV Drop)</option>
                      <option value={450}>450 V (High Bus)</option>
                    </select>
                  </label>
                  <label className="block space-y-1">
                    <span className="text-[11px] text-[var(--fs-text-2)]">Modulation m_a</span>
                    <input
                      type="number"
                      step={0.01}
                      min={0.1}
                      max={1.15}
                      value={invConfig.ma}
                      onChange={(e) =>
                        setInvConfig((p) => ({
                          ...p,
                          ma: Math.max(0.1, Math.min(1.2, Number(e.target.value) || 0.8132)),
                        }))
                      }
                      className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1 font-mono text-xs"
                    />
                  </label>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <label className="block space-y-1">
                    <span className="text-[11px] text-[var(--fs-text-2)]">PWM Scheme</span>
                    <select
                      value={invConfig.pwmMode}
                      onChange={(e) =>
                        setInvConfig((p) => ({
                          ...p,
                          pwmMode: e.target.value as 'unipolar' | 'bipolar',
                        }))
                      }
                      className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1 text-xs"
                    >
                      <option value="unipolar">Unipolar (3-Level)</option>
                      <option value="bipolar">Bipolar (2-Level)</option>
                    </select>
                  </label>
                  <label className="block space-y-1">
                    <span className="text-[11px] text-[var(--fs-text-2)]">Dead Time t_d</span>
                    <select
                      value={invConfig.deadTimeSec}
                      onChange={(e) =>
                        setInvConfig((p) => ({ ...p, deadTimeSec: Number(e.target.value) }))
                      }
                      className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1 font-mono text-xs"
                    >
                      <option value={0}>0 µs (Ideal)</option>
                      <option value={2e-6}>2.0 µs (4 ticks)</option>
                      <option value={4e-6}>4.0 µs (8 ticks)</option>
                    </select>
                  </label>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <label className="block space-y-1">
                    <span className="text-[11px] text-[var(--fs-text-2)]">LC Output Filter</span>
                    <select
                      value={invConfig.filterEnabled ? 'on' : 'off'}
                      onChange={(e) =>
                        setInvConfig((p) => ({ ...p, filterEnabled: e.target.value === 'on' }))
                      }
                      className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1 text-xs"
                    >
                      <option value="on">Enabled (2mH / 12.665µF)</option>
                      <option value="off">Bypassed (Unfiltered)</option>
                    </select>
                  </label>
                  <label className="block space-y-1">
                    <span className="text-[11px] text-[var(--fs-text-2)]">Load Profile</span>
                    <select
                      value={invConfig.load.lHenry > 0 ? 'B' : 'A'}
                      onChange={(e) =>
                        setInvConfig((p) => ({
                          ...p,
                          load:
                            e.target.value === 'B'
                              ? { name: 'Load B (R=20Ω, L=35mH)', rOhm: 20, lHenry: 0.035 }
                              : { name: 'Load A (R=26.45Ω, L=0H)', rOhm: 26.45, lHenry: 0 },
                        }))
                      }
                      className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1 text-xs"
                    >
                      <option value="A">Load A (26.45 Ω)</option>
                      <option value="B">Load B (20 Ω + 35 mH)</option>
                    </select>
                  </label>
                </div>
              </div>

              {/* Analytical Dead-Time Physics Card */}
              <div className="pt-2 border-t border-[var(--fs-border)] space-y-1">
                <div className="text-[11px] font-bold uppercase tracking-wider text-[var(--fs-accent-text)]">
                  Analytical Dead-Time Voltage Drop
                </div>
                <div className="rounded-lg border border-[var(--fs-border)] bg-[var(--fs-surface)] p-2.5 text-[11px] space-y-1 leading-relaxed">
                  <div className="font-mono text-[10.5px]">
                    ΔV_avg = 2·f_s·t_d·V_dc ={' '}
                    <strong>
                      {(2 * invConfig.fCarrierHz * invConfig.deadTimeSec * invConfig.vdc).toFixed(1)}{' '}
                      V
                    </strong>
                  </div>
                  <div className="font-mono text-[10.5px]">
                    ΔV_1,rms ≈ (4 / π√2)·ΔV_avg ={' '}
                    <strong className="text-[var(--fs-warn-text)]">
                      -{invResult.harmonics.deadTimeDropAnalyticalVrms.toFixed(1)} V_rms
                    </strong>
                  </div>
                  <p className="text-[10.5px] text-[var(--fs-text-3)]">
                    Antiparallel diodes clamp pole voltage opposing i_inv during the 4-tick (2 µs) blanking interval, subtracting ~14.4 V_rms and injecting 3rd-harmonic distortion.
                  </p>
                </div>
              </div>
            </div>

            {/* Right Telemetry KPIs + Steady-State & 300 us Gate-Zoom Plots */}
            <div className="flex-1 min-w-0 min-h-0 flex flex-col p-4 gap-3 overflow-y-auto">
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                <div className="rounded-lg border border-[var(--fs-border)] bg-[var(--fs-surface-alt)] p-2.5">
                  <div className="text-[10px] uppercase tracking-wider text-[var(--fs-text-3)]">
                    Output V_o,rms
                  </div>
                  <div
                    className={`mt-0.5 text-lg font-bold font-mono tabular-nums ${
                      invResult.metrics.vOutRms >= 218.5 && invResult.metrics.vOutRms <= 241.5
                        ? 'text-[var(--fs-ok-text)]'
                        : 'text-[var(--fs-warn-text)]'
                    }`}
                  >
                    {invResult.metrics.vOutRms.toFixed(2)} V
                  </div>
                  <div className="text-[10px] font-mono text-[var(--fs-text-3)]">
                    V_1 = {invResult.harmonics.fundamentalV1Rms} V
                  </div>
                </div>

                <div className="rounded-lg border border-[var(--fs-border)] bg-[var(--fs-surface-alt)] p-2.5">
                  <div className="text-[10px] uppercase tracking-wider text-[var(--fs-text-3)]">
                    Load Current I_o
                  </div>
                  <div className="mt-0.5 text-lg font-bold font-mono tabular-nums">
                    {invResult.metrics.iLoadRms.toFixed(2)} A_rms
                  </div>
                  <div className="text-[10px] font-mono text-[var(--fs-text-3)]">
                    Peak: {invResult.metrics.iLoadPeak.toFixed(2)} A
                  </div>
                </div>

                <div className="rounded-lg border border-[var(--fs-border)] bg-[var(--fs-surface-alt)] p-2.5">
                  <div className="text-[10px] uppercase tracking-wider text-[var(--fs-text-3)]">
                    Active Power P
                  </div>
                  <div className="mt-0.5 text-lg font-bold font-mono tabular-nums text-[var(--fs-accent-text)]">
                    {invResult.metrics.pActiveW.toFixed(1)} W
                  </div>
                  <div className="text-[10px] font-mono text-[var(--fs-text-3)]">
                    PF = {invResult.metrics.powerFactor.toFixed(3)}
                  </div>
                </div>

                <div className="rounded-lg border border-[var(--fs-border)] bg-[var(--fs-surface-alt)] p-2.5">
                  <div className="text-[10px] uppercase tracking-wider text-[var(--fs-text-3)]">
                    3rd Harmonic V_3/V_1
                  </div>
                  <div className="mt-0.5 text-lg font-bold font-mono tabular-nums">
                    {invResult.harmonics.v3ToV1Pct}%
                  </div>
                  <div className="text-[10px] font-mono text-[var(--fs-text-3)]">
                    V_3 = {invResult.harmonics.thirdHarmonicV3Rms} V_rms
                  </div>
                </div>

                <div className="rounded-lg border border-[var(--fs-border)] bg-[var(--fs-surface-alt)] p-2.5">
                  <div className="text-[10px] uppercase tracking-wider text-[var(--fs-text-3)]">
                    Voltage THD
                  </div>
                  <div className="mt-0.5 text-lg font-bold font-mono tabular-nums">
                    {invResult.harmonics.thdPct}%
                  </div>
                  <div className="text-[10px] font-mono text-[var(--fs-text-3)]">
                    V_inv = {invResult.metrics.vInvRms.toFixed(1)} V_rms
                  </div>
                </div>
              </div>

              {/* Plot 1: Final Steady-State Vo(t) and Io(t) Waveform */}
              <div className="rounded-lg border border-[var(--fs-border)] bg-[var(--fs-surface)] p-3 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-xs font-bold">
                    Steady-State Output Voltage V_o(t) &amp; Load Current I_o(t) (2 MHz RK4 · Final 2 Cycles Shown)
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      data-testid="inverter-steady-export-svg-btn"
                      onClick={() => {
                        if (invSteadySvgRef.current) {
                          exportDomSvgElement(
                            invSteadySvgRef.current,
                            `${cleanBoardName}_spwm_steady.svg`,
                            'svg'
                          );
                          onStatus?.('Exported SPWM steady-state waveform SVG');
                        }
                      }}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-[var(--fs-border-strong)] bg-[var(--fs-elevated)] hover:bg-[var(--fs-elevated-hover)] text-[10.5px] font-semibold cursor-pointer"
                    >
                      <Download className="w-3 h-3 text-sky-500" />
                      <span>SVG</span>
                    </button>
                    <button
                      type="button"
                      data-testid="inverter-steady-export-png-btn"
                      onClick={() => {
                        if (invSteadySvgRef.current) {
                          exportDomSvgElement(
                            invSteadySvgRef.current,
                            `${cleanBoardName}_spwm_steady.png`,
                            'png'
                          );
                          onStatus?.('Exported SPWM steady-state waveform PNG');
                        }
                      }}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-[var(--fs-border-strong)] bg-[var(--fs-elevated)] hover:bg-[var(--fs-elevated-hover)] text-[10.5px] font-semibold cursor-pointer"
                    >
                      <Download className="w-3 h-3 text-emerald-500" />
                      <span>PNG</span>
                    </button>
                  </div>
                </div>
                <InverterSteadySvgGraph svgRef={invSteadySvgRef} result={invResult} />
              </div>

              {/* Plot 2: 300 us High-Resolution Carrier, Gate Pulses (G1, G4, G3, G2) & Bridge V_inv Zoom */}
              <div className="rounded-lg border border-[var(--fs-border)] bg-[var(--fs-surface)] p-3 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-xs font-bold">
                    300 µs Gate-Pulse &amp; Dead-Time Zoom (10 kHz Carrier, G1/G4/G3/G2 &amp; V_inv)
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      data-testid="inverter-gate-export-svg-btn"
                      onClick={() => {
                        if (invGateSvgRef.current) {
                          exportDomSvgElement(
                            invGateSvgRef.current,
                            `${cleanBoardName}_spwm_gate_zoom.svg`,
                            'svg'
                          );
                          onStatus?.('Exported SPWM 300us gate-pulse zoom SVG');
                        }
                      }}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-[var(--fs-border-strong)] bg-[var(--fs-elevated)] hover:bg-[var(--fs-elevated-hover)] text-[10.5px] font-semibold cursor-pointer"
                    >
                      <Download className="w-3 h-3 text-sky-500" />
                      <span>SVG</span>
                    </button>
                    <button
                      type="button"
                      data-testid="inverter-gate-export-png-btn"
                      onClick={() => {
                        if (invGateSvgRef.current) {
                          exportDomSvgElement(
                            invGateSvgRef.current,
                            `${cleanBoardName}_spwm_gate_zoom.png`,
                            'png'
                          );
                          onStatus?.('Exported SPWM 300us gate-pulse zoom PNG');
                        }
                      }}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-[var(--fs-border-strong)] bg-[var(--fs-elevated)] hover:bg-[var(--fs-elevated-hover)] text-[10.5px] font-semibold cursor-pointer"
                    >
                      <Download className="w-3 h-3 text-emerald-500" />
                      <span>PNG</span>
                    </button>
                  </div>
                </div>
                <InverterGateZoomSvgGraph svgRef={invGateSvgRef} result={invResult} />
              </div>
            </div>
          </div>
        )}

        {/* ===================================================================== */}
        {/* TAB 5: VALIDATION & ERC LAB (SKiDL ERC + COVERAGE + REF BENCHMARKS)  */}
        {/* ===================================================================== */}
        {activeTab === 'validation' && ercReport && coverageReport && referenceSuiteResult && (
          <div
            data-testid="validation-lab-panel"
            className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden"
          >
            {/* Left Audit Summary Sidebar */}
            <div className="w-full lg:w-76 shrink-0 border-b lg:border-b-0 lg:border-r border-[var(--fs-border)] bg-[var(--fs-surface-alt)] p-3.5 overflow-y-auto space-y-3 text-xs">
              <div className="space-y-1">
                <div className="text-[11px] font-bold uppercase tracking-wider text-[var(--fs-text-3)]">
                  Engineering Validation Summary
                </div>
                <p className="text-[11px] text-[var(--fs-text-2)] leading-relaxed">
                  Audits active schematic wiring, MCU 3.3 V safety margins, model fidelity boundaries,
                  and executes 7 live solver benchmarks against closed-form analytical truth.
                </p>
              </div>

              {/* Clean unboxed telemetry lines */}
              <div className="border-t border-[var(--fs-border)] pt-2.5 space-y-2 font-mono tabular-nums text-[11px]">
                <div className="flex items-center justify-between">
                  <span className="text-[var(--fs-text-3)]">Electrical ERC:</span>
                  <span
                    data-testid="validation-erc-summary"
                    className={`inline-flex items-center gap-1 font-semibold ${
                      ercReport.passed ? 'text-[var(--fs-ok-text)]' : 'text-[var(--fs-err-text)]'
                    }`}
                  >
                    {ercReport.passed ? (
                      <CheckCircle2 className="w-3.5 h-3.5" />
                    ) : (
                      <AlertTriangle className="w-3.5 h-3.5" />
                    )}
                    <span>
                      {ercReport.errorCount} err · {ercReport.warningCount} warn · {ercReport.netCount} nets
                    </span>
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[var(--fs-text-3)]">Model Coverage:</span>
                  <span className="font-semibold text-[var(--fs-text-1)]">
                    {coverageReport.coveragePct}% ({coverageReport.exactCount} exact ·{' '}
                    {coverageReport.behavioralCount} approx · {coverageReport.unverifiedCount} unverified)
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[var(--fs-text-3)]">Reference Suite:</span>
                  <span
                    data-testid="validation-suite-summary"
                    className={`font-semibold ${
                      referenceSuiteResult.allPassed
                        ? 'text-[var(--fs-ok-text)]'
                        : 'text-[var(--fs-err-text)]'
                    }`}
                  >
                    {referenceSuiteResult.passedCount}/{referenceSuiteResult.totalCount} PASS (
                    {referenceSuiteResult.durationMs} ms)
                  </span>
                </div>
              </div>

              {/* Actions */}
              <div className="border-t border-[var(--fs-border)] pt-2.5 space-y-2">
                <button
                  type="button"
                  data-testid="validation-run-suite-btn"
                  onClick={() => {
                    setSuiteRunSeed((s) => s + 1);
                    onStatus?.('Executed all 7 live solver reference benchmarks');
                  }}
                  className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-md border border-[var(--fs-border-strong)] bg-[var(--fs-surface)] hover:bg-[var(--fs-elevated)] font-semibold text-xs cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5 text-teal-500" />
                  <span>Re-Run Reference Benchmark Suite</span>
                </button>

                <button
                  type="button"
                  data-testid="validation-load-esp32-btn"
                  onClick={() => handleLoadQuickPreset('esp32_cosim')}
                  className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-md border border-[var(--fs-ok-border)] bg-[var(--fs-ok-soft)] text-[var(--fs-ok-text)] hover:opacity-90 font-semibold text-xs cursor-pointer"
                >
                  <Cpu className="w-3.5 h-3.5" />
                  <span>Load ESP32 PWM + MOSFET Motor Preset</span>
                </button>
              </div>

              {/* Architectural Lineage Note */}
              <div className="border-t border-[var(--fs-border)] pt-2.5 space-y-1 text-[10.5px] text-[var(--fs-text-3)] leading-relaxed">
                <div className="font-semibold text-[var(--fs-text-2)]">Validation Architecture</div>
                <div>• RSpice: Analytical reference tolerance harness</div>
                <div>• SKiDL: Electrical Rule Check (ERC) matrix</div>
                <div>• python-kicad: Strict lib_id fidelity mapping</div>
                <div>• MCUSim: ESP32 GPIO → MOSFET → Motor loop</div>
              </div>
            </div>

            {/* Right Main Validation Workspace */}
            <div className="flex-1 min-w-0 min-h-0 flex flex-col p-4 gap-3 overflow-y-auto">
              {/* Section 1: SKiDL-Style Electrical Rule Check (ERC) Diagnostics */}
              <div
                data-testid="validation-erc-diagnostics-card"
                className="rounded-lg border border-[var(--fs-border)] bg-[var(--fs-surface)] p-3 space-y-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="text-xs font-bold">
                    SKiDL Electrical Rule Check (ERC) — Active Schematic ({activeCircuitTitle})
                  </div>
                  <div className="font-mono text-[11px] tabular-nums text-[var(--fs-text-2)]">
                    {ercReport.passed
                      ? '0 errors · All electrical & MCU safety rules satisfied'
                      : `${ercReport.errorCount} error(s) · ${ercReport.warningCount} warning(s)`}
                  </div>
                </div>

                {ercReport.diagnostics.length === 0 ? (
                  <div className="text-xs text-[var(--fs-text-2)] font-mono py-2">
                    No electrical rule violations or warnings detected on the current schematic.
                  </div>
                ) : (
                  <div className="divide-y divide-[var(--fs-border)] border-t border-[var(--fs-border)]">
                    {ercReport.diagnostics.map((diag: ErcDiagnostic) => (
                      <div
                        key={diag.id}
                        data-testid={`erc-row-${diag.id}`}
                        className="py-2 flex flex-col sm:flex-row sm:items-start justify-between gap-2 text-xs"
                      >
                        <div className="space-y-0.5">
                          <div className="flex items-center gap-2 font-mono">
                            <span
                              className={`font-bold ${
                                diag.severity === 'error'
                                  ? 'text-[var(--fs-err-text)]'
                                  : diag.severity === 'warning'
                                    ? 'text-[var(--fs-warn-text)]'
                                    : 'text-[var(--fs-accent-text)]'
                              }`}
                            >
                              {diag.severity === 'error'
                                ? '✖ ERROR'
                                : diag.severity === 'warning'
                                  ? '▲ WARN'
                                  : '● INFO'}
                            </span>
                            <span className="text-[var(--fs-text-3)]">[{diag.code}]</span>
                            <span className="font-sans font-semibold text-[var(--fs-text-1)]">
                              Net: {diag.netName}
                            </span>
                          </div>
                          <div className="text-[11px] text-[var(--fs-text-2)]">{diag.message}</div>
                          <div className="text-[10.5px] text-[var(--fs-text-3)]">
                            Fix: {diag.fixHint}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Section 2: Honest Model Fidelity & Coverage Report */}
              <div
                data-testid="validation-coverage-card"
                className="rounded-lg border border-[var(--fs-border)] bg-[var(--fs-surface)] p-3 space-y-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="text-xs font-bold">
                    Model Coverage &amp; Fidelity Boundary Report ({coverageReport.entries.length}{' '}
                    Components)
                  </div>
                  <div className="font-mono text-[11px] tabular-nums text-[var(--fs-text-2)]">
                    {coverageReport.exactCount} Exact Solver · {coverageReport.behavioralCount}{' '}
                    Behavioral Approx · {coverageReport.unverifiedCount} Unverified Placeholder
                  </div>
                </div>

                {coverageReport.entries.length === 0 ? (
                  <div className="text-xs text-[var(--fs-text-3)] font-mono py-1">
                    Canvas is empty — place components or import a KiCad schematic to audit model fidelity.
                  </div>
                ) : (
                  <div className="max-h-40 overflow-y-auto border-t border-[var(--fs-border)]">
                    <table className="w-full text-left border-collapse font-mono text-[11px]">
                      <thead>
                        <tr className="border-b border-[var(--fs-border)] text-[var(--fs-text-3)]">
                          <th className="py-1 pr-2">Component</th>
                          <th className="py-1 pr-2">Catalog Type</th>
                          <th className="py-1 pr-2">Fidelity Class</th>
                          <th className="py-1">Modeled Capabilities &amp; Boundary Note</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--fs-border)]">
                        {coverageReport.entries.map((entry) => (
                          <tr key={entry.compId}>
                            <td className="py-1 pr-2 font-semibold text-[var(--fs-text-1)]">
                              {entry.name}
                            </td>
                            <td className="py-1 pr-2 text-[var(--fs-text-2)]">{entry.type}</td>
                            <td
                              className={`py-1 pr-2 font-semibold ${
                                entry.fidelity === 'exact_solver'
                                  ? 'text-[var(--fs-ok-text)]'
                                  : entry.fidelity === 'behavioral'
                                    ? 'text-[var(--fs-warn-text)]'
                                    : 'text-[var(--fs-err-text)]'
                              }`}
                            >
                              {entry.fidelity === 'exact_solver'
                                ? '● Exact Solver'
                                : entry.fidelity === 'behavioral'
                                  ? '▲ Behavioral'
                                  : '✖ Unverified'}
                            </td>
                            <td className="py-1 text-[var(--fs-text-2)] font-sans">
                              {entry.modeledCapabilities} — {entry.limitations}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* Section 3: RSpice-Style Reference Solver Validation Suite */}
              <div
                data-testid="validation-reference-suite-card"
                className="rounded-lg border border-[var(--fs-border)] bg-[var(--fs-surface)] p-3 space-y-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="text-xs font-bold">
                    Live Reference Solver Regression Suite (RSpice / ngspice Analytical Truth Comparison)
                  </div>
                  <div className="font-mono text-[11px] tabular-nums text-[var(--fs-ok-text)] font-semibold">
                    {referenceSuiteResult.passedCount}/{referenceSuiteResult.totalCount} Benchmarks Passing
                  </div>
                </div>

                <div className="overflow-x-auto border-t border-[var(--fs-border)]">
                  <table className="w-full text-left border-collapse font-mono text-[11px]">
                    <thead>
                      <tr className="border-b border-[var(--fs-border)] text-[var(--fs-text-3)]">
                        <th className="py-1.5 pr-2">Status</th>
                        <th className="py-1.5 pr-2">Domain</th>
                        <th className="py-1.5 pr-2">Benchmark Case</th>
                        <th className="py-1.5 pr-2">Analytical Reference</th>
                        <th className="py-1.5 pr-2">Live Solver Output</th>
                        <th className="py-1.5">Error / Tol</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--fs-border)]">
                      {referenceSuiteResult.benchmarks.map((bench: ReferenceBenchmarkResult) => (
                        <tr
                          key={bench.id}
                          data-testid={`benchmark-row-${bench.id}`}
                          onClick={() => setSelectedBenchmarkId(bench.id)}
                          className={`cursor-pointer transition-colors ${
                            selectedBenchmarkId === bench.id
                              ? 'bg-[var(--fs-surface-alt)]'
                              : 'hover:bg-[var(--fs-surface-alt)]/50'
                          }`}
                        >
                          <td
                            className={`py-1.5 pr-2 font-bold ${
                              bench.passed
                                ? 'text-[var(--fs-ok-text)]'
                                : 'text-[var(--fs-err-text)]'
                            }`}
                          >
                            {bench.passed ? '● PASS' : '✖ FAIL'}
                          </td>
                          <td className="py-1.5 pr-2 text-[var(--fs-text-2)]">{bench.domain}</td>
                          <td className="py-1.5 pr-2 font-sans font-semibold text-[var(--fs-text-1)]">
                            {bench.title}
                          </td>
                          <td className="py-1.5 pr-2 tabular-nums text-[var(--fs-text-2)]">
                            {bench.expectedLabel}
                          </td>
                          <td className="py-1.5 pr-2 tabular-nums font-semibold text-[var(--fs-text-1)]">
                            {bench.measuredLabel}
                          </td>
                          <td className="py-1.5 tabular-nums text-[var(--fs-text-2)]">
                            {bench.errorPct.toFixed(2)}% (≤{bench.tolerancePct}%)
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* Selected Benchmark Formula & Summary */}
                {(() => {
                  const activeBench =
                    referenceSuiteResult.benchmarks.find(
                      (b: ReferenceBenchmarkResult) => b.id === selectedBenchmarkId
                    ) ?? referenceSuiteResult.benchmarks[0];
                  if (!activeBench) return null;
                  return (
                    <div className="pt-2 border-t border-[var(--fs-border)] flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[11px]">
                      <div className="font-mono text-[var(--fs-accent-text)]">
                        Reference Standard: {activeBench.referenceStandard}
                      </div>
                      <div className="text-[var(--fs-text-2)]">{activeBench.notes}</div>
                    </div>
                  );
                })()}
              </div>
            </div>
          </div>
        )}
    </div>
  );

  if (embedded) return workbenchShell;

  return (
    <div
      data-testid="spice-pcb-workbench-modal"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-xs p-2 sm:p-4"
      onClick={onClose}
    >
      {workbenchShell}
    </div>
  );
};

// ============================================================================
// SVG SUB-COMPONENTS: SPICE BODE / CURVE TRACER, MONTE CARLO & ULTIBOARD PCB
// ============================================================================

const SpiceSweepSvgGraph: React.FC<{
  svgRef: React.RefObject<SVGSVGElement | null>;
  result: SpiceSweepResult;
  selectedTraceIdx: number;
  secondaryView: 'phase' | 's11' | 'vswr';
}> = ({ svgRef, result, selectedTraceIdx, secondaryView }) => {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const W = 880;
  const H = 430;
  const padL = 64;
  const padR = 64;
  const padT = 32;
  const padB = 46;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const allPoints = result.traces.flatMap((t) => t.points);
  if (allPoints.length === 0) return null;

  const xValues = allPoints.map((p) => p.x);
  const xMin = Math.min(...xValues);
  const xMax = Math.max(...xValues);

  const yValues = allPoints.map((p) => p.yPrimary);
  const rawYMin = Math.min(...yValues);
  const rawYMax = Math.max(...yValues);
  const ySpan = Math.max(1e-3, rawYMax - rawYMin);
  const yMin = rawYMin - ySpan * 0.08;
  const yMax = rawYMax + ySpan * 0.1;

  const mapX = (x: number): number => {
    if (result.xAxisLogScale) {
      const lMin = Math.log10(Math.max(1e-3, xMin));
      const lMax = Math.log10(Math.max(1, xMax));
      const ratio = (Math.log10(Math.max(1e-3, x)) - lMin) / Math.max(1e-6, lMax - lMin);
      return padL + ratio * plotW;
    }
    const ratio = (x - xMin) / Math.max(1e-6, xMax - xMin);
    return padL + ratio * plotW;
  };

  const mapYPrimary = (y: number): number => {
    const ratio = (y - yMin) / Math.max(1e-6, yMax - yMin);
    return padT + plotH - ratio * plotH;
  };

  const secMin = secondaryView === 'phase' ? -180 : secondaryView === 's11' ? -40 : 1;
  const secMax = secondaryView === 'phase' ? 90 : secondaryView === 's11' ? 0 : 10;
  const mapYSecondary = (ySec: number): number => {
    const clamped = Math.max(secMin, Math.min(secMax, ySec));
    const ratio = (clamped - secMin) / Math.max(1e-6, secMax - secMin);
    return padT + plotH - ratio * plotH;
  };

  const activeTrace = result.traces[selectedTraceIdx] ?? result.traces[0];
  const sampleCount = activeTrace?.points.length ?? 0;
  const hoveredPoint =
    hoverIdx !== null && activeTrace && activeTrace.points[hoverIdx]
      ? activeTrace.points[hoverIdx]
      : null;

  return (
    <svg
      ref={svgRef}
      data-testid="spice-sweep-svg-graph"
      viewBox={`0 0 ${W} ${H}`}
      className="w-full h-full select-none"
      onMouseMove={(e) => {
        if (sampleCount === 0) return;
        const rect = e.currentTarget.getBoundingClientRect();
        const relX = ((e.clientX - rect.left) / Math.max(1, rect.width)) * W;
        const ratio = Math.max(0, Math.min(1, (relX - padL) / plotW));
        setHoverIdx(Math.min(sampleCount - 1, Math.max(0, Math.round(ratio * (sampleCount - 1)))));
      }}
      onMouseLeave={() => setHoverIdx(null)}
    >
      <rect x={0} y={0} width={W} height={H} fill="#070c15" rx={8} />
      <rect
        x={padL}
        y={padT}
        width={plotW}
        height={plotH}
        fill="#0b1322"
        stroke="#1e293b"
        strokeWidth={1}
      />

      {/* Horizontal Grid Lines & Primary Y Axis Labels */}
      {[0, 0.25, 0.5, 0.75, 1].map((t) => {
        const yVal = yMin + t * (yMax - yMin);
        const yPx = padT + plotH - t * plotH;
        const secVal = secMin + t * (secMax - secMin);
        return (
          <g key={t}>
            <line
              x1={padL}
              y1={yPx}
              x2={padL + plotW}
              y2={yPx}
              stroke="#1e293b"
              strokeDasharray="3 3"
            />
            <text
              x={padL - 8}
              y={yPx + 4}
              textAnchor="end"
              fill="#94a3b8"
              fontSize={10}
              fontFamily="monospace"
            >
              {yVal.toFixed(1)}
            </text>
            {result.config.mode === 'ac_rf' && (
              <text
                x={padL + plotW + 8}
                y={yPx + 4}
                textAnchor="start"
                fill="#64748b"
                fontSize={10}
                fontFamily="monospace"
              >
                {secVal.toFixed(0)}
                {secondaryView === 'phase' ? '°' : secondaryView === 's11' ? 'dB' : ':1'}
              </text>
            )}
          </g>
        );
      })}

      {/* Vertical Grid Lines & X Axis Labels */}
      {[0, 0.2, 0.4, 0.6, 0.8, 1].map((t) => {
        const xPx = padL + t * plotW;
        let xVal = xMin + t * (xMax - xMin);
        if (result.xAxisLogScale) {
          const lMin = Math.log10(Math.max(1e-3, xMin));
          const lMax = Math.log10(Math.max(1, xMax));
          xVal = Math.pow(10, lMin + t * (lMax - lMin));
        }
        return (
          <g key={t}>
            <line
              x1={xPx}
              y1={padT}
              x2={xPx}
              y2={padT + plotH}
              stroke="#1e293b"
              strokeDasharray="3 3"
            />
            <text
              x={xPx}
              y={padT + plotH + 16}
              textAnchor="middle"
              fill="#94a3b8"
              fontSize={10}
              fontFamily="monospace"
            >
              {result.xAxisLogScale ? formatFreq(xVal) : `${xVal.toFixed(1)} V`}
            </text>
          </g>
        );
      })}

      {/* Secondary Bode Phase (°) / RF S11 / VSWR Dashed Curves for ALL Stepped Traces */}
      {result.config.mode === 'ac_rf' &&
        result.traces.map((trace, idx) => {
          const isSelected = idx === selectedTraceIdx;
          const secPolyline = trace.points
            .map((p) => {
              const val =
                secondaryView === 'phase'
                  ? p.ySecondary
                  : secondaryView === 's11'
                    ? p.s11Db
                    : p.vswr;
              return `${mapX(p.x).toFixed(1)},${mapYSecondary(val).toFixed(1)}`;
            })
            .join(' ');
          return (
            <polyline
              key={`${trace.id}_sec`}
              data-testid={`spice-phase-trace-${idx}`}
              fill="none"
              stroke={trace.color}
              strokeWidth={isSelected ? 1.8 : 1.1}
              strokeDasharray="5 4"
              opacity={isSelected ? 0.85 : 0.35}
              points={secPolyline}
            />
          );
        })}

      {/* Primary Multi-Trace Family Curves (Solid) */}
      {result.traces.map((trace, idx) => {
        const isSelected = idx === selectedTraceIdx;
        const pts = trace.points
          .map((p) => `${mapX(p.x).toFixed(1)},${mapYPrimary(p.yPrimary).toFixed(1)}`)
          .join(' ');
        return (
          <g key={trace.id}>
            <polyline
              fill="none"
              stroke={trace.color}
              strokeWidth={isSelected ? 2.8 : 1.5}
              opacity={isSelected ? 1 : 0.65}
              points={pts}
            />
          </g>
        );
      })}

      {/* Interactive Crosshair Inspection Overlay */}
      {hoveredPoint && hoverIdx !== null && (
        <g>
          <line
            x1={mapX(hoveredPoint.x)}
            y1={padT}
            x2={mapX(hoveredPoint.x)}
            y2={padT + plotH}
            stroke="#38bdf8"
            strokeWidth={1.2}
            strokeDasharray="3 3"
          />
          {result.traces.map((tr) => {
            const pt = tr.points[hoverIdx];
            if (!pt) return null;
            return (
              <circle
                key={tr.id}
                cx={mapX(pt.x)}
                cy={mapYPrimary(pt.yPrimary)}
                r={3.5}
                fill={tr.color}
                stroke="#070c15"
                strokeWidth={1.2}
              />
            );
          })}
          <rect
            x={padL + 10}
            y={padT + 8}
            width={255}
            height={22}
            rx={4}
            fill="#070c15"
            fillOpacity={0.9}
            stroke="#334155"
          />
          <text
            x={padL + 18}
            y={padT + 22}
            fill="#e2e8f0"
            fontSize={10}
            fontFamily="monospace"
            fontWeight="bold"
          >
            Cursor:{' '}
            {result.xAxisLogScale
              ? formatFreq(hoveredPoint.x)
              : `${hoveredPoint.x.toFixed(2)} V`}{' '}
            → {hoveredPoint.yPrimary.toFixed(2)} {result.primaryYUnit}
          </text>
        </g>
      )}

      {/* Axis Titles */}
      <text
        x={padL}
        y={18}
        fill="#e2e8f0"
        fontSize={11}
        fontWeight="bold"
        fontFamily="monospace"
      >
        {result.primaryYLabel} ({result.primaryYUnit}) — Solid
      </text>
      {result.config.mode === 'ac_rf' && (
        <text
          x={padL + plotW}
          y={18}
          textAnchor="end"
          fill="#38bdf8"
          fontSize={11}
          fontFamily="monospace"
        >
          Dashed:{' '}
          {secondaryView === 'phase'
            ? 'Bode Phase (°)'
            : secondaryView === 's11'
              ? 'RF Return Loss S11 (dB)'
              : 'RF VSWR'}
        </text>
      )}
      <text
        x={padL + plotW / 2}
        y={H - 8}
        textAnchor="middle"
        fill="#cbd5e1"
        fontSize={11}
        fontFamily="monospace"
      >
        {result.xAxisLabel}
      </text>
    </svg>
  );
};

const MonteCarloEnvelopeSvg: React.FC<{
  svgRef: React.RefObject<SVGSVGElement | null>;
  result: MonteCarloResult;
}> = ({ svgRef, result }) => {
  const W = 540;
  const H = 340;
  const padL = 52;
  const padR = 24;
  const padT = 24;
  const padB = 42;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const env = result.envelope;
  if (env.length === 0) return null;

  const isLog = result.config.analysisMode === 'ac_rf';
  const xMin = env[0].x;
  const xMax = env[env.length - 1].x;

  const allY = env.flatMap((e) => [e.minY, e.maxY]);
  const yMin = Math.min(...allY) - 2;
  const yMax = Math.max(...allY) + 2;

  const mapX = (x: number): number => {
    if (isLog) {
      const lMin = Math.log10(Math.max(1e-3, xMin));
      const lMax = Math.log10(Math.max(1, xMax));
      return padL + ((Math.log10(Math.max(1e-3, x)) - lMin) / Math.max(1e-6, lMax - lMin)) * plotW;
    }
    return padL + ((x - xMin) / Math.max(1e-6, xMax - xMin)) * plotW;
  };

  const mapY = (y: number): number =>
    padT + plotH - ((y - yMin) / Math.max(1e-6, yMax - yMin)) * plotH;

  // Build closed polygon for min..max envelope band
  const upperMinMax = env.map((e) => `${mapX(e.x).toFixed(1)},${mapY(e.maxY).toFixed(1)}`);
  const lowerMinMax = [...env]
    .reverse()
    .map((e) => `${mapX(e.x).toFixed(1)},${mapY(e.minY).toFixed(1)}`);
  const minMaxPolygon = [...upperMinMax, ...lowerMinMax].join(' ');

  // Build closed polygon for ±1 sigma band
  const upperSigma = env.map(
    (e) => `${mapX(e.x).toFixed(1)},${mapY(e.plusOneSigmaY).toFixed(1)}`
  );
  const lowerSigma = [...env]
    .reverse()
    .map((e) => `${mapX(e.x).toFixed(1)},${mapY(e.minusOneSigmaY).toFixed(1)}`);
  const sigmaPolygon = [...upperSigma, ...lowerSigma].join(' ');

  const meanLine = env.map((e) => `${mapX(e.x).toFixed(1)},${mapY(e.meanY).toFixed(1)}`).join(' ');

  return (
    <svg
      ref={svgRef}
      data-testid="monte-carlo-envelope-svg"
      viewBox={`0 0 ${W} ${H}`}
      className="w-full h-full select-none"
    >
      <rect x={0} y={0} width={W} height={H} fill="#070c15" rx={8} />
      <rect
        x={padL}
        y={padT}
        width={plotW}
        height={plotH}
        fill="#0b1322"
        stroke="#1e293b"
        strokeWidth={1}
      />

      {[0, 0.25, 0.5, 0.75, 1].map((t) => {
        const yVal = yMin + t * (yMax - yMin);
        const yPx = padT + plotH - t * plotH;
        return (
          <g key={t}>
            <line
              x1={padL}
              y1={yPx}
              x2={padL + plotW}
              y2={yPx}
              stroke="#1e293b"
              strokeDasharray="3 3"
            />
            <text
              x={padL - 6}
              y={yPx + 3}
              textAnchor="end"
              fill="#94a3b8"
              fontSize={9.5}
              fontFamily="monospace"
            >
              {yVal.toFixed(1)}
            </text>
          </g>
        );
      })}

      {/* Extreme Min/Max Envelope Band */}
      <polygon points={minMaxPolygon} fill="#f59e0b" fillOpacity={0.18} />
      {/* ±1 Sigma Standard Deviation Band */}
      <polygon points={sigmaPolygon} fill="#38bdf8" fillOpacity={0.28} />
      {/* Mean Response Curve */}
      <polyline fill="none" stroke="#38bdf8" strokeWidth={2.4} points={meanLine} />

      <text x={padL + 8} y={padT + 16} fill="#f59e0b" fontSize={10} fontFamily="monospace">
        ■ Extreme Min/Max Band (N={result.config.runs})
      </text>
      <text x={padL + 8} y={padT + 30} fill="#38bdf8" fontSize={10} fontFamily="monospace">
        ■ ±1σ Dispersion &amp; Mean Response
      </text>
      <text
        x={padL + plotW / 2}
        y={H - 10}
        textAnchor="middle"
        fill="#cbd5e1"
        fontSize={10}
        fontFamily="monospace"
      >
        {isLog ? 'Frequency Sweep (Hz)' : 'Input Voltage Vin (V)'}
      </text>
    </svg>
  );
};

const MonteCarloHistogramSvg: React.FC<{
  svgRef: React.RefObject<SVGSVGElement | null>;
  result: MonteCarloResult;
}> = ({ svgRef, result }) => {
  const W = 540;
  const H = 340;
  const padL = 48;
  const padR = 24;
  const padT = 24;
  const padB = 46;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const bins = result.histogram;
  if (bins.length === 0) return null;

  const maxCount = Math.max(1, ...bins.map((b) => b.count));
  const barW = plotW / bins.length;

  const minX = bins[0].binStart;
  const maxX = bins[bins.length - 1].binEnd;
  const mapX = (val: number) =>
    padL + ((val - minX) / Math.max(1e-6, maxX - minX)) * plotW;

  const lslPx = Math.max(padL, Math.min(padL + plotW, mapX(result.lowerSpecLimit)));
  const uslPx = Math.max(padL, Math.min(padL + plotW, mapX(result.upperSpecLimit)));

  return (
    <svg
      ref={svgRef}
      data-testid="monte-carlo-histogram-svg"
      viewBox={`0 0 ${W} ${H}`}
      className="w-full h-full select-none"
    >
      <rect x={0} y={0} width={W} height={H} fill="#070c15" rx={8} />
      <rect
        x={padL}
        y={padT}
        width={plotW}
        height={plotH}
        fill="#0b1322"
        stroke="#1e293b"
        strokeWidth={1}
      />

      {bins.map((bin, idx) => {
        const h = (bin.count / maxCount) * (plotH - 20);
        const x = padL + idx * barW + 3;
        const y = padT + plotH - h;
        return (
          <g key={idx}>
            <rect
              x={x}
              y={y}
              width={Math.max(4, barW - 6)}
              height={h}
              rx={2}
              fill={bin.withinSpec ? '#10b981' : '#ef4444'}
              fillOpacity={0.82}
            />
            {bin.count > 0 && (
              <text
                x={x + Math.max(4, barW - 6) / 2}
                y={y - 4}
                textAnchor="middle"
                fill="#cbd5e1"
                fontSize={9.5}
                fontFamily="monospace"
              >
                {bin.count}
              </text>
            )}
          </g>
        );
      })}

      {/* LSL & USL Spec Limit Lines */}
      <line
        x1={lslPx}
        y1={padT}
        x2={lslPx}
        y2={padT + plotH}
        stroke="#f43f5e"
        strokeWidth={1.6}
        strokeDasharray="4 3"
      />
      <text x={lslPx + 4} y={padT + 14} fill="#f43f5e" fontSize={9.5} fontFamily="monospace">
        LSL
      </text>

      <line
        x1={uslPx}
        y1={padT}
        x2={uslPx}
        y2={padT + plotH}
        stroke="#f43f5e"
        strokeWidth={1.6}
        strokeDasharray="4 3"
      />
      <text
        x={uslPx - 4}
        y={padT + 14}
        textAnchor="end"
        fill="#f43f5e"
        fontSize={9.5}
        fontFamily="monospace"
      >
        USL
      </text>

      <text
        x={padL + plotW / 2}
        y={H - 10}
        textAnchor="middle"
        fill="#cbd5e1"
        fontSize={10}
        fontFamily="monospace"
      >
        {result.metricName} ({result.metricUnit}) — Green: Within ±{result.config.specLimitPct}% Spec
      </text>
    </svg>
  );
};

const UltiboardPcbSvgCanvas: React.FC<{
  svgRef: React.RefObject<SVGSVGElement | null>;
  layout: PcbLayoutResult;
  showTopCopper: boolean;
  showBottomCopper: boolean;
  showSilkscreen: boolean;
  showVias: boolean;
  showGrid: boolean;
  selectedFootprintId?: string | null;
  selectedNetName?: string | null;
  selectedTraceId?: string | null;
  routingStartPadId?: string | null;
  onSelectPad?: (padId: string) => void;
  onSelectTrace?: (traceId: string) => void;
  onMoveTraceVertex?: (traceId: string, vertexIndex: number, point: { xMm: number; yMm: number }) => void;
  onSelectFootprint?: (compId: string) => void;
  onHoverMm?: (coord: { xMm: number; yMm: number } | null) => void;
}> = ({
  svgRef,
  layout,
  showTopCopper,
  showBottomCopper,
  showSilkscreen,
  showVias,
  showGrid,
  selectedFootprintId,
  selectedNetName,
  selectedTraceId,
  routingStartPadId,
  onSelectPad,
  onSelectTrace,
  onMoveTraceVertex,
  onSelectFootprint,
  onHoverMm,
}) => {
  const [draggingVertex, setDraggingVertex] = useState<{ traceId: string; index: number } | null>(null);
  const [dragPreviewPoint, setDragPreviewPoint] = useState<{ xMm: number; yMm: number } | null>(null);
  const marginMm = 8;
  const W = layout.config.widthMm + marginMm * 2;
  const H = layout.config.heightMm + marginMm * 2;

  const gridDots: Array<{ x: number; y: number }> = [];
  if (showGrid) {
    const pitch = layout.config.gridPitchMm;
    for (let x = pitch; x < layout.config.widthMm; x += pitch) {
      for (let y = pitch; y < layout.config.heightMm; y += pitch) {
        gridDots.push({ x, y });
      }
    }
  }

  // Nets connected to selected footprint
  const activeFootprintNets = new Set<string>();
  if (selectedFootprintId) {
    const fp = layout.footprints.find((f) => f.compId === selectedFootprintId);
    if (fp) {
      for (const pad of fp.pads) {
        if (pad.netName) activeFootprintNets.add(pad.netName);
      }
    }
  }

  const isNetHighlighted = (netName: string | null): boolean => {
    if (!selectedNetName && !selectedFootprintId) return true;
    if (!netName) return false;
    if (selectedNetName && netName === selectedNetName) return true;
    if (selectedFootprintId && activeFootprintNets.has(netName)) return true;
    return false;
  };

  return (
    <svg
      ref={svgRef}
      data-testid="ultiboard-pcb-svg-canvas"
      viewBox={`${-marginMm} ${-marginMm} ${W} ${H}`}
      className="w-full h-full select-none"
      onMouseMove={(e) => {
        if (!onHoverMm) return;
        const rect = e.currentTarget.getBoundingClientRect();
        const relX = ((e.clientX - rect.left) / Math.max(1, rect.width)) * W - marginMm;
        const relY = ((e.clientY - rect.top) / Math.max(1, rect.height)) * H - marginMm;
        const clampedX = Math.max(0, Math.min(layout.config.widthMm, relX));
        const clampedY = Math.max(0, Math.min(layout.config.heightMm, relY));
        onHoverMm({ xMm: clampedX, yMm: clampedY });
      }}
      onMouseLeave={() => onHoverMm?.(null)}
      onPointerMove={(event) => {
        if (!draggingVertex) return;
        const matrix = event.currentTarget.getScreenCTM();
        if (!matrix) return;
        const svgPoint = event.currentTarget.createSVGPoint();
        svgPoint.x = event.clientX;
        svgPoint.y = event.clientY;
        const local = svgPoint.matrixTransform(matrix.inverse());
        setDragPreviewPoint({ xMm: local.x, yMm: local.y });
      }}
      onPointerUp={(event) => {
        if (draggingVertex && dragPreviewPoint && onMoveTraceVertex) {
          onMoveTraceVertex(draggingVertex.traceId, draggingVertex.index, dragPreviewPoint);
        }
        setDraggingVertex(null);
        setDragPreviewPoint(null);
        if (event.currentTarget.hasPointerCapture(event.pointerId)) {
          event.currentTarget.releasePointerCapture(event.pointerId);
        }
      }}
      onPointerCancel={() => {
        setDraggingVertex(null);
        setDragPreviewPoint(null);
      }}
    >
      {/* FR-4 Solder Mask Board Substrate */}
      <rect
        x={0}
        y={0}
        width={layout.config.widthMm}
        height={layout.config.heightMm}
        rx={2.5}
        fill="#082818"
        stroke="#eab308"
        strokeWidth={0.55}
      />

      {/* 2.54mm Grid Dots */}
      {showGrid &&
        gridDots.map((pt, idx) => (
          <circle
            key={idx}
            cx={pt.x}
            cy={pt.y}
            r={0.14}
            fill="#34d399"
            fillOpacity={0.28}
          />
        ))}

      {/* Corner M3 Mounting Holes */}
      {layout.mountingHoles.map((mh) => (
        <g key={mh.id}>
          <circle
            cx={mh.xMm}
            cy={mh.yMm}
            r={mh.annularDiaMm / 2}
            fill="#d97706"
            fillOpacity={0.65}
            stroke="#fbbf24"
            strokeWidth={0.25}
          />
          <circle cx={mh.xMm} cy={mh.yMm} r={mh.drillDiaMm / 2} fill="#050d09" />
        </g>
      ))}

      {/* Bottom Copper Traces (B.Cu — Blue) */}
      {showBottomCopper &&
        layout.traces
          .filter((t) => t.layer === 'B.Cu')
          .map((trk) => {
            const highlighted = isNetHighlighted(trk.netName);
            return (
              <polyline
                key={trk.id}
                fill="none"
                onClick={(event) => { event.stopPropagation(); onSelectTrace?.(trk.id); }}
                stroke="#38bdf8"
                strokeWidth={selectedTraceId === trk.id ? Math.max(trk.widthMm * 2, 0.7) : highlighted && selectedNetName === trk.netName ? trk.widthMm * 1.45 : trk.widthMm}
                strokeLinecap="round"
                strokeLinejoin="round"
                opacity={highlighted ? 0.92 : 0.2}
                points={trk.points.map((p) => `${p.xMm},${p.yMm}`).join(' ')}
              />
            );
          })}

      {/* Top Copper Traces (F.Cu — Red) */}
      {showTopCopper &&
        layout.traces
          .filter((t) => t.layer === 'F.Cu')
          .map((trk) => {
            const highlighted = isNetHighlighted(trk.netName);
            return (
              <polyline
                key={trk.id}
                fill="none"
                onClick={(event) => { event.stopPropagation(); onSelectTrace?.(trk.id); }}
                stroke="#ef4444"
                strokeWidth={highlighted && selectedNetName === trk.netName ? trk.widthMm * 1.45 : trk.widthMm}
                strokeLinecap="round"
                strokeLinejoin="round"
                opacity={highlighted ? 0.96 : 0.2}
                points={trk.points.map((p) => `${p.xMm},${p.yMm}`).join(' ')}
              />
            );
          })}

      {/* Selected trace vertices are directly draggable. Endpoints snap to same-net pads and reroute. */}
      {selectedTraceId && layout.traces.filter((trace) => trace.id === selectedTraceId).map((trace) =>
        trace.points.map((point, index) => {
          const isDragging = draggingVertex?.traceId === trace.id && draggingVertex.index === index;
          const visualPoint = isDragging && dragPreviewPoint ? dragPreviewPoint : point;
          return (
            <circle
              key={`${trace.id}_vertex_${index}`}
              data-testid={`pcb-trace-vertex-${index}`}
              cx={visualPoint.xMm}
              cy={visualPoint.yMm}
              r={index === 0 || index === trace.points.length - 1 ? 1.0 : 0.78}
              fill={index === 0 || index === trace.points.length - 1 ? '#f59e0b' : '#38bdf8'}
              stroke="#f8fafc"
              strokeWidth={0.18}
              className="cursor-grab active:cursor-grabbing"
              onPointerDown={(event) => {
                event.stopPropagation();
                event.preventDefault();
                setDraggingVertex({ traceId: trace.id, index });
                setDragPreviewPoint(point);
                event.currentTarget.ownerSVGElement?.setPointerCapture(event.pointerId);
              }}
            />
          );
        })
      )}

      {/* Plated Inter-Layer Vias */}
      {showVias &&
        layout.vias.map((via) => {
          const highlighted = isNetHighlighted(via.netName);
          return (
            <g key={via.id} opacity={highlighted ? 1 : 0.25}>
              <circle
                cx={via.xMm}
                cy={via.yMm}
                r={via.outerDiaMm / 2}
                fill="#10b981"
                stroke="#a7f3d0"
                strokeWidth={0.14}
              />
              <circle cx={via.xMm} cy={via.yMm} r={via.drillDiaMm / 2} fill="#050d09" />
            </g>
          );
        })}

      {/* Component Footprints: Silkscreen Courtyards & Plated/SMD Pads */}
      {layout.footprints.map((fp) => {
        const isFpSelected = selectedFootprintId === fp.compId;
        return (
          <g
            key={fp.compId}
            onClick={() => onSelectFootprint?.(fp.compId)}
            className="cursor-pointer"
          >
            {showSilkscreen && (
              <>
                <rect
                  x={fp.xMm - fp.widthMm / 2}
                  y={fp.yMm - fp.heightMm / 2}
                  width={fp.widthMm}
                  height={fp.heightMm}
                  rx={0.5}
                  transform={`rotate(${fp.rotationDeg} ${fp.xMm} ${fp.yMm})`}
                  fill={isFpSelected ? '#38bdf8' : 'none'}
                  fillOpacity={isFpSelected ? 0.14 : 0}
                  stroke={isFpSelected ? '#38bdf8' : '#fef08a'}
                  strokeWidth={isFpSelected ? 0.45 : 0.24}
                />
                {/* Pin-1 Orientation Notch */}
                <circle
                  cx={fp.xMm - fp.widthMm / 2 + 1.2}
                  cy={fp.yMm - fp.heightMm / 2 + 1.2}
                  r={0.45}
                  transform={`rotate(${fp.rotationDeg} ${fp.xMm} ${fp.yMm})`}
                  fill="#fef08a"
                />
                <text
                  x={fp.xMm}
                  y={fp.yMm - fp.heightMm / 2 - 0.9}
                  textAnchor="middle"
                  fill={isFpSelected ? '#38bdf8' : '#fef9c3'}
                  fontSize={2.1}
                  fontWeight="bold"
                  fontFamily="monospace"
                >
                  {fp.designator} ({fp.packageStyle})
                </text>
              </>
            )}

            {/* Pads */}
            {fp.pads.map((pad) => {
              const padColor = pad.drillMm === 0 ? '#ef4444' : '#f59e0b';
              const padHighlighted = isFpSelected || isNetHighlighted(pad.netName);
              return (
                <g
                  key={pad.id}
                  opacity={padHighlighted ? 1 : 0.35}
                  onClick={(event) => { event.stopPropagation(); onSelectPad?.(pad.id); }}
                  className="cursor-crosshair"
                >
                  {pad.shape === 'rect' ? (
                    <rect
                      x={pad.xMm - pad.widthMm / 2}
                      y={pad.yMm - pad.heightMm / 2}
                      width={pad.widthMm}
                      height={pad.heightMm}
                      rx={0.18}
                      transform={`rotate(${pad.rotationDeg ?? fp.rotationDeg} ${pad.xMm} ${pad.yMm})`}
                      fill={padColor}
                      stroke={routingStartPadId === pad.id ? '#22c55e' : '#fde68a'}
                      strokeWidth={routingStartPadId === pad.id ? 0.35 : 0.12}
                    />
                  ) : pad.shape === 'oval' ? (
                    <ellipse
                      cx={pad.xMm}
                      cy={pad.yMm}
                      rx={pad.widthMm / 2}
                      ry={pad.heightMm / 2}
                      transform={`rotate(${pad.rotationDeg ?? fp.rotationDeg} ${pad.xMm} ${pad.yMm})`}
                      fill={padColor}
                      stroke={routingStartPadId === pad.id ? '#22c55e' : '#fde68a'}
                      strokeWidth={routingStartPadId === pad.id ? 0.35 : 0.12}
                    />
                  ) : (
                    <circle
                      cx={pad.xMm}
                      cy={pad.yMm}
                      r={Math.max(pad.widthMm, pad.heightMm) / 2}
                      fill={padColor}
                      stroke={routingStartPadId === pad.id ? '#22c55e' : '#fde68a'}
                      strokeWidth={routingStartPadId === pad.id ? 0.35 : 0.12}
                    />
                  )}
                  {pad.drillMm > 0 && (
                    <circle
                      cx={pad.xMm}
                      cy={pad.yMm}
                      r={pad.drillMm / 2}
                      fill="#050d09"
                    />
                  )}
                </g>
              );
            })}
          </g>
        );
      })}

      {/* Board Dimension Callout */}
      <text
        x={layout.config.widthMm / 2}
        y={layout.config.heightMm + 4.8}
        textAnchor="middle"
        fill="#a7f3d0"
        fontSize={2.5}
        fontFamily="monospace"
      >
        {layout.config.boardName} — {layout.config.widthMm} mm × {layout.config.heightMm} mm ·{' '}
        {layout.footprints.length} Footprints · {layout.traces.length} Routed Segments
      </text>
    </svg>
  );
};

const InverterSteadySvgGraph: React.FC<{
  svgRef: React.RefObject<SVGSVGElement | null>;
  result: InverterSimResult;
}> = ({ svgRef, result }) => {
  const W = 880;
  const H = 225;
  const padL = 56;
  const padR = 56;
  const padT = 22;
  const padB = 30;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const { dtSec, vOut, iLoad } = result.steady;
  if (vOut.length < 2) return null;

  // Plot final 2 fundamental cycles (40 ms at 50 Hz) with decimated points
  const totalSamples = vOut.length;
  const twoCycleSamples = Math.min(
    totalSamples,
    Math.round(2 / (result.config.fFundamentalHz * dtSec))
  );
  const startIdx = Math.max(0, totalSamples - twoCycleSamples);
  const stride = Math.max(1, Math.floor(twoCycleSamples / 450));

  const vMax = 420;
  const iMax = Math.max(15, Math.ceil(result.metrics.iLoadPeak * 1.25));

  const mapX = (idx: number) =>
    padL + ((idx - startIdx) / Math.max(1, totalSamples - 1 - startIdx)) * plotW;
  const mapYV = (v: number) =>
    padT + plotH / 2 - (Math.max(-vMax, Math.min(vMax, v)) / vMax) * (plotH / 2);
  const mapYI = (i: number) =>
    padT + plotH / 2 - (Math.max(-iMax, Math.min(iMax, i)) / iMax) * (plotH / 2);

  const vPts: string[] = [];
  const iPts: string[] = [];
  for (let k = startIdx; k < totalSamples; k += stride) {
    const x = mapX(k).toFixed(1);
    vPts.push(`${x},${mapYV(vOut[k]).toFixed(1)}`);
    iPts.push(`${x},${mapYI(iLoad[k]).toFixed(1)}`);
  }
  const tStart = result.metrics.windowEndSec - twoCycleSamples * dtSec;
  const tEnd = result.metrics.windowEndSec;

  return (
    <svg
      ref={svgRef}
      data-testid="inverter-steady-svg-graph"
      viewBox={`0 0 ${W} ${H}`}
      className="w-full h-48 select-none"
    >
      <rect x={0} y={0} width={W} height={H} fill="#070c15" rx={8} />
      <rect
        x={padL}
        y={padT}
        width={plotW}
        height={plotH}
        fill="#0b1322"
        stroke="#1e293b"
        strokeWidth={1}
      />

      {[-1, -0.5, 0, 0.5, 1].map((frac) => {
        const yPx = padT + plotH / 2 - frac * (plotH / 2);
        return (
          <g key={frac}>
            <line
              x1={padL}
              y1={yPx}
              x2={padL + plotW}
              y2={yPx}
              stroke={frac === 0 ? '#334155' : '#1e293b'}
              strokeDasharray={frac === 0 ? undefined : '3 3'}
            />
            <text
              x={padL - 6}
              y={yPx + 3}
              textAnchor="end"
              fill="#38bdf8"
              fontSize={9.5}
              fontFamily="monospace"
            >
              {(frac * vMax).toFixed(0)}V
            </text>
            <text
              x={padL + plotW + 6}
              y={yPx + 3}
              textAnchor="start"
              fill="#f59e0b"
              fontSize={9.5}
              fontFamily="monospace"
            >
              {(frac * iMax).toFixed(1)}A
            </text>
          </g>
        );
      })}

      <polyline fill="none" stroke="#38bdf8" strokeWidth={2.0} points={vPts.join(' ')} />
      <polyline fill="none" stroke="#f59e0b" strokeWidth={1.8} points={iPts.join(' ')} />

      <text x={padL + 8} y={15} fill="#38bdf8" fontSize={10} fontFamily="monospace">
        ■ Output Voltage V_o(t) [V_rms = {result.metrics.vOutRms.toFixed(1)} V]
      </text>
      <text
        x={padL + plotW - 8}
        y={15}
        textAnchor="end"
        fill="#f59e0b"
        fontSize={10}
        fontFamily="monospace"
      >
        ■ Load Current I_o(t) [I_rms = {result.metrics.iLoadRms.toFixed(2)} A]
      </text>
      <text
        x={padL + plotW / 2}
        y={H - 7}
        textAnchor="middle"
        fill="#94a3b8"
        fontSize={10}
        fontFamily="monospace"
      >
        Steady-State Time Window ({(tStart * 1000).toFixed(0)} ms → {(tEnd * 1000).toFixed(0)} ms)
      </text>
    </svg>
  );
};

const InverterGateZoomSvgGraph: React.FC<{
  svgRef: React.RefObject<SVGSVGElement | null>;
  result: InverterSimResult;
}> = ({ svgRef, result }) => {
  const W = 880;
  const H = 250;
  const padL = 56;
  const padR = 24;
  const padT = 18;
  const padB = 28;
  const plotW = W - padL - padR;

  const { tSec, vRef, vTri, g1, g4, g3, g2, vInv } = result.gateZoom;
  if (tSec.length < 2) return null;

  const t0 = tSec[0];
  const t1 = tSec[tSec.length - 1];
  const mapX = (t: number) => padL + ((t - t0) / Math.max(1e-9, t1 - t0)) * plotW;

  // Top band: Carrier & Modulating references (y: 20..80)
  const carrTop = 22;
  const carrH = 54;
  const mapYCarr = (u: number) => carrTop + carrH / 2 - u * (carrH / 2 - 3);

  const triPts: string[] = [];
  const refPosPts: string[] = [];
  const refNegPts: string[] = [];
  for (let k = 0; k < tSec.length; k++) {
    const x = mapX(tSec[k]).toFixed(1);
    triPts.push(`${x},${mapYCarr(vTri[k]).toFixed(1)}`);
    refPosPts.push(`${x},${mapYCarr(vRef[k]).toFixed(1)}`);
    refNegPts.push(`${x},${mapYCarr(-vRef[k]).toFixed(1)}`);
  }

  // Middle band: 4 Logic Gate channels G1, G4, G3, G2
  const buildGatePolyline = (arr: ArrayLike<number>, yBase: number, hPulse = 14): string => {
    const pts: string[] = [];
    for (let k = 0; k < tSec.length; k++) {
      const x = mapX(tSec[k]).toFixed(1);
      const y = (yBase - (arr[k] ? hPulse : 0)).toFixed(1);
      if (k > 0 && arr[k] !== arr[k - 1]) {
        pts.push(`${x},${(yBase - (arr[k - 1] ? hPulse : 0)).toFixed(1)}`);
      }
      pts.push(`${x},${y}`);
    }
    return pts.join(' ');
  };

  // Bottom band: Raw H-Bridge V_inv (-400V, 0V, +400V)
  const vInvTop = 175;
  const vInvH = 44;
  const mapYVInv = (v: number) =>
    vInvTop + vInvH / 2 - (v / Math.max(1, result.config.vdc)) * (vInvH / 2 - 3);
  const vInvPts: string[] = [];
  for (let k = 0; k < tSec.length; k++) {
    const x = mapX(tSec[k]).toFixed(1);
    vInvPts.push(`${x},${mapYVInv(vInv[k]).toFixed(1)}`);
  }

  return (
    <svg
      ref={svgRef}
      data-testid="inverter-gate-zoom-svg-graph"
      viewBox={`0 0 ${W} ${H}`}
      className="w-full h-56 select-none"
    >
      <rect x={0} y={0} width={W} height={H} fill="#070c15" rx={8} />
      <rect
        x={padL}
        y={padT}
        width={plotW}
        height={H - padT - padB}
        fill="#0b1322"
        stroke="#1e293b"
        strokeWidth={1}
      />

      {/* Carrier & Reference Sub-Band */}
      <text
        x={padL - 6}
        y={carrTop + carrH / 2 + 3}
        textAnchor="end"
        fill="#94a3b8"
        fontSize={9.5}
        fontFamily="monospace"
      >
        Carrier
      </text>
      <polyline fill="none" stroke="#64748b" strokeWidth={1.2} points={triPts.join(' ')} />
      <polyline fill="none" stroke="#10b981" strokeWidth={1.6} points={refPosPts.join(' ')} />
      {result.config.pwmMode === 'unipolar' && (
        <polyline
          fill="none"
          stroke="#f43f5e"
          strokeWidth={1.6}
          strokeDasharray="4 2"
          points={refNegPts.join(' ')}
        />
      )}

      {/* 4 Gate Pulse Traces */}
      {[
        { label: 'G1 (AH)', arr: g1, y: 102, color: '#38bdf8' },
        { label: 'G4 (AL)', arr: g4, y: 122, color: '#818cf8' },
        { label: 'G3 (BH)', arr: g3, y: 142, color: '#34d399' },
        { label: 'G2 (BL)', arr: g2, y: 162, color: '#fbbf24' },
      ].map((ch) => (
        <g key={ch.label}>
          <text
            x={padL - 6}
            y={ch.y - 3}
            textAnchor="end"
            fill={ch.color}
            fontSize={9}
            fontFamily="monospace"
          >
            {ch.label}
          </text>
          <polyline
            fill="none"
            stroke={ch.color}
            strokeWidth={1.5}
            points={buildGatePolyline(ch.arr, ch.y, 13)}
          />
        </g>
      ))}

      {/* H-Bridge Output Voltage V_inv */}
      <text
        x={padL - 6}
        y={vInvTop + vInvH / 2 + 3}
        textAnchor="end"
        fill="#e879f9"
        fontSize={9.5}
        fontFamily="monospace"
      >
        V_inv
      </text>
      <polyline fill="none" stroke="#e879f9" strokeWidth={1.6} points={vInvPts.join(' ')} />

      <text
        x={padL + plotW / 2}
        y={H - 7}
        textAnchor="middle"
        fill="#94a3b8"
        fontSize={10}
        fontFamily="monospace"
      >
        300 µs Switching Window (3 Carrier Cycles at 10 kHz · Dead-Time t_d ={' '}
        {(result.config.deadTimeSec * 1e6).toFixed(1)} µs · G1&amp;G4 Shoot-Through = 0)
      </text>
    </svg>
  );
};
