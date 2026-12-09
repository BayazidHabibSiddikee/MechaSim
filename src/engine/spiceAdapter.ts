import { CircuitComponent, CircuitConnection, CircuitData } from '../types/circuit';
import { MCU_TYPES, SYMBOL_MAP } from '../symbols/catalog';
import {
  extractUnifiedEcadGraph,
  getComponentElectricalValue,
  parseEngineeringValue,
} from '../core/ecad/ecadNetlist';
import {
  SpiceAnalysisDirective,
  SpiceAnalysisKind,
  SpiceIntegrationMethod,
  SpiceMnaResult,
  SpiceMnaSolveOptions,
  SpiceSweepTraceSeries,
  solveSpiceDeck,
} from './spiceMnaSolver';
import type {
  SpiceWorkerOutgoingMessage,
  SpiceWorkerRequestMessage,
} from './spiceWorker';

export interface SpiceEditorAnalysisConfig {
  kind: SpiceAnalysisKind;
  // .DC Sweep
  sweepSourceRef: string;
  dcStart: number;
  dcStop: number;
  dcStep: number;
  // .AC Small-Signal
  acStartHz: number;
  acStopHz: number;
  acPointsPerDec: number;
  // .TRAN Time-Domain
  tranStepMs: number;
  tranStopMs: number;
  tranMaxStepUs: number;
  useInitialConditions: boolean;
  integrationMethod: SpiceIntegrationMethod;
  tranSourceMode: 'step' | 'steady';
  saveOperatingPoint: boolean;
  // Ambient temperature
  tempC: number;
}

export function createDefaultSpiceAnalysisConfig(): SpiceEditorAnalysisConfig {
  return {
    kind: 'tran',
    sweepSourceRef: '',
    dcStart: 0,
    dcStop: 12,
    dcStep: 0.25,
    acStartHz: 1,
    acStopHz: 1_000_000,
    acPointsPerDec: 20,
    tranStepMs: 0.2,
    tranStopMs: 20,
    tranMaxStepUs: 0,
    useInitialConditions: false,
    integrationMethod: 'auto',
    tranSourceMode: 'step',
    saveOperatingPoint: false,
    tempC: 27,
  };
}

export interface SpiceCompElementMapping {
  compId: string;
  compName: string;
  compType: string;
  primaryRef: string;
  allRefs: string[];
  pinToNode: Record<string, string>;
  directionNote: string;
}

export interface UnifiedSpiceBuildResult {
  deckText: string;
  circuitHash: string;
  elementCount: number;
  netCount: number;
  filteredFluidCount: number;
  connIdToSpiceNet: Record<string, string>;
  spiceNetToConnIds: Record<string, string[]>;
  compMap: Record<string, SpiceCompElementMapping>;
  availableSourceRefs: string[];
  warnings: string[];
}

export interface TraceMeasurementSummary {
  count: number;
  dcValue: number;
  min: number;
  max: number;
  avg: number;
  rms: number;
  peakToPeak: number;
  startValue: number;
  endValue: number;
  bandwidth3dBHz: number | null;
}

export interface SpiceSimulationRunResult {
  result: SpiceMnaResult;
  build: UnifiedSpiceBuildResult;
  circuitHash: string;
  config: SpiceEditorAnalysisConfig;
  elapsedMs: number;
}

export interface SpiceRunCallbacks {
  signal?: AbortSignal;
  onProgress?: (percent: number) => void;
  savedOpNodeVoltages?: Record<string, number>;
}

function sanitizeSpiceIdentifier(raw: string, fallback: string): string {
  const cleaned = raw.trim().replace(/[^A-Za-z0-9_]/g, '_');
  return cleaned || fallback;
}

function toSpiceNetName(rawNet: string | undefined, fallbackNode: string): string {
  if (!rawNet) return fallbackNode;
  const upper = rawNet.trim().toUpperCase();
  if (upper === 'GND' || upper === '0V' || upper === '0') return '0';
  return sanitizeSpiceIdentifier(rawNet, fallbackNode);
}

/**
 * Computes a fast deterministic signature of the active electrical circuit topology & parameters
 * (shared cleanly between 2D schematic and 3D Digital Twin views).
 */
