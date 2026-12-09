import { CircuitComponent } from '../types/circuit';
import {
  CYLINDER_TYPES,
  DIRECTIONAL_VALVE_TYPES,
  ELECTRICAL_TYPES,
  GAUGE_TYPES,
  INDUSTRIAL_SENSOR_TYPES,
  LIMIT_SWITCH_TYPES,
  METER_TYPES,
  MOTOR_TYPES,
  PRESSURE_SOURCE_TYPES,
  SYMBOL_MAP,
} from '../symbols/catalog';
import type { TelemetryPoint } from '../components/TelemetryGraph';

export type SignalPhysicalDomain =
  | 'hydraulic'
  | 'pneumatic'
  | 'electrical'
  | 'digital'
  | 'mechanical';

export type TelemetryMetricKey =
  | 'pressure'
  | 'pressureB'
  | 'flow'
  | 'voltage'
  | 'currentA'
  | 'measuredValue'
  | 'positionPct'
  | 'speedRpm'
  | 'energized';

export interface DomainSignalOption {
  id: string; // `${compId}::${metric}`
  compId: string;
  compName: string;
  compType: string;
  metric: TelemetryMetricKey;
  label: string;
  shortLabel: string;
  unit: string;
  domain: SignalPhysicalDomain;
  domainBadge: string;
}

export interface AlignedComparisonRow {
  t: number;
  rawA: number | null;
  rawB: number | null;
  rawC: number | null;
  plotA: number | null;
  plotB: number | null;
  plotC: number | null;
  normA: number | null;
  normB: number | null;
  normC: number | null;
}

export interface DomainSignalStats {
  min: number;
  max: number;
  latest: number;
  span: number;
}

export interface CrossDomainCouplingMetrics {
  sampleCount: number;
  pearsonR: number | null;
  couplingStrength: 'Strong' | 'Moderate' | 'Weak' | 'Insufficient Data';
  lagSec: number | null; // positive => B lags A (A leads B), negative => B leads A
  statsA: DomainSignalStats | null;
  statsB: DomainSignalStats | null;
  statsC: DomainSignalStats | null;
}

export type DomainScaleMode = 'dual' | 'normalized';

const DOMAIN_BADGE_MAP: Record<SignalPhysicalDomain, string> = {
  hydraulic: 'HYD',
  pneumatic: 'PNEU',
  electrical: 'ELEC',
  digital: 'DIG',
  mechanical: 'MECH',
};

export function inferComponentPhysicalDomain(comp: CircuitComponent): SignalPhysicalDomain {
  const def = SYMBOL_MAP[comp.type];
  if (def?.domain === 'pneumatic') return 'pneumatic';
  if (def?.domain === 'hydraulic') return 'hydraulic';
  if (def?.domain === 'digital') return 'digital';
  if (def?.domain === 'electrical') {
    if (
      comp.type === 'plc_8i8o' ||
      comp.type === 'plc_16i16o' ||
      comp.type === 'logic_state' ||
      comp.type === 'logic_probe' ||
      comp.type === 'clock_generator'
    ) {
      return 'digital';
    }
    return 'electrical';
  }
  if (ELECTRICAL_TYPES.has(comp.type) || METER_TYPES.has(comp.type)) return 'electrical';
  return 'hydraulic';
}

function isNonSignalAnnotation(type: string): boolean {
  return type === 'text_label' || type === 'sticky_note' || type === 'junction';
}

/**
 * Discovers all plottable physical telemetry signals across every component in the circuit,
 * organized with explicit physical domain tags and units.
 */
