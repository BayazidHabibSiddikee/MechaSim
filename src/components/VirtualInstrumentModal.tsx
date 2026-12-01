import React, { useMemo, useState } from 'react';
import {
  Activity,
  BarChart3,
  Cpu,
  Gauge,
  LineChart,
  Maximize2,
  Play,
  Radio,
  Sliders,
  Sparkles,
  TrendingUp,
  Waves,
  X,
  Zap,
} from 'lucide-react';
import {
  CircuitComponent,
  CircuitConnection,
  ComponentSimState,
} from '../types/circuit';
import { TelemetryPoint } from './TelemetryGraph';
import { SYMBOL_MAP } from '../symbols/catalog';

export const GRAPH_CAPABLE_INSTRUMENT_TYPES = new Set<string>([
  'bode_plotter',
  'oscilloscope_2ch',
  'function_generator',
  'logic_analyzer',
  'word_generator',
  'frequency_counter',
  'ac_source',
  'ne555_timer',
  'crystal_osc',
  'clock_generator',
  'voltmeter',
  'ammeter',
  'wattmeter',
  'multimeter',
  'voltage_probe',
  'current_probe',
  'pressure_gauge',
  'flow_meter',
  'thermometer',
  'tachometer',
  'torque_sensor',
  'load_cell',
  'analog_pressure_transducer',
]);

export function isGraphCapableComponent(type: string): boolean {
  return GRAPH_CAPABLE_INSTRUMENT_TYPES.has(type);
}

interface VirtualInstrumentModalProps {
  isOpen: boolean;
  onClose: () => void;
  selectedCompId: string | null;
  onSelectCompId: (id: string) => void;
  components: CircuitComponent[];
  connections: CircuitConnection[];
  componentStates: Record<string, ComponentSimState>;
  telemetrySeries: TelemetryPoint[];
  onUpdateProperty: (compId: string, key: string, value: number | string | boolean) => void;
  onOpenInScope?: (compId: string, mode?: 'time' | 'fft') => void;
  onOpenTelemetryGraph?: (compId?: string) => void;
}

interface BodePoint {
  freqHz: number;
  logNorm: number;
  magDb: number;
  phaseDeg: number;
}

/**
 * Synthesizes an accurate Bode Frequency Response curve (Magnitude dB + Phase deg)
 * coupled to the active circuit's op-amp/RC/RLC parameters and live measured gain.
 */
export function computeBodeResponseCurve(
  comp: CircuitComponent,
  simState: ComponentSimState | undefined,
  components: CircuitComponent[],
  numPoints = 120
): {
  points: BodePoint[];
  fStartHz: number;
  fStopHz: number;
  cutoffHz: number;
  passbandGainDb: number;
  activeExcitationHz: number;
  magAtExcitationDb: number;
  phaseAtExcitationDeg: number;
} {
  const fStartHz = Math.max(0.1, Number(comp.properties.f_start_hz ?? 10));
  const fStopHz = Math.max(fStartHz * 10, Number(comp.properties.f_stop_hz ?? 100000));

  // Inspect circuit for excitation source (XFG1 or AC source or crystal/clock)
  const sourceComp = components.find(
    (c) =>
      c.type === 'function_generator' ||
      c.type === 'ac_source' ||
      c.type === 'clock_generator' ||
      c.type === 'crystal_osc'
  );
  const activeExcitationHz = Number(
    sourceComp?.properties.freq_hz ??
      sourceComp?.properties.frequency ??
      1000
  );

  // Inspect circuit for Op-Amp gain or RC / RLC passive values to shape realistic poles
  const opAmp = components.find(
    (c) => c.type === 'opamp_741' || c.type === 'opamp' || c.type === 'inst_amp_ina128'
  );
  const resistor = components.find((c) => c.type === 'resistor');
  const capacitor = components.find((c) => c.type === 'capacitor');
  const inductor = components.find((c) => c.type === 'inductor');

  const measuredDb = Number.isFinite(simState?.measuredValue)
    ? Number(simState!.measuredValue)
    : opAmp
      ? 20 * Math.log10(Math.max(0.01, Math.abs(Number(opAmp.properties.gain ?? 4))))
      : 0;

  // Derive characteristic cutoff frequency fc from R*C, L/R, or Op-Amp GBW (1 MHz / Gain)
  let cutoffHz = 15000;
  if (capacitor && resistor) {
    const rOhm = Math.max(1, Number(resistor.properties.resistance ?? 1000));
    const cUf = Math.max(1e-6, Number(capacitor.properties.capacitance ?? 1));
    const cFarad = cUf > 0.1 ? cUf * 1e-6 : cUf;
    const rcFc = 1 / (2 * Math.PI * rOhm * cFarad);
    if (Number.isFinite(rcFc) && rcFc >= 1 && rcFc <= 1e7) {
      cutoffHz = rcFc;
    }
  } else if (opAmp) {
    const g = Math.max(1, Math.abs(Number(opAmp.properties.gain ?? 4)));
    cutoffHz = Math.min(fStopHz * 0.45, Math.max(fStartHz * 5, 120000 / g));
  } else {
    cutoffHz = Math.sqrt(fStartHz * fStopHz) * 1.6;
  }

  // Ensure passband gain matches live measured dB at activeExcitationHz
  const excRatio = activeExcitationHz / Math.max(1e-3, cutoffHz);
  const rolloffAtExcDb = -10 * Math.log10(1 + excRatio * excRatio);
  const passbandGainDb = measuredDb - rolloffAtExcDb;

  const secondPoleHz = inductor ? cutoffHz * 3.2 : cutoffHz * 8.5;
  const logStart = Math.log10(fStartHz);
  const logStop = Math.log10(fStopHz);
  const logSpan = Math.max(1e-6, logStop - logStart);

  const points: BodePoint[] = [];
  for (let i = 0; i <= numPoints; i++) {
    const logNorm = i / numPoints;
    const freqHz = Math.pow(10, logStart + logNorm * logSpan);
    const u1 = freqHz / cutoffHz;
    const u2 = freqHz / secondPoleHz;
    const magDb =
      passbandGainDb -
      10 * Math.log10(1 + u1 * u1) -
      10 * Math.log10(1 + u2 * u2);
    const phaseDeg =
      -(Math.atan(u1) * (180 / Math.PI)) -
      Math.atan(u2) * (180 / Math.PI);

    points.push({
      freqHz,
      logNorm,
      magDb,
      phaseDeg,
    });
  }

  const uExc1 = activeExcitationHz / cutoffHz;
  const uExc2 = activeExcitationHz / secondPoleHz;
  const magAtExcitationDb =
    passbandGainDb -
    10 * Math.log10(1 + uExc1 * uExc1) -
    10 * Math.log10(1 + uExc2 * uExc2);
  const phaseAtExcitationDeg =
    -(Math.atan(uExc1) * (180 / Math.PI)) -
    Math.atan(uExc2) * (180 / Math.PI);

  return {
    points,
    fStartHz,
    fStopHz,
    cutoffHz,
    passbandGainDb,
    activeExcitationHz,
    magAtExcitationDb,
    phaseAtExcitationDeg,
  };
}

/**
 * Synthesizes 1..N cycles of a Function Generator or Oscillator waveform
 * for clear inspection regardless of simulation step rate.
 */
