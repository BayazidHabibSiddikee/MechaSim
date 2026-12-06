import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
  Cpu,
  FolderTree,
  Shapes,
  PanelLeft,
  PanelRight,
  X,
  AudioWaveform,
  Loader2,
  Usb,
  Maximize2,
  FileText,
  BarChart3,
  ArrowDownUp,
  Download,
  ImageDown,
  Upload,
  Keyboard,
  GripVertical,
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
  SimMode,
  ToolId,
  WireSegmentRef,
  WorldPort,
} from './types/circuit';
import { getPolylineMidpoint } from './utils/wireVisuals';
import { findNearestPointOnConnections } from './utils/wireRouter';
import { computeGhostPlacementSnap } from './utils/snapGuides';
import { PLCMemory } from './plc/types';
import { ImportedCadModel } from './core/cad/types';
import { CIRCUIT_PRESETS } from './presets/circuits';
import { MCU_TYPES, SYMBOL_MAP } from './symbols/catalog';
import { SymbolGraphic } from './symbols/renderer';
import { soundFX } from './utils/sound';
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
import { useCircuitValidation } from './hooks/useCircuitValidation';
import { useViewport } from './hooks/useViewport';
import { useProjectFilesystem } from './hooks/useProjectFilesystem';
import { usePlcController } from './hooks/usePlcController';
import { SymbolLibraryPanel, SensorTemplateOverride } from './components/SymbolLibraryPanel';
import { ProjectExplorerPanel } from './components/ProjectExplorerPanel';
import { DocumentTabBar } from './components/DocumentTabBar';
import { CadImportModal } from './components/CadImportModal';
import { CircuitCanvas } from './components/CircuitCanvas';
import { DigitalTwinView } from './components/DigitalTwinView';
import { LadderEditor } from './components/LadderEditor';
import { PropertiesPanel } from './components/PropertiesPanel';
import { PlcEditorDrawer } from './components/PlcEditorDrawer';
import { McuIdeDrawer } from './components/McuIdeDrawer';
import { HelpModal } from './components/HelpModal';
import { KeyboardShortcutsCheatSheetModal } from './components/KeyboardShortcutsCheatSheetModal';
import { TelemetryGraph } from './components/TelemetryGraph';
import { SimulationLogsConsole, SimLogEntry } from './components/SimulationLogsConsole';
import { SettingsModal, SettingsModalTab } from './components/SettingsModal';
import { AddonsManagerModal } from './components/AddonsManagerModal';
import { SimulationScope } from './components/SimulationScope';
import { AutomationRoadmapModal } from './components/AutomationRoadmapModal';
import { LearnBookModal } from './components/LearnBookModal';
import { PartsListModal } from './components/PartsListModal';
import {
  ActiveDragSymbol,
  SymbolDragGhostPreview,
} from './components/SymbolDragGhostPreview';
import { HardwareLabView } from './components/HardwareLabView';
import { HeaderMoreMenu, MoreSubmenuId } from './components/HeaderMoreMenu';
import {
  SpicePcbWorkbenchModal,
  SpicePcbWorkbenchTab,
} from './components/SpicePcbWorkbenchModal';
import { EcadInteropModal, EcadInteropTab } from './components/EcadInteropModal';
import { PowerElectronicsModal } from './components/PowerElectronicsModal';
import { RoboSimLogoIcon } from './components/RoboSimLogoIcon';
import { HeatMapFocus } from './utils/heatMap';
import {
  buildBomDragPayload,
  buildComponentCostingSummary,
  formatUsd,
} from './utils/componentCosting';
import { PngExportOptions, exportSvgElementToPng } from './utils/exportPng';
import { sanitizeDownloadFilename, triggerTextDownload } from './utils/download';
import {
  Model3DExportFormat,
  downloadExported3DModel,
  exportCadModelTo3DModel,
  exportCircuitAssemblyTo3DModel,
} from './utils/export3dModel';
import {
  ExportTargetKind,
  PreExportValidationReport,
  validateCircuitConnectivityForExport,
} from './utils/exportValidation';
import { PreExportValidationModal } from './components/PreExportValidationModal';
import type { PcbLayoutResult } from './engine/ultiboardPcbEngine';

function inferCircuitDomain(_comps: CircuitComponent[], fallbackMode: SimMode): DomainMode {
  if (fallbackMode === 'master') return 'all';
  return fallbackMode;
}