export function discoverDomainSignals(
  components: ReadonlyArray<CircuitComponent>,
  telemetryHistory: Record<string, TelemetryPoint[]>
): DomainSignalOption[] {
  const options: DomainSignalOption[] = [];

  for (const comp of components) {
    if (isNonSignalAnnotation(comp.type)) continue;

    const baseDomain = inferComponentPhysicalDomain(comp);
    const series = telemetryHistory[comp.id] ?? [];
    const latest = series.length > 0 ? series[series.length - 1] : undefined;

    const pushOpt = (
      metric: TelemetryMetricKey,
      metricName: string,
      unit: string,
      domainOverride?: SignalPhysicalDomain
    ) => {
      const domain = domainOverride ?? baseDomain;
      options.push({
        id: `${comp.id}::${metric}`,
        compId: comp.id,
        compName: comp.name,
        compType: comp.type,
        metric,
        label: `${comp.name} · ${metricName} (${unit})`,
        shortLabel: `${comp.name} ${metricName}`,
        unit,
        domain,
        domainBadge: DOMAIN_BADGE_MAP[domain],
      });
    };

    const isFluidComp = baseDomain === 'hydraulic' || baseDomain === 'pneumatic';
    const isDoubleCyl =
      CYLINDER_TYPES.has(comp.type) &&
      comp.type !== 'cylinder_single' &&
      comp.type !== 'plunger_cylinder' &&
      comp.type !== 'pneu_cylinder_single';

    if (isFluidComp) {
      if (comp.type === 'hyd_temp_gauge') {
        pushOpt('pressure', 'Oil Temp', '°C');
      } else if (comp.type === 'flow_meter') {
        pushOpt('flow', 'Flow Rate', 'L/min');
        pushOpt('pressure', 'Line Pressure', 'bar');
      } else {
        pushOpt('pressure', isDoubleCyl ? 'Port A Pressure' : 'Pressure', 'bar');
        if (isDoubleCyl) {
          pushOpt('pressureB', 'Port B Pressure', 'bar');
        }
        if (
          PRESSURE_SOURCE_TYPES.has(comp.type) ||
          DIRECTIONAL_VALVE_TYPES.has(comp.type) ||
          MOTOR_TYPES.has(comp.type) ||
          comp.type === 'throttle_valve' ||
          comp.type === 'relief_valve'
        ) {
          pushOpt('flow', 'Flow Rate', 'L/min');
        }
      }

      if (CYLINDER_TYPES.has(comp.type)) {
        pushOpt('positionPct', 'Stroke Position', '%', 'mechanical');
      }
      if (MOTOR_TYPES.has(comp.type)) {
        pushOpt('speedRpm', 'Speed', 'RPM', 'mechanical');
      }
      if (DIRECTIONAL_VALVE_TYPES.has(comp.type) && comp.properties.operator === 'solenoid') {
        pushOpt('energized', 'Valve State', 'state', 'digital');
      }
      continue;
    }

    if (baseDomain === 'digital') {
      pushOpt('energized', 'Logic State', 'state', 'digital');
      if (series.some((pt) => pt.voltage !== undefined)) {
        pushOpt('voltage', 'Voltage', 'V', 'electrical');
      }
      if (series.some((pt) => pt.measuredValue !== undefined)) {
        pushOpt('measuredValue', 'Count / Value', latest?.measuredUnit || 'val', 'digital');
      }
      continue;
    }

    // Electrical / Power / Sensors / Coils / Relays / Meters
    const t = comp.type;
    if (t === 'ammeter' || t === 'current_probe') {
      pushOpt('measuredValue', 'Measured Current', 'A', 'electrical');
      pushOpt('voltage', 'Node Voltage', 'V', 'electrical');
    } else if (t === 'wattmeter') {
      pushOpt('measuredValue', 'Active Power', 'W', 'electrical');
      pushOpt('currentA', 'Current', 'A', 'electrical');
    } else if (t === 'bode_plotter') {
      pushOpt('measuredValue', 'Bode Gain', 'dB', 'electrical');
      pushOpt('voltage', 'Output Voltage', 'V', 'electrical');
    } else if (t === 'frequency_counter') {
      pushOpt('measuredValue', 'Frequency', 'Hz', 'electrical');
      pushOpt('voltage', 'Signal Voltage', 'V', 'electrical');
    } else if (METER_TYPES.has(t)) {
      const mUnit = latest?.measuredUnit || 'V';
      pushOpt('measuredValue', t === 'multimeter' ? `DMM (${mUnit})` : 'Measured', mUnit, 'electrical');
      pushOpt('currentA', 'Current', 'A', 'electrical');
    } else {
      pushOpt('voltage', 'Voltage', 'V', 'electrical');
      if (
        t === 'solenoid' ||
        t === 'relay_coil' ||
        t === 'dc_motor' ||
        t === 'lamp' ||
        t === 'resistor' ||
        t === 'inductor' ||
        t === 'diode' ||
        t === 'led' ||
        t === 'battery' ||
        t === 'dc_supply' ||
        t === 'ac_source' ||
        t === 'vfd_drive' ||
        series.some((pt) => pt.currentA !== undefined)
      ) {
        pushOpt('currentA', 'Current', 'A', 'electrical');
      }
      if (
        t === 'solenoid' ||
        t === 'relay_coil' ||
        LIMIT_SWITCH_TYPES.has(t) ||
        INDUSTRIAL_SENSOR_TYPES.has(t) ||
        GAUGE_TYPES.has(t)
      ) {
        pushOpt('energized', 'Activation State', 'state', 'digital');
      }
      if (t === 'dc_motor' && series.some((pt) => pt.speedRpm !== undefined)) {
        pushOpt('speedRpm', 'Motor Speed', 'RPM', 'mechanical');
      }
    }
  }

  return options;
}

