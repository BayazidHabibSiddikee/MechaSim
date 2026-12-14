import { Keyboard } from 'lucide-react';
import { KeyboardShortcutsCheatSheetModal } from './components/KeyboardShortcutsCheatSheetModal';
import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { PcbDocument } from './core/ecad/pcbDocument';
import {
  Play,
  Pause,
  RotateCcw,
  Undo2,
  Redo2,
  FolderOpen,
  Save,
  FilePlus2,
  CheckCircle2,
  AlertTriangle,
  AlertCircle,
  Layers,
  ChevronDown,
  Activity,
  Box,
  CircuitBoard,
  Columns2,
  Cpu,
  FolderTree,
  Shapes,
  PanelLeft,
  PanelRight,
  X,
  AudioWaveform,
  Loader2,
  Usb,
  FileText,
  Wrench,
  Upload,
  Download,
  Terminal,
} from 'lucide-react';
import {
  CircuitComponent,
  CircuitConnection,
  CircuitData,
  DomainMode,
  GridSizePx,
  Point,
  ScopeProbeMarker,
  ScopeProbeMetric,
  SelectionShapeMode,
  SimMode,
  ToolId,
  WireSegmentRef,
  WorldPort,
} from './types/circuit';
import { normalizeMixedSelection } from './utils/marqueeSelection';
import { getPolylineMidpoint } from './utils/wireVisuals';
import { findNearestPointOnConnections } from './utils/wireRouter';
import { PLCMemory, PLCProgram } from './plc/types';
import { ImportedCadModel } from './core/cad/types';
import { CIRCUIT_PRESETS, PNEUMATIC_CONTROL_PRESET_IDS } from './presets/circuits';
import { MCU_TYPES, SYMBOL_MAP } from './symbols/catalog';
import { SymbolGraphic } from './symbols/renderer';
import { soundFX } from './utils/sound';
import {
  PartSnapshotTemplate,
  buildPlacedNameForSnapshot,
  createPartSnapshotFromComponent,
  decodeSnapshotSymbolId,
  instantiateSubcircuitAtPoint,
  loadPartSnapshotsFromStorage,
  removePartSnapshot,
  savePartSnapshotsToStorage,
  upsertPartSnapshot,
} from './utils/partSnapshots';
import { applyAllSmartFixes, applySmartFix } from './engine/smartFix';
import {
  HardwareRealismConfig,
  REALISM_PRESETS,
  buildRealismConfigFromPreset,
} from './engine/efficiencySystem';
import {
  FILE_SYSTEM_ADDONS,
  FileSystemAddonId,
  LEFT_PANEL_DEFAULT,
  LEFT_PANEL_MAX,
  LEFT_PANEL_MIN,
  ProjectSnapshotEntry,
  RIGHT_PANEL_DEFAULT,
  RIGHT_PANEL_MAX,
  RIGHT_PANEL_MIN,
  UI_THEMES,
  UiThemeId,
  WorkspaceSettings,
  buildAcceptStringFromAddons,
  clampPanelWidth,
  createDefaultEnabledAddons,
  createDefaultWorkspaceSettings,
  createProjectSnapshot,
  deleteProjectSnapshot,
  loadProjectSnapshots,
  loadWorkspaceSettings,
  saveWorkspaceSettings,
} from './core/workspace/workspaceSettings';
import {
  WorkspacePanelSnapshot,
  WorkspaceViewMode,
  enterHardwareWorkspaceContext,
  restoreWorkspaceContextFromHardware,
} from './core/workspace/workspaceContext';
import {
  DEFAULT_KEYBINDINGS,
  KeybindingMap,
  resolveTriggeredShortcut,
} from './core/workspace/keyboardShortcuts';
import {
  WireRouteOptions,
  rebuildConnections,
  useHistoryManager,
} from './hooks/useHistoryManager';
import { useSimulationLifecycle } from './hooks/useSimulationLifecycle';
import { cameraStreamBus } from './engine/cameraStreamBus';
import { useCircuitValidation } from './hooks/useCircuitValidation';
import { useViewport } from './hooks/useViewport';
import { useProjectFilesystem } from './hooks/useProjectFilesystem';
import { usePlcController } from './hooks/usePlcController';
import { createEmptyRung, findNodeInTree } from './plc/editorUtils';
import {
  BuildPlcDeploymentOptions,
  buildPlcDeploymentFor2D,
  createBlankPlcProgram,
} from './plc/buildPlc';
import { SymbolLibraryPanel, SensorTemplateOverride } from './components/SymbolLibraryPanel';
import { PlcLibraryPanel, PlcLibraryElementKind } from './components/PlcLibraryPanel';
import { ProjectExplorerPanel } from './components/ProjectExplorerPanel';
import { DocumentTabBar } from './components/DocumentTabBar';
const CadImportModal = lazy(() =>
  import('./components/CadImportModal').then((module) => ({ default: module.CadImportModal }))
);
import { CircuitCanvas } from './components/CircuitCanvas';
const DigitalTwinView = lazy(() =>
  import('./components/DigitalTwinView').then((module) => ({ default: module.DigitalTwinView }))
);
import type { PlcSubTab } from './components/LadderEditor';
import { findFirstLeafNodeId, insertPlcElementIntoProgram } from './plc/editorActions';
const LadderEditor = lazy(() => import('./components/LadderEditor').then((module) => ({ default: module.LadderEditor })));
import { insertPlcMacroIntoProgram } from './plc/macros';
import { PropertiesPanel } from './components/PropertiesPanel';
const PlcEditorDrawer = lazy(() => import('./components/PlcEditorDrawer').then((module) => ({ default: module.PlcEditorDrawer })));
const McuIdeDrawer = lazy(() => import('./components/McuIdeDrawer').then((module) => ({ default: module.McuIdeDrawer })));
import { HelpModal } from './components/HelpModal';
import { AboutMechaSimModal } from './components/AboutMechaSimModal';
const TelemetryGraph = lazy(() =>
  import('./components/TelemetryGraph').then((module) => ({ default: module.TelemetryGraph }))
);
import { SimulationLogsConsole, SimLogEntry } from './components/SimulationLogsConsole';
import { SettingsModal, SettingsModalTab } from './components/SettingsModal';
import { AddonsManagerModal } from './components/AddonsManagerModal';
import { SimulationScope } from './components/SimulationScope';
import { AutomationRoadmapModal } from './components/AutomationRoadmapModal';
import { LearnBookModal } from './components/LearnBookModal';
import { PartsListModal } from './components/PartsListModal';
const HardwareLabView = lazy(() => import('./components/HardwareLabView').then((module) => ({ default: module.HardwareLabView })));
import { HeaderMoreMenu, MoreSubmenuId } from './components/HeaderMoreMenu';
import type { SpicePcbWorkbenchTab } from './components/SpicePcbWorkbenchModal';
const SpicePcbWorkbenchModal = lazy(() =>
  import('./components/SpicePcbWorkbenchModal').then((module) => ({ default: module.SpicePcbWorkbenchModal }))
);
import { SpiceAnalysisToolbar } from './components/SpiceAnalysisToolbar';
import { WaveformProbeWindow } from './components/WaveformProbeWindow';
const PcbWorkbenchModal = lazy(() =>
  import('./components/PcbWorkbenchModal').then((module) => ({ default: module.PcbWorkbenchModal }))
);
import {
  SpiceEditorAnalysisConfig,
  SpiceSimulationRunResult,
  buildUnifiedSpiceNetlist,
  computeElectricalCircuitHash,
  createDefaultSpiceAnalysisConfig,
  runSpiceSimulationAsync,
} from './engine/spiceAdapter';
import type { EcadInteropTab } from './components/EcadInteropModal';
const EcadInteropModal = lazy(() =>
  import('./components/EcadInteropModal').then((module) => ({ default: module.EcadInteropModal }))
);
import type { PvCircuitApplyPatch } from './components/PowerElectronicsModal';
const PowerElectronicsModal = lazy(() =>
  import('./components/PowerElectronicsModal').then((module) => ({ default: module.PowerElectronicsModal }))
);
import { VirtualInstrumentModal } from './components/VirtualInstrumentModal';
import { RoboSimLogoIcon } from './components/RoboSimLogoIcon';
import { HeatMapFocus } from './utils/heatMap';
import { buildComponentCostingSummary, formatUsd } from './utils/componentCosting';
import { exportSvgElementToPng } from './utils/exportPng';
import { isEcadFileName, parseEcadFileContent } from './core/ecad/ecadFileImport';
import { PcbLayoutResult } from './engine/ultiboardPcbEngine';

function inferCircuitDomain(_comps: CircuitComponent[], fallbackMode: SimMode): DomainMode {
  if (fallbackMode === 'master') return 'all';
  return fallbackMode;
}

function WorkbenchLoadingFallback({ label }: { label: string }) {
  return (
    <div
      className="flex min-h-0 flex-1 items-center justify-center bg-[var(--fs-bg)] text-sm text-[var(--fs-text-muted)]"
      role="status"
      aria-live="polite"
    >
      Loading {label}…
    </div>
  );
}

