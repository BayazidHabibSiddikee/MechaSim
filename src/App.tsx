import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Play,
  Pause,
  StepForward,
  RotateCcw,
  Undo2,
  Redo2,
  ZoomIn,
  ZoomOut,
  Maximize2,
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
} from 'lucide-react';
import {
  CircuitComponent,
  CircuitConnection,
  CircuitData,
  DomainMode,
  Point,
  SimMode,
  ToolId,
  WorldPort,
} from './types/circuit';
import {
  SYMBOL_MAP,
  findPortOnComponent,
  routeOrthogonalWire,
} from './symbols/catalog';
import { FluidSimEngine } from './engine/simulation';
import { validateCircuit } from './engine/validator';
import { validateCircuitData } from './core/validation/circuitSchema';
import { CIRCUIT_PRESETS } from './presets/circuits';
import { soundFX } from './utils/sound';
import { useHistory } from './hooks/useHistory';
import { useSimulation } from './hooks/useSimulation';
import { useViewport } from './hooks/useViewport';
import { SymbolLibraryPanel } from './components/SymbolLibraryPanel';
import { CircuitCanvas } from './components/CircuitCanvas';
import { PropertiesPanel } from './components/PropertiesPanel';
import { HelpModal } from './components/HelpModal';
import { TelemetryGraph } from './components/TelemetryGraph';

function rebuildConnections(
  components: CircuitComponent[],
  connections: CircuitConnection[]
): CircuitConnection[] {
  const compMap = new Map(components.map((c) => [c.id, c]));
  return connections.map((conn) => {
    const fc = compMap.get(conn.from_component);
    const tc = compMap.get(conn.to_component);
    if (!fc || !tc) return conn;
    const fp = findPortOnComponent(fc, conn.from_port);
    const tp = findPortOnComponent(tc, conn.to_port);
    if (!fp || !tp) return conn;
    return {
      ...conn,
      from_port: fp.label,
      to_port: tp.label,
      points: routeOrthogonalWire(fp.pos, tp.pos, fp.side, tp.side),
    };
  });
}

function makeId(prefix: string) {
  return `${prefix}_${Math.random().toString(36).slice(2, 9)}`;
}

