import React, { useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  Cpu,
  Download,
  FileCode2,
  Layers,
  RefreshCw,
  Sliders,
  Sparkles,
  X,
} from 'lucide-react';
import { CircuitComponent, CircuitConnection } from '../types/circuit';
import {
  MonteCarloConfig,
  SpiceAnalysisMode,
  SpiceSweepConfig,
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
  buildPcbLayoutFromCircuit,
  createDefaultPcbBoardConfig,
  exportGerberBundle,
} from '../engine/ultiboardPcbEngine';
import {
  buildMonteCarloCsv,
  buildSpiceSweepCsv,
  downloadTextArtifact,
  exportDomSvgElement,
} from '../utils/graphExport';
import { InverterSimConfig, InverterSimResult } from '../engine/inverterTypes';
import {
  createDefaultInverterSimConfig,
  runInverterSimulation,
} from '../engine/spwmInverterSolver';

export type SpicePcbWorkbenchTab = 'spice' | 'montecarlo' | 'pcb' | 'inverter';

export interface SpicePcbWorkbenchModalProps {
  open: boolean;
  initialTab?: SpicePcbWorkbenchTab;
  circuitName: string;
  components: CircuitComponent[];
  connections: CircuitConnection[];
  onClose: () => void;
  onStatus?: (msg: string) => void;
}

