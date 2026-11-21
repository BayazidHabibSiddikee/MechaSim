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
} from 'lucide-react';
import {
  CircuitComponent,
  CircuitConnection,
  CircuitData,
  DomainMode,
  Point,
  SimMode,
  SimulationSnapshot,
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
import { CIRCUIT_PRESETS } from './presets/circuits';
import { soundFX } from './utils/sound';
import { SymbolLibraryPanel } from './components/SymbolLibraryPanel';
import { CircuitCanvas } from './components/CircuitCanvas';
import { PropertiesPanel } from './components/PropertiesPanel';
import { HelpModal } from './components/HelpModal';

function cloneCircuit(comps: CircuitComponent[], conns: CircuitConnection[]) {
  return {
    components: comps.map((c) => ({ ...c, properties: { ...c.properties } })),
    connections: conns.map((c) => ({ ...c, points: c.points.map((p) => ({ ...p })) })),
  };
}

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

  const [components, setComponents] = useState<CircuitComponent[]>(() =>
    cloneCircuit(initialPreset.data.components, initialPreset.data.connections).components
  );
  const [connections, setConnections] = useState<CircuitConnection[]>(() =>
    cloneCircuit(initialPreset.data.components, initialPreset.data.connections).connections
  );

  const [selectedCompId, setSelectedCompId] = useState<string | null>(null);
  const [selectedConnId, setSelectedConnId] = useState<string | null>(null);

  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState<Point>({ x: 40, y: 20 });
  const [cursorPos, setCursorPos] = useState<Point>({ x: 0, y: 0 });
  const [statusMsg, setStatusMsg] = useState(
    'Ready — Press F5 to start simulation, then click the 4/2 valve with Actuate (A) or double-click it.'
  );

  const [simRunning, setSimRunning] = useState(false);
  const [simSpeed, setSimSpeed] = useState<number>(1);
  const [simSnapshot, setSimSnapshot] = useState<SimulationSnapshot | null>(null);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [helpOpen, setHelpOpen] = useState(false);
  const [presetsOpen, setPresetsOpen] = useState(false);
  const [validationOpen, setValidationOpen] = useState(false);

  // Undo / Redo stacks
  const [undoStack, setUndoStack] = useState<
    Array<{ components: CircuitComponent[]; connections: CircuitConnection[] }>
  >([]);
  const [redoStack, setRedoStack] = useState<
    Array<{ components: CircuitComponent[]; connections: CircuitConnection[] }>
  >([]);

  const engineRef = useRef<FluidSimEngine>(new FluidSimEngine());
  const svgRef = useRef<SVGSVGElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Keep refs of latest circuit for smooth interval ticks without stale closures
  const compsRef = useRef(components);
  const connsRef = useRef(connections);
  compsRef.current = components;
  connsRef.current = connections;

  useEffect(() => {
    engineRef.current.setMode(simMode);
  }, [simMode]);

  useEffect(() => {
    soundFX.enabled = soundEnabled;
  }, [soundEnabled]);

  // Validation results
  const validationResults = useMemo(
    () => validateCircuit(components, connections, simMode),
    [components, connections, simMode]
  );
  const errorCount = validationResults.filter((r) => r.level === 'error').length;
  const warnCount = validationResults.filter((r) => r.level === 'warning').length;

  const pushHistory = useCallback(
    (prevComps: CircuitComponent[], prevConns: CircuitConnection[]) => {
      setUndoStack((s) => [...s.slice(-39), cloneCircuit(prevComps, prevConns)]);
      setRedoStack([]);
    },
    []
  );

  const handleUndo = useCallback(() => {
    setUndoStack((prev) => {
      if (prev.length === 0) return prev;
      const last = prev[prev.length - 1];
      setRedoStack((r) => [...r, cloneCircuit(compsRef.current, connsRef.current)]);
      setComponents(last.components);
      setConnections(last.connections);
      setSelectedCompId(null);
      setSelectedConnId(null);
      setStatusMsg('Undid last action');
      return prev.slice(0, -1);
    });
  }, []);

  const handleRedo = useCallback(() => {
    setRedoStack((prev) => {
      if (prev.length === 0) return prev;
      const next = prev[prev.length - 1];
      setUndoStack((u) => [...u, cloneCircuit(compsRef.current, connsRef.current)]);
      setComponents(next.components);
      setConnections(next.connections);
      setStatusMsg('Redid action');
      return prev.slice(0, -1);
    });
  }, []);

  // Simulation loop with ONE consistent speed formula (no 2.5x jump bug!)
  useEffect(() => {
    if (!simRunning) return;
    const intervalMs = Math.max(8, Math.round(20 / simSpeed));
    const id = window.setInterval(() => {
      const snap = engineRef.current.step(compsRef.current, connsRef.current);
      setSimSnapshot(snap);
    }, intervalMs);
    return () => window.clearInterval(id);
  }, [simRunning, simSpeed]);

  const handleToggleSim = useCallback(() => {
    setSimRunning((running) => {
      if (running) {
        soundFX.simStop();
        setStatusMsg('Simulation paused');
        return false;
      }
      soundFX.simStart();
      const snap = engineRef.current.step(compsRef.current, connsRef.current);
      setSimSnapshot(snap);
      setStatusMsg('Simulation running — click valves/switches with Actuate (A) or double-click');
      return true;
    });
  }, []);

  const handleStepSim = useCallback(() => {
    const snap = engineRef.current.step(compsRef.current, connsRef.current);
    setSimSnapshot(snap);
    setStatusMsg(`Stepped to t = ${snap.time.toFixed(2)}s`);
  }, []);

  const handleResetSim = useCallback(() => {
    setSimRunning(false);
    engineRef.current.reset();
    setSimSnapshot(null);
    setStatusMsg('Simulation reset');
  }, []);

  // Place new component
  const handlePlaceSymbol = useCallback(
    (symbolId: string, pt: Point) => {
      const def = SYMBOL_MAP[symbolId];
      if (!def) return;
      const [w, h] = def.defaultSize ?? [80, 60];
      const existingCount = compsRef.current.filter((c) => c.type === symbolId).length;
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
      pushHistory(compsRef.current, connsRef.current);
      setComponents((prev) => [...prev, newComp]);
      setSelectedCompId(newComp.id);
      setSelectedConnId(null);
      soundFX.place();
      setStatusMsg(`Placed ${newComp.name}`);
    },
    [pushHistory]
  );

  // Live move & resize + commit to undo stack
  const handleMoveCompLive = useCallback((id: string, x: number, y: number) => {
    setComponents((prev) => {
      const next = prev.map((c) => (c.id === id ? { ...c, x, y } : c));
      setConnections((prevConns) => rebuildConnections(next, prevConns));
      return next;
    });
  }, []);

  const handleCommitMove = useCallback(
    (id: string, oldX: number, oldY: number, _newX: number, _newY: number) => {
      const beforeComps = compsRef.current.map((c) =>
        c.id === id ? { ...c, x: oldX, y: oldY } : c
      );
      const beforeConns = rebuildConnections(beforeComps, connsRef.current);
      pushHistory(beforeComps, beforeConns);
    },
    [pushHistory]
  );

  const handleResizeCompLive = useCallback(
    (id: string, x: number, y: number, width: number, height: number) => {
      setComponents((prev) => {
        const next = prev.map((c) => (c.id === id ? { ...c, x, y, width, height } : c));
        setConnections((prevConns) => rebuildConnections(next, prevConns));
        return next;
      });
    },
    []
  );

  const handleCommitResize = useCallback(
    (
      id: string,
      oldRect: { x: number; y: number; w: number; h: number },
      _newRect: { x: number; y: number; w: number; h: number }
    ) => {
      const beforeComps = compsRef.current.map((c) =>
        c.id === id
          ? { ...c, x: oldRect.x, y: oldRect.y, width: oldRect.w, height: oldRect.h }
          : c
      );
      const beforeConns = rebuildConnections(beforeComps, connsRef.current);
      pushHistory(beforeComps, beforeConns);
    },
    [pushHistory]
  );

  // Create wire
  const handleCreateWire = useCallback(
    (from: WorldPort, to: WorldPort) => {
      // Prevent duplicate identical wire
      const dup = connsRef.current.some(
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
      pushHistory(compsRef.current, connsRef.current);
      setConnections((prev) => [...prev, conn]);
      soundFX.wire();
      setStatusMsg(`Connected port ${from.label} → ${to.label}`);
    },
    [pushHistory]
  );

  const handleDeleteComp = useCallback(
    (id: string) => {
      pushHistory(compsRef.current, connsRef.current);
      setComponents((prev) => prev.filter((c) => c.id !== id));
      setConnections((prev) =>
        prev.filter((c) => c.from_component !== id && c.to_component !== id)
      );
      if (selectedCompId === id) setSelectedCompId(null);
      soundFX.delete();
      setStatusMsg('Deleted component');
    },
    [pushHistory, selectedCompId]
  );

  const handleDeleteConn = useCallback(
    (id: string) => {
      pushHistory(compsRef.current, connsRef.current);
      setConnections((prev) => prev.filter((c) => c.id !== id));
      if (selectedConnId === id) setSelectedConnId(null);
      soundFX.delete();
      setStatusMsg('Deleted wire');
    },
    [pushHistory, selectedConnId]
  );

  const handleDeleteSelected = useCallback(() => {
    if (selectedCompId) handleDeleteComp(selectedCompId);
    else if (selectedConnId) handleDeleteConn(selectedConnId);
  }, [selectedCompId, selectedConnId, handleDeleteComp, handleDeleteConn]);

  const handleRotateSelected = useCallback(() => {
    if (!selectedCompId) return;
    pushHistory(compsRef.current, connsRef.current);
    setComponents((prev) => {
      const next = prev.map((c) =>
        c.id === selectedCompId ? { ...c, rotation: ((c.rotation || 0) + 90) % 360 } : c
      );
      setConnections((prevConns) => rebuildConnections(next, prevConns));
      return next;
    });
    setStatusMsg('Rotated component 90°');
  }, [selectedCompId, pushHistory]);

  // Properties Panel edits (Name, X, Y, Rotation rebuilds wires immediately!)
  const handleUpdateField = useCallback(
    (compId: string, field: 'name' | 'x' | 'y' | 'rotation', value: string | number) => {
      setComponents((prev) => {
        const next = prev.map((c) => (c.id === compId ? { ...c, [field]: value } : c));
        if (field !== 'name') {
          setConnections((prevConns) => rebuildConnections(next, prevConns));
        }
        return next;
      });
    },
    []
  );

  const handleUpdateProperty = useCallback(
    (compId: string, key: string, value: number | string | boolean) => {
      setComponents((prev) => {
        const next = prev.map((c) =>
          c.id === compId ? { ...c, properties: { ...c.properties, [key]: value } } : c
        );
        // Immediately step once if simulation snapshot exists so valve/slider changes show live
        if (simSnapshot || simRunning) {
          const snap = engineRef.current.step(next, connsRef.current);
          setSimSnapshot(snap);
        }
        return next;
      });
    },
    [simSnapshot, simRunning]
  );

  const handleToggleActuation = useCallback(
    (compId: string) => {
      setComponents((prev) => {
        const next = prev.map((c) => {
          if (c.id !== compId) return c;
          const copy = { ...c, properties: { ...c.properties } };
          engineRef.current.toggleActuation(copy);
          return copy;
        });
        const target = next.find((c) => c.id === compId);
        soundFX.toggle();
        if (target) {
          const vp = target.properties.valve_pos;
          const label =
            vp === 1 ? 'ACTUATED (Extend)' : vp === -1 ? 'REVERSE (Retract)' : 'NEUTRAL';
          setStatusMsg(`${target.name} → ${label}`);
        }
        if (simRunning || simSnapshot) {
          const snap = engineRef.current.step(next, connsRef.current);
          setSimSnapshot(snap);
        }
        return next;
      });
    },
    [simRunning, simSnapshot]
  );

  // Fit view to circuit bounding box
  const handleFitView = useCallback(() => {
    const svg = svgRef.current;
    if (!svg || compsRef.current.length === 0) {
      setZoom(1);
      setPan({ x: 40, y: 20 });
      return;
    }
    const rect = svg.getBoundingClientRect();
    const xs = compsRef.current.map((c) => c.x);
    const ys = compsRef.current.map((c) => c.y);
    const maxXs = compsRef.current.map((c) => c.x + c.width);
    const maxYs = compsRef.current.map((c) => c.y + c.height);
    const minX = Math.min(...xs);
    const minY = Math.min(...ys);
    const maxX = Math.max(...maxXs);
    const maxY = Math.max(...maxYs);
    const cw = Math.max(200, maxX - minX + 140);
    const ch = Math.max(200, maxY - minY + 140);
    const nextZoom = Math.max(0.35, Math.min(1.5, Math.min(rect.width / cw, rect.height / ch)));
    setZoom(nextZoom);
    setPan({
      x: (rect.width - (minX + maxX) * nextZoom) / 2,
      y: (rect.height - (minY + maxY) * nextZoom) / 2,
    });
  }, []);

  // Load preset
  const handleLoadPreset = (presetId: string) => {
    const preset = CIRCUIT_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    setSimRunning(false);
    engineRef.current.reset();
    setSimSnapshot(null);
    const cloned = cloneCircuit(preset.data.components, preset.data.connections);
    setComponents(cloned.components);
    setConnections(cloned.connections);
    setCircuitName(preset.title);
    setSimMode(preset.mode);
    setSelectedCompId(null);
    setSelectedConnId(null);
    setUndoStack([]);
    setRedoStack([]);
    setPresetsOpen(false);
    setStatusMsg(`Loaded example: ${preset.title}`);
    window.setTimeout(handleFitView, 30);
  };

  // New empty circuit
  const handleNewCircuit = () => {
    pushHistory(compsRef.current, connsRef.current);
    setSimRunning(false);
    engineRef.current.reset();
    setSimSnapshot(null);
    setComponents([]);
    setConnections([]);
    setSelectedCompId(null);
    setSelectedConnId(null);
    setCircuitName('Untitled Circuit');
    soundFX.delete();
    setStatusMsg('Created new empty circuit');
  };

  // Save JSON (compatible with FluidSim Linux format!)
  const handleSaveJSON = useCallback(() => {
    const payload: CircuitData = {
      name: circuitName,
      mode: simMode,
      components: compsRef.current,
      connections: connsRef.current,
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
  }, [circuitName, simMode]);

  // Open JSON
  const handleOpenFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result)) as CircuitData;
        if (!Array.isArray(parsed.components) || !Array.isArray(parsed.connections)) {
          throw new Error('File must contain components and connections arrays');
        }
        setSimRunning(false);
        engineRef.current.reset();
        setSimSnapshot(null);
        const rebuilt = rebuildConnections(parsed.components, parsed.connections);
        setComponents(parsed.components);
        setConnections(rebuilt);
        setCircuitName(parsed.name || file.name.replace(/\.(json|ct)$/i, ''));
        if (parsed.mode === 'hydraulic' || parsed.mode === 'pneumatic') {
          setSimMode(parsed.mode);
        }
        setSelectedCompId(null);
        setSelectedConnId(null);
        setStatusMsg(`Loaded ${file.name}`);
        window.setTimeout(handleFitView, 30);
      } catch (err) {
        soundFX.error();
        setStatusMsg(`Could not load file: ${err instanceof Error ? err.message : 'Invalid JSON'}`);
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

  // Global keyboard shortcuts (consistent with HelpModal & tooltips!)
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
        handleToggleSim();
        return;
      }
      if (e.key === 'F6') {
        e.preventDefault();
        handleStepSim();
        return;
      }
      if (e.key === 'F7') {
        e.preventDefault();
        handleResetSim();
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
        handleFitView();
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
    handleToggleSim,
    handleStepSim,
    handleResetSim,
    handleUndo,
    handleRedo,
    handleSaveJSON,
    handleFitView,
    handleRotateSelected,
    handleDeleteSelected,
  ]);

  const selectedComp = components.find((c) => c.id === selectedCompId) ?? null;
  const selectedConn = connections.find((c) => c.id === selectedConnId) ?? null;

  return (
    <div className="h-screen w-screen flex flex-col bg-[#14171D] text-slate-100 overflow-hidden">
      {/* Hidden file input for JSON import */}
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

          {/* Examples Dropdown */}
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
            disabled={undoStack.length === 0}
            onClick={handleUndo}
          />
          <ToolbarIconBtn
            icon={Redo2}
            title="Redo (Ctrl+Y)"
            disabled={redoStack.length === 0}
            onClick={handleRedo}
          />

          <div className="h-4 w-px bg-[#2E3542] mx-1.5" />

          <ToolbarIconBtn
            icon={ZoomOut}
            title="Zoom Out"
            onClick={() => setZoom((z) => Math.max(0.25, z / 1.2))}
          />
          <span className="text-[11px] font-mono tabular-nums text-slate-400 w-10 text-center">
            {Math.round(zoom * 100)}%
          </span>
          <ToolbarIconBtn
            icon={ZoomIn}
            title="Zoom In"
            onClick={() => setZoom((z) => Math.min(3.5, z * 1.2))}
          />
          <ToolbarIconBtn icon={Maximize2} title="Fit View (Ctrl+0)" onClick={handleFitView} />

          <div className="h-4 w-px bg-[#2E3542] mx-1.5" />

          {/* Simulation Mode */}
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

          {/* Speed selector (consistent timing formula!) */}
          <select
            aria-label="Simulation speed"
            value={simSpeed}
            onChange={(e) => setSimSpeed(Number(e.target.value))}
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
            onClick={handleToggleSim}
            className={`flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              simRunning
                ? 'bg-amber-600 hover:bg-amber-500 text-white'
                : 'bg-sky-600 hover:bg-sky-500 text-white'
            }`}
          >
            {simRunning ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            {simRunning ? 'Pause' : 'Start'}
          </button>

          <ToolbarIconBtn icon={StepForward} title="Step (F6)" onClick={handleStepSim} />
          <ToolbarIconBtn icon={RotateCcw} title="Reset (F7)" onClick={handleResetSim} />

          <div className="h-4 w-px bg-[#2E3542] mx-0.5" />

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

        <CircuitCanvas
          components={components}
          connections={connections}
          selectedCompId={selectedCompId}
          selectedConnId={selectedConnId}
          activeTool={activeTool}
          activeSymbolId={activeSymbolId}
          simSnapshot={simSnapshot}
          simRunning={simRunning}
          zoom={zoom}
          pan={pan}
          svgRef={svgRef}
          onZoomChange={(nextZoom, nextPan) => {
            setZoom(nextZoom);
            setPan(nextPan);
          }}
          onPanChange={setPan}
          onCursorMove={setCursorPos}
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

        <PropertiesPanel
          component={selectedComp}
          connection={selectedConn}
          simState={selectedComp ? simSnapshot?.componentStates[selectedComp.id] : undefined}
          simRunning={simRunning}
          onUpdateField={handleUpdateField}
          onUpdateProperty={handleUpdateProperty}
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
            X: {cursorPos.x} · Y: {cursorPos.y}
          </span>
          {simSnapshot && (
            <span className={simRunning ? 'text-emerald-400 font-medium' : 'text-slate-400'}>
              t = {simSnapshot.time.toFixed(1)}s
            </span>
          )}

          {/* Clickable Circuit Validation Summary */}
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

        {/* Validation Details Popover */}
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