export function computeElectricalCircuitHash(
  components: CircuitComponent[],
  connections: CircuitConnection[]
): string {
  const parts = components
    .map((c) => {
      const pStr = Object.entries(c.properties || {})
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([k, v]) => `${k}=${String(v)}`)
        .join(',');
      return `${c.id}:${c.type}:${c.name}:${pStr}`;
    })
    .sort()
    .join('|');
  const wires = connections
    .map((w) => `${w.id}:${w.from_component}.${w.from_port}->${w.to_component}.${w.to_port}`)
    .sort()
    .join('|');
  const full = `${parts}##${wires}`;
  let h = 2166136261;
  for (let i = 0; i < full.length; i++) {
    h ^= full.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

export function formatSiUnit(value: number, unit: string): string {
  if (!Number.isFinite(value)) return `0 ${unit}`;
  const abs = Math.abs(value);
  if (abs === 0) return `0.00 ${unit}`;
  if (unit === 'dB' || unit === '°' || unit === 'deg' || unit === '%') {
    return `${value.toFixed(2)} ${unit}`;
  }
  // If unit already has milli prefix ('mA' or 'ms') normalize to base first
  let baseVal = value;
  let baseUnit = unit;
  if (unit === 'mA') {
    baseVal = value * 1e-3;
    baseUnit = 'A';
  } else if (unit === 'ms') {
    baseVal = value * 1e-3;
    baseUnit = 's';
  }
  const bAbs = Math.abs(baseVal);
  if (bAbs >= 1e6) return `${(baseVal / 1e6).toFixed(2)} M${baseUnit}`;
  if (bAbs >= 1e3) return `${(baseVal / 1e3).toFixed(2)} k${baseUnit}`;
  if (bAbs >= 1) return `${baseVal.toFixed(3)} ${baseUnit}`;
  if (bAbs >= 1e-3) return `${(baseVal * 1e3).toFixed(2)} m${baseUnit}`;
  if (bAbs >= 1e-6) return `${(baseVal * 1e6).toFixed(2)} µ${baseUnit}`;
  return `${(baseVal * 1e9).toFixed(2)} n${baseUnit}`;
}

export function computeTraceMeasurements(
  xValues: number[],
  values: number[],
  isAcLog = false
): TraceMeasurementSummary {
  const n = values.length;
  if (n === 0) {
    return {
      count: 0,
      dcValue: 0,
      min: 0,
      max: 0,
      avg: 0,
      rms: 0,
      peakToPeak: 0,
      startValue: 0,
      endValue: 0,
      bandwidth3dBHz: null,
    };
  }
  let min = Infinity;
  let max = -Infinity;
  let sum = 0;
  let sqSum = 0;
  for (let i = 0; i < n; i++) {
    const v = values[i];
    if (v < min) min = v;
    if (v > max) max = v;
    sum += v;
    sqSum += v * v;
  }
  const avg = sum / n;
  const rms = Math.sqrt(sqSum / n);

  // For AC Bode traces (values in dB or mag), calculate -3 dB crossing relative to passband peak
  let bandwidth3dBHz: number | null = null;
  if (isAcLog && n >= 2 && xValues.length === n) {
    const targetDb = max - 3.0103;
    for (let i = 1; i < n; i++) {
      const prev = values[i - 1];
      const curr = values[i];
      if ((prev >= targetDb && curr < targetDb) || (prev <= targetDb && curr > targetDb)) {
        const frac = (targetDb - prev) / (curr - prev || 1e-9);
        const f0 = xValues[i - 1];
        const f1 = xValues[i];
        bandwidth3dBHz = f0 + frac * (f1 - f0);
        break;
      }
    }
  }

  return {
    count: n,
    dcValue: values[0],
    min,
    max,
    avg,
    rms,
    peakToPeak: max - min,
    startValue: values[0],
    endValue: values[n - 1],
    bandwidth3dBHz,
  };
}

export interface ExtendedTraceMeasurements extends TraceMeasurementSummary {
  riseTimeMs: number | null;
  fallTimeMs: number | null;
  frequencyHz: number | null;
  periodMs: number | null;
  avgPowerW: number | null;
  peakPowerW: number | null;
  energyJ: number | null;
}

export function computeExtendedTraceMeasurements(
  xValues: number[],
  xUnit: string,
  trace: SpiceSweepTraceSeries,
  pairedVoltageTrace?: SpiceSweepTraceSeries,
  isAcLog = false
): ExtendedTraceMeasurements {
  const base = computeTraceMeasurements(xValues, isAcLog && trace.magDb ? trace.magDb : trace.values, isAcLog);
  const vals = trace.values;
  const n = vals.length;
  let riseTimeMs: number | null = null;
  let fallTimeMs: number | null = null;
  let frequencyHz: number | null = null;
  let periodMs: number | null = null;
  let avgPowerW: number | null = null;
  let peakPowerW: number | null = null;
  let energyJ: number | null = null;

  if (!isAcLog && xUnit === 'ms' && n >= 4 && xValues.length === n) {
    const span = base.max - base.min;
    if (span > 1e-6) {
      const y10 = base.min + 0.1 * span;
      const y50 = base.min + 0.5 * span;
      const y90 = base.min + 0.9 * span;

      const findCrossingTime = (yLo: number, yHi: number, rising: boolean): number | null => {
        let tStartCross: number | null = null;
        for (let i = 1; i < n; i++) {
          const prev = vals[i - 1];
          const curr = vals[i];
          const dt = xValues[i] - xValues[i - 1];
          if (rising) {
            if (tStartCross === null && prev < yLo && curr >= yLo) {
              const frac = (yLo - prev) / (curr - prev || 1e-12);
              tStartCross = xValues[i - 1] + frac * dt;
            }
            if (tStartCross !== null && prev < yHi && curr >= yHi) {
              const frac = (yHi - prev) / (curr - prev || 1e-12);
              const tEnd = xValues[i - 1] + frac * dt;
              if (tEnd >= tStartCross) return tEnd - tStartCross;
            }
          } else {
            if (tStartCross === null && prev > yHi && curr <= yHi) {
              const frac = (yHi - prev) / (curr - prev || 1e-12);
              tStartCross = xValues[i - 1] + frac * dt;
            }
            if (tStartCross !== null && prev > yLo && curr <= yLo) {
              const frac = (yLo - prev) / (curr - prev || 1e-12);
              const tEnd = xValues[i - 1] + frac * dt;
              if (tEnd >= tStartCross) return tEnd - tStartCross;
            }
          }
        }
        return null;
      };

      riseTimeMs = findCrossingTime(y10, y90, true);
      fallTimeMs = findCrossingTime(y10, y90, false);

      const risingCrossTimes: number[] = [];
      for (let i = 1; i < n; i++) {
        const prev = vals[i - 1];
        const curr = vals[i];
        if (prev < y50 && curr >= y50) {
          const frac = (y50 - prev) / (curr - prev || 1e-12);
          risingCrossTimes.push(xValues[i - 1] + frac * (xValues[i] - xValues[i - 1]));
        }
      }
      if (risingCrossTimes.length >= 2) {
        const periods: number[] = [];
        for (let k = 1; k < risingCrossTimes.length; k++) {
          const p = risingCrossTimes[k] - risingCrossTimes[k - 1];
          if (p > 1e-9) periods.push(p);
        }
        if (periods.length > 0) {
          const avgPeriodMs = periods.reduce((a, b) => a + b, 0) / periods.length;
          periodMs = avgPeriodMs;
          frequencyHz = 1000 / avgPeriodMs;
        }
      }
    }

    if (
      trace.targetType === 'branch_current' &&
      pairedVoltageTrace &&
      pairedVoltageTrace.values.length === n
    ) {
      let totalEnergyJ = 0;
      let maxAbsP = 0;
      const totalDurS = Math.max(1e-12, (xValues[n - 1] - xValues[0]) * 1e-3);
      for (let i = 0; i < n; i++) {
        const pW = pairedVoltageTrace.values[i] * (vals[i] * 1e-3);
        if (Math.abs(pW) > maxAbsP) maxAbsP = Math.abs(pW);
        if (i > 0) {
          const pPrevW = pairedVoltageTrace.values[i - 1] * (vals[i - 1] * 1e-3);
          const dtS = (xValues[i] - xValues[i - 1]) * 1e-3;
          totalEnergyJ += 0.5 * (pPrevW + pW) * dtS;
        }
      }
      energyJ = totalEnergyJ;
      avgPowerW = totalEnergyJ / totalDurS;
      peakPowerW = maxAbsP;
    }
  }

  return {
    ...base,
    riseTimeMs,
    fallTimeMs,
    frequencyHz,
    periodMs,
    avgPowerW,
    peakPowerW,
    energyJ,
  };
}

export interface ParsedSpiceDeckSummary {
  models: Array<{ name: string; type: string; definition: string }>;
  directives: string[];
  params: string[];
  subckts: string[];
}

export function inspectSpiceDeckDirectives(deckText: string): ParsedSpiceDeckSummary {
  const models: Array<{ name: string; type: string; definition: string }> = [];
  const directives: string[] = [];
  const params: string[] = [];
  const subckts: string[] = [];
  for (const raw of deckText.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('*')) continue;
    const mModel = /^\.MODEL\s+(\S+)\s+(\S+)\s*(.*)$/i.exec(line);
    if (mModel) {
      models.push({ name: mModel[1], type: mModel[2].toUpperCase(), definition: mModel[3] || '' });
    } else if (/^\.PARAM\b/i.test(line)) {
      params.push(line);
    } else if (/^\.SUBCKT\b/i.test(line)) {
      subckts.push(line);
    } else if (/^\.(OP|DC|AC|TRAN|OPT|OPTIONS|IC|NODESET)\b/i.test(line)) {
      directives.push(line);
    }
  }
  return { models, directives, params, subckts };
}