export function App() {
  const initialPreset = CIRCUIT_PRESETS[0];

  const [circuitName, setCircuitName] = useState(initialPreset.data.name ?? 'Untitled');
  const [simMode, setSimMode] = useState<SimMode>(initialPreset.mode);
  const [activeDomain, setActiveDomain] = useState<DomainMode>('hydraulic');
  const [activeTool, setActiveTool] = useState<ToolId>('select');
  const [activeSymbolId, setActiveSymbolId] = useState<string | null>('gear_pump');

  const [selectedCompId, setSelectedCompId] = useState<string | null>(
    initialPreset.data.components[0]?.id ?? null
  );
  const [selectedConnId, setSelectedConnId] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState(
    'Ready — Press F5 to start simulation, then click the 4/2 valve with Actuate (A) or double-click it.'
  );

  const [graphOpen, setGraphOpen] = useState(true);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [helpOpen, setHelpOpen] = useState(false);
  const [presetsOpen, setPresetsOpen] = useState(false);
  const [validationOpen, setValidationOpen] = useState(false);

  const svgRef = useRef<SVGSVGElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Centralized Undo/Redo circuit history (covers all geometry, wiring & property edits)
  const history = useHistory({
    components: initialPreset.data.components,
    connections: initialPreset.data.connections,
  });
  const { components, connections, presentRef } = history;

  // Deterministic fixed-timestep simulation loop & live telemetry
  const sim = useSimulation({
    components,
    connections,
    simMode,
    onStatus: setStatusMsg,
  });

  // Canvas zoom, pan, cursor coordinates & Fit View
  const viewport = useViewport(svgRef, () => presentRef.current.components);

  useEffect(() => {
    soundFX.enabled = soundEnabled;
  }, [soundEnabled]);

  // Circuit diagnostics
  const validationResults = useMemo(
    () => validateCircuit(components, connections, simMode),
    [components, connections, simMode]
  );
  const errorCount = validationResults.filter((r) => r.level === 'error').length;
  const warnCount = validationResults.filter((r) => r.level === 'warning').length;

  const handleUndo = useCallback(() => {
    if (history.undo()) {
      setSelectedCompId(null);
      setSelectedConnId(null);
      setStatusMsg('Undid last action');
    }
  }, [history]);

  const handleRedo = useCallback(() => {
    if (history.redo()) {
      setStatusMsg('Redid action');
    }
  }, [history]);

  // Place new component
  const handlePlaceSymbol = useCallback(
    (symbolId: string, pt: Point) => {
      const def = SYMBOL_MAP[symbolId];
      if (!def) return;
      const { components: curComps, connections: curConns } = presentRef.current;
      const [w, h] = def.defaultSize ?? [80, 60];
      const existingCount = curComps.filter((c) => c.type === symbolId).length;
      const newComp: CircuitComponent = {
        id: makeId('c'),
        type: symbolId,
        name: `${def.shortName} ${existingCount + 1}`,
        x: Math.round((pt.x - w / 2) / 20) * 20,
        y: Math.round((pt.y - h / 2) / 20) * 20,
        width: w,
        height: h,
        rotation: 0,
        properties: { ...def.defaults },
      };
      history.commit({ components: [...curComps, newComp], connections: curConns });
      setSelectedCompId(newComp.id);
      setSelectedConnId(null);
      soundFX.place();
      setStatusMsg(`Placed ${newComp.name}`);
    },
    [history, presentRef]
  );

  // Live move & resize (strictly pure — no nested setState inside updaters)
  const handleMoveCompLive = useCallback(
    (id: string, x: number, y: number) => {
      const { components: curComps, connections: curConns } = presentRef.current;
      const nextComps = curComps.map((c) => (c.id === id ? { ...c, x, y } : c));
      const nextConns = rebuildConnections(nextComps, curConns);
      history.setLive({ components: nextComps, connections: nextConns });
    },
    [history, presentRef]
  );

  const handleCommitMove = useCallback(
    (id: string, oldX: number, oldY: number, newX: number, newY: number) => {
      const { components: curComps, connections: curConns } = presentRef.current;
      const beforeComps = curComps.map((c) => (c.id === id ? { ...c, x: oldX, y: oldY } : c));
      const beforeConns = rebuildConnections(beforeComps, curConns);
      const afterComps = curComps.map((c) => (c.id === id ? { ...c, x: newX, y: newY } : c));
      const afterConns = rebuildConnections(afterComps, curConns);
      history.commit(
        { components: afterComps, connections: afterConns },
        { components: beforeComps, connections: beforeConns }
      );
    },
    [history, presentRef]
  );

  const handleResizeCompLive = useCallback(
    (id: string, x: number, y: number, width: number, height: number) => {
      const { components: curComps, connections: curConns } = presentRef.current;
      const nextComps = curComps.map((c) =>
        c.id === id ? { ...c, x, y, width, height } : c
      );
      const nextConns = rebuildConnections(nextComps, curConns);
      history.setLive({ components: nextComps, connections: nextConns });
    },
    [history, presentRef]
  );

  const handleCommitResize = useCallback(
    (
      id: string,
      oldRect: { x: number; y: number; w: number; h: number },
      newRect: { x: number; y: number; w: number; h: number }
    ) => {
      const { components: curComps, connections: curConns } = presentRef.current;
      const beforeComps = curComps.map((c) =>
        c.id === id
          ? { ...c, x: oldRect.x, y: oldRect.y, width: oldRect.w, height: oldRect.h }
          : c
      );
      const beforeConns = rebuildConnections(beforeComps, curConns);
      const afterComps = curComps.map((c) =>
        c.id === id
          ? { ...c, x: newRect.x, y: newRect.y, width: newRect.w, height: newRect.h }
          : c
      );
      const afterConns = rebuildConnections(afterComps, curConns);
      history.commit(
        { components: afterComps, connections: afterConns },
        { components: beforeComps, connections: beforeConns }
      );
    },
    [history, presentRef]
  );

  // Create wire
  const handleCreateWire = useCallback(
    (from: WorldPort, to: WorldPort) => {
      const { components: curComps, connections: curConns } = presentRef.current;
      const dup = curConns.some(
        (c) =>
          (c.from_component === from.compId &&
            c.from_port === from.label &&
            c.to_component === to.compId &&
            c.to_port === to.label) ||
          (c.from_component === to.compId &&
            c.from_port === to.label &&
            c.to_component === from.compId &&
            c.to_port === from.label)
      );
      if (dup) {
        setStatusMsg('Those ports are already connected');
        return;
      }
      const conn: CircuitConnection = {
        id: makeId('w'),
        from_component: from.compId,
        from_port: from.label,
        to_component: to.compId,
        to_port: to.label,
        points: routeOrthogonalWire(from.pos, to.pos, from.side, to.side),
      };
      history.commit({ components: curComps, connections: [...curConns, conn] });
      soundFX.wire();
      setStatusMsg(`Connected port ${from.label} → ${to.label}`);
    },
    [history, presentRef]
  );

  const handleDeleteComp = useCallback(
    (id: string) => {
      const { components: curComps, connections: curConns } = presentRef.current;
      history.commit({
        components: curComps.filter((c) => c.id !== id),
        connections: curConns.filter((c) => c.from_component !== id && c.to_component !== id),
      });
      if (selectedCompId === id) setSelectedCompId(null);
      soundFX.delete();
      setStatusMsg('Deleted component');
    },
    [history, presentRef, selectedCompId]
  );

  const handleDeleteConn = useCallback(
    (id: string) => {
      const { components: curComps, connections: curConns } = presentRef.current;
      history.commit({
        components: curComps,
        connections: curConns.filter((c) => c.id !== id),
      });
      if (selectedConnId === id) setSelectedConnId(null);
      soundFX.delete();
      setStatusMsg('Deleted wire');
    },
    [history, presentRef, selectedConnId]
  );

  const handleDeleteSelected = useCallback(() => {
    if (selectedCompId) handleDeleteComp(selectedCompId);
    else if (selectedConnId) handleDeleteConn(selectedConnId);
  }, [selectedCompId, selectedConnId, handleDeleteComp, handleDeleteConn]);

  const handleRotateSelected = useCallback(() => {
    if (!selectedCompId) return;
    const { components: curComps, connections: curConns } = presentRef.current;
    const nextComps = curComps.map((c) =>
      c.id === selectedCompId ? { ...c, rotation: ((c.rotation || 0) + 90) % 360 } : c
    );
    const nextConns = rebuildConnections(nextComps, curConns);
    history.commit({ components: nextComps, connections: nextConns });
    setStatusMsg('Rotated component 90°');
  }, [selectedCompId, history, presentRef]);

  // Properties Panel geometry edits — now fully undoable via Ctrl+Z & strictly pure
  const handleUpdateField = useCallback(
    (compId: string, field: 'name' | 'x' | 'y' | 'rotation', value: string | number) => {
      const { components: curComps, connections: curConns } = presentRef.current;
      const nextComps = curComps.map((c) => (c.id === compId ? { ...c, [field]: value } : c));
      const nextConns = field !== 'name' ? rebuildConnections(nextComps, curConns) : curConns;
      history.commitCoalesced(`field:${compId}:${field}`, {
        components: nextComps,
        connections: nextConns,
      });
    },
    [history, presentRef]
  );

  // Properties Panel parameter edits — undoable & pure (no side effects inside React updaters)
  const handleUpdateProperty = useCallback(
    (compId: string, key: string, value: number | string | boolean) => {
      const { components: curComps, connections: curConns } = presentRef.current;
      const nextComps = curComps.map((c) =>
        c.id === compId ? { ...c, properties: { ...c.properties, [key]: value } } : c
      );
      history.commitCoalesced(`prop:${compId}:${key}`, {
        components: nextComps,
        connections: curConns,
      });
      sim.stepIfActive(nextComps, curConns);
    },
    [history, presentRef, sim]
  );

  // Atomic multi-property patch (e.g. 3-position valve Extend/Center/Retract commits in one Undo step)
  const handleUpdateProperties = useCallback(
    (compId: string, patch: Record<string, number | string | boolean>) => {
      const { components: curComps, connections: curConns } = presentRef.current;
      const nextComps = curComps.map((c) =>
        c.id === compId ? { ...c, properties: { ...c.properties, ...patch } } : c
      );
      history.commit({ components: nextComps, connections: curConns });
      sim.stepIfActive(nextComps, curConns);
    },
    [history, presentRef, sim]
  );

  // Valve / switch actuation — pure state update + external simulation step
  const handleToggleActuation = useCallback(
    (compId: string) => {
      const { components: curComps, connections: curConns } = presentRef.current;
      let statusLabel = '';
      let targetName = '';
      const nextComps = curComps.map((c) => {
        if (c.id !== compId) return c;
        const { nextProps, label } = FluidSimEngine.computeToggledProperties(c);
        statusLabel = label;
        targetName = c.name;
        return { ...c, properties: nextProps };
      });
      history.commit({ components: nextComps, connections: curConns });
      soundFX.toggle();
      if (targetName) {
        setStatusMsg(`${targetName} → ${statusLabel}`);
      }
      sim.stepIfActive(nextComps, curConns);
    },
    [history, presentRef, sim]
  );

  // Load preset
  const handleLoadPreset = (presetId: string) => {
    const preset = CIRCUIT_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    sim.resetSim(true);
    history.reset({
      components: preset.data.components,
      connections: preset.data.connections,
    });
    setCircuitName(preset.title);
    setSimMode(preset.mode);
    setSelectedCompId(preset.data.components[0]?.id ?? null);
    setSelectedConnId(null);
    setPresetsOpen(false);
    setStatusMsg(`Loaded example: ${preset.title}`);
    window.setTimeout(viewport.fitView, 30);
  };

  // New empty circuit
  const handleNewCircuit = () => {
    sim.resetSim(true);
    history.commit({ components: [], connections: [] });
    setSelectedCompId(null);
    setSelectedConnId(null);
    setCircuitName('Untitled Circuit');
    soundFX.delete();
    setStatusMsg('Created new empty circuit');
  };

  // Save JSON
  const handleSaveJSON = useCallback(() => {
    const { components: curComps, connections: curConns } = presentRef.current;
    const payload: CircuitData = {
      name: circuitName,
      mode: simMode,
      components: curComps,
      connections: curConns,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${circuitName.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'circuit'}.json`;
    a.click();
    URL.revokeObjectURL(url);
    soundFX.place();
    setStatusMsg(`Saved ${a.download}`);
  }, [circuitName, simMode, presentRef]);

  // Open JSON with strict schema validation
  const handleOpenFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed: unknown = JSON.parse(String(reader.result));
        const validation = validateCircuitData(parsed);
        if (!validation.valid || !validation.data) {
          throw new Error(validation.errors.slice(0, 2).join('; '));
        }
        const validated = validation.data;
        sim.resetSim(true);
        const rebuilt = rebuildConnections(validated.components, validated.connections);
        history.reset({ components: validated.components, connections: rebuilt });
        setCircuitName(validated.name || file.name.replace(/\.(json|ct)$/i, ''));
        if (validated.mode === 'hydraulic' || validated.mode === 'pneumatic') {
          setSimMode(validated.mode);
        }
        setSelectedCompId(validated.components[0]?.id ?? null);
        setSelectedConnId(null);
        setStatusMsg(`Loaded ${file.name}`);
        window.setTimeout(viewport.fitView, 30);
      } catch (err) {
        soundFX.error();
        setStatusMsg(`Invalid circuit file: ${err instanceof Error ? err.message : 'Invalid JSON'}`);
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  // Export crisp SVG
  const handleExportSVG = useCallback(() => {
    if (!svgRef.current) return;
    const serializer = new XMLSerializer();
    const raw = serializer.serializeToString(svgRef.current);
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
        handleUndo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        handleRedo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        handleSaveJSON();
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
        else if (k === 'r') handleRotateSelected();
        else if (e.key === 'Delete' || e.key === 'Backspace') handleDeleteSelected();
        else if (e.key === 'Escape') {
          setSelectedCompId(null);
          setSelectedConnId(null);
          setPresetsOpen(false);
          setValidationOpen(false);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    sim,
    handleUndo,
    handleRedo,
    handleSaveJSON,
    viewport,
    handleRotateSelected,
    handleDeleteSelected,
  ]);

  const selectedComp = components.find((c) => c.id === selectedCompId) ?? null;
  const selectedConn = connections.find((c) => c.id === selectedConnId) ?? null;

  return (
    <div className="h-screen w-screen flex flex-col bg-[#14171D] text-slate-100 overflow-hidden">
      <input
        ref={fileInputRef}
        type="file"
        accept=".json,.ct"
        onChange={handleOpenFile}
        className="hidden"
      />

      {/* Top Application Header & Engineering Toolbar */}
      <header className="h-12 shrink-0 bg-[#1B1F26] border-b border-[#2B313C] px-4 flex items-center justify-between gap-4 select-none">
        {/* Left: Brand & File Actions */}
        <div className="flex items-center gap-3 min-w-0">
          <span className="text-sm font-bold tracking-tight text-white whitespace-nowrap shrink-0">
            FluidSim Studio
          </span>

          <div className="h-4 w-px bg-[#2E3542]" />

          <div className="relative">
            <button
              type="button"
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

          <div className="hidden lg:flex items-center gap-1">
            <ToolbarBtn icon={FilePlus2} label="New" onClick={handleNewCircuit} />
            <ToolbarBtn
              icon={FolderOpen}
              label="Open"
              onClick={() => fileInputRef.current?.click()}
            />
            <ToolbarBtn icon={Save} label="Save" onClick={handleSaveJSON} />
            <ToolbarBtn icon={Download} label="SVG" onClick={handleExportSVG} />
          </div>
        </div>

        {/* Center: Edit, Zoom & Mode */}
        <div className="hidden md:flex items-center gap-1">
          <ToolbarIconBtn
            icon={Undo2}
            title="Undo (Ctrl+Z)"
            disabled={!history.canUndo}
            onClick={handleUndo}
          />
          <ToolbarIconBtn
            icon={Redo2}
            title="Redo (Ctrl+Y)"
            disabled={!history.canRedo}
            onClick={handleRedo}
          />

          <div className="h-4 w-px bg-[#2E3542] mx-1.5" />

          <ToolbarIconBtn icon={ZoomOut} title="Zoom Out" onClick={viewport.zoomOut} />
          <span className="text-[11px] font-mono tabular-nums text-slate-400 w-10 text-center">
            {Math.round(viewport.zoom * 100)}%
          </span>
          <ToolbarIconBtn icon={ZoomIn} title="Zoom In" onClick={viewport.zoomIn} />
          <ToolbarIconBtn icon={Maximize2} title="Fit View (Ctrl+0)" onClick={viewport.fitView} />

          <div className="h-4 w-px bg-[#2E3542] mx-1.5" />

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
            <option value={0.5}>0.5x</option>
            <option value={1}>1x</option>
            <option value={2}>2x</option>
            <option value={4}>4x</option>
          </select>
        </div>

        {/* Right: Primary Simulation Playback Controls */}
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
          <ToolbarIconBtn
            icon={HelpCircle}
            title="Shortcuts & Help (F1)"
            onClick={() => setHelpOpen(true)}
          />
        </div>
      </header>

      {/* Main 3-Pane CAD Workspace */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        <SymbolLibraryPanel
          activeTool={activeTool}
          onSelectTool={setActiveTool}
          activeSymbolId={activeSymbolId}
          onSelectSymbol={setActiveSymbolId}
          activeDomain={activeDomain}
          onSelectDomain={(dom) => {
            setActiveDomain(dom);
            if (dom === 'hydraulic' || dom === 'pneumatic') {
              setSimMode(dom);
            }
          }}
        />

        {/* Center Column: Interactive CAD Canvas + Collapsible Recharts Telemetry Graph */}
        <div className="flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden">
          <CircuitCanvas
            components={components}
            connections={connections}
            selectedCompId={selectedCompId}
            selectedConnId={selectedConnId}
            activeTool={activeTool}
            activeSymbolId={activeSymbolId}
            simSnapshot={sim.simSnapshot}
            simRunning={sim.simRunning}
            zoom={viewport.zoom}
            pan={viewport.pan}
            svgRef={svgRef}
            onZoomChange={viewport.handleZoomChange}
            onPanChange={viewport.setPan}
            onCursorMove={viewport.setCursorPos}
            onSelectComp={(id) => {
              setSelectedCompId(id);
              if (id) setSelectedConnId(null);
            }}
            onSelectConn={(id) => {
              setSelectedConnId(id);
              if (id) setSelectedCompId(null);
            }}
            onPlaceSymbol={handlePlaceSymbol}
            onMoveCompLive={handleMoveCompLive}
            onCommitMove={handleCommitMove}
            onResizeCompLive={handleResizeCompLive}
            onCommitResize={handleCommitResize}
            onCreateWire={handleCreateWire}
            onDeleteComp={handleDeleteComp}
            onDeleteConn={handleDeleteConn}
            onToggleActuation={handleToggleActuation}
          />

          <TelemetryGraph
            open={graphOpen}
            onToggleOpen={() => setGraphOpen((o) => !o)}
            selectedComponent={selectedComp}
            components={components}
            onSelectComponent={(id) => {
              setSelectedCompId(id);
              setSelectedConnId(null);
            }}
            series={selectedComp ? sim.telemetryHistory[selectedComp.id] ?? [] : []}
            simRunning={sim.simRunning}
            onClearSeries={sim.clearTelemetry}
          />
        </div>

        <PropertiesPanel
          component={selectedComp}
          connection={selectedConn}
          simState={selectedComp ? sim.simSnapshot?.componentStates[selectedComp.id] : undefined}
          simRunning={sim.simRunning}
          onUpdateField={handleUpdateField}
          onUpdateProperty={handleUpdateProperty}
          onUpdateProperties={handleUpdateProperties}
          onToggleActuation={handleToggleActuation}
          onRotate={handleRotateSelected}
          onDelete={handleDeleteSelected}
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

          <button
            type="button"
            onClick={() => setValidationOpen((o) => !o)}
            className="flex items-center gap-1.5 font-sans font-medium hover:text-white transition-colors cursor-pointer"
          >
            {errorCount > 0 ? (
              <>
                <AlertCircle className="w-3.5 h-3.5 text-rose-400" />
                <span className="text-rose-400">
                  {errorCount} {errorCount === 1 ? 'Error' : 'Errors'}
                </span>
              </>
            ) : warnCount > 0 ? (
              <>
                <AlertTriangle className="w-3.5 h-3.5 text-amber-400" />
                <span className="text-amber-400">
                  {warnCount} {warnCount === 1 ? 'Warning' : 'Warnings'}
                </span>
              </>
            ) : (
              <>
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                <span className="text-emerald-400">Circuit Valid</span>
              </>
            )}
          </button>
        </div>

        {validationOpen && (
          <div className="absolute right-3 bottom-9 w-96 max-h-64 overflow-y-auto bg-[#1B1F26] border border-[#333B4A] rounded-lg shadow-2xl p-3 z-40">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-semibold text-slate-200">Circuit Diagnostics</span>
              <span className="text-[11px] text-slate-500">
                {components.length} parts · {connections.length} wires
              </span>
            </div>
            {validationResults.length === 0 ? (
              <p className="text-xs text-emerald-400 py-2">
                No wiring or physics issues detected.
              </p>
            ) : (
              <div className="space-y-1.5">
                {validationResults.map((res, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => {
                      if (res.compId) {
                        setSelectedCompId(res.compId);
                        setValidationOpen(false);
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
      </footer>

      <HelpModal open={helpOpen} onClose={() => setHelpOpen(false)} />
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
    onClick={onClick}
    className="flex items-center gap-1 px-2 py-1.5 text-xs text-slate-300 hover:text-white hover:bg-[#262C37] rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
  >
    <Icon className="w-3.5 h-3.5" />
    <span>{label}</span>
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
