import React, { useCallback, useEffect, useRef, useState } from 'react';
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
  Box,
  CircuitBoard,
} from 'lucide-react';
import {
  CircuitComponent,
  CircuitConnection,
  CircuitData,
  DomainMode,
  SimMode,
  ToolId,
} from './types/circuit';
import { CIRCUIT_PRESETS } from './presets/circuits';
import { soundFX } from './utils/sound';
import { rebuildConnections, useHistoryManager } from './hooks/useHistoryManager';
import { useSimulationLifecycle } from './hooks/useSimulationLifecycle';
import { useCircuitValidation } from './hooks/useCircuitValidation';
import { useViewport } from './hooks/useViewport';
import { SymbolLibraryPanel } from './components/SymbolLibraryPanel';
import { CircuitCanvas } from './components/CircuitCanvas';
import { DigitalTwinView } from './components/DigitalTwinView';
import { PropertiesPanel } from './components/PropertiesPanel';
import { HelpModal } from './components/HelpModal';
import { TelemetryGraph } from './components/TelemetryGraph';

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

  const [viewMode, setViewMode] = useState<'2d' | '3d'>('2d');
  const [graphOpen, setGraphOpen] = useState(true);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [helpOpen, setHelpOpen] = useState(false);
  const [presetsOpen, setPresetsOpen] = useState(false);

  const svgRef = useRef<SVGSVGElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const simStepIfActiveRef = useRef<
    (nextComps: CircuitComponent[], nextConns: CircuitConnection[]) => void
  >(() => {});

  // 1. History & circuit editing manager (Undo/Redo + pure geometry/wire/property mutations)
  const history = useHistoryManager({
    initial: {
      components: initialPreset.data.components,
      connections: initialPreset.data.connections,
    },
    onStatus: setStatusMsg,
    onSelectComp: setSelectedCompId,
    onSelectConn: setSelectedConnId,
    onCircuitMutated: (nextComps, nextConns) => simStepIfActiveRef.current(nextComps, nextConns),
  });
  const { components, connections, presentRef } = history;

  // 2. Simulation lifecycle manager (fixed-timestep loop, playback & Recharts telemetry)
  const sim = useSimulationLifecycle({
    components,
    connections,
    simMode,
    onStatus: setStatusMsg,
  });
  simStepIfActiveRef.current = sim.stepIfActive;

  // 3. Circuit diagnostics & JSON schema import validation
  const validation = useCircuitValidation(components, connections, simMode);

  // 4. Canvas viewport (zoom, pan, cursor coordinates & Fit View)
  const viewport = useViewport(svgRef, () => presentRef.current.components);

  useEffect(() => {
    soundFX.enabled = soundEnabled;
  }, [soundEnabled]);

  const handleDeleteComp = useCallback(
    (id: string) => {
      history.deleteComp(id);
      if (selectedCompId === id) setSelectedCompId(null);
    },
    [history, selectedCompId]
  );

  const handleDeleteConn = useCallback(
    (id: string) => {
      history.deleteConn(id);
      if (selectedConnId === id) setSelectedConnId(null);
    },
    [history, selectedConnId]
  );

  const handleDeleteSelected = useCallback(() => {
    if (selectedCompId) handleDeleteComp(selectedCompId);
    else if (selectedConnId) handleDeleteConn(selectedConnId);
  }, [selectedCompId, selectedConnId, handleDeleteComp, handleDeleteConn]);

  const handleRotateSelected = useCallback(() => {
    if (selectedCompId) history.rotateComp(selectedCompId);
  }, [selectedCompId, history]);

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

  const handleNewCircuit = () => {
    sim.resetSim(true);
    history.commit({ components: [], connections: [] });
    setSelectedCompId(null);
    setSelectedConnId(null);
    setCircuitName('Untitled Circuit');
    soundFX.delete();
    setStatusMsg('Created new empty circuit');
  };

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

  const handleOpenFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const parsed = validation.parseValidatedCircuitJson(String(reader.result));
      if (!parsed.ok) {
        soundFX.error();
        setStatusMsg(`Invalid circuit file: ${parsed.error}`);
        return;
      }
      const validated = parsed.data;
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
    };
    reader.readAsText(file);
    e.target.value = '';
  };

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
            <ToolbarBtn icon={FolderOpen} label="Open" onClick={() => fileInputRef.current?.click()} />
            <ToolbarBtn icon={Save} label="Save" onClick={handleSaveJSON} />
            <ToolbarBtn icon={Download} label="SVG" onClick={handleExportSVG} />
          </div>

          <div className="h-4 w-px bg-[#2E3542]" />

          {/* Dedicated 2D Schematic / 3D Digital Twin View Mode Switcher */}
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
              <span>2D Schematic</span>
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
              <span>3D Digital Twin</span>
            </button>
          </div>
        </div>

        <div className="hidden md:flex items-center gap-1">
          <ToolbarIconBtn icon={Undo2} title="Undo (Ctrl+Z)" disabled={!history.canUndo} onClick={history.undo} />
          <ToolbarIconBtn icon={Redo2} title="Redo (Ctrl+Y)" disabled={!history.canRedo} onClick={history.redo} />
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
        />

        <div className="flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden">
          {viewMode === '2d' ? (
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
              onPlaceSymbol={history.placeSymbol}
              onMoveCompLive={history.moveCompLive}
              onCommitMove={history.commitMove}
              onResizeCompLive={history.resizeCompLive}
              onCommitResize={history.commitResize}
              onCreateWire={history.createWire}
              onDeleteComp={handleDeleteComp}
              onDeleteConn={handleDeleteConn}
              onToggleActuation={history.toggleActuation}
            />
          ) : (
            <DigitalTwinView
              components={components}
              connections={connections}
              selectedCompId={selectedCompId}
              simSnapshot={sim.simSnapshot}
              simRunning={sim.simRunning}
              onSelectComp={(id) => {
                setSelectedCompId(id);
                if (id) setSelectedConnId(null);
              }}
              onToggleActuation={history.toggleActuation}
            />
          )}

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
          onUpdateField={history.updateField}
          onUpdateProperty={history.updateProperty}
          onUpdateProperties={history.updateProperties}
          onToggleActuation={history.toggleActuation}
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
        </div>

        {validation.validationOpen && (
          <div className="absolute right-3 bottom-9 w-96 max-h-64 overflow-y-auto bg-[#1B1F26] border border-[#333B4A] rounded-lg shadow-2xl p-3 z-40">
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
                        setSelectedCompId(res.compId);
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