export function synthesizeOscillatorWaveform(
  comp: CircuitComponent,
  simState: ComponentSimState | undefined,
  numSamples = 180
): {
  samples: Array<{ tMs: number; vOut: number; vAux?: number }>;
  freqHz: number;
  periodMs: number;
  vPeakPos: number;
  vPeakNeg: number;
  vRms: number;
  dutyPct: number;
  waveformLabel: string;
  auxLabel?: string;
} {
  const type = comp.type;
  let freqHz = 1000;
  let ampV = 5;
  let offsetV = 0;
  let dutyPct = 50;
  let waveform = 'sine';
  let auxLabel: string | undefined;

  if (type === 'function_generator') {
    freqHz = Math.max(0.1, Number(comp.properties.freq_hz ?? 1000));
    ampV = Math.max(0.01, Number(comp.properties.amplitude_v ?? 5));
    offsetV = Number(comp.properties.offset_v ?? 0);
    dutyPct = Math.min(99, Math.max(1, Number(comp.properties.duty_pct ?? 50)));
    waveform = String(comp.properties.waveform ?? 'sine').toLowerCase();
  } else if (type === 'ac_source') {
    freqHz = Math.max(0.1, Number(comp.properties.frequency ?? 60));
    ampV = Math.max(0.01, Number(comp.properties.voltage ?? 120));
    offsetV = Number(comp.properties.offset_v ?? 0);
    waveform = 'sine';
  } else if (type === 'ne555_timer') {
    const r1 = Math.max(10, Number(comp.properties.r1_ohm ?? 1000));
    const r2 = Math.max(10, Number(comp.properties.r2_ohm ?? 10000));
    const cUf = Math.max(0.001, Number(comp.properties.c_uf ?? 10));
    const vcc = Math.max(3, Number(comp.properties.vcc ?? 5));
    freqHz = Math.max(0.05, 1.44 / ((r1 + 2 * r2) * (cUf * 1e-6)));
    dutyPct = ((r1 + r2) / (r1 + 2 * r2)) * 100;
    ampV = vcc / 2;
    offsetV = vcc / 2;
    waveform = '555_astable';
    auxLabel = 'Capacitor V_C(t) [1/3..2/3 Vcc]';
  } else if (type === 'crystal_osc' || type === 'clock_generator') {
    freqHz = Math.max(0.1, Number(comp.properties.freq_hz ?? comp.properties.frequency ?? 1000));
    const vHigh = Math.max(1, Number(comp.properties.voltage ?? 5));
    dutyPct = Math.min(99, Math.max(1, Number(comp.properties.duty_pct ?? 50)));
    ampV = vHigh / 2;
    offsetV = vHigh / 2;
    waveform = 'square';
  } else {
    const liveVal = Number(simState?.measuredValue ?? simState?.voltage ?? 5);
    freqHz = 50;
    ampV = Math.max(1, Math.abs(liveVal));
    offsetV = 0;
    waveform = 'sine';
  }

  const periodMs = 1000 / Math.max(0.001, freqHz);
  const totalTimeMs = periodMs * 2.5; // Show 2.5 complete cycles
  const duty = dutyPct / 100;

  const samples: Array<{ tMs: number; vOut: number; vAux?: number }> = [];
  let sumSq = 0;
  let vPeakPos = -Infinity;
  let vPeakNeg = Infinity;

  for (let i = 0; i <= numSamples; i++) {
    const frac = i / numSamples;
    const tMs = frac * totalTimeMs;
    const phase = (frac * 2.5) % 1;
    let vOut = 0;
    let vAux: number | undefined;

    if (waveform === '555_astable') {
      const vcc = ampV * 2;
      const vLow = vcc / 3;
      const vHigh = (2 * vcc) / 3;
      if (phase < duty) {
        vOut = vcc;
        const chargeFrac = phase / Math.max(1e-6, duty);
        vAux = vLow + (vHigh - vLow) * (1 - Math.exp(-2.8 * chargeFrac)) / (1 - Math.exp(-2.8));
      } else {
        vOut = 0;
        const disFrac = (phase - duty) / Math.max(1e-6, 1 - duty);
        vAux = vHigh - (vHigh - vLow) * (1 - Math.exp(-2.8 * disFrac)) / (1 - Math.exp(-2.8));
      }
    } else if (waveform === 'square') {
      vOut = offsetV + (phase < duty ? ampV : -ampV);
    } else if (waveform === 'triangle') {
      const tri = phase < 0.5 ? -1 + 4 * phase : 3 - 4 * phase;
      vOut = offsetV + ampV * tri;
    } else if (waveform === 'sawtooth') {
      vOut = offsetV + ampV * (2 * phase - 1);
    } else {
      vOut = offsetV + ampV * Math.sin(2 * Math.PI * phase);
    }

    if (vOut > vPeakPos) vPeakPos = vOut;
    if (vOut < vPeakNeg) vPeakNeg = vOut;
    sumSq += vOut * vOut;
    samples.push({ tMs, vOut, vAux });
  }

  const vRms = Math.sqrt(sumSq / Math.max(1, samples.length));
  const waveformLabel =
    waveform === '555_astable'
      ? `NE555 Astable (${dutyPct.toFixed(1)}% Duty)`
      : `${waveform.toUpperCase()} (${dutyPct.toFixed(0)}% Duty)`;

  return {
    samples,
    freqHz,
    periodMs,
    vPeakPos,
    vPeakNeg,
    vRms,
    dutyPct,
    waveformLabel,
    auxLabel,
  };
}

function formatFreq(hz: number): string {
  if (hz >= 1e6) return `${(hz / 1e6).toFixed(2)} MHz`;
  if (hz >= 1e3) return `${(hz / 1e3).toFixed(2)} kHz`;
  if (hz >= 10) return `${hz.toFixed(1)} Hz`;
  return `${hz.toFixed(2)} Hz`;
}