/**
 * Automatically selects the highest-value cross-domain signal pair (e.g. Fluid Pressure vs Electrical Voltage)
 * anchored around the currently selected component when available.
 */
export function pickDefaultCrossDomainPair(
  options: ReadonlyArray<DomainSignalOption>,
  selectedCompId?: string | null
): { signalAId: string; signalBId: string } {
  if (options.length === 0) return { signalAId: '', signalBId: '' };
  if (options.length === 1) return { signalAId: options[0].id, signalBId: options[0].id };

  const isFluidLike = (d: SignalPhysicalDomain) =>
    d === 'hydraulic' || d === 'pneumatic' || d === 'mechanical';

  const selectedOpts = selectedCompId
    ? options.filter((o) => o.compId === selectedCompId)
    : [];

  const preferredFluid =
    selectedOpts.find((o) => isFluidLike(o.domain) && o.metric === 'pressure') ??
    selectedOpts.find((o) => isFluidLike(o.domain)) ??
    options.find((o) => (o.domain === 'hydraulic' || o.domain === 'pneumatic') && o.metric === 'pressure') ??
    options.find((o) => isFluidLike(o.domain));

  const preferredElec =
    selectedOpts.find((o) => !isFluidLike(o.domain) && (o.metric === 'voltage' || o.metric === 'measuredValue')) ??
    selectedOpts.find((o) => !isFluidLike(o.domain)) ??
    options.find((o) => o.domain === 'electrical' && (o.compType === 'solenoid' || o.compType === 'relay_coil' || o.compType === 'voltage_probe' || o.compType === 'voltmeter')) ??
    options.find((o) => o.domain === 'electrical' && (o.metric === 'voltage' || o.metric === 'measuredValue')) ??
    options.find((o) => o.domain === 'digital');

  if (preferredFluid && preferredElec && preferredFluid.id !== preferredElec.id) {
    if (selectedCompId && selectedOpts.some((o) => o.id === preferredElec.id)) {
      return { signalAId: preferredElec.id, signalBId: preferredFluid.id };
    }
    return { signalAId: preferredFluid.id, signalBId: preferredElec.id };
  }

  const first = selectedOpts[0] ?? options[0];
  const second =
    options.find((o) => o.id !== first.id && o.domain !== first.domain) ??
    options.find((o) => o.id !== first.id) ??
    first;

  return { signalAId: first.id, signalBId: second.id };
}

export function extractSignalValue(
  pt: TelemetryPoint | undefined,
  metric: TelemetryMetricKey
): number | null {
  if (!pt) return null;
  let val: number | undefined;
  switch (metric) {
    case 'pressure':
      val = pt.pressure;
      break;
    case 'pressureB':
      val = pt.pressureB;
      break;
    case 'flow':
      val = pt.flow;
      break;
    case 'voltage':
      val = pt.voltage;
      break;
    case 'currentA':
      val = pt.currentA;
      break;
    case 'measuredValue':
      val = pt.measuredValue ?? pt.voltage ?? pt.currentA;
      break;
    case 'positionPct':
      val = pt.positionPct;
      break;
    case 'speedRpm':
      val = pt.speedRpm;
      break;
    case 'energized':
      val = pt.energized;
      break;
  }
  return val !== undefined && Number.isFinite(val) ? val : null;
}

function computeSeriesStats(values: ReadonlyArray<number | null>): DomainSignalStats | null {
  let min = Infinity;
  let max = -Infinity;
  let latest: number | null = null;

  for (const v of values) {
    if (v === null) continue;
    if (v < min) min = v;
    if (v > max) max = v;
    latest = v;
  }
  if (latest === null || !Number.isFinite(min) || !Number.isFinite(max)) return null;
  return {
    min,
    max,
    latest,
    span: max - min,
  };
}

function normalizeValue(val: number | null, stats: DomainSignalStats | null): number | null {
  if (val === null || !stats) return null;
  if (stats.span < 1e-9) {
    return val > 0 ? 50 : 0;
  }
  return Number((((val - stats.min) / stats.span) * 100).toFixed(2));
}