/**
 * Translates the shared 2D/3D circuit model into a unified SPICE netlist with complete
 * wire-to-net and component-to-element lookup tables for interactive circuit probing.
 */
export function buildUnifiedSpiceNetlist(
  circuitName: string,
  components: CircuitComponent[],
  connections: CircuitConnection[],
  config: SpiceEditorAnalysisConfig
): UnifiedSpiceBuildResult {
  const circuitData: CircuitData = {
    name: circuitName || 'MechaSim Circuit',
    components,
    connections,
  };
  const graph = extractUnifiedEcadGraph(circuitData);
  const circuitHash = computeElectricalCircuitHash(components, connections);
  const warnings: string[] = [];

  const connIdToSpiceNet: Record<string, string> = {};
  const spiceNetToConnIds: Record<string, string[]> = {};
  for (const net of graph.nets) {
    const spiceNet = toSpiceNetName(net.name, net.id);
    for (const c of net.connections) {
      connIdToSpiceNet[c.id] = spiceNet;
      if (!spiceNetToConnIds[spiceNet]) spiceNetToConnIds[spiceNet] = [];
      if (!spiceNetToConnIds[spiceNet].includes(c.id)) {
        spiceNetToConnIds[spiceNet].push(c.id);
      }
    }
  }

  let floatingSeq = 1;
  const counters = new Map<string, number>();
  const usedRefs = new Set<string>();
  const allocRef = (prefix: string, comp: CircuitComponent): string => {
    const tag = String(comp.properties?.tag ?? '').trim();
    if (tag && /^[A-Za-z0-9_]+$/.test(tag)) {
      const candidate = `${prefix}_${tag}`;
      if (!usedRefs.has(candidate)) {
        usedRefs.add(candidate);
        return candidate;
      }
    }
    let n = (counters.get(prefix) ?? 0) + 1;
    while (usedRefs.has(`${prefix}${n}`)) n++;
    counters.set(prefix, n);
    const ref = `${prefix}${n}`;
    usedRefs.add(ref);
    return ref;
  };

  const netFor = (compId: string, portLabel: string): string => {
    const raw = graph.endpointToNetName.get(`${compId}::${portLabel}`);
    return toSpiceNetName(raw, `NC_${floatingSeq++}`);
  };

  const hasExplicitDynamicSource = graph.electricalComponents.some(
    (c) => c.type === 'ac_source' || c.type === 'function_generator'
  );
  let acExcitationAssigned = false;

  const lines: string[] = [
    `* ${graph.title} - Unified MechaSim 2D/3D SPICE Netlist`,
    `* Hash: ${circuitHash} | Electrical Parts: ${graph.electricalComponents.length} | Filtered Fluid Parts: ${graph.filteredFluidCount}`,
  ];
  const modelLines: string[] = [];
  const emittedModels = new Set<string>();
  const compMap: Record<string, SpiceCompElementMapping> = {};
  const availableSourceRefs: string[] = [];
  let elementCount = 0;

  const addModelLine = (key: string, line: string) => {
    if (emittedModels.has(key)) return;
    emittedModels.add(key);
    modelLines.push(line);
  };

  const recordCompMapping = (
    comp: CircuitComponent,
    primaryRef: string,
    allRefs: string[],
    pinToNode: Record<string, string>,
    directionNote: string
  ) => {
    compMap[comp.id] = {
      compId: comp.id,
      compName: comp.name || comp.type,
      compType: comp.type,
      primaryRef,
      allRefs,
      pinToNode,
      directionNote,
    };
  };

  const formatDcSourceSpec = (dcV: number): string => {
    const acToken = !hasExplicitDynamicSource && !acExcitationAssigned ? ' AC 1' : '';
    if (acToken) acExcitationAssigned = true;
    if (
      config.kind === 'tran' &&
      config.tranSourceMode === 'step' &&
      !hasExplicitDynamicSource
    ) {
      const tDelayS = Math.max(1e-6, (config.tranStopMs * 1e-3) * 0.02);
      const tRiseS = Math.max(1e-7, (config.tranStopMs * 1e-3) * 0.002);
      const pwS = Math.max(1, config.tranStopMs * 0.01);
      return `DC ${dcV}V${acToken} PULSE(0 ${dcV} ${tDelayS.toExponential(2)} ${tRiseS.toExponential(2)} ${tRiseS.toExponential(2)} ${pwS} ${pwS * 2})`;
    }
    return `DC ${dcV}V${acToken}`;
  };

  for (const comp of graph.electricalComponents) {
    switch (comp.type) {
      case 'ground':
      case 'rail_0v': {
        recordCompMapping(comp, '', [], { GND: '0' }, '0V Global Reference');
        break;
      }

      case 'rail_24v': {
        const n = netFor(comp.id, 'T1');
        const posNode = n === '0' ? 'VCC_24V' : n;
        const ref = allocRef('V', comp);
        const spec = formatDcSourceSpec(24);
        lines.push(`${ref} ${posNode} 0 ${spec}`);
        availableSourceRefs.push(ref);
        elementCount++;
        recordCompMapping(comp, ref, [ref], { T1: posNode }, 'T1 -> 0V');
        break;
      }

      case 'dc_supply':
      case 'battery': {
        const v = Number(comp.properties?.voltage ?? 24);
        const nP = netFor(comp.id, '+');
        const nM = netFor(comp.id, '-');
        const ref = allocRef('V', comp);
        const spec = formatDcSourceSpec(v);
        lines.push(`${ref} ${nP} ${nM} ${spec}`);
        availableSourceRefs.push(ref);
        elementCount++;
        recordCompMapping(comp, ref, [ref], { '+': nP, '-': nM }, '+ -> -');
        break;
      }

      case 'ac_source': {
        const vRms = Number(comp.properties?.voltage ?? 24);
        const freqHz = Math.max(0.01, Number(comp.properties?.freq_hz ?? 50));
        const vPeak = Number((vRms * Math.SQRT2).toFixed(4));
        const nL = netFor(comp.id, 'L');
        const nN = netFor(comp.id, 'N');
        const ref = allocRef('V', comp);
        acExcitationAssigned = true;
        lines.push(`${ref} ${nL} ${nN} DC 0 AC 1 SIN(0 ${vPeak} ${freqHz} 0 0)`);
        availableSourceRefs.push(ref);
        elementCount++;
        recordCompMapping(comp, ref, [ref], { L: nL, N: nN }, 'L -> N');
        break;
      }

      case 'function_generator': {
        const amp = Number(comp.properties?.amplitude_v ?? 5);
        const offset = Number(comp.properties?.offset_v ?? 0);
        const freqHz = Math.max(0.01, Number(comp.properties?.freq_hz ?? 100));
        const waveform = String(comp.properties?.waveform ?? 'sine').toLowerCase();
        const duty = Math.max(5, Math.min(95, Number(comp.properties?.duty_pct ?? 50))) / 100;
        const nP = netFor(comp.id, '+');
        const nCom = netFor(comp.id, 'COM');
        const ref = allocRef('V', comp);
        acExcitationAssigned = true;
        if (waveform === 'square' || waveform === 'pulse') {
          const per = 1 / freqHz;
          const pw = per * duty;
          const tr = Math.max(1e-7, per * 0.01);
          lines.push(
            `${ref} ${nP} ${nCom} DC ${offset} AC 1 PULSE(${offset - amp} ${offset + amp} 0 ${tr.toExponential(2)} ${tr.toExponential(2)} ${pw.toExponential(2)} ${per.toExponential(2)})`
          );
        } else {
          lines.push(`${ref} ${nP} ${nCom} DC ${offset} AC 1 SIN(${offset} ${amp} ${freqHz} 0 0)`);
        }
        availableSourceRefs.push(ref);
        elementCount++;
        recordCompMapping(comp, ref, [ref], { '+': nP, COM: nCom }, '+ -> COM');
        break;
      }

      case 'resistor':
      case 'potentiometer':
      case 'thermistor_ntc':
      case 'photoresistor_ldr': {
        const n1 = netFor(comp.id, '1');
        const n2 = netFor(comp.id, '2');
        const ref = allocRef('R', comp);
        const val = getComponentElectricalValue(comp);
        lines.push(`${ref} ${n1} ${n2} ${val}`);
        elementCount++;
        recordCompMapping(comp, ref, [ref], { '1': n1, '2': n2 }, 'Pin 1 -> Pin 2');
        break;
      }

      case 'capacitor':
      case 'cap_electrolytic':
      case 'cap_variable': {
        const p1 = comp.type === 'cap_variable' ? '1' : '+';
        const p2 = comp.type === 'cap_variable' ? '2' : '-';
        const n1 = netFor(comp.id, p1);
        const n2 = netFor(comp.id, p2);
        const ref = allocRef('C', comp);
        const val = getComponentElectricalValue(comp);
        const icRaw = comp.properties?.ic;
        const icNum = icRaw !== undefined && icRaw !== '' ? Number(icRaw) : NaN;
        const icToken = Number.isFinite(icNum) ? ` IC=${icNum}` : '';
        lines.push(`${ref} ${n1} ${n2} ${val}${icToken}`);
        elementCount++;
        recordCompMapping(
          comp,
          ref,
          [ref],
          { [p1]: n1, [p2]: n2 },
          `Pin ${p1} -> Pin ${p2}`
        );
        break;
      }

      case 'inductor': {
        const n1 = netFor(comp.id, '1');
        const n2 = netFor(comp.id, '2');
        const ref = allocRef('L', comp);
        const val = getComponentElectricalValue(comp);
        const icRaw = comp.properties?.ic;
        const icNum = icRaw !== undefined && icRaw !== '' ? Number(icRaw) : NaN;
        const icToken = Number.isFinite(icNum) ? ` IC=${icNum}` : '';
        lines.push(`${ref} ${n1} ${n2} ${val}${icToken}`);
        elementCount++;
        recordCompMapping(comp, ref, [ref], { '1': n1, '2': n2 }, 'Pin 1 -> Pin 2');
        break;
      }

      case 'solenoid':
      case 'relay': {
        const p1 = comp.type === 'solenoid' ? 'A' : 'A1';
        const p2 = comp.type === 'solenoid' ? 'K' : 'A2';
        const nA = netFor(comp.id, p1);
        const nB = netFor(comp.id, p2);
        const tag = sanitizeSpiceIdentifier(
          String(comp.properties?.tag || (comp.type === 'solenoid' ? 'Y1' : 'K1')),
          'COIL'
        );
        const rRef = allocRef(`R_${tag}`, comp);
        const lRef = allocRef(`L_${tag}`, comp);
        const midNode = `N_${tag}_INT`;
        const coilOhm = Math.max(1, Number(comp.properties?.coil_resistance ?? 120));
        lines.push(`${rRef} ${nA} ${midNode} ${coilOhm}`);
        lines.push(`${lRef} ${midNode} ${nB} 100m`);
        elementCount += 2;
        recordCompMapping(
          comp,
          rRef,
          [rRef, lRef],
          { [p1]: nA, [p2]: nB },
          `${p1} -> ${p2}`
        );
        break;
      }

      case 'switch_push':
      case 'switch_push_nc':
      case 'switch_toggle':
      case 'estop_nc':
      case 'limit_switch_no':
      case 'limit_switch_nc':
      case 'relay_contact_no':
      case 'relay_contact_nc': {
        const n1 = netFor(comp.id, '1');
        const n2 = netFor(comp.id, '2');
        const closed = Boolean(
          comp.properties?.closed ?? (comp.type.endsWith('_nc') ? true : false)
        );
        const ref = allocRef('R', comp);
        lines.push(`${ref} ${n1} ${n2} ${closed ? '0.05' : '100Meg'}`);
        elementCount++;
        recordCompMapping(comp, ref, [ref], { '1': n1, '2': n2 }, 'Pin 1 -> Pin 2');
        break;
      }

      case 'diode':
      case 'ideal_diode':
      case 'schottky_diode':
      case 'zener_diode':
      case 'led_indicator': {
        const nA = netFor(comp.id, 'A');
        const nK = netFor(comp.id, 'K');
        const ref = allocRef('D', comp);
        let baseModel = 'D1N4148';
        let defaultDef = 'IS=2.52E-9 RS=0.568 N=1.752 BV=100 IBV=100U';
        if (comp.type === 'led_indicator') {
          baseModel = 'DLED';
          defaultDef = 'IS=1E-19 N=2.2 RS=4.0 BV=5';
        } else if (comp.type === 'schottky_diode') {
          baseModel = 'DSCHOTTKY';
          defaultDef = 'IS=1.5E-5 N=1.08 RS=0.2 BV=40';
        } else if (comp.type === 'ideal_diode') {
          baseModel = 'DIDEAL';
          defaultDef = 'IS=1E-12 N=0.6 RS=0.05 BV=200';
        } else if (comp.type === 'zener_diode') {
          const vz = Math.max(1.8, Number(comp.properties?.vz ?? 5.1));
          baseModel = `DZ_${vz.toFixed(1).replace('.', '_')}`;
          defaultDef = `IS=2.5E-9 N=1.75 RS=0.5 BV=${vz} IBV=5m`;
        }

        const customIs = comp.properties?.spice_is !== undefined ? Number(comp.properties.spice_is) : null;
        const customN = comp.properties?.spice_n !== undefined ? Number(comp.properties.spice_n) : null;
        const customRs = comp.properties?.spice_rs !== undefined ? Number(comp.properties.spice_rs) : null;
        const customBv = comp.properties?.spice_bv !== undefined ? Number(comp.properties.spice_bv) : null;

        let modelName = baseModel;
        let modelDef = defaultDef;
        if (customIs !== null || customN !== null || customRs !== null || customBv !== null) {
          modelName = `${baseModel}_${comp.id.substring(0, 6)}`;
          const parts: string[] = [];
          if (customIs !== null) parts.push(`IS=${customIs}`);
          if (customN !== null) parts.push(`N=${customN}`);
          if (customRs !== null) parts.push(`RS=${customRs}`);
          if (customBv !== null) parts.push(`BV=${customBv}`);
          modelDef = parts.join(' ');
        }
        addModelLine(modelName, `.MODEL ${modelName} D (${modelDef})`);

        lines.push(`${ref} ${nA} ${nK} ${modelName}`);
        elementCount++;
        recordCompMapping(comp, ref, [ref], { A: nA, K: nK }, 'A -> K');
        break;
      }

      case 'npn_transistor':
      case 'pnp_transistor': {
        const nC = netFor(comp.id, 'C');
        const nB = netFor(comp.id, 'B');
        const nE = netFor(comp.id, 'E');
        const ref = allocRef('Q', comp);
        const isPnp = comp.type === 'pnp_transistor';
        const baseModel = isPnp ? 'Q2N2907' : 'Q2N2222';
        const defaultDef = isPnp
          ? 'IS=650.6E-18 BF=231.7 VAF=115.7 CJC=14.76P CJE=19.82P'
          : 'IS=14.34F BF=255.9 VAF=74.03 CJC=7.306P CJE=22.01P';

        const customIs = comp.properties?.spice_is !== undefined ? Number(comp.properties.spice_is) : null;
        const customBf = comp.properties?.spice_bf !== undefined ? Number(comp.properties.spice_bf) : null;
        const customVaf = comp.properties?.spice_vaf !== undefined ? Number(comp.properties.spice_vaf) : null;

        let modelName = baseModel;
        let modelDef = defaultDef;
        if (customIs !== null || customBf !== null || customVaf !== null) {
          modelName = `${baseModel}_${comp.id.substring(0, 6)}`;
          const parts: string[] = [];
          if (customIs !== null) parts.push(`IS=${customIs}`);
          if (customBf !== null) parts.push(`BF=${customBf}`);
          if (customVaf !== null) parts.push(`VAF=${customVaf}`);
          modelDef = parts.join(' ');
        }
        addModelLine(modelName, `.MODEL ${modelName} ${isPnp ? 'PNP' : 'NPN'} (${modelDef})`);

        lines.push(`${ref} ${nC} ${nB} ${nE} ${modelName}`);
        elementCount++;
        recordCompMapping(
          comp,
          ref,
          [ref],
          { C: nC, B: nB, E: nE },
          'Collector C -> Emitter E'
        );
        break;
      }

      case 'nmos_fet':
      case 'pmos_fet': {
        const nD = netFor(comp.id, 'D');
        const nG = netFor(comp.id, 'G');
        const nS = netFor(comp.id, 'S');
        const ref = allocRef('M', comp);
        const isPmos = comp.type === 'pmos_fet';
        const vth = Number(comp.properties?.v_th ?? (isPmos ? -3.0 : 2.2));
        const baseModel = isPmos ? 'IRF9540' : 'IRF540N';
        const defaultDef = isPmos ? `VTO=${-Math.abs(vth)} KP=12 RD=0.11 RS=0.02` : `VTO=${Math.abs(vth)} KP=20 RD=0.044 RS=0.01`;

        const customVto = comp.properties?.spice_vto !== undefined ? Number(comp.properties.spice_vto) : null;
        const customKp = comp.properties?.spice_kp !== undefined ? Number(comp.properties.spice_kp) : null;
        const customLambda = comp.properties?.spice_lambda !== undefined ? Number(comp.properties.spice_lambda) : null;

        let modelName = baseModel;
        let modelDef = defaultDef;
        if (customVto !== null || customKp !== null || customLambda !== null) {
          modelName = `${baseModel}_${comp.id.substring(0, 6)}`;
          const parts: string[] = [];
          if (customVto !== null) parts.push(`VTO=${customVto}`);
          if (customKp !== null) parts.push(`KP=${customKp}`);
          if (customLambda !== null) parts.push(`LAMBDA=${customLambda}`);
          modelDef = parts.join(' ');
        }
        addModelLine(modelName, `.MODEL ${modelName} ${isPmos ? 'PMOS' : 'NMOS'} (${modelDef})`);

        lines.push(`${ref} ${nD} ${nG} ${nS} ${nS} ${modelName}`);
        elementCount++;
        recordCompMapping(
          comp,
          ref,
          [ref],
          { D: nD, G: nG, S: nS },
          'Drain D -> Source S'
        );
        break;
      }

      case 'opamp_lm358':
      case 'opamp_741': {
        const nInP = netFor(comp.id, 'IN+');
        const nInM = netFor(comp.id, 'IN-');
        const nOut = netFor(comp.id, 'OUT');
        const pwrHi = netFor(comp.id, comp.type === 'opamp_lm358' ? 'VCC' : 'V+');
        const pwrLo = netFor(comp.id, comp.type === 'opamp_lm358' ? 'GND' : 'V-');
        const refE = allocRef('E', comp);
        const refRin = allocRef('R_IN', comp);
        const refRout = allocRef('R_OUT', comp);
        const outInt = `N_${refE}_INT`;
        const openLoopGain = 1e4;
        lines.push(`${refRin} ${nInP} ${nInM} 10Meg`);
        lines.push(`${refE} ${outInt} 0 ${nInP} ${nInM} ${openLoopGain}`);
        lines.push(`${refRout} ${outInt} ${nOut} 50`);
        if (pwrHi !== pwrLo) {
          const refPwr = allocRef('R_SUP', comp);
          lines.push(`${refPwr} ${pwrHi} ${pwrLo} 5k`);
        }
        elementCount += 3;
        recordCompMapping(
          comp,
          refRout,
          [refRout, refE, refRin],
          { 'IN+': nInP, 'IN-': nInM, OUT: nOut },
          'OUT Stage -> OUT Pin'
        );
        break;
      }

      case 'lamp':
      case 'buzzer':
      case 'dc_motor': {
        const p1 = comp.type === 'dc_motor' ? '+' : 'A';
        const p2 = comp.type === 'dc_motor' ? '-' : 'K';
        const n1 = netFor(comp.id, p1);
        const n2 = netFor(comp.id, p2);
        const ref = allocRef('R', comp);
        const val =
          comp.type === 'dc_motor'
            ? String(Math.max(1, parseEngineeringValue(String(comp.properties?.resistance_ohm ?? '24'), 24)))
            : String(Math.max(10, parseEngineeringValue(String(comp.properties?.resistance_ohm ?? '480'), 480)));
        lines.push(`${ref} ${n1} ${n2} ${val}`);
        elementCount++;
        recordCompMapping(comp, ref, [ref], { [p1]: n1, [p2]: n2 }, `${p1} -> ${p2}`);
        break;
      }

      default: {
        if (
          MCU_TYPES.has(comp.type) ||
          comp.type === 'plc' ||
          comp.type === 'plc_8i8o' ||
          comp.type === 'plc_16i16o'
        ) {
          const cat = SYMBOL_MAP[comp.type];
          const pinToNode: Record<string, string> = {};
          const refs: string[] = [];
          let primaryRef = '';
          if (cat) {
            for (const p of cat.ports) {
              pinToNode[p.label] = netFor(comp.id, p.label);
            }
            const pwrLabel = cat.ports.find((p) =>
              /^(5V|3V3|VIN|VCC|VDD|VSYS|24V|L\+|\+)$/i.test(p.label)
            )?.label;
            const gndLabel = cat.ports.find((p) => /^(GND|GND2|0V|M|-)$/i.test(p.label))?.label;
            if (pwrLabel && gndLabel && pinToNode[pwrLabel] !== pinToNode[gndLabel]) {
              const pwrRef = allocRef('R_MCU_PWR', comp);
              lines.push(`${pwrRef} ${pinToNode[pwrLabel]} ${pinToNode[gndLabel]} 500`);
              primaryRef = pwrRef;
              refs.push(pwrRef);
              elementCount++;
            }
            for (const p of cat.ports) {
              if (p.label === pwrLabel || p.label === gndLabel) continue;
              const node = pinToNode[p.label];
              if (!node || node === '0' || node.startsWith('NC_')) continue;
              const gpioRef = allocRef(`R_${sanitizeSpiceIdentifier(p.label, 'IO')}`, comp);
              lines.push(`${gpioRef} ${node} 0 10Meg`);
              if (!primaryRef) primaryRef = gpioRef;
              refs.push(gpioRef);
              elementCount++;
            }
          }
          warnings.push(
            `MCU/PLC "${comp.name || comp.type}" (${comp.type}): SPICE simulates supply rail load and Hi-Z (10 MΩ) GPIO pin loading only — firmware/digital logic execution is not simulated in analog SPICE.`
          );
          recordCompMapping(
            comp,
            primaryRef,
            refs,
            pinToNode,
            'Supply Rail / Hi-Z Pin Probe'
          );
          break;
        }
        const cat = SYMBOL_MAP[comp.type];
        if (cat && cat.ports.length >= 2) {
          const p0 = cat.ports[0].label;
          const p1 = cat.ports[1].label;
          const n0 = netFor(comp.id, p0);
          const n1 = netFor(comp.id, p1);
          const ref = allocRef('R', comp);
          lines.push(`${ref} ${n0} ${n1} 100k`);
          elementCount++;
          const pinToNode: Record<string, string> = {};
          for (const p of cat.ports) {
            pinToNode[p.label] = netFor(comp.id, p.label);
          }
          warnings.push(
            `Component "${comp.name || comp.type}" (${comp.type}) has no dedicated SPICE primitive; modeled as 100kΩ sensing load.`
          );
          recordCompMapping(comp, ref, [ref], pinToNode, `${p0} -> ${p1}`);
        }
        break;
      }
    }
  }

  for (const mLine of modelLines) {
    lines.push(mLine);
  }

  // Analysis directive
  if (config.kind === 'op') {
    lines.push('.OP');
  } else if (config.kind === 'dc') {
    const src = config.sweepSourceRef || availableSourceRefs[0] || 'V1';
    lines.push(
      `.DC ${src} ${config.dcStart} ${config.dcStop} ${Math.max(1e-4, config.dcStep)}`
    );
  } else if (config.kind === 'ac') {
    const pts = Math.max(2, Math.round(config.acPointsPerDec));
    const fStart = Math.max(0.01, config.acStartHz);
    const fStop = Math.max(fStart * 1.1, config.acStopHz);
    lines.push(`.AC DEC ${pts} ${fStart} ${fStop}`);
  } else {
    const tStepS = Math.max(1e-7, config.tranStepMs * 1e-3);
    const tStopS = Math.max(tStepS * 2, config.tranStopMs * 1e-3);
    const tMaxS = config.tranMaxStepUs > 0 ? Math.max(1e-9, config.tranMaxStepUs * 1e-6) : undefined;
    const uicTok = config.useInitialConditions ? ' UIC' : '';
    if (tMaxS !== undefined) {
      lines.push(
        `.TRAN ${tStepS.toExponential(3)} ${tStopS.toExponential(3)} 0 ${tMaxS.toExponential(3)}${uicTok}`
      );
    } else {
      lines.push(`.TRAN ${tStepS.toExponential(3)} ${tStopS.toExponential(3)}${uicTok}`);
    }
  }
  if (config.integrationMethod && config.integrationMethod !== 'auto') {
    const mName =
      config.integrationMethod === 'gear2'
        ? 'GEAR'
        : config.integrationMethod === 'backward_euler'
          ? 'BE'
          : 'TRAP';
    lines.push(`.OPTIONS METHOD=${mName} TEMP=${config.tempC}`);
  } else if (config.tempC !== 27) {
    lines.push(`.OPTIONS TEMP=${config.tempC}`);
  }

  lines.push('.END');

  return {
    deckText: `${lines.join('\n')}\n`,
    circuitHash,
    elementCount,
    netCount: graph.nets.length,
    filteredFluidCount: graph.filteredFluidCount,
    connIdToSpiceNet,
    spiceNetToConnIds,
    compMap,
    availableSourceRefs,
    warnings,
  };
}