export function App() {
  const initialPreset = CIRCUIT_PRESETS[0];

  const [circuitName, setCircuitName] = useState(initialPreset.data.name ?? 'Untitled');
  const [simMode, setSimMode] = useState<SimMode>(initialPreset.mode);
  const [activeDomain, setActiveDomain] = useState<DomainMode>(
    initialPreset.recommendedDomain ?? inferCircuitDomain(initialPreset.data.components, initialPreset.mode)
  );
  const [activeTool, setActiveTool] = useState<ToolId>('select');
  const [activeSymbolId, setActiveSymbolId] = useState<string | null>('gear_pump');

  const [settings, setSettings] = useState<WorkspaceSettings>(() => loadWorkspaceSettings());
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState<SettingsModalTab>('ui');
  const [addonsOpen, setAddonsOpen] = useState(false);
  const [snapshots, setSnapshots] = useState<ProjectSnapshotEntry[]>(() => loadProjectSnapshots());
  const [resizingSide, setResizingSide] = useState<'left' | 'right' | null>(null);

  const initialCompId = initialPreset.data.components[0]?.id ?? null;
  const [selectedCompId, setSelectedCompId] = useState<string | null>(initialCompId);
  const [selectedCompIds, setSelectedCompIds] = useState<string[]>(
    initialCompId ? [initialCompId] : []
  );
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

  const [leftTab, setLeftTab] = useState<'symbols' | 'files'>('symbols');
  const [viewMode, setViewMode] = useState<WorkspaceViewMode>('2d');
  const [preHardwareContext, setPreHardwareContext] = useState<WorkspacePanelSnapshot | null>(null);
  const [hardwareTargetId, setHardwareTargetId] = useState<string | null>(null);
  const [graphOpen, setGraphOpen] = useState(false);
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
    const filename = `mechasim-simulation-logs-${new Date().toISOString().slice(0, 10)}.txt`;
    triggerTextDownload(`${header}\n${body}\n`, filename, 'text/plain;charset=utf-8');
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
  const scopeProbesRef = useRef<ScopeProbeMarker[]>(scopeProbes);
  scopeProbesRef.current = scopeProbes;
  const probeEventTokenRef = useRef(0);
  const [roadmapOpen, setRoadmapOpen] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [helpOpen, setHelpOpen] = useState(false);
  const [cheatSheetOpen, setCheatSheetOpen] = useState(false);
  const [learnOpen, setLearnOpen] = useState(false);
  const [partsListOpen, setPartsListOpen] = useState(false);
  const [cadModalOpen, setCadModalOpen] = useState(false);
  const [spicePcbOpen, setSpicePcbOpen] = useState(false);
  const [powerFftOpen, setPowerFftOpen] = useState(false);
  const [spicePcbTab, setSpicePcbTab] = useState<SpicePcbWorkbenchTab>('pcb');
  const [externalKiCadPcb, setExternalKiCadPcb] = useState<{
    layout: PcbLayoutResult;
    title: string;
    token: number;
  } | null>(null);
  const [ecadBridgeOpen, setEcadBridgeOpen] = useState(false);
  const [ecadBridgeTab, setEcadBridgeTab] = useState<EcadInteropTab>('export');
  const [pendingPreExport, setPendingPreExport] = useState<{
    report: PreExportValidationReport;
    proceed: () => void | Promise<void>;
  } | null>(null);
  const [preExportBusy, setPreExportBusy] = useState(false);
  const [presetsOpen, setPresetsOpen] = useState(false);
  const [fileMenuOpen, setFileMenuOpen] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [moreSubmenu, setMoreSubmenu] = useState<MoreSubmenuId>(null);
  const [clockTime, setClockTime] = useState<string>(() =>
    new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false })
  );
  const [sensorTemplates, setSensorTemplates] = useState<Record<string, SensorTemplateOverride>>({});
  const [symbolDragArmed, setSymbolDragArmed] = useState(false);
  const [draggingSymbol, setDraggingSymbol] = useState<ActiveDragSymbol | null>(null);
  const pendingSymbolDragRef = useRef<{
    symbolId: string;
    startX: number;
    startY: number;
    properties?: Record<string, number | string | boolean>;
    label?: string;
    customName?: string;
    source?: 'library' | 'bom';
    bomRowKey?: string;
  } | null>(null);
  const draggingSymbolRef = useRef(draggingSymbol);
  draggingSymbolRef.current = draggingSymbol;
  const suppressBomClickRef = useRef(false);

  const svgRef = useRef<SVGSVGElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const presetsMenuRef = useRef<HTMLDivElement | null>(null);
  const fileMenuRef = useRef<HTMLDivElement | null>(null);
  const moreMenuRef = useRef<HTMLDivElement | null>(null);
  const validationPopoverRef = useRef<HTMLDivElement | null>(null);
  const resizeDragRef = useRef<{ side: 'left' | 'right'; startX: number; startWidth: number } | null>(null);
  const plcMemoryRef = useRef<PLCMemory | null>(null);
  const simStepIfActiveRef = useRef<
    (nextComps: CircuitComponent[], nextConns: CircuitConnection[]) => void
  >(() => {});
  const fsSyncRef = useRef<
    (nextComps: CircuitComponent[], nextConns: CircuitConnection[]) => void
  >(() => {});
  const loadFromFsRef = useRef<(data: CircuitData, mode: SimMode) => void>(() => {});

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
      setSelectedCompIds(selection.compIds);
      setSelectedCompId(
        selection.compIds.length > 0 ? selection.compIds[selection.compIds.length - 1] : null
      );
      setSelectedConnIds(selection.connIds);
      setSelectedConnId(
        selection.connIds.length > 0 ? selection.connIds[selection.connIds.length - 1] : null
      );
      setSelectedWireSegments(selection.wireSegments ?? []);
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
  const viewport = useViewport(svgRef, () => presentRef.current.components);

  // 5. Actual FluidSIM Filesystem (.prj workspace, .ct multi-document tabs, CAD model store)
  const fs = useProjectFilesystem({
    onOpenCircuit: (data, mode) => loadFromFsRef.current(data, mode),
    onOpenKiCadPcb: (pcbLayout, boardTitle) => {
      setExternalKiCadPcb({ layout: pcbLayout, title: boardTitle, token: Date.now() });
      setSpicePcbTab('pcb');
      setSpicePcbOpen(true);
    },
    onStatus: setStatusMsg,
    fileSettings: settings.fileSettings,
    enabledAddons: settings.enabledAddons,
  });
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
    window.setTimeout(viewport.fitView, 30);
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

  const handlePlaceSymbol = useCallback(
    (
      symbolId: string,
      pt: Point,
      keepPlacing = false,
      explicitProperties?: Record<string, number | string | boolean>,
      customName?: string
    ): string | undefined => {
      const tplOverride = sensorTemplates[symbolId]?.defaults;
      const placedId = history.placeSymbol(
        symbolId,
        pt,
        gridSize,
        snapToGrid,
        explicitProperties ?? tplOverride,
        customName
      );
      if (!keepPlacing) {
        setActiveTool('select');
      }
      return placedId;
    },
    [history, gridSize, snapToGrid, sensorTemplates]
  );

  const symbolDragContextRef = useRef({
    zoom: viewport.zoom,
    pan: viewport.pan,
    setCursorPos: viewport.setCursorPos,
    gridSize,
    snapToGrid,
    viewMode,
    handlePlaceSymbol,
    closeValidation: validation.closeValidation,
    closePartsList: () => setPartsListOpen(false),
  });
  symbolDragContextRef.current = {
    zoom: viewport.zoom,
    pan: viewport.pan,
    setCursorPos: viewport.setCursorPos,
    gridSize,
    snapToGrid,
    viewMode,
    handlePlaceSymbol,
    closeValidation: validation.closeValidation,
    closePartsList: () => setPartsListOpen(false),
  };

  const handleStartSymbolDrag = useCallback(
    (
      symbolId: string,
      clientX: number,
      clientY: number,
      options?: {
        properties?: Record<string, number | string | boolean>;
        label?: string;
        customName?: string;
        source?: 'library' | 'bom';
        bomRowKey?: string;
      }
    ) => {
      suppressBomClickRef.current = false;
      pendingSymbolDragRef.current = {
        symbolId,
        startX: clientX,
        startY: clientY,
        properties: options?.properties ? { ...options.properties } : undefined,
        label: options?.label,
        customName: options?.customName,
        source: options?.source ?? 'library',
        bomRowKey: options?.bomRowKey,
      };
      setSymbolDragArmed(true);
    },
    []
  );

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
        const active: ActiveDragSymbol = {
          symbolId: pending.symbolId,
          clientX: e.clientX,
          clientY: e.clientY,
          properties: pending.properties,
          label: pending.label,
          customName: pending.customName,
          source: pending.source,
          bomRowKey: pending.bomRowKey,
        };
        draggingSymbolRef.current = active;
        setDraggingSymbol(active);
        setActiveSymbolId(pending.symbolId);
        if (pending.source === 'bom') {
          suppressBomClickRef.current = true;
          symbolDragContextRef.current.closeValidation();
          symbolDragContextRef.current.closePartsList();
        }
        document.body.style.cursor = 'grabbing';
        document.body.style.userSelect = 'none';
        updateCanvasCursor(e.clientX, e.clientY);
        return;
      }

      const next = {
        ...curDrag,
        clientX: e.clientX,
        clientY: e.clientY,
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
            const def = SYMBOL_MAP[curDrag.symbolId];
            const [gw, gh] = def?.defaultSize ?? [80, 60];
            const dropPt = computeGhostPlacementSnap(
              { x: sx, y: sy },
              gw,
              gh,
              history.presentRef.current.components,
              {
                gridSize: ctx.gridSize,
                snapToGrid: ctx.snapToGrid,
                threshold: Math.max(6, Math.min(16, 10 / ctx.zoom)),
              }
            ).center;
            const placedId = ctx.handlePlaceSymbol(
              curDrag.symbolId,
              dropPt,
              false,
              curDrag.properties,
              curDrag.customName
            );
            if (placedId && curDrag.source === 'bom') {
              const propCount = curDrag.properties ? Object.keys(curDrag.properties).length : 0;
              const itemLabel = curDrag.label || SYMBOL_MAP[curDrag.symbolId]?.shortName || curDrag.symbolId;
              setStatusMsg(
                propCount > 0
                  ? `Placed ${itemLabel} from BOM with ${propCount} associated ${propCount === 1 ? 'property' : 'properties'}`
                  : `Placed ${itemLabel} from BOM`
              );
            }
          }
        }
      }
      cleanupDrag();
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && draggingSymbolRef.current) {
        e.preventDefault();
        e.stopImmediatePropagation();
        cleanupDrag();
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
      loadFromFsRef.current(preset.data, preset.mode);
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

  const handleNewCircuit = () => {
    const count = Object.values(fs.project.nodes).filter((n) => n.kind === 'circuit').length;
    const ext = settings.fileSettings.defaultCircuitFormat;
    fs.createNewCircuitFile(`circuit_${count + 1}${ext}`, simMode);
    soundFX.place();
  };

  const requestExportWithValidation = useCallback(
    (
      targetKind: ExportTargetKind,
      targetLabel: string,
      proceed: () => void | Promise<void>,
      overrideData?: {
        components?: CircuitComponent[];
        connections?: CircuitConnection[];
        cadModels?: ImportedCadModel[];
      }
    ) => {
      const { components: curComps, connections: curConns } = presentRef.current;
      const report = validateCircuitConnectivityForExport({
        components: overrideData?.components ?? curComps,
        connections: overrideData?.connections ?? curConns,
        cadModels: overrideData?.cadModels ?? fs.cadModels,
        targetKind,
        targetLabel,
      });
      if (report.hasIssues) {
        soundFX.error();
        setPendingPreExport({ report, proceed });
        setStatusMsg(report.summary);
        return;
      }
      void proceed();
    },
    [fs.cadModels, presentRef]
  );

  const performSaveCtDirect = useCallback(() => {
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

  const handleSaveJSON = useCallback(() => {
    requestExportWithValidation(
      'circuit_file',
      sanitizeDownloadFilename(circuitName || 'circuit', 'ct', 'circuit'),
      performSaveCtDirect
    );
  }, [circuitName, performSaveCtDirect, requestExportWithValidation]);

  const handleDownloadProjectPrj = useCallback(() => {
    requestExportWithValidation(
      'project_bundle',
      sanitizeDownloadFilename(fs.project.name || circuitName || 'project', 'prj', 'project'),
      fs.downloadProjectPrj
    );
  }, [circuitName, fs.downloadProjectPrj, fs.project.name, requestExportWithValidation]);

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

  const handleToggleWireLayers = useCallback(() => {
    const next = !settings.showWireLayers;
    setSettings((prev) => ({ ...prev, showWireLayers: next }));
    setStatusMsg(
      next
        ? 'Wire layer depth badges & elevation shadows shown'
        : 'Wire layer depth indicators hidden'
    );
  }, [settings.showWireLayers]);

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

  const handleOpenFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    const res = await fs.importFilesFromDisk(files);
    if (res.importedCadIds.length > 0) {
      selectSingleComp(null);
      setSelectedConnId(null);
      handleSwitchViewMode('3d');
      setLeftTab('files');
    }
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

  const performExportSvgDirect = useCallback(() => {
    if (!settings.enabledAddons.telemetry_data_export) {
      setStatusMsg('Enable "Telemetry CSV & Vector SVG Exporter" in Add-ons Manager to export SVG.');
      return;
    }
    if (!svgRef.current) return;
    const raw = new XMLSerializer().serializeToString(svgRef.current);
    const filename = sanitizeDownloadFilename(circuitName || 'circuit', 'svg', 'circuit');
    triggerTextDownload(raw, filename, 'image/svg+xml;charset=utf-8');
    setStatusMsg(`Exported ${filename}`);
  }, [circuitName, settings.enabledAddons.telemetry_data_export]);

  const handleExportSVG = useCallback(() => {
    if (!settings.enabledAddons.telemetry_data_export) {
      setStatusMsg('Enable "Telemetry CSV & Vector SVG Exporter" in Add-ons Manager to export SVG.');
      return;
    }
    requestExportWithValidation(
      'circuit_file',
      sanitizeDownloadFilename(circuitName || 'circuit', 'svg', 'circuit'),
      performExportSvgDirect
    );
  }, [circuitName, performExportSvgDirect, requestExportWithValidation, settings.enabledAddons.telemetry_data_export]);

  const performExportPngDirect = useCallback(
    async (options?: PngExportOptions) => {
      if (!svgRef.current) return;
      try {
        const res = await exportSvgElementToPng(svgRef.current, circuitName, options);
        setStatusMsg(`Exported high-res PNG (${res.widthPx}×${res.heightPx} @ ${res.scale}×): ${res.filename}`);
        appendSimLog(
          'status',
          'system',
          `Exported high-resolution PNG schematic: ${res.filename} (${res.widthPx}×${res.heightPx}px @ ${res.scale}x).`
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Failed to export PNG image.';
        setStatusMsg(msg);
        appendSimLog('error', 'system', `PNG export failed: ${msg}`);
      }
    },
    [appendSimLog, circuitName]
  );

  const handleExportPng = useCallback(
    async (options?: PngExportOptions) => {
      if (!svgRef.current) return;
      requestExportWithValidation(
        'circuit_file',
        sanitizeDownloadFilename(circuitName || 'circuit', 'png', 'circuit'),
        () => performExportPngDirect(options)
      );
    },
    [circuitName, performExportPngDirect, requestExportWithValidation]
  );

  const handleDownloadCircuitJson = useCallback(() => {
    const filename = sanitizeDownloadFilename(circuitName || 'circuit', 'json', 'circuit');
    requestExportWithValidation('circuit_file', filename, () => {
      const { components: curComps, connections: curConns } = presentRef.current;
      const payload: CircuitData = {
        name: circuitName,
        mode: simMode,
        components: curComps,
        connections: curConns,
      };
      triggerTextDownload(JSON.stringify(payload, null, 2), filename, 'application/json;charset=utf-8');
      soundFX.place();
      setStatusMsg(`Downloaded circuit JSON: ${filename}`);
    });
  }, [circuitName, simMode, presentRef, requestExportWithValidation]);

  const handleDownloadCircuitNode = useCallback(
    (nodeId: string) => {
      const node = fs.project.nodes[nodeId];
      if (!node || node.kind !== 'circuit') return;
      const { components: curComps, connections: curConns } = presentRef.current;
      const isActive = nodeId === fs.project.activeTabId;
      const targetCircuit: CircuitData = isActive
        ? {
            name: circuitName,
            mode: simMode,
            components: curComps,
            connections: curConns,
          }
        : (node.circuitData ?? { name: node.name, mode: simMode, components: [], connections: [] });

      requestExportWithValidation(
        'circuit_file',
        node.name || `${circuitName || 'circuit'}.ct`,
        () => {
          fs.downloadCircuitNode(nodeId, targetCircuit);
          soundFX.place();
        },
        {
          components: targetCircuit.components,
          connections: targetCircuit.connections,
          cadModels: [],
        }
      );
    },
    [circuitName, simMode, presentRef, fs, requestExportWithValidation]
  );

  const handleDownloadCadNode = useCallback(
    async (cadId: string, format: Model3DExportFormat = 'glb') => {
      const target = fs.cadModels.find((m) => m.id === cadId);
      if (!target) return;
      requestExportWithValidation(
        'cad_model',
        sanitizeDownloadFilename(target.name || 'cad_model', format, 'cad_model'),
        async () => {
          try {
            const artifact = await exportCadModelTo3DModel(target, format);
            downloadExported3DModel(artifact);
            soundFX.place();
            setStatusMsg(
              `Exported 3D CAD ${format.toUpperCase()}: ${artifact.filename} (${artifact.meshCount} meshes)`
            );
          } catch (err) {
            const msg = err instanceof Error ? err.message : 'Failed to export CAD 3D model.';
            setStatusMsg(msg);
            appendSimLog('error', 'system', `CAD 3D export failed: ${msg}`);
          }
        },
        {
          components: [],
          connections: [],
          cadModels: [target],
        }
      );
    },
    [appendSimLog, fs.cadModels, requestExportWithValidation]
  );

  const performExport3DModelDirect = useCallback(
    async (format: Model3DExportFormat = 'glb') => {
      try {
        const { components: curComps, connections: curConns } = presentRef.current;
        const artifact = await exportCircuitAssemblyTo3DModel(
          {
            components: curComps,
            connections: curConns,
            cadModels: fs.cadModels,
            circuitName: circuitName || 'MechaSim_Assembly',
          },
          format
        );
        downloadExported3DModel(artifact);
        soundFX.place();
        const msg = `Exported 3D ${format.toUpperCase()} (${artifact.filename} · ${artifact.meshCount} meshes)`;
        setStatusMsg(msg);
        appendSimLog('status', 'system', msg);
      } catch (err) {
        const msg = err instanceof Error ? err.message : `Failed to export 3D .${format} model.`;
        setStatusMsg(msg);
        appendSimLog('error', 'system', `3D export failed: ${msg}`);
      }
    },
    [appendSimLog, circuitName, fs.cadModels, presentRef]
  );

  const handleExport3DModel = useCallback(
    async (format: Model3DExportFormat = 'glb') => {
      requestExportWithValidation(
        '3d_assembly',
        sanitizeDownloadFilename(circuitName || 'MechaSim_Assembly', format, 'mechasim_3d_assembly'),
        () => performExport3DModelDirect(format)
      );
    },
    [circuitName, performExport3DModelDirect, requestExportWithValidation]
  );

  const handleImportEcadCircuit = useCallback(
    (importedCircuit: CircuitData, sourceLabel: string) => {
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
      window.setTimeout(viewport.fitView, 30);
      setStatusMsg(
        `Imported ${importedCircuit.components.length} parts & ${rebuilt.length} wires from ${sourceLabel}`
      );
    },
    [sim, gridSize, history, viewport]
  );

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
            sim.toggleSim();
            return;
          case 'sim_step':
            e.preventDefault();
            sim.stepSim();
            return;
          case 'sim_reset':
            e.preventDefault();
            sim.resetSim();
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
            handleSaveJSON();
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
            viewport.fitView();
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
          case 'tool_delete':
            setActiveTool('delete');
            return;
          case 'tool_annotate':
            setActiveTool('annotate');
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
          case 'print_circuit':
            e.preventDefault();
            if (typeof window !== 'undefined' && typeof window.print === 'function') {
              window.print();
            }
            setStatusMsg('Opened browser print dialog for current circuit view');
            return;
        }
      }

      if (!e.ctrlKey && !e.metaKey && !e.altKey && e.key === 'Escape') {
        setHelpOpen(false);
        setCheatSheetOpen(false);
        setLearnOpen(false);
        setPartsListOpen(false);
        setCadModalOpen(false);
        setSettingsOpen(false);
        setAddonsOpen(false);
        setEcadBridgeOpen(false);
        setSpicePcbOpen(false);
        setPowerFftOpen(false);
        setRoadmapOpen(false);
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
  ]);

  const selectedComp = components.find((c) => c.id === selectedCompId) ?? null;
  const selectedConn = connections.find((c) => c.id === selectedConnId) ?? null;
  const selectedCadModel = fs.cadModels.find((m) => m.id === fs.selectedCadId) ?? null;
  const plcEditorComp = components.find((c) => c.id === plcEditorCompId) ?? null;
  const mcuEditorComp = components.find((c) => c.id === mcuEditorCompId) ?? null;
  const fileAcceptString = buildAcceptStringFromAddons(settings.enabledAddons);
  const enabledAddonsCount = FILE_SYSTEM_ADDONS.filter((a) => settings.enabledAddons[a.id]).length;
  const isHardwareView = viewMode === 'hardware';

  return (
    <div className="h-screen w-screen flex flex-col bg-[var(--fs-bg)] text-[var(--fs-text-1)] overflow-hidden">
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
              From Simulation To Creation
            </span>
          </div>
          <div className="hidden sm:block h-4 w-px bg-[var(--fs-border)] shrink-0" />
          <div className="hidden sm:flex items-center gap-1.5 min-w-0 max-w-[160px] xl:max-w-[230px]">
            <span
              title={circuitName}
              className="text-xs font-medium text-[var(--fs-text-2)] truncate"
            >
              {circuitName}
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
                  className="absolute left-0 top-full mt-1.5 w-64 bg-[var(--fs-surface)] border border-[var(--fs-border-strong)] rounded-lg shadow-2xl z-40 py-1 text-xs"
                >
                  <button
                    type="button"
                    onClick={() => {
                      setFileMenuOpen(false);
                      handleNewCircuit();
                    }}
                    className="w-full flex items-center gap-2 px-3 py-1.5 text-left text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated)] cursor-pointer"
                  >
                    <FilePlus2 className="w-3.5 h-3.5 text-[var(--fs-text-3)]" />
                    <span>New Circuit (.ct)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setFileMenuOpen(false);
                      fileInputRef.current?.click();
                    }}
                    className="w-full flex items-center gap-2 px-3 py-1.5 text-left text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated)] cursor-pointer"
                  >
                    <FolderOpen className="w-3.5 h-3.5 text-[var(--fs-text-3)]" />
                    <span>Open / Import Any File...</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setFileMenuOpen(false);
                      handleSaveJSON();
                    }}
                    className="w-full flex items-center gap-2 px-3 py-1.5 text-left text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated)] cursor-pointer"
                  >
                    <Save className="w-3.5 h-3.5 text-[var(--fs-text-3)]" />
                    <span>Save Circuit (.ct)</span>
                  </button>
                  <button
                    type="button"
                    data-testid="file-menu-download-json-btn"
                    onClick={() => {
                      setFileMenuOpen(false);
                      handleDownloadCircuitJson();
                    }}
                    className="w-full flex items-center justify-between px-3 py-1.5 text-left text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated)] cursor-pointer"
                  >
                    <span className="flex items-center gap-2">
                      <Download className="w-3.5 h-3.5 text-[var(--fs-text-3)]" />
                      <span>Download Circuit (.json)</span>
                    </span>
                    <span className="font-mono text-[10px] text-[var(--fs-text-4)]">.json</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setFileMenuOpen(false);
                      handleDownloadProjectPrj();
                    }}
                    className="w-full flex items-center gap-2 px-3 py-1.5 text-left text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated)] cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5 text-[var(--fs-text-3)]" />
                    <span>Export Project (.prj)</span>
                  </button>
                  <div className="my-1 border-t border-[var(--fs-border)]" />
                  <button
                    type="button"
                    data-testid="file-menu-export-hub-btn"
                    onClick={() => {
                      setFileMenuOpen(false);
                      setEcadBridgeTab('export');
                      setEcadBridgeOpen(true);
                    }}
                    className="w-full flex items-center justify-between px-3 py-1.5 text-left text-[var(--fs-accent-text)] font-semibold hover:bg-[var(--fs-elevated)] cursor-pointer"
                  >
                    <span className="flex items-center gap-2">
                      <ArrowDownUp className="w-3.5 h-3.5" />
                      <span>Export Presets &amp; ECAD...</span>
                    </span>
                    <span className="font-mono text-[10px]">ALL</span>
                  </button>
                  <button
                    type="button"
                    data-testid="file-menu-import-ecad-btn"
                    onClick={() => {
                      setFileMenuOpen(false);
                      setEcadBridgeTab('import');
                      setEcadBridgeOpen(true);
                    }}
                    className="w-full flex items-center gap-2 px-3 py-1.5 text-left text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated)] cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5 text-[var(--fs-ok-text)]" />
                    <span>Import KiCad / SPICE / EDIF...</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setFileMenuOpen(false);
                      setCadModalOpen(true);
                    }}
                    className="w-full flex items-center gap-2 px-3 py-1.5 text-left text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated)] cursor-pointer"
                  >
                    <Box className="w-3.5 h-3.5 text-[var(--fs-text-3)]" />
                    <span>Import CAD (.STEP / .STL)...</span>
                  </button>
                  <div className="my-1 border-t border-[var(--fs-border)]" />
                  <button
                    type="button"
                    data-testid="file-menu-export-glb-btn"
                    onClick={() => {
                      setFileMenuOpen(false);
                      void handleExport3DModel('glb');
                    }}
                    className="w-full flex items-center justify-between px-3 py-1.5 text-left text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated)] cursor-pointer"
                  >
                    <span className="flex items-center gap-2">
                      <Box className="w-3.5 h-3.5 text-cyan-400" />
                      <span>Export 3D Assembly (.glb)</span>
                    </span>
                    <span className="font-mono text-[10px] text-[var(--fs-text-4)]">.glb</span>
                  </button>
                  <button
                    type="button"
                    data-testid="file-menu-export-stl-btn"
                    onClick={() => {
                      setFileMenuOpen(false);
                      void handleExport3DModel('stl');
                    }}
                    className="w-full flex items-center justify-between px-3 py-1.5 text-left text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated)] cursor-pointer"
                  >
                    <span className="flex items-center gap-2">
                      <Box className="w-3.5 h-3.5 text-indigo-400" />
                      <span>Export 3D Mesh (.stl)</span>
                    </span>
                    <span className="font-mono text-[10px] text-[var(--fs-text-4)]">.stl</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setFileMenuOpen(false);
                      handleExportSVG();
                    }}
                    className="w-full flex items-center justify-between px-3 py-1.5 text-left text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated)] cursor-pointer"
                  >
                    <span className="flex items-center gap-2">
                      <Download className="w-3.5 h-3.5 text-sky-400" />
                      <span>Export Vector SVG</span>
                    </span>
                    <span className="font-mono text-[10px] text-[var(--fs-text-4)]">.svg</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setFileMenuOpen(false);
                      void handleExportPng();
                    }}
                    className="w-full flex items-center justify-between px-3 py-1.5 text-left text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated)] cursor-pointer"
                  >
                    <span className="flex items-center gap-2">
                      <ImageDown className="w-3.5 h-3.5 text-emerald-400" />
                      <span>Export High-Res PNG</span>
                    </span>
                    <span className="font-mono text-[10px] text-[var(--fs-text-4)]">.png</span>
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
                <div className="absolute left-0 top-full mt-1.5 w-80 max-h-[70vh] overflow-y-auto bg-[var(--fs-surface)] border border-[var(--fs-border-strong)] rounded-lg shadow-2xl z-40 py-1.5">
                  {CIRCUIT_PRESETS.map((preset) => (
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
              onClick={() => handleSwitchViewMode('plc')}
              aria-pressed={viewMode === 'plc'}
              className={`flex items-center gap-1 px-2 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
                viewMode === 'plc'
                  ? 'bg-emerald-600/20 text-[var(--fs-ok-text)] border border-emerald-500/50'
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
              <span>Hardware</span>
            </button>
            <button
              type="button"
              data-testid="header-open-spice-pcb-btn"
              onClick={() => setSpicePcbOpen(true)}
              aria-pressed={spicePcbOpen}
              title="Transistor-Level Analog/RF SPICE Parameter Sweeps, Monte Carlo Yield Analysis & Ultiboard Gerber PCB Layout"
              className={`flex items-center gap-1 px-2 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
                spicePcbOpen
                  ? 'bg-[var(--fs-accent-soft)] text-[var(--fs-accent-text)] border border-[var(--fs-accent-border)] font-semibold'
                  : 'text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)] border border-transparent'
              }`}
            >
              <Activity className="w-3.5 h-3.5 shrink-0" />
              <span>SPICE / PCB</span>
            </button>
            <button
              type="button"
              data-testid="header-open-power-fft-btn"
              onClick={() => setPowerFftOpen(true)}
              aria-pressed={powerFftOpen}
              title="Power Electronics SPWM Inverter & Harmonic Spectrum FFT Analyzer"
              className={`flex items-center gap-1 px-2 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
                powerFftOpen
                  ? 'bg-[var(--fs-accent-soft)] text-[var(--fs-accent-text)] border border-[var(--fs-accent-border)] font-semibold'
                  : 'text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)] border border-transparent'
              }`}
            >
              <BarChart3 className="w-3.5 h-3.5 shrink-0" />
              <span>Power FFT</span>
            </button>
          </div>

          {/* Group 3: Canvas Edit & Domain Mode */}
          {!isHardwareView && (
            <div className="hidden md:flex items-center gap-0.5">
              <div className="h-4 w-px bg-[var(--fs-border)] mx-0.5 shrink-0" />
              <ToolbarIconBtn icon={Undo2} title="Undo (Ctrl+Z)" disabled={!history.canUndo} onClick={history.undo} />
              <ToolbarIconBtn icon={Redo2} title="Redo (Ctrl+Y)" disabled={!history.canRedo} onClick={history.redo} />
              <ToolbarIconBtn
                icon={Maximize2}
                testId="header-fit-view-btn"
                title="Fit View to Circuit (F)"
                disabled={viewMode === 'plc'}
                onClick={viewport.fitView}
              />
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
              onClick={sim.toggleSim}
              className={`flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                sim.simRunning
                  ? 'bg-amber-600 hover:bg-amber-500 text-white'
                  : 'bg-[var(--fs-accent)] hover:bg-[var(--fs-accent-hover)] text-white'
              }`}
            >
              {sim.simRunning ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
              <span>{sim.simRunning ? 'Pause' : 'Run'}</span>
            </button>

            <ToolbarIconBtn icon={RotateCcw} title="Reset Simulation (F7)" onClick={() => sim.resetSim()} />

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
                setSpicePcbOpen(true);
              }}
              onOpenEcadBridge={(tab) => {
                setEcadBridgeTab(tab);
                setEcadBridgeOpen(true);
              }}
              onExportLogs={handleExportLogs}
              onExportSvg={handleExportSVG}
              onExportPng={() => void handleExportPng()}
              onExportPrj={handleDownloadProjectPrj}
              onChangeTheme={handleChangeTheme}
              onOpenSettings={handleOpenSettings}
              onOpenAddons={() => setAddonsOpen(true)}
              enabledAddonsCount={enabledAddonsCount}
              soundEnabled={soundEnabled}
              onToggleSound={() => setSoundEnabled((v) => !v)}
              onOpenLearn={() => setLearnOpen(true)}
              onOpenHelp={() => setHelpOpen(true)}
            />
          </div>
        </div>
      </header>

      {/* Main 3-Pane CAD Workspace (Full-Screen when Hardware IDE is selected) */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        {/* Resizable & Removable Left Workbench Rail — Hidden in Hardware IDE mode */}
        {!isHardwareView && settings.leftPanelOpen && (
          <>
            <aside
              style={{ width: settings.leftPanelWidth }}
              aria-label="Left Library and Explorer Panel"
              className="shrink-0 bg-[var(--fs-surface)] flex flex-col h-full min-h-0 overflow-hidden"
            >
              <div className="flex items-center gap-1 p-1.5 bg-[var(--fs-surface-alt)] border-b border-[var(--fs-border)] shrink-0">
                <div className="grid grid-cols-2 gap-1 flex-1 min-w-0">
                  <button
                    type="button"
                    onClick={() => setLeftTab('symbols')}
                    className={`flex items-center justify-center gap-1.5 py-1.5 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                      leftTab === 'symbols'
                        ? 'bg-[var(--fs-accent)] text-white'
                        : 'text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated)]'
                    }`}
                  >
                    <Shapes className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">Symbols</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setLeftTab('files')}
                    className={`flex items-center justify-center gap-1.5 py-1.5 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                      leftTab === 'files'
                        ? 'bg-[var(--fs-accent)] text-white'
                        : 'text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated)]'
                    }`}
                  >
                    <FolderTree className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">Project Files</span>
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

              {leftTab === 'symbols' ? (
                <div className="flex-1 min-h-0 overflow-hidden">
                  <SymbolLibraryPanel
                    activeTool={activeTool}
                    onSelectTool={setActiveTool}
                    activeSymbolId={activeSymbolId}
                    onSelectSymbol={(symId) => {
                      setActiveSymbolId(symId);
                      const def = SYMBOL_MAP[symId];
                      if (def && activeTool !== 'place') {
                        setStatusMsg(`Selected ${def.shortName} — drag onto canvas to place`);
                      }
                    }}
                    onStartSymbolDrag={handleStartSymbolDrag}
                    draggingSymbolId={
                      draggingSymbol?.source !== 'bom' ? draggingSymbol?.symbolId ?? null : null
                    }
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
                </div>
              ) : (
                <ProjectExplorerPanel
                  project={fs.project}
                  dirtyTabIds={fs.dirtyTabIds}
                  selectedCadId={fs.selectedCadId}
                  filePickerAccept={fileAcceptString}
                  onOpenCircuit={(nodeId) => {
                    fs.openCircuitTab(nodeId);
                    if (viewMode === 'plc') handleSwitchViewMode('2d');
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
                  onExportPrj={handleDownloadProjectPrj}
                  onDownloadCircuit={handleDownloadCircuitNode}
                  onDownloadCad={(cadId) => void handleDownloadCadNode(cadId, 'glb')}
                  onRenameProject={fs.renameProject}
                  onResetWorkspace={fs.resetToDefaultWorkspace}
                  onClearRecentFiles={fs.clearRecentFiles}
                  historyEntries={history.historyEntries}
                  historyIndex={history.historyIndex}
                  canUndo={history.canUndo}
                  canRedo={history.canRedo}
                  onJumpToHistory={history.jumpToHistory}
                  onUndo={history.undo}
                  onRedo={history.redo}
                  onClearHistory={history.clearHistory}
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
          {!isHardwareView && (
            <DocumentTabBar
              project={fs.project}
              dirtyTabIds={fs.dirtyTabIds}
              onSelectTab={(nodeId) => fs.openCircuitTab(nodeId)}
              onCloseTab={(nodeId) => fs.closeCircuitTab(nodeId)}
              onNewCircuitTab={handleNewCircuit}
            />
          )}

          <div className="flex-1 flex min-h-0 min-w-0 overflow-hidden relative">
            {viewMode === 'plc' ? (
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
              onChangeProgram={plc.setProgram}
              onTogglePlcRun={plc.togglePlcRun}
              onSingleScan={plc.singleScan}
              onResetPlc={plc.resetPlc}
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
            />
          ) : viewMode === 'hardware' ? (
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
              onToggleSimRunning={sim.toggleSim}
              onLoadCircuitPreset={handleLoadPreset}
              onOpenFullIde={(compId) => setMcuEditorCompId(compId)}
              onStatus={setStatusMsg}
            />
          ) : (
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
                    activeSymbolId={activeSymbolId}
                    simSnapshot={sim.simSnapshot}
                    simRunning={sim.simRunning}
                    simMode={simMode}
                    zoom={viewport.zoom}
                    pan={viewport.pan}
                    gridSize={gridSize}
                    snapToGrid={snapToGrid}
                    showPinLabels={showPinLabels}
                    showWireLayers={settings.showWireLayers}
                    circuitName={circuitName}
                    svgRef={svgRef}
                    onExportPng={handleExportPng}
                    onZoomChange={viewport.handleZoomChange}
                    onZoomIn={viewport.zoomIn}
                    onZoomOut={viewport.zoomOut}
                    onFitView={viewport.fitView}
                    onGridSizeChange={setGridSize}
                    onToggleSnapToGrid={() => setSnapToGrid((s) => !s)}
                    onTogglePinLabels={handleTogglePinLabels}
                    onOpenPlcEditor={(compId) => setPlcEditorCompId(compId)}
                    onOpenMcuIde={(compId) => setMcuEditorCompId(compId)}
                    onPanChange={viewport.setPan}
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
                    onGroupComps={history.groupComps}
                    onUngroupComps={history.ungroupComps}
                    onRenameGroup={history.renameGroup}
                    onAlignComps={(compIds, axis) =>
                      history.alignComps(compIds, axis, { gridSize, snapToGrid })
                    }
                    onAutoLayoutComps={(compIds) =>
                      history.autoLayoutComps(compIds, { gridSize, snapToGrid })
                    }
                    onToggleActuation={history.toggleActuation}
                    onUpdateField={history.updateField}
                    onUpdateProperty={history.updateProperty}
                    onUpdateProperties={history.updateProperties}
                    onChangeComponentType={history.changeComponentType}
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
                    externalDragSymbol={
                      draggingSymbol
                        ? {
                            symbolId: draggingSymbol.symbolId,
                            clientX: draggingSymbol.clientX,
                            clientY: draggingSymbol.clientY,
                            label: draggingSymbol.label,
                            properties:
                              draggingSymbol.properties ??
                              sensorTemplates[draggingSymbol.symbolId]?.defaults,
                          }
                        : null
                    }
                  />
                </div>
              )}

              {(viewMode === '3d' || viewMode === 'split') && (
                <div className="flex-1 min-w-0 h-full flex">
                  <DigitalTwinView
                    components={components}
                    connections={connections}
                    cadModels={fs.cadModels}
                    circuitName={circuitName}
                    selectedCompId={selectedCompId}
                    selectedCadId={fs.selectedCadId}
                    activeTool={activeTool}
                    simSnapshot={sim.simSnapshot}
                    simRunning={sim.simRunning}
                    simMode={simMode}
                    onStatus={setStatusMsg}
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
                    onOpenCadImport={() => setCadModalOpen(true)}
                    onMoveCompLive={history.moveCompLive}
                    onCommitMove={history.commitMove}
                    onRotateComp={history.rotateComp}
                    onUpdateCadTransform={(cadId, transform) =>
                      fs.updateCadModel(cadId, (m) => ({ ...m, transform }))
                    }
                  />
                </div>
              )}
              </div>
            )}

            {!isHardwareView && scopeOpen && (
              <div className="absolute left-3 right-3 bottom-3 z-30 shadow-2xl rounded-lg overflow-hidden border border-[var(--fs-border-strong)]">
                <SimulationScope
                  open={scopeOpen}
                  onClose={() => setScopeOpen(false)}
                  components={components}
                  connections={connections}
                  scopeProbes={scopeProbes}
                  lastSnappedProbeEvent={lastSnappedProbeEvent}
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

          {!isHardwareView && (
            <>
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
                displacementSeries={sim.displacementHistory}
                simRunning={sim.simRunning}
                plcRunning={plc.plcRunning}
                onClearSeries={sim.clearTelemetry}
              />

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

        {/* Resizable & Removable Right Inspector Panel — Hidden in Hardware IDE mode */}
        {!isHardwareView && settings.rightPanelOpen && (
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
                onOpenPlcEditor={(compId) => setPlcEditorCompId(compId)}
                onOpenMcuIde={(compId) => setMcuEditorCompId(compId)}
                onOpenHardwareLab={handleOpenHardwareLab}
                onRotate={() => handleRotateSelected(90)}
                onDuplicate={handleDuplicateSelected}
                onDelete={handleDeleteSelected}
                onUpdateCadModel={fs.updateCadModel}
                onDeleteCadModel={fs.deleteNode}
                onExportCadModel={(cadId, format) => handleDownloadCadNode(cadId, format)}
                onUpdateConnectionColor={history.updateConnectionColor}
                onUpdateConnectionsColor={history.updateConnectionsColor}
                onUpdateConnectionZIndex={history.updateConnectionZIndex}
              />
            </aside>
          </>
        )}
      </div>

      {/* Clean Bottom Status Bar */}
      <footer className="h-8 shrink-0 bg-[var(--fs-surface)] border-t border-[var(--fs-border)] px-2.5 flex items-center justify-between gap-2 text-[11px] text-[var(--fs-text-3)] select-none relative">
        {/* Left side: Left Panel toggle + concise status */}
        <div className="flex items-center gap-2 min-w-0 flex-1">
          {!isHardwareView && (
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

        {/* Right side: Quick Scope/Graph, Inspector Toggle, Coords, Sim Time, Digital Clock, Diagnostics */}
        <div className="flex items-center gap-2 shrink-0">
          {!isHardwareView && (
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

              <button
                type="button"
                data-testid="open-cheatsheet-modal-btn"
                onClick={() => setCheatSheetOpen(true)}
                title="Visual Keyboard Shortcuts Cheat Sheet & settings.keybindings Inspector"
                className="flex items-center gap-1 px-2 py-0.5 rounded border text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer bg-[var(--fs-elevated)] border-[var(--fs-border)] hover:bg-[var(--fs-elevated-hover)] text-[var(--fs-text-2)] hover:text-[var(--fs-text-1)]"
              >
                <Keyboard className="w-3 h-3 shrink-0" />
                <span className="hidden sm:inline">Shortcuts</span>
              </button>

              <div className="h-3.5 w-px bg-[var(--fs-border)] hidden lg:block" />
            </>
          )}

          <div className="hidden lg:flex items-center gap-2.5 font-mono tabular-nums text-[11px]">
            {!isHardwareView && (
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
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs font-semibold text-[var(--fs-text-1)]">Circuit Diagnostics</span>
                    <span className="text-[11px] font-mono tabular-nums text-[var(--fs-text-4)]">
                      {components.length} parts · {connections.length} wires
                    </span>
                  </div>
                  {validation.validationResults.length === 0 ? (
                    <p className="text-xs text-[var(--fs-ok-text)] py-1.5">No wiring or physics issues detected.</p>
                  ) : (
                    <div className="space-y-1.5 max-h-40 overflow-y-auto pr-0.5">
                      {validation.validationResults.map((res, idx) => (
                        <button
                          key={idx}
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
                          className="w-full text-left flex items-start gap-2 p-2 rounded bg-[var(--fs-input)] hover:bg-[var(--fs-elevated)] text-xs transition-colors cursor-pointer"
                        >
                          {res.level === 'error' ? (
                            <AlertCircle className="w-3.5 h-3.5 text-[var(--fs-err-text)] shrink-0 mt-0.5" />
                          ) : (
                            <AlertTriangle className="w-3.5 h-3.5 text-[var(--fs-warn-text)] shrink-0 mt-0.5" />
                          )}
                          <span className="text-[var(--fs-text-1)]">{res.message}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {/* Costing Summary grouped by component name (BOM — drag any item to canvas) */}
                <div
                  data-testid="diagnosis-costing-summary"
                  className="pt-2.5 border-t border-[var(--fs-border)] space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <span className="text-xs font-semibold text-[var(--fs-text-1)] block">
                        Costing Summary (By Name)
                      </span>
                      <span className="text-[10px] text-[var(--fs-text-4)] block">
                        Click to inspect · Drag BOM item to canvas to place with properties
                      </span>
                    </div>
                    <span className="text-xs font-mono tabular-nums font-semibold text-[var(--fs-ok-text)] shrink-0">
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
                      {costingSummary.rows.map((row) => {
                        const propCount = Object.keys(row.primaryProperties).length;
                        const rowKey = `diag-bom-${row.primaryCompId}`;
                        const isBeingDragged =
                          draggingSymbol?.source === 'bom' && draggingSymbol?.bomRowKey === rowKey;
                        const bomSymDef = SYMBOL_MAP[row.primaryType];
                        const [tw, th] = bomSymDef?.defaultSize ?? [80, 60];
                        const pad = Math.max(6, Math.round(Math.max(tw, th) * 0.08));
                        return (
                          <button
                            key={row.componentName}
                            type="button"
                            data-testid={`bom-row-${row.primaryCompId}`}
                            data-bom-symbol-type={row.primaryType}
                            title={`Click to select ${row.componentName}, or drag onto canvas to place with its properties`}
                            onPointerDown={(e) => {
                              if (e.button !== 0) return;
                              const payload = buildBomDragPayload(row);
                              handleStartSymbolDrag(payload.symbolId, e.clientX, e.clientY, {
                                properties: payload.properties,
                                label: payload.label,
                                customName: payload.customName,
                                source: 'bom',
                                bomRowKey: rowKey,
                              });
                            }}
                            onClick={() => {
                              if (suppressBomClickRef.current) {
                                suppressBomClickRef.current = false;
                                return;
                              }
                              selectSingleComp(row.primaryCompId);
                              validation.closeValidation();
                            }}
                            className={`w-full text-left flex items-center justify-between gap-2 px-2 py-1.5 rounded border text-[11px] transition-colors cursor-grab active:cursor-grabbing select-none ${
                              isBeingDragged
                                ? 'bg-[var(--fs-accent-soft)] border-[var(--fs-accent)] opacity-60'
                                : 'bg-[var(--fs-input)] hover:bg-[var(--fs-elevated)] border-transparent hover:border-[var(--fs-accent-border)]'
                            }`}
                          >
                            <div className="flex items-center gap-1.5 min-w-0">
                              <GripVertical
                                className="w-3.5 h-3.5 text-[var(--fs-text-4)] shrink-0"
                                aria-hidden="true"
                              />
                              {bomSymDef && (
                                <span
                                  data-testid={`bom-row-icon-${row.primaryCompId}`}
                                  className="w-9 h-7 bg-[#F8FAFC] rounded border border-slate-300/70 flex items-center justify-center px-0.5 overflow-hidden shrink-0"
                                >
                                  <svg
                                    viewBox={`${-pad} ${-pad} ${tw + pad * 2} ${th + pad * 2}`}
                                    preserveAspectRatio="xMidYMid meet"
                                    className="w-full h-6"
                                  >
                                    <SymbolGraphic
                                      type={bomSymDef.id}
                                      width={tw}
                                      height={th}
                                      properties={{ ...bomSymDef.defaults, ...row.primaryProperties }}
                                      thumbnail
                                    />
                                  </svg>
                                </span>
                              )}
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5">
                                  <span className="font-mono font-semibold text-[var(--fs-text-1)] truncate">
                                    {row.componentName}
                                  </span>
                                  <span className="text-[10px] font-mono tabular-nums px-1 rounded bg-[var(--fs-elevated)] text-[var(--fs-text-3)] shrink-0">
                                    ×{row.quantity}
                                  </span>
                                  {propCount > 0 && (
                                    <span className="text-[9.5px] font-mono px-1 rounded bg-[var(--fs-accent-soft)] text-[var(--fs-accent-text)] shrink-0">
                                      {propCount} {propCount === 1 ? 'prop' : 'props'}
                                    </span>
                                  )}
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
                            </div>
                            <span className="font-mono tabular-nums font-semibold text-[var(--fs-text-1)] shrink-0">
                              {formatUsd(row.subtotalUsd)}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      </footer>

      <HelpModal
        open={helpOpen}
        onClose={() => setHelpOpen(false)}
        keybindings={settings.keybindings}
        onUpdateKeybindings={handleUpdateKeybindings}
        onResetKeybindings={handleResetKeybindings}
        onOpenVisualCheatSheet={() => {
          setHelpOpen(false);
          setCheatSheetOpen(true);
        }}
      />
      <KeyboardShortcutsCheatSheetModal
        open={cheatSheetOpen}
        onClose={() => setCheatSheetOpen(false)}
        keybindings={settings.keybindings}
        onResetKeybindings={handleResetKeybindings}
        onOpenCustomizeModal={() => setHelpOpen(true)}
        onStatus={setStatusMsg}
      />
      <CadImportModal
        open={cadModalOpen}
        onClose={() => setCadModalOpen(false)}
        components={components}
        enabledAddons={settings.enabledAddons}
        defaultUnitSystem={settings.fileSettings.cadDefaultUnits}
        onCommitCadModel={handleCommitCadModel}
      />
      <PlcEditorDrawer
        component={plcEditorComp}
        simState={plcEditorComp ? sim.simSnapshot?.componentStates[plcEditorComp.id] : undefined}
        simRunning={sim.simRunning}
        onUpdateProgram={(compId, code) => history.updateProperty(compId, 'program', code)}
        onClose={() => setPlcEditorCompId(null)}
      />
      <McuIdeDrawer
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
      />
      <SettingsModal
        open={settingsOpen}
        initialTab={settingsTab}
        settings={settings}
        gridSize={gridSize}
        snapToGrid={snapToGrid}
        showPinLabels={showPinLabels}
        showWireLayers={settings.showWireLayers}
        graphOpen={graphOpen}
        soundEnabled={soundEnabled}
        project={fs.project}
        onClose={() => setSettingsOpen(false)}
        onChangeUiTheme={handleChangeTheme}
        onUpdateSettings={setSettings}
        onGridSizeChange={setGridSize}
        onToggleSnapToGrid={() => setSnapToGrid((s) => !s)}
        onTogglePinLabels={handleTogglePinLabels}
        onToggleWireLayers={handleToggleWireLayers}
        onToggleGraph={() => setGraphOpen((o) => !o)}
        onToggleSound={() => setSoundEnabled((v) => !v)}
        onSaveCircuitFile={handleSaveJSON}
        onSaveToDiskHandle={handleSaveToDiskHandle}
        onExportProjectPrj={handleDownloadProjectPrj}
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
          setViewMode((m) => (m === 'plc' || m === 'hardware' ? '2d' : m));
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
          setViewMode((m) => (m === 'plc' || m === 'hardware' ? '2d' : m));
        }}
        draggingBomRowKey={
          draggingSymbol?.source === 'bom' ? draggingSymbol.bomRowKey ?? null : null
        }
        onStartBomDrag={(payload) => {
          handleStartSymbolDrag(payload.symbolId, payload.clientX, payload.clientY, {
            properties: payload.properties,
            label: payload.label,
            customName: payload.customName,
            source: 'bom',
            bomRowKey: payload.bomRowKey,
          });
        }}
      />
      <SpicePcbWorkbenchModal
        open={spicePcbOpen}
        initialTab={spicePcbTab}
        circuitName={circuitName}
        components={components}
        connections={connections}
        externalKiCadPcb={externalKiCadPcb}
        onClose={() => setSpicePcbOpen(false)}
        onImportCircuit={(circuit, summary) => handleImportEcadCircuit(circuit, summary)}
        onStatus={setStatusMsg}
      />
      <PowerElectronicsModal
        open={powerFftOpen}
        circuitName={circuitName}
        components={components}
        connections={connections}
        onClose={() => setPowerFftOpen(false)}
        onLoadPreset={handleLoadPreset}
        onApplyPvOverrides={(patch) => {
          const nextComps = components.map((c) => {
            if (c.type === 'vfd_drive' && String(c.properties.inverter_mode ?? '') === 'spwm_full_bridge') {
              return {
                ...c,
                properties: {
                  ...c.properties,
                  freq_hz: patch.f1Hz,
                  fs_khz: patch.fsKhz,
                  dead_time_us: patch.deadTimeUs,
                  dead_time_comp: Boolean(patch.deadTimeComp),
                  mod_index: patch.ma,
                  spwm_scheme: patch.scheme,
                  filter_enabled: patch.filterEnabled,
                  load_mode: patch.loadMode,
                },
              };
            }
            if (c.type === 'dc_supply' && c.id === 'pv_dc') {
              return { ...c, properties: { ...c.properties, voltage: patch.vdc } };
            }
            if (c.type === 'dpdt_switch' && c.id === 'sw_filter') {
              return { ...c, properties: { ...c.properties, actuated: patch.filterEnabled } };
            }
            if (c.type === 'spdt_switch' && c.id === 'sw_load') {
              return { ...c, properties: { ...c.properties, actuated: patch.loadMode === 'B' } };
            }
            return c;
          });
          history.commit({ components: nextComps, connections });
          setStatusMsg(
            `Applied PV inverter params (Vdc=${patch.vdc}V, ma=${patch.ma}, ${patch.scheme.toUpperCase()})`
          );
        }}
        onStatus={setStatusMsg}
      />
      <EcadInteropModal
        open={ecadBridgeOpen}
        initialTab={ecadBridgeTab}
        circuitName={circuitName}
        components={components}
        connections={connections}
        cadModels={fs.cadModels}
        onClose={() => setEcadBridgeOpen(false)}
        onImportCircuit={handleImportEcadCircuit}
        onImportKiCadPcb={(pcbLayout, boardTitle, sourceLabel) => {
          setExternalKiCadPcb({ layout: pcbLayout, title: boardTitle, token: Date.now() });
          setSpicePcbTab('pcb');
          setSpicePcbOpen(true);
          setStatusMsg(`Opened ${boardTitle} from ${sourceLabel}`);
        }}
        onExportCt={performSaveCtDirect}
        onExportPrj={fs.downloadProjectPrj}
        onExportSvg={performExportSvgDirect}
        onExportPng={performExportPngDirect}
        onExportLogs={handleExportLogs}
        onExport3DModel={performExport3DModelDirect}
        onSelectComponent={(compId) => {
          selectSingleComp(compId);
          setSelectedConnId(null);
          fs.setSelectedCadId(null);
          setViewMode((m) => (m === 'plc' || m === 'hardware' ? '2d' : m));
        }}
        onOpenCadModal={() => setCadModalOpen(true)}
        onStatus={setStatusMsg}
      />

      <PreExportValidationModal
        open={Boolean(pendingPreExport)}
        report={pendingPreExport?.report ?? null}
        busy={preExportBusy}
        onCancel={() => {
          if (!preExportBusy) setPendingPreExport(null);
        }}
        onInspectComponent={(compId) => {
          setPendingPreExport(null);
          selectSingleComp(compId);
          setSelectedConnId(null);
          fs.setSelectedCadId(null);
          setViewMode((m) => (m === 'plc' || m === 'hardware' ? '2d' : m));
        }}
        onInspectCad={(cadId) => {
          setPendingPreExport(null);
          selectMixedItems({ compIds: [], connIds: [], wireSegments: [] });
          fs.setSelectedCadId(cadId);
          handleSwitchViewMode('3d');
        }}
        onExportAnyway={async () => {
          if (!pendingPreExport) return;
          const action = pendingPreExport.proceed;
          setPreExportBusy(true);
          try {
            await action();
          } finally {
            setPreExportBusy(false);
            setPendingPreExport(null);
          }
        }}
      />

      <SymbolDragGhostPreview
        draggingSymbol={draggingSymbol}
        viewMode={viewMode}
        canvasBounds={
          draggingSymbol && (viewMode === '2d' || viewMode === 'split')
            ? svgRef.current?.getBoundingClientRect() ?? null
            : null
        }
        templateDefaults={draggingSymbol ? sensorTemplates[draggingSymbol.symbolId]?.defaults : undefined}
      />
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