function computePearsonAndLag(
  rows: ReadonlyArray<AlignedComparisonRow>
): {
  pearsonR: number | null;
  lagSec: number | null;
  couplingStrength: CrossDomainCouplingMetrics['couplingStrength'];
} {
  const paired: Array<{ t: number; a: number; b: number }> = [];
  for (const r of rows) {
    if (r.rawA !== null && r.rawB !== null) {
      paired.push({ t: r.t, a: r.rawA, b: r.rawB });
    }
  }
  if (paired.length < 3) {
    return { pearsonR: null, lagSec: null, couplingStrength: 'Insufficient Data' };
  }

  const n = paired.length;
  const meanA = paired.reduce((s, p) => s + p.a, 0) / n;
  const meanB = paired.reduce((s, p) => s + p.b, 0) / n;

  let num = 0;
  let denA = 0;
  let denB = 0;
  for (const p of paired) {
    const da = p.a - meanA;
    const db = p.b - meanB;
    num += da * db;
    denA += da * da;
    denB += db * db;
  }

  const denom = Math.sqrt(denA * denB);
  const pearsonR = denom > 1e-9 ? Number((num / denom).toFixed(3)) : null;

  // Estimate lead/lag via bounded discrete cross-correlation over [-maxShift..+maxShift]
  let lagSec: number | null = null;
  if (denom > 1e-9 && n >= 6) {
    const dtAvg =
      (paired[n - 1].t - paired[0].t) / Math.max(1, n - 1);
    const maxShift = Math.min(12, Math.floor(n / 3));
    let bestShift = 0;
    let bestAbsCorr = -1;

    for (let shift = -maxShift; shift <= maxShift; shift++) {
      let sNum = 0;
      let sDenA = 0;
      let sDenB = 0;
      let count = 0;
      for (let i = 0; i < n; i++) {
        const j = i + shift;
        if (j < 0 || j >= n) continue;
        const da = paired[i].a - meanA;
        const db = paired[j].b - meanB;
        sNum += da * db;
        sDenA += da * da;
        sDenB += db * db;
        count++;
      }
      if (count < 3) continue;
      const sDen = Math.sqrt(sDenA * sDenB);
      if (sDen <= 1e-9) continue;
      const absCorr = Math.abs(sNum / sDen);
      // Prefer zero-lag unless shifted correlation strictly improves by > 0.02
      if (absCorr > bestAbsCorr + (shift === 0 ? 0 : 0.02)) {
        bestAbsCorr = absCorr;
        bestShift = shift;
      }
    }
    lagSec = Number((bestShift * dtAvg).toFixed(2));
  }

  const absR = pearsonR !== null ? Math.abs(pearsonR) : 0;
  const couplingStrength: CrossDomainCouplingMetrics['couplingStrength'] =
    pearsonR === null
      ? 'Insufficient Data'
      : absR >= 0.7
        ? 'Strong'
        : absR >= 0.35
          ? 'Moderate'
          : 'Weak';

  return { pearsonR, lagSec, couplingStrength };
}

/**
 * Time-aligns up to 3 cross-domain signals by timestamp `t`, computes both raw-unit and 0–100% normalized traces,
 * and derives Pearson correlation and lead/lag timing between Signal A and Signal B.
 */