function buildSolveOptionsFromConfig(
  build: UnifiedSpiceBuildResult,
  config: SpiceEditorAnalysisConfig,
  savedOpNodeVoltages?: Record<string, number>
): Omit<SpiceMnaSolveOptions, 'onProgress' | 'shouldCancel'> {
  let analysis: SpiceAnalysisDirective;
  if (config.kind === 'op') {
    analysis = { kind: 'op' };
  } else if (config.kind === 'dc') {
    analysis = {
      kind: 'dc',
      srcName: config.sweepSourceRef || build.availableSourceRefs[0] || 'V1',
      start: config.dcStart,
      stop: config.dcStop,
      step: Math.max(1e-4, config.dcStep),
    };
  } else if (config.kind === 'ac') {
    analysis = {
      kind: 'ac',
      sweepType: 'DEC',
      points: Math.max(2, Math.round(config.acPointsPerDec)),
      fStart: Math.max(0.01, config.acStartHz),
      fStop: Math.max(Math.max(0.01, config.acStartHz) * 1.1, config.acStopHz),
    };
  } else {
    const tMaxS = config.tranMaxStepUs > 0 ? Math.max(1e-9, config.tranMaxStepUs * 1e-6) : undefined;
    analysis = {
      kind: 'tran',
      tStep: Math.max(1e-7, config.tranStepMs * 1e-3),
      tStop: Math.max(2e-7, config.tranStopMs * 1e-3),
      tMax: tMaxS,
      uic: config.useInitialConditions,
    };
  }

  return {
    analysis,
    tempC: config.tempC,
    integrationMethod: config.integrationMethod,
    savedOpNodeVoltages: config.saveOperatingPoint ? savedOpNodeVoltages : undefined,
  };
}

