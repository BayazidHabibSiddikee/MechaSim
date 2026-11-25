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
} from 'lucide-react';
import {
  CircuitComponent,
  CircuitConnection,
  CircuitData,
  DomainMode,
  GridSizePx,
  Point,
  SimMode,
  ToolId,
  WorldPort,
} from './types/circuit';
import { PLCMemory } from './plc/types';
import { CAD_ACCEPT_STRING, ImportedCadModel } from './core/cad/types';
import { CIRCUIT_PRESETS } from './presets/circuits';
import { SYMBOL_MAP } from './symbols/catalog';
import { soundFX } from './utils/sound';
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
import { HelpModal } from './components/HelpModal';
import { TelemetryGraph } from './components/TelemetryGraph';

function inferCircuitDomain(comps: CircuitComponent[], fallbackMode: SimMode): DomainMode {
  const domains = new Set<string>();
  for (const c of comps) {
    const dom = SYMBOL_MAP[c.type]?.domain;
    if (dom && dom !== 'all') domains.add(dom);
  }
  if (domains.size === 0) return fallbackMode;
  if (domains.size === 1) {
    const [only] = Array.from(domains);
    return only as DomainMode;
  }
  return 'all';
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

  const initialCompId = initialPreset.data.components[0]?.id ?? null;
  const [selectedCompId, setSelectedCompId] = useState<string | null>(initialCompId);
  const [selectedCompIds, setSelectedCompIds] = useState<string[]>(
    initialCompId ? [initialCompId] : []
  );
  const [selectedConnId, setSelectedConnId] = useState<string | null>(null);
  const [gridSize, setGridSize] = useState<GridSizePx>(20);
  const [snapToGrid, setSnapToGrid] = useState<boolean>(true);
  const [plcEditorCompId, setPlcEditorCompId] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState(
    'Ready — Press F5 to run simulation, switch to Project Files for .ct/.prj files, or click Import CAD.'
  );

  const [leftTab, setLeftTab] = useState<'symbols' | 'files'>('symbols');
  const [viewMode, setViewMode] = useState<'2d' | 'split' | '3d' | 'plc'>('2d');
  const [graphOpen, setGraphOpen] = useState(true);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [helpOpen, setHelpOpen] = useState(false);
  const [cadModalOpen, setCadModalOpen] = useState(false);
  const [presetsOpen, setPresetsOpen] = useState(false);
  const [sensorTemplates, setSensorTemplates] = useState<Record<string, SensorTemplateOverride>>({});

  const svgRef = useRef<SVGSVGElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const presetsMenuRef = useRef<HTMLDivElement | null>(null);
  const validationPopoverRef = useRef<HTMLDivElement | null>(null);
  const plcMemoryRef = useRef<PLCMemory | null>(null);
  const simStepIfActiveRef = useRef<
    (nextComps: CircuitComponent[], nextConns: CircuitConnection[]) => void
  >(() => {});
  const fsSyncRef = useRef<
    (nextComps: CircuitComponent[], nextConns: CircuitConnection[]) => void
  >(() => {});
  const loadFromFsRef = useRef<(data: CircuitData, mode: SimMode) => void>(() => {});

  const selectSingleComp = useCallback((id: string | null) => {
    setSelectedCompId(id);
    setSelectedCompIds(id ? [id] : []);
  }, []);

  const selectMultiComps = useCallback((ids: string[]) => {
    setSelectedCompIds(ids);
    setSelectedCompId(ids.length > 0 ? ids[ids.length - 1] : null);
  }, []);

  // 1. History & circuit editing manager (Undo/Redo + pure geometry/wire/property mutations)
  const history = useHistoryManager({
    initial: {
      components: initialPreset.data.components,
      connections: initialPreset.data.connections,
    },
    onStatus: setStatusMsg,
    onSelectComp: selectSingleComp,
    onSelectConn: setSelectedConnId,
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
    externalPlcMemoryRef: plcMemoryRef,
    onStatus: setStatusMsg,
  });
  simStepIfActiveRef.current = sim.stepIfActive;

  // 3. Circuit diagnostics & JSON schema import validation
  const validation = useCircuitValidation(components, connections, simMode);

  // 4. Canvas viewport (zoom, pan, cursor coordinates & Fit View)
  const viewport = useViewport(svgRef, () => presentRef.current.components);

  // 5. Actual FluidSIM Filesystem (.prj workspace, .ct multi-document tabs, CAD model store)
  const fs = useProjectFilesystem({
    onOpenCircuit: (data, mode) => loadFromFsRef.current(data, mode),
    onStatus: setStatusMsg,
  });
  fsSyncRef.current = (nextComps, nextConns) => fs.syncActiveCircuit(nextComps, nextConns, simMode);

  loadFromFsRef.current = (data: CircuitData, mode: SimMode) => {
    sim.resetSim(true);
    const rebuilt = rebuildConnections(data.components, data.connections, gridSize);
    history.reset({ components: data.components, connections: rebuilt });
    setCircuitName(data.name || 'Untitled Circuit');
    setSimMode(mode);
    setActiveDomain(inferCircuitDomain(data.components, mode));
    selectSingleComp(data.components[0]?.id ?? null);
    setSelectedConnId(null);
    setPlcEditorCompId(null);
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

  const handleCreateWire = useCallback(
    (from: WorldPort, to: WorldPort, options?: WireRouteOptions) => {
      history.createWire(from, to, gridSize, options);
    },
    [history, gridSize]
  );

  const handleDeleteComp = useCallback(
    (id: string) => {
      history.deleteComp(id);
      setSelectedCompIds((prev) => prev.filter((item) => item !== id));
      if (selectedCompId === id) setSelectedCompId(null);
      if (plcEditorCompId === id) setPlcEditorCompId(null);
    },
    [history, selectedCompId, plcEditorCompId]
  );

  const handleDeleteConn = useCallback(
    (id: string) => {
      history.deleteConn(id);
      if (selectedConnId === id) setSelectedConnId(null);
    },
    [history, selectedConnId]
  );

  const handleDeleteSelected = useCallback(() => {
    if (selectedCompIds.length > 1) {
      history.deleteComps(selectedCompIds);
      selectSingleComp(null);
      setPlcEditorCompId(null);
    } else if (selectedCompId) {
      handleDeleteComp(selectedCompId);
    } else if (selectedConnId) {
      handleDeleteConn(selectedConnId);
    }
  }, [selectedCompIds, selectedCompId, selectedConnId, history, selectSingleComp, handleDeleteComp, handleDeleteConn]);

  const handleRotateSelected = useCallback(() => {
    if (selectedCompId) history.rotateComp(selectedCompId);
  }, [selectedCompId, history]);

  const handleDuplicateSelected = useCallback(() => {
    if (selectedCompId) history.duplicateComp(selectedCompId);
  }, [selectedCompId, history]);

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
    }
    setPresetsOpen(false);
    setStatusMsg(`Loaded example: ${preset.title}`);
  };

  const handleNewCircuit = () => {
    const count = Object.values(fs.project.nodes).filter((n) => n.kind === 'circuit').length;
    fs.createNewCircuitFile(`circuit_${count + 1}.ct`, simMode);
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
    soundFX.place();
  }, [circuitName, simMode, presentRef, fs]);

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
  }, [circuitName]);

  // Global keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inInput =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT');

      if (e.key === 'F5') {
        e.preventDefault();
        sim.toggleSim();
        return;
      }
      if (e.key === 'F6') {
        e.preventDefault();
        sim.stepSim();
        return;
      }
      if (e.key === 'F7') {
        e.preventDefault();
        sim.resetSim();
        return;
      }
      if (e.key === 'F1') {
        e.preventDefault();
        setHelpOpen((o) => !o);
        return;
      }
      if (inInput) return;

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        history.undo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        history.redo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        handleSaveJSON();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'd') {
        e.preventDefault();
        handleDuplicateSelected();
      } else if ((e.ctrlKey || e.metaKey) && e.key === '0') {
        e.preventDefault();
        viewport.fitView();
      } else if (!e.ctrlKey && !e.metaKey && !e.altKey) {
        const k = e.key.toLowerCase();
        if (k === 'v') setActiveTool('select');
        else if (k === 'w') setActiveTool('wire');
        else if (k === 'p') setActiveTool('place');
        else if (k === 'x') setActiveTool('delete');
        else if (k === 'a') setActiveTool('toggle');
        else if (k === 'g') setSnapToGrid((s) => !s);
        else if (k === 'r') handleRotateSelected();
        else if (e.key === 'Delete' || e.key === 'Backspace') handleDeleteSelected();
        else if (e.key === 'Escape') {
          setHelpOpen(false);
          setCadModalOpen(false);
          selectSingleComp(null);
          setSelectedConnId(null);
          setPlcEditorCompId(null);
          setPresetsOpen(false);
          validation.closeValidation();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    sim,
    history,
    validation,
    viewport,
    handleSaveJSON,
    handleRotateSelected,
    handleDuplicateSelected,
    handleDeleteSelected,
    selectSingleComp,
  ]);

  const selectedComp = components.find((c) => c.id === selectedCompId) ?? null;
  const selectedConn = connections.find((c) => c.id === selectedConnId) ?? null;
  const selectedCadModel = fs.cadModels.find((m) => m.id === fs.selectedCadId) ?? null;
  const plcEditorComp = components.find((c) => c.id === plcEditorCompId) ?? null;

  return (
    <div className="h-screen w-screen flex flex-col bg-[#14171D] text-slate-100 overflow-hidden">
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept={`.ct,.prj,.json,.fct,${CAD_ACCEPT_STRING}`}
        onChange={handleOpenFile}
        className="hidden"
      />

      {/* Top Application Header & Engineering Toolbar */}
      <header className="h-12 shrink-0 bg-[#1B1F26] border-b border-[#2B313C] px-4 flex items-center justify-between gap-3 select-none">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="text-sm font-bold tracking-tight text-white whitespace-nowrap shrink-0">
            FluidSim Studio
          </span>
          <div className="h-4 w-px bg-[#2E3542]" />

          <div ref={presetsMenuRef} className="relative">
            <button
              type="button"
              aria-expanded={presetsOpen}
              onClick={() => setPresetsOpen((o) => !o)}
              className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-200 bg-[#232933] hover:bg-[#2C3442] rounded-md border border-[#313948] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Layers className="w-3.5 h-3.5 text-sky-400" />
              Examples
              <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
            </button>
            {presetsOpen && (
              <div className="absolute left-0 top-full mt-1.5 w-72 bg-[#1B1F26] border border-[#323A49] rounded-lg shadow-2xl z-40 py-1.5">
                {CIRCUIT_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => handleLoadPreset(preset.id)}
                    className="w-full text-left px-3.5 py-2 hover:bg-[#262D3A] transition-colors cursor-pointer"
                  >
                    <div className="text-xs font-semibold text-slate-100">{preset.title}</div>
                    <div className="text-[11px] text-slate-400 mt-0.5">{preset.subtitle}</div>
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
            className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-emerald-200 bg-emerald-600/15 hover:bg-emerald-600/25 border border-emerald-500/40 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <FileBox className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
            <span>Import CAD</span>
          </button>

          <div className="h-4 w-px bg-[#2E3542]" />

          {/* 4-Way Mode Switcher: 2D Schematic | Split 2D+3D | 3D Digital Twin | PLC Ladder */}
          <div className="flex items-center p-0.5 bg-[#13161C] border border-[#2E3542] rounded-md shrink-0">
            <button
              type="button"
              onClick={() => setViewMode('2d')}
              aria-pressed={viewMode === '2d'}
              className={`flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
                viewMode === '2d'
                  ? 'bg-sky-600/25 text-sky-300 border border-sky-500/50'
                  : 'text-slate-400 hover:text-slate-200 border border-transparent'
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
                  ? 'bg-sky-600/25 text-sky-300 border border-sky-500/50'
                  : 'text-slate-400 hover:text-slate-200 border border-transparent'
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
                  ? 'bg-sky-600/25 text-sky-300 border border-sky-500/50'
                  : 'text-slate-400 hover:text-slate-200 border border-transparent'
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
                  ? 'bg-emerald-600/25 text-emerald-300 border border-emerald-500/50'
                  : 'text-slate-400 hover:text-slate-200 border border-transparent'
              }`}
            >
              <Cpu className="w-3.5 h-3.5 shrink-0" />
              <span>PLC</span>
            </button>
          </div>
        </div>

        <div className="hidden md:flex items-center gap-1">
          <ToolbarIconBtn icon={Undo2} title="Undo (Ctrl+Z)" disabled={!history.canUndo} onClick={history.undo} />
          <ToolbarIconBtn icon={Redo2} title="Redo (Ctrl+Y)" disabled={!history.canRedo} onClick={history.redo} />
          <div className="h-4 w-px bg-[#2E3542] mx-1" />

          <select
            aria-label="Simulation mode"
            value={simMode}
            onChange={(e) => {
              const m = e.target.value as SimMode;
              setSimMode(m);
              setActiveDomain(m);
            }}
            className="bg-[#13161C] border border-[#2E3542] text-slate-200 text-xs rounded-md px-2 py-1 focus:outline-none focus:border-sky-500 cursor-pointer"
          >
            <option value="hydraulic">Hydraulic</option>
            <option value="pneumatic">Pneumatic</option>
          </select>

          <select
            aria-label="Simulation speed"
            value={sim.simSpeed}
            onChange={(e) => sim.setSimSpeed(Number(e.target.value))}
            className="bg-[#13161C] border border-[#2E3542] text-slate-200 text-xs font-mono rounded-md px-2 py-1 focus:outline-none focus:border-sky-500 cursor-pointer"
          >
            <option value={0.1}>0.1x</option>
            <option value={0.5}>0.5x</option>
            <option value={1}>1x</option>
            <option value={2}>2x</option>
            <option value={4}>4x</option>
          </select>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={sim.toggleSim}
            className={`flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              sim.simRunning
                ? 'bg-amber-600 hover:bg-amber-500 text-white'
                : 'bg-sky-600 hover:bg-sky-500 text-white'
            }`}
          >
            {sim.simRunning ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            {sim.simRunning ? 'Pause' : 'Start'}
          </button>

          <ToolbarIconBtn icon={StepForward} title="Step (F6)" onClick={sim.stepSim} />
          <ToolbarIconBtn icon={RotateCcw} title="Reset (F7)" onClick={() => sim.resetSim()} />
          <div className="h-4 w-px bg-[#2E3542] mx-0.5" />

          <button
            type="button"
            onClick={() => setGraphOpen((o) => !o)}
            title="Toggle real-time pressure & flow graph"
            className={`flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              graphOpen
                ? 'bg-sky-600/20 border-sky-500/60 text-sky-300'
                : 'bg-[#232933] border-transparent text-slate-300 hover:text-white hover:bg-[#2C3442]'
            }`}
          >
            <Activity className="w-3.5 h-3.5" />
            <span>Graph</span>
          </button>

          <ToolbarIconBtn
            icon={soundEnabled ? Volume2 : VolumeX}
            title={soundEnabled ? 'Mute sound effects' : 'Enable sound effects'}
            onClick={() => setSoundEnabled((v) => !v)}
          />
          <ToolbarIconBtn icon={HelpCircle} title="Shortcuts & Help (F1)" onClick={() => setHelpOpen(true)} />
        </div>
      </header>

      {/* Main 3-Pane CAD Workspace */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        {/* Left Workbench Rail: Symbols Catalog | FluidSIM Project Filesystem */}
        <div className="w-[276px] shrink-0 bg-[#1B1F26] border-r border-[#2B313C] flex flex-col h-full min-h-0">
          <div className="grid grid-cols-2 p-1.5 gap-1 bg-[#161A20] border-b border-[#2B313C] shrink-0">
            <button
              type="button"
              onClick={() => setLeftTab('symbols')}
              className={`flex items-center justify-center gap-1.5 py-1.5 text-xs font-medium rounded transition-colors cursor-pointer ${
                leftTab === 'symbols'
                  ? 'bg-sky-600 text-white'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-[#222730]'
              }`}
            >
              <Shapes className="w-3.5 h-3.5" />
              <span>Symbols</span>
            </button>
            <button
              type="button"
              onClick={() => setLeftTab('files')}
              className={`flex items-center justify-center gap-1.5 py-1.5 text-xs font-medium rounded transition-colors cursor-pointer ${
                leftTab === 'files'
                  ? 'bg-sky-600 text-white'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-[#222730]'
              }`}
            >
              <FolderTree className="w-3.5 h-3.5" />
              <span>Project Files</span>
            </button>
          </div>

          {leftTab === 'symbols' ? (
            <div className="flex-1 min-h-0 overflow-hidden">
              <SymbolLibraryPanel
                activeTool={activeTool}
                onSelectTool={setActiveTool}
                activeSymbolId={activeSymbolId}
                onSelectSymbol={setActiveSymbolId}
                activeDomain={activeDomain}
                onSelectDomain={(dom) => {
                  setActiveDomain(dom);
                  if (dom === 'hydraulic' || dom === 'pneumatic') setSimMode(dom);
                }}
                sensorTemplates={sensorTemplates}
                onUpdateSensorTemplate={handleUpdateSensorTemplate}
              />
            </div>
          ) : (
            <ProjectExplorerPanel
              project={fs.project}
              dirtyTabIds={fs.dirtyTabIds}
              selectedCadId={fs.selectedCadId}
              onOpenCircuit={(nodeId) => {
                fs.openCircuitTab(nodeId);
                if (viewMode === 'plc') setViewMode('2d');
              }}
              onSelectCad={(cadId) => {
                selectSingleComp(null);
                setSelectedConnId(null);
                fs.setSelectedCadId(cadId);
                setViewMode('3d');
              }}
              onToggleCadVisibility={(cadId) => {
                fs.updateCadModel(cadId, (m) => ({ ...m, visible: !m.visible }));
              }}
              onCreateCircuit={(name, parentId) => fs.createNewCircuitFile(name, simMode, parentId)}
              onCreateFolder={fs.createNewFolder}
              onRenameNode={fs.renameNode}
              onDuplicateNode={fs.duplicateNode}
              onDeleteNode={fs.deleteNode}
              onOpenCadModal={() => setCadModalOpen(true)}
              onImportFiles={(files, folderId) => {
                void fs.importFilesFromDisk(files, folderId).then((res) => {
                  if (res.importedCadIds.length > 0) {
                    selectSingleComp(null);
                    setSelectedConnId(null);
                    setViewMode('3d');
                  }
                });
              }}
              onExportPrj={fs.downloadProjectPrj}
              onRenameProject={fs.renameProject}
              onResetWorkspace={fs.resetToDefaultWorkspace}
            />
          )}
        </div>

        <div className="flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden">
          <DocumentTabBar
            project={fs.project}
            dirtyTabIds={fs.dirtyTabIds}
            onSelectTab={(nodeId) => fs.openCircuitTab(nodeId)}
            onCloseTab={(nodeId) => fs.closeCircuitTab(nodeId)}
            onNewCircuitTab={handleNewCircuit}
          />

          {viewMode === 'plc' ? (
            <LadderEditor
              program={plc.program}
              memory={plc.memory}
              telemetry={plc.telemetry}
              warnings={plc.warnings}
              forces={plc.forces}
              plcRunning={plc.plcRunning}
              onChangeProgram={plc.setProgram}
              onTogglePlcRun={plc.togglePlcRun}
              onSingleScan={plc.singleScan}
              onResetPlc={plc.resetPlc}
              onSetForce={plc.setForce}
              onLoadTemplate={plc.loadTemplate}
            />
          ) : (
            <div className="flex-1 flex min-h-0 min-w-0 overflow-hidden">
              {(viewMode === '2d' || viewMode === 'split') && (
                <div
                  className={
                    viewMode === 'split'
                      ? 'flex-1 min-w-0 h-full border-r border-[#2B313C] flex'
                      : 'flex-1 min-w-0 h-full flex'
                  }
                >
                  <CircuitCanvas
                    components={components}
                    connections={connections}
                    selectedCompId={selectedCompId}
                    selectedCompIds={selectedCompIds}
                    selectedConnId={selectedConnId}
                    activeTool={activeTool}
                    activeSymbolId={activeSymbolId}
                    simSnapshot={sim.simSnapshot}
                    simRunning={sim.simRunning}
                    zoom={viewport.zoom}
                    pan={viewport.pan}
                    gridSize={gridSize}
                    snapToGrid={snapToGrid}
                    svgRef={svgRef}
                    onZoomChange={viewport.handleZoomChange}
                    onZoomIn={viewport.zoomIn}
                    onZoomOut={viewport.zoomOut}
                    onFitView={viewport.fitView}
                    onGridSizeChange={setGridSize}
                    onToggleSnapToGrid={() => setSnapToGrid((s) => !s)}
                    onOpenPlcEditor={(compId) => setPlcEditorCompId(compId)}
                    onPanChange={viewport.setPan}
                    onCursorMove={viewport.setCursorPos}
                    onSelectComp={(id) => {
                      selectSingleComp(id);
                      if (id) {
                        setSelectedConnId(null);
                        fs.setSelectedCadId(null);
                      }
                    }}
                    onSelectComps={(ids) => {
                      selectMultiComps(ids);
                      if (ids.length > 0) {
                        setSelectedConnId(null);
                        fs.setSelectedCadId(null);
                      }
                    }}
                    onSelectConn={(id) => {
                      setSelectedConnId(id);
                      if (id) {
                        selectSingleComp(null);
                        fs.setSelectedCadId(null);
                      }
                    }}
                    onPlaceSymbol={handlePlaceSymbol}
                    onMoveCompLive={history.moveCompLive}
                    onMoveCompsLive={history.moveCompsLive}
                    onCommitMove={history.commitMove}
                    onCommitMoves={history.commitMoves}
                    onResizeCompLive={history.resizeCompLive}
                    onCommitResize={history.commitResize}
                    onCreateWire={handleCreateWire}
                    onDeleteComp={handleDeleteComp}
                    onDeleteConn={handleDeleteConn}
                    onRotateComp={history.rotateComp}
                    onDuplicateComp={history.duplicateComp}
                    onToggleActuation={history.toggleActuation}
                    onUpdateField={history.updateField}
                    onUpdateProperty={history.updateProperty}
                    onUpdateProperties={history.updateProperties}
                    onChangeComponentType={history.changeComponentType}
                    onLoadStarterPreset={handleLoadPreset}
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
                      selectSingleComp(id);
                      if (id) {
                        setSelectedConnId(null);
                        fs.setSelectedCadId(null);
                      }
                    }}
                    onSelectCad={(cadId) => {
                      fs.setSelectedCadId(cadId);
                      if (cadId) {
                        selectSingleComp(null);
                        setSelectedConnId(null);
                      }
                    }}
                    onToggleActuation={history.toggleActuation}
                    onOpenCadImport={() => setCadModalOpen(true)}
                  />
                </div>
              )}
            </div>
          )}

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
        </div>

        <PropertiesPanel
          component={selectedComp}
          connection={selectedConn}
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
          onRotate={handleRotateSelected}
          onDelete={handleDeleteSelected}
          onUpdateCadModel={fs.updateCadModel}
          onDeleteCadModel={fs.deleteNode}
        />
      </div>

      {/* Bottom Status & Circuit Validation Bar */}
      <footer className="h-8 shrink-0 bg-[#1B1F26] border-t border-[#2B313C] px-3 flex items-center justify-between text-[11px] text-slate-400 select-none relative">
        <div className="truncate pr-4">{statusMsg}</div>

        <div className="flex items-center gap-4 shrink-0 font-mono tabular-nums">
          <span>
            X: {viewport.cursorPos.x} · Y: {viewport.cursorPos.y}
          </span>
          {sim.simSnapshot && (
            <span className={sim.simRunning ? 'text-emerald-400 font-medium' : 'text-slate-400'}>
              t = {sim.simSnapshot.time.toFixed(1)}s
            </span>
          )}

          <div ref={validationPopoverRef} className="relative">
            <button
              type="button"
              aria-expanded={validation.validationOpen}
              onClick={validation.toggleValidationOpen}
              className="flex items-center gap-1.5 font-sans font-medium hover:text-white transition-colors cursor-pointer"
            >
              {validation.errorCount > 0 ? (
                <>
                  <AlertCircle className="w-3.5 h-3.5 text-rose-400" />
                  <span className="text-rose-400">
                    {validation.errorCount} {validation.errorCount === 1 ? 'Error' : 'Errors'}
                  </span>
                </>
              ) : validation.warnCount > 0 ? (
                <>
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-400" />
                  <span className="text-amber-400">
                    {validation.warnCount} {validation.warnCount === 1 ? 'Warning' : 'Warnings'}
                  </span>
                </>
              ) : (
                <>
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                  <span className="text-emerald-400">Circuit Valid</span>
                </>
              )}
            </button>

            {validation.validationOpen && (
              <div className="absolute right-0 bottom-8 w-96 max-h-64 overflow-y-auto bg-[#1B1F26] border border-[#333B4A] rounded-lg shadow-2xl p-3 z-40 font-sans">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs font-semibold text-slate-200">Circuit Diagnostics</span>
                  <span className="text-[11px] text-slate-500">
                    {components.length} parts · {connections.length} wires
                  </span>
                </div>
                {validation.validationResults.length === 0 ? (
                  <p className="text-xs text-emerald-400 py-2">No wiring or physics issues detected.</p>
                ) : (
                  <div className="space-y-1.5">
                    {validation.validationResults.map((res, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => {
                          if (res.compId) {
                            selectSingleComp(res.compId);
                            validation.closeValidation();
                          }
                        }}
                        className="w-full text-left flex items-start gap-2 p-2 rounded bg-[#14171D] hover:bg-[#232933] text-xs transition-colors cursor-pointer"
                      >
                        {res.level === 'error' ? (
                          <AlertCircle className="w-3.5 h-3.5 text-rose-400 shrink-0 mt-0.5" />
                        ) : (
                          <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
                        )}
                        <span className="text-slate-200">{res.message}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </footer>

      <HelpModal open={helpOpen} onClose={() => setHelpOpen(false)} />
      <CadImportModal
        open={cadModalOpen}
        onClose={() => setCadModalOpen(false)}
        components={components}
        onCommitCadModel={handleCommitCadModel}
      />
      <PlcEditorDrawer
        component={plcEditorComp}
        simState={plcEditorComp ? sim.simSnapshot?.componentStates[plcEditorComp.id] : undefined}
        simRunning={sim.simRunning}
        onUpdateProgram={(compId, code) => history.updateProperty(compId, 'program', code)}
        onClose={() => setPlcEditorCompId(null)}
      />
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
    className="flex items-center gap-1 px-2 py-1.5 text-xs text-slate-300 hover:text-white hover:bg-[#262C37] rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
  >
    <Icon className="w-3.5 h-3.5 shrink-0" />
    <span className="hidden 2xl:inline">{label}</span>
  </button>
);

const ToolbarIconBtn: React.FC<{
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  disabled?: boolean;
  onClick: () => void;
}> = ({ icon: Icon, title, disabled, onClick }) => (
  <button
    type="button"
    title={title}
    disabled={disabled}
    onClick={onClick}
    className={`p-1.5 rounded-md transition-colors shrink-0 ${
      disabled
        ? 'text-slate-600 cursor-not-allowed'
        : 'text-slate-300 hover:text-white hover:bg-[#262C37] cursor-pointer'
    }`}
  >
    <Icon className="w-4 h-4" />
  </button>
);

export default App;
