import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Play,
  Pause,
  StepForward,
  RotateCcw,
  Undo2,
  Redo2,
  FolderOpen,
  Save,
  FilePlus2,
  Download,
  HelpCircle,
  Volume2,
  VolumeX,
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
  FileBox,
  FolderTree,
  Shapes,
  HardDrive,
  PanelLeft,
  PanelRight,
  Puzzle,
  Settings,
  X,
  AudioWaveform,
  BookOpen,
  ClipboardList,
  Flame,
  Gauge,
  Loader2,
  Usb,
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
import { findNearestPointOnConnections, snapCoord } from './utils/wireRouter';
import { PLCMemory } from './plc/types';
import { ImportedCadModel } from './core/cad/types';
import { CIRCUIT_PRESETS } from './presets/circuits';
import { MCU_TYPES, SYMBOL_MAP } from './symbols/catalog';
import { SymbolGraphic } from './symbols/renderer';
import { soundFX } from './utils/sound';
import {
  HardwareRealismConfig,
  REALISM_PRESETS,
  RealismPresetId,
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
  DEFAULT_KEYBINDINGS,
  KeybindingMap,
  formatShortBadge,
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
import { TelemetryGraph } from './components/TelemetryGraph';
import { SimulationLogsConsole, SimLogEntry } from './components/SimulationLogsConsole';
import { SettingsModal, SettingsModalTab } from './components/SettingsModal';
import { AddonsManagerModal } from './components/AddonsManagerModal';
import { SimulationScope } from './components/SimulationScope';
import { AutomationRoadmapModal } from './components/AutomationRoadmapModal';
import { LearnBookModal } from './components/LearnBookModal';
import { PartsListModal } from './components/PartsListModal';
import { HardwareLabView } from './components/HardwareLabView';
import { HeatMapFocus } from './utils/heatMap';
import { exportSvgElementToPng } from './utils/exportPng';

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
    'Ready — Press F5 to run simulation, switch to Project Files for .ct/.prj files, or click Import CAD.'
  );

  const [leftTab, setLeftTab] = useState<'symbols' | 'files'>('symbols');
  const [viewMode, setViewMode] = useState<'2d' | 'split' | '3d' | 'plc' | 'hardware'>('2d');
  const [hardwareTargetId, setHardwareTargetId] = useState<string | null>(null);
  const [graphOpen, setGraphOpen] = useState(true);
  const [logsOpen, setLogsOpen] = useState(false);
  const [simLogs, setSimLogs] = useState<SimLogEntry[]>([
    {
      id: 'init-1',
      timestamp: Date.now() - 2000,
      level: 'status',
      category: 'system',
      message: 'FluidSim Studio simulation engine initialized successfully.',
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
    const textContent = simLogs
      .map(
        (l) =>
          `[${new Date(l.timestamp).toISOString()}] [${l.level.toUpperCase()}] [${l.category.toUpperCase()}] ${l.message}`
      )
      .join('\n');
    const blob = new Blob([textContent], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `fluidsim-simulation-logs-${new Date().toISOString().slice(0, 10)}.txt`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    soundFX.toggle();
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
  const [learnOpen, setLearnOpen] = useState(false);
  const [partsListOpen, setPartsListOpen] = useState(false);
  const [cadModalOpen, setCadModalOpen] = useState(false);
  const [presetsOpen, setPresetsOpen] = useState(false);
  const [sensorTemplates, setSensorTemplates] = useState<Record<string, SensorTemplateOverride>>({});
  const [symbolDragArmed, setSymbolDragArmed] = useState(false);
  const [draggingSymbol, setDraggingSymbol] = useState<{
    symbolId: string;
    clientX: number;
    clientY: number;
  } | null>(null);
  const pendingSymbolDragRef = useRef<{
    symbolId: string;
    startX: number;
    startY: number;
  } | null>(null);
  const draggingSymbolRef = useRef(draggingSymbol);
  draggingSymbolRef.current = draggingSymbol;

  const svgRef = useRef<SVGSVGElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const presetsMenuRef = useRef<HTMLDivElement | null>(null);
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

  // Apply UI theme & persist workspace settings
  useEffect(() => {
    document.documentElement.setAttribute('data-ui-theme', settings.uiTheme);
    saveWorkspaceSettings(settings);
  }, [settings]);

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
    selectMixedItems({
      compIds: data.components[0]?.id ? [data.components[0].id] : [],
      connIds: [],
      wireSegments: [],
    });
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
    (symbolId: string, pt: Point, keepPlacing = false) => {
      const tplOverride = sensorTemplates[symbolId]?.defaults;
      history.placeSymbol(symbolId, pt, gridSize, snapToGrid, tplOverride);
      if (!keepPlacing) {
        setActiveTool('select');
      }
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
        const active = { symbolId: pending.symbolId, clientX: e.clientX, clientY: e.clientY };
        draggingSymbolRef.current = active;
        setDraggingSymbol(active);
        setActiveSymbolId(pending.symbolId);
        document.body.style.cursor = 'grabbing';
        document.body.style.userSelect = 'none';
        updateCanvasCursor(e.clientX, e.clientY);
        return;
      }

      const next = { symbolId: curDrag.symbolId, clientX: e.clientX, clientY: e.clientY };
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
            const dropPt = {
              x: snapCoord(sx, ctx.gridSize, ctx.snapToGrid),
              y: snapCoord(sy, ctx.gridSize, ctx.snapToGrid),
            };
            ctx.handlePlaceSymbol(curDrag.symbolId, dropPt, false);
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

  const handleUpdateHardwareRealism = useCallback((nextRealism: HardwareRealismConfig) => {
    setSettings((prev) => ({ ...prev, hardwareRealism: nextRealism }));
    const presetMeta = REALISM_PRESETS.find((p) => p.id === nextRealism.preset);
    setStatusMsg(
      nextRealism.enabled
        ? `Hardware realism: ${presetMeta?.shortLabel ?? 'Custom'} (bias ${nextRealism.globalBiasPct >= 0 ? '+' : ''}${nextRealism.globalBiasPct}%, ±${nextRealism.globalTolerancePct}%)`
        : 'Hardware realism: Ideal benchmark (±0%)'
    );
  }, []);

  const handleOpenHardwareLab = useCallback(
    (compId?: string) => {
      if (compId) {
        setHardwareTargetId(compId);
      } else {
        const currentSelected = presentRef.current.components.find((c) => c.id === selectedCompId);
        if (currentSelected && MCU_TYPES.has(currentSelected.type)) {
          setHardwareTargetId(currentSelected.id);
        }
      }
      setViewMode('hardware');
    },
    [presentRef, selectedCompId]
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
      setViewMode('3d');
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
      if (openIn3D) setViewMode('3d');
      soundFX.place();
    },
    [fs, selectSingleComp]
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
        selectMixedItems({ compIds: [], connIds: [], wireSegments: [] });
        setPlcEditorCompId(null);
        setMcuEditorCompId(null);
        setPresetsOpen(false);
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

      {/* Top Application Header & Engineering Toolbar */}
      <header className="h-12 shrink-0 bg-[var(--fs-surface)] border-b border-[var(--fs-border)] px-4 flex items-center justify-between gap-3 select-none">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="text-sm font-bold tracking-tight text-[var(--fs-text-1)] whitespace-nowrap shrink-0">
            FluidSim Studio
          </span>
          <div className="h-4 w-px bg-[var(--fs-border)] shrink-0" />
          <div className="hidden sm:flex items-center gap-2 min-w-0 max-w-[160px] xl:max-w-[230px]">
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
                <span>Auto-saving...</span>
              </span>
            )}
          </div>
          <div className="hidden sm:block h-4 w-px bg-[var(--fs-border)] shrink-0" />

          <div ref={presetsMenuRef} className="relative">
            <button
              type="button"
              aria-expanded={presetsOpen}
              onClick={() => setPresetsOpen((o) => !o)}
              className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-[var(--fs-text-1)] bg-[var(--fs-elevated)] hover:bg-[var(--fs-elevated-hover)] rounded-md border border-[var(--fs-border-strong)] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Layers className="w-3.5 h-3.5 text-[var(--fs-accent-text)]" />
              Examples
              <ChevronDown className="w-3.5 h-3.5 text-[var(--fs-text-3)]" />
            </button>
            {presetsOpen && (
              <div className="absolute left-0 top-full mt-1.5 w-72 bg-[var(--fs-surface)] border border-[var(--fs-border-strong)] rounded-lg shadow-2xl z-40 py-1.5">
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

          <div className="hidden lg:flex items-center gap-0.5">
            <ToolbarBtn icon={FilePlus2} label="New .ct" onClick={handleNewCircuit} />
            <ToolbarBtn icon={FolderOpen} label="Open" onClick={() => fileInputRef.current?.click()} />
            <ToolbarBtn icon={Save} label="Save .ct" onClick={handleSaveJSON} />
            <ToolbarBtn icon={Download} label="SVG" onClick={handleExportSVG} />
          </div>

          <button
            type="button"
            onClick={() => setCadModalOpen(true)}
            title="Import FreeCAD (.FCStd), Fusion 360 (.f3d/.f3z), SolidWorks (.sldprt/.sldasm), STEP, IGES, STL, OBJ, GLB, 3MF, DXF"
            className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-[var(--fs-ok-text)] bg-emerald-600/15 hover:bg-emerald-600/25 border border-emerald-500/40 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <FileBox className="w-3.5 h-3.5 text-[var(--fs-ok-text)] shrink-0" />
            <span>Import CAD</span>
          </button>

          <div className="h-4 w-px bg-[var(--fs-border)]" />

          {/* 4-Way Mode Switcher: 2D Schematic | Split 2D+3D | 3D Digital Twin | PLC Ladder */}
          <div className="flex items-center p-0.5 bg-[var(--fs-input)] border border-[var(--fs-border)] rounded-md shrink-0">
            <button
              type="button"
              onClick={() => setViewMode('2d')}
              aria-pressed={viewMode === '2d'}
              className={`flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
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
              onClick={() => setViewMode('split')}
              aria-pressed={viewMode === 'split'}
              className={`flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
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
              onClick={() => setViewMode('3d')}
              aria-pressed={viewMode === '3d'}
              className={`flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
                viewMode === '3d'
                  ? 'bg-[var(--fs-accent-soft)] text-[var(--fs-accent-text)] border border-[var(--fs-accent-border)]'
                  : 'text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)] border border-transparent'
              }`}
            >
              <Box className="w-3.5 h-3.5 shrink-0" />
              <span>3D Twin</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('plc')}
              aria-pressed={viewMode === 'plc'}
              className={`flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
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
              title="Open USB Hardware Lab, Binary Flasher & ± Efficiency Workbench"
              className={`flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
                viewMode === 'hardware'
                  ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-500/50'
                  : 'text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)] border border-transparent'
              }`}
            >
              <Usb className="w-3.5 h-3.5 shrink-0" />
              <span>Hardware</span>
            </button>
          </div>
        </div>

        <div className="hidden md:flex items-center gap-1">
          <ToolbarIconBtn icon={Undo2} title="Undo (Ctrl+Z)" disabled={!history.canUndo} onClick={history.undo} />
          <ToolbarIconBtn icon={Redo2} title="Redo (Ctrl+Y)" disabled={!history.canRedo} onClick={history.redo} />
          <div className="h-4 w-px bg-[var(--fs-border)] mx-1" />

          <select
            aria-label="Simulation mode"
            value={simMode}
            onChange={(e) => {
              const m = e.target.value as SimMode;
              setSimMode(m);
              setActiveDomain(m === 'master' ? 'all' : m);
            }}
            className="bg-[var(--fs-input)] border border-[var(--fs-border)] text-[var(--fs-text-1)] text-xs rounded-md px-2 py-1 focus:outline-none focus:border-[var(--fs-accent)] cursor-pointer"
          >
            <option value="hydraulic">Hydraulic</option>
            <option value="pneumatic">Pneumatic</option>
            <option value="electrical">Electrical</option>
            <option value="master">Master (All Systems)</option>
          </select>

          <select
            aria-label="Simulation speed"
            value={sim.simSpeed}
            onChange={(e) => sim.setSimSpeed(Number(e.target.value))}
            className="bg-[var(--fs-input)] border border-[var(--fs-border)] text-[var(--fs-text-1)] text-xs font-mono rounded-md px-2 py-1 focus:outline-none focus:border-[var(--fs-accent)] cursor-pointer"
          >
            <option value={0.1}>0.1x</option>
            <option value={0.5}>0.5x</option>
            <option value={1}>1x</option>
            <option value={2}>2x</option>
            <option value={4}>4x</option>
          </select>

          <label className="hidden xl:flex items-center gap-1 bg-[var(--fs-input)] border border-[var(--fs-border)] rounded-md px-1.5 py-0.5 text-xs">
            <Gauge className="w-3.5 h-3.5 text-amber-400 shrink-0" />
            <select
              aria-label="Hardware efficiency realism preset"
              value={settings.hardwareRealism.preset}
              onChange={(e) => {
                const val = e.target.value as RealismPresetId;
                if (val === 'custom') return;
                handleUpdateHardwareRealism(
                  buildRealismConfigFromPreset(val, settings.hardwareRealism.seed)
                );
              }}
              className="bg-transparent text-[var(--fs-text-1)] text-xs focus:outline-none cursor-pointer"
            >
              {REALISM_PRESETS.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.shortLabel}
                </option>
              ))}
              {settings.hardwareRealism.preset === 'custom' && (
                <option value="custom">
                  Custom ({settings.hardwareRealism.globalBiasPct >= 0 ? '+' : ''}
                  {settings.hardwareRealism.globalBiasPct}% ±{settings.hardwareRealism.globalTolerancePct}%)
                </option>
              )}
            </select>
          </label>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={sim.toggleSim}
            className={`flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              sim.simRunning
                ? 'bg-amber-600 hover:bg-amber-500 text-white'
                : 'bg-[var(--fs-accent)] hover:bg-[var(--fs-accent-hover)] text-white'
            }`}
          >
            {sim.simRunning ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            {sim.simRunning ? 'Pause' : 'Start'}
          </button>

          <ToolbarIconBtn icon={StepForward} title="Step (F6)" onClick={sim.stepSim} />
          <ToolbarIconBtn icon={RotateCcw} title="Reset (F7)" onClick={() => sim.resetSim()} />
          <div className="h-4 w-px bg-[var(--fs-border)] mx-0.5" />

          <button
            type="button"
            onClick={() => setGraphOpen((o) => !o)}
            title="Toggle real-time pressure & flow graph"
            className={`flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              graphOpen
                ? 'bg-[var(--fs-accent-soft)] border-[var(--fs-accent-border)] text-[var(--fs-accent-text)]'
                : 'bg-[var(--fs-elevated)] border-transparent text-[var(--fs-text-2)] hover:text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated-hover)]'
            }`}
          >
            <Activity className="w-3.5 h-3.5" />
            <span>Graph</span>
          </button>

          <button
            type="button"
            aria-pressed={scopeOpen}
            onClick={() => setScopeOpen((o) => !o)}
            title="Toggle Simulation Scope 4-channel oscilloscope overlay"
            className={`flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              scopeOpen
                ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                : 'bg-[var(--fs-elevated)] border-transparent text-[var(--fs-text-2)] hover:text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated-hover)]'
            }`}
          >
            <AudioWaveform className="w-3.5 h-3.5" />
            <span>Scope</span>
          </button>

          <button
            type="button"
            aria-pressed={heatMapEnabled}
            onClick={() => setHeatMapEnabled((v) => !v)}
            title="Toggle 2D Heat Map bottleneck overlay (H)"
            className={`flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              heatMapEnabled
                ? 'bg-amber-500/20 border-amber-500/50 text-amber-300'
                : 'bg-[var(--fs-elevated)] border-transparent text-[var(--fs-text-2)] hover:text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated-hover)]'
            }`}
          >
            <Flame className="w-3.5 h-3.5" />
            <span>Heat Map</span>
          </button>

          <ToolbarIconBtn
            icon={soundEnabled ? Volume2 : VolumeX}
            title={soundEnabled ? 'Mute sound effects' : 'Enable sound effects'}
            onClick={() => setSoundEnabled((v) => !v)}
          />
          <ToolbarIconBtn
            icon={HelpCircle}
            testId="open-shortcuts-btn"
            title={`Keyboard Shortcuts (${formatShortBadge(settings.keybindings.open_shortcuts)})`}
            onClick={() => setHelpOpen(true)}
          />
        </div>
      </header>

      {/* Main 3-Pane CAD Workspace */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        {/* Resizable & Removable Left Workbench Rail */}
        {settings.leftPanelOpen && (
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
                    draggingSymbolId={draggingSymbol?.symbolId ?? null}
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
                    if (viewMode === 'plc' || viewMode === 'hardware') setViewMode('2d');
                  }}
                  onSelectCad={(cadId) => {
                    selectMixedItems({ compIds: [], connIds: [], wireSegments: [] });
                    fs.setSelectedCadId(cadId);
                    setViewMode('3d');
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
                        setViewMode('3d');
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
          <DocumentTabBar
            project={fs.project}
            dirtyTabIds={fs.dirtyTabIds}
            onSelectTab={(nodeId) => fs.openCircuitTab(nodeId)}
            onCloseTab={(nodeId) => fs.closeCircuitTab(nodeId)}
            onNewCircuitTab={handleNewCircuit}
          />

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
                setViewMode('2d');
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
              onOpenSimCanvas={() => setViewMode('2d')}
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
                    onRotateComp={history.rotateComp}
                    onRotateComps={history.rotateComps}
                    onDuplicateComp={history.duplicateComp}
                    onDuplicateSelection={(compIds) => handleDuplicateSelection(compIds)}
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
                            ...draggingSymbol,
                            properties: sensorTemplates[draggingSymbol.symbolId]?.defaults,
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
                    selectedCompId={selectedCompId}
                    selectedCadId={fs.selectedCadId}
                    simSnapshot={sim.simSnapshot}
                    simRunning={sim.simRunning}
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

            {scopeOpen && (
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
        </div>

        {/* Resizable & Removable Right Inspector Panel */}
        {settings.rightPanelOpen && (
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
                onUpdateConnectionColor={history.updateConnectionColor}
                onUpdateConnectionsColor={history.updateConnectionsColor}
              />
            </aside>
          </>
        )}
      </div>

      {/* Bottom Workbench Bar: Panel Toggles, 5 UI Themes, File Settings, Add-ons Manager, Settings & Diagnostics */}
      <footer className="h-9 shrink-0 bg-[var(--fs-surface)] border-t border-[var(--fs-border)] px-2.5 flex items-center justify-between gap-2 text-[11px] text-[var(--fs-text-3)] select-none relative">
        {/* Left side: Left Panel toggle + status */}
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <button
            type="button"
            aria-pressed={settings.leftPanelOpen}
            onClick={() => setSettings((prev) => ({ ...prev, leftPanelOpen: !prev.leftPanelOpen }))}
            title={settings.leftPanelOpen ? 'Hide Left Panel' : 'Add Left Panel (Symbols / Project Files)'}
            className={`flex items-center gap-1 px-2 py-1 rounded border text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              settings.leftPanelOpen
                ? 'bg-[var(--fs-accent-soft)] border-[var(--fs-accent-border)] text-[var(--fs-accent-text)]'
                : 'bg-[var(--fs-elevated)] border-[var(--fs-border)] text-[var(--fs-text-2)] hover:text-[var(--fs-text-1)]'
            }`}
          >
            <PanelLeft className="w-3.5 h-3.5 shrink-0" />
            <span className="hidden sm:inline">{settings.leftPanelOpen ? 'Left Panel' : '+ Left Panel'}</span>
          </button>

          <div className="h-3.5 w-px bg-[var(--fs-border)] shrink-0" />
          <div className="truncate min-w-0 text-[11px] text-[var(--fs-text-3)]">{statusMsg}</div>
        </div>

        {/* Right side: 5 UI Themes + File Settings + Add-ons + Settings + Right Panel toggle + Coords + Diagnostics */}
        <div className="flex items-center gap-1.5 shrink-0">
          {/* Instant 5-Theme UI Switcher */}
          <div
            role="group"
            aria-label="UI Theme Selector"
            className="hidden md:flex items-center gap-0.5 p-0.5 rounded border border-[var(--fs-border)] bg-[var(--fs-input)]"
          >
            {UI_THEMES.map((theme) => {
              const active = settings.uiTheme === theme.id;
              return (
                <button
                  key={theme.id}
                  type="button"
                  aria-pressed={active}
                  title={`Switch to ${theme.label} UI`}
                  onClick={() => handleChangeTheme(theme.id)}
                  className={`flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    active
                      ? 'bg-[var(--fs-accent)] text-white'
                      : 'text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated)]'
                  }`}
                >
                  <span
                    aria-hidden="true"
                    className="w-2 h-2 rounded-xs border border-black/25 shrink-0"
                    style={{ backgroundColor: theme.swatchAccent }}
                  />
                  <span>{theme.shortLabel}</span>
                </button>
              );
            })}
          </div>

          <button
            type="button"
            aria-pressed={learnOpen}
            onClick={() => setLearnOpen((o) => !o)}
            title="Open FluidSim Studio Engineering Handbook"
            className={`flex items-center gap-1.5 px-2.5 py-1 rounded border text-[11px] font-semibold transition-colors whitespace-nowrap cursor-pointer ${
              learnOpen
                ? 'bg-[var(--fs-accent)] border-[var(--fs-accent)] text-white'
                : 'bg-[var(--fs-accent-soft)] border-[var(--fs-accent-border)] text-[var(--fs-accent-text)] hover:brightness-110'
            }`}
          >
            <BookOpen className="w-3.5 h-3.5 shrink-0" />
            <span>Learn</span>
          </button>

          <button
            type="button"
            aria-pressed={partsListOpen}
            onClick={() => setPartsListOpen((o) => !o)}
            title="Open Parts List & Bill of Materials (BOM)"
            className={`flex items-center gap-1 px-2 py-1 rounded border text-[11px] font-medium transition-colors whitespace-nowrap cursor-pointer ${
              partsListOpen
                ? 'bg-[var(--fs-accent-soft)] border-[var(--fs-accent-border)] text-[var(--fs-accent-text)]'
                : 'bg-[var(--fs-elevated)] border-[var(--fs-border)] hover:bg-[var(--fs-elevated-hover)] text-[var(--fs-text-2)] hover:text-[var(--fs-text-1)]'
            }`}
          >
            <ClipboardList className="w-3.5 h-3.5 shrink-0" />
            <span className="hidden lg:inline">Parts List</span>
          </button>

          <button
            type="button"
            aria-pressed={scopeOpen}
            onClick={() => setScopeOpen((o) => !o)}
            title="Toggle Simulation Scope Oscilloscope"
            className={`flex items-center gap-1 px-2 py-1 rounded border text-[11px] font-medium transition-colors whitespace-nowrap cursor-pointer ${
              scopeOpen
                ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                : 'bg-[var(--fs-elevated)] border-[var(--fs-border)] hover:bg-[var(--fs-elevated-hover)] text-[var(--fs-text-2)] hover:text-[var(--fs-text-1)]'
            }`}
          >
            <AudioWaveform className="w-3.5 h-3.5 shrink-0" />
            <span className="hidden lg:inline">Scope</span>
          </button>

          <button
            type="button"
            onClick={() => handleOpenSettings('files')}
            title="Configure File Settings (format, backend, auto-save, CAD units)"
            className="flex items-center gap-1 px-2 py-1 rounded border border-[var(--fs-border)] bg-[var(--fs-elevated)] hover:bg-[var(--fs-elevated-hover)] text-[var(--fs-text-2)] hover:text-[var(--fs-text-1)] text-[11px] font-medium transition-colors whitespace-nowrap cursor-pointer"
          >
            <HardDrive className="w-3.5 h-3.5 text-[var(--fs-accent-text)] shrink-0" />
            <span className="hidden xl:inline">File Settings</span>
          </button>

          <button
            type="button"
            onClick={() => setAddonsOpen(true)}
            title="Open File System Add-ons Manager"
            className="flex items-center gap-1 px-2 py-1 rounded border border-[var(--fs-border)] bg-[var(--fs-elevated)] hover:bg-[var(--fs-elevated-hover)] text-[var(--fs-text-2)] hover:text-[var(--fs-text-1)] text-[11px] font-medium transition-colors whitespace-nowrap cursor-pointer"
          >
            <Puzzle className="w-3.5 h-3.5 text-[var(--fs-ok-text)] shrink-0" />
            <span className="hidden lg:inline">Add-ons</span>
            <span className="font-mono text-[10px] text-[var(--fs-text-3)]">
              {enabledAddonsCount}/{FILE_SYSTEM_ADDONS.length}
            </span>
          </button>

          <button
            type="button"
            onClick={() => handleOpenSettings('ui')}
            title="Open Workbench Settings (UI, Panels, File System)"
            className="flex items-center gap-1 px-2 py-1 rounded border border-[var(--fs-border)] bg-[var(--fs-elevated)] hover:bg-[var(--fs-elevated-hover)] text-[var(--fs-text-2)] hover:text-[var(--fs-text-1)] text-[11px] font-medium transition-colors whitespace-nowrap cursor-pointer"
          >
            <Settings className="w-3.5 h-3.5 shrink-0" />
            <span className="hidden lg:inline">Settings</span>
          </button>

          <button
            type="button"
            aria-pressed={settings.rightPanelOpen}
            onClick={() => setSettings((prev) => ({ ...prev, rightPanelOpen: !prev.rightPanelOpen }))}
            title={settings.rightPanelOpen ? 'Hide Right Inspector Panel' : 'Add Right Inspector Panel'}
            className={`flex items-center gap-1 px-2 py-1 rounded border text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              settings.rightPanelOpen
                ? 'bg-[var(--fs-accent-soft)] border-[var(--fs-accent-border)] text-[var(--fs-accent-text)]'
                : 'bg-[var(--fs-elevated)] border-[var(--fs-border)] text-[var(--fs-text-2)] hover:text-[var(--fs-text-1)]'
            }`}
          >
            <PanelRight className="w-3.5 h-3.5 shrink-0" />
            <span className="hidden sm:inline">{settings.rightPanelOpen ? 'Right Panel' : '+ Right Panel'}</span>
          </button>

          <div className="h-3.5 w-px bg-[var(--fs-border)] hidden lg:block" />

          <div className="hidden lg:flex items-center gap-3 font-mono tabular-nums">
            <span>
              X: {viewport.cursorPos.x} · Y: {viewport.cursorPos.y}
            </span>
            {sim.simSnapshot && (
              <span className={sim.simRunning ? 'text-[var(--fs-ok-text)] font-medium' : 'text-[var(--fs-text-3)]'}>
                t = {sim.simSnapshot.time.toFixed(1)}s
              </span>
            )}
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
              <div className="absolute right-0 bottom-9 w-96 max-h-64 overflow-y-auto bg-[var(--fs-surface)] border border-[var(--fs-border-strong)] rounded-lg shadow-2xl p-3 z-40 font-sans">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs font-semibold text-[var(--fs-text-1)]">Circuit Diagnostics</span>
                  <span className="text-[11px] text-[var(--fs-text-4)]">
                    {components.length} parts · {connections.length} wires
                  </span>
                </div>
                {validation.validationResults.length === 0 ? (
                  <p className="text-xs text-[var(--fs-ok-text)] py-2">No wiring or physics issues detected.</p>
                ) : (
                  <div className="space-y-1.5">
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
      />

      {draggingSymbol && (() => {
        const dragDef = SYMBOL_MAP[draggingSymbol.symbolId];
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
        const effProps = {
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
                {dragDef.shortName}
              </div>
              <div className="text-[10px] text-[var(--fs-accent-text)] whitespace-nowrap">
                {canDropOnCanvas ? 'Drop on canvas' : 'Switch to 2D or Split to drop'}
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}

const ToolbarBtn: React.FC<{
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  onClick: () => void;
}> = ({ icon: Icon, label, onClick }) => (
  <button
    type="button"
    title={label}
    aria-label={label}
    onClick={onClick}
    className="flex items-center gap-1 px-2 py-1.5 text-xs text-[var(--fs-text-2)] hover:text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated)] rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
  >
    <Icon className="w-3.5 h-3.5 shrink-0" />
    <span className="hidden 2xl:inline">{label}</span>
  </button>
);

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