let workerRunSeq = 1;

/**
 * Executes genuine SPICE simulation off the UI thread using a Web Worker when available
 * (or cooperative async fallback in Node/Vitest/SSR), with cancellation and progress updates.
 */
export function runSpiceSimulationAsync(
  circuitName: string,
  components: CircuitComponent[],
  connections: CircuitConnection[],
  config: SpiceEditorAnalysisConfig,
  callbacks: SpiceRunCallbacks = {}
): Promise<SpiceSimulationRunResult> {
  const startMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const build = buildUnifiedSpiceNetlist(circuitName, components, connections, config);
  const solveOptions = buildSolveOptionsFromConfig(build, config, callbacks.savedOpNodeVoltages);

  const refPinDir = new Map<string, string>();
  for (const mapping of Object.values(build.compMap)) {
    if (mapping.primaryRef && mapping.directionNote) {
      refPinDir.set(mapping.primaryRef, mapping.directionNote);
    }
  }

  const finishWithResult = (result: SpiceMnaResult): SpiceSimulationRunResult => {
    const endMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    // Merge adapter-level warnings cleanly and enrich branch trace directionNote with pin convention
    const enrichedTraces = result.traces.map((t) => {
      if (t.targetType !== 'branch_current' && t.targetType !== 'device_voltage') {
        return t;
      }
      const pinDir = refPinDir.get(t.targetKey);
      if (!pinDir) return t;
      const baseNote = t.directionNote ? `${t.directionNote} · ${pinDir}` : pinDir;
      return { ...t, directionNote: baseNote };
    });
    const mergedResult: SpiceMnaResult = {
      ...result,
      traces: enrichedTraces,
      warnings: Array.from(new Set([...build.warnings, ...result.warnings])),
    };
    return {
      result: mergedResult,
      build,
      circuitHash: build.circuitHash,
      config,
      elapsedMs: Math.max(0, endMs - startMs),
    };
  };

  if (callbacks.signal?.aborted) {
    return Promise.resolve(
      finishWithResult({
        kind: config.kind,
        title: circuitName,
        converged: false,
        cancelled: true,
        iterations: 0,
        convergenceMethod: 'none',
        maxResidualA: 0,
        nodes: [],
        xLabel: '',
        xUnit: '',
        xLogScale: false,
        xValues: [],
        dcOp: {
          converged: false,
          iterations: 0,
          method: 'newton',
          maxResidualA: 0,
          nodeVoltages: {},
          branchCurrents: {},
          deviceVoltages: {},
        },
        traces: [],
        warnings: [],
        errors: ['Simulation cancelled before start.'],
      })
    );
  }

  // Use dedicated Web Worker in browser environments so Newton-Raphson / TRAN sweeps never block UI
  if (typeof Worker !== 'undefined') {
    return new Promise((resolve, reject) => {
      const runId = workerRunSeq++;
      let worker: Worker | null = null;
      let settled = false;

      const cleanup = () => {
        if (callbacks.signal && abortListener) {
          callbacks.signal.removeEventListener('abort', abortListener);
        }
        if (worker) {
          worker.terminate();
          worker = null;
        }
      };

      const abortListener = () => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve(
          finishWithResult({
            kind: config.kind,
            title: circuitName,
            converged: false,
            cancelled: true,
            iterations: 0,
            convergenceMethod: 'none',
            maxResidualA: 0,
            nodes: [],
            xLabel: '',
            xUnit: '',
            xLogScale: false,
            xValues: [],
            dcOp: {
              converged: false,
              iterations: 0,
              method: 'newton',
              maxResidualA: 0,
              nodeVoltages: {},
              branchCurrents: {},
              deviceVoltages: {},
            },
            traces: [],
            warnings: [],
            errors: ['Simulation cancelled by user.'],
          })
        );
      };

      try {
        worker = new Worker(new URL('./spiceWorker.ts', import.meta.url), {
          type: 'module',
        });
      } catch {
        // Fallback to synchronous microtask if bundler/sandbox restricts module workers
        Promise.resolve().then(() => {
          const res = solveSpiceDeck(build.deckText, {
            ...solveOptions,
            onProgress: callbacks.onProgress,
            shouldCancel: () => Boolean(callbacks.signal?.aborted),
          });
          resolve(finishWithResult(res));
        });
        return;
      }

      callbacks.signal?.addEventListener('abort', abortListener, { once: true });

      worker.onmessage = (ev: MessageEvent<SpiceWorkerOutgoingMessage>) => {
        const msg = ev.data;
        if (!msg || msg.runId !== runId || settled) return;
        if (msg.type === 'progress') {
          callbacks.onProgress?.(msg.percent);
        } else if (msg.type === 'result') {
          settled = true;
          cleanup();
          resolve(finishWithResult(msg.result));
        } else if (msg.type === 'error') {
          settled = true;
          cleanup();
          reject(new Error(msg.message));
        }
      };

      worker.onerror = () => {
        if (settled) return;
        // Graceful fallback if worker script fails to load under sandboxed CSP
        settled = true;
        cleanup();
        try {
          const res = solveSpiceDeck(build.deckText, {
            ...solveOptions,
            onProgress: callbacks.onProgress,
            shouldCancel: () => Boolean(callbacks.signal?.aborted),
          });
          resolve(finishWithResult(res));
        } catch (err) {
          reject(err);
        }
      };

      const req: SpiceWorkerRequestMessage = {
        type: 'run',
        runId,
        deckText: build.deckText,
        options: solveOptions,
      };
      worker.postMessage(req);
    });
  }

  // Cooperative async fallback for Node / Vitest / SSR
  return new Promise((resolve) => {
    setTimeout(() => {
      const res = solveSpiceDeck(build.deckText, {
        ...solveOptions,
        onProgress: callbacks.onProgress,
        shouldCancel: () => Boolean(callbacks.signal?.aborted),
      });
      resolve(finishWithResult(res));
    }, 0);
  });
}

export type { SpiceMnaResult, SpiceSweepTraceSeries, SpiceAnalysisKind, SpiceIntegrationMethod };