function downloadTextFile(content: string, filename: string, mime = 'text/plain;charset=utf-8') {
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

function formatFreqLabel(hz: number): string {
  if (hz >= 1e6) return `${(hz / 1e6).toFixed(1)}M`;
  if (hz >= 1e3) return `${(hz / 1e3).toFixed(1)}k`;
  return `${Math.round(hz)}`;
}

export const SpicePcbWorkbenchModal: React.FC<SpicePcbWorkbenchModalProps> = ({
  open,
  initialTab = 'spice',
  circuitName,
  components,
  connections,
  onClose,
  onStatus,
}) => {
  const [activeTab, setActiveTab] = useState<SpicePcbWorkbenchTab>(initialTab);

  // 1. SPICE Parameter Sweep state
  const [spiceConfig, setSpiceConfig] = useState<SpiceSweepConfig>(() =>
    createDefaultSpiceSweepConfig()
  );
  const [showSpiceNetlist, setShowSpiceNetlist] = useState<boolean>(false);
  const [secondaryMetricView, setSecondaryMetricView] = useState<'phase_or_ic' | 's11_rf'>(
    'phase_or_ic'
  );

  // 2. Monte Carlo state
  const [mcConfig, setMcConfig] = useState<MonteCarloConfig>(() =>
    createDefaultMonteCarloConfig()
  );

  // 3. Ultiboard PCB & Gerber state
  const cleanBoardName = useMemo(
    () => (circuitName || 'RoboSim_PCB').replace(/[^A-Za-z0-9_-]/g, '_'),
    [circuitName]
  );
  const [pcbConfig, setPcbConfig] = useState<PcbBoardConfig>(() =>
    createDefaultPcbBoardConfig(cleanBoardName)
  );
  const [showTopCopper, setShowTopCopper] = useState(true);
  const [showBottomCopper, setShowBottomCopper] = useState(true);
  const [showSilkscreen, setShowSilkscreen] = useState(true);
  const [showVias, setShowVias] = useState(true);
  const [selectedGerberIdx, setSelectedGerberIdx] = useState(0);

  const spiceSvgRef = React.useRef<SVGSVGElement | null>(null);
  const mcEnvelopeSvgRef = React.useRef<SVGSVGElement | null>(null);
  const mcHistSvgRef = React.useRef<SVGSVGElement | null>(null);
  const pcbSvgRef = React.useRef<SVGSVGElement | null>(null);
  const invSteadySvgRef = React.useRef<SVGSVGElement | null>(null);
  const invGateSvgRef = React.useRef<SVGSVGElement | null>(null);

  // 4. SPWM H-Bridge Inverter (2 MHz RK4 + Dead-Time + LC Filter) state
  const [invConfig, setInvConfig] = useState<InverterSimConfig>(() =>
    createDefaultInverterSimConfig()
  );

  // Sync initialTab when prop changes
  React.useEffect(() => {
    if (open && initialTab) {
      setActiveTab(initialTab);
    }
  }, [open, initialTab]);

  const spiceResult = useMemo(
    () => runSpiceParameterSweep(components, connections, spiceConfig),
    [components, connections, spiceConfig]
  );

  const mcResult = useMemo(
    () => runMonteCarloAnalysis(components, connections, mcConfig),
    [components, connections, mcConfig]
  );

  const pcbLayout = useMemo(
    () =>
      buildPcbLayoutFromCircuit(components, connections, {
        ...pcbConfig,
        boardName: cleanBoardName,
      }),
    [components, connections, pcbConfig, cleanBoardName]
  );

  const gerberFiles = useMemo<GerberFileArtifact[]>(
    () => exportGerberBundle(pcbLayout),
    [pcbLayout]
  );

  const invResult = useMemo<InverterSimResult | null>(() => {
    if (!open || activeTab !== 'inverter') return null;
    return runInverterSimulation(invConfig);
  }, [open, activeTab, invConfig]);

  if (!open) return null;

  const activeGerber = gerberFiles[selectedGerberIdx] ?? gerberFiles[0];

  return (
    <div
      data-testid="spice-pcb-workbench-modal"
      className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5"
      onClick={onClose}
    >
      <div
        className="w-full max-w-6xl h-[90vh] bg-[var(--fs-surface)] border border-[var(--fs-border-strong)] rounded-xl shadow-2xl flex flex-col overflow-hidden text-[var(--fs-text-1)]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Modal Header */}
        <div className="px-4 py-3 bg-[var(--fs-surface-alt)] border-b border-[var(--fs-border)] flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-[var(--fs-accent-soft)] border border-[var(--fs-accent-border)] flex items-center justify-center text-[var(--fs-accent-text)]">
              <Sparkles className="w-4 h-4" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-bold tracking-tight text-[var(--fs-text-1)]">
                  EDA Analog/RF SPICE, Monte Carlo &amp; Ultiboard Gerber PCB Suite
                </h2>
                <span className="px-2 py-0.5 rounded text-[10px] font-mono font-semibold bg-[var(--fs-ok-soft)] text-[var(--fs-ok-text)] border border-[var(--fs-ok-border)]">
                  Beyond NI Multisim
                </span>
              </div>
              <p className="text-[11px] text-[var(--fs-text-3)]">
                Active Schematic: <strong className="text-[var(--fs-text-2)]">{circuitName}</strong> ·{' '}
                {spiceResult.extracted.stageTopologySummary}
              </p>
            </div>
          </div>

          {/* Primary 3-Capability Tab Switcher */}
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              data-testid="workbench-tab-spice"
              onClick={() => setActiveTab('spice')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold border transition-colors cursor-pointer ${
                activeTab === 'spice'
                  ? 'bg-[var(--fs-accent)] text-white border-[var(--fs-accent)]'
                  : 'bg-[var(--fs-elevated)] text-[var(--fs-text-2)] border-[var(--fs-border)] hover:text-[var(--fs-text-1)]'
              }`}
            >
              <Activity className="w-3.5 h-3.5" />
              <span>1. Analog/RF SPICE Sweeps</span>
            </button>

            <button
              type="button"
              data-testid="workbench-tab-montecarlo"
              onClick={() => setActiveTab('montecarlo')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold border transition-colors cursor-pointer ${
                activeTab === 'montecarlo'
                  ? 'bg-[var(--fs-accent)] text-white border-[var(--fs-accent)]'
                  : 'bg-[var(--fs-elevated)] text-[var(--fs-text-2)] border-[var(--fs-border)] hover:text-[var(--fs-text-1)]'
              }`}
            >
              <BarChart3 className="w-3.5 h-3.5" />
              <span>2. Monte Carlo Yield</span>
            </button>

            <button
              type="button"
              data-testid="workbench-tab-pcb"
              onClick={() => setActiveTab('pcb')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold border transition-colors cursor-pointer ${
                activeTab === 'pcb'
                  ? 'bg-[var(--fs-accent)] text-white border-[var(--fs-accent)]'
                  : 'bg-[var(--fs-elevated)] text-[var(--fs-text-2)] border-[var(--fs-border)] hover:text-[var(--fs-text-1)]'
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              <span>3. Ultiboard PCB &amp; Gerber</span>
            </button>

            <button
              type="button"
              data-testid="workbench-tab-inverter"
              onClick={() => setActiveTab('inverter')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold border transition-colors cursor-pointer ${
                activeTab === 'inverter'
                  ? 'bg-[var(--fs-accent)] text-white border-[var(--fs-accent)]'
                  : 'bg-[var(--fs-elevated)] text-[var(--fs-text-2)] border-[var(--fs-border)] hover:text-[var(--fs-text-1)]'
              }`}
            >
              <Sliders className="w-3.5 h-3.5" />
              <span>4. 2 MHz SPWM Inverter (RK4)</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close SPICE and PCB Workbench"
              className="ml-1 p-1.5 rounded-md text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated)] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* ===================================================================== */}
        {/* TAB 1: TRANSISTOR-LEVEL ANALOG & RF SPICE PARAMETER SWEEPS           */}
        {/* ===================================================================== */}
        {activeTab === 'spice' && (
          <div
            data-testid="workbench-panel-spice"
            className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden"
          >
            {/* Left Configuration Sidebar */}
            <div className="w-full lg:w-72 shrink-0 border-b lg:border-b-0 lg:border-r border-[var(--fs-border)] bg-[var(--fs-surface-alt)] p-3.5 overflow-y-auto space-y-3 text-xs">
              <div>
                <div className="text-[11px] font-bold uppercase tracking-wider text-[var(--fs-text-3)] mb-1.5">
                  SPICE Analysis Domain
                </div>
                <div className="grid grid-cols-1 gap-1.5">
                  {(
                    [
                      {
                        id: 'ac_rf',
                        title: 'AC Small-Signal & RF S-Params',
                        desc: 'Hybrid-π Bode Gain, Phase, S11, S21 & VSWR',
                      },
                      {
                        id: 'dc_transfer',
                        title: 'DC Parameter & Temp Sweep',
                        desc: 'Non-linear V_OUT(V_IN) & I_C operating point',
                      },
                      {
                        id: 'transistor_iv',
                        title: 'Transistor I_C–V_CE Curve Tracer',
                        desc: 'Ebers-Moll / MOSFET family curves + Early effect',
                      },
                    ] as ReadonlyArray<{ id: SpiceAnalysisMode; title: string; desc: string }>
                  ).map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setSpiceConfig((prev) => ({ ...prev, mode: m.id }))}
                      className={`text-left p-2 rounded-lg border transition-colors cursor-pointer ${
                        spiceConfig.mode === m.id
                          ? 'bg-[var(--fs-accent-soft)] border-[var(--fs-accent-border)] text-[var(--fs-accent-text)]'
                          : 'bg-[var(--fs-surface)] border-[var(--fs-border)] text-[var(--fs-text-2)] hover:text-[var(--fs-text-1)]'
                      }`}
                    >
                      <div className="font-semibold text-xs">{m.title}</div>
                      <div className="text-[10.5px] opacity-80">{m.desc}</div>
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-2 pt-2 border-t border-[var(--fs-border)]">
                <div className="text-[11px] font-bold uppercase tracking-wider text-[var(--fs-text-3)]">
                  Swept Parameter Family
                </div>

                <label className="block space-y-1">
                  <span className="text-[11px] text-[var(--fs-text-2)]">Target Device Parameter</span>
                  <select
                    aria-label="Swept Parameter"
                    value={spiceConfig.sweptParameter}
                    onChange={(e) =>
                      setSpiceConfig((prev) => ({
                        ...prev,
                        sweptParameter: e.target.value as SpiceSweptParameterId,
                      }))
                    }
                    className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded-md px-2.5 py-1.5 text-xs text-[var(--fs-text-1)]"
                  >
                    {(
                      [
                        'resistance_ohm',
                        'capacitance_uf',
                        'inductance_mh',
                        'bjt_beta',
                        'mosfet_vth',
                        'supply_v',
                        'temp_c',
                      ] as const
                    ).map((pid) => {
                      const meta = getSweptParameterMetadata(pid);
                      return (
                        <option key={pid} value={pid}>
                          {meta.label} ({meta.unit})
                        </option>
                      );
                    })}
                  </select>
                </label>

                <div className="grid grid-cols-2 gap-2">
                  <label className="block space-y-1">
                    <span className="text-[11px] text-[var(--fs-text-2)]">Sweep Traces</span>
                    <select
                      aria-label="Sweep Trace Count"
                      value={spiceConfig.sweepStepCount}
                      onChange={(e) =>
                        setSpiceConfig((prev) => ({
                          ...prev,
                          sweepStepCount: Number(e.target.value),
                        }))
                      }
                      className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded-md px-2 py-1 text-xs font-mono text-[var(--fs-text-1)]"
                    >
                      {[3, 4, 5, 6].map((n) => (
                        <option key={n} value={n}>
                          {n} steps
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="block space-y-1">
                    <span className="text-[11px] text-[var(--fs-text-2)]">Temp T_A (°C)</span>
                    <input
                      type="number"
                      value={spiceConfig.ambientTempC}
                      onChange={(e) =>
                        setSpiceConfig((prev) => ({
                          ...prev,
                          ambientTempC: Number(e.target.value) || 27,
                        }))
                      }
                      className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded-md px-2 py-1 text-xs font-mono text-[var(--fs-text-1)]"
                    />
                  </label>
                </div>

                {spiceConfig.mode === 'ac_rf' && (
                  <div className="grid grid-cols-2 gap-2">
                    <label className="block space-y-1">
                      <span className="text-[11px] text-[var(--fs-text-2)]">Stop Freq</span>
                      <select
                        value={spiceConfig.stopFreqHz}
                        onChange={(e) =>
                          setSpiceConfig((prev) => ({
                            ...prev,
                            stopFreqHz: Number(e.target.value),
                          }))
                        }
                        className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded-md px-2 py-1 text-xs font-mono text-[var(--fs-text-1)]"
                      >
                        <option value={100_000}>100 kHz</option>
                        <option value={1_000_000}>1 MHz</option>
                        <option value={10_000_000}>10 MHz</option>
                        <option value={100_000_000}>100 MHz (RF)</option>
                      </select>
                    </label>

                    <label className="block space-y-1">
                      <span className="text-[11px] text-[var(--fs-text-2)]">RF Port Z0</span>
                      <select
                        value={spiceConfig.z0Ohm}
                        onChange={(e) =>
                          setSpiceConfig((prev) => ({
                            ...prev,
                            z0Ohm: Number(e.target.value),
                          }))
                        }
                        className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded-md px-2 py-1 text-xs font-mono text-[var(--fs-text-1)]"
                      >
                        <option value={50}>50 Ω (RF)</option>
                        <option value={75}>75 Ω (Video)</option>
                        <option value={600}>600 Ω (Audio)</option>
                      </select>
                    </label>
                  </div>
                )}
              </div>

              {/* Extracted Circuit Device Parameters */}
              <div className="pt-2 border-t border-[var(--fs-border)] space-y-1.5">
                <div className="text-[11px] font-bold uppercase tracking-wider text-[var(--fs-text-3)]">
                  Extracted Spice Parameters
                </div>
                <div className="rounded-lg border border-[var(--fs-border)] bg-[var(--fs-surface)] p-2.5 font-mono text-[11px] space-y-1">
                  <div className="flex justify-between">
                    <span className="text-[var(--fs-text-3)]">Supply V_CC:</span>
                    <span className="font-semibold">{spiceResult.extracted.supplyVoltageV} V</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[var(--fs-text-3)]">Nominal R / C:</span>
                    <span className="font-semibold">
                      {spiceResult.extracted.baseResistanceOhm} Ω / {spiceResult.extracted.baseCapacitanceUf} µF
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[var(--fs-text-3)]">Nominal L / β_F:</span>
                    <span className="font-semibold">
                      {spiceResult.extracted.baseInductanceMh} mH / {spiceResult.extracted.bjtBeta}
                    </span>
                  </div>
                </div>
              </div>

              <div className="pt-2 border-t border-[var(--fs-border)] flex flex-col gap-1.5">
                <button
                  type="button"
                  onClick={() => setShowSpiceNetlist((v) => !v)}
                  className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-md border border-[var(--fs-border-strong)] bg-[var(--fs-surface)] hover:bg-[var(--fs-elevated)] text-xs font-semibold cursor-pointer"
                >
                  <FileCode2 className="w-3.5 h-3.5 text-[var(--fs-accent-text)]" />
                  <span>{showSpiceNetlist ? 'Hide SPICE3f5 Netlist' : 'Inspect SPICE3f5 Netlist (.cir)'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    downloadTextFile(spiceResult.netlistCir, `${cleanBoardName}.cir`);
                    onStatus?.(`Exported SPICE3f5 netlist ${cleanBoardName}.cir`);
                  }}
                  className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-md bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Download SPICE Deck (.cir)</span>
                </button>
              </div>
            </div>

            {/* Right Plot & Telemetry Area */}
            <div className="flex-1 min-w-0 min-h-0 flex flex-col p-4 gap-3 overflow-y-auto">
              {/* Plot Header & Trace Legend */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-xs font-bold text-[var(--fs-text-1)]">
                    {spiceResult.primaryYLabel} ({spiceResult.primaryYUnit}) vs. {spiceResult.xAxisLabel} (
                    {spiceResult.xAxisUnit})
                  </h3>
                  <div className="flex flex-wrap items-center gap-3 mt-1">
                    {spiceResult.traces.map((tr) => (
                      <span
                        key={tr.id}
                        className="inline-flex items-center gap-1.5 text-[11px] font-mono text-[var(--fs-text-2)]"
                      >
                        <span
                          className="w-3 h-1 rounded-full shrink-0"
                          style={{ backgroundColor: tr.color }}
                        />
                        <span>{tr.label}</span>
                      </span>
                    ))}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {spiceConfig.mode === 'ac_rf' && (
                    <div className="flex items-center gap-1 bg-[var(--fs-surface-alt)] border border-[var(--fs-border)] rounded-md p-0.5 text-[11px]">
                      <button
                        type="button"
                        onClick={() => setSecondaryMetricView('phase_or_ic')}
                        className={`px-2 py-1 rounded cursor-pointer ${
                          secondaryMetricView === 'phase_or_ic'
                            ? 'bg-[var(--fs-accent)] text-white font-semibold'
                            : 'text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)]'
                        }`}
                      >
                        Bode Phase (°)
                      </button>
                      <button
                        type="button"
                        onClick={() => setSecondaryMetricView('s11_rf')}
                        className={`px-2 py-1 rounded cursor-pointer ${
                          secondaryMetricView === 's11_rf'
                            ? 'bg-[var(--fs-accent)] text-white font-semibold'
                            : 'text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)]'
                        }`}
                      >
                        RF Return Loss S11 (dB)
                      </button>
                    </div>
                  )}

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
                        onStatus?.(`Exported SPICE sweep graph SVG`);
                      }
                    }}
                    title="Export SPICE sweep graph as vector SVG"
                    className="inline-flex items-center gap-1 px-2 py-1 rounded border border-[var(--fs-border-strong)] bg-[var(--fs-elevated)] hover:bg-[var(--fs-elevated-hover)] text-[11px] font-semibold cursor-pointer"
                  >
                    <Download className="w-3 h-3 text-sky-400" />
                    <span>SVG</span>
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
                        onStatus?.(`Exported SPICE sweep graph PNG`);
                      }
                    }}
                    title="Export SPICE sweep graph as high-DPI PNG"
                    className="inline-flex items-center gap-1 px-2 py-1 rounded border border-[var(--fs-border-strong)] bg-[var(--fs-elevated)] hover:bg-[var(--fs-elevated-hover)] text-[11px] font-semibold cursor-pointer"
                  >
                    <Download className="w-3 h-3 text-emerald-400" />
                    <span>PNG</span>
                  </button>

                  <button
                    type="button"
                    data-testid="spice-export-csv-btn"
                    onClick={() => {
                      const csv = buildSpiceSweepCsv(spiceResult);
                      downloadTextArtifact(
                        csv,
                        `${cleanBoardName}_spice_${spiceConfig.mode}.csv`,
                        'text/csv;charset=utf-8'
                      );
                      onStatus?.(`Exported SPICE sweep telemetry CSV`);
                    }}
                    title="Export SPICE family traces to CSV"
                    className="inline-flex items-center gap-1 px-2 py-1 rounded border border-[var(--fs-border-strong)] bg-[var(--fs-elevated)] hover:bg-[var(--fs-elevated-hover)] text-[11px] font-semibold cursor-pointer"
                  >
                    <Download className="w-3 h-3 text-amber-400" />
                    <span>CSV</span>
                  </button>
                </div>
              </div>

              {/* SVG Multi-Trace Parameter Sweep Graph */}
              <SpiceSweepSvgGraph
                svgRef={spiceSvgRef}
                result={spiceResult}
                showRfS11={spiceConfig.mode === 'ac_rf' && secondaryMetricView === 's11_rf'}
              />

              {/* Trace Metrics Table */}
              <div className="rounded-lg border border-[var(--fs-border)] bg-[var(--fs-surface)] overflow-x-auto">
                <table className="w-full text-left border-collapse font-mono text-[11px]">
                  <thead className="bg-[var(--fs-surface-alt)] border-b border-[var(--fs-border)] text-[10px] uppercase text-[var(--fs-text-3)]">
                    <tr>
                      <th className="py-1.5 px-3">Sweep Trace</th>
                      <th className="py-1.5 px-2 text-right">
                        {spiceConfig.mode === 'ac_rf' ? 'Peak Gain' : 'Mid Value'}
                      </th>
                      <th className="py-1.5 px-2 text-right">
                        {spiceConfig.mode === 'ac_rf' ? '-3dB Bandwidth' : 'Current / Power'}
                      </th>
                      <th className="py-1.5 px-2 text-right">
                        {spiceConfig.mode === 'ac_rf' ? 'Center f_0' : 'Phase / Slope'}
                      </th>
                      <th className="py-1.5 px-3 text-right">RF Min S11</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--fs-border)]">
                    {spiceResult.traces.map((tr) => (
                      <tr key={tr.id} className="hover:bg-[var(--fs-elevated)]">
                        <td className="py-1.5 px-3 font-semibold flex items-center gap-2">
                          <span
                            className="w-2.5 h-2.5 rounded-full shrink-0"
                            style={{ backgroundColor: tr.color }}
                          />
                          <span>{tr.label}</span>
                        </td>
                        <td className="py-1.5 px-2 text-right tabular-nums">
                          {tr.metrics.peakGainDb} {spiceResult.primaryYUnit}
                        </td>
                        <td className="py-1.5 px-2 text-right tabular-nums">
                          {spiceConfig.mode === 'ac_rf'
                            ? `${formatFreqLabel(tr.metrics.bandwidth3dBHz)}Hz`
                            : `${tr.metrics.collectorCurrentMa} ${spiceResult.secondaryYUnit}`}
                        </td>
                        <td className="py-1.5 px-2 text-right tabular-nums">
                          {spiceConfig.mode === 'ac_rf'
                            ? `${formatFreqLabel(tr.metrics.resonantFreqHz)}Hz (${tr.metrics.phaseMarginDeg}° PM)`
                            : `${tr.metrics.dcOperatingV} ${spiceResult.primaryYUnit}`}
                        </td>
                        <td className="py-1.5 px-3 text-right tabular-nums text-[var(--fs-ok-text)] font-semibold">
                          {tr.metrics.minS11Db} dB
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {showSpiceNetlist && (
                <div className="rounded-lg border border-[var(--fs-border-strong)] bg-[#080d16] p-3 font-mono text-[11px] text-cyan-200 overflow-x-auto max-h-48">
                  <pre>{spiceResult.netlistCir}</pre>
                </div>
              )}
            </div>
          </div>
        )}

        {/* ===================================================================== */}
        {/* TAB 2: MONTE CARLO STATISTICAL TOLERANCE & YIELD ANALYSIS             */}
        {/* ===================================================================== */}
        {activeTab === 'montecarlo' && (
          <div
            data-testid="workbench-panel-montecarlo"
            className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden"
          >
            {/* Left Controls */}
            <div className="w-full lg:w-72 shrink-0 border-b lg:border-b-0 lg:border-r border-[var(--fs-border)] bg-[var(--fs-surface-alt)] p-3.5 overflow-y-auto space-y-3 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--fs-text-3)]">
                  Monte Carlo Setup
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setMcConfig((prev) => ({ ...prev, seed: (prev.seed + 7919) % 99999999 }))
                  }
                  className="inline-flex items-center gap-1 px-2 py-1 rounded border border-[var(--fs-border-strong)] bg-[var(--fs-surface)] hover:bg-[var(--fs-elevated)] text-[11px] font-semibold cursor-pointer"
                >
                  <RefreshCw className="w-3 h-3 text-[var(--fs-accent-text)]" />
                  <span>Re-Sample</span>
                </button>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <label className="block space-y-1">
                  <span className="text-[11px] text-[var(--fs-text-2)]">Trial Count (N)</span>
                  <select
                    aria-label="Monte Carlo Trial Count"
                    value={mcConfig.runs}
                    onChange={(e) =>
                      setMcConfig((prev) => ({ ...prev, runs: Number(e.target.value) }))
                    }
                    className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded-md px-2 py-1 text-xs font-mono"
                  >
                    <option value={30}>30 runs</option>
                    <option value={60}>60 runs</option>
                    <option value={100}>100 runs</option>
                    <option value={200}>200 runs</option>
                  </select>
                </label>

                <label className="block space-y-1">
                  <span className="text-[11px] text-[var(--fs-text-2)]">Distribution</span>
                  <select
                    aria-label="Monte Carlo Distribution"
                    value={mcConfig.distribution}
                    onChange={(e) =>
                      setMcConfig((prev) => ({
                        ...prev,
                        distribution: e.target.value as 'gaussian' | 'uniform',
                      }))
                    }
                    className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded-md px-2 py-1 text-xs"
                  >
                    <option value="gaussian">3σ Gaussian</option>
                    <option value="uniform">Uniform Flat</option>
                  </select>
                </label>
              </div>

              <label className="block space-y-1">
                <span className="text-[11px] text-[var(--fs-text-2)]">Evaluated Response</span>
                <select
                  value={mcConfig.analysisMode}
                  onChange={(e) =>
                    setMcConfig((prev) => ({
                      ...prev,
                      analysisMode: e.target.value as 'ac_rf' | 'dc_transfer',
                    }))
                  }
                  className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded-md px-2 py-1.5 text-xs"
                >
                  <option value="ac_rf">AC/RF -3 dB Cutoff Bandwidth (kHz)</option>
                  <option value="dc_transfer">DC Operating Point V_OUT (V)</option>
                </select>
              </label>

              {/* Component Tolerance Sliders */}
              <div className="pt-2 border-t border-[var(--fs-border)] space-y-2.5">
                <div className="text-[11px] font-bold uppercase tracking-wider text-[var(--fs-text-3)]">
                  Part Tolerances (±%)
                </div>

                {(
                  [
                    { key: 'resistorTolPct', label: 'Resistors (R)', max: 20 },
                    { key: 'capacitorTolPct', label: 'Capacitors (C)', max: 30 },
                    { key: 'inductorTolPct', label: 'Inductors (L)', max: 25 },
                    { key: 'transistorTolPct', label: 'Transistor β / V_th', max: 35 },
                    { key: 'specLimitPct', label: 'Pass/Fail Spec Window', max: 30 },
                  ] as const
                ).map((item) => (
                  <label key={item.key} className="block space-y-0.5">
                    <div className="flex justify-between text-[11px] font-mono">
                      <span className="text-[var(--fs-text-2)]">{item.label}</span>
                      <span className="font-semibold text-[var(--fs-text-1)]">
                        ±{mcConfig[item.key]}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={1}
                      max={item.max}
                      step={1}
                      value={mcConfig[item.key]}
                      onChange={(e) =>
                        setMcConfig((prev) => ({
                          ...prev,
                          [item.key]: Number(e.target.value),
                        }))
                      }
                      className="w-full accent-sky-600"
                    />
                  </label>
                ))}
              </div>

              {/* Sensitivity Ranking */}
              <div className="pt-2 border-t border-[var(--fs-border)] space-y-1.5">
                <div className="text-[11px] font-bold uppercase tracking-wider text-[var(--fs-text-3)]">
                  Variance Sensitivity Ranking
                </div>
                <div className="space-y-1.5">
                  {mcResult.sensitivities.map((s) => (
                    <div
                      key={s.parameterLabel}
                      className="rounded border border-[var(--fs-border)] bg-[var(--fs-surface)] p-2 space-y-1"
                    >
                      <div className="flex justify-between text-[11px]">
                        <span className="font-semibold">{s.componentName}</span>
                        <span className="font-mono font-bold text-[var(--fs-accent-text)]">
                          {s.correlationPct}%
                        </span>
                      </div>
                      <div className="w-full h-1.5 rounded-full bg-[var(--fs-input)] overflow-hidden">
                        <div
                          className="h-full bg-[var(--fs-accent)]"
                          style={{ width: `${Math.min(100, s.correlationPct)}%` }}
                        />
                      </div>
                      <div className="text-[10px] text-[var(--fs-text-3)] font-mono">
                        {s.parameterLabel} · {s.nominalValueLabel} (±{s.tolerancePct}%)
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* Right Statistical Dashboard */}
            <div className="flex-1 min-w-0 min-h-0 flex flex-col p-4 gap-3 overflow-y-auto">
              {/* Top Six-Sigma KPI Cards */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <div className="rounded-lg border border-[var(--fs-border)] bg-[var(--fs-surface-alt)] p-3">
                  <div className="text-[10.5px] text-[var(--fs-text-3)]">Manufacturing Yield</div>
                  <div
                    className={`text-lg font-bold font-mono tabular-nums ${
                      mcResult.yieldPct >= 90
                        ? 'text-[var(--fs-ok-text)]'
                        : mcResult.yieldPct >= 70
                          ? 'text-[var(--fs-warn-text)]'
                          : 'text-[var(--fs-err-text)]'
                    }`}
                  >
                    {mcResult.yieldPct}%
                  </div>
                  <div className="text-[10px] font-mono text-[var(--fs-text-3)]">
                    {mcResult.passCount} Pass / {mcResult.failCount} Fail (N={mcResult.config.runs})
                  </div>
                </div>

                <div className="rounded-lg border border-[var(--fs-border)] bg-[var(--fs-surface-alt)] p-3">
                  <div className="text-[10.5px] text-[var(--fs-text-3)]">Mean μ ± Std Dev σ</div>
                  <div className="text-sm font-bold font-mono tabular-nums text-[var(--fs-text-1)] mt-0.5">
                    {mcResult.meanMetric} ± {mcResult.stdDevMetric} {mcResult.metricUnit}
                  </div>
                  <div className="text-[10px] font-mono text-[var(--fs-text-3)]">
                    Nominal: {mcResult.nominalMetric} {mcResult.metricUnit}
                  </div>
                </div>

                <div className="rounded-lg border border-[var(--fs-border)] bg-[var(--fs-surface-alt)] p-3">
                  <div className="text-[10.5px] text-[var(--fs-text-3)]">3σ Spread Window</div>
                  <div className="text-sm font-bold font-mono tabular-nums text-[var(--fs-accent-text)] mt-0.5">
                    [{mcResult.threeSigmaLow}, {mcResult.threeSigmaHigh}]
                  </div>
                  <div className="text-[10px] font-mono text-[var(--fs-text-3)]">
                    Min {mcResult.minMetric} · Max {mcResult.maxMetric} {mcResult.metricUnit}
                  </div>
                </div>

                <div className="rounded-lg border border-[var(--fs-border)] bg-[var(--fs-surface-alt)] p-3">
                  <div className="text-[10.5px] text-[var(--fs-text-3)]">Process Capability C_pk</div>
                  <div className="text-lg font-bold font-mono tabular-nums text-[var(--fs-text-1)]">
                    {mcResult.cpk}
                  </div>
                  <div className="text-[10px] font-mono text-[var(--fs-text-3)]">
                    Spec: [{mcResult.lowerSpecLimit}, {mcResult.upperSpecLimit}] {mcResult.metricUnit}
                  </div>
                </div>
              </div>

              {/* Dual Chart Row: Envelope Curve + Statistical Histogram */}
              <div className="grid grid-cols-1 xl:grid-cols-2 gap-3 flex-1 min-h-[260px]">
                <div className="rounded-lg border border-[var(--fs-border)] bg-[var(--fs-surface)] p-3 flex flex-col">
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <div className="text-xs font-bold">
                      Monte Carlo Min / Max / ±1σ Response Envelope ({mcResult.config.runs} Runs)
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        data-testid="mc-export-svg-btn"
                        onClick={() => {
                          if (mcEnvelopeSvgRef.current) {
                            exportDomSvgElement(
                              mcEnvelopeSvgRef.current,
                              `${cleanBoardName}_montecarlo_envelope.svg`,
                              'svg'
                            );
                            onStatus?.(`Exported Monte Carlo envelope SVG`);
                          }
                        }}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-[var(--fs-border-strong)] bg-[var(--fs-elevated)] hover:bg-[var(--fs-elevated-hover)] text-[10.5px] font-semibold cursor-pointer"
                      >
                        <Download className="w-3 h-3 text-sky-400" />
                        <span>SVG</span>
                      </button>
                      <button
                        type="button"
                        data-testid="mc-export-png-btn"
                        onClick={() => {
                          if (mcEnvelopeSvgRef.current) {
                            exportDomSvgElement(
                              mcEnvelopeSvgRef.current,
                              `${cleanBoardName}_montecarlo_envelope.png`,
                              'png'
                            );
                            onStatus?.(`Exported Monte Carlo envelope PNG`);
                          }
                        }}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-[var(--fs-border-strong)] bg-[var(--fs-elevated)] hover:bg-[var(--fs-elevated-hover)] text-[10.5px] font-semibold cursor-pointer"
                      >
                        <Download className="w-3 h-3 text-emerald-400" />
                        <span>PNG</span>
                      </button>
                    </div>
                  </div>
                  <MonteCarloEnvelopeSvg svgRef={mcEnvelopeSvgRef} result={mcResult} />
                </div>

                <div className="rounded-lg border border-[var(--fs-border)] bg-[var(--fs-surface)] p-3 flex flex-col">
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <div className="text-xs font-bold">
                      {mcResult.metricName} Distribution Histogram ({mcResult.metricUnit})
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        data-testid="mc-hist-export-svg-btn"
                        onClick={() => {
                          if (mcHistSvgRef.current) {
                            exportDomSvgElement(
                              mcHistSvgRef.current,
                              `${cleanBoardName}_montecarlo_histogram.svg`,
                              'svg'
                            );
                            onStatus?.(`Exported Monte Carlo histogram SVG`);
                          }
                        }}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-[var(--fs-border-strong)] bg-[var(--fs-elevated)] hover:bg-[var(--fs-elevated-hover)] text-[10.5px] font-semibold cursor-pointer"
                      >
                        <Download className="w-3 h-3 text-sky-400" />
                        <span>SVG</span>
                      </button>
                      <button
                        type="button"
                        data-testid="mc-export-csv-btn"
                        onClick={() => {
                          const csv = buildMonteCarloCsv(mcResult);
                          downloadTextArtifact(
                            csv,
                            `${cleanBoardName}_montecarlo_yield.csv`,
                            'text/csv;charset=utf-8'
                          );
                          onStatus?.(`Exported Monte Carlo statistical trials CSV`);
                        }}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-[var(--fs-border-strong)] bg-[var(--fs-elevated)] hover:bg-[var(--fs-elevated-hover)] text-[10.5px] font-semibold cursor-pointer"
                      >
                        <Download className="w-3 h-3 text-amber-400" />
                        <span>CSV</span>
                      </button>
                    </div>
                  </div>
                  <MonteCarloHistogramSvg svgRef={mcHistSvgRef} result={mcResult} />
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ===================================================================== */}
        {/* TAB 3: ULTIBOARD 2-LAYER PCB LAYOUT & RS-274X GERBER ROUTING          */}
        {/* ===================================================================== */}
        {activeTab === 'pcb' && (
          <div
            data-testid="workbench-panel-pcb"
            className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden"
          >
            {/* Left Ultiboard Router & Layer Controls */}
            <div className="w-full lg:w-72 shrink-0 border-b lg:border-b-0 lg:border-r border-[var(--fs-border)] bg-[var(--fs-surface-alt)] p-3.5 overflow-y-auto space-y-3 text-xs">
              <div>
                <div className="text-[11px] font-bold uppercase tracking-wider text-[var(--fs-text-3)] mb-1.5">
                  Ultiboard Auto-Router &amp; DRC
                </div>

                <div
                  data-testid="pcb-drc-status-card"
                  className={`rounded-lg border p-2.5 space-y-1 ${
                    pcbLayout.drc.passed
                      ? 'border-[var(--fs-ok-border)] bg-[var(--fs-ok-soft)] text-[var(--fs-ok-text)]'
                      : 'border-[var(--fs-warn-border)] bg-[var(--fs-warn-soft)] text-[var(--fs-warn-text)]'
                  }`}
                >
                  <div className="flex items-center justify-between font-bold">
                    <span className="inline-flex items-center gap-1.5">
                      {pcbLayout.drc.passed ? (
                        <CheckCircle2 className="w-4 h-4 shrink-0" />
                      ) : (
                        <AlertTriangle className="w-4 h-4 shrink-0" />
                      )}
                      <span>
                        DRC {pcbLayout.drc.passed ? 'PASSED (0 Errors)' : `${pcbLayout.drc.errorCount} Error(s)`}
                      </span>
                    </span>
                    <span className="font-mono">{pcbLayout.drc.routedCompletionPct}%</span>
                  </div>
                  <div className="text-[10.5px] font-mono opacity-90">
                    Nets: {pcbLayout.drc.routedNetCount}/{pcbLayout.drc.totalNetCount} · Length:{' '}
                    {pcbLayout.drc.totalTraceLengthMm} mm · Vias: {pcbLayout.drc.viaCount}
                  </div>
                </div>
              </div>

              {/* Layer Visibility Stack */}
              <div className="pt-2 border-t border-[var(--fs-border)] space-y-1.5">
                <div className="text-[11px] font-bold uppercase tracking-wider text-[var(--fs-text-3)]">
                  PCB Layer Stackup
                </div>
                <label className="flex items-center justify-between py-1 cursor-pointer">
                  <span className="inline-flex items-center gap-2">
                    <span className="w-3 h-3 rounded-xs bg-red-500 inline-block" />
                    <span>Top Copper (F.Cu · .GTL)</span>
                  </span>
                  <input
                    type="checkbox"
                    checked={showTopCopper}
                    onChange={(e) => setShowTopCopper(e.target.checked)}
                  />
                </label>
                <label className="flex items-center justify-between py-1 cursor-pointer">
                  <span className="inline-flex items-center gap-2">
                    <span className="w-3 h-3 rounded-xs bg-blue-500 inline-block" />
                    <span>Bottom Copper (B.Cu · .GBL)</span>
                  </span>
                  <input
                    type="checkbox"
                    checked={showBottomCopper}
                    onChange={(e) => setShowBottomCopper(e.target.checked)}
                  />
                </label>
                <label className="flex items-center justify-between py-1 cursor-pointer">
                  <span className="inline-flex items-center gap-2">
                    <span className="w-3 h-3 rounded-xs bg-amber-300 inline-block" />
                    <span>Top Silkscreen (F.SilkS · .GTO)</span>
                  </span>
                  <input
                    type="checkbox"
                    checked={showSilkscreen}
                    onChange={(e) => setShowSilkscreen(e.target.checked)}
                  />
                </label>
                <label className="flex items-center justify-between py-1 cursor-pointer">
                  <span className="inline-flex items-center gap-2">
                    <span className="w-3 h-3 rounded-full border-2 border-emerald-400 inline-block" />
                    <span>Plated Vias &amp; Drills (.DRL)</span>
                  </span>
                  <input
                    type="checkbox"
                    checked={showVias}
                    onChange={(e) => setShowVias(e.target.checked)}
                  />
                </label>
              </div>

              {/* Design Rules & Package Technology */}
              <div className="pt-2 border-t border-[var(--fs-border)] space-y-2">
                <div className="text-[11px] font-bold uppercase tracking-wider text-[var(--fs-text-3)]">
                  Routing &amp; Footprint Rules
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <label className="block space-y-1">
                    <span className="text-[11px] text-[var(--fs-text-2)]">Trace Geometry</span>
                    <select
                      value={pcbConfig.routingAngleMode}
                      onChange={(e) =>
                        setPcbConfig((prev) => ({
                          ...prev,
                          routingAngleMode: e.target.value as '45deg' | 'orthogonal',
                        }))
                      }
                      className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1 text-xs"
                    >
                      <option value="45deg">45° Chamfer</option>
                      <option value="orthogonal">90° Manhattan</option>
                    </select>
                  </label>

                  <label className="block space-y-1">
                    <span className="text-[11px] text-[var(--fs-text-2)]">Passives / ICs</span>
                    <select
                      value={pcbConfig.preferSmdPassives ? 'smd' : 'tht'}
                      onChange={(e) =>
                        setPcbConfig((prev) => ({
                          ...prev,
                          preferSmdPassives: e.target.value === 'smd',
                        }))
                      }
                      className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1 text-xs"
                    >
                      <option value="tht">Through-Hole</option>
                      <option value="smd">SMD 0805/SOIC</option>
                    </select>
                  </label>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <label className="block space-y-1">
                    <span className="text-[11px] text-[var(--fs-text-2)]">Board W (mm)</span>
                    <input
                      type="number"
                      min={60}
                      max={250}
                      value={pcbConfig.widthMm}
                      onChange={(e) =>
                        setPcbConfig((prev) => ({
                          ...prev,
                          widthMm: Math.max(60, Number(e.target.value) || 120),
                        }))
                      }
                      className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1 font-mono text-xs"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-[11px] text-[var(--fs-text-2)]">Board H (mm)</span>
                    <input
                      type="number"
                      min={45}
                      max={200}
                      value={pcbConfig.heightMm}
                      onChange={(e) =>
                        setPcbConfig((prev) => ({
                          ...prev,
                          heightMm: Math.max(45, Number(e.target.value) || 85),
                        }))
                      }
                      className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1 font-mono text-xs"
                    />
                  </label>
                </div>
              </div>

              {/* Gerber Fabrication Files List */}
              <div className="pt-2 border-t border-[var(--fs-border)] space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--fs-text-3)]">
                    RS-274X Gerber &amp; Drill Files
                  </span>
                  <span className="text-[10px] font-mono text-[var(--fs-text-3)]">
                    {gerberFiles.length} files
                  </span>
                </div>

                <div className="space-y-1">
                  {gerberFiles.map((gf, idx) => (
                    <div
                      key={gf.filename}
                      onClick={() => setSelectedGerberIdx(idx)}
                      className={`px-2.5 py-1.5 rounded border flex items-center justify-between gap-2 cursor-pointer ${
                        selectedGerberIdx === idx
                          ? 'border-[var(--fs-accent-border)] bg-[var(--fs-accent-soft)] text-[var(--fs-accent-text)] font-semibold'
                          : 'border-[var(--fs-border)] bg-[var(--fs-surface)] text-[var(--fs-text-2)] hover:text-[var(--fs-text-1)]'
                      }`}
                    >
                      <div className="min-w-0 truncate">
                        <div className="font-mono text-[11px] truncate">{gf.filename}</div>
                        <div className="text-[10px] opacity-75">
                          {gf.layerLabel} · {gf.format}
                        </div>
                      </div>
                      <button
                        type="button"
                        title={`Download ${gf.filename}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          downloadTextFile(gf.content, gf.filename);
                          onStatus?.(`Downloaded ${gf.filename}`);
                        }}
                        className="p-1 rounded hover:bg-[var(--fs-elevated)] shrink-0 cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>

                <button
                  type="button"
                  data-testid="download-all-gerbers-btn"
                  onClick={() => {
                    const combined = gerberFiles
                      .map(
                        (g) =>
                          `/* ==========================================================\n * FILE: ${g.filename} (${g.layerLabel} · ${g.format})\n * ========================================================== */\n${g.content}\n`
                      )
                      .join('\n');
                    downloadTextFile(combined, `${cleanBoardName}_Gerber_CAM_Bundle.gbr`);
                    onStatus?.(`Exported complete RS-274X Gerber & Excellon CAM bundle`);
                  }}
                  className="w-full mt-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-md bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Export Complete Gerber CAM Bundle</span>
                </button>
              </div>
            </div>

            {/* Right Interactive 2D Ultiboard PCB Viewer & RS-274X Inspector */}
            <div className="flex-1 min-w-0 min-h-0 flex flex-col p-4 gap-3 overflow-y-auto">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs">
                  <Cpu className="w-4 h-4 text-[var(--fs-accent-text)]" />
                  <span className="font-bold">
                    Ultiboard 2-Layer FR-4 Layout ({pcbLayout.config.widthMm} ×{' '}
                    {pcbLayout.config.heightMm} mm · {pcbLayout.footprints.length} Footprints ·{' '}
                    {pcbLayout.traces.length} Routed Segments)
                  </span>
                </div>
                <div className="flex items-center gap-3 text-[11px] font-mono">
                  <span className="inline-flex items-center gap-1 text-red-400">
                    <span className="w-2.5 h-1 bg-red-500 inline-block" /> Top F.Cu
                  </span>
                  <span className="inline-flex items-center gap-1 text-blue-400">
                    <span className="w-2.5 h-1 bg-blue-500 inline-block" /> Bottom B.Cu
                  </span>
                  <span className="inline-flex items-center gap-1 text-amber-300">
                    <span className="w-2.5 h-1 bg-amber-300 inline-block" /> Silkscreen
                  </span>
                </div>
              </div>

              {/* 2D PCB Artwork Canvas */}
              <div className="flex-1 min-h-[280px] rounded-lg border border-[var(--fs-border-strong)] bg-[#050d09] p-3 flex items-center justify-center overflow-hidden">
                <UltiboardPcbSvgCanvas
                  svgRef={pcbSvgRef}
                  layout={pcbLayout}
                  showTopCopper={showTopCopper}
                  showBottomCopper={showBottomCopper}
                  showSilkscreen={showSilkscreen}
                  showVias={showVias}
                />
              </div>

              {/* Live RS-274X Gerber / Excellon Code Preview */}
              {activeGerber && (
                <div className="rounded-lg border border-[var(--fs-border)] bg-[#080d16] p-3 space-y-1.5 shrink-0">
                  <div className="flex items-center justify-between text-[11px] font-mono text-slate-300">
                    <span>
                      <strong className="text-emerald-400">{activeGerber.filename}</strong> —{' '}
                      {activeGerber.layerLabel} ({activeGerber.format} · {activeGerber.sizeBytes} B)
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        downloadTextFile(activeGerber.content, activeGerber.filename);
                        onStatus?.(`Downloaded ${activeGerber.filename}`);
                      }}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-600/20 border border-emerald-500/40 text-emerald-300 hover:bg-emerald-600/30 cursor-pointer"
                    >
                      <Download className="w-3 h-3" />
                      <span>Download {activeGerber.filename}</span>
                    </button>
                  </div>
                  <pre
                    data-testid="gerber-code-preview"
                    className="max-h-28 overflow-y-auto font-mono text-[10.5px] leading-4 text-slate-300"
                  >
                    {activeGerber.content}
                  </pre>
                </div>
              )}
            </div>
          </div>
        )}

        {/* ===================================================================== */}
        {/* TAB 4: 2 MHz RK4 SPWM H-BRIDGE INVERTER + DEAD-TIME + LC FILTER       */}
        {/* ===================================================================== */}
        {activeTab === 'inverter' && invResult && (
          <div
            data-testid="workbench-panel-inverter"
            className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden"
          >
            {/* Left Parameter & Assignment Preset Controls */}
            <div className="w-full lg:w-76 shrink-0 border-b lg:border-b-0 lg:border-r border-[var(--fs-border)] bg-[var(--fs-surface-alt)] p-3.5 overflow-y-auto space-y-3 text-xs">
              <div>
                <div className="text-[11px] font-bold uppercase tracking-wider text-[var(--fs-text-3)] mb-1.5">
                  Assignment Quick Presets (dt = 0.5 µs)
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
                    <div className="font-semibold">Q1 Ideal Unipolar (td = 0 µs, Load A)</div>
                    <div className="text-[10.5px] text-[var(--fs-text-3)]">
                      ma = 0.8132 · Vo ≈ 230 Vrms · P ≈ 2000 W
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
                    <div className="font-semibold">Q2–Q4 Baseline (td = 2 µs, ma = 0.8132)</div>
                    <div className="text-[10.5px] text-[var(--fs-text-3)]">
                      Shows ~14.4 Vrms dead-time drop (Vo ≈ 215.6 Vrms)
                    </div>
                  </button>
                  <button
                    type="button"
                    data-testid="inverter-preset-q3-unfiltered-rl"
                    onClick={() =>
                      setInvConfig({
                        ...createDefaultInverterSimConfig(),
                        filterEnabled: false,
                        load: { name: 'Load B (Inductive R-L)', rOhm: 20, lHenry: 0.035 },
                      })
                    }
                    className="text-left p-2 rounded-lg border border-[var(--fs-border)] bg-[var(--fs-surface)] hover:bg-[var(--fs-elevated)] cursor-pointer"
                  >
                    <div className="font-semibold">Q3 Unfiltered Load B (R=20Ω, L=35mH)</div>
                    <div className="text-[10.5px] text-[var(--fs-text-3)]">
                      LC filter bypassed · Inductive load current smoothing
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
                    <strong className="text-amber-400">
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
                  <div className="text-[10px] text-[var(--fs-text-3)]">Output V_o,rms</div>
                  <div
                    className={`text-base font-bold font-mono tabular-nums ${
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
                  <div className="text-[10px] text-[var(--fs-text-3)]">Load Current I_o</div>
                  <div className="text-base font-bold font-mono tabular-nums">
                    {invResult.metrics.iLoadRms.toFixed(2)} A_rms
                  </div>
                  <div className="text-[10px] font-mono text-[var(--fs-text-3)]">
                    Peak: {invResult.metrics.iLoadPeak.toFixed(2)} A
                  </div>
                </div>

                <div className="rounded-lg border border-[var(--fs-border)] bg-[var(--fs-surface-alt)] p-2.5">
                  <div className="text-[10px] text-[var(--fs-text-3)]">Active Power P</div>
                  <div className="text-base font-bold font-mono tabular-nums text-[var(--fs-accent-text)]">
                    {invResult.metrics.pActiveW.toFixed(1)} W
                  </div>
                  <div className="text-[10px] font-mono text-[var(--fs-text-3)]">
                    PF = {invResult.metrics.powerFactor.toFixed(3)}
                  </div>
                </div>

                <div className="rounded-lg border border-[var(--fs-border)] bg-[var(--fs-surface-alt)] p-2.5">
                  <div className="text-[10px] text-[var(--fs-text-3)]">3rd Harmonic V_3/V_1</div>
                  <div className="text-base font-bold font-mono tabular-nums">
                    {invResult.harmonics.v3ToV1Pct}%
                  </div>
                  <div className="text-[10px] font-mono text-[var(--fs-text-3)]">
                    V_3 = {invResult.harmonics.thirdHarmonicV3Rms} V_rms
                  </div>
                </div>

                <div className="rounded-lg border border-[var(--fs-border)] bg-[var(--fs-surface-alt)] p-2.5">
                  <div className="text-[10px] text-[var(--fs-text-3)]">Voltage THD</div>
                  <div className="text-base font-bold font-mono tabular-nums">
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
                      <Download className="w-3 h-3 text-sky-400" />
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
                      <Download className="w-3 h-3 text-emerald-400" />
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
                      <Download className="w-3 h-3 text-sky-400" />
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
                      <Download className="w-3 h-3 text-emerald-400" />
                      <span>PNG</span>
                    </button>
                  </div>
                </div>
                <InverterGateZoomSvgGraph svgRef={invGateSvgRef} result={invResult} />
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

/* ============================================================================
 * SVG Sub-Components for SPICE Bode/Curve Plot, Monte Carlo & Ultiboard PCB
 * ============================================================================ */

const SpiceSweepSvgGraph: React.FC<{
  svgRef?: React.RefObject<SVGSVGElement | null>;
  result: ReturnType<typeof runSpiceParameterSweep>;
  showRfS11: boolean;
}> = ({ svgRef, result, showRfS11 }) => {
  const width = 720;
  const height = 270;
  const padL = 52;
  const padR = 46;
  const padT = 18;
  const padB = 32;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const allPts = result.traces.flatMap((t) => t.points);
  let minY = Infinity;
  let maxY = -Infinity;
  for (const pt of allPts) {
    const val = showRfS11 ? pt.s11Db : pt.yPrimary;
    if (val < minY) minY = val;
    if (val > maxY) maxY = val;
  }
  if (!Number.isFinite(minY) || !Number.isFinite(maxY)) {
    minY = -40;
    maxY = 20;
  }
  if (Math.abs(maxY - minY) < 1e-3) {
    minY -= 5;
    maxY += 5;
  }
  const ySpan = maxY - minY;

  const firstTracePts = result.traces[0]?.points ?? [];
  const xMin = firstTracePts[0]?.x ?? 1;
  const xMax = firstTracePts[firstTracePts.length - 1]?.x ?? 100;

  const mapX = (x: number): number => {
    if (result.xAxisLogScale) {
      const lMin = Math.log10(Math.max(1e-3, xMin));
      const lMax = Math.log10(Math.max(1e-2, xMax));
      const t = (Math.log10(Math.max(1e-3, x)) - lMin) / Math.max(1e-6, lMax - lMin);
      return padL + t * plotW;
    }
    const t = (x - xMin) / Math.max(1e-6, xMax - xMin);
    return padL + t * plotW;
  };

  const mapY = (y: number): number => {
    const t = (y - minY) / Math.max(1e-6, ySpan);
    return padT + plotH - t * plotH;
  };

  return (
    <svg
      ref={svgRef}
      data-testid="spice-sweep-svg-graph"
      viewBox={`0 0 ${width} ${height}`}
      className="w-full h-64 rounded-lg border border-slate-800 bg-[#070c15]"
    >
      {/* Horizontal grid lines */}
      {[0, 0.25, 0.5, 0.75, 1].map((frac, idx) => {
        const y = padT + frac * plotH;
        const val = maxY - frac * ySpan;
        return (
          <g key={idx}>
            <line
              x1={padL}
              y1={y}
              x2={padL + plotW}
              y2={y}
              stroke="#1e293b"
              strokeDasharray="3 3"
            />
            <text
              x={padL - 6}
              y={y + 3}
              textAnchor="end"
              fill="#94a3b8"
              fontSize="10"
              fontFamily="monospace"
            >
              {val.toFixed(1)}
            </text>
          </g>
        );
      })}

      {/* Vertical grid lines */}
      {[0, 0.25, 0.5, 0.75, 1].map((frac, idx) => {
        const x = padL + frac * plotW;
        const rawX = result.xAxisLogScale
          ? Math.pow(
              10,
              Math.log10(Math.max(1, xMin)) +
                frac * (Math.log10(Math.max(10, xMax)) - Math.log10(Math.max(1, xMin)))
            )
          : xMin + frac * (xMax - xMin);
        return (
          <g key={idx}>
            <line
              x1={x}
              y1={padT}
              x2={x}
              y2={padT + plotH}
              stroke="#1e293b"
              strokeDasharray="3 3"
            />
            <text
              x={x}
              y={height - 10}
              textAnchor="middle"
              fill="#94a3b8"
              fontSize="10"
              fontFamily="monospace"
            >
              {result.xAxisLogScale ? `${formatFreqLabel(rawX)}Hz` : `${rawX.toFixed(1)}V`}
            </text>
          </g>
        );
      })}

      {/* Primary family curves */}
      {result.traces.map((tr) => {
        const pts = tr.points
          .map((pt) => `${mapX(pt.x).toFixed(1)},${mapY(showRfS11 ? pt.s11Db : pt.yPrimary).toFixed(1)}`)
          .join(' ');
        return (
          <polyline
            key={tr.id}
            fill="none"
            stroke={tr.color}
            strokeWidth={2.2}
            points={pts}
          />
        );
      })}
    </svg>
  );
};

const MonteCarloEnvelopeSvg: React.FC<{
  svgRef?: React.RefObject<SVGSVGElement | null>;
  result: ReturnType<typeof runMonteCarloAnalysis>;
}> = ({ svgRef, result }) => {
  const width = 460;
  const height = 210;
  const pad = 28;
  const plotW = width - pad * 2;
  const plotH = height - pad * 2;

  const env = result.envelope;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const pt of env) {
    if (pt.minY < minY) minY = pt.minY;
    if (pt.maxY > maxY) maxY = pt.maxY;
  }
  if (!Number.isFinite(minY) || !Number.isFinite(maxY) || Math.abs(maxY - minY) < 1e-3) {
    minY = -20;
    maxY = 20;
  }

  const mapX = (idx: number) => pad + (idx / Math.max(1, env.length - 1)) * plotW;
  const mapY = (y: number) => pad + plotH - ((y - minY) / (maxY - minY)) * plotH;

  const upperPts = env.map((pt, idx) => `${mapX(idx).toFixed(1)},${mapY(pt.maxY).toFixed(1)}`);
  const lowerPts = [...env]
    .reverse()
    .map((pt, rIdx) => {
      const idx = env.length - 1 - rIdx;
      return `${mapX(idx).toFixed(1)},${mapY(pt.minY).toFixed(1)}`;
    });
  const polygonPoints = [...upperPts, ...lowerPts].join(' ');
  const nominalPoints = env
    .map((pt, idx) => `${mapX(idx).toFixed(1)},${mapY(pt.nominalY).toFixed(1)}`)
    .join(' ');

  return (
    <svg
      ref={svgRef}
      data-testid="monte-carlo-envelope-svg"
      viewBox={`0 0 ${width} ${height}`}
      className="w-full flex-1 rounded border border-slate-800 bg-[#070c15]"
    >
      <polygon points={polygonPoints} fill="rgba(56, 189, 248, 0.22)" stroke="#0284c7" strokeWidth="1" />
      <polyline fill="none" stroke="#34d399" strokeWidth="2.2" points={nominalPoints} />
      <text x={pad + 6} y={pad + 12} fill="#38bdf8" fontSize="10" fontFamily="monospace">
        Shaded: Min/Max Tolerance Envelope · Green: Nominal Design
      </text>
    </svg>
  );
};

const MonteCarloHistogramSvg: React.FC<{
  svgRef?: React.RefObject<SVGSVGElement | null>;
  result: ReturnType<typeof runMonteCarloAnalysis>;
}> = ({ svgRef, result }) => {
  const width = 460;
  const height = 210;
  const padL = 32;
  const padR = 16;
  const padT = 18;
  const padB = 28;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const bins = result.histogram;
  const maxCount = Math.max(1, ...bins.map((b) => b.count));
  const barW = plotW / Math.max(1, bins.length);

  return (
    <svg
      ref={svgRef}
      data-testid="monte-carlo-histogram-svg"
      viewBox={`0 0 ${width} ${height}`}
      className="w-full flex-1 rounded border border-slate-800 bg-[#070c15]"
    >
      {bins.map((bin, idx) => {
        const h = (bin.count / maxCount) * (plotH - 12);
        const x = padL + idx * barW + 3;
        const y = padT + plotH - h;
        return (
          <g key={idx}>
            <rect
              x={x}
              y={y}
              width={Math.max(4, barW - 6)}
              height={Math.max(2, h)}
              rx={2}
              fill={bin.withinSpec ? '#10b981' : '#f43f5e'}
              opacity={0.85}
            />
            {bin.count > 0 && (
              <text
                x={x + (barW - 6) / 2}
                y={y - 4}
                textAnchor="middle"
                fill="#cbd5e1"
                fontSize="9"
                fontFamily="monospace"
              >
                {bin.count}
              </text>
            )}
            {idx % 2 === 0 && (
              <text
                x={x + (barW - 6) / 2}
                y={height - 10}
                textAnchor="middle"
                fill="#94a3b8"
                fontSize="9"
                fontFamily="monospace"
              >
                {bin.binCenter}
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
};

const UltiboardPcbSvgCanvas: React.FC<{
  svgRef?: React.RefObject<SVGSVGElement | null>;
  layout: ReturnType<typeof buildPcbLayoutFromCircuit>;
  showTopCopper: boolean;
  showBottomCopper: boolean;
  showSilkscreen: boolean;
  showVias: boolean;
}> = ({ svgRef, layout, showTopCopper, showBottomCopper, showSilkscreen, showVias }) => {
  const margin = 8;
  const vbW = layout.config.widthMm + margin * 2;
  const vbH = layout.config.heightMm + margin * 2;

  return (
    <svg
      ref={svgRef}
      data-testid="ultiboard-pcb-svg-canvas"
      viewBox={`${-margin} ${-margin} ${vbW} ${vbH}`}
      className="w-full h-full max-h-[380px]"
    >
      {/* FR-4 Dark Green Solder Mask Board Substrate & Edge.Cuts Outline */}
      <rect
        x={0}
        y={0}
        width={layout.config.widthMm}
        height={layout.config.heightMm}
        rx={2.5}
        fill="#0a2919"
        stroke="#fbbf24"
        strokeWidth={0.6}
      />

      {/* 2.54mm (100 mil) Ultiboard Routing Grid Dots */}
      {Array.from({ length: Math.floor(layout.config.widthMm / 5.08) }, (_, gx) =>
        Array.from({ length: Math.floor(layout.config.heightMm / 5.08) }, (__, gy) => (
          <circle
            key={`g_${gx}_${gy}`}
            cx={(gx + 1) * 5.08}
            cy={(gy + 1) * 5.08}
            r={0.18}
            fill="#1f4d36"
          />
        ))
      )}

      {/* 4 Corner M3 Mounting Holes */}
      {layout.mountingHoles.map((mh) => (
        <g key={mh.id}>
          <circle
            cx={mh.xMm}
            cy={mh.yMm}
            r={mh.annularDiaMm / 2}
            fill="#d97706"
            opacity={0.75}
          />
          <circle cx={mh.xMm} cy={mh.yMm} r={mh.drillDiaMm / 2} fill="#050d09" />
        </g>
      ))}

      {/* Bottom Copper Traces (B.Cu — Blue) */}
      {showBottomCopper &&
        layout.traces
          .filter((t) => t.layer === 'B.Cu')
          .map((trk) => (
            <polyline
              key={trk.id}
              fill="none"
              stroke="#3b82f6"
              strokeWidth={trk.widthMm}
              strokeLinecap="round"
              strokeLinejoin="round"
              opacity={0.9}
              points={trk.points.map((p) => `${p.xMm},${p.yMm}`).join(' ')}
            />
          ))}

      {/* Top Copper Traces (F.Cu — Red) */}
      {showTopCopper &&
        layout.traces
          .filter((t) => t.layer === 'F.Cu')
          .map((trk) => (
            <polyline
              key={trk.id}
              fill="none"
              stroke="#ef4444"
              strokeWidth={trk.widthMm}
              strokeLinecap="round"
              strokeLinejoin="round"
              opacity={0.95}
              points={trk.points.map((p) => `${p.xMm},${p.yMm}`).join(' ')}
            />
          ))}

      {/* Plated Layer-Transition Vias */}
      {showVias &&
        layout.vias.map((via) => (
          <g key={via.id}>
            <circle cx={via.xMm} cy={via.yMm} r={via.outerDiaMm / 2} fill="#eab308" />
            <circle cx={via.xMm} cy={via.yMm} r={via.drillDiaMm / 2} fill="#050d09" />
          </g>
        ))}

      {/* Component Footprints: Silkscreen Courtyard + Pads + Drill Holes */}
      {layout.footprints.map((fp) => (
        <g key={fp.compId} data-pcb-footprint={fp.designator}>
          {showSilkscreen && (
            <>
              <rect
                x={fp.xMm - fp.widthMm / 2}
                y={fp.yMm - fp.heightMm / 2}
                width={fp.widthMm}
                height={fp.heightMm}
                fill="rgba(255,255,255,0.03)"
                stroke="#fde047"
                strokeWidth={0.28}
              />
              <text
                x={fp.xMm}
                y={fp.yMm - fp.heightMm / 2 - 1.1}
                textAnchor="middle"
                fill="#fef08a"
                fontSize="2.3"
                fontFamily="monospace"
                fontWeight="bold"
              >
                {fp.designator} ({fp.packageStyle})
              </text>
            </>
          )}

          {fp.pads.map((pad) => (
            <g key={pad.id}>
              {pad.shape === 'rect' ? (
                <rect
                  x={pad.xMm - pad.widthMm / 2}
                  y={pad.yMm - pad.heightMm / 2}
                  width={pad.widthMm}
                  height={pad.heightMm}
                  fill="#fbbf24"
                />
              ) : (
                <circle cx={pad.xMm} cy={pad.yMm} r={pad.widthMm / 2} fill="#fbbf24" />
              )}
              {pad.drillMm > 0 && showVias && (
                <circle cx={pad.xMm} cy={pad.yMm} r={pad.drillMm / 2} fill="#050d09" />
              )}
            </g>
          ))}
        </g>
      ))}
    </svg>
  );
};

const InverterSteadySvgGraph: React.FC<{
  svgRef?: React.RefObject<SVGSVGElement | null>;
  result: InverterSimResult;
}> = ({ svgRef, result }) => {
  const width = 460;
  const height = 210;
  const padL = 34;
  const padR = 30;
  const padT = 16;
  const padB = 26;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const { vInv, vOut, iLoad, dtSec } = result.steady;
  const totalSamples = vOut.length;
  // Plot the final 2 fundamental cycles (0.04 s at 50 Hz) for high visual clarity
  const twoCyclesSamples = Math.min(
    totalSamples,
    Math.max(100, Math.round((2 / result.config.fFundamentalHz) / dtSec))
  );
  const startIdx = Math.max(0, totalSamples - twoCyclesSamples);
  const maxPoints = 640;
  const stride = Math.max(1, Math.floor(twoCyclesSamples / maxPoints));

  const vPeakScale = Math.max(420, result.config.vdc * 1.08);
  const iPeakScale = Math.max(15, result.metrics.iLoadPeak * 1.25);
  const midY = padT + plotH / 2;

  const vInvPts: string[] = [];
  const vOutPts: string[] = [];
  const iLoadPts: string[] = [];

  for (let offset = 0; offset < twoCyclesSamples; offset += stride) {
    const idx = startIdx + offset;
    const x = padL + (offset / Math.max(1, twoCyclesSamples - 1)) * plotW;
    const yVinv = midY - (vInv[idx] / vPeakScale) * (plotH * 0.44);
    const yVout = midY - (vOut[idx] / vPeakScale) * (plotH * 0.44);
    const yIload = midY - (iLoad[idx] / iPeakScale) * (plotH * 0.42);
    vInvPts.push(`${x.toFixed(1)},${yVinv.toFixed(1)}`);
    vOutPts.push(`${x.toFixed(1)},${yVout.toFixed(1)}`);
    iLoadPts.push(`${x.toFixed(1)},${yIload.toFixed(1)}`);
  }

  return (
    <svg
      ref={svgRef}
      data-testid="inverter-steady-svg"
      viewBox={`0 0 ${width} ${height}`}
      className="w-full flex-1 rounded border border-slate-800 bg-[#070c15]"
    >
      {/* Zero axis and +/- reference rails */}
      <line x1={padL} y1={midY} x2={width - padR} y2={midY} stroke="#1e293b" strokeWidth="1" />
      <line
        x1={padL}
        y1={midY - (325.27 / vPeakScale) * (plotH * 0.44)}
        x2={width - padR}
        y2={midY - (325.27 / vPeakScale) * (plotH * 0.44)}
        stroke="#1e293b"
        strokeDasharray="3 3"
        strokeWidth="0.8"
      />
      <line
        x1={padL}
        y1={midY + (325.27 / vPeakScale) * (plotH * 0.44)}
        x2={width - padR}
        y2={midY + (325.27 / vPeakScale) * (plotH * 0.44)}
        stroke="#1e293b"
        strokeDasharray="3 3"
        strokeWidth="0.8"
      />

      {/* Raw switched bridge v_inv(t) envelope */}
      <polyline
        fill="none"
        stroke="rgba(148, 163, 184, 0.25)"
        strokeWidth="0.8"
        points={vInvPts.join(' ')}
      />

      {/* Filtered output voltage v_out(t) */}
      <polyline
        fill="none"
        stroke="#fbbf24"
        strokeWidth="1.9"
        points={vOutPts.join(' ')}
      />

      {/* Load current i_load(t) */}
      <polyline
        fill="none"
        stroke="#38bdf8"
        strokeWidth="1.6"
        points={iLoadPts.join(' ')}
      />

      {/* Left Voltage Axis Labels */}
      <text x={padL - 4} y={padT + 8} textAnchor="end" fill="#fbbf24" fontSize="8.5" fontFamily="monospace">
        +{Math.round(vPeakScale)}V
      </text>
      <text x={padL - 4} y={midY + 3} textAnchor="end" fill="#64748b" fontSize="8.5" fontFamily="monospace">
        0V
      </text>
      <text x={padL - 4} y={padT + plotH} textAnchor="end" fill="#fbbf24" fontSize="8.5" fontFamily="monospace">
        -{Math.round(vPeakScale)}V
      </text>

      {/* Right Current Axis Labels */}
      <text x={width - padR + 4} y={padT + 8} textAnchor="start" fill="#38bdf8" fontSize="8.5" fontFamily="monospace">
        +{iPeakScale.toFixed(1)}A
      </text>
      <text x={width - padR + 4} y={padT + plotH} textAnchor="start" fill="#38bdf8" fontSize="8.5" fontFamily="monospace">
        -{iPeakScale.toFixed(1)}A
      </text>

      {/* Legend */}
      <text x={padL + 6} y={height - 8} fill="#fbbf24" fontSize="9" fontFamily="monospace">
        ━ v_out ({result.metrics.vOutRms.toFixed(1)} Vrms)
      </text>
      <text x={padL + 150} y={height - 8} fill="#38bdf8" fontSize="9" fontFamily="monospace">
        ━ i_load ({result.metrics.iLoadRms.toFixed(2)} Arms, PF={result.metrics.powerFactor.toFixed(3)})
      </text>
    </svg>
  );
};

const InverterGateZoomSvgGraph: React.FC<{
  svgRef?: React.RefObject<SVGSVGElement | null>;
  result: InverterSimResult;
}> = ({ svgRef, result }) => {
  const width = 460;
  const height = 210;
  const padL = 34;
  const padR = 16;
  const padT = 14;
  const padB = 22;
  const plotW = width - padL - padR;

  const { tSec, vRef, vTri, g1, g4, g3, g2, vInv } = result.gateZoom;
  const n = Math.max(1, tSec.length);

  // Carrier & Sine Ref band (top 52px)
  const carrierMidY = padT + 24;
  const carrierAmpY = 20;

  const vRefPts: string[] = [];
  const vTriPts: string[] = [];
  const g1Pts: string[] = [];
  const g4Pts: string[] = [];
  const g3Pts: string[] = [];
  const g2Pts: string[] = [];
  const vInvPts: string[] = [];

  const g1BaseY = 82;
  const g4BaseY = 104;
  const g3BaseY = 126;
  const g2BaseY = 148;
  const gateHighH = 12;

  const vInvMidY = 176;
  const vInvAmpH = 14;
  const vdc = Math.max(1, result.config.vdc);

  for (let i = 0; i < n; i++) {
    const x = padL + (i / Math.max(1, n - 1)) * plotW;
    const yRef = carrierMidY - vRef[i] * carrierAmpY;
    const yTri = carrierMidY - vTri[i] * carrierAmpY;
    vRefPts.push(`${x.toFixed(1)},${yRef.toFixed(1)}`);
    vTriPts.push(`${x.toFixed(1)},${yTri.toFixed(1)}`);

    g1Pts.push(`${x.toFixed(1)},${(g1BaseY - g1[i] * gateHighH).toFixed(1)}`);
    g4Pts.push(`${x.toFixed(1)},${(g4BaseY - g4[i] * gateHighH).toFixed(1)}`);
    g3Pts.push(`${x.toFixed(1)},${(g3BaseY - g3[i] * gateHighH).toFixed(1)}`);
    g2Pts.push(`${x.toFixed(1)},${(g2BaseY - g2[i] * gateHighH).toFixed(1)}`);

    const yVinv = vInvMidY - (vInv[i] / vdc) * vInvAmpH;
    vInvPts.push(`${x.toFixed(1)},${yVinv.toFixed(1)}`);
  }

  const windowUs = n > 1 ? Math.round((tSec[n - 1] - tSec[0]) * 1e6) : 300;

  return (
    <svg
      ref={svgRef}
      data-testid="inverter-gate-zoom-svg"
      viewBox={`0 0 ${width} ${height}`}
      className="w-full flex-1 rounded border border-slate-800 bg-[#070c15]"
    >
      {/* Carrier / Reference band */}
      <line x1={padL} y1={carrierMidY} x2={width - padR} y2={carrierMidY} stroke="#1e293b" strokeWidth="0.8" />
      <polyline fill="none" stroke="#64748b" strokeWidth="1.1" points={vTriPts.join(' ')} />
      <polyline fill="none" stroke="#f59e0b" strokeWidth="1.6" points={vRefPts.join(' ')} />
      <text x={padL - 4} y={carrierMidY + 3} textAnchor="end" fill="#f59e0b" fontSize="8.5" fontFamily="monospace">
        Ref/Tri
      </text>

      {/* 4 Gate Pulse Logic Channels showing 2 µs (4-tick) Dead-Time Blanking */}
      <polyline fill="none" stroke="#34d399" strokeWidth="1.4" points={g1Pts.join(' ')} />
      <text x={padL - 4} y={g1BaseY - 2} textAnchor="end" fill="#34d399" fontSize="8.5" fontFamily="monospace">
        G1(A+)
      </text>

      <polyline fill="none" stroke="#10b981" strokeWidth="1.4" points={g4Pts.join(' ')} />
      <text x={padL - 4} y={g4BaseY - 2} textAnchor="end" fill="#10b981" fontSize="8.5" fontFamily="monospace">
        G4(A-)
      </text>

      <polyline fill="none" stroke="#38bdf8" strokeWidth="1.4" points={g3Pts.join(' ')} />
      <text x={padL - 4} y={g3BaseY - 2} textAnchor="end" fill="#38bdf8" fontSize="8.5" fontFamily="monospace">
        G3(B+)
      </text>

      <polyline fill="none" stroke="#818cf8" strokeWidth="1.4" points={g2Pts.join(' ')} />
      <text x={padL - 4} y={g2BaseY - 2} textAnchor="end" fill="#818cf8" fontSize="8.5" fontFamily="monospace">
        G2(B-)
      </text>

      {/* Switched H-Bridge Voltage v_inv */}
      <line x1={padL} y1={vInvMidY} x2={width - padR} y2={vInvMidY} stroke="#1e293b" strokeWidth="0.8" />
      <polyline fill="none" stroke="#fbbf24" strokeWidth="1.4" points={vInvPts.join(' ')} />
      <text x={padL - 4} y={vInvMidY + 3} textAnchor="end" fill="#fbbf24" fontSize="8.5" fontFamily="monospace">
        v_inv
      </text>

      {/* Bottom Time Window Caption */}
      <text x={padL + 4} y={height - 6} fill="#94a3b8" fontSize="8.5" fontFamily="monospace">
        Window: {windowUs} µs ({n} samples @ 0.5 µs/step) · Dead-Time td = {(result.config.deadTimeSec * 1e6).toFixed(1)} µs ({Math.round(result.config.deadTimeSec / result.config.dtSec)} ticks)
      </text>
    </svg>
  );
};