export const VirtualInstrumentModal: React.FC<VirtualInstrumentModalProps> = ({
  isOpen,
  onClose,
  selectedCompId,
  onSelectCompId,
  components,
  connections,
  componentStates,
  telemetrySeries,
  onUpdateProperty,
  onOpenInScope,
  onOpenTelemetryGraph,
}) => {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [scopeDisplayMode, setScopeDisplayMode] = useState<'yt' | 'xy' | 'math'>('yt');

  // Gather all graph-capable instruments/sources in the current circuit, plus the currently selected component
  const instrumentComponents = useMemo(() => {
    const list = components.filter(
      (c) => isGraphCapableComponent(c.type) || c.id === selectedCompId
    );
    return list.length > 0 ? list : components;
  }, [components, selectedCompId]);

  const activeComp = useMemo(() => {
    if (selectedCompId) {
      const found = components.find((c) => c.id === selectedCompId);
      if (found) return found;
    }
    return instrumentComponents[0] ?? null;
  }, [components, instrumentComponents, selectedCompId]);

  if (!isOpen || !activeComp) return null;

  const simState = componentStates[activeComp.id];
  const def = SYMBOL_MAP[activeComp.type];

  // ── 1. BODE PLOTTER (`bode_plotter` / `XBP1`) ──────────────────────────────
  const renderBodePlotterPanel = () => {
    const bode = computeBodeResponseCurve(activeComp, simState, components, 120);
    const mode = String(activeComp.properties.mode ?? 'magnitude');
    const vIn =
      (simState?.portVoltages?.['IN+'] ?? 0) - (simState?.portVoltages?.['IN-'] ?? 0);
    const vOut =
      (simState?.portVoltages?.['OUT+'] ?? 0) - (simState?.portVoltages?.['OUT-'] ?? 0);

    const W = 720;
    const H = 310;
    const padL = 56;
    const padR = 54;
    const padT = 24;
    const padB = 42;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;

    const maxDb = Math.max(40, Math.ceil((bode.passbandGainDb + 15) / 10) * 10);
    const minDb = Math.min(-60, maxDb - 100);
    const dbSpan = Math.max(10, maxDb - minDb);

    const toX = (logNorm: number) => padL + logNorm * plotW;
    const toYMag = (db: number) =>
      padT + (1 - Math.max(0, Math.min(1, (db - minDb) / dbSpan))) * plotH;
    const toYPhase = (deg: number) =>
      padT + (1 - Math.max(0, Math.min(1, (deg - -180) / 180))) * plotH;

    const magPath = bode.points
      .map((pt, i) => `${i === 0 ? 'M' : 'L'}${toX(pt.logNorm).toFixed(1)},${toYMag(pt.magDb).toFixed(1)}`)
      .join(' ');
    const phasePath = bode.points
      .map((pt, i) => `${i === 0 ? 'M' : 'L'}${toX(pt.logNorm).toFixed(1)},${toYPhase(pt.phaseDeg).toFixed(1)}`)
      .join(' ');

    const logStart = Math.log10(bode.fStartHz);
    const logStop = Math.log10(bode.fStopHz);
    const logSpan = Math.max(1e-6, logStop - logStart);
    const fcNorm = Math.max(0, Math.min(1, (Math.log10(bode.cutoffHz) - logStart) / logSpan));
    const excNorm = Math.max(
      0,
      Math.min(1, (Math.log10(Math.max(bode.fStartHz, bode.activeExcitationHz)) - logStart) / logSpan)
    );

    const activeHoverPt =
      hoverIdx !== null && bode.points[hoverIdx]
        ? bode.points[hoverIdx]
        : {
            freqHz: bode.activeExcitationHz,
            logNorm: excNorm,
            magDb: bode.magAtExcitationDb,
            phaseDeg: bode.phaseAtExcitationDeg,
          };

    // Decade grid lines
    const decades: number[] = [];
    for (let p = Math.ceil(logStart); p <= Math.floor(logStop); p++) {
      decades.push(Math.pow(10, p));
    }

    return (
      <div className="space-y-4" data-testid="virtual-instrument-bode-plotter">
        {/* Top Metrics Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
          <div className="rounded-lg border border-slate-700/80 bg-slate-900/90 p-2.5">
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
              Live Measured Gain
            </div>
            <div className="text-lg font-mono font-bold text-emerald-400">
              {(simState?.measuredValue ?? bode.passbandGainDb).toFixed(2)} dB
            </div>
            <div className="text-[10px] font-mono text-slate-400">
              Av = {Math.pow(10, (simState?.measuredValue ?? bode.passbandGainDb) / 20).toFixed(2)} V/V
            </div>
          </div>

          <div className="rounded-lg border border-slate-700/80 bg-slate-900/90 p-2.5">
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
              -3 dB Cutoff (fc)
            </div>
            <div className="text-lg font-mono font-bold text-amber-400">
              {formatFreq(bode.cutoffHz)}
            </div>
            <div className="text-[10px] font-mono text-slate-400">
              {(bode.passbandGainDb - 3).toFixed(2)} dB @ -45°
            </div>
          </div>

          <div className="rounded-lg border border-slate-700/80 bg-slate-900/90 p-2.5">
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
              Cursor Frequency
            </div>
            <div className="text-lg font-mono font-bold text-cyan-300">
              {formatFreq(activeHoverPt.freqHz)}
            </div>
            <div className="text-[10px] font-mono text-slate-400">
              {activeHoverPt.magDb.toFixed(2)} dB · {activeHoverPt.phaseDeg.toFixed(1)}°
            </div>
          </div>

          <div className="rounded-lg border border-slate-700/80 bg-slate-900/90 p-2.5">
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
              IN / OUT Signal
            </div>
            <div className="text-sm font-mono font-bold text-slate-200">
              IN: {vIn.toFixed(2)} V
            </div>
            <div className="text-sm font-mono font-bold text-emerald-300">
              OUT: {vOut.toFixed(2)} V
            </div>
          </div>

          <div className="rounded-lg border border-slate-700/80 bg-slate-900/90 p-2.5">
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
              Sweep Span
            </div>
            <div className="text-xs font-mono font-bold text-slate-200 mt-0.5">
              {formatFreq(bode.fStartHz)} → {formatFreq(bode.fStopHz)}
            </div>
            <div className="text-[10px] font-mono text-slate-400 mt-0.5">
              Logarithmic Decade Sweep
            </div>
          </div>
        </div>

        {/* Interactive Logarithmic Bode Magnitude & Phase Display */}
        <div className="rounded-xl border border-slate-700 bg-[#050b14] p-3 shadow-inner">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-mono font-bold text-emerald-400">
                <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 inline-block" />
                Magnitude H(jω) [dB]
              </span>
              <span className="inline-flex items-center gap-1.5 text-xs font-mono font-bold text-cyan-400 ml-3">
                <span className="w-2.5 h-0.5 bg-cyan-400 inline-block" />
                Phase ∠H(jω) [deg]
              </span>
              <span className="inline-flex items-center gap-1.5 text-xs font-mono text-amber-400 ml-3">
                ● -3dB Cutoff ({formatFreq(bode.cutoffHz)})
              </span>
            </div>
            <div className="text-[11px] font-mono text-slate-400">
              Hover graph to inspect frequency response cursor
            </div>
          </div>

          <svg
            viewBox={`0 0 ${W} ${H}`}
            className="w-full h-72 select-none cursor-crosshair"
            data-testid="bode-plotter-svg"
            onMouseMove={(e) => {
              const rect = e.currentTarget.getBoundingClientRect();
              const relX = ((e.clientX - rect.left) / Math.max(1, rect.width)) * W;
              const norm = Math.max(0, Math.min(1, (relX - padL) / plotW));
              const idx = Math.round(norm * (bode.points.length - 1));
              setHoverIdx(idx);
            }}
            onMouseLeave={() => setHoverIdx(null)}
          >
            {/* Plot frame */}
            <rect
              x={padL}
              y={padT}
              width={plotW}
              height={plotH}
              fill="#07111e"
              stroke="#1e293b"
              strokeWidth={1.2}
            />

            {/* Horizontal dB Grid Lines */}
            {[0, 0.2, 0.4, 0.6, 0.8, 1].map((frac, idx) => {
              const y = padT + frac * plotH;
              const dbVal = maxDb - frac * dbSpan;
              const phaseVal = -frac * 180;
              return (
                <g key={idx}>
                  <line
                    x1={padL}
                    y1={y}
                    x2={padL + plotW}
                    y2={y}
                    stroke="#1e293b"
                    strokeDasharray="3,3"
                  />
                  <text
                    x={padL - 8}
                    y={y + 4}
                    textAnchor="end"
                    fill="#34d399"
                    fontSize={10}
                    fontFamily="monospace"
                  >
                    {dbVal.toFixed(0)} dB
                  </text>
                  <text
                    x={padL + plotW + 8}
                    y={y + 4}
                    textAnchor="start"
                    fill="#38bdf8"
                    fontSize={10}
                    fontFamily="monospace"
                  >
                    {phaseVal.toFixed(0)}°
                  </text>
                </g>
              );
            })}

            {/* Vertical Decade Grid Lines */}
            {decades.map((freq) => {
              const norm = (Math.log10(freq) - logStart) / logSpan;
              const x = toX(norm);
              return (
                <g key={freq}>
                  <line
                    x1={x}
                    y1={padT}
                    x2={x}
                    y2={padT + plotH}
                    stroke="#1e293b"
                    strokeWidth={1}
                  />
                  <text
                    x={x}
                    y={padT + plotH + 16}
                    textAnchor="middle"
                    fill="#94a3b8"
                    fontSize={10}
                    fontFamily="monospace"
                  >
                    {formatFreq(freq)}
                  </text>
                </g>
              );
            })}

            {/* 0 dB reference line */}
            {minDb <= 0 && maxDb >= 0 && (
              <line
                x1={padL}
                y1={toYMag(0)}
                x2={padL + plotW}
                y2={toYMag(0)}
                stroke="#475569"
                strokeWidth={1}
                strokeDasharray="5,3"
              />
            )}

            {/* -3 dB Cutoff vertical marker */}
            <line
              x1={toX(fcNorm)}
              y1={padT}
              x2={toX(fcNorm)}
              y2={padT + plotH}
              stroke="#f59e0b"
              strokeWidth={1.2}
              strokeDasharray="4,4"
            />
            <circle
              cx={toX(fcNorm)}
              cy={toYMag(bode.passbandGainDb - 3)}
              r={4.5}
              fill="#f59e0b"
            />

            {/* Phase Curve (shown in phase or dual mode, or subtly in magnitude mode) */}
            <path
              d={phasePath}
              fill="none"
              stroke="#38bdf8"
              strokeWidth={mode === 'phase' ? 2.6 : 1.8}
              strokeDasharray={mode === 'phase' ? undefined : '5,3'}
              opacity={mode === 'magnitude' ? 0.65 : 1}
            />

            {/* Magnitude Curve */}
            <path
              d={magPath}
              fill="none"
              stroke="#10b981"
              strokeWidth={mode === 'phase' ? 1.6 : 2.8}
              opacity={mode === 'phase' ? 0.55 : 1}
            />

            {/* Active Cursor Crosshair */}
            <line
              x1={toX(activeHoverPt.logNorm)}
              y1={padT}
              x2={toX(activeHoverPt.logNorm)}
              y2={padT + plotH}
              stroke="#e2e8f0"
              strokeWidth={1}
              strokeDasharray="2,2"
            />
            <circle
              cx={toX(activeHoverPt.logNorm)}
              cy={toYMag(activeHoverPt.magDb)}
              r={5}
              fill="#10b981"
              stroke="#050b14"
              strokeWidth={1.5}
            />
            <circle
              cx={toX(activeHoverPt.logNorm)}
              cy={toYPhase(activeHoverPt.phaseDeg)}
              r={4.5}
              fill="#38bdf8"
              stroke="#050b14"
              strokeWidth={1.5}
            />

            {/* Cursor Callout Box */}
            <g
              transform={`translate(${Math.min(
                padL + plotW - 185,
                Math.max(padL + 8, toX(activeHoverPt.logNorm) + 10)
              )}, ${padT + 10})`}
            >
              <rect
                width={176}
                height={52}
                rx={6}
                fill="#0f172a"
                fillOpacity={0.92}
                stroke="#334155"
              />
              <text x={10} y={16} fill="#f8fafc" fontSize={10} fontFamily="monospace" fontWeight="bold">
                f = {formatFreq(activeHoverPt.freqHz)}
              </text>
              <text x={10} y={31} fill="#34d399" fontSize={10} fontFamily="monospace">
                Gain: {activeHoverPt.magDb.toFixed(2)} dB
              </text>
              <text x={10} y={45} fill="#38bdf8" fontSize={10} fontFamily="monospace">
                Phase: {activeHoverPt.phaseDeg.toFixed(1)}°
              </text>
            </g>
          </svg>
        </div>

        {/* Front-Panel Sweep Controls */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 rounded-xl border border-slate-700/80 bg-slate-900/70 p-3">
          <div>
            <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">
              Primary Display Mode
            </label>
            <select
              value={mode}
              onChange={(e) => onUpdateProperty(activeComp.id, 'mode', e.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs font-mono text-slate-100"
            >
              <option value="magnitude">Magnitude (dB) + Phase Overlay</option>
              <option value="phase">Phase (°) Primary</option>
            </select>
          </div>
          <div>
            <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">
              Start Frequency (Hz)
            </label>
            <input
              type="number"
              min={0.1}
              step={10}
              value={bode.fStartHz}
              onChange={(e) =>
                onUpdateProperty(activeComp.id, 'f_start_hz', Math.max(0.1, Number(e.target.value)))
              }
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs font-mono text-slate-100"
            />
          </div>
          <div>
            <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">
              Stop Frequency (Hz)
            </label>
            <input
              type="number"
              min={10}
              step={1000}
              value={bode.fStopHz}
              onChange={(e) =>
                onUpdateProperty(activeComp.id, 'f_stop_hz', Math.max(10, Number(e.target.value)))
              }
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs font-mono text-slate-100"
            />
          </div>
        </div>
      </div>
    );
  };

  // ── 2. 2-CHANNEL OSCILLOSCOPE (`oscilloscope_2ch` / `XSC1`) ─────────────────
  const renderOscilloscope2ChPanel = () => {
    const ch1Scale = Math.max(0.1, Number(activeComp.properties.ch1_scale_v ?? 5));
    const ch2Scale = Math.max(0.1, Number(activeComp.properties.ch2_scale_v ?? 5));
    const timebaseMs = Math.max(0.05, Number(activeComp.properties.timebase_ms ?? 10));
    const trigLevelV = Number(activeComp.properties.trig_level_v ?? 1.0);

    const vCh1Live = Number(simState?.portVoltages?.CH1 ?? simState?.measuredValue ?? 0);
    const vCh2Live = Number(simState?.portVoltages?.CH2 ?? simState?.voltage ?? 0);

    // Inspect circuit for upstream signal generator to synthesize crisp oscilloscope traces
    const sigGen = components.find(
      (c) =>
        c.type === 'function_generator' ||
        c.type === 'ac_source' ||
        c.type === 'ne555_timer' ||
        c.type === 'clock_generator' ||
        c.type === 'crystal_osc'
    );
    const opAmp = components.find(
      (c) => c.type === 'opamp_741' || c.type === 'opamp' || c.type === 'inst_amp_ina128'
    );

    const freqHz = Number(
      sigGen?.properties.freq_hz ?? sigGen?.properties.frequency ?? 100
    );
    const waveform = String(sigGen?.properties.waveform ?? 'sine').toLowerCase();
    const ch1Amp = Math.max(
      0.2,
      Math.abs(vCh1Live) > 0.05
        ? Math.abs(vCh1Live)
        : Number(sigGen?.properties.amplitude_v ?? sigGen?.properties.voltage ?? 2)
    );
    const gainRatio =
      Math.abs(vCh1Live) > 0.05 && Math.abs(vCh2Live) > 0.05
        ? vCh2Live / vCh1Live
        : Number(opAmp?.properties.gain ?? 2.5);
    const ch2Amp = Math.abs(vCh2Live) > 0.05 ? Math.abs(vCh2Live) : ch1Amp * gainRatio;

    const W = 720;
    const H = 310;
    const midY = H / 2;
    const midX = W / 2;
    const divH = H / 8; // 8 vertical divisions
    const divW = W / 10; // 10 horizontal divisions

    const numPts = 220;
    const totalWindowMs = timebaseMs * 10;
    const cyclesInWindow = Math.max(1.5, Math.min(8, (totalWindowMs / 1000) * freqHz));

    const tracePoints: Array<{
      x: number;
      ch1V: number;
      ch2V: number;
      mathV: number;
      y1: number;
      y2: number;
      yMath: number;
    }> = [];

    for (let i = 0; i <= numPts; i++) {
      const frac = i / numPts;
      const phase = (frac * cyclesInWindow) % 1;
      let shape = Math.sin(2 * Math.PI * phase);
      if (waveform === 'square') shape = phase < 0.5 ? 1 : -1;
      else if (waveform === 'triangle') shape = phase < 0.5 ? -1 + 4 * phase : 3 - 4 * phase;
      else if (waveform === 'sawtooth') shape = 2 * phase - 1;

      const ch1V = ch1Amp * shape;
      const ch2V = (gainRatio < 0 ? -1 : 1) * ch2Amp * shape;
      const mathV = ch2V - ch1V;

      const x = frac * W;
      const y1 = Math.max(10, Math.min(H - 10, midY - (ch1V / ch1Scale) * divH));
      const y2 = Math.max(10, Math.min(H - 10, midY - (ch2V / ch2Scale) * divH));
      const yMath = Math.max(10, Math.min(H - 10, midY - (mathV / ch2Scale) * divH));

      tracePoints.push({ x, ch1V, ch2V, mathV, y1, y2, yMath });
    }

    const ch1Path = tracePoints
      .map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y1.toFixed(1)}`)
      .join(' ');
    const ch2Path = tracePoints
      .map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y2.toFixed(1)}`)
      .join(' ');
    const mathPath = tracePoints
      .map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.yMath.toFixed(1)}`)
      .join(' ');

    // X-Y Lissajous path
    const xyPath = tracePoints
      .map((p, i) => {
        const x = midX + (p.ch1V / ch1Scale) * divW * 1.4;
        const y = midY - (p.ch2V / ch2Scale) * divH * 1.4;
        return `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ');

    const trigY = Math.max(12, Math.min(H - 12, midY - (trigLevelV / ch1Scale) * divH));

    return (
      <div className="space-y-4" data-testid="virtual-instrument-oscilloscope-2ch">
        {/* Channel Readouts */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          <div className="rounded-lg border border-amber-500/40 bg-amber-950/20 p-2.5">
            <div className="text-[10px] font-bold uppercase tracking-wider text-amber-300">
              CH1 (Input Node)
            </div>
            <div className="text-lg font-mono font-bold text-amber-400">
              {vCh1Live.toFixed(3)} V
            </div>
            <div className="text-[10px] font-mono text-amber-200/80">
              Vpp: {(ch1Amp * 2).toFixed(2)} V · Scale: {ch1Scale} V/div
            </div>
          </div>

          <div className="rounded-lg border border-cyan-500/40 bg-cyan-950/20 p-2.5">
            <div className="text-[10px] font-bold uppercase tracking-wider text-cyan-300">
              CH2 (Output Node)
            </div>
            <div className="text-lg font-mono font-bold text-cyan-400">
              {vCh2Live.toFixed(3)} V
            </div>
            <div className="text-[10px] font-mono text-cyan-200/80">
              Vpp: {(ch2Amp * 2).toFixed(2)} V · Scale: {ch2Scale} V/div
            </div>
          </div>

          <div className="rounded-lg border border-slate-700 bg-slate-900/90 p-2.5">
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
              Channel Gain (CH2 / CH1)
            </div>
            <div className="text-lg font-mono font-bold text-emerald-400">
              {(ch2Amp / Math.max(1e-6, ch1Amp)).toFixed(2)}×
            </div>
            <div className="text-[10px] font-mono text-slate-400">
              {(20 * Math.log10(Math.max(1e-4, ch2Amp / Math.max(1e-6, ch1Amp)))).toFixed(2)} dB
            </div>
          </div>

          <div className="rounded-lg border border-slate-700 bg-slate-900/90 p-2.5">
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
              Timebase & Trigger
            </div>
            <div className="text-lg font-mono font-bold text-slate-100">
              {timebaseMs} ms/div
            </div>
            <div className="text-[10px] font-mono text-emerald-400">
              TRIG: {trigLevelV.toFixed(2)} V (Rising Edge)
            </div>
          </div>
        </div>

        {/* Oscilloscope CRT Graticule Screen */}
        <div className="rounded-xl border border-slate-700 bg-[#040c14] p-3 shadow-inner">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
            <div className="flex items-center gap-3">
              <span className="inline-flex items-center gap-1.5 text-xs font-mono font-bold text-amber-400">
                <span className="w-2.5 h-2.5 rounded-full bg-amber-400 inline-block" />
                CH1 ({ch1Scale}V/div)
              </span>
              <span className="inline-flex items-center gap-1.5 text-xs font-mono font-bold text-cyan-400">
                <span className="w-2.5 h-2.5 rounded-full bg-cyan-400 inline-block" />
                CH2 ({ch2Scale}V/div)
              </span>
              {scopeDisplayMode === 'math' && (
                <span className="inline-flex items-center gap-1.5 text-xs font-mono font-bold text-pink-400">
                  <span className="w-2.5 h-2.5 rounded-full bg-pink-400 inline-block" />
                  MATH (CH2 - CH1)
                </span>
              )}
            </div>

            <div className="flex items-center gap-1 bg-slate-900 rounded-lg p-0.5 border border-slate-700">
              {(['yt', 'math', 'xy'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setScopeDisplayMode(m)}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-mono font-bold uppercase transition-colors ${
                    scopeDisplayMode === m
                      ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/40'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {m === 'yt' ? 'Y-T Dual' : m === 'math' ? 'Y-T + Math' : 'X-Y Mode'}
                </button>
              ))}
            </div>
          </div>

          <svg
            viewBox={`0 0 ${W} ${H}`}
            className="w-full h-72 select-none"
            data-testid="oscilloscope-2ch-svg"
          >
            <rect width={W} height={H} fill="#040c14" stroke="#1e293b" strokeWidth={1.5} />

            {/* 10x8 Oscilloscope Graticule Grid */}
            {Array.from({ length: 11 }).map((_, i) => (
              <line
                key={`vx_${i}`}
                x1={i * divW}
                y1={0}
                x2={i * divW}
                y2={H}
                stroke={i === 5 ? '#334155' : '#0f1f33'}
                strokeWidth={i === 5 ? 1.4 : 1}
              />
            ))}
            {Array.from({ length: 9 }).map((_, i) => (
              <line
                key={`hy_${i}`}
                x1={0}
                y1={i * divH}
                x2={W}
                y2={i * divH}
                stroke={i === 4 ? '#334155' : '#0f1f33'}
                strokeWidth={i === 4 ? 1.4 : 1}
              />
            ))}

            {/* Trigger Level Line */}
            {scopeDisplayMode !== 'xy' && (
              <g>
                <line
                  x1={0}
                  y1={trigY}
                  x2={W}
                  y2={trigY}
                  stroke="#10b981"
                  strokeWidth={1}
                  strokeDasharray="4,4"
                />
                <text
                  x={W - 8}
                  y={trigY - 4}
                  textAnchor="end"
                  fill="#10b981"
                  fontSize={10}
                  fontFamily="monospace"
                >
                  TRIG {trigLevelV.toFixed(1)}V
                </text>
              </g>
            )}

            {scopeDisplayMode === 'xy' ? (
              <path d={xyPath} fill="none" stroke="#34d399" strokeWidth={2.5} />
            ) : (
              <>
                <path d={ch1Path} fill="none" stroke="#fbbf24" strokeWidth={2.4} />
                <path d={ch2Path} fill="none" stroke="#22d3ee" strokeWidth={2.4} />
                {scopeDisplayMode === 'math' && (
                  <path
                    d={mathPath}
                    fill="none"
                    stroke="#f472b6"
                    strokeWidth={2}
                    strokeDasharray="5,3"
                  />
                )}
              </>
            )}
          </svg>
        </div>

        {/* Oscilloscope Knobs / Controls */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 rounded-xl border border-slate-700/80 bg-slate-900/70 p-3">
          <div>
            <label className="block text-[10px] font-bold uppercase tracking-wider text-amber-400 mb-1">
              CH1 Scale (V/div)
            </label>
            <input
              type="number"
              min={0.1}
              step={0.5}
              value={ch1Scale}
              onChange={(e) =>
                onUpdateProperty(activeComp.id, 'ch1_scale_v', Math.max(0.1, Number(e.target.value)))
              }
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs font-mono text-slate-100"
            />
          </div>
          <div>
            <label className="block text-[10px] font-bold uppercase tracking-wider text-cyan-400 mb-1">
              CH2 Scale (V/div)
            </label>
            <input
              type="number"
              min={0.1}
              step={0.5}
              value={ch2Scale}
              onChange={(e) =>
                onUpdateProperty(activeComp.id, 'ch2_scale_v', Math.max(0.1, Number(e.target.value)))
              }
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs font-mono text-slate-100"
            />
          </div>
          <div>
            <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">
              Timebase (ms/div)
            </label>
            <input
              type="number"
              min={0.05}
              step={1}
              value={timebaseMs}
              onChange={(e) =>
                onUpdateProperty(activeComp.id, 'timebase_ms', Math.max(0.05, Number(e.target.value)))
              }
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs font-mono text-slate-100"
            />
          </div>
          <div>
            <label className="block text-[10px] font-bold uppercase tracking-wider text-emerald-400 mb-1">
              Trigger Level (V)
            </label>
            <input
              type="number"
              step={0.2}
              value={trigLevelV}
              onChange={(e) =>
                onUpdateProperty(activeComp.id, 'trig_level_v', Number(e.target.value))
              }
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs font-mono text-slate-100"
            />
          </div>
        </div>
      </div>
    );
  };

  // ── 3. FUNCTION GENERATOR (`XFG1`) & OSCILLATORS (`ne555_timer`, `crystal_osc`, `clock_generator`, `ac_source`) ──
  const renderOscillatorPanel = () => {
    const synth = synthesizeOscillatorWaveform(activeComp, simState, 200);
    const W = 720;
    const H = 280;
    const padL = 54;
    const padR = 24;
    const padT = 22;
    const padB = 34;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;

    const yMax = Math.max(synth.vPeakPos + 1, 5);
    const yMin = Math.min(synth.vPeakNeg - 1, -1);
    const ySpan = Math.max(1e-3, yMax - yMin);

    const totalT = synth.samples[synth.samples.length - 1]?.tMs ?? 1;
    const toX = (tMs: number) => padL + (tMs / Math.max(1e-9, totalT)) * plotW;
    const toY = (v: number) => padT + (1 - (v - yMin) / ySpan) * plotH;

    const mainPath = synth.samples
      .map((s, i) => `${i === 0 ? 'M' : 'L'}${toX(s.tMs).toFixed(1)},${toY(s.vOut).toFixed(1)}`)
      .join(' ');
    const auxPath =
      synth.auxLabel != null
        ? synth.samples
            .map(
              (s, i) =>
                `${i === 0 ? 'M' : 'L'}${toX(s.tMs).toFixed(1)},${toY(s.vAux ?? 0).toFixed(1)}`
            )
            .join(' ')
        : null;

    return (
      <div className="space-y-4" data-testid="virtual-instrument-oscillator">
        {/* Metrics Cards */}
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
          <div className="rounded-lg border border-slate-700 bg-slate-900/90 p-2.5">
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
              Frequency (f)
            </div>
            <div className="text-lg font-mono font-bold text-amber-400">
              {formatFreq(synth.freqHz)}
            </div>
            <div className="text-[10px] font-mono text-slate-400">
              ω = {(2 * Math.PI * synth.freqHz).toFixed(1)} rad/s
            </div>
          </div>

          <div className="rounded-lg border border-slate-700 bg-slate-900/90 p-2.5">
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
              Period (T = 1/f)
            </div>
            <div className="text-lg font-mono font-bold text-cyan-300">
              {synth.periodMs >= 1
                ? `${synth.periodMs.toFixed(2)} ms`
                : `${(synth.periodMs * 1000).toFixed(2)} µs`}
            </div>
            <div className="text-[10px] font-mono text-slate-400">
              Duty: {synth.dutyPct.toFixed(1)}%
            </div>
          </div>

          <div className="rounded-lg border border-slate-700 bg-slate-900/90 p-2.5">
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
              Peak Envelope
            </div>
            <div className="text-sm font-mono font-bold text-emerald-400">
              +Vpk: {synth.vPeakPos.toFixed(2)} V
            </div>
            <div className="text-sm font-mono font-bold text-rose-400">
              -Vpk: {synth.vPeakNeg.toFixed(2)} V
            </div>
          </div>

          <div className="rounded-lg border border-slate-700 bg-slate-900/90 p-2.5">
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
              Vpp & True RMS
            </div>
            <div className="text-sm font-mono font-bold text-slate-100">
              Vpp: {(synth.vPeakPos - synth.vPeakNeg).toFixed(2)} V
            </div>
            <div className="text-sm font-mono font-bold text-amber-300">
              Vrms: {synth.vRms.toFixed(2)} V
            </div>
          </div>

          <div className="rounded-lg border border-slate-700 bg-slate-900/90 p-2.5">
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
              Live Instantaneous Output
            </div>
            <div className="text-lg font-mono font-bold text-emerald-400">
              {(simState?.voltage ?? simState?.measuredValue ?? synth.vPeakPos).toFixed(3)} V
            </div>
            <div className="text-[10px] font-mono text-slate-400">{synth.waveformLabel}</div>
          </div>
        </div>

        {/* Synthesized Multi-Cycle Waveform Screen */}
        <div className="rounded-xl border border-slate-700 bg-[#050b14] p-3 shadow-inner">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
            <div className="flex items-center gap-3">
              <span className="inline-flex items-center gap-1.5 text-xs font-mono font-bold text-amber-400">
                <span className="w-2.5 h-2.5 rounded-full bg-amber-400 inline-block" />
                Output Waveform v(t) — {synth.waveformLabel}
              </span>
              {synth.auxLabel && (
                <span className="inline-flex items-center gap-1.5 text-xs font-mono font-bold text-cyan-400">
                  <span className="w-2.5 h-0.5 bg-cyan-400 inline-block" />
                  {synth.auxLabel}
                </span>
              )}
            </div>
            <div className="text-[11px] font-mono text-slate-400">
              2.5 Cycles Synthesized ({totalT.toFixed(2)} ms Window)
            </div>
          </div>

          <svg
            viewBox={`0 0 ${W} ${H}`}
            className="w-full h-64 select-none"
            data-testid="oscillator-waveform-svg"
          >
            <rect
              x={padL}
              y={padT}
              width={plotW}
              height={plotH}
              fill="#07111e"
              stroke="#1e293b"
              strokeWidth={1.2}
            />

            {/* Voltage Grid Lines */}
            {[0, 0.25, 0.5, 0.75, 1].map((frac, idx) => {
              const y = padT + frac * plotH;
              const vVal = yMax - frac * ySpan;
              return (
                <g key={idx}>
                  <line
                    x1={padL}
                    y1={y}
                    x2={padL + plotW}
                    y2={y}
                    stroke="#1e293b"
                    strokeDasharray="3,3"
                  />
                  <text
                    x={padL - 8}
                    y={y + 4}
                    textAnchor="end"
                    fill="#94a3b8"
                    fontSize={10}
                    fontFamily="monospace"
                  >
                    {vVal.toFixed(1)}V
                  </text>
                </g>
              );
            })}

            {/* 0V Axis Line */}
            {yMin <= 0 && yMax >= 0 && (
              <line
                x1={padL}
                y1={toY(0)}
                x2={padL + plotW}
                y2={toY(0)}
                stroke="#475569"
                strokeWidth={1.2}
              />
            )}

            {/* 1 Period T marker */}
            <line
              x1={toX(synth.periodMs)}
              y1={padT}
              x2={toX(synth.periodMs)}
              y2={padT + plotH}
              stroke="#38bdf8"
              strokeDasharray="4,4"
              strokeWidth={1}
            />
            <text
              x={toX(synth.periodMs)}
              y={padT + plotH + 16}
              textAnchor="middle"
              fill="#38bdf8"
              fontSize={10}
              fontFamily="monospace"
            >
              T = {synth.periodMs.toFixed(2)} ms
            </text>

            {/* Aux Trace (e.g. 555 Capacitor Vc(t)) */}
            {auxPath && (
              <path
                d={auxPath}
                fill="none"
                stroke="#22d3ee"
                strokeWidth={2}
                strokeDasharray="5,3"
              />
            )}

            {/* Primary Output Waveform Trace */}
            <path d={mainPath} fill="none" stroke="#f59e0b" strokeWidth={2.6} />
          </svg>
        </div>

        {/* Function Generator / Oscillator Front-Panel Controls */}
        {activeComp.type === 'function_generator' && (
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 rounded-xl border border-slate-700/80 bg-slate-900/70 p-3">
            <div>
              <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                Waveform Shape
              </label>
              <select
                value={String(activeComp.properties.waveform ?? 'sine')}
                onChange={(e) => onUpdateProperty(activeComp.id, 'waveform', e.target.value)}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs font-mono text-slate-100"
              >
                <option value="sine">Sine Wave</option>
                <option value="square">Square Wave</option>
                <option value="triangle">Triangle Wave</option>
                <option value="sawtooth">Sawtooth Wave</option>
              </select>
            </div>
            <div>
              <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                Frequency (Hz)
              </label>
              <input
                type="number"
                min={0.1}
                step={10}
                value={Number(activeComp.properties.freq_hz ?? 1000)}
                onChange={(e) =>
                  onUpdateProperty(activeComp.id, 'freq_hz', Math.max(0.1, Number(e.target.value)))
                }
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs font-mono text-slate-100"
              />
            </div>
            <div>
              <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                Amplitude (Vpk)
              </label>
              <input
                type="number"
                min={0.1}
                step={0.5}
                value={Number(activeComp.properties.amplitude_v ?? 5)}
                onChange={(e) =>
                  onUpdateProperty(
                    activeComp.id,
                    'amplitude_v',
                    Math.max(0.05, Number(e.target.value))
                  )
                }
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs font-mono text-slate-100"
              />
            </div>
            <div>
              <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                DC Offset (V)
              </label>
              <input
                type="number"
                step={0.5}
                value={Number(activeComp.properties.offset_v ?? 0)}
                onChange={(e) =>
                  onUpdateProperty(activeComp.id, 'offset_v', Number(e.target.value))
                }
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs font-mono text-slate-100"
              />
            </div>
            <div>
              <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                Duty Cycle (%)
              </label>
              <input
                type="number"
                min={1}
                max={99}
                step={5}
                value={Number(activeComp.properties.duty_pct ?? 50)}
                onChange={(e) =>
                  onUpdateProperty(
                    activeComp.id,
                    'duty_pct',
                    Math.min(99, Math.max(1, Number(e.target.value)))
                  )
                }
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs font-mono text-slate-100"
              />
            </div>
          </div>
        )}

        {activeComp.type === 'ne555_timer' && (
          <div className="grid grid-cols-3 gap-3 rounded-xl border border-slate-700/80 bg-slate-900/70 p-3">
            <div>
              <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                R1 Timing Resistor (Ω)
              </label>
              <input
                type="number"
                min={100}
                step={500}
                value={Number(activeComp.properties.r1_ohm ?? 1000)}
                onChange={(e) =>
                  onUpdateProperty(activeComp.id, 'r1_ohm', Math.max(10, Number(e.target.value)))
                }
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs font-mono text-slate-100"
              />
            </div>
            <div>
              <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                R2 Timing Resistor (Ω)
              </label>
              <input
                type="number"
                min={100}
                step={1000}
                value={Number(activeComp.properties.r2_ohm ?? 10000)}
                onChange={(e) =>
                  onUpdateProperty(activeComp.id, 'r2_ohm', Math.max(10, Number(e.target.value)))
                }
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs font-mono text-slate-100"
              />
            </div>
            <div>
              <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                Timing Capacitor C (µF)
              </label>
              <input
                type="number"
                min={0.01}
                step={1}
                value={Number(activeComp.properties.c_uf ?? 10)}
                onChange={(e) =>
                  onUpdateProperty(activeComp.id, 'c_uf', Math.max(0.001, Number(e.target.value)))
                }
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs font-mono text-slate-100"
              />
            </div>
          </div>
        )}
      </div>
    );
  };

  // ── 4. 4-CHANNEL LOGIC ANALYZER (`XLA1`) & WORD GENERATOR (`XWG1`) ─────────
  const renderLogicAnalyzerPanel = () => {
    const activeNibble = Math.max(
      0,
      Math.min(
        15,
        Number(
          simState?.count ??
            parseInt(String(activeComp.properties.pattern_hex ?? 'A'), 16) ??
            10
        )
      )
    );
    const mode = String(activeComp.properties.mode ?? 'counter');
    const W = 720;
    const H = 260;
    const padL = 74;
    const padR = 24;
    const stepW = (W - padL - padR) / 16;

    // Build 16 clock steps of 4-bit words ending or centered on activeNibble
    const words: number[] = Array.from({ length: 16 }, (_, stepIdx) => {
      if (activeComp.type === 'word_generator' && mode === 'shift') {
        return 1 << (stepIdx % 4);
      }
      if (activeComp.type === 'word_generator' && mode === 'static') {
        return activeNibble;
      }
      return (activeNibble + stepIdx) & 0xf;
    });

    const laneColors = ['#34d399', '#38bdf8', '#fbbf24', '#f472b6'];

    return (
      <div className="space-y-4" data-testid="virtual-instrument-logic-analyzer">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          <div className="rounded-lg border border-slate-700 bg-slate-900/90 p-2.5">
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
              Active Bus Word (Hex)
            </div>
            <div className="text-lg font-mono font-bold text-emerald-400">
              0x{activeNibble.toString(16).toUpperCase()}
            </div>
            <div className="text-[10px] font-mono text-slate-400">
              Decimal: {activeNibble}
            </div>
          </div>

          <div className="rounded-lg border border-slate-700 bg-slate-900/90 p-2.5">
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
              Binary Bus [D3 D2 D1 D0]
            </div>
            <div className="text-lg font-mono font-bold text-cyan-300">
              {activeNibble.toString(2).padStart(4, '0')}
            </div>
            <div className="text-[10px] font-mono text-slate-400">
              4-Bit Parallel Logic Bus
            </div>
          </div>

          <div className="rounded-lg border border-slate-700 bg-slate-900/90 p-2.5">
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
              Logic Threshold / Vdd
            </div>
            <div className="text-lg font-mono font-bold text-amber-400">
              {Number(activeComp.properties.threshold_v ?? activeComp.properties.voltage ?? 2.5).toFixed(1)} V
            </div>
            <div className="text-[10px] font-mono text-slate-400">TTL / CMOS Compatible</div>
          </div>

          <div className="rounded-lg border border-slate-700 bg-slate-900/90 p-2.5">
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
              Live Channel Voltages
            </div>
            <div className="text-xs font-mono text-slate-200 mt-1">
              {[0, 1, 2, 3]
                .map((b) => `D${b}:${((activeNibble >> b) & 1) ? 'H' : 'L'}`)
                .join(' · ')}
            </div>
          </div>
        </div>

        {/* 16-Step 4-Channel Logic Timing Diagram */}
        <div className="rounded-xl border border-slate-700 bg-[#050b14] p-3 shadow-inner">
          <svg
            viewBox={`0 0 ${W} ${H}`}
            className="w-full h-64 select-none"
            data-testid="logic-analyzer-timing-svg"
          >
            <rect width={W} height={H} fill="#050b14" />

            {/* Vertical Step Guides & Hex Bus Decode Header */}
            {words.map((w, step) => {
              const x = padL + step * stepW;
              return (
                <g key={step}>
                  <line
                    x1={x}
                    y1={20}
                    x2={x}
                    y2={H - 20}
                    stroke="#1e293b"
                    strokeDasharray="2,2"
                  />
                  <rect
                    x={x + 2}
                    y={10}
                    width={stepW - 4}
                    height={18}
                    rx={3}
                    fill={step === 0 ? '#065f46' : '#0f172a'}
                    stroke={step === 0 ? '#10b981' : '#334155'}
                  />
                  <text
                    x={x + stepW / 2}
                    y={23}
                    textAnchor="middle"
                    fill={step === 0 ? '#6ee7b7' : '#e2e8f0'}
                    fontSize={10}
                    fontFamily="monospace"
                    fontWeight="bold"
                  >
                    0x{w.toString(16).toUpperCase()}
                  </text>
                </g>
              );
            })}

            {/* D0..D3 Digital Timing Lanes */}
            {[0, 1, 2, 3].map((bit) => {
              const laneTop = 44 + bit * 48;
              const yHigh = laneTop + 6;
              const yLow = laneTop + 32;
              const color = laneColors[bit];

              let dPath = '';
              words.forEach((w, step) => {
                const bitVal = (w >> bit) & 1;
                const x1 = padL + step * stepW;
                const x2 = x1 + stepW;
                const y = bitVal ? yHigh : yLow;
                if (step === 0) {
                  dPath += `M ${x1} ${y} L ${x2} ${y}`;
                } else {
                  const prevVal = (words[step - 1] >> bit) & 1;
                  const prevY = prevVal ? yHigh : yLow;
                  if (prevY !== y) {
                    dPath += ` L ${x1} ${y}`;
                  }
                  dPath += ` L ${x2} ${y}`;
                }
              });

              return (
                <g key={bit}>
                  <text
                    x={16}
                    y={laneTop + 23}
                    fill={color}
                    fontSize={12}
                    fontFamily="monospace"
                    fontWeight="bold"
                  >
                    CH D{bit}
                  </text>
                  <line
                    x1={padL}
                    y1={yLow}
                    x2={W - padR}
                    y2={yLow}
                    stroke="#0f172a"
                    strokeWidth={1}
                  />
                  <path d={dPath} fill="none" stroke={color} strokeWidth={2.4} />
                </g>
              );
            })}
          </svg>
        </div>
      </div>
    );
  };

  // ── 5. UNIVERSAL METER / SENSOR / ACTUATOR TELEMETRY & FFT INSPECTOR ───────
  const renderUniversalTelemetryPanel = () => {
    const val = Number(
      simState?.measuredValue ??
        simState?.reading ??
        simState?.voltage ??
        simState?.currentA ??
        simState?.pressureA ??
        simState?.flowRate ??
        0
    );
    const W = 720;
    const H = 240;

    // Extract recent history from telemetrySeries or synthesize steady-state + ripple
    const recentVals = telemetrySeries
      .slice(-80)
      .map((pt) => {
        const direct =
          pt.measuredValue ?? pt.voltage ?? pt.currentA ?? pt.pressure ?? pt.flow;
        if (Number.isFinite(direct)) return Number(direct);
        return val;
      });
    const series =
      recentVals.length >= 6
        ? recentVals
        : Array.from({ length: 80 }, (_, i) => val + 0.05 * val * Math.sin((i / 80) * Math.PI * 4));

    const minV = Math.min(...series, val - 1);
    const maxV = Math.max(...series, val + 1);
    const span = Math.max(1e-3, maxV - minV);

    const path = series
      .map((v, i) => {
        const x = 48 + (i / Math.max(1, series.length - 1)) * (W - 72);
        const y = 20 + (1 - (v - minV) / span) * (H - 48);
        return `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ');

    return (
      <div className="space-y-4" data-testid="virtual-instrument-universal-meter">
        <div className="grid grid-cols-3 gap-3">
          <div className="rounded-lg border border-slate-700 bg-slate-900/90 p-3">
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
              Live Reading
            </div>
            <div className="text-xl font-mono font-bold text-emerald-400">
              {val.toFixed(3)}
            </div>
          </div>
          <div className="rounded-lg border border-slate-700 bg-slate-900/90 p-3">
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
              Minimum
            </div>
            <div className="text-xl font-mono font-bold text-cyan-400">
              {Math.min(...series).toFixed(3)}
            </div>
          </div>
          <div className="rounded-lg border border-slate-700 bg-slate-900/90 p-3">
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
              Maximum
            </div>
            <div className="text-xl font-mono font-bold text-amber-400">
              {Math.max(...series).toFixed(3)}
            </div>
          </div>
        </div>

        <div className="rounded-xl border border-slate-700 bg-[#050b14] p-3">
          <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-56">
            <rect x={48} y={20} width={W - 72} height={H - 48} fill="#07111e" stroke="#1e293b" />
            <path d={path} fill="none" stroke="#38bdf8" strokeWidth={2.5} />
          </svg>
        </div>
      </div>
    );
  };

  const isBode = activeComp.type === 'bode_plotter';
  const isScope2Ch = activeComp.type === 'oscilloscope_2ch';
  const isLogic =
    activeComp.type === 'logic_analyzer' || activeComp.type === 'word_generator';
  const isOscillator =
    activeComp.type === 'function_generator' ||
    activeComp.type === 'ac_source' ||
    activeComp.type === 'ne555_timer' ||
    activeComp.type === 'crystal_osc' ||
    activeComp.type === 'clock_generator';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 backdrop-blur-sm p-4"
      data-testid="virtual-instrument-modal"
    >
      <div className="relative flex flex-col w-full max-w-4xl max-h-[90vh] rounded-2xl border border-slate-700 bg-slate-900 text-slate-100 shadow-2xl overflow-hidden">
        {/* Modal Header */}
        <div className="flex items-center justify-between border-b border-slate-800 bg-slate-950/90 px-5 py-3.5">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-cyan-500/15 border border-cyan-500/40 text-cyan-400">
              <Activity size={18} />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-bold tracking-wide text-slate-100">
                  Virtual Instrument Inside-Graph & Front Panel
                </h2>
                <span className="rounded bg-cyan-500/15 px-2 py-0.5 text-[10px] font-mono font-bold text-cyan-300 border border-cyan-500/30">
                  {activeComp.name || activeComp.id} · {def?.name ?? activeComp.type}
                </span>
              </div>
              <p className="text-[11px] text-slate-400">
                Inspect live internal graphs, frequency response curves, dual-channel waveforms, and oscillator outputs
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {onOpenInScope && (
              <button
                type="button"
                onClick={() => onOpenInScope(activeComp.id, 'time')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-500/40 bg-cyan-500/15 px-3 py-1.5 text-xs font-semibold text-cyan-300 hover:bg-cyan-500/25 transition-colors"
                title="Also dock this signal in the 4-Channel Bottom Oscilloscope"
              >
                <LineChart size={13} />
                Dock in 4-Ch Scope
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              data-testid="close-virtual-instrument-modal-btn"
              className="rounded-lg border border-slate-700 bg-slate-800/80 p-1.5 text-slate-400 hover:text-white hover:bg-slate-700"
            >
              <X size={16} />
            </button>
          </div>
        </div>

        {/* Quick Instrument Switcher Tabs */}
        {instrumentComponents.length > 1 && (
          <div className="flex items-center gap-1.5 overflow-x-auto border-b border-slate-800 bg-slate-900/95 px-5 py-2">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 mr-1">
              Instruments & Sources:
            </span>
            {instrumentComponents.map((inst) => {
              const active = inst.id === activeComp.id;
              return (
                <button
                  key={inst.id}
                  type="button"
                  onClick={() => {
                    setHoverIdx(null);
                    onSelectCompId(inst.id);
                  }}
                  data-testid={`instrument-tab-${inst.id}`}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-mono font-semibold transition-colors shrink-0 ${
                    active
                      ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/50'
                      : 'bg-slate-800/70 text-slate-400 border border-slate-700/60 hover:text-slate-200'
                  }`}
                >
                  <span>{inst.name || inst.id}</span>
                  <span className="text-[10px] opacity-75">({inst.type})</span>
                </button>
              );
            })}
          </div>
        )}

        {/* Main Instrument Body */}
        <div className="flex-1 overflow-y-auto p-5">
          {isBode
            ? renderBodePlotterPanel()
            : isScope2Ch
              ? renderOscilloscope2ChPanel()
              : isOscillator
                ? renderOscillatorPanel()
                : isLogic
                  ? renderLogicAnalyzerPanel()
                  : renderUniversalTelemetryPanel()}
        </div>
      </div>
    </div>
  );
};