export function buildCrossDomainOverlaySeries(
  telemetryHistory: Record<string, TelemetryPoint[]>,
  signalA: DomainSignalOption | null,
  signalB: DomainSignalOption | null,
  signalC: DomainSignalOption | null,
  scaleMode: DomainScaleMode
): {
  rows: AlignedComparisonRow[];
  metrics: CrossDomainCouplingMetrics;
} {
  const mapA = new Map<number, number | null>();
  const mapB = new Map<number, number | null>();
  const mapC = new Map<number, number | null>();
  const timeSet = new Set<number>();

  const populateMap = (
    opt: DomainSignalOption | null,
    target: Map<number, number | null>
  ) => {
    if (!opt) return;
    const pts = telemetryHistory[opt.compId] ?? [];
    for (const pt of pts) {
      const tKey = Number(pt.t.toFixed(2));
      const val = extractSignalValue(pt, opt.metric);
      target.set(tKey, val);
      timeSet.add(tKey);
    }
  };

  populateMap(signalA, mapA);
  populateMap(signalB, mapB);
  populateMap(signalC, mapC);

  const sortedTimes = Array.from(timeSet).sort((a, b) => a - b);
  if (sortedTimes.length === 0) {
    return {
      rows: [],
      metrics: {
        sampleCount: 0,
        pearsonR: null,
        couplingStrength: 'Insufficient Data',
        lagSec: null,
        statsA: null,
        statsB: null,
        statsC: null,
      },
    };
  }

  // Forward-hold sparse values across synchronized timestamps where needed
  let lastA: number | null = null;
  let lastB: number | null = null;
  let lastC: number | null = null;

  const rawRows = sortedTimes.map((t) => {
    if (mapA.has(t)) lastA = mapA.get(t) ?? null;
    if (mapB.has(t)) lastB = mapB.get(t) ?? null;
    if (mapC.has(t)) lastC = mapC.get(t) ?? null;
    return {
      t,
      rawA: signalA ? (mapA.has(t) ? mapA.get(t) ?? null : lastA) : null,
      rawB: signalB ? (mapB.has(t) ? mapB.get(t) ?? null : lastB) : null,
      rawC: signalC ? (mapC.has(t) ? mapC.get(t) ?? null : lastC) : null,
    };
  });

  const statsA = signalA ? computeSeriesStats(rawRows.map((r) => r.rawA)) : null;
  const statsB = signalB ? computeSeriesStats(rawRows.map((r) => r.rawB)) : null;
  const statsC = signalC ? computeSeriesStats(rawRows.map((r) => r.rawC)) : null;

  const rows: AlignedComparisonRow[] = rawRows.map((r) => {
    const normA = normalizeValue(r.rawA, statsA);
    const normB = normalizeValue(r.rawB, statsB);
    const normC = normalizeValue(r.rawC, statsC);
    return {
      t: r.t,
      rawA: r.rawA,
      rawB: r.rawB,
      rawC: r.rawC,
      normA,
      normB,
      normC,
      plotA: scaleMode === 'normalized' ? normA : r.rawA,
      plotB: scaleMode === 'normalized' ? normB : r.rawB,
      plotC: scaleMode === 'normalized' ? normC : r.rawC,
    };
  });

  const { pearsonR, lagSec, couplingStrength } = computePearsonAndLag(rows);

  return {
    rows,
    metrics: {
      sampleCount: rows.length,
      pearsonR,
      couplingStrength,
      lagSec,
      statsA,
      statsB,
      statsC,
    },
  };
}