export function App() {
  const initialPreset =
    CIRCUIT_PRESETS.find((p) => p.id === PNEUMATIC_CONTROL_PRESET_IDS[0]) ?? CIRCUIT_PRESETS[0];

  const [circuitName, setCircuitName] = useState(initialPreset.data.name ?? 'Untitled');
  const [simMode, setSimMode] = useState<SimMode>(initialPreset.mode);
  const [activeDomain, setActiveDomain] = useState<DomainMode>(
    initialPreset.recommendedDomain ?? inferCircuitDomain(initialPreset.data.components, initialPreset.mode)
  );
  const [activeTool, setActiveTool] = useState<ToolId>('select');
  const [selectionMode, setSelectionMode] = useState<SelectionShapeMode>('box');
  const [activeSymbolId, setActiveSymbolId] = useState<string | null>(
    initialPreset.mode === 'pneumatic' ? 'pneu_valve_5_2' : 'gear_pump'
  );

  const [settings, setSettings] = useState<WorkspaceSettings>(() => loadWorkspaceSettings());
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [aboutOpen, setAboutOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState<SettingsModalTab>('ui');
  const [addonsOpen, setAddonsOpen] = useState(false);
  const [snapshots, setSnapshots] = useState<ProjectSnapshotEntry[]>(() => loadProjectSnapshots());
  const [resizingSide, setResizingSide] = useState<'left' | 'right' | null>(null);

  // Start with a clean canvas; users select parts when they are ready to edit them.
  const [selectedCompId, setSelectedCompId] = useState<string | null>(null);
  const [selectedCompIds, setSelectedCompIds] = useState<string[]>([]);
  const [selectedConnId, setSelectedConnId] = useState<string | null>(null);
  const [selectedConnIds, setSelectedConnIds] = useState<string[]>([]);
  const [selectedWireSegments, setSelectedWireSegments] = useState<WireSegmentRef[]>([]);
  const [gridSize, setGridSize] = useState<GridSizePx>(settings.defaultGridSize);
  const [snapToGrid, setSnapToGrid] = useState<boolean>(settings.defaultSnapToGrid);
  const [showPinLabels, setShowPinLabels] = useState<boolean>(settings.showPinLabels);
  const [plcEditorCompId, setPlcEditorCompId] = useState<string | null>(null);
  const [mcuEditorCompId, setMcuEditorCompId] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState(
    'Ready — Drag parts onto the canvas or press F5 to simulate.'
  );

  const [leftTab, setLeftTab] = useState<'symbols' | 'files' | 'notes'>('symbols');
  const [noteTitle, setNoteTitle] = useState<string>(() => {
    try {
      return (typeof window !== 'undefined' ? localStorage.getItem('sword_note_title') : null) || 'Chapter 01 — Mechatronics & Motion';
    } catch {
      return 'Chapter 01 — Mechatronics & Motion';
    }
  });
  const [noteContent, setNoteContent] = useState<string>(() => {
    try {
      return (typeof window !== 'undefined' ? localStorage.getItem('sword_note_content') : null) || `Newton's Second Law:
\\[ F = ma \\]

Where:
- F = Force (N)
- m = Mass (kg)
- a = Acceleration (m/s²)

Ohm's Law:
\\[ V = IR \\]
`;
    } catch {
      return `Newton's Second Law:
\\[ F = ma \\]

Where:
- F = Force (N)
- m = Mass (kg)
- a = Acceleration (m/s²)

Ohm's Law:
\\[ V = IR \\]
`;
    }
  });

  useEffect(() => {
    try {
      if (typeof window !== 'undefined') {
        localStorage.setItem('sword_note_title', noteTitle);
        localStorage.setItem('sword_note_content', noteContent);
      }
    } catch {
      // Ignore storage errors in restricted iframe/SSR environments
    }
  }, [noteTitle, noteContent]);
  const [viewMode, setViewMode] = useState<WorkspaceViewMode>('2d');
  const [preHardwareContext, setPreHardwareContext] = useState<WorkspacePanelSnapshot | null>(null);
  const [hardwareTargetId, setHardwareTargetId] = useState<string | null>(null);
  const [graphOpen, setGraphOpen] = useState(false);
  const [graphMounted, setGraphMounted] = useState(false);
  useEffect(() => {
    if (graphOpen) setGraphMounted(true);
  }, [graphOpen]);
  const [logsOpen, setLogsOpen] = useState(false);
  const [simLogs, setSimLogs] = useState<SimLogEntry[]>([
    {
      id: 'init-1',
      timestamp: Date.now() - 2000,
      level: 'status',
      category: 'system',
      message: 'MechaSim simulation engine initialized successfully.',
    },
    {
      id: 'init-2',
      timestamp: Date.now() - 1000,
      level: 'status',
      category: 'solver',
      message: 'Network solver and multi-domain coupled physics pipeline ready.',
    },
  ]);

  const appendSimLog = useCallback(
    (level: 'status' | 'warning' | 'error', category: 'solver' | 'electrical' | 'fluid' | 'plc' | 'mcu' | 'system', message: string) => {
      setSimLogs((prev) => [
        {
          id: `log-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
          timestamp: Date.now(),
          level,
          category,
          message,
        },
        ...prev.slice(0, 499),
      ]);
    },
    []
  );

  const handleClearLogs = useCallback(() => {
    setSimLogs([]);
    soundFX.toggle();
  }, []);

  const handleExportLogs = useCallback(() => {
    const header = `# MechaSim Simulation Logs (${new Date().toISOString()})`;
    const body =
      simLogs.length > 0
        ? simLogs
            .map(
              (l) =>
                `[${new Date(l.timestamp).toISOString()}] [${l.level.toUpperCase()}] [${l.category.toUpperCase()}] ${l.message}`
            )
            .join('\n')
        : '[INFO] No simulation log events recorded yet.';
    const blob = new Blob([`${header}\n${body}\n`], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const filename = `mechasim-simulation-logs-${new Date().toISOString().slice(0, 10)}.txt`;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    soundFX.toggle();
    setStatusMsg(`Exported simulation logs: ${filename}`);
  }, [simLogs]);

  const [scopeOpen, setScopeOpen] = useState(false);
  const [heatMapEnabled, setHeatMapEnabled] = useState(false);
  const [heatMapFocus, setHeatMapFocus] = useState<HeatMapFocus>('all');
  const [scopeProbes, setScopeProbes] = useState<ScopeProbeMarker[]>([]);
  const [lastSnappedProbeEvent, setLastSnappedProbeEvent] = useState<{
    probeId: string;
    channelSlot: number;
    token: number;
  } | null>(null);
  const [focusedScopeCompEvent, setFocusedScopeCompEvent] = useState<{
    compId: string;
    layoutMode?: 'overlay' | 'stacked' | 'fft';
    token: number;
  } | null>(null);
  const scopeProbesRef = useRef<ScopeProbeMarker[]>(scopeProbes);
  scopeProbesRef.current = scopeProbes;
  const probeEventTokenRef = useRef(0);
  const [roadmapOpen, setRoadmapOpen] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [cheatSheetOpen, setCheatSheetOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [learnOpen, setLearnOpen] = useState(false);
  const [partsListOpen, setPartsListOpen] = useState(false);
  const [cadModalOpen, setCadModalOpen] = useState(false);
  const [spicePcbTab, setSpicePcbTab] = useState<SpicePcbWorkbenchTab>('spice');
  const [spiceConfig, setSpiceConfig] = useState<SpiceEditorAnalysisConfig>(() =>
    createDefaultSpiceAnalysisConfig()
  );
  const [spiceRunning, setSpiceRunning] = useState(false);
  const [spiceProgress, setSpiceProgress] = useState(0);
  const [spiceLastRun, setSpiceLastRun] = useState<SpiceSimulationRunResult | null>(null);
  const [savedSpiceOp, setSavedSpiceOp] = useState<Record<string, number> | null>(null);
  const [spiceProbeMode, setSpiceProbeMode] = useState(false);
  const [waveformWindowOpen, setWaveformWindowOpen] = useState(false);
  const [probedTraceIds, setProbedTraceIds] = useState<string[]>([]);
  const [hiddenTraceIds, setHiddenTraceIds] = useState<string[]>([]);
  const spiceAbortRef = useRef<AbortController | null>(null);
  const [externalKiCadPcb, setExternalKiCadPcb] = useState<{
    name: string;
    layout: PcbLayoutResult;
    seq: number;
  } | null>(null);
  const [ecadBridgeOpen, setEcadBridgeOpen] = useState(false);
  const [ecadBridgeTab, setEcadBridgeTab] = useState<EcadInteropTab>('export');
  const [powerAnalysisOpen, setPowerAnalysisOpen] = useState(false);
  const [powerAnalysisMounted, setPowerAnalysisMounted] = useState(false);
  useEffect(() => {
    if (powerAnalysisOpen) setPowerAnalysisMounted(true);
  }, [powerAnalysisOpen]);
  const [virtualInstrumentOpen, setVirtualInstrumentOpen] = useState(false);
  const [virtualInstrumentCompId, setVirtualInstrumentCompId] = useState<string | null>(null);
  const [presetsOpen, setPresetsOpen] = useState(false);
  const [fileMenuOpen, setFileMenuOpen] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [moreSubmenu, setMoreSubmenu] = useState<MoreSubmenuId>(null);
  const [clockTime, setClockTime] = useState<string>(() =>
    new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false })
  );
  const [sensorTemplates, setSensorTemplates] = useState<Record<string, SensorTemplateOverride>>({});
  const [partSnapshots, setPartSnapshots] = useState<PartSnapshotTemplate[]>(() =>
    loadPartSnapshotsFromStorage()
  );
  const [symbolDragArmed, setSymbolDragArmed] = useState(false);
  const [draggingSymbol, setDraggingSymbol] = useState<{
    symbolId: string;
    clientX: number;
    clientY: number;
    rotation: number;
  } | null>(null);
  const pendingSymbolDragRef = useRef<{
    symbolId: string;
    startX: number;
    startY: number;
  } | null>(null);
  const draggingSymbolRef = useRef(draggingSymbol);
  draggingSymbolRef.current = draggingSymbol;

  const svgRef = useRef<SVGSVGElement | null>(null);
  const fitAfterPcbComponentAddRef = useRef(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const presetsMenuRef = useRef<HTMLDivElement | null>(null);
  const fileMenuRef = useRef<HTMLDivElement | null>(null);
  const moreMenuRef = useRef<HTMLDivElement | null>(null);
  const validationPopoverRef = useRef<HTMLDivElement | null>(null);
  const resizeDragRef = useRef<{ side: 'left' | 'right'; startX: number; startWidth: number } | null>(null);
  const plcMemoryRef = useRef<PLCMemory | null>(null);
  const cameraStartedBySimulationRef = useRef(false);
  const simStepIfActiveRef = useRef<
    (nextComps: CircuitComponent[], nextConns: CircuitConnection[]) => void
  >(() => {});
  const fsSyncRef = useRef<
    (nextComps: CircuitComponent[], nextConns: CircuitConnection[]) => void
  >(() => {});
  const loadFromFsRef = useRef<(data: CircuitData, mode: SimMode) => void>(() => {});
  const loadPlcFromFsRef = useRef<(program: PLCProgram, nodeId: string) => void>(() => {});
  const skipNextPlcSyncRef = useRef(false);

  // Apply UI theme & persist workspace settings (preserving pre-Hardware panel preferences while in Hardware mode)
  useEffect(() => {
    document.documentElement.setAttribute('data-ui-theme', settings.uiTheme);
    if (viewMode === 'hardware' && preHardwareContext) {
      saveWorkspaceSettings({
        ...settings,
        leftPanelOpen: preHardwareContext.leftPanelOpen,
        rightPanelOpen: preHardwareContext.rightPanelOpen,
      });
    } else {
      saveWorkspaceSettings(settings);
    }
  }, [settings, viewMode, preHardwareContext]);

  // Subtle status-bar digital clock (updates every second)
  useEffect(() => {
    const tick = () => {
      setClockTime(
        new Date().toLocaleTimeString([], {
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
          hour12: false,
        })
      );
    };
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, []);

  // Close top dropdown popovers when clicking outside
  useEffect(() => {
    if (!fileMenuOpen && !moreMenuOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (fileMenuOpen && fileMenuRef.current && target && !fileMenuRef.current.contains(target)) {
        setFileMenuOpen(false);
      }
      if (moreMenuOpen && moreMenuRef.current && target && !moreMenuRef.current.contains(target)) {
        setMoreMenuOpen(false);
        setMoreSubmenu(null);
      }
    };
    window.addEventListener('pointerdown', onPointerDown);
    return () => window.removeEventListener('pointerdown', onPointerDown);
  }, [fileMenuOpen, moreMenuOpen]);

  // Pointer drag resizing for left & right panels
  useEffect(() => {
    if (!resizingSide) return;
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';

    const onPointerMove = (e: PointerEvent) => {
      const drag = resizeDragRef.current;
      if (!drag) return;
      const delta = e.clientX - drag.startX;
      if (drag.side === 'left') {
        const nextW = clampPanelWidth(drag.startWidth + delta, LEFT_PANEL_MIN, LEFT_PANEL_MAX);
        setSettings((prev) => (prev.leftPanelWidth === nextW ? prev : { ...prev, leftPanelWidth: nextW }));
      } else {
        const nextW = clampPanelWidth(drag.startWidth - delta, RIGHT_PANEL_MIN, RIGHT_PANEL_MAX);
        setSettings((prev) => (prev.rightPanelWidth === nextW ? prev : { ...prev, rightPanelWidth: nextW }));
      }
    };

    const stopResize = () => {
      resizeDragRef.current = null;
      setResizingSide(null);
    };

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', stopResize);
    window.addEventListener('pointercancel', stopResize);
    return () => {
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', stopResize);
      window.removeEventListener('pointercancel', stopResize);
    };
  }, [resizingSide]);

  const selectSingleComp = useCallback((id: string | null) => {
    setSelectedCompId(id);
    setSelectedCompIds(id ? [id] : []);
    if (id) {
      setSelectedConnId(null);
      setSelectedConnIds([]);
      setSelectedWireSegments([]);
    }
  }, []);

  const selectMultiComps = useCallback((ids: string[]) => {
    setSelectedCompIds(ids);
    setSelectedCompId(ids.length > 0 ? ids[ids.length - 1] : null);
    if (ids.length > 0) {
      setSelectedConnId(null);
      setSelectedConnIds([]);
      setSelectedWireSegments([]);
    }
  }, []);

  const selectSingleConn = useCallback((id: string | null) => {
    setSelectedConnId(id);
    setSelectedConnIds(id ? [id] : []);
    setSelectedWireSegments([]);
    if (id) {
      setSelectedCompId(null);
      setSelectedCompIds([]);
    }
  }, []);

  const selectMixedItems = useCallback(
    (selection: { compIds: string[]; connIds: string[]; wireSegments?: WireSegmentRef[] }) => {
      const normalized = normalizeMixedSelection(selection);
      setSelectedCompIds(normalized.compIds);
      setSelectedCompId(normalized.primaryCompId);
      setSelectedConnIds(normalized.connIds);
      setSelectedConnId(normalized.primaryConnId);
      setSelectedWireSegments(normalized.wireSegments);
    },
    []
  );

  // 1. History & circuit editing manager (Undo/Redo + pure geometry/wire/property mutations)
  const history = useHistoryManager({
    initial: {
      components: initialPreset.data.components,
      connections: initialPreset.data.connections,
    },
    onStatus: setStatusMsg,
    onSelectComp: selectSingleComp,
    onSelectConn: selectSingleConn,
    onCircuitMutated: (nextComps, nextConns) => {
      simStepIfActiveRef.current(nextComps, nextConns);
      fsSyncRef.current(nextComps, nextConns);
    },
  });
  const { components, connections, presentRef } = history;
  const costingSummary = useMemo(() => buildComponentCostingSummary(components), [components]);

  // 2. Simulation lifecycle manager (fixed-timestep loop, playback & Recharts telemetry + Displacement-Step)
  const sim = useSimulationLifecycle({
    components,
    connections,
    simMode,
    scopeProbes,
    externalPlcMemoryRef: plcMemoryRef,
    hardwareRealism: settings.hardwareRealism,
    onMasterLightingReset: () => {
      history.resetLightingControllers({ recordHistory: false });
    },
    onStatus: setStatusMsg,
  });
  simStepIfActiveRef.current = sim.stepIfActive;

  useEffect(() => {
    if (sim.simRunning) {
      appendSimLog('status', 'solver', 'Simulation started / running.');
    } else {
      appendSimLog('status', 'solver', 'Simulation paused / stopped.');
    }
  }, [sim.simRunning, appendSimLog]);

  // 3. Circuit diagnostics & JSON schema import validation
  const validation = useCircuitValidation(components, connections, simMode);

  // 4. Canvas viewport (zoom, pan, cursor coordinates & Fit View)
  const getViewportComponents = useCallback(() => presentRef.current.components, [presentRef]);
  const viewport = useViewport(svgRef, getViewportComponents);
  const autoFitViewportOnResize = useRef(true);
  const lastViewportSize = useRef<{ width: number; height: number } | null>(null);

  const handleViewportFit = useCallback(() => {
    autoFitViewportOnResize.current = true;
    viewport.fitView();
  }, [viewport.fitView]);
  const handleViewportZoomChange = useCallback((zoom: number, pan: { x: number; y: number }) => {
    autoFitViewportOnResize.current = false;
    viewport.handleZoomChange(zoom, pan);
  }, [viewport.handleZoomChange]);
  const handleViewportZoomIn = useCallback(() => {
    autoFitViewportOnResize.current = false;
    viewport.zoomIn();
  }, [viewport.zoomIn]);
  const handleViewportZoomOut = useCallback(() => {
    autoFitViewportOnResize.current = false;
    viewport.zoomOut();
  }, [viewport.zoomOut]);
  const handleViewportPanChange = useCallback((pan: { x: number; y: number }) => {
    autoFitViewportOnResize.current = false;
    viewport.setPan(pan);
  }, [viewport.setPan]);

  useEffect(() => {
    const svg = svgRef.current;
    if (!svg || typeof ResizeObserver === 'undefined') return;
    let frame = 0;
    const observer = new ResizeObserver(([entry]) => {
      if (!entry) return;
      const { width, height } = entry.contentRect;
      if (width <= 0 || height <= 0) return;
      const previous = lastViewportSize.current;
      if (previous && Math.abs(previous.width - width) < 1 && Math.abs(previous.height - height) < 1) return;
      lastViewportSize.current = { width, height };
      if (autoFitViewportOnResize.current) {
        window.cancelAnimationFrame(frame);
        frame = window.requestAnimationFrame(viewport.fitView);
      }
    });
    observer.observe(svg);
    return () => {
      observer.disconnect();
      window.cancelAnimationFrame(frame);
    };
  }, [viewport.fitView]);

  useEffect(() => {
    if (viewMode !== 'split' || components.length === 0) return;
    // Wait for the split pane and its SVG to finish layout before measuring it.
    const frame = window.requestAnimationFrame(() => {
      window.requestAnimationFrame(handleViewportFit);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [viewMode, components.length, handleViewportFit]);

  // 5. Actual FluidSIM Filesystem (.prj workspace, .ct multi-document tabs, CAD model store)
  const fs = useProjectFilesystem({
    onOpenCircuit: (data, mode) => loadFromFsRef.current(data, mode),
    onOpenPlc: (program, nodeId) => loadPlcFromFsRef.current(program, nodeId),
    onStatus: setStatusMsg,
    fileSettings: settings.fileSettings,
    enabledAddons: settings.enabledAddons,
  });
  const saveActivePcbDocument = useCallback((document: PcbDocument) => {
    if (fs.project.activeTabId) {
      const sourceCircuitId = fs.project.activeTabId;
      fs.savePcbDocument(sourceCircuitId, { ...document, sourceCircuitId });
    }
  }, [fs.project.activeTabId, fs.savePcbDocument]);
  fsSyncRef.current = (nextComps, nextConns) => fs.syncActiveCircuit(nextComps, nextConns, simMode);

  loadFromFsRef.current = (data: CircuitData, mode: SimMode) => {
    sim.resetSim(true);
    const rebuilt = rebuildConnections(data.components, data.connections, gridSize);
    history.reset({ components: data.components, connections: rebuilt });
    setCircuitName(data.name || 'Untitled Circuit');
    setSimMode(mode);
    setActiveDomain(inferCircuitDomain(data.components, mode));
    const firstMcu = data.components.find((c) => MCU_TYPES.has(c.type));
    const initialSelectedId = firstMcu?.id ?? data.components[0]?.id;
    selectMixedItems({
      compIds: initialSelectedId ? [initialSelectedId] : [],
      connIds: [],
      wireSegments: [],
    });
    setHardwareTargetId(firstMcu?.id ?? null);
    setMcuEditorCompId((prev) => (prev ? (firstMcu?.id ?? null) : null));
    setPlcEditorCompId(null);
    setScopeProbes([]);
    fs.setSelectedCadId(null);
    window.setTimeout(handleViewportFit, 30);
  };

  // Sync structural edits (place, drag, wire, delete, undo/redo) back to active .ct node
  const prevCompsRef = useRef(components);
  const prevConnsRef = useRef(connections);
  useEffect(() => {
    if (prevCompsRef.current !== components || prevConnsRef.current !== connections) {
      prevCompsRef.current = components;
      prevConnsRef.current = connections;
      fs.syncActiveCircuit(components, connections, simMode, true);
    }
  }, [components, connections, simMode, fs.syncActiveCircuit]);

  // 6. IEC 61131-3 PLC Ladder Controller coupled to live 2D/3D simulation
  const plc = usePlcController({
    components,
    simSnapshot: sim.simSnapshot,
    simRunning: sim.simRunning,
    onDriveValve: (compId, valvePos, actuated) => {
      history.updateProperties(compId, { valve_pos: valvePos, actuated });
    },
    onDriveComponent: history.updateProperties,
    onStatus: setStatusMsg,
  });
  plcMemoryRef.current = plc.memory;

  const [plcActiveTab, setPlcActiveTab] = useState<PlcSubTab>('ladder');
  const [plcSelectedNodeId, setPlcSelectedNodeId] = useState<string | null>(null);
  const [plcWatchOpen, setPlcWatchOpen] = useState(true);

  loadPlcFromFsRef.current = (program: PLCProgram) => {
    skipNextPlcSyncRef.current = true;
    plc.resetPlc();
    plc.setProgram(program);
    setPlcSelectedNodeId(program.rungs[0] ? findFirstLeafNodeId(program.rungs[0].root) : null);
    setPlcActiveTab('ladder');
  };

  const prevPlcProgramRef = useRef(plc.program);
  useEffect(() => {
    if (prevPlcProgramRef.current !== plc.program) {
      prevPlcProgramRef.current = plc.program;
      if (skipNextPlcSyncRef.current) {
        skipNextPlcSyncRef.current = false;
        return;
      }
      fs.syncActivePlc(plc.program, true);
    }
  }, [plc.program, fs.syncActivePlc]);

  const plcSelectedNodeLabel = useMemo(() => {
    if (!plcSelectedNodeId) return null;
    for (const rung of plc.program.rungs) {
      const node = findNodeInTree(rung.root, plcSelectedNodeId);
      if (node && node.kind !== 'SERIES' && node.kind !== 'PARALLEL') {
        return `${node.kind} (${node.address})`;
      }
    }
    return null;
  }, [plc.program, plcSelectedNodeId]);

  const handleInsertPlcElement = useCallback(
    (kind: PlcLibraryElementKind) => {
      const { nextProgram, insertedNodeId } = insertPlcElementIntoProgram(
        plc.program,
        kind,
        plcSelectedNodeId
      );
      plc.setProgram(nextProgram);
      setPlcSelectedNodeId(insertedNodeId);
      setPlcActiveTab('ladder');
    },
    [plc, plcSelectedNodeId]
  );

  const handleInsertPlcMacro = useCallback(
    (macroId: string) => {
      const { nextProgram, firstInsertedNodeId } = insertPlcMacroIntoProgram(
        plc.program,
        macroId
      );
      plc.setProgram(nextProgram);
      if (firstInsertedNodeId) setPlcSelectedNodeId(firstInsertedNodeId);
      setPlcActiveTab('ladder');
    },
    [plc]
  );

  const handleAddPlcRung = useCallback(() => {
    const nextRung = createEmptyRung(plc.program.rungs.length);
    plc.setProgram({
      ...plc.program,
      rungs: [...plc.program.rungs, nextRung],
    });
    setPlcSelectedNodeId(findFirstLeafNodeId(nextRung.root));
    setPlcActiveTab('ladder');
  }, [plc]);

  const handleNewBlankPlc = useCallback(() => {
    const plcCount = Object.values(fs.project.nodes).filter((n) => n.kind === 'plc').length;
    const blank = createBlankPlcProgram(`Custom PLC ${plcCount + 1}`);
    fs.createNewPlcFile('Blank PLC', blank, undefined, { plcSaved: false });
    soundFX.place();
  }, [fs]);

  const isTopBarRunning = viewMode === 'plc' ? plc.plcRunning : sim.simRunning;

  useEffect(() => {
    if (sim.simRunning || !cameraStartedBySimulationRef.current) return;
    if (cameraStreamBus.getState().status === 'live') cameraStreamBus.stopCamera();
    cameraStartedBySimulationRef.current = false;
  }, [sim.simRunning]);

  useEffect(() => () => {
    if (cameraStartedBySimulationRef.current && cameraStreamBus.getState().status === 'live') {
      cameraStreamBus.stopCamera();
    }
  }, []);

  const ensureCameraPreviewForRun = useCallback(() => {
    const hasConnectedCameraPreview =
      components.some((component) => component.type === 'esp32_cam') &&
      components.some((component) => component.type === 'oled_ssd1306' && Boolean(component.properties.camera_view));
    if (!hasConnectedCameraPreview || cameraStreamBus.getState().status === 'live') return;

    cameraStartedBySimulationRef.current = true;
    // getUserMedia must be requested from the Run button's user gesture.
    void cameraStreamBus.startCamera();
  }, [components]);

  const handleTopBarToggleRun = useCallback(() => {
    if (viewMode === 'plc') {
      if (plc.plcRunning) {
        plc.stopPlc();
        if (sim.simRunning) sim.toggleSim();
      } else {
        plc.startPlc();
        if (!sim.simRunning) {
          ensureCameraPreviewForRun();
          sim.toggleSim();
        }
      }
    } else {
      if (!sim.simRunning) ensureCameraPreviewForRun();
      sim.toggleSim();
    }
  }, [viewMode, sim, plc, ensureCameraPreviewForRun]);

  const handleTopBarReset = useCallback(() => {
    sim.resetSim();
    if (viewMode === 'plc' || plc.plcRunning) {
      plc.resetPlc();
    }
  }, [viewMode, sim, plc]);

  useEffect(() => {
    soundFX.enabled = soundEnabled;
  }, [soundEnabled]);

  // Dismiss Examples dropdown and Circuit Diagnostics popover on outside click
  useEffect(() => {
    if (!presetsOpen && !validation.validationOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (presetsOpen && presetsMenuRef.current && !presetsMenuRef.current.contains(target)) {
        setPresetsOpen(false);
      }
      if (
        validation.validationOpen &&
        validationPopoverRef.current &&
        !validationPopoverRef.current.contains(target)
      ) {
        validation.closeValidation();
      }
    };
    window.addEventListener('pointerdown', onPointerDown);
    return () => window.removeEventListener('pointerdown', onPointerDown);
  }, [presetsOpen, validation]);

  const handleUpdateSensorTemplate = useCallback(
    (symbolId: string, override: SensorTemplateOverride | null) => {
      setSensorTemplates((prev) => {
        if (!override) {
          const next = { ...prev };
          delete next[symbolId];
          return next;
        }
        return { ...prev, [symbolId]: override };
      });
    },
    []
  );

  useEffect(() => {
    savePartSnapshotsToStorage(partSnapshots);
  }, [partSnapshots]);

  const handleSavePartSnapshot = useCallback(
    (comp: CircuitComponent, snapshotName: string, notes?: string) => {
      setPartSnapshots((prev) => {
        const created = createPartSnapshotFromComponent(
          comp,
          snapshotName,
          notes,
          prev.map((s) => s.id)
        );
        return upsertPartSnapshot(prev, created);
      });
      soundFX.place();
      setStatusMsg(`Saved part snapshot "${snapshotName}" to Symbol Library`);
    },
    []
  );

  const handleDeletePartSnapshot = useCallback(
    (snapshotId: string) => {
      const target = partSnapshots.find((s) => s.id === snapshotId);
      setPartSnapshots((prev) => removePartSnapshot(prev, snapshotId));
      if (activeSymbolId === `snapshot:${snapshotId}`) {
        setActiveSymbolId(target?.baseType ?? null);
      }
      if (target) {
        setStatusMsg(`Removed part snapshot "${target.name}"`);
      }
    },
    [partSnapshots, activeSymbolId]
  );

  const handlePlaceSymbol = useCallback(
    (symbolId: string, pt: Point, keepPlacing = false, rotation = 0) => {
      const snapId = decodeSnapshotSymbolId(symbolId);
      if (snapId) {
        const snap = partSnapshots.find((s) => s.id === snapId);
        if (snap) {
          if (snap.subcircuit && snap.subcircuit.components.length > 0) {
            const placed = instantiateSubcircuitAtPoint(
              snap.subcircuit,
              pt,
              presentRef.current.components,
              presentRef.current.connections,
              gridSize,
              snapToGrid
            );
            history.commit({
              components: placed.components,
              connections: placed.connections,
            });
            setSelectedCompIds(placed.addedCompIds);
            setSelectedCompId(placed.addedCompIds[0] ?? null);
            setSelectedConnIds(placed.addedConnIds);
            setSelectedConnId(null);
            soundFX.place();
            setStatusMsg(
              `Placed "${snap.name}" (${placed.addedCompIds.length} parts, ${placed.addedConnIds.length} wires)`
            );
            if (!keepPlacing) {
              setActiveTool('select');
            }
            return;
          }
          const placedName = buildPlacedNameForSnapshot(snap.name, presentRef.current.components);
          history.placeSymbol(
            snap.baseType,
            pt,
            gridSize,
            snapToGrid,
            { ...snap.properties },
            placedName,
            rotation
          );
          if (!keepPlacing) {
            setActiveTool('select');
          }
          return;
        }
      }
      const tplOverride = sensorTemplates[symbolId]?.defaults;
      history.placeSymbol(symbolId, pt, gridSize, snapToGrid, tplOverride, undefined, rotation);
      if (!keepPlacing) {
        setActiveTool('select');
      }
    },
    [history, gridSize, snapToGrid, sensorTemplates, partSnapshots]
  );

  const symbolDragContextRef = useRef({
    zoom: viewport.zoom,
    pan: viewport.pan,
    setCursorPos: viewport.setCursorPos,
    gridSize,
    snapToGrid,
    viewMode,
    handlePlaceSymbol,
  });
  symbolDragContextRef.current = {
    zoom: viewport.zoom,
    pan: viewport.pan,
    setCursorPos: viewport.setCursorPos,
    gridSize,
    snapToGrid,
    viewMode,
    handlePlaceSymbol,
  };

  const handleStartSymbolDrag = useCallback((symbolId: string, clientX: number, clientY: number) => {
    pendingSymbolDragRef.current = { symbolId, startX: clientX, startY: clientY };
    setSymbolDragArmed(true);
  }, []);

  useEffect(() => {
    if (!symbolDragArmed) return;

    const cleanupDrag = () => {
      pendingSymbolDragRef.current = null;
      draggingSymbolRef.current = null;
      setDraggingSymbol(null);
      setSymbolDragArmed(false);
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
    };

    const updateCanvasCursor = (clientX: number, clientY: number) => {
      const ctx = symbolDragContextRef.current;
      if (ctx.viewMode !== '2d' && ctx.viewMode !== 'split') return;
      const svgEl = svgRef.current;
      if (!svgEl) return;
      const rect = svgEl.getBoundingClientRect();
      if (
        clientX >= rect.left &&
        clientX <= rect.right &&
        clientY >= rect.top &&
        clientY <= rect.bottom
      ) {
        const sx = (clientX - rect.left - ctx.pan.x) / ctx.zoom;
        const sy = (clientY - rect.top - ctx.pan.y) / ctx.zoom;
        ctx.setCursorPos({ x: Math.round(sx), y: Math.round(sy) });
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      const curDrag = draggingSymbolRef.current;
      if (!curDrag) {
        const pending = pendingSymbolDragRef.current;
        if (!pending) return;
        if (Math.hypot(e.clientX - pending.startX, e.clientY - pending.startY) <= 5) {
          return;
        }
        const active = {
          symbolId: pending.symbolId,
          clientX: e.clientX,
          clientY: e.clientY,
          rotation: 0,
        };
        draggingSymbolRef.current = active;
        setDraggingSymbol(active);
        setActiveSymbolId(pending.symbolId);
        document.body.style.cursor = 'grabbing';
        document.body.style.userSelect = 'none';
        updateCanvasCursor(e.clientX, e.clientY);
        return;
      }

      const next = {
        symbolId: curDrag.symbolId,
        clientX: e.clientX,
        clientY: e.clientY,
        rotation: curDrag.rotation,
      };
      draggingSymbolRef.current = next;
      setDraggingSymbol(next);
      updateCanvasCursor(e.clientX, e.clientY);
    };

    const onPointerUp = (e: PointerEvent) => {
      const curDrag = draggingSymbolRef.current;
      if (curDrag) {
        const ctx = symbolDragContextRef.current;
        const svgEl = svgRef.current;
        if (svgEl && (ctx.viewMode === '2d' || ctx.viewMode === 'split')) {
          const rect = svgEl.getBoundingClientRect();
          if (
            e.clientX >= rect.left &&
            e.clientX <= rect.right &&
            e.clientY >= rect.top &&
            e.clientY <= rect.bottom
          ) {
            const sx = (e.clientX - rect.left - ctx.pan.x) / ctx.zoom;
            const sy = (e.clientY - rect.top - ctx.pan.y) / ctx.zoom;
            // Pass raw scene coordinates so placeSymbol performs a single exact snap
            // on (pt - size/2), guaranteeing 1:1 parity with the snapped ghost preview.
            ctx.handlePlaceSymbol(curDrag.symbolId, { x: sx, y: sy }, false, curDrag.rotation);
          }
        }
      }
      cleanupDrag();
    };

    const onKeyDown = (e: KeyboardEvent) => {
      const curDrag = draggingSymbolRef.current;
      if (!curDrag) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopImmediatePropagation();
        cleanupDrag();
        return;
      }
      if ((e.key === 'r' || e.key === 'R') && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        e.stopImmediatePropagation();
        const delta = e.shiftKey ? 270 : 90;
        const next = { ...curDrag, rotation: (curDrag.rotation + delta) % 360 };
        draggingSymbolRef.current = next;
        setDraggingSymbol(next);
      }
    };

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', cleanupDrag);
    window.addEventListener('blur', cleanupDrag);
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', cleanupDrag);
      window.removeEventListener('blur', cleanupDrag);
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [symbolDragArmed]);

  const handleCreateWire = useCallback(
    (from: WorldPort, to: WorldPort, options?: WireRouteOptions) => {
      history.createWire(from, to, gridSize, options);
    },
    [history, gridSize]
  );

  const handleDeleteComp = useCallback(
    (id: string) => {
      const attachedConnIds = new Set(
        presentRef.current.connections
          .filter((c) => c.from_component === id || c.to_component === id)
          .map((c) => c.id)
      );
      history.deleteComp(id);
      setSelectedCompIds((prev) => prev.filter((item) => item !== id));
      setSelectedConnIds((prev) => prev.filter((cid) => !attachedConnIds.has(cid)));
      setSelectedWireSegments((prev) => prev.filter((s) => !attachedConnIds.has(s.connId)));
      if (selectedCompId === id) setSelectedCompId(null);
      if (selectedConnId && attachedConnIds.has(selectedConnId)) setSelectedConnId(null);
      if (plcEditorCompId === id) setPlcEditorCompId(null);
      if (mcuEditorCompId === id) setMcuEditorCompId(null);
      setScopeProbes((prev) =>
        prev.map((p) => (p.connId && attachedConnIds.has(p.connId) ? { ...p, connId: null } : p))
      );
    },
    [history, presentRef, selectedCompId, selectedConnId, plcEditorCompId, mcuEditorCompId]
  );

  const handleDeleteConn = useCallback(
    (id: string) => {
      history.deleteConn(id);
      setSelectedConnIds((prev) => prev.filter((item) => item !== id));
      setSelectedWireSegments((prev) => prev.filter((s) => s.connId !== id));
      if (selectedConnId === id) setSelectedConnId(null);
      setScopeProbes((prev) =>
        prev.map((p) => (p.connId === id ? { ...p, connId: null } : p))
      );
    },
    [history, selectedConnId]
  );

  const handleDeleteSelection = useCallback(
    (compIds: string[], connIds: string[]) => {
      const compSet = new Set(compIds);
      const removedConnSet = new Set(connIds);
      for (const c of presentRef.current.connections) {
        if (compSet.has(c.from_component) || compSet.has(c.to_component)) {
          removedConnSet.add(c.id);
        }
      }
      history.deleteSelection(compIds, connIds);
      selectMixedItems({ compIds: [], connIds: [], wireSegments: [] });
      setPlcEditorCompId((cur) => (cur && compSet.has(cur) ? null : cur));
      setMcuEditorCompId((cur) => (cur && compSet.has(cur) ? null : cur));
      setScopeProbes((prev) =>
        prev.map((p) => (p.connId && removedConnSet.has(p.connId) ? { ...p, connId: null } : p))
      );
    },
    [history, presentRef, selectMixedItems]
  );

  const resolveConnDefaultMetric = useCallback(
    (conn: CircuitConnection | undefined): ScopeProbeMetric => {
      if (!conn) return simMode === 'electrical' ? 'voltage' : 'pressure';
      const cs = sim.simSnapshot?.connectionStates[conn.id];
      if (cs?.domain === 'fluid') return 'pressure';
      if (cs?.domain === 'electrical' || cs?.domain === 'digital') return 'voltage';
      const fc = presentRef.current.components.find((c) => c.id === conn.from_component);
      const dom = fc ? SYMBOL_MAP[fc.type]?.domain : undefined;
      return dom === 'electrical' || dom === 'digital' ? 'voltage' : 'pressure';
    },
    [simMode, sim.simSnapshot, presentRef]
  );

  const handlePlaceWireProbe = useCallback(
    (slotIdx: 0 | 1 | 2 | 3) => {
      const existing = scopeProbesRef.current.find((p) => p.channelSlot === slotIdx);
      if (existing) {
        probeEventTokenRef.current += 1;
        setLastSnappedProbeEvent({
          probeId: existing.id,
          channelSlot: slotIdx,
          token: probeEventTokenRef.current,
        });
        setStatusMsg(`CH${slotIdx + 1} probe active — drag its pin onto any circuit wire to isolate signal`);
        return;
      }

      const activeConns = presentRef.current.connections;
      const selConn = selectedConnId ? activeConns.find((c) => c.id === selectedConnId) : undefined;
      const centerPt = {
        x: Math.round((-viewport.pan.x + 360) / viewport.zoom),
        y: Math.round((-viewport.pan.y + 220) / viewport.zoom),
      };
      const nearSnap = !selConn
        ? findNearestPointOnConnections(centerPt, activeConns, 120 / viewport.zoom, gridSize, false)
        : null;

      const targetConn = selConn ?? nearSnap?.conn;
      const pos = selConn
        ? getPolylineMidpoint(selConn.points) ?? centerPt
        : nearSnap
          ? nearSnap.pos
          : centerPt;

      const probeId = `probe_ch${slotIdx + 1}`;
      const newProbe: ScopeProbeMarker = {
        id: probeId,
        channelSlot: slotIdx,
        label: `CH${slotIdx + 1}`,
        connId: targetConn ? targetConn.id : null,
        x: pos.x,
        y: pos.y,
        metric: resolveConnDefaultMetric(targetConn),
      };

      setScopeProbes((prev) => [...prev.filter((p) => p.channelSlot !== slotIdx), newProbe]);
      probeEventTokenRef.current += 1;
      setLastSnappedProbeEvent({
        probeId,
        channelSlot: slotIdx,
        token: probeEventTokenRef.current,
      });
      setViewMode((m) => (m === 'plc' || m === '3d' ? 'split' : m));
      setStatusMsg(
        targetConn
          ? `Clipped CH${slotIdx + 1} probe onto wire — drag pin anywhere on schematic to isolate other wires`
          : `Placed CH${slotIdx + 1} probe on canvas — drag pin onto any wire to snap & isolate signal`
      );
    },
    [selectedConnId, presentRef, viewport.pan.x, viewport.pan.y, viewport.zoom, gridSize, resolveConnDefaultMetric]
  );

  const handleMoveProbeLive = useCallback(
    (
      probeId: string,
      x: number,
      y: number,
      snapConnId: string | null,
      suggestedMetric?: ScopeProbeMetric
    ) => {
      const prevProbe = scopeProbesRef.current.find((p) => p.id === probeId);
      setScopeProbes((prev) =>
        prev.map((p) => {
          if (p.id !== probeId) return p;
          let nextMetric = p.metric;
          if (suggestedMetric && snapConnId && p.connId !== snapConnId) {
            const isElecMetric = p.metric === 'voltage' || p.metric === 'current';
            const wantsElecMetric = suggestedMetric === 'voltage' || suggestedMetric === 'current';
            if (isElecMetric !== wantsElecMetric) {
              nextMetric = suggestedMetric;
            }
          }
          return { ...p, x, y, connId: snapConnId, metric: nextMetric };
        })
      );
      if (prevProbe && snapConnId && prevProbe.connId !== snapConnId) {
        probeEventTokenRef.current += 1;
        setLastSnappedProbeEvent({
          probeId,
          channelSlot: prevProbe.channelSlot,
          token: probeEventTokenRef.current,
        });
      }
    },
    []
  );

  const handleAddProbeOnConn = useCallback(
    (connId: string, pos: Point) => {
      const cur = scopeProbesRef.current;
      const usedSlots = new Set(cur.map((p) => p.channelSlot));
      const freeSlot = ([0, 1, 2, 3] as const).find((s) => !usedSlots.has(s)) ?? 0;
      const conn = presentRef.current.connections.find((c) => c.id === connId);
      const probeId = `probe_ch${freeSlot + 1}`;
      const newProbe: ScopeProbeMarker = {
        id: probeId,
        channelSlot: freeSlot,
        label: `CH${freeSlot + 1}`,
        connId,
        x: pos.x,
        y: pos.y,
        metric: resolveConnDefaultMetric(conn),
      };
      setScopeProbes((prev) => [...prev.filter((p) => p.channelSlot !== freeSlot), newProbe]);
      probeEventTokenRef.current += 1;
      setLastSnappedProbeEvent({
        probeId,
        channelSlot: freeSlot,
        token: probeEventTokenRef.current,
      });
      setScopeOpen(true);
      setStatusMsg(`CH${freeSlot + 1} oscilloscope probe clipped to wire`);
    },
    [presentRef, resolveConnDefaultMetric]
  );

  const handleChangeProbeMetric = useCallback((probeId: string, metric: ScopeProbeMetric) => {
    setScopeProbes((prev) => prev.map((p) => (p.id === probeId ? { ...p, metric } : p)));
  }, []);

  const handleCycleProbeMetric = useCallback(
    (probeId: string) => {
      setScopeProbes((prev) =>
        prev.map((p) => {
          if (p.id !== probeId) return p;
          const dom = p.connId ? sim.simSnapshot?.connectionStates[p.connId]?.domain : undefined;
          const nextMetric: ScopeProbeMetric =
            dom === 'fluid'
              ? p.metric === 'pressure'
                ? 'flow'
                : 'pressure'
              : p.metric === 'voltage'
                ? 'current'
                : 'voltage';
          return { ...p, metric: nextMetric };
        })
      );
    },
    [sim.simSnapshot]
  );

  const handleRemoveProbe = useCallback((probeId: string) => {
    setScopeProbes((prev) => prev.filter((p) => p.id !== probeId));
  }, []);

  const handleDeleteSelected = useCallback(() => {
    const compTargets =
      selectedCompIds.length > 0 ? selectedCompIds : selectedCompId ? [selectedCompId] : [];
    const connTargets =
      selectedConnIds.length > 0 ? selectedConnIds : selectedConnId ? [selectedConnId] : [];
    if (compTargets.length === 0 && connTargets.length === 0) return;
    if (compTargets.length === 1 && connTargets.length === 0) {
      handleDeleteComp(compTargets[0]);
    } else if (connTargets.length === 1 && compTargets.length === 0) {
      handleDeleteConn(connTargets[0]);
    } else {
      handleDeleteSelection(compTargets, connTargets);
    }
  }, [
    selectedCompIds,
    selectedCompId,
    selectedConnIds,
    selectedConnId,
    handleDeleteComp,
    handleDeleteConn,
    handleDeleteSelection,
  ]);

  const handleRotateSelected = useCallback(
    (deltaDeg = 90) => {
      if (selectedCompIds.length > 1) {
        history.rotateComps(selectedCompIds, deltaDeg);
      } else if (selectedCompId) {
        history.rotateComp(selectedCompId, deltaDeg);
      }
    },
    [selectedCompIds, selectedCompId, history]
  );

  const handleDuplicateSelection = useCallback(
    (compIds: string[]) => {
      if (compIds.length === 0) return;
      if (compIds.length === 1) {
        history.duplicateComp(compIds[0]);
        return;
      }
      const res = history.duplicateSelection(compIds);
      if (res.compIds.length > 0) {
        selectMixedItems({ compIds: res.compIds, connIds: res.connIds, wireSegments: [] });
        fs.setSelectedCadId(null);
      }
    },
    [history, selectMixedItems, fs]
  );

  const handleDuplicateSelected = useCallback(() => {
    const targets =
      selectedCompIds.length > 0 ? selectedCompIds : selectedCompId ? [selectedCompId] : [];
    handleDuplicateSelection(targets);
  }, [selectedCompIds, selectedCompId, handleDuplicateSelection]);

  const handleLoadPreset = (presetId: string) => {
    const preset = CIRCUIT_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    const presetNodeId = `ct_${preset.id}`;
    if (fs.project.nodes[presetNodeId]) {
      fs.openCircuitTab(presetNodeId);
    } else {
      fs.openPresetTabs([preset.id], preset.id);
    }
    if (preset.recommendedDomain) {
      setActiveDomain(preset.recommendedDomain);
      if (preset.recommendedDomain === 'all') {
        setSimMode('master');
      }
    }
    setPresetsOpen(false);
    setStatusMsg(`Loaded example: ${preset.title}`);
  };

  const handleOpenAllPneumaticLabs = () => {
    fs.openPresetTabs(
      PNEUMATIC_CONTROL_PRESET_IDS,
      'pneu_counter_pulse_batch',
      'Opened all 8 Pneumatic Control Operations labs in tabs'
    );
    setActiveDomain('pneumatic');
    setSimMode('pneumatic');
    setPresetsOpen(false);
  };

  const pneumaticControlPresets = useMemo(
    () =>
      PNEUMATIC_CONTROL_PRESET_IDS.map((id) => CIRCUIT_PRESETS.find((p) => p.id === id)).filter(
        (p): p is (typeof CIRCUIT_PRESETS)[number] => Boolean(p)
      ),
    []
  );

  const otherCircuitPresets = useMemo(() => {
    const pneuSet = new Set<string>(PNEUMATIC_CONTROL_PRESET_IDS);
    return CIRCUIT_PRESETS.filter((p) => !pneuSet.has(p.id));
  }, []);

  const handleNewCircuit = () => {
    const count = Object.values(fs.project.nodes).filter((n) => n.kind === 'circuit').length;
    const ext = settings.fileSettings.defaultCircuitFormat;
    fs.createNewCircuitFile(`circuit_${count + 1}${ext}`, simMode);
    soundFX.place();
  };

  const handleSaveJSON = useCallback(() => {
    const { components: curComps, connections: curConns } = presentRef.current;
    const payload: CircuitData = {
      name: circuitName,
      mode: simMode,
      components: curComps,
      connections: curConns,
    };
    fs.downloadActiveCtFile(payload);
    if (settings.fileSettings.autoBackupOnSave && settings.enabledAddons.project_snapshots) {
      setSnapshots(createProjectSnapshot(fs.project, `Auto Backup · ${circuitName}`));
    }
    soundFX.place();
  }, [circuitName, simMode, presentRef, fs, settings.fileSettings.autoBackupOnSave, settings.enabledAddons.project_snapshots]);

  const handleSaveToDiskHandle = useCallback(() => {
    const { components: curComps, connections: curConns } = presentRef.current;
    void fs.saveActiveToDiskHandle({
      name: circuitName,
      mode: simMode,
      components: curComps,
      connections: curConns,
    });
    soundFX.place();
  }, [circuitName, simMode, presentRef, fs]);

  const handleMountLocalFolder = useCallback(async () => {
    const win = window as unknown as {
      showDirectoryPicker?: () => Promise<{
        name: string;
        values: () => AsyncIterable<{ kind: 'file' | 'directory'; name: string; getFile?: () => Promise<File> }>;
      }>;
    };
    if (typeof win.showDirectoryPicker === 'function') {
      try {
        const dirHandle = await win.showDirectoryPicker();
        const collected: File[] = [];
        for await (const entry of dirHandle.values()) {
          if (entry.kind === 'file' && entry.getFile) {
            collected.push(await entry.getFile());
          }
        }
        if (collected.length > 0) {
          const dt = new DataTransfer();
          for (const f of collected.slice(0, 40)) {
            dt.items.add(f);
          }
          await fs.importFilesFromDisk(dt.files);
          setLeftTab('files');
          setSettings((prev) => ({ ...prev, leftPanelOpen: true }));
          setStatusMsg(`Mounted local folder "${dirHandle.name}" (${collected.length} files scanned)`);
        } else {
          setStatusMsg(`Mounted folder "${dirHandle.name}" — no supported circuit/CAD files found`);
        }
        return;
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
      }
    }
    fileInputRef.current?.click();
  }, [fs]);

  const handleCreateSnapshot = useCallback(() => {
    if (!settings.enabledAddons.project_snapshots) {
      setStatusMsg('Enable "Workspace Revision Snapshots" in Add-ons Manager to capture snapshots.');
      return;
    }
    const next = createProjectSnapshot(fs.project);
    setSnapshots(next);
    setStatusMsg(`Saved workspace snapshot (${next.length} stored)`);
  }, [fs.project, settings.enabledAddons.project_snapshots]);

  const handleRestoreSnapshot = useCallback(
    (snapshotId: string) => {
      const target = snapshots.find((s) => s.id === snapshotId);
      if (!target) return;
      fs.replaceProject(target.project, `Restored snapshot "${target.label}"`);
      setLeftTab('files');
      setSettings((prev) => ({ ...prev, leftPanelOpen: true }));
    },
    [snapshots, fs]
  );

  const handleDeleteSnapshot = useCallback((snapshotId: string) => {
    setSnapshots(deleteProjectSnapshot(snapshotId));
  }, []);

  const handleChangeTheme = useCallback((theme: UiThemeId) => {
    setSettings((prev) => ({ ...prev, uiTheme: theme }));
    const meta = UI_THEMES.find((t) => t.id === theme);
    if (meta) setStatusMsg(`Switched UI theme to ${meta.label}`);
  }, []);

  const handleTogglePinLabels = useCallback(() => {
    const next = !showPinLabels;
    setShowPinLabels(next);
    setSettings((prev) => ({ ...prev, showPinLabels: next }));
    setStatusMsg(next ? 'Component pin labels shown' : 'Component pin labels hidden');
  }, [showPinLabels]);

  const handleUpdateKeybindings = useCallback((nextKeybindings: KeybindingMap) => {
    setSettings((prev) => ({ ...prev, keybindings: nextKeybindings }));
    setStatusMsg('Updated keyboard shortcut customization');
  }, []);

  const handleResetKeybindings = useCallback(() => {
    setSettings((prev) => ({ ...prev, keybindings: { ...DEFAULT_KEYBINDINGS } }));
    setStatusMsg('Restored default keyboard shortcuts');
  }, []);

  const handleOpenSettings = useCallback((tab: SettingsModalTab = 'ui') => {
    setSettingsTab(tab);
    setSettingsOpen(true);
  }, []);

  const handleApplyPvOverrides = useCallback(
    (patch: PvCircuitApplyPatch) => {
      const { components: curComps, connections: curConns } = presentRef.current;
      const nextComps = curComps.map((c) => {
        const nm = `${c.id} ${c.name}`.toLowerCase();
        if (c.type === 'vfd_drive' && String(c.properties.inverter_mode ?? '') === 'spwm_full_bridge') {
          return {
            ...c,
            properties: {
              ...c.properties,
              spwm_scheme: patch.scheme,
              freq_hz: patch.f1Hz,
              fs_khz: patch.fsKhz,
              dead_time_us: patch.deadTimeUs,
              dead_time_comp: Boolean(patch.deadTimeComp),
              mod_index: patch.ma,
              filter_enabled: patch.filterEnabled,
              load_mode: patch.loadMode,
              dc_bus_v: patch.vdc,
            },
          };
        }
        if ((c.type === 'dc_supply' || c.type === 'battery') && (nm.includes('pv') || nm.includes('dc'))) {
          return { ...c, properties: { ...c.properties, voltage: patch.vdc, running: true } };
        }
        if (c.type === 'dpdt_switch' && nm.includes('filter')) {
          return { ...c, properties: { ...c.properties, actuated: patch.filterEnabled } };
        }
        if (c.type === 'spdt_switch' && nm.includes('load')) {
          return { ...c, properties: { ...c.properties, actuated: patch.loadMode === 'B' } };
        }
        return c;
      });
      history.commit({ components: nextComps, connections: curConns });
      setStatusMsg(
        `Applied PV inverter parameters (${patch.scheme.toUpperCase()}, Vdc=${patch.vdc}V, Load ${patch.loadMode}, LC ${patch.filterEnabled ? 'ON' : 'Bypass'})`
      );
    },
    [presentRef, history]
  );

  const handleUpdateHardwareRealism = useCallback((nextRealism: HardwareRealismConfig) => {
    setSettings((prev) => ({ ...prev, hardwareRealism: nextRealism }));
    const presetMeta = REALISM_PRESETS.find((p) => p.id === nextRealism.preset);
    setStatusMsg(
      nextRealism.enabled
        ? `Hardware realism: ${presetMeta?.shortLabel ?? 'Custom'} (bias ${nextRealism.globalBiasPct >= 0 ? '+' : ''}${nextRealism.globalBiasPct}%, ±${nextRealism.globalTolerancePct}%)`
        : 'Hardware realism: Ideal benchmark (±0%)'
    );
  }, []);

  const handleSwitchViewMode = useCallback(
    (targetMode: Exclude<WorkspaceViewMode, 'hardware'>) => {
      if (viewMode === 'hardware') {
        const restored = restoreWorkspaceContextFromHardware(
          {
            viewMode,
            leftPanelOpen: settings.leftPanelOpen,
            rightPanelOpen: settings.rightPanelOpen,
            leftTab,
            graphOpen,
            logsOpen,
            scopeOpen,
          },
          preHardwareContext,
          targetMode
        );
        setViewMode(restored.viewMode);
        setLeftTab(restored.leftTab);
        setGraphOpen(restored.graphOpen);
        setLogsOpen(restored.logsOpen);
        setScopeOpen(restored.scopeOpen);
        setSettings((prev) => ({
          ...prev,
          leftPanelOpen: restored.leftPanelOpen,
          rightPanelOpen: restored.rightPanelOpen,
        }));
        setPreHardwareContext(null);
      } else {
        setViewMode(targetMode);
      }
      // The schematic canvas is narrower in split view. Recompute zoom/pan
      // after React lays out the two panes so all components remain reachable.
      if (targetMode === 'split') {
        window.setTimeout(handleViewportFit, 40);
      }
    },
    [
      viewMode,
      settings.leftPanelOpen,
      settings.rightPanelOpen,
      leftTab,
      graphOpen,
      logsOpen,
      scopeOpen,
      preHardwareContext,
      handleViewportFit,
    ]
  );

  const handleBuildPlcTo2D = useCallback(
    (
      opts: Omit<BuildPlcDeploymentOptions, 'existingComponents' | 'existingConnections'>
    ) => {
      const built = buildPlcDeploymentFor2D({
        ...opts,
        existingComponents: components,
        existingConnections: connections,
      });
      history.commit({
        components: built.components,
        connections: built.connections,
      });
      if (built.recommendedSimMode) {
        setSimMode(built.recommendedSimMode);
      }
      selectSingleComp(built.plcId);
      setSelectedConnId(null);
      fs.setSelectedCadId(null);
      handleSwitchViewMode('2d');
      window.setTimeout(handleViewportFit, 40);
      setStatusMsg(built.summary);
    },
    [
      components,
      connections,
      history,
      selectSingleComp,
      fs,
      handleSwitchViewMode,
      handleViewportFit,
    ]
  );

  const handleReturnFromHardware = useCallback(() => {
    handleSwitchViewMode(preHardwareContext?.viewMode ?? '2d');
  }, [handleSwitchViewMode, preHardwareContext]);

  const handleOpenHardwareLab = useCallback(
    (compId?: string) => {
      if (compId) {
        setHardwareTargetId(compId);
      } else {
        const currentSelected = presentRef.current.components.find((c) => c.id === selectedCompId);
        if (currentSelected && MCU_TYPES.has(currentSelected.type)) {
          setHardwareTargetId(currentSelected.id);
        } else {
          const firstMcu = presentRef.current.components.find((c) => MCU_TYPES.has(c.type));
          if (firstMcu) {
            setHardwareTargetId(firstMcu.id);
          }
        }
      }
      const { snapshot, nextState } = enterHardwareWorkspaceContext(
        {
          viewMode,
          leftPanelOpen: settings.leftPanelOpen,
          rightPanelOpen: settings.rightPanelOpen,
          leftTab,
          graphOpen,
          logsOpen,
          scopeOpen,
        },
        preHardwareContext
      );
      setPreHardwareContext(snapshot);
      setViewMode(nextState.viewMode);
      setGraphOpen(nextState.graphOpen);
      setLogsOpen(nextState.logsOpen);
      setScopeOpen(nextState.scopeOpen);
      setSettings((prev) => ({
        ...prev,
        leftPanelOpen: nextState.leftPanelOpen,
        rightPanelOpen: nextState.rightPanelOpen,
      }));
    },
    [
      presentRef,
      selectedCompId,
      viewMode,
      settings.leftPanelOpen,
      settings.rightPanelOpen,
      leftTab,
      graphOpen,
      logsOpen,
      scopeOpen,
      preHardwareContext,
    ]
  );

  const handleToggleAddon = useCallback((addonId: FileSystemAddonId) => {
    const meta = FILE_SYSTEM_ADDONS.find((a) => a.id === addonId);
    if (meta?.required) return;
    setSettings((prev) => ({
      ...prev,
      enabledAddons: {
        ...prev.enabledAddons,
        [addonId]: !prev.enabledAddons[addonId],
      },
    }));
  }, []);

  const handleEnableAllAddons = useCallback(() => {
    setSettings((prev) => ({
      ...prev,
      enabledAddons: createDefaultEnabledAddons(),
    }));
    setStatusMsg('All 7 file-system add-ons enabled');
  }, []);

  const handleIncomingDiskFiles = useCallback(
    async (files: FileList | File[]) => {
      const allFiles = Array.from(files);
      if (allFiles.length === 0) return;

      const ecadFiles = allFiles.filter((f) => isEcadFileName(f.name));
      const otherFiles = allFiles.filter((f) => !isEcadFileName(f.name));

      for (const file of ecadFiles) {
        try {
          const text = await file.text();
          const parsed = parseEcadFileContent(text, file.name);
          if (parsed.kind === 'pcb') {
            setExternalKiCadPcb((prev) => ({
              name: parsed.boardTitle,
              layout: parsed.layout,
              seq: (prev?.seq ?? 0) + 1,
            }));
            handleSwitchViewMode('pcb');
            setStatusMsg(
              `Opened KiCad PCB "${parsed.boardTitle}" (${parsed.footprintCount} footprints, ${parsed.traceCount} tracks)`
            );
          } else {
            sim.resetSim(true);
            const rebuilt = rebuildConnections(
              parsed.circuit.components,
              parsed.circuit.connections,
              gridSize
            );
            history.commit({
              components: parsed.circuit.components,
              connections: rebuilt,
            });
            setCircuitName(parsed.circuit.name || file.name.replace(/\.[^.]+$/, ''));
            setSimMode('electrical');
            setActiveDomain('electrical');
            setSelectedCompId(parsed.circuit.components[0]?.id ?? null);
            setSelectedCompIds(
              parsed.circuit.components[0]?.id ? [parsed.circuit.components[0].id] : []
            );
            setSelectedConnId(null);
            setViewMode('2d');
            soundFX.toggle();
            setStatusMsg(
              `Imported ${parsed.componentCount} parts & ${rebuilt.length} wires from ${file.name}`
            );
          }
        } catch (err) {
          setStatusMsg(
            `Failed to import ${file.name}: ${err instanceof Error ? err.message : 'Invalid ECAD file'}`
          );
        }
      }

      if (otherFiles.length > 0) {
        const hasPlcFile = otherFiles.some((f) => f.name.toLowerCase().endsWith('.plc'));
        const res = await fs.importFilesFromDisk(otherFiles);
        if (res.importedCadIds.length > 0) {
          selectSingleComp(null);
          setSelectedConnId(null);
          handleSwitchViewMode('3d');
          setLeftTab('files');
        } else if (hasPlcFile) {
          handleSwitchViewMode('plc');
        }
      }
    },
    [fs, gridSize, history, handleSwitchViewMode, selectSingleComp, sim]
  );

  const handleOpenFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    await handleIncomingDiskFiles(files);
    e.target.value = '';
  };

  const handleCommitCadModel = useCallback(
    (model: ImportedCadModel, openIn3D: boolean) => {
      fs.addCadModel(model);
      selectSingleComp(null);
      setSelectedConnId(null);
      setLeftTab('files');
      if (openIn3D) handleSwitchViewMode('3d');
      soundFX.place();
    },
    [fs, selectSingleComp, handleSwitchViewMode]
  );

  const handleExportSVG = useCallback(() => {
    if (!settings.enabledAddons.telemetry_data_export) {
      setStatusMsg('Enable "Telemetry CSV & Vector SVG Exporter" in Add-ons Manager to export SVG.');
      return;
    }
    if (!svgRef.current) return;
    const raw = new XMLSerializer().serializeToString(svgRef.current);
    const blob = new Blob([raw], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${circuitName.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'circuit'}.svg`;
    a.click();
    URL.revokeObjectURL(url);
    setStatusMsg(`Exported ${a.download}`);
  }, [circuitName, settings.enabledAddons.telemetry_data_export]);

  const handleExportPng = useCallback(async () => {
    if (!svgRef.current) return;
    try {
      const res = await exportSvgElementToPng(svgRef.current, circuitName);
      setStatusMsg(`Exported high-res PNG (${res.widthPx}×${res.heightPx}): ${res.filename}`);
      appendSimLog('status', 'system', `Exported high-resolution PNG schematic: ${res.filename} (${res.widthPx}×${res.heightPx}px @ ${res.scale}x).`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to export PNG image.';
      setStatusMsg(msg);
      appendSimLog('error', 'system', `PNG export failed: ${msg}`);
    }
  }, [appendSimLog, circuitName]);

  // Global keyboard shortcuts (driven by customizable WorkspaceSettings.keybindings)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      const target = e.target as HTMLElement | null;
      const inInput =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      const triggered = resolveTriggeredShortcut(e, settings.keybindings);
      if (inInput) {
        const isFunctionHotkey =
          triggered &&
          (triggered.actionId === 'sim_toggle' ||
            triggered.actionId === 'sim_step' ||
            triggered.actionId === 'sim_reset' ||
            triggered.actionId === 'open_shortcuts') &&
          /^f\d{1,2}$/i.test(settings.keybindings[triggered.actionId]);
        if (!isFunctionHotkey) return;
      }

      if (triggered) {
        switch (triggered.actionId) {
          case 'open_shortcuts':
            e.preventDefault();
            setHelpOpen((o) => !o);
            return;
          case 'sim_toggle':
            e.preventDefault();
            handleTopBarToggleRun();
            return;
          case 'sim_step':
            e.preventDefault();
            if (viewMode === 'plc') plc.singleScan();
            else sim.stepSim();
            return;
          case 'sim_reset':
            e.preventDefault();
            handleTopBarReset();
            return;
          case 'undo':
            e.preventDefault();
            history.undo();
            return;
          case 'redo':
            e.preventDefault();
            history.redo();
            return;
          case 'save_circuit':
            e.preventDefault();
            if (viewMode === 'plc') {
              fs.saveActivePlc(undefined, plc.program);
              soundFX.place();
            } else {
              handleSaveJSON();
            }
            return;
          case 'duplicate_sel':
            e.preventDefault();
            handleDuplicateSelected();
            return;
          case 'select_all': {
            e.preventDefault();
            const cur = presentRef.current;
            selectMixedItems({
              compIds: cur.components.map((c) => c.id),
              connIds: cur.connections.map((c) => c.id),
              wireSegments: [],
            });
            fs.setSelectedCadId(null);
            setStatusMsg(
              `Selected all (${cur.components.length} components, ${cur.connections.length} wires)`
            );
            return;
          }
          case 'fit_view':
            e.preventDefault();
            handleViewportFit();
            return;
          case 'tool_select':
            setActiveTool('select');
            return;
          case 'tool_wire':
            setActiveTool('wire');
            return;
          case 'tool_place':
            setActiveTool('place');
            return;
          case 'tool_toggle':
            setActiveTool('toggle');
            return;
          case 'tool_annotate':
            setActiveTool('annotate');
            return;
          case 'tool_delete':
            setActiveTool('delete');
            return;
          case 'toggle_grid_snap':
            setSnapToGrid((s) => !s);
            return;
          case 'toggle_pin_labels':
            handleTogglePinLabels();
            return;
          case 'toggle_heat_map':
            setHeatMapEnabled((v) => !v);
            return;
          case 'rotate_cw':
            handleRotateSelected(triggered.shiftVariant ? -90 : 90);
            return;
          case 'delete_sel':
            handleDeleteSelected();
            return;
        }
      }

      if (!e.ctrlKey && !e.metaKey && !e.altKey && e.key === 'Escape') {
        setHelpOpen(false);
        setLearnOpen(false);
        setPartsListOpen(false);
        setCadModalOpen(false);
        setSettingsOpen(false);
        setAddonsOpen(false);
        setEcadBridgeOpen(false);
        setPowerAnalysisOpen(false);
        selectMixedItems({ compIds: [], connIds: [], wireSegments: [] });
        setPlcEditorCompId(null);
        setMcuEditorCompId(null);
        setPresetsOpen(false);
        setFileMenuOpen(false);
        setMoreMenuOpen(false);
        setMoreSubmenu(null);
        validation.closeValidation();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    settings.keybindings,
    sim,
    history,
    presentRef,
    fs,
    validation,
    viewport,
    handleSaveJSON,
    handleRotateSelected,
    handleDuplicateSelected,
    handleDeleteSelected,
    handleTogglePinLabels,
    selectMixedItems,
    viewMode,
    plc,
    handleTopBarToggleRun,
    handleTopBarReset,
  ]);

  const selectedComp = components.find((c) => c.id === selectedCompId) ?? null;
  const selectedConn = connections.find((c) => c.id === selectedConnId) ?? null;
  const selectedCadModel = fs.cadModels.find((m) => m.id === fs.selectedCadId) ?? null;
  const plcEditorComp = components.find((c) => c.id === plcEditorCompId) ?? null;
  const mcuEditorComp = components.find((c) => c.id === mcuEditorCompId) ?? null;

  const handleOpenInstrumentGraph = useCallback(
    (compId: string, target: 'scope' | 'fft' | 'graph' | 'panel' = 'scope') => {
      const comp = presentRef.current.components.find((c) => c.id === compId);
      selectSingleComp(compId);
      fs.setSelectedCadId(null);
      if (target === 'panel') {
        setVirtualInstrumentCompId(compId);
        setVirtualInstrumentOpen(true);
        setStatusMsg(`Opened Virtual Instrument Front Panel for ${comp?.name ?? compId}`);
      } else if (target === 'graph') {
        setGraphOpen(true);
        setStatusMsg(`Opened Telemetry Graph for ${comp?.name ?? compId}`);
      } else {
        probeEventTokenRef.current += 1;
        setScopeOpen(true);
        setFocusedScopeCompEvent({
          compId,
          layoutMode: target === 'fft' ? 'fft' : 'overlay',
          token: probeEventTokenRef.current,
        });
        setStatusMsg(
          target === 'fft'
            ? `Analyzing Harmonic FFT Spectrum & THD for ${comp?.name ?? compId}`
            : `Plotting ${comp?.name ?? compId} in 4-Channel Oscilloscope`
        );
      }
      soundFX.toggle();
    },
    [presentRef, selectSingleComp, fs]
  );
  const currentSpiceCircuitHash = useMemo(
    () => computeElectricalCircuitHash(components, connections),
    [components, connections]
  );

  const liveSpiceBuild = useMemo(
    () => buildUnifiedSpiceNetlist(circuitName, components, connections, spiceConfig),
    [circuitName, components, connections, spiceConfig]
  );

  const handleRunSpiceAnalysis = useCallback(
    async (openWindow = true) => {
      spiceAbortRef.current?.abort();
      const ctrl = new AbortController();
      spiceAbortRef.current = ctrl;
      let timedOut = false;
      const watchdog = window.setTimeout(() => {
        timedOut = true;
        ctrl.abort();
      }, 45_000);
      setSpiceRunning(true);
      setSpiceProgress(0);
      setStatusMsg(`Running SPICE ${spiceConfig.kind.toUpperCase()} solver on "${circuitName}"...`);
      try {
        const runRes = await runSpiceSimulationAsync(
          circuitName,
          components,
          connections,
          spiceConfig,
          {
            signal: ctrl.signal,
            onProgress: (pct) => setSpiceProgress(pct),
            savedOpNodeVoltages:
              spiceConfig.saveOperatingPoint && savedSpiceOp ? savedSpiceOp : undefined,
          }
        );
        if (ctrl.signal.aborted) {
          if (spiceAbortRef.current === ctrl) {
            setSpiceRunning(false);
            setSpiceProgress(0);
            setStatusMsg(
              timedOut
                ? 'SPICE simulation timed out after 45 seconds and was cancelled.'
                : 'SPICE simulation cancelled'
            );
          }
          return;
        }
        if (spiceAbortRef.current === ctrl) {
          setSpiceLastRun(runRes);
          if (spiceConfig.saveOperatingPoint && runRes.result.dcOp.converged) {
            setSavedSpiceOp(runRes.result.dcOp.nodeVoltages);
          }
          setSpiceRunning(false);
          setSpiceProgress(100);
          if (openWindow) setWaveformWindowOpen(true);
          if (runRes.result.errors.length > 0) {
            setStatusMsg(`SPICE error: ${runRes.result.errors[0]}`);
          } else {
            setStatusMsg(
              `SPICE ${runRes.result.kind.toUpperCase()} converged in ${runRes.result.iterations} Newton iterations (${runRes.elapsedMs.toFixed(0)} ms)`
            );
          }
        }
      } catch (err) {
        if (!ctrl.signal.aborted && spiceAbortRef.current === ctrl) {
          setSpiceRunning(false);
          setStatusMsg(
            `SPICE solver failure: ${err instanceof Error ? err.message : String(err)}`
          );
        }
      } finally {
        window.clearTimeout(watchdog);
      }
    },
    [circuitName, components, connections, spiceConfig, savedSpiceOp]
  );

  const handleCancelSpiceAnalysis = useCallback(() => {
    spiceAbortRef.current?.abort();
    setSpiceRunning(false);
    setStatusMsg('SPICE simulation cancelled');
  }, []);

  const ensureSpiceProbeTrace = useCallback(
    (traceIdsToAdd: string[], labelNote: string) => {
      setProbedTraceIds((prev) => {
        const next = [...prev];
        for (const id of traceIdsToAdd) {
          if (!next.includes(id)) next.push(id);
        }
        return next;
      });
      setHiddenTraceIds((prev) => prev.filter((id) => !traceIdsToAdd.includes(id)));
      setWaveformWindowOpen(true);
      setStatusMsg(labelNote);
      if (!spiceLastRun || spiceLastRun.circuitHash !== currentSpiceCircuitHash) {
        void handleRunSpiceAnalysis(true);
      }
    },
    [spiceLastRun, currentSpiceCircuitHash, handleRunSpiceAnalysis]
  );

  const handleSpiceProbeConn = useCallback(
    (connId: string) => {
      const build = spiceLastRun?.build ?? liveSpiceBuild;
      const spiceNet = build.connIdToSpiceNet[connId];
      if (!spiceNet) {
        setStatusMsg('Wire has no mapped electrical SPICE net (fluid hose or unconnected)');
        return;
      }
      if (spiceNet === '0') {
        setWaveformWindowOpen(true);
        setStatusMsg("Probed Ground Reference Node '0' (0.000 V)");
        return;
      }
      ensureSpiceProbeTrace([`node:${spiceNet}`], `Probed wire voltage V(${spiceNet}) relative to 0V`);
    },
    [spiceLastRun, liveSpiceBuild, ensureSpiceProbeTrace]
  );

  const handleSpiceProbeComp = useCallback(
    (compId: string) => {
      const build = spiceLastRun?.build ?? liveSpiceBuild;
      const mapping = build.compMap[compId];
      if (!mapping) {
        setStatusMsg('Component is non-electrical (fluid/mechanical) and has no SPICE branch');
        return;
      }
      if (!mapping.primaryRef) {
        setWaveformWindowOpen(true);
        setStatusMsg(`${mapping.compName}: Reference node 0 (0.000 V)`);
        return;
      }
      const ids = [`branch:${mapping.primaryRef}`, `devv:${mapping.primaryRef}`];
      ensureSpiceProbeTrace(
        ids,
        `Probed ${mapping.compName} (${mapping.primaryRef}): I(${mapping.primaryRef}) [${mapping.directionNote}] & V(${mapping.primaryRef})`
      );
    },
    [spiceLastRun, liveSpiceBuild, ensureSpiceProbeTrace]
  );

  const handleSpiceProbePort = useCallback(
    (compId: string, portLabel: string) => {
      const build = spiceLastRun?.build ?? liveSpiceBuild;
      const mapping = build.compMap[compId];
      if (!mapping) {
        setStatusMsg('Pin belongs to a non-electrical component and has no SPICE node');
        return;
      }
      const pinNode = mapping.pinToNode[portLabel];
      if (!pinNode) {
        setStatusMsg(`Pin ${mapping.compName}.${portLabel} has no mapped SPICE node`);
        return;
      }
      if (pinNode === '0') {
        setWaveformWindowOpen(true);
        setStatusMsg(`Probed pin ${mapping.compName}.${portLabel} -> Ground Node '0' (0.000 V)`);
        return;
      }
      ensureSpiceProbeTrace(
        [`node:${pinNode}`],
        `Probed pin ${mapping.compName}.${portLabel} -> V(${pinNode}) relative to 0V`
      );
    },
    [spiceLastRun, liveSpiceBuild, ensureSpiceProbeTrace]
  );

  const fileAcceptString = buildAcceptStringFromAddons(settings.enabledAddons);
  const enabledAddonsCount = FILE_SYSTEM_ADDONS.filter((a) => settings.enabledAddons[a.id]).length;
  const isHardwareView = viewMode === 'hardware';
  const isPcbView = viewMode === 'pcb';
  const isSpicePcbView = viewMode === 'spice_pcb';
  const isFullScreenToolView = isHardwareView || isPcbView || isSpicePcbView;
  const activePlcNode = fs.project.activePlcTabId
    ? fs.project.nodes[fs.project.activePlcTabId]
    : undefined;
  const headerDocLabel =
    viewMode === 'plc'
      ? activePlcNode?.plcSaved
        ? activePlcNode.name
        : activePlcNode
          ? `${activePlcNode.name} (Blank)`
          : 'Blank PLC'
      : circuitName;

  return (
    <div
      className="h-screen w-screen flex flex-col bg-[var(--fs-bg)] text-[var(--fs-text-1)] overflow-hidden"
      onDragOver={(e) => {
        if (e.dataTransfer?.types?.includes('Files')) {
          e.preventDefault();
        }
      }}
      onDrop={(e) => {
        if (e.dataTransfer?.files && e.dataTransfer.files.length > 0) {
          e.preventDefault();
          void handleIncomingDiskFiles(e.dataTransfer.files);
        }
      }}
    >
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept={fileAcceptString}
        onChange={handleOpenFile}
        className="hidden"
      />

      {/* Clean, Compact Header with Unified Control Toolbar */}
      <header className="h-11 shrink-0 bg-[var(--fs-surface)] border-b border-[var(--fs-border)] px-3 flex items-center justify-between gap-2 select-none">
        {/* Left: Brand Lockup & Active File Name */}
        <div className="flex items-center gap-2 min-w-0">
          <RoboSimLogoIcon className="w-7 h-7 shrink-0 rounded-md shadow-sm" size={28} />
          <div className="flex flex-col leading-none shrink-0">
            <span className="text-sm font-bold tracking-tight text-[var(--fs-text-1)] whitespace-nowrap">
              MechaSim
            </span>
            <span className="text-[10px] font-medium tracking-wide text-[var(--fs-text-3)] whitespace-nowrap mt-0.5">
              - Simulation to Creation
            </span>
          </div>
          <div className="hidden sm:block h-4 w-px bg-[var(--fs-border)] shrink-0" />
          <div className="hidden xl:flex items-center gap-1.5 min-w-0 max-w-[160px] xl:max-w-[230px]">
            <span
              title={headerDocLabel}
              className="text-xs font-medium text-[var(--fs-text-2)] truncate"
            >
              {headerDocLabel}
            </span>
            {fs.isAutoSaving && (
              <span
                role="status"
                aria-live="polite"
                data-testid="autosave-indicator"
                className="autosave-indicator inline-flex items-center gap-1 text-[11px] text-[var(--fs-text-4)] whitespace-nowrap shrink-0"
              >
                <Loader2 className="w-3 h-3 animate-spin shrink-0" aria-hidden="true" />
                <span>Saving...</span>
              </span>
            )}
          </div>
        </div>

        {/* Single Compact Header Toolbar (Project · Views · Edit · Simulation) */}
        <div
          data-testid="header-compact-toolbar"
          role="toolbar"
          aria-label="Primary Workspace Controls"
          className="flex items-center gap-1 px-1.5 py-0.5 bg-[var(--fs-input)] border border-[var(--fs-border)] rounded-lg shrink-0"
        >
          {/* Group 1: Project Files & Examples */}
          <div className="flex items-center gap-0.5">
            <div ref={fileMenuRef} className="relative">
              <button
                type="button"
                aria-expanded={fileMenuOpen}
                onClick={() => {
                  setFileMenuOpen((o) => !o);
                  setPresetsOpen(false);
                  setMoreMenuOpen(false);
                  setMoreSubmenu(null);
                }}
                className="flex items-center gap-1 px-2 py-1 text-xs font-medium text-[var(--fs-text-2)] hover:text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated)] rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <FileText className="w-3.5 h-3.5 shrink-0" />
                <span>File</span>
                <ChevronDown className="w-3 h-3 text-[var(--fs-text-4)]" />
              </button>
              {fileMenuOpen && (
                <div
                  data-testid="header-file-menu"
                  className="absolute left-0 top-full mt-1.5 w-60 bg-[var(--fs-surface)] border border-[var(--fs-border-strong)] rounded-lg shadow-2xl z-40 py-1 text-xs"
                >
                  <button
                    type="button"
                    onClick={() => {
                      setFileMenuOpen(false);
                      handleNewCircuit();
                    }}
                    className="w-full flex items-center gap-2 px-3 py-1.5 text-left text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated)] cursor-pointer whitespace-nowrap"
                  >
                    <FilePlus2 className="w-3.5 h-3.5 text-[var(--fs-text-3)] shrink-0" />
                    <span>New Circuit (.ct)</span>
                  </button>
                  <button
                    type="button"
                    data-testid="file-menu-new-plc"
                    onClick={() => {
                      setFileMenuOpen(false);
                      handleNewBlankPlc();
                      handleSwitchViewMode('plc');
                    }}
                    className="w-full flex items-center gap-2 px-3 py-1.5 text-left text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated)] cursor-pointer whitespace-nowrap"
                  >
                    <Cpu className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                    <span>New Blank PLC (.plc)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setFileMenuOpen(false);
                      fileInputRef.current?.click();
                    }}
                    className="w-full flex items-center justify-between gap-2 px-3 py-1.5 text-left text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated)] cursor-pointer whitespace-nowrap"
                  >
                    <span className="flex items-center gap-2">
                      <FolderOpen className="w-3.5 h-3.5 text-[var(--fs-text-3)] shrink-0" />
                      <span>Open File...</span>
                    </span>
                    <span className="font-mono text-[10px] text-[var(--fs-text-4)]">.ct / .plc / KiCad</span>
                  </button>
                  <button
                    type="button"
                    data-testid="file-menu-import-ecad"
                    onClick={() => {
                      setFileMenuOpen(false);
                      setEcadBridgeTab('import');
                      setEcadBridgeOpen(true);
                    }}
                    className="w-full flex items-center justify-between gap-2 px-3 py-1.5 text-left text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated)] cursor-pointer whitespace-nowrap"
                  >
                    <span className="flex items-center gap-2">
                      <Upload className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                      <span>Import KiCad / SPICE / EDIF...</span>
                    </span>
                  </button>
                  <button
                    type="button"
                    data-testid="file-menu-import-cad"
                    onClick={() => {
                      setFileMenuOpen(false);
                      setCadModalOpen(true);
                    }}
                    className="w-full flex items-center justify-between gap-2 px-3 py-1.5 text-left text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated)] cursor-pointer whitespace-nowrap"
                  >
                    <span className="flex items-center gap-2">
                      <Box className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                      <span>Import 3D CAD (.STEP / .STL)...</span>
                    </span>
                  </button>
                  <div className="my-1 border-t border-[var(--fs-border)]" />
                  <button
                    type="button"
                    onClick={() => {
                      setFileMenuOpen(false);
                      handleSaveJSON();
                    }}
                    className="w-full flex items-center gap-2 px-3 py-1.5 text-left text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated)] cursor-pointer whitespace-nowrap"
                  >
                    <Save className="w-3.5 h-3.5 text-[var(--fs-text-3)] shrink-0" />
                    <span>Save Circuit (.ct)</span>
                  </button>
                  <button
                    type="button"
                    data-testid="file-menu-save-plc"
                    onClick={() => {
                      setFileMenuOpen(false);
                      fs.saveActivePlc(undefined, plc.program);
                      fs.downloadActivePlcFile(plc.program);
                      soundFX.place();
                    }}
                    className="w-full flex items-center gap-2 px-3 py-1.5 text-left text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated)] cursor-pointer whitespace-nowrap"
                  >
                    <Save className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                    <span>Save PLC Design (.plc)</span>
                  </button>
                  <button
                    type="button"
                    data-testid="file-menu-export-ecad"
                    onClick={() => {
                      setFileMenuOpen(false);
                      setEcadBridgeTab('export');
                      setEcadBridgeOpen(true);
                    }}
                    className="w-full flex items-center justify-between gap-2 px-3 py-1.5 text-left text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated)] cursor-pointer whitespace-nowrap"
                  >
                    <span className="flex items-center gap-2">
                      <Download className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                      <span>Export KiCad / SPICE / EDIF...</span>
                    </span>
                  </button>
                </div>
              )}
            </div>

            <div ref={presetsMenuRef} className="relative">
              <button
                type="button"
                aria-expanded={presetsOpen}
                onClick={() => {
                  setPresetsOpen((o) => !o);
                  setFileMenuOpen(false);
                  setMoreMenuOpen(false);
                  setMoreSubmenu(null);
                }}
                className="flex items-center gap-1 px-2 py-1 text-xs font-medium text-[var(--fs-text-2)] hover:text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated)] rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Layers className="w-3.5 h-3.5 text-[var(--fs-accent-text)]" />
                <span>Examples</span>
                <ChevronDown className="w-3 h-3 text-[var(--fs-text-4)]" />
              </button>
              {presetsOpen && (
                <div className="absolute left-0 top-full mt-1.5 w-96 max-h-[72vh] overflow-y-auto bg-[var(--fs-surface)] border border-[var(--fs-border-strong)] rounded-lg shadow-2xl z-40 py-1.5">
                  <div className="px-3 py-2 border-b border-[var(--fs-border)] bg-[var(--fs-elevated)]/60 flex items-center justify-between gap-2">
                    <div>
                      <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--fs-accent-text)]">
                        Pneumatic Control Operations (8 Labs)
                      </div>
                      <div className="text-[10px] text-[var(--fs-text-3)]">
                        Direct, OR, AND, Speed, TON/TOF Timers, Counter, Pulse &amp; Air-Pilot
                      </div>
                    </div>
                    <button
                      type="button"
                      data-testid="open-all-pneu-labs-btn"
                      onClick={handleOpenAllPneumaticLabs}
                      className="px-2 py-1 text-[11px] font-semibold rounded bg-[var(--fs-accent-soft)] text-[var(--fs-accent-text)] border border-[var(--fs-accent-border)] hover:brightness-110 transition-all whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Open All 8
                    </button>
                  </div>
                  <div className="py-1 border-b border-[var(--fs-border)]">
                    {pneumaticControlPresets.map((preset) => (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => handleLoadPreset(preset.id)}
                        className="w-full text-left px-3.5 py-2 hover:bg-[var(--fs-elevated)] transition-colors cursor-pointer"
                      >
                        <div className="text-xs font-semibold text-[var(--fs-text-1)]">{preset.title}</div>
                        <div className="text-[11px] text-[var(--fs-text-3)] mt-0.5">{preset.subtitle}</div>
                      </button>
                    ))}
                  </div>
                  <div className="px-3.5 pt-2 pb-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--fs-text-4)]">
                    Other Starter Examples
                  </div>
                  {otherCircuitPresets.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => handleLoadPreset(preset.id)}
                      className="w-full text-left px-3.5 py-2 hover:bg-[var(--fs-elevated)] transition-colors cursor-pointer"
                    >
                      <div className="text-xs font-semibold text-[var(--fs-text-1)]">{preset.title}</div>
                      <div className="text-[11px] text-[var(--fs-text-3)] mt-0.5">{preset.subtitle}</div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="h-4 w-px bg-[var(--fs-border)] mx-0.5 shrink-0" />

          {/* Group 2: Workspace Mode Switcher */}
          <div role="group" aria-label="Workspace Views" className="flex items-center gap-0.5">
            <button
              type="button"
              onClick={() => handleSwitchViewMode('2d')}
              aria-pressed={viewMode === '2d'}
              className={`flex items-center gap-1 px-2 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
                viewMode === '2d'
                  ? 'bg-[var(--fs-accent-soft)] text-[var(--fs-accent-text)] border border-[var(--fs-accent-border)]'
                  : 'text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)] border border-transparent'
              }`}
            >
              <CircuitBoard className="w-3.5 h-3.5 shrink-0" />
              <span>2D</span>
            </button>
            <button
              type="button"
              onClick={() => handleSwitchViewMode('3d')}
              aria-pressed={viewMode === '3d'}
              className={`flex items-center gap-1 px-2 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
                viewMode === '3d'
                  ? 'bg-[var(--fs-accent-soft)] text-[var(--fs-accent-text)] border border-[var(--fs-accent-border)]'
                  : 'text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)] border border-transparent'
              }`}
            >
              <Box className="w-3.5 h-3.5 shrink-0" />
              <span>3D</span>
            </button>
            <button
              type="button"
              onClick={() => handleSwitchViewMode('split')}
              aria-pressed={viewMode === 'split'}
              title="Show the 2D schematic and 3D digital twin side by side"
              className={`flex items-center gap-1 px-2 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
                viewMode === 'split'
                  ? 'bg-[var(--fs-accent-soft)] text-[var(--fs-accent-text)] border border-[var(--fs-accent-border)]'
                  : 'text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)] border border-transparent'
              }`}
            >
              <Columns2 className="w-3.5 h-3.5 shrink-0" />
              <span>Split</span>
            </button>
            <button
              type="button"
              onClick={() => handleSwitchViewMode('plc')}
              aria-pressed={viewMode === 'plc'}
              className={`flex items-center gap-1 px-2 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
                viewMode === 'plc'
                  ? 'bg-[var(--fs-accent-soft)] text-[var(--fs-accent-text)] border border-[var(--fs-accent-border)] font-semibold'
                  : 'text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)] border border-transparent'
              }`}
            >
              <Cpu className="w-3.5 h-3.5 shrink-0" />
              <span>PLC</span>
            </button>
            <button
              type="button"
              onClick={() => handleOpenHardwareLab()}
              aria-pressed={viewMode === 'hardware'}
              title="Full-Screen Hardware IDE, Flasher & Live Experiment Workbench"
              className={`flex items-center gap-1 px-2 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
                viewMode === 'hardware'
                  ? 'bg-[var(--fs-accent-soft)] text-[var(--fs-accent-text)] border border-[var(--fs-accent-border)] font-semibold'
                  : 'text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)] border border-transparent'
              }`}
            >
              <Usb className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden xl:inline">Hardware</span>
            </button>
              <button
                type="button"
                data-testid="open-cheatsheet-modal-btn"
                onClick={() => setCheatSheetOpen(true)}
                title="Visual Keyboard Shortcuts Cheat Sheet & settings.keybindings Inspector"
                className="flex items-center gap-1 px-2 py-0.5 rounded border text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer bg-[var(--fs-elevated)] border-[var(--fs-border)] hover:bg-[var(--fs-elevated-hover)] text-[var(--fs-text-2)] hover:text-[var(--fs-text-1)]"
              >
                <Keyboard className="w-3 h-3 shrink-0" />
                <span className="hidden xl:inline">Shortcuts</span>
              </button>

            <button
              type="button"
              data-testid="header-open-pcb-btn"
              onClick={() => handleSwitchViewMode('pcb')}
              aria-pressed={viewMode === 'pcb'}
              title="Standalone PCB Board Design, DRC & Gerber Export Studio"
              className={`hidden sm:flex items-center gap-1 px-2 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
                viewMode === 'pcb'
                  ? 'bg-[var(--fs-accent-soft)] text-[var(--fs-accent-text)] border border-[var(--fs-accent-border)] font-semibold'
                  : 'text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)] border border-transparent'
              }`}
            >
              <Layers className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden xl:inline">PCB Studio</span>
            </button>
            <button
              type="button"
              data-testid="header-open-power-fft-btn"
              onClick={() => setPowerAnalysisOpen(true)}
              aria-pressed={powerAnalysisOpen}
              title="Power Electronics Harmonic FFT & PV Inverter Analyzer"
              className={`hidden sm:flex items-center gap-1 px-2 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
                powerAnalysisOpen
                  ? 'bg-[var(--fs-accent-soft)] text-[var(--fs-accent-text)] border border-[var(--fs-accent-border)] font-semibold'
                  : 'text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)] border border-transparent'
              }`}
            >
              <Activity className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden xl:inline">Power FFT</span>
            </button>
          </div>

          {/* Group 3: Canvas Edit & Domain Mode */}
          {!isFullScreenToolView && (
            <div className="hidden md:flex items-center gap-0.5">
              <div className="h-4 w-px bg-[var(--fs-border)] mx-0.5 shrink-0" />
              <ToolbarIconBtn icon={Undo2} title="Undo (Ctrl+Z)" disabled={!history.canUndo} onClick={history.undo} />
              <ToolbarIconBtn icon={Redo2} title="Redo (Ctrl+Y)" disabled={!history.canRedo} onClick={history.redo} />
              <select
                aria-label="Simulation mode"
                value={simMode}
                onChange={(e) => {
                  const m = e.target.value as SimMode;
                  setSimMode(m);
                  setActiveDomain(m === 'master' ? 'all' : m);
                }}
                className="ml-0.5 bg-[var(--fs-surface)] border border-[var(--fs-border)] text-[var(--fs-text-1)] text-xs rounded px-1.5 py-1 focus:outline-none focus:border-[var(--fs-accent)] cursor-pointer"
              >
                <option value="hydraulic">Hydraulic</option>
                <option value="pneumatic">Pneumatic</option>
                <option value="electrical">Electronics</option>
                <option value="master">All Systems (253)</option>
              </select>
            </div>
          )}

          <div className="h-4 w-px bg-[var(--fs-border)] mx-0.5 shrink-0" />

          {/* Group 4: Simulation Controls & Overflow Menu */}
          <div className="flex items-center gap-0.5">
            <button
              type="button"
              onClick={handleTopBarToggleRun}
              aria-label={isTopBarRunning ? 'Pause' : 'Run'}
              className={`flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                isTopBarRunning
                  ? 'bg-amber-600 hover:bg-amber-500 text-white'
                  : 'bg-[var(--fs-accent)] hover:bg-[var(--fs-accent-hover)] text-white'
              }`}
            >
              {isTopBarRunning ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
              <span className="hidden xl:inline">{isTopBarRunning ? 'Pause' : 'Run'}</span>
            </button>

            <ToolbarIconBtn
              icon={RotateCcw}
              title={viewMode === 'plc' ? 'Reset PLC & Simulation (F7)' : 'Reset Simulation (F7)'}
              onClick={handleTopBarReset}
            />

            <HeaderMoreMenu
              menuRef={moreMenuRef}
              open={moreMenuOpen}
              activeSubmenu={moreSubmenu}
              onToggleOpen={() => {
                setMoreMenuOpen((o) => {
                  if (o) setMoreSubmenu(null);
                  return !o;
                });
                setFileMenuOpen(false);
                setPresetsOpen(false);
              }}
              onCloseMenu={() => {
                setMoreMenuOpen(false);
                setMoreSubmenu(null);
              }}
              onToggleSubmenu={(sub) =>
                setMoreSubmenu((cur) => (cur === sub ? null : sub))
              }
              simSpeed={sim.simSpeed}
              onChangeSimSpeed={sim.setSimSpeed}
              onStepSim={sim.stepSim}
              settings={settings}
              onSelectRealismPreset={(val) =>
                handleUpdateHardwareRealism(
                  buildRealismConfigFromPreset(val, settings.hardwareRealism.seed)
                )
              }
              scopeOpen={scopeOpen}
              onToggleScope={() => setScopeOpen((o) => !o)}
              graphOpen={graphOpen}
              onToggleGraph={() => setGraphOpen((o) => !o)}
              heatMapEnabled={heatMapEnabled}
              onToggleHeatMap={() => setHeatMapEnabled((v) => !v)}
              logsOpen={logsOpen}
              onToggleLogs={() => setLogsOpen((o) => !o)}
              onOpenPartsList={() => setPartsListOpen(true)}
              onOpenCadModal={() => setCadModalOpen(true)}
              onOpenSpiceWorkbench={(tab) => {
                setSpicePcbTab(tab);
                handleSwitchViewMode('spice_pcb');
              }}
              onOpenPowerAnalysis={() => setPowerAnalysisOpen(true)}
              onOpenEcadBridge={(tab) => {
                setEcadBridgeTab(tab);
                setEcadBridgeOpen(true);
              }}
              onExportLogs={handleExportLogs}
              onExportSvg={handleExportSVG}
              onExportPng={() => void handleExportPng()}
              onExportPrj={fs.downloadProjectPrj}
              onChangeTheme={handleChangeTheme}
              onOpenSettings={handleOpenSettings}
              onOpenAddons={() => setAddonsOpen(true)}
              enabledAddonsCount={enabledAddonsCount}
              soundEnabled={soundEnabled}
              onToggleSound={() => setSoundEnabled((v) => !v)}
              onOpenLearn={() => setLearnOpen(true)}
              onOpenHelp={() => setHelpOpen(true)}
              onOpenAbout={() => setAboutOpen(true)}
            />
          </div>
        </div>
      </header>

      {/* Main 3-Pane CAD Workspace (Full-Screen when Hardware IDE is selected) */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        {/* Resizable & Removable Left Workbench Rail — Hidden in Hardware IDE and SPICE/PCB Studio */}
        {!isFullScreenToolView && settings.leftPanelOpen && (
          <>
            <aside
              style={{ width: settings.leftPanelWidth }}
              aria-label="Left Library and Explorer Panel"
              className="shrink-0 bg-[var(--fs-surface)] flex flex-col h-full min-h-0 overflow-hidden"
            >
              <div className="flex items-center gap-1 p-1.5 bg-[var(--fs-surface-alt)] border-b border-[var(--fs-border)] shrink-0">
                <div className="grid grid-cols-3 gap-1 flex-1 min-w-0">
                  <button
                    type="button"
                    onClick={() => setLeftTab('symbols')}
                    className={`flex items-center justify-center gap-1 py-1.5 text-[11px] font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                      leftTab === 'symbols'
                        ? 'bg-[var(--fs-accent)] text-white'
                        : 'text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated)]'
                    }`}
                  >
                    {viewMode === 'plc' ? (
                      <>
                        <Cpu className="w-3 h-3 shrink-0" />
                        <span className="truncate">PLC</span>
                      </>
                    ) : (
                      <>
                        <Shapes className="w-3 h-3 shrink-0" />
                        <span className="truncate">Symbols</span>
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => setLeftTab('notes')}
                    className={`flex items-center justify-center gap-1 py-1.5 text-[11px] font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                      leftTab === 'notes'
                        ? 'bg-[var(--fs-accent)] text-white'
                        : 'text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated)]'
                    }`}
                  >
                    <FileText className="w-3 h-3 shrink-0" />
                    <span className="truncate">Notes</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setLeftTab('files')}
                    className={`flex items-center justify-center gap-1 py-1.5 text-[11px] font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                      leftTab === 'files'
                        ? 'bg-[var(--fs-accent)] text-white'
                        : 'text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated)]'
                    }`}
                  >
                    <FolderTree className="w-3 h-3 shrink-0" />
                    <span className="truncate">Files</span>
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => setSettings((prev) => ({ ...prev, leftPanelOpen: false }))}
                  title="Close Left Panel (re-open from bottom bar)"
                  aria-label="Close Left Panel"
                  className="p-1.5 rounded text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated)] transition-colors shrink-0 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>

              {leftTab === 'notes' ? (
                <div className="flex-1 flex flex-col min-h-0 p-3 bg-[var(--fs-surface)] space-y-2.5 overflow-hidden">
                  <div className="flex items-center justify-between text-xs font-semibold text-[var(--fs-text-1)] border-b border-[var(--fs-border)] pb-1.5 shrink-0">
                    <span className="flex items-center gap-1.5">
                      <FileText className="w-3.5 h-3.5 text-[var(--fs-accent-text)]" />
                      <span>SwordNote Editor</span>
                    </span>
                    <span className="text-[10px] text-[var(--fs-text-4)] font-mono tabular-nums">Auto-Saved</span>
                  </div>
                  <input
                    type="text"
                    value={noteTitle}
                    onChange={(e) => setNoteTitle(e.target.value)}
                    placeholder="Chapter Title..."
                    aria-label="Note chapter title"
                    className="bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1.5 text-xs font-medium text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)] shrink-0"
                  />
                  <textarea
                    value={noteContent}
                    onChange={(e) => setNoteContent(e.target.value)}
                    placeholder="Type your notes, equations, or descriptions here (e.g., F = ma, V = IR)..."
                    aria-label="Note content editor"
                    className="flex-1 bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded p-2 text-xs font-mono text-[var(--fs-text-1)] resize-none focus:outline-none focus:border-[var(--fs-accent)] leading-relaxed"
                  />
                  <div className="text-[10px] text-[var(--fs-text-4)] italic shrink-0">
                    Interactive Learning: Write equations & notes side-by-side with live simulations.
                  </div>
                </div>
              ) : leftTab === 'symbols' ? (
                <div className="flex-1 min-h-0 overflow-hidden">
                  {viewMode === 'plc' ? (
                    <PlcLibraryPanel
                      selectedNodeLabel={plcSelectedNodeLabel}
                      activeTemplateName={plc.program.name}
                      onInsertElement={handleInsertPlcElement}
                      onInsertMacro={handleInsertPlcMacro}
                      onAddNewRung={handleAddPlcRung}
                      onNewBlankPlc={handleNewBlankPlc}
                      onLoadTemplate={(templateId) => {
                        plc.loadTemplate(templateId);
                        setPlcSelectedNodeId(null);
                        setPlcActiveTab('ladder');
                      }}
                    />
                  ) : (
                  <SymbolLibraryPanel
                    activeTool={activeTool}
                    onSelectTool={setActiveTool}
                    activeSymbolId={activeSymbolId}
                    onSelectSymbol={(symId) => {
                      setActiveSymbolId(symId);
                      const snapId = decodeSnapshotSymbolId(symId);
                      const snap = snapId ? partSnapshots.find((s) => s.id === snapId) : undefined;
                      if (snap) {
                        if (activeTool !== 'place') {
                          setStatusMsg(`Selected snapshot "${snap.name}" — drag onto canvas to place`);
                        }
                        return;
                      }
                      const def = SYMBOL_MAP[symId];
                      if (def && activeTool !== 'place') {
                        setStatusMsg(`Selected ${def.shortName} — drag onto canvas to place`);
                      }
                    }}
                    onStartSymbolDrag={handleStartSymbolDrag}
                    draggingSymbolId={draggingSymbol?.symbolId ?? null}
                    simRunning={sim.simRunning}
                    activeDomain={activeDomain}
                    onSelectDomain={(dom) => {
                      setActiveDomain(dom);
                      if (dom === 'hydraulic' || dom === 'pneumatic' || dom === 'electrical') {
                        setSimMode(dom);
                      } else if (dom === 'all') {
                        setSimMode('master');
                      }
                    }}
                    sensorTemplates={sensorTemplates}
                    onUpdateSensorTemplate={handleUpdateSensorTemplate}
                    partSnapshots={partSnapshots}
                    onDeletePartSnapshot={handleDeletePartSnapshot}
                    onOpenRoadmap={() => setRoadmapOpen(true)}
                    circuitComponents={components}
                    selectedComponentId={selectedCompId}
                    onSelectComponent={(compId) => {
                      selectSingleComp(compId);
                      setSelectedConnId(null);
                      fs.setSelectedCadId(null);
                      setActiveTool('select');
                    }}
                    favoriteSymbolIds={settings.favoriteSymbols}
                    onToggleFavoriteSymbol={(symId) =>
                      setSettings((prev) => ({
                        ...prev,
                        favoriteSymbols: prev.favoriteSymbols.includes(symId)
                          ? prev.favoriteSymbols.filter((id) => id !== symId)
                          : [...prev.favoriteSymbols, symId],
                      }))
                    }
                  />
                  )}
                </div>
              ) : (
                <ProjectExplorerPanel
                  project={fs.project}
                  dirtyTabIds={fs.dirtyTabIds}
                  dirtyPlcTabIds={fs.dirtyPlcTabIds}
                  selectedCadId={fs.selectedCadId}
                  filePickerAccept={fileAcceptString}
                  onClearRecentFiles={fs.clearRecentFiles}
                  onOpenCircuit={(nodeId) => {
                    fs.openCircuitTab(nodeId);
                    if (viewMode === 'plc') handleSwitchViewMode('2d');
                  }}
                  onOpenPlc={(nodeId) => {
                    fs.openPlcTab(nodeId);
                    handleSwitchViewMode('plc');
                  }}
                  onSelectCad={(cadId) => {
                    selectMixedItems({ compIds: [], connIds: [], wireSegments: [] });
                    fs.setSelectedCadId(cadId);
                    handleSwitchViewMode('3d');
                  }}
                  onToggleCadVisibility={(cadId) => {
                    fs.updateCadModel(cadId, (m) => ({ ...m, visible: !m.visible }));
                  }}
                  onCreateCircuit={(name, parentId) => fs.createNewCircuitFile(name, simMode, parentId)}
                  onCreatePlc={(name, parentId) => {
                    fs.createNewPlcFile(name, createBlankPlcProgram(name.replace(/\.plc$/i, '')), parentId, {
                      plcSaved: false,
                    });
                    handleSwitchViewMode('plc');
                  }}
                  onCreateFolder={fs.createNewFolder}
                  onRenameNode={(nodeId, newName) => {
                    fs.renameNode(nodeId, newName);
                    if (nodeId === fs.project.activeTabId) {
                      const cleanName = newName.trim().replace(/\.(ct|json|fct)$/i, '');
                      if (cleanName) setCircuitName(cleanName);
                    }
                  }}
                  onDuplicateNode={fs.duplicateNode}
                  onDeleteNode={fs.deleteNode}
                  onOpenCadModal={() => setCadModalOpen(true)}
                  onImportFiles={(files, folderId) => {
                    void fs.importFilesFromDisk(files, folderId).then((res) => {
                      if (res.importedCadIds.length > 0) {
                        selectMixedItems({ compIds: [], connIds: [], wireSegments: [] });
                        handleSwitchViewMode('3d');
                      }
                    });
                  }}
                  onExportPrj={fs.downloadProjectPrj}
                  onRenameProject={fs.renameProject}
                  onResetWorkspace={fs.resetToDefaultWorkspace}
                />
              )}
            </aside>

            {/* Left Panel Drag Resize Handle */}
            <div
              role="separator"
              aria-orientation="vertical"
              aria-label="Resize left panel"
              title="Drag to resize left panel · Double-click to reset width"
              onPointerDown={(e) => {
                e.preventDefault();
                resizeDragRef.current = {
                  side: 'left',
                  startX: e.clientX,
                  startWidth: settings.leftPanelWidth,
                };
                setResizingSide('left');
              }}
              onDoubleClick={() =>
                setSettings((prev) => ({ ...prev, leftPanelWidth: LEFT_PANEL_DEFAULT }))
              }
              className={`w-1 shrink-0 cursor-col-resize transition-colors select-none ${
                resizingSide === 'left'
                  ? 'bg-[var(--fs-accent)]'
                  : 'bg-[var(--fs-border)] hover:bg-[var(--fs-accent)]'
              }`}
            />
          </>
        )}

        <div className="flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden">
          {!isFullScreenToolView && (
            <DocumentTabBar
              mode={viewMode === 'plc' ? 'plc' : 'circuit'}
              project={fs.project}
              dirtyTabIds={fs.dirtyTabIds}
              dirtyPlcTabIds={fs.dirtyPlcTabIds}
              onSelectTab={(nodeId) => fs.openCircuitTab(nodeId)}
              onCloseTab={(nodeId) => fs.closeCircuitTab(nodeId)}
              onNewCircuitTab={handleNewCircuit}
              onSelectPlcTab={(nodeId) => fs.openPlcTab(nodeId)}
              onClosePlcTab={(nodeId) => fs.closePlcTab(nodeId)}
              onNewPlcTab={handleNewBlankPlc}
              onSavePlcTab={(fileName) => {
                fs.saveActivePlc(fileName, plc.program);
                soundFX.place();
              }}
              onDownloadPlcFile={() => {
                fs.downloadActivePlcFile(plc.program);
                soundFX.place();
              }}
            />
          )}

          <div className="flex-1 flex min-h-0 min-w-0 overflow-hidden relative">
            {viewMode === 'plc' ? (
            <Suspense fallback={<WorkbenchLoadingFallback label="PLC editor" />}>
            <LadderEditor
              program={plc.program}
              memory={plc.memory}
              telemetry={plc.telemetry}
              warnings={plc.warnings}
              forces={plc.forces}
              plcRunning={plc.plcRunning}
              components={components}
              simSnapshot={sim.simSnapshot}
              timingHistory={plc.timingHistory}
              timingRecording={plc.timingRecording}
              activeTab={plcActiveTab}
              onActiveTabChange={setPlcActiveTab}
              selectedNodeId={plcSelectedNodeId}
              onSelectedNodeIdChange={setPlcSelectedNodeId}
              watchConsoleOpen={plcWatchOpen}
              onToggleWatchConsole={() => setPlcWatchOpen((v) => !v)}
              onChangeProgram={plc.setProgram}
              onTogglePlcRun={handleTopBarToggleRun}
              onSingleScan={plc.singleScan}
              onResetPlc={handleTopBarReset}
              onSetForce={plc.setForce}
              onLoadTemplate={plc.loadTemplate}
              onSetTimingRecording={plc.setTimingRecording}
              onClearTimingHistory={plc.clearTimingHistory}
              onUpdateComponentProperties={history.updateProperties}
              onSelectCircuitComponent={(compId) => {
                selectSingleComp(compId);
                setSelectedConnId(null);
                fs.setSelectedCadId(null);
                handleSwitchViewMode('2d');
              }}
              onBuildDeployTo2D={handleBuildPlcTo2D}
            />
            </Suspense>
          ) : viewMode === 'hardware' ? (
            <Suspense fallback={<WorkbenchLoadingFallback label="Hardware workspace" />}>
            <HardwareLabView
              components={components}
              connections={connections}
              simSnapshot={sim.simSnapshot}
              simRunning={sim.simRunning}
              selectedMcuId={hardwareTargetId}
              hardwareRealism={settings.hardwareRealism}
              onSelectMcuId={setHardwareTargetId}
              onUpdateComponentProperties={history.updateProperties}
              onUploadMcuFirmware={(compId, patch, patchMode = 'reboot') => {
                history.updateProperties(compId, patch);
                if (typeof patch.uploaded_firmware === 'string') {
                  sim.applyMcuFirmwarePatch(
                    compId,
                    { mode: 'full', fullCode: patch.uploaded_firmware },
                    Number(patch.firmware_revision ?? 1),
                    patchMode
                  );
                }
                setStatusMsg(
                  patchMode === 'hot'
                    ? 'Hot-patched firmware live on parallel MCU simulator'
                    : 'Flashed C++ firmware to microcontroller'
                );
              }}
              onClearMcuSerial={(compId) => sim.clearMcuSerial(compId)}
              onHardResetMcu={(compId) => sim.hardResetMcu(compId)}
              onUpdateHardwareRealism={handleUpdateHardwareRealism}
              onOpenSimCanvas={handleReturnFromHardware}
              onLoadCircuitPreset={handleLoadPreset}
              onStatus={setStatusMsg}
            />
            </Suspense>
          ) : viewMode === 'pcb' ? (
            <Suspense fallback={<WorkbenchLoadingFallback label="PCB workbench" />}>
              <PcbWorkbenchModal
                key={externalKiCadPcb ? `imported-${externalKiCadPcb.seq}` : fs.project.activeTabId ?? 'unsaved-board'}
                embedded
                open
                savedDocument={fs.project.activeTabId ? fs.project.pcbDocuments?.[fs.project.activeTabId] : null}
                onSaveDocument={fs.project.activeTabId ? saveActivePcbDocument : undefined}
                circuitName={circuitName}
                components={components}
                connections={connections}
                canUndo={history.canUndo}
                canRedo={history.canRedo}
                onUndo={history.undo}
                onRedo={history.redo}
                onDeleteComponents={history.deleteComps}
                onDuplicateComponents={history.duplicateSelection}
                onAddComponent={(symbolType) => {
                  const rightEdge = components.reduce(
                    (maxX, component) => Math.max(maxX, component.x + component.width),
                    0
                  );
                  const centerY = components.length > 0
                    ? components.reduce((sum, component) => sum + component.y + component.height / 2, 0) / components.length
                    : 200;
                  const componentId = history.placeSymbol(symbolType, { x: rightEdge + 120, y: centerY }, 20, true);
                  fitAfterPcbComponentAddRef.current = componentId !== null;
                  return componentId;
                }}
                externalKiCadPcb={externalKiCadPcb}
                onClose={() => {
                  handleSwitchViewMode('2d');
                  if (fitAfterPcbComponentAddRef.current) {
                    fitAfterPcbComponentAddRef.current = false;
                    window.setTimeout(handleViewportFit, 40);
                  }
                }}
                onStatus={setStatusMsg}
              />
            </Suspense>
          ) : viewMode === 'spice_pcb' ? (
            <Suspense fallback={<WorkbenchLoadingFallback label="SPICE workbench" />}>
              <SpicePcbWorkbenchModal
                embedded
                open
                initialTab={spicePcbTab}
                circuitName={circuitName}
                components={components}
                connections={connections}
                externalKiCadPcb={externalKiCadPcb}
                onClose={() => handleSwitchViewMode('2d')}
                onImportCircuit={(importedCircuit, sourceLabel) => {
                  sim.resetSim(true);
                  const rebuilt = rebuildConnections(
                    importedCircuit.components,
                    importedCircuit.connections,
                    gridSize
                  );
                  history.commit({
                    components: importedCircuit.components,
                    connections: rebuilt,
                  });
                  setCircuitName(importedCircuit.name || 'Imported ECAD Schematic');
                  setSimMode('electrical');
                  setActiveDomain('electrical');
                  setSelectedCompId(importedCircuit.components[0]?.id ?? null);
                  setSelectedCompIds(
                    importedCircuit.components[0]?.id ? [importedCircuit.components[0].id] : []
                  );
                  setStatusMsg(
                    `Imported ${importedCircuit.components.length} parts & ${rebuilt.length} wires from ${sourceLabel}`
                  );
                }}
                onStatus={setStatusMsg}
              />
            </Suspense>
          ) : (
            <div className="flex-1 flex flex-col min-h-0 min-w-0 overflow-hidden">
              {(simMode === 'electrical' || simMode === 'master') && (
                <SpiceAnalysisToolbar
                  config={spiceConfig}
                  onChangeConfig={setSpiceConfig}
                  isRunning={spiceRunning}
                  progressPercent={spiceProgress}
                  probedTraceCount={probedTraceIds.length}
                  lastRun={spiceLastRun}
                  currentCircuitHash={currentSpiceCircuitHash}
                  availableSourceRefs={liveSpiceBuild.availableSourceRefs}
                  onRunSpice={() => void handleRunSpiceAnalysis(true)}
                  onCancelSpice={handleCancelSpiceAnalysis}
                  onOpenWaveformWindow={() => setWaveformWindowOpen(true)}
                  onOpenMonteCarlo={() => {
                    setSpicePcbTab('montecarlo');
                    handleSwitchViewMode('spice_pcb');
                  }}
                  onOpenValidationLab={() => {
                    setSpicePcbTab('validation');
                    handleSwitchViewMode('spice_pcb');
                  }}
                  onOpenPcbWorkspace={() => handleSwitchViewMode('pcb')}
                />
              )}
              <div className="flex-1 flex min-h-0 min-w-0 overflow-hidden">
              {(viewMode === '2d' || viewMode === 'split') && (
                <div
                  className={
                    viewMode === 'split'
                      ? 'flex-1 min-w-0 h-full border-r border-[var(--fs-border)] flex'
                      : 'flex-1 min-w-0 h-full flex'
                  }
                >
                  <CircuitCanvas
                    components={components}
                    connections={connections}
                    selectedCompId={selectedCompId}
                    selectedCompIds={selectedCompIds}
                    selectedConnId={selectedConnId}
                    selectedConnIds={selectedConnIds}
                    selectedWireSegments={selectedWireSegments}
                    activeTool={activeTool}
                    selectionMode={selectionMode}
                    onSelectionModeChange={(mode) => {
                      setSelectionMode(mode);
                      setActiveTool('select');
                    }}
                    onSelectTool={setActiveTool}
                    activeSymbolId={activeSymbolId}
                    simSnapshot={sim.simSnapshot}
                    simRunning={sim.simRunning}
                    simMode={simMode}
                    zoom={viewport.zoom}
                    pan={viewport.pan}
                    gridSize={gridSize}
                    snapToGrid={snapToGrid}
                    showPinLabels={showPinLabels}
                    circuitName={circuitName}
                    svgRef={svgRef}
                    onExportPng={handleExportPng}
                    onZoomChange={handleViewportZoomChange}
                    onZoomIn={handleViewportZoomIn}
                    onZoomOut={handleViewportZoomOut}
                    onFitView={handleViewportFit}
                    onGridSizeChange={setGridSize}
                    onToggleSnapToGrid={() => setSnapToGrid((s) => !s)}
                    onTogglePinLabels={handleTogglePinLabels}
                    onOpenPlcEditor={(compId) => setPlcEditorCompId(compId)}
                    onOpenMcuIde={(compId) => setMcuEditorCompId(compId)}
                    onOpenInstrumentGraph={handleOpenInstrumentGraph}
                    onPanChange={handleViewportPanChange}
                    onCursorMove={viewport.setCursorPos}
                    onSelectComp={(id) => {
                      selectSingleComp(id);
                      if (id) {
                        fs.setSelectedCadId(null);
                      }
                    }}
                    onSelectComps={(ids) => {
                      selectMultiComps(ids);
                      if (ids.length > 0) {
                        fs.setSelectedCadId(null);
                      }
                    }}
                    onSelectConn={(id) => {
                      selectSingleConn(id);
                      if (id) {
                        fs.setSelectedCadId(null);
                      }
                    }}
                    onSelectItems={(sel) => {
                      selectMixedItems(sel);
                      if (sel.compIds.length > 0 || sel.connIds.length > 0) {
                        fs.setSelectedCadId(null);
                      }
                    }}
                    onClearSelection={() =>
                      selectMixedItems({ compIds: [], connIds: [], wireSegments: [] })
                    }
                    onPlaceSymbol={handlePlaceSymbol}
                    onMoveCompLive={history.moveCompLive}
                    onMoveCompsLive={history.moveCompsLive}
                    onCommitMove={history.commitMove}
                    onCommitMoves={history.commitMoves}
                    onResizeCompLive={history.resizeCompLive}
                    onCommitResize={history.commitResize}
                    onTransformCompsLive={history.transformCompsLive}
                    onCommitCompsTransform={history.commitCompsTransform}
                    onCreateWire={handleCreateWire}
                    onUpdateWireWaypointsLive={history.updateWireWaypointsLive}
                    onCommitWireWaypoints={history.commitWireWaypoints}
                    onDeleteComp={handleDeleteComp}
                    onDeleteComps={(ids) => handleDeleteSelection(ids, [])}
                    onDeleteConn={handleDeleteConn}
                    onDeleteConns={(ids) => handleDeleteSelection([], ids)}
                    onDeleteSelection={handleDeleteSelection}
                    onUpdateConnectionZIndex={history.updateConnectionZIndex}
                    onRotateComp={history.rotateComp}
                    onRotateComps={history.rotateComps}
                    onDuplicateComp={history.duplicateComp}
                    onDuplicateSelection={(compIds) => handleDuplicateSelection(compIds)}
                    onToggleActuation={history.toggleActuation}
                    onStatus={setStatusMsg}
                    onUpdateField={history.updateField}
                    onUpdateProperty={history.updateProperty}
                    onUpdateProperties={history.updateProperties}
                    onChangeComponentType={history.changeComponentType}
                    onAutoRouteConnection={(connId) => history.autoRouteWires([connId])}
                    onAutoRouteWires={history.autoRouteWires}
                    onLoadStarterPreset={handleLoadPreset}
                    scopeProbes={scopeProbes}
                    onMoveProbeLive={handleMoveProbeLive}
                    onRemoveProbe={handleRemoveProbe}
                    onAddProbeOnConn={handleAddProbeOnConn}
                    onCycleProbeMetric={handleCycleProbeMetric}
                    heatMapEnabled={heatMapEnabled}
                    heatMapFocus={heatMapFocus}
                    heatMapConfig={settings.heatMap}
                    onToggleHeatMap={() => setHeatMapEnabled((v) => !v)}
                    onChangeHeatMapFocus={setHeatMapFocus}
                    validationResults={validation.validationResults}
                    externalDragSymbol={(() => {
                      if (!draggingSymbol) return null;
                      const snapId = decodeSnapshotSymbolId(draggingSymbol.symbolId);
                      const snap = snapId ? partSnapshots.find((s) => s.id === snapId) : undefined;
                      if (snap) {
                        return {
                          ...draggingSymbol,
                          baseType: snap.baseType,
                          label: snap.name,
                          properties: snap.properties,
                        };
                      }
                      return {
                        ...draggingSymbol,
                        properties: sensorTemplates[draggingSymbol.symbolId]?.defaults,
                      };
                    })()}
                    activeSymbolOverride={(() => {
                      const snapId = decodeSnapshotSymbolId(activeSymbolId);
                      const snap = snapId ? partSnapshots.find((s) => s.id === snapId) : undefined;
                      if (!snap || !activeSymbolId) return null;
                      return {
                        symbolId: activeSymbolId,
                        baseType: snap.baseType,
                        name: snap.name,
                        properties: snap.properties,
                      };
                    })()}
                    spiceProbeMode={spiceProbeMode}
                    onSpiceProbeComp={handleSpiceProbeComp}
                    onSpiceProbeConn={handleSpiceProbeConn}
                    onSpiceProbePort={handleSpiceProbePort}
                  />
                </div>
              )}

              {(viewMode === '3d' || viewMode === 'split') && (
                <div className="flex-1 min-w-0 h-full flex overflow-hidden">
                  <Suspense fallback={<WorkbenchLoadingFallback label="3D view" />}>
                    <DigitalTwinView
                      components={components}
                      connections={connections}
                      cadModels={fs.cadModels}
                      selectedCompId={selectedCompId}
                      selectedCadId={fs.selectedCadId}
                      activeTool={activeTool}
                      simSnapshot={sim.simSnapshot}
                      simRunning={sim.simRunning}
                      simMode={simMode}
                      heatMapEnabled={heatMapEnabled}
                      heatMapFocus={heatMapFocus}
                      heatMapConfig={settings.heatMap}
                      onToggleHeatMap={() => setHeatMapEnabled((v) => !v)}
                      onChangeHeatMapFocus={setHeatMapFocus}
                      onSelectComp={(id) => {
                        if (id) {
                          selectSingleComp(id);
                          fs.setSelectedCadId(null);
                        } else {
                          selectMixedItems({ compIds: [], connIds: [], wireSegments: [] });
                        }
                      }}
                      onSelectCad={(cadId) => {
                        fs.setSelectedCadId(cadId);
                        if (cadId) {
                          selectMixedItems({ compIds: [], connIds: [], wireSegments: [] });
                        }
                      }}
                      onToggleActuation={history.toggleActuation}
                      onStatus={setStatusMsg}
                      onOpenCadImport={() => setCadModalOpen(true)}
                      onMoveCompLive={history.moveCompLive}
                      onCommitMove={history.commitMove}
                      onRotateComp={history.rotateComp}
                      onUpdateComponentProperties={history.updateProperties}
                      onUpdateCadTransform={(cadId, transform) =>
                        fs.updateCadModel(cadId, (m) => ({ ...m, transform }))
                      }
                      spiceProbeMode={spiceProbeMode}
                      onSpiceProbeComp={handleSpiceProbeComp}
                      onSpiceProbeConn={handleSpiceProbeConn}
                    />
                  </Suspense>
                </div>
              )}
              </div>
              </div>
            )}

            {!isFullScreenToolView && viewMode !== 'plc' && (
              <WaveformProbeWindow
                open={waveformWindowOpen}
                circuitName={circuitName}
                currentCircuitHash={currentSpiceCircuitHash}
                lastRun={spiceLastRun}
                isRunning={spiceRunning}
                probeMode={spiceProbeMode}
                probedTraceIds={probedTraceIds}
                hiddenTraceIds={hiddenTraceIds}
                onToggleProbeMode={() => setSpiceProbeMode((v) => !v)}
                onAddTraceId={(id) =>
                  setProbedTraceIds((prev) => (prev.includes(id) ? prev : [...prev, id]))
                }
                onRemoveTraceId={(id) =>
                  setProbedTraceIds((prev) => prev.filter((item) => item !== id))
                }
                onToggleHideTraceId={(id) =>
                  setHiddenTraceIds((prev) =>
                    prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
                  )
                }
                onClearProbes={() => {
                  setProbedTraceIds([]);
                  setHiddenTraceIds([]);
                }}
                onRunSpice={() => void handleRunSpiceAnalysis(true)}
                onClose={() => setWaveformWindowOpen(false)}
                onStatus={setStatusMsg}
              />
            )}

            {!isFullScreenToolView && scopeOpen && (
              <div className="absolute left-3 right-3 bottom-3 z-30 shadow-2xl rounded-lg overflow-hidden border border-[var(--fs-border-strong)]">
                <SimulationScope
                  open={scopeOpen}
                  onClose={() => setScopeOpen(false)}
                  components={components}
                  connections={connections}
                  scopeProbes={scopeProbes}
                  lastSnappedProbeEvent={lastSnappedProbeEvent}
                  focusedComponentEvent={focusedScopeCompEvent}
                  simSnapshot={sim.simSnapshot}
                  simRunning={sim.simRunning}
                  getScopeFrames={sim.getScopeFrames}
                  subscribeScope={sim.subscribeScope}
                  onClearScope={sim.clearTelemetry}
                  onPlaceWireProbe={handlePlaceWireProbe}
                  onChangeProbeMetric={handleChangeProbeMetric}
                  onRemoveProbe={handleRemoveProbe}
                />
              </div>
            )}
          </div>

          {!isFullScreenToolView && viewMode !== 'plc' && (
            <>
              {graphMounted && (
                <Suspense fallback={graphOpen ? <WorkbenchLoadingFallback label="telemetry graph" /> : null}>
                  <TelemetryGraph
                    open={graphOpen}
                    onToggleOpen={() => setGraphOpen((o) => !o)}
                    selectedComponent={selectedComp}
                    components={components}
                    onSelectComponent={(id) => {
                      selectSingleComp(id);
                      setSelectedConnId(null);
                      fs.setSelectedCadId(null);
                    }}
                    series={selectedComp ? sim.telemetryHistory[selectedComp.id] ?? [] : []}
                    telemetryHistory={sim.telemetryHistory}
                    displacementSeries={sim.displacementHistory}
                    simRunning={sim.simRunning}
                    plcRunning={plc.plcRunning}
                    simMode={simMode}
                    onClearSeries={sim.clearTelemetry}
                  />
                </Suspense>
              )}

              <SimulationLogsConsole
                open={logsOpen}
                onToggleOpen={() => setLogsOpen((o) => !o)}
                logs={simLogs}
                onClearLogs={handleClearLogs}
                onExportLogs={handleExportLogs}
              />
            </>
          )}
        </div>

        {/* Resizable & Removable Right Inspector Panel — Hidden in Hardware IDE, SPICE/PCB Studio, and PLC modes */}
        {!isFullScreenToolView && viewMode !== 'plc' && settings.rightPanelOpen && (
          <>
            <div
              role="separator"
              aria-orientation="vertical"
              aria-label="Resize right panel"
              title="Drag to resize right panel · Double-click to reset width"
              onPointerDown={(e) => {
                e.preventDefault();
                resizeDragRef.current = {
                  side: 'right',
                  startX: e.clientX,
                  startWidth: settings.rightPanelWidth,
                };
                setResizingSide('right');
              }}
              onDoubleClick={() =>
                setSettings((prev) => ({ ...prev, rightPanelWidth: RIGHT_PANEL_DEFAULT }))
              }
              className={`w-1 shrink-0 cursor-col-resize transition-colors select-none ${
                resizingSide === 'right'
                  ? 'bg-[var(--fs-accent)]'
                  : 'bg-[var(--fs-border)] hover:bg-[var(--fs-accent)]'
              }`}
            />

            <aside
              style={{ width: settings.rightPanelWidth }}
              aria-label="Right Properties Inspector Panel"
              className="shrink-0 bg-[var(--fs-surface)] flex flex-col h-full min-h-0 overflow-hidden"
            >
              <div className="px-3 py-1.5 bg-[var(--fs-surface-alt)] border-b border-[var(--fs-border)] flex items-center justify-between gap-2 shrink-0">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--fs-text-3)] truncate">
                  Inspector
                </span>
                <div className="flex items-center gap-1.5 shrink-0">
                  <span className="text-[10px] font-mono tabular-nums text-[var(--fs-text-4)]">
                    {settings.rightPanelWidth}px
                  </span>
                  <button
                    type="button"
                    onClick={() => setSettings((prev) => ({ ...prev, rightPanelOpen: false }))}
                    title="Close Right Panel (re-open from bottom bar)"
                    aria-label="Close Right Panel"
                    className="p-1 rounded text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated)] transition-colors cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              <PropertiesPanel
                component={selectedComp}
                connection={selectedConn}
                selectedCompIds={selectedCompIds}
                selectedConnIds={selectedConnIds}
                selectedWireSegments={selectedWireSegments}
                selectedCadModel={selectedCadModel}
                allComponents={components}
                allConnections={connections}
                simState={selectedComp ? sim.simSnapshot?.componentStates[selectedComp.id] : undefined}
                simRunning={sim.simRunning}
                onUpdateField={history.updateField}
                onUpdateProperty={history.updateProperty}
                onUpdateProperties={history.updateProperties}
                onChangeComponentType={history.changeComponentType}
                onToggleActuation={history.toggleActuation}
                onMasterResetLights={() => {
                  history.resetLightingControllers({ recordHistory: true, triggerMutation: true });
                  sim.masterResetLights(true);
                }}
                onOpenPlcEditor={(compId) => setPlcEditorCompId(compId)}
                onOpenMcuIde={(compId) => setMcuEditorCompId(compId)}
                onOpenHardwareLab={handleOpenHardwareLab}
                onOpenPowerAnalysis={() => setPowerAnalysisOpen(true)}
                onOpenInstrumentGraph={handleOpenInstrumentGraph}
                telemetrySeries={selectedComp ? sim.telemetryHistory[selectedComp.id] ?? [] : []}
                onRotate={() => handleRotateSelected(90)}
                onDuplicate={handleDuplicateSelected}
                onDelete={handleDeleteSelected}
                onUpdateCadModel={fs.updateCadModel}
                onDeleteCadModel={fs.deleteNode}
                onUpdateConnectionColor={history.updateConnectionColor}
                onUpdateConnectionsColor={history.updateConnectionsColor}
                onUpdateConnectionZIndex={history.updateConnectionZIndex}
                onSavePartSnapshot={handleSavePartSnapshot}
                onAutoRouteConnection={(connId) => history.autoRouteWires([connId])}
                onAutoRouteWires={history.autoRouteWires}
              />
            </aside>
          </>
        )}
      </div>

      {/* Clean Bottom Status Bar */}
      <footer className="h-8 shrink-0 bg-[var(--fs-surface)] border-t border-[var(--fs-border)] px-2.5 flex items-center justify-between gap-2 text-[11px] text-[var(--fs-text-3)] select-none relative">
        {/* Left side: Left Panel toggle + concise status */}
        <div className="flex items-center gap-2 min-w-0 flex-1">
          {!isFullScreenToolView && (
            <>
              <button
                type="button"
                aria-pressed={settings.leftPanelOpen}
                onClick={() => setSettings((prev) => ({ ...prev, leftPanelOpen: !prev.leftPanelOpen }))}
                title={settings.leftPanelOpen ? 'Hide Library Panel' : 'Show Library Panel'}
                className={`flex items-center gap-1 px-2 py-0.5 rounded border text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  settings.leftPanelOpen
                    ? 'bg-[var(--fs-accent-soft)] border-[var(--fs-accent-border)] text-[var(--fs-accent-text)]'
                    : 'bg-[var(--fs-elevated)] border-[var(--fs-border)] text-[var(--fs-text-2)] hover:text-[var(--fs-text-1)]'
                }`}
              >
                <PanelLeft className="w-3 h-3 shrink-0" />
                <span className="hidden sm:inline">Library</span>
              </button>
              <div className="h-3.5 w-px bg-[var(--fs-border)] shrink-0" />
            </>
          )}
          <div className="truncate min-w-0 text-[11px] text-[var(--fs-text-3)]">{statusMsg}</div>
        </div>

        {/* Right side: Quick Scope/Graph, Inspector Toggle (or PLC Watch in PLC view), Coords, Sim Time, Digital Clock, Diagnostics */}
        <div className="flex items-center gap-2 shrink-0">
          {!isFullScreenToolView && (
            <>
              {viewMode === 'plc' ? (
                <button
                  type="button"
                  data-testid="toggle-plc-watch-btn"
                  aria-pressed={plcWatchOpen}
                  onClick={() => setPlcWatchOpen((v) => !v)}
                  title={plcWatchOpen ? 'Hide real-time PLC Watch console' : 'Show real-time PLC Watch console'}
                  className={`flex items-center gap-1 px-2 py-0.5 rounded border text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    plcWatchOpen
                      ? 'bg-[var(--fs-accent-soft)] border-[var(--fs-accent-border)] text-[var(--fs-accent-text)]'
                      : 'bg-[var(--fs-elevated)] border-[var(--fs-border)] text-[var(--fs-text-2)] hover:text-[var(--fs-text-1)]'
                  }`}
                >
                  <Terminal className="w-3 h-3 shrink-0" />
                  <span className="hidden sm:inline">PLC Watch</span>
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    aria-pressed={scopeOpen}
                    onClick={() => setScopeOpen((o) => !o)}
                    title="Toggle 4-Channel Oscilloscope Overlay"
                    className={`flex items-center gap-1 px-2 py-0.5 rounded border text-[11px] font-medium transition-colors whitespace-nowrap cursor-pointer ${
                      scopeOpen
                        ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                        : 'bg-[var(--fs-elevated)] border-[var(--fs-border)] hover:bg-[var(--fs-elevated-hover)] text-[var(--fs-text-2)] hover:text-[var(--fs-text-1)]'
                    }`}
                  >
                    <AudioWaveform className="w-3 h-3 shrink-0" />
                    <span className="hidden md:inline">Scope</span>
                  </button>

                  <button
                    type="button"
                    aria-pressed={graphOpen}
                    onClick={() => setGraphOpen((o) => !o)}
                    title="Toggle Telemetry Graph"
                    className={`flex items-center gap-1 px-2 py-0.5 rounded border text-[11px] font-medium transition-colors whitespace-nowrap cursor-pointer ${
                      graphOpen
                        ? 'bg-[var(--fs-accent-soft)] border-[var(--fs-accent-border)] text-[var(--fs-accent-text)]'
                        : 'bg-[var(--fs-elevated)] border-[var(--fs-border)] hover:bg-[var(--fs-elevated-hover)] text-[var(--fs-text-2)] hover:text-[var(--fs-text-1)]'
                    }`}
                  >
                    <Activity className="w-3 h-3 shrink-0" />
                    <span className="hidden md:inline">Graph</span>
                  </button>

                  <button
                    type="button"
                    aria-pressed={settings.rightPanelOpen}
                    onClick={() => setSettings((prev) => ({ ...prev, rightPanelOpen: !prev.rightPanelOpen }))}
                    title={settings.rightPanelOpen ? 'Hide Inspector Panel' : 'Show Inspector Panel'}
                    className={`flex items-center gap-1 px-2 py-0.5 rounded border text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      settings.rightPanelOpen
                        ? 'bg-[var(--fs-accent-soft)] border-[var(--fs-accent-border)] text-[var(--fs-accent-text)]'
                        : 'bg-[var(--fs-elevated)] border-[var(--fs-border)] text-[var(--fs-text-2)] hover:text-[var(--fs-text-1)]'
                    }`}
                  >
                    <PanelRight className="w-3 h-3 shrink-0" />
                    <span className="hidden sm:inline">Inspector</span>
                  </button>
                </>
              )}

              <div className="h-3.5 w-px bg-[var(--fs-border)] hidden lg:block" />
            </>
          )}

          <div className="hidden lg:flex items-center gap-2.5 font-mono tabular-nums text-[11px]">
            {!isFullScreenToolView && (
              <span className="text-[var(--fs-text-4)]">
                {viewport.cursorPos.x}, {viewport.cursorPos.y}
              </span>
            )}
            {sim.simSnapshot && (
              <span className={sim.simRunning ? 'text-[var(--fs-ok-text)] font-medium' : 'text-[var(--fs-text-3)]'}>
                t = {sim.simSnapshot.time.toFixed(1)}s
              </span>
            )}
            <time
              data-testid="status-bar-clock"
              title="Current system time"
              className="inline-flex items-center gap-1 text-[var(--fs-text-4)]"
            >
              {clockTime}
            </time>
          </div>

          <div ref={validationPopoverRef} className="relative">
            <button
              type="button"
              aria-expanded={validation.validationOpen}
              onClick={validation.toggleValidationOpen}
              className="flex items-center gap-1.5 font-sans font-medium hover:text-[var(--fs-text-1)] transition-colors cursor-pointer whitespace-nowrap"
            >
              {validation.errorCount > 0 ? (
                <>
                  <AlertCircle className="w-3.5 h-3.5 text-[var(--fs-err-text)]" />
                  <span className="text-[var(--fs-err-text)]">
                    {validation.errorCount} {validation.errorCount === 1 ? 'Error' : 'Errors'}
                  </span>
                </>
              ) : validation.warnCount > 0 ? (
                <>
                  <AlertTriangle className="w-3.5 h-3.5 text-[var(--fs-warn-text)]" />
                  <span className="text-[var(--fs-warn-text)]">
                    {validation.warnCount} {validation.warnCount === 1 ? 'Warning' : 'Warnings'}
                  </span>
                </>
              ) : (
                <>
                  <CheckCircle2 className="w-3.5 h-3.5 text-[var(--fs-ok-text)]" />
                  <span className="text-[var(--fs-ok-text)]">Circuit Valid</span>
                </>
              )}
            </button>

            {validation.validationOpen && (
              <div
                aria-label="Circuit Diagnostics"
                className="absolute right-0 bottom-9 w-[420px] max-w-[calc(100vw-24px)] max-h-[75vh] overflow-y-auto bg-[var(--fs-surface)] border border-[var(--fs-border-strong)] rounded-lg shadow-2xl p-3 z-40 font-sans space-y-3"
              >
                <div>
                  <div className="flex items-center justify-between gap-2 mb-2">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-semibold text-[var(--fs-text-1)]">Circuit Diagnostics</span>
                      <span className="text-[11px] font-mono tabular-nums text-[var(--fs-text-4)]">
                        {components.length} parts · {connections.length} wires
                      </span>
                    </div>
                    {validation.fixableCount > 0 && (
                      <button
                        type="button"
                        data-testid="diagnostics-smart-fix-all-btn"
                        disabled={sim.simRunning}
                        title={
                          sim.simRunning
                            ? 'Stop simulation before applying Smart Fixes'
                            : `Automatically apply all ${validation.fixableCount} suggested wiring repairs (Ctrl+Z undoable)`
                        }
                        onClick={() => {
                          if (sim.simRunning) return;
                          const batch = applyAllSmartFixes(
                            components,
                            connections,
                            simMode,
                            gridSize
                          );
                          if (batch.fixedCount > 0) {
                            history.commit({
                              components: batch.components,
                              connections: batch.connections,
                            });
                            soundFX.place();
                            setStatusMsg(
                              `Smart Fix All applied ${batch.fixedCount} repair${batch.fixedCount === 1 ? '' : 's'}: ${batch.summaries[0]}`
                            );
                          }
                        }}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded text-[10px] font-semibold bg-emerald-600 hover:bg-emerald-500 disabled:opacity-45 text-white transition-colors cursor-pointer"
                      >
                        <Wrench className="w-3 h-3" />
                        <span>Smart Fix All ({validation.fixableCount})</span>
                      </button>
                    )}
                  </div>
                  {validation.validationResults.length === 0 ? (
                    <p className="text-xs text-[var(--fs-ok-text)] py-1.5">No wiring or physics issues detected.</p>
                  ) : (
                    <div className="space-y-1.5 max-h-52 overflow-y-auto pr-0.5">
                      {validation.validationResults.map((res, idx) => (
                        <div
                          key={idx}
                          data-testid={`diagnostics-item-${idx}`}
                          className="flex flex-col gap-1.5 p-2 rounded bg-[var(--fs-input)] hover:bg-[var(--fs-elevated)] text-xs transition-colors border border-transparent hover:border-[var(--fs-border)]"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                if (res.connId) {
                                  selectSingleConn(res.connId);
                                  validation.closeValidation();
                                } else if (res.compId) {
                                  selectSingleComp(res.compId);
                                  validation.closeValidation();
                                }
                              }}
                              className="flex-1 text-left flex items-start gap-2 cursor-pointer"
                            >
                              {res.level === 'error' ? (
                                <AlertCircle className="w-3.5 h-3.5 text-[var(--fs-err-text)] shrink-0 mt-0.5" />
                              ) : (
                                <AlertTriangle className="w-3.5 h-3.5 text-[var(--fs-warn-text)] shrink-0 mt-0.5" />
                              )}
                              <span className="text-[var(--fs-text-1)]">{res.message}</span>
                            </button>

                            {res.smartFix && (
                              <button
                                type="button"
                                data-testid={`diagnostics-smart-fix-btn-${idx}`}
                                disabled={sim.simRunning}
                                title={
                                  sim.simRunning
                                    ? 'Stop simulation before applying Smart Fix'
                                    : res.smartFix.description
                                }
                                onClick={(e) => {
                                  e.stopPropagation();
                                  if (sim.simRunning) return;
                                  const fixRes = applySmartFix(
                                    components,
                                    connections,
                                    res,
                                    simMode,
                                    gridSize
                                  );
                                  if (fixRes.applied) {
                                    history.commit({
                                      components: fixRes.components,
                                      connections: fixRes.connections,
                                    });
                                    soundFX.place();
                                    setStatusMsg(`Smart Fix: ${fixRes.summary}`);
                                  }
                                }}
                                className="shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-semibold bg-[var(--fs-accent-soft)] hover:bg-[var(--fs-accent)] border border-[var(--fs-accent-border)] text-[var(--fs-text-1)] hover:text-white disabled:opacity-45 transition-colors cursor-pointer"
                              >
                                <Wrench className="w-2.5 h-2.5" />
                                <span>{res.smartFix.label || 'Smart Fix'}</span>
                              </button>
                            )}
                          </div>

                          {res.smartFix && (
                            <p
                              data-testid={`diagnostics-smart-fix-desc-${idx}`}
                              className="pl-5 text-[10px] text-[var(--fs-text-3)] leading-snug"
                            >
                              Suggestion: {res.smartFix.description}
                            </p>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Costing Summary grouped by component name */}
                <div
                  data-testid="diagnosis-costing-summary"
                  className="pt-2.5 border-t border-[var(--fs-border)] space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[var(--fs-text-1)]">
                      Costing Summary (By Name)
                    </span>
                    <span className="text-xs font-mono tabular-nums font-semibold text-[var(--fs-ok-text)]">
                      {formatUsd(costingSummary.totalCostUsd)}
                    </span>
                  </div>

                  {costingSummary.rows.length > 0 && (
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-1 text-[10px] font-mono tabular-nums">
                      {(
                        [
                          { key: 'hydraulic', label: 'Hyd' },
                          { key: 'pneumatic', label: 'Pneu' },
                          { key: 'electrical', label: 'Elec' },
                          { key: 'digital', label: 'Dig' },
                        ] as const
                      )
                        .filter((d) => costingSummary.domainTotals[d.key] > 0)
                        .map((d) => (
                          <div
                            key={d.key}
                            className="px-1.5 py-1 rounded bg-[var(--fs-input)] border border-[var(--fs-border)] flex items-center justify-between gap-1"
                          >
                            <span className="text-[var(--fs-text-3)]">{d.label}</span>
                            <span className="text-[var(--fs-text-1)] font-medium">
                              {formatUsd(costingSummary.domainTotals[d.key])}
                            </span>
                          </div>
                        ))}
                    </div>
                  )}

                  {costingSummary.rows.length === 0 ? (
                    <p className="text-[11px] text-[var(--fs-text-4)] py-1">
                      Add components to calculate BOM costing.
                    </p>
                  ) : (
                    <div className="space-y-1 max-h-48 overflow-y-auto pr-0.5">
                      {costingSummary.rows.map((row) => (
                        <button
                          key={row.componentName}
                          type="button"
                          onClick={() => {
                            selectSingleComp(row.primaryCompId);
                            validation.closeValidation();
                          }}
                          className="w-full text-left flex items-center justify-between gap-2 px-2 py-1.5 rounded bg-[var(--fs-input)] hover:bg-[var(--fs-elevated)] text-[11px] transition-colors cursor-pointer"
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="font-mono font-semibold text-[var(--fs-text-1)] truncate">
                                {row.componentName}
                              </span>
                              <span className="text-[10px] font-mono tabular-nums px-1 rounded bg-[var(--fs-elevated)] text-[var(--fs-text-3)] shrink-0">
                                ×{row.quantity}
                              </span>
                              {row.hasFault && (
                                <span className="text-[9.5px] font-mono px-1 rounded bg-rose-500/15 text-rose-300 shrink-0">
                                  Fault
                                </span>
                              )}
                            </div>
                            <div className="text-[10px] text-[var(--fs-text-3)] truncate">
                              {row.catalogNames.join(', ')} · {formatUsd(row.unitCostUsd)} ea
                            </div>
                          </div>
                          <span className="font-mono tabular-nums font-semibold text-[var(--fs-text-1)] shrink-0">
                            {formatUsd(row.subtotalUsd)}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      </footer>

      <KeyboardShortcutsCheatSheetModal
        open={cheatSheetOpen}
        onClose={() => setCheatSheetOpen(false)}
        keybindings={settings.keybindings}
        onResetKeybindings={handleResetKeybindings}
        onOpenCustomizeModal={() => setHelpOpen(true)}
        onStatus={setStatusMsg}
      />
      <AboutMechaSimModal open={aboutOpen} onClose={() => setAboutOpen(false)} />
      <HelpModal
        open={helpOpen}
        onClose={() => setHelpOpen(false)}
        keybindings={settings.keybindings}
        onUpdateKeybindings={handleUpdateKeybindings}
        onResetKeybindings={handleResetKeybindings}
      />
      {cadModalOpen && (
        <Suspense fallback={<WorkbenchLoadingFallback label="CAD import" />}>
          <CadImportModal
            open={cadModalOpen}
            onClose={() => setCadModalOpen(false)}
            components={components}
            enabledAddons={settings.enabledAddons}
            defaultUnitSystem={settings.fileSettings.cadDefaultUnits}
            onCommitCadModel={handleCommitCadModel}
          />
        </Suspense>
      )}
      {plcEditorComp && <Suspense fallback={<WorkbenchLoadingFallback label="PLC component editor" />}><PlcEditorDrawer
        component={plcEditorComp}
        simState={plcEditorComp ? sim.simSnapshot?.componentStates[plcEditorComp.id] : undefined}
        simRunning={sim.simRunning}
        onUpdateProgram={(compId, code) => history.updateProperty(compId, 'program', code)}
        onClose={() => setPlcEditorCompId(null)}
      /></Suspense>}
      {mcuEditorComp && <Suspense fallback={<WorkbenchLoadingFallback label="MCU firmware editor" />}><McuIdeDrawer
        component={mcuEditorComp}
        simState={mcuEditorComp ? sim.simSnapshot?.componentStates[mcuEditorComp.id] : undefined}
        simRunning={sim.simRunning}
        workerActive={sim.mcuWorkerActive}
        onUploadFirmware={(compId, patch, patchMode = 'reboot') => {
          history.updateProperties(compId, patch);
          if (typeof patch.uploaded_firmware === 'string') {
            sim.applyMcuFirmwarePatch(
              compId,
              { mode: 'full', fullCode: patch.uploaded_firmware },
              Number(patch.firmware_revision ?? 1),
              patchMode
            );
          }
          setStatusMsg(
            patchMode === 'hot'
              ? 'Hot-patched firmware live on parallel MCU simulator'
              : 'Flashed C++ firmware to microcontroller'
          );
        }}
        onStepInstruction={(compId) => sim.stepMcuInstruction(compId)}
        onToggleHalt={(compId, halted) => {
          history.updateProperty(compId, 'cpu_halted', halted);
          sim.setMcuHalted(compId, halted);
        }}
        onClearSerial={(compId) => sim.clearMcuSerial(compId)}
        onOpenHardwareLab={handleOpenHardwareLab}
        onClose={() => setMcuEditorCompId(null)}
      /></Suspense>}
      <SettingsModal
        open={settingsOpen}
        initialTab={settingsTab}
        settings={settings}
        gridSize={gridSize}
        snapToGrid={snapToGrid}
        showPinLabels={showPinLabels}
        graphOpen={graphOpen}
        soundEnabled={soundEnabled}
        project={fs.project}
        onClose={() => setSettingsOpen(false)}
        onChangeUiTheme={handleChangeTheme}
        onUpdateSettings={setSettings}
        onGridSizeChange={setGridSize}
        onToggleSnapToGrid={() => setSnapToGrid((s) => !s)}
        onTogglePinLabels={handleTogglePinLabels}
        onToggleGraph={() => setGraphOpen((o) => !o)}
        onToggleSound={() => setSoundEnabled((v) => !v)}
        onSaveCircuitFile={handleSaveJSON}
        onSaveToDiskHandle={handleSaveToDiskHandle}
        onExportProjectPrj={fs.downloadProjectPrj}
        onOpenAddonsManager={() => {
          setSettingsOpen(false);
          setAddonsOpen(true);
        }}
        onCreateSnapshot={handleCreateSnapshot}
        onResetAllSettings={() => {
          const fresh = createDefaultWorkspaceSettings();
          setSettings(fresh);
          setGridSize(fresh.defaultGridSize);
          setSnapToGrid(fresh.defaultSnapToGrid);
          setShowPinLabels(fresh.showPinLabels);
          setStatusMsg('Workspace settings restored to factory defaults');
        }}
      />
      <AddonsManagerModal
        open={addonsOpen}
        settings={settings}
        snapshots={snapshots}
        onClose={() => setAddonsOpen(false)}
        onToggleAddon={handleToggleAddon}
        onEnableAllAddons={handleEnableAllAddons}
        onMountLocalFolder={handleMountLocalFolder}
        onSaveToDiskHandle={handleSaveToDiskHandle}
        onCreateSnapshot={handleCreateSnapshot}
        onRestoreSnapshot={handleRestoreSnapshot}
        onDeleteSnapshot={handleDeleteSnapshot}
        onOpenFileSettings={() => {
          setAddonsOpen(false);
          handleOpenSettings('files');
        }}
      />
      <AutomationRoadmapModal
        open={roadmapOpen}
        onClose={() => setRoadmapOpen(false)}
        onSelectSymbol={(symId) => {
          setActiveSymbolId(symId);
          setActiveTool('place');
          setViewMode((m) => (m === 'plc' || m === 'hardware' || m === 'spice_pcb' ? '2d' : m));
        }}
      />
      <LearnBookModal
        open={learnOpen}
        onClose={() => setLearnOpen(false)}
        onLoadPreset={handleLoadPreset}
      />
      <PartsListModal
        open={partsListOpen}
        onClose={() => setPartsListOpen(false)}
        components={components}
        circuitName={circuitName}
        onSelectComp={(id) => {
          selectSingleComp(id);
          setSelectedConnId(null);
          setViewMode((m) => (m === 'plc' || m === 'hardware' || m === 'spice_pcb' ? '2d' : m));
        }}
      />
      {ecadBridgeOpen && (
        <Suspense fallback={<WorkbenchLoadingFallback label="ECAD tools" />}>
          <EcadInteropModal
            open={ecadBridgeOpen}
            initialTab={ecadBridgeTab}
            circuitName={circuitName}
            components={components}
            connections={connections}
            existingSnapshotIds={partSnapshots.map((s) => s.id)}
            onClose={() => setEcadBridgeOpen(false)}
            onOpenKiCadPcb={(_raw, fileName, layout) => {
              setExternalKiCadPcb((prev) => ({
                name: fileName.replace(/\.[^.]+$/, ''),
                layout,
                seq: (prev?.seq ?? 0) + 1,
              }));
              handleSwitchViewMode('pcb');
              setStatusMsg(
                `Opened KiCad PCB "${fileName}" (${layout.footprints.length} footprints, ${layout.traces.length} tracks)`
              );
            }}
            onImportCircuit={(importedCircuit, sourceLabel) => {
              sim.resetSim(true);
              const rebuilt = rebuildConnections(
                importedCircuit.components,
                importedCircuit.connections,
                gridSize
              );
              history.commit({
                components: importedCircuit.components,
                connections: rebuilt,
              });
              setCircuitName(importedCircuit.name || 'Imported ECAD Schematic');
              setSimMode('electrical');
              setActiveDomain('electrical');
              setSelectedCompId(importedCircuit.components[0]?.id ?? null);
              setSelectedCompIds(
                importedCircuit.components[0]?.id ? [importedCircuit.components[0].id] : []
              );
              setSelectedConnId(null);
              setViewMode('2d');
              soundFX.toggle();
              setStatusMsg(
                `Imported ${importedCircuit.components.length} parts & ${rebuilt.length} wires from ${sourceLabel}`
              );
            }}
            onAppendCircuit={(importedCircuit, sourceLabel) => {
              sim.resetSim(true);
              let maxExistingX = 120;
              let avgExistingY = 260;
              if (components.length > 0) {
                maxExistingX = Math.max(...components.map((c) => c.x + (c.width || 80))) + 140;
                avgExistingY =
                  components.reduce((acc, c) => acc + c.y, 0) / components.length;
              }
              const placed = instantiateSubcircuitAtPoint(
                {
                  components: importedCircuit.components,
                  connections: importedCircuit.connections,
                },
                { x: maxExistingX + 120, y: avgExistingY },
                components,
                connections,
                gridSize,
                snapToGrid
              );
              history.commit({
                components: placed.components,
                connections: placed.connections,
              });
              setSelectedCompIds(placed.addedCompIds);
              setSelectedCompId(placed.addedCompIds[0] ?? null);
              setSelectedConnIds(placed.addedConnIds);
              setSelectedConnId(null);
              setViewMode('2d');
              soundFX.place();
              setStatusMsg(
                `Inserted ${placed.addedCompIds.length} parts & ${placed.addedConnIds.length} wires from ${sourceLabel} into active circuit`
              );
            }}
            onSaveAsLibraryPresets={(presets, sourceTitle) => {
              if (presets.length === 0) return;
              setPartSnapshots((prev) => {
                let nextList = prev;
                for (const preset of presets) {
                  nextList = upsertPartSnapshot(nextList, preset);
                }
                return nextList;
              });
              soundFX.place();
              setStatusMsg(
                `Saved "${sourceTitle}" (${presets.length} reusable component preset${presets.length === 1 ? '' : 's'}) to Symbol Library → Saved Part Presets`
              );
            }}
            onStatus={setStatusMsg}
          />
        </Suspense>
      )}
      {powerAnalysisMounted && (
        <Suspense fallback={powerAnalysisOpen ? <WorkbenchLoadingFallback label="Power FFT analyzer" /> : null}>
          <PowerElectronicsModal
            open={powerAnalysisOpen}
            circuitName={circuitName}
            components={components}
            connections={connections}
            onClose={() => setPowerAnalysisOpen(false)}
            onLoadPreset={handleLoadPreset}
            onSwitchToSpicePcb={(tab = 'spice') => {
              setPowerAnalysisOpen(false);
              setSpicePcbTab(tab);
              handleSwitchViewMode(tab === 'pcb' ? 'pcb' : 'spice_pcb');
            }}
            onApplyPvOverrides={handleApplyPvOverrides}
            onStatus={setStatusMsg}
          />
        </Suspense>
      )}
      <VirtualInstrumentModal
        isOpen={virtualInstrumentOpen}
        onClose={() => setVirtualInstrumentOpen(false)}
        selectedCompId={virtualInstrumentCompId ?? selectedCompId}
        onSelectCompId={(id) => {
          setVirtualInstrumentCompId(id);
          selectSingleComp(id);
        }}
        components={components}
        connections={connections}
        componentStates={sim.simSnapshot?.componentStates ?? {}}
        telemetrySeries={
          (virtualInstrumentCompId ?? selectedCompId)
            ? sim.telemetryHistory[(virtualInstrumentCompId ?? selectedCompId)!] ?? []
            : []
        }
        onUpdateProperty={history.updateProperty}
        onOpenInScope={(compId, mode) => {
          setVirtualInstrumentOpen(false);
          handleOpenInstrumentGraph(compId, mode === 'fft' ? 'fft' : 'scope');
        }}
        onOpenTelemetryGraph={(compId) => {
          setVirtualInstrumentOpen(false);
          if (compId) selectSingleComp(compId);
          setGraphOpen(true);
        }}
      />

      {draggingSymbol && (() => {
        const snapId = decodeSnapshotSymbolId(draggingSymbol.symbolId);
        const dragSnap = snapId ? partSnapshots.find((s) => s.id === snapId) : undefined;
        const dragDef = SYMBOL_MAP[dragSnap ? dragSnap.baseType : draggingSymbol.symbolId];
        if (!dragDef) return null;
        const canDropOnCanvas = viewMode === '2d' || viewMode === 'split';
        const svgRect = canDropOnCanvas ? svgRef.current?.getBoundingClientRect() : undefined;
        const overCanvas = Boolean(
          svgRect &&
            draggingSymbol.clientX >= svgRect.left &&
            draggingSymbol.clientX <= svgRect.right &&
            draggingSymbol.clientY >= svgRect.top &&
            draggingSymbol.clientY <= svgRect.bottom
        );
        if (overCanvas) return null;
        const [tw, th] = dragDef.defaultSize ?? [80, 60];
        const pad = Math.max(6, Math.round(Math.max(tw, th) * 0.08));
        const effProps = dragSnap
          ? { ...dragDef.defaults, ...dragSnap.properties }
          : {
              ...dragDef.defaults,
              ...(sensorTemplates[dragDef.id]?.defaults ?? {}),
            };
        return (
          <div
            data-testid="symbol-drag-preview"
            style={{
              left: draggingSymbol.clientX + 14,
              top: draggingSymbol.clientY + 14,
            }}
            className="fixed z-50 pointer-events-none flex items-center gap-2.5 px-2.5 py-2 rounded-md bg-[var(--fs-surface)] border border-[var(--fs-accent)] shadow-2xl"
          >
            <div className="w-12 h-9 bg-[#F8FAFC] rounded border border-slate-300/80 flex items-center justify-center px-1 overflow-hidden shrink-0">
              <svg
                viewBox={`${-pad} ${-pad} ${tw + pad * 2} ${th + pad * 2}`}
                preserveAspectRatio="xMidYMid meet"
                className="w-full h-8"
              >
                <SymbolGraphic
                  type={dragDef.id}
                  width={tw}
                  height={th}
                  properties={effProps}
                  thumbnail
                />
              </svg>
            </div>
            <div className="min-w-0">
              <div className="text-xs font-semibold text-[var(--fs-text-1)] whitespace-nowrap">
                {dragSnap ? dragSnap.name : dragDef.shortName}
                {draggingSymbol.rotation ? ` (${draggingSymbol.rotation}°)` : ''}
              </div>
              <div className="text-[10px] text-[var(--fs-accent-text)] whitespace-nowrap">
                {canDropOnCanvas ? 'Drop on canvas · R to rotate' : 'Switch to 2D or Split to drop'}
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}

const ToolbarIconBtn: React.FC<{
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  testId?: string;
  disabled?: boolean;
  onClick: () => void;
}> = ({ icon: Icon, title, testId, disabled, onClick }) => (
  <button
    type="button"
    data-testid={testId}
    title={title}
    aria-label={title}
    disabled={disabled}
    onClick={onClick}
    className={`p-1.5 rounded-md transition-colors shrink-0 ${
      disabled
        ? 'text-[var(--fs-text-4)] opacity-50 cursor-not-allowed'
        : 'text-[var(--fs-text-2)] hover:text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated)] cursor-pointer'
    }`}
  >
    <Icon className="w-4 h-4" />
  </button>
);

export default App;