export function formatDomainComparisonCsv(
  rows: ReadonlyArray<AlignedComparisonRow>,
  signalA: DomainSignalOption | null,
  signalB: DomainSignalOption | null,
  signalC: DomainSignalOption | null
): string {
  const cols: string[] = ['time_s'];
  if (signalA) cols.push(`"${signalA.shortLabel} (${signalA.unit})"`);
  if (signalB) cols.push(`"${signalB.shortLabel} (${signalB.unit})"`);
  if (signalC) cols.push(`"${signalC.shortLabel} (${signalC.unit})"`);

  const lines = [cols.join(',')];
  for (const row of rows) {
    const vals: string[] = [row.t.toFixed(2)];
    if (signalA) vals.push(row.rawA !== null ? String(row.rawA) : '');
    if (signalB) vals.push(row.rawB !== null ? String(row.rawB) : '');
    if (signalC) vals.push(row.rawC !== null ? String(row.rawC) : '');
    lines.push(vals.join(','));
  }
  return `${lines.join('\n')}\n`;
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function buildDomainComparisonSvg(options: {
  rows: ReadonlyArray<AlignedComparisonRow>;
  signalA: DomainSignalOption | null;
  signalB: DomainSignalOption | null;
  signalC: DomainSignalOption | null;
  scaleMode: DomainScaleMode;
  metrics: CrossDomainCouplingMetrics;
}): string {
  const width = 920;
  const height = 420;
  const padL = 68;
  const padR = 68;
  const padT = 62;
  const padB = 46;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const title = `Cross-Domain Coupling: ${options.signalA?.shortLabel ?? 'Signal A'} vs ${options.signalB?.shortLabel ?? 'Signal B'}`;
  const corrTxt =
    options.metrics.pearsonR !== null
      ? `Pearson r = ${options.metrics.pearsonR >= 0 ? '+' : ''}${options.metrics.pearsonR.toFixed(3)} (${options.metrics.couplingStrength})`
      : 'Pearson r = —';

  const lines: string[] = [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-label="${escapeXml(title)}">`,
    `  <rect width="${width}" height="${height}" fill="#090d16" rx="10" />`,
    `  <rect x="${padL}" y="${padT}" width="${plotW}" height="${plotH}" fill="#0c121e" stroke="#1e293b" stroke-width="1.2" />`,
    `  <text x="${padL}" y="26" fill="#f8fafc" font-family="Plus Jakarta Sans, system-ui, sans-serif" font-size="14" font-weight="700">${escapeXml(title)}</text>`,
    `  <text x="${width - padR}" y="26" text-anchor="end" fill="#94a3b8" font-family="IBM Plex Mono, monospace" font-size="11">${escapeXml(corrTxt)} · ${options.scaleMode === 'normalized' ? 'Normalized 0–100%' : 'Dual-Axis'}</text>`,
  ];

  // Grid
  for (let gx = 1; gx < 6; gx++) {
    const x = (padL + (gx / 6) * plotW).toFixed(1);
    lines.push(
      `  <line x1="${x}" y1="${padT}" x2="${x}" y2="${padT + plotH}" stroke="#1e293b" stroke-dasharray="3 3" />`
    );
  }
  for (let gy = 1; gy < 5; gy++) {
    const y = (padT + (gy / 5) * plotH).toFixed(1);
    lines.push(
      `  <line x1="${padL}" y1="${y}" x2="${padL + plotW}" y2="${y}" stroke="#1e293b" stroke-dasharray="3 3" />`
    );
  }

  const rows = options.rows;
  if (rows.length > 0) {
    const tMin = rows[0].t;
    const tMax = Math.max(tMin + 0.01, rows[rows.length - 1].t);

    const buildPolyline = (
      extractor: (r: AlignedComparisonRow) => number | null,
      color: string,
      dashed = false
    ) => {
      const vals = rows.map(extractor).filter((v): v is number => v !== null);
      if (vals.length === 0) return;
      const yMin = options.scaleMode === 'normalized' ? 0 : Math.min(...vals);
      const yMaxRaw = options.scaleMode === 'normalized' ? 100 : Math.max(...vals);
      const yMax = Math.abs(yMaxRaw - yMin) < 1e-6 ? yMin + 1 : yMaxRaw;

      const pts = rows
        .map((r) => {
          const val = extractor(r);
          if (val === null) return null;
          const x = padL + ((r.t - tMin) / (tMax - tMin)) * plotW;
          const norm = (val - yMin) / (yMax - yMin);
          const y = padT + plotH - norm * plotH;
          return `${x.toFixed(1)},${y.toFixed(1)}`;
        })
        .filter((p): p is string => p !== null)
        .join(' ');

      if (pts) {
        lines.push(
          `  <polyline fill="none" stroke="${color}" stroke-width="2.2"${dashed ? ' stroke-dasharray="6 3"' : ''} points="${pts}" />`
        );
      }
    };

    if (options.signalA) buildPolyline((r) => r.plotA, '#06B6D4', false);
    if (options.signalB) buildPolyline((r) => r.plotB, '#F59E0B', true);
    if (options.signalC) buildPolyline((r) => r.plotC, '#10B981', false);

    // Legend row
    let lx = padL;
    const items = [
      options.signalA ? { label: `${options.signalA.domainBadge} ${options.signalA.label}`, color: '#06B6D4' } : null,
      options.signalB ? { label: `${options.signalB.domainBadge} ${options.signalB.label}`, color: '#F59E0B' } : null,
      options.signalC ? { label: `${options.signalC.domainBadge} ${options.signalC.label}`, color: '#10B981' } : null,
    ].filter((x): x is { label: string; color: string } => x !== null);

    for (const item of items) {
      lines.push(
        `  <rect x="${lx}" y="38" width="10" height="10" rx="2" fill="${item.color}" />`,
        `  <text x="${lx + 14}" y="47" fill="${item.color}" font-family="IBM Plex Mono, monospace" font-size="10.5">${escapeXml(item.label)}</text>`
      );
      lx += Math.max(160, item.label.length * 6.5 + 26);
    }

    lines.push(
      `  <text x="${padL + plotW / 2}" y="${height - 14}" text-anchor="middle" fill="#94a3b8" font-family="IBM Plex Mono, monospace" font-size="11">Time: ${tMin.toFixed(2)}s – ${tMax.toFixed(2)}s (${rows.length} samples)</text>`
    );
  }

  lines.push(`</svg>`);
  return lines.join('\n');
}
