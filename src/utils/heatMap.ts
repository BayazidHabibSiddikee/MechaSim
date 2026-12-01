import {
  CircuitComponent,
  CircuitConnection,
  ComponentSimState,
  SimMode,
  SimulationSnapshot,
} from '../types/circuit';
import {
  CYLINDER_TYPES,
  DIGITAL_TYPES,
  DIRECTIONAL_VALVE_TYPES,
  DRAIN_TYPES,
  ELECTRICAL_TYPES,
  GAUGE_TYPES,
  MOTOR_TYPES,
  PNEUMATIC_LOGIC_VALVE_TYPES,
  PNEUMATIC_ONLY_TYPES,
  PRESSURE_SOURCE_TYPES,
  TIME_DELAY_VALVE_TYPES,
} from '../symbols/catalog';
import { getComponentFaultMode, getFaultLabel } from '../engine/faultSimulation';
import { interpolateHexColor } from './wireVisuals';
import {
  HEAT_MAP_ELEC_CURRENT_MAX,
  HEAT_MAP_ELEC_CURRENT_MIN,
  HEAT_MAP_HYD_PRESSURE_MAX,
  HEAT_MAP_HYD_PRESSURE_MIN,
  HEAT_MAP_PNEU_PRESSURE_MAX,
  HEAT_MAP_PNEU_PRESSURE_MIN,
  HeatMapConfig,
  HeatMapSensitivity,
  clampHeatMapThreshold,
  createDefaultHeatMapConfig,
  isValidHeatMapSensitivity,
} from '../core/workspace/workspaceSettings';

export type { HeatMapConfig, HeatMapSensitivity };

export type HeatMapFocus = 'all' | 'pressure' | 'electrical';
export type HeatSeverity = 'nominal' | 'moderate' | 'elevated' | 'critical';
export type HeatMapEvaluationOptions = Partial<HeatMapConfig>;

export function getHeatSensitivityGain(sensitivity: HeatMapSensitivity = 'medium'): number {
  switch (sensitivity) {
    case 'low':
      return 0.72;
    case 'high':
      return 1.45;
    case 'medium':
    default:
      return 1.0;
  }
}

export function resolveHeatMapConfig(options?: HeatMapEvaluationOptions): HeatMapConfig {
  const defaults = createDefaultHeatMapConfig();
  if (!options) return defaults;
  return {
    sensitivity: isValidHeatMapSensitivity(options.sensitivity)
      ? options.sensitivity
      : defaults.sensitivity,
    hydraulicPressureRefBar: clampHeatMapThreshold(
      options.hydraulicPressureRefBar,
      defaults.hydraulicPressureRefBar,
      HEAT_MAP_HYD_PRESSURE_MIN,
      HEAT_MAP_HYD_PRESSURE_MAX,
      1
    ),
    pneumaticPressureRefBar: clampHeatMapThreshold(
      options.pneumaticPressureRefBar,
      defaults.pneumaticPressureRefBar,
      HEAT_MAP_PNEU_PRESSURE_MIN,
      HEAT_MAP_PNEU_PRESSURE_MAX,
      2
    ),
    electricalCurrentRefA: clampHeatMapThreshold(
      options.electricalCurrentRefA,
      defaults.electricalCurrentRefA,
      HEAT_MAP_ELEC_CURRENT_MIN,
      HEAT_MAP_ELEC_CURRENT_MAX,
      2
    ),
  };
}

export interface ComponentHeatStress {
  compId: string;
  /** Normalized bottleneck stress [0..1] */
  score: number;
  severity: HeatSeverity;
  domain: 'fluid' | 'electrical' | 'none';
  /** Concise tabular badge rendered over the component in Heat Map mode */
  badgeText: string | null;
  /** Detailed engineering diagnostic line for tooltip & bottleneck list */
  detailText: string;
  /** Primary thermal stroke color */
  color: string;
  /** Soft radial/rect halo fill color */
  haloColor: string;
  pressureDropBar?: number;
  currentA?: number;
  powerLossW?: number;
  loadPct?: number;
}

export interface ConnectionHeatStress {
  connId: string;
  score: number;
  severity: HeatSeverity;
  domain: 'fluid' | 'electrical' | 'digital';
  color: string;
  haloColor: string;
  badgeText: string | null;
  detailText: string;
  pressureDropBar?: number;
  currentA?: number;
}

export interface HeatBottleneckEntry {
  kind: 'component' | 'connection';
  id: string;
  label: string;
  score: number;
  severity: HeatSeverity;
  domain: 'fluid' | 'electrical';
  metricText: string;
  detailText: string;
  color: string;
}

export interface HeatThresholdTier {
  severity: HeatSeverity;
  label: string;
  symbol: string;
  minScore: number;
  maxScore: number;
  pctRange: string;
  thresholdText: string;
  color: string;
}

export interface TopStressComponentEntry {
  compId: string;
  rank: number;
  name: string;
  type: string;
  score: number;
  severity: HeatSeverity;
  domain: 'fluid' | 'electrical' | 'none';
  color: string;
  metricText: string;
  detailText: string;
  pressureBar: number;
  pressureDropBar?: number;
  currentA?: number;
  powerLossW?: number;
}

export const HEAT_COLOR_STOPS: ReadonlyArray<readonly [number, string]> = [
  [0.0, '#22C55E'],  // Cool nominal green
  [0.22, '#EAB308'], // Moderate warm amber-yellow
  [0.48, '#F97316'], // Elevated thermal orange
  [0.75, '#EF4444'], // Critical bottleneck red
  [1.0, '#991B1B'],  // Severe overload deep crimson
];

export const HEAT_GRADIENT_CSS =
  'linear-gradient(90deg, #22C55E 0%, #EAB308 22%, #F97316 48%, #EF4444 75%, #991B1B 100%)';

function clamp01(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return Math.max(0, Math.min(1, v));
}

export function sampleHeatColor(score: number): string {
  const t = clamp01(score);
  if (t <= HEAT_COLOR_STOPS[0][0]) return HEAT_COLOR_STOPS[0][1];
  for (let i = 1; i < HEAT_COLOR_STOPS.length; i++) {
    const [t1, c1] = HEAT_COLOR_STOPS[i];
    if (t <= t1) {
      const [t0, c0] = HEAT_COLOR_STOPS[i - 1];
      const localT = t1 === t0 ? 0 : (t - t0) / (t1 - t0);
      return interpolateHexColor(c0, c1, localT);
    }
  }
  return HEAT_COLOR_STOPS[HEAT_COLOR_STOPS.length - 1][1];
}

export function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return `rgba(34, 197, 94, ${alpha})`;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha.toFixed(3)})`;
}

export function getHeatSeverity(score: number): HeatSeverity {
  if (score >= 0.75) return 'critical';
  if (score >= 0.48) return 'elevated';
  if (score >= 0.22) return 'moderate';
  return 'nominal';
}

function getDirectionalValveDropBar(
  comp: CircuitComponent,
  simState: ComponentSimState
): number {
  const pp = simState.portPressures ?? {};
  const flow = Math.abs(simState.flowRate ?? 0);
  const vp = simState.valvePos ?? (simState.actuated ? 1 : 0);

  if (comp.type === 'valve_2_2') {
    return vp !== 0 ? Math.abs((pp.P ?? 0) - (pp.A ?? 0)) : 0;
  }
  if (comp.type === 'valve_3_2' || comp.type === 'valve_3_2_unloaded') {
    if (vp !== 0) return Math.abs((pp.P ?? 0) - (pp.A ?? 0));
    return flow > 0.05 ? Math.abs((pp.A ?? 0) - (pp.T ?? 0)) : 0;
  }

  // 4/2, 4/3, 5/2, 5/3 valves: measure active open flow paths only
  if (vp > 0) {
    return Math.max(
      Math.abs((pp.P ?? 0) - (pp.A ?? 0)),
      Math.abs((pp.B ?? 0) - (pp.T ?? 0))
    );
  }
  if (vp < 0) {
    return Math.max(
      Math.abs((pp.P ?? 0) - (pp.B ?? 0)),
      Math.abs((pp.A ?? 0) - (pp.T ?? 0))
    );
  }

  // Center position: check if fluid is actively flowing through a center bypass/drain
  if (flow > 0.1) {
    return Math.max(
      Math.abs((pp.P ?? 0) - (pp.T ?? 0)),
      Math.abs((pp.A ?? 0) - (pp.T ?? 0)),
      Math.abs((pp.B ?? 0) - (pp.T ?? 0))
    );
  }
  return 0;
}

/**
 * Evaluates thermal / load bottleneck stress for a single component from live simulation state.
 * Covers fluid pressure drops (ΔP, relief bypass loss, cavitation) and electrical overloads (I, W, short/trip/blown).
 */
export function evaluateComponentHeatStress(
  comp: CircuitComponent,
  simState: ComponentSimState | undefined,
  simMode: SimMode,
  focus: HeatMapFocus = 'all',
  options?: HeatMapEvaluationOptions
): ComponentHeatStress {
  const cfg = resolveHeatMapConfig(options);
  const gain = getHeatSensitivityGain(cfg.sensitivity);

  if (!simState) {
    const color = sampleHeatColor(0);
    return {
      compId: comp.id,
      score: 0,
      severity: 'nominal',
      domain: 'none',
      badgeText: null,
      detailText: 'Idle — run simulation to inspect load',
      color,
      haloColor: hexToRgba(color, 0.08),
    };
  }

  const isElectrical = ELECTRICAL_TYPES.has(comp.type);
  const isDigital = DIGITAL_TYPES.has(comp.type);
  const faultMode = getComponentFaultMode(comp);
  const isBrownout = Boolean(simState.brownout);

  // 1. Electrical Load & Thermal Dissipation Analysis
  if (isElectrical || isBrownout || (isDigital && ((simState.currentA ?? 0) > 0.001 || faultMode !== 'none'))) {
    if (focus === 'pressure') {
      const color = sampleHeatColor(0);
      return {
        compId: comp.id,
        score: 0,
        severity: 'nominal',
        domain: 'electrical',
        badgeText: null,
        detailText: 'Filtered to fluid ΔP',
        color,
        haloColor: hexToRgba(color, 0.05),
      };
    }

    const currentA = Math.abs(simState.currentA ?? 0);
    const voltageV = Math.abs(simState.voltage ?? 0);
    const powerW = Math.abs(simState.powerW ?? 0);
    const lossW = Math.abs(simState.lossW ?? 0);
    const isFaultOverload = Boolean(
      simState.shortCircuit ||
        simState.tripped ||
        simState.blown ||
        isBrownout ||
        faultMode === 'short_circuit'
    );

    const elecRefA = cfg.electricalCurrentRefA;
    const elecRefRatio = currentA / elecRefA;
    let loadRatio = 0;
    let badgeText: string | null = null;
    let detailText = 'Nominal electrical load';

    if (comp.type === 'resistor') {
      const ratedW = Math.max(0.1, Number(comp.properties.power_rating_w ?? 5));
      loadRatio = Math.max(powerW / ratedW, elecRefRatio);
      if (loadRatio * gain >= 0.2 || powerW >= 0.5) {
        badgeText = `${powerW.toFixed(1)}/${ratedW}W`;
      }
      detailText = `${powerW.toFixed(2)} W dissipated (rated ${ratedW} W · ${(loadRatio * 100).toFixed(0)}%)`;
    } else if (comp.type === 'led_indicator') {
      const ratedMa = Math.max(1, Number(comp.properties.max_current_ma ?? 20));
      const iMa = currentA * 1000;
      loadRatio = Math.max(iMa / ratedMa, elecRefRatio);
      if (loadRatio * gain >= 0.25) {
        badgeText = `${iMa.toFixed(0)} mA`;
      }
      detailText = `${iMa.toFixed(1)} mA forward current (max ${ratedMa} mA · ${(loadRatio * 100).toFixed(0)}%)`;
    } else if (
      comp.type === 'ideal_diode' ||
      comp.type === 'diode' ||
      comp.type === 'schottky_diode' ||
      comp.type === 'zener_diode'
    ) {
      const ratedA = Math.max(0.1, Number(comp.properties.max_current_a ?? 10));
      loadRatio = Math.max(currentA / ratedA, elecRefRatio);
      if (loadRatio * gain >= 0.2) {
        badgeText = `${currentA.toFixed(2)} A`;
      }
      detailText = `${currentA.toFixed(2)} A diode current (max ${ratedA} A · ${(loadRatio * 100).toFixed(0)}%)`;
    } else if (comp.type === 'fuse' || comp.type === 'circuit_breaker') {
      const ratedA = Math.max(0.1, Number(comp.properties.rating_a ?? 6));
      loadRatio = Math.max(currentA / ratedA, elecRefRatio);
      if (loadRatio * gain >= 0.2 || isFaultOverload) {
        badgeText = simState.blown
          ? 'BLOWN'
          : simState.tripped
            ? 'TRIPPED'
            : `${currentA.toFixed(2)}/${ratedA}A`;
      }
      detailText = simState.blown
        ? `Fuse blown (> ${ratedA} A rating)`
        : simState.tripped
          ? `Breaker tripped (> ${ratedA} A rating)`
          : `${currentA.toFixed(2)} A / ${ratedA} A trip rating (${(loadRatio * 100).toFixed(0)}%)`;
    } else if (comp.type === 'capacitor') {
      const ratedV = Math.max(1, Number(comp.properties.rated_v ?? 50));
      const vRatio = voltageV / ratedV;
      const iRatio = Math.max(currentA / 2.5, elecRefRatio);
      loadRatio = Math.max(vRatio, iRatio);
      if (loadRatio * gain >= 0.25) {
        badgeText = vRatio >= iRatio ? `${voltageV.toFixed(1)}/${ratedV}V` : `${currentA.toFixed(2)} A`;
      }
      detailText = `${voltageV.toFixed(1)} V / ${ratedV} V rated · ${currentA.toFixed(2)} A`;
    } else if (
      comp.type === 'dc_supply' ||
      comp.type === 'battery' ||
      comp.type === 'ac_source' ||
      comp.type === 'three_phase_source' ||
      comp.type === 'current_source'
    ) {
      const ratedA = Math.max(
        0.2,
        Number(comp.properties.current_limit_a ?? comp.properties.max_current_a ?? elecRefA)
      );
      loadRatio = Math.max(currentA / ratedA, elecRefRatio, lossW / 25);
      if (loadRatio * gain >= 0.2 || isFaultOverload) {
        badgeText = isFaultOverload ? 'SHORT' : `${currentA.toFixed(2)} A`;
      }
      detailText = isFaultOverload
        ? `Supply short-circuit fault (${currentA.toFixed(2)} A)`
        : `Supply output ${currentA.toFixed(2)} A / ${ratedA} A limit (${powerW.toFixed(1)} W)`;
    } else {
      const ratedA = Math.max(
        0.2,
        Number(comp.properties.max_current_a ?? comp.properties.rating_a ?? elecRefA)
      );
      const ratedW = Math.max(1, Number(comp.properties.power_rating_w ?? 60));
      loadRatio = Math.max(currentA / ratedA, elecRefRatio, lossW / 12, powerW / ratedW);
      if (loadRatio * gain >= 0.22 || isFaultOverload) {
        badgeText = isFaultOverload
          ? 'OVERLOAD'
          : currentA >= 0.05
            ? `${currentA.toFixed(2)} A`
            : `${lossW.toFixed(1)} W`;
      }
      detailText = isFaultOverload
        ? `Electrical overload / short (${currentA.toFixed(2)} A · ${powerW.toFixed(1)} W)`
        : `${currentA.toFixed(2)} A · ${powerW.toFixed(1)} W (${lossW.toFixed(1)} W loss)`;
    }

    const scaledLoadRatio = loadRatio * gain;
    const faultOverrideScore = isFaultOverload
      ? 1.0
      : faultMode === 'open_circuit' || faultMode === 'leak'
        ? 0.78
        : 0;
    const score = Math.max(faultOverrideScore, clamp01(scaledLoadRatio));
    if (isBrownout) {
      badgeText = 'BROWNOUT';
      detailText = `MCU brownout undervoltage (${voltageV.toFixed(1)} V)`;
    } else if (isFaultOverload && !badgeText) {
      badgeText = 'SHORT';
    } else if (faultMode !== 'none' && !badgeText) {
      badgeText = faultMode === 'open_circuit' ? 'OPEN FAULT' : getFaultLabel(faultMode).toUpperCase();
      detailText = `${getFaultLabel(faultMode)} · ${detailText}`;
    }
    const severity = getHeatSeverity(score);
    const color = sampleHeatColor(score);
    return {
      compId: comp.id,
      score,
      severity,
      domain: 'electrical',
      badgeText: score >= 0.2 || isFaultOverload || faultMode !== 'none' ? badgeText : null,
      detailText,
      color,
      haloColor: hexToRgba(color, 0.14 + score * 0.3),
      currentA,
      powerLossW: lossW > 0 ? lossW : powerW,
      loadPct: Math.round(Math.max(scaledLoadRatio, faultOverrideScore) * 100),
    };
  }

  // Digital-only low-power logic gates / MCUs with negligible current
  if (isDigital || DRAIN_TYPES.has(comp.type) || GAUGE_TYPES.has(comp.type)) {
    const color = sampleHeatColor(0);
    return {
      compId: comp.id,
      score: 0,
      severity: 'nominal',
      domain: isDigital ? 'electrical' : 'fluid',
      badgeText: null,
      detailText: 'Nominal passive/control element',
      color,
      haloColor: hexToRgba(color, 0.06),
    };
  }

  // 2. Fluid Pressure Drop & Thermal Loss Analysis
  if (focus === 'electrical') {
    const color = sampleHeatColor(0);
    return {
      compId: comp.id,
      score: 0,
      severity: 'nominal',
      domain: 'fluid',
      badgeText: null,
      detailText: 'Filtered to electrical load',
      color,
      haloColor: hexToRgba(color, 0.05),
    };
  }

  const isPneu = PNEUMATIC_ONLY_TYPES.has(comp.type) || simMode === 'pneumatic';
  const dpRefBar = isPneu ? cfg.pneumaticPressureRefBar : cfg.hydraulicPressureRefBar;
  const lossRefW = isPneu ? 250 : 800;
  const flow = Math.abs(simState.flowRate ?? 0);
  const lossW = Math.max(0, simState.lossW ?? 0);

  let deltaPBar = 0;
  let score = 0;
  let badgeText: string | null = null;
  let detailText = 'Nominal fluid pressure';

  if (PRESSURE_SOURCE_TYPES.has(comp.type)) {
    const pOut = Math.max(0, simState.pressureA ?? 0);
    const pMax = Math.max(
      0.5,
      Number(comp.properties.pressure ?? comp.properties.pressure_max ?? (isPneu ? 6 : 150))
    );
    const loadRatio = comp.properties.running !== false ? clamp01((pOut / pMax) * gain) : 0;
    const lossScore = clamp01((lossW / lossRefW) * gain);
    score = simState.cavitation
      ? Math.max(0.92, loadRatio)
      : Math.max(lossScore, loadRatio * 0.75);

    if (simState.cavitation) {
      badgeText = 'CAVITATION';
      detailText = `Pump suction cavitation (< -0.75 bar) · ${pOut.toFixed(1)} bar`;
    } else if (score >= 0.25) {
      badgeText = lossW >= 15 ? `${lossW.toFixed(0)}W loss` : `${pOut.toFixed(1)} bar`;
      detailText = `${pOut.toFixed(1)} / ${pMax.toFixed(0)} bar (${Math.round((pOut / pMax) * 100)}% head · ${lossW.toFixed(0)} W loss)`;
    } else {
      detailText = `${pOut.toFixed(1)} bar · ${flow.toFixed(1)} L/min`;
    }
  } else if (comp.type === 'relief_valve') {
    const pIn = Math.max(0, simState.pressureA ?? 0);
    const pOut = Math.max(0, simState.pressureB ?? 0);
    const qBypass = Math.max(0, simState.reliefFlowLpm ?? 0);
    deltaPBar = simState.open || qBypass > 0.05 ? Math.max(0, pIn - pOut) : 0;
    const heatW = (deltaPBar * qBypass * 100) / 60;
    const dpScore = clamp01((deltaPBar / dpRefBar) * gain);
    const heatScore = clamp01((heatW / lossRefW) * gain);
    const bypassScore = clamp01((qBypass / (isPneu ? 120 : 25)) * gain);
    score =
      qBypass > 0.05 || simState.open
        ? Math.max(dpScore * 0.85, heatScore, bypassScore * 0.9)
        : 0;
    if (score >= 0.2) {
      badgeText = `ΔP ${deltaPBar.toFixed(1)} bar`;
      detailText = `Relief bypassing ${qBypass.toFixed(1)} L/min across ΔP ${deltaPBar.toFixed(1)} bar (${heatW.toFixed(0)} W heat)`;
    }
  } else if (CYLINDER_TYPES.has(comp.type) || MOTOR_TYPES.has(comp.type)) {
    const pA = Math.max(0, simState.pressureA ?? 0);
    const pB = Math.max(0, simState.pressureB ?? 0);
    deltaPBar = Math.abs(pA - pB);
    const dpScore =
      flow > 0.1
        ? clamp01((deltaPBar / (dpRefBar * 1.25)) * gain)
        : clamp01((deltaPBar / (dpRefBar * 1.8)) * gain) * 0.5;
    const lossScore = clamp01((lossW / lossRefW) * gain);
    score = simState.cavitation ? Math.max(0.9, dpScore) : Math.max(dpScore, lossScore);
    if (simState.cavitation) {
      badgeText = 'CAVITATION';
      detailText = `Actuator intake cavitation · ΔP ${deltaPBar.toFixed(1)} bar`;
    } else if (score >= 0.22) {
      badgeText = `ΔP ${deltaPBar.toFixed(1)} bar`;
      detailText = `ΔP ${deltaPBar.toFixed(1)} bar across ports · ${flow.toFixed(1)} L/min (${lossW.toFixed(0)} W loss)`;
    }
  } else if (
    DIRECTIONAL_VALVE_TYPES.has(comp.type) ||
    TIME_DELAY_VALVE_TYPES.has(comp.type) ||
    PNEUMATIC_LOGIC_VALVE_TYPES.has(comp.type)
  ) {
    deltaPBar = getDirectionalValveDropBar(comp, simState);
    const heatW = (deltaPBar * flow * 100) / 60;
    score = Math.max(
      clamp01((deltaPBar / dpRefBar) * gain),
      clamp01((heatW / lossRefW) * gain)
    );
    if (score >= 0.2) {
      badgeText = `ΔP ${deltaPBar.toFixed(1)} bar`;
      detailText = `Valve spool ΔP ${deltaPBar.toFixed(1)} bar @ ${flow.toFixed(1)} L/min (${heatW.toFixed(0)} W loss)`;
    }
  } else {
    // Throttles, one-way flow control, check/pilot check, sequence_valve, reducers, filters, heat exchangers
    const pp = simState.portPressures ?? {};
    const vals = Object.values(pp);
    if (vals.length >= 2) {
      deltaPBar = Math.max(...vals) - Math.min(...vals);
    } else {
      deltaPBar = Math.abs((simState.pressureA ?? 0) - (simState.pressureB ?? 0));
    }

    const isCheckBlocked =
      (comp.type === 'check_valve' ||
        comp.type === 'pilot_check_valve' ||
        comp.type === 'sequence_valve') &&
      flow <= 0.05 &&
      !simState.open;

    if (isCheckBlocked) {
      // Static reverse blocking is normal check-valve duty, not a flow bottleneck
      deltaPBar = 0;
      score = 0;
    } else {
      const heatW = (deltaPBar * flow * 100) / 60;
      const dpScore =
        flow > 0.05
          ? clamp01((deltaPBar / dpRefBar) * gain)
          : clamp01((deltaPBar / dpRefBar) * gain) * 0.72;
      score = Math.max(dpScore, clamp01((heatW / lossRefW) * gain));
      if (score >= 0.2) {
        badgeText = `ΔP ${deltaPBar.toFixed(1)} bar`;
        detailText = `Component drop ΔP ${deltaPBar.toFixed(1)} bar @ ${flow.toFixed(1)} L/min (${heatW.toFixed(0)} W loss)`;
      }
    }
  }

  if (faultMode !== 'none' && score < 0.78) {
    score = faultMode === 'blocked' || faultMode === 'stuck' ? 0.86 : 0.76;
    const faultLabel = getFaultLabel(faultMode);
    if (!badgeText) {
      badgeText =
        faultMode === 'stuck'
          ? 'STUCK'
          : faultMode === 'blocked'
            ? 'BLOCKED'
            : faultMode === 'leak'
              ? 'LEAK'
              : faultLabel.toUpperCase();
    }
    detailText = `${faultLabel} fault · ${detailText}`;
  }

  const severity = getHeatSeverity(score);
  const color = sampleHeatColor(score);
  return {
    compId: comp.id,
    score,
    severity,
    domain: 'fluid',
    badgeText,
    detailText,
    color,
    haloColor: hexToRgba(color, 0.12 + score * 0.3),
    pressureDropBar: deltaPBar,
    powerLossW: lossW,
  };
}

/**
 * Evaluates thermal / load stress along a hose, pipe, or wire connection.
 */
export function evaluateConnectionHeatStress(
  conn: CircuitConnection,
  connState: SimulationSnapshot['connectionStates'][string] | undefined,
  simMode: SimMode,
  focus: HeatMapFocus = 'all',
  options?: HeatMapEvaluationOptions
): ConnectionHeatStress {
  const cfg = resolveHeatMapConfig(options);
  const gain = getHeatSensitivityGain(cfg.sensitivity);

  if (!connState) {
    const color = sampleHeatColor(0);
    return {
      connId: conn.id,
      score: 0,
      severity: 'nominal',
      domain: 'fluid',
      color,
      haloColor: hexToRgba(color, 0.08),
      badgeText: null,
      detailText: 'Idle connection',
    };
  }

  if (connState.domain === 'fluid') {
    if (focus === 'electrical') {
      const color = sampleHeatColor(0);
      return {
        connId: conn.id,
        score: 0,
        severity: 'nominal',
        domain: 'fluid',
        color,
        haloColor: hexToRgba(color, 0.05),
        badgeText: null,
        detailText: 'Filtered to electrical load',
      };
    }

    const dp = Math.max(0, connState.pressureDropBar ?? 0);
    const flow = Math.max(0, connState.flowLpm ?? 0);
    const isPneu = simMode === 'pneumatic';
    const dpRef = isPneu
      ? cfg.pneumaticPressureRefBar * (1.2 / 3.5)
      : cfg.hydraulicPressureRefBar * 0.2;
    const score = clamp01((dp / dpRef) * gain);
    const severity = getHeatSeverity(score);
    const color = sampleHeatColor(score);
    return {
      connId: conn.id,
      score,
      severity,
      domain: 'fluid',
      color,
      haloColor: hexToRgba(color, 0.14 + score * 0.32),
      badgeText: dp >= 0.08 ? `ΔP ${dp.toFixed(2)} bar` : null,
      detailText: `Line friction loss ΔP ${dp.toFixed(2)} bar (${flow.toFixed(1)} L/min)`,
      pressureDropBar: dp,
    };
  }

  if (connState.domain === 'electrical') {
    if (focus === 'pressure') {
      const color = sampleHeatColor(0);
      return {
        connId: conn.id,
        score: 0,
        severity: 'nominal',
        domain: 'electrical',
        color,
        haloColor: hexToRgba(color, 0.05),
        badgeText: null,
        detailText: 'Filtered to fluid ΔP',
      };
    }

    const currentA = Math.max(0, connState.currentA ?? 0);
    const score = clamp01((currentA / cfg.electricalCurrentRefA) * gain);
    const severity = getHeatSeverity(score);
    const color = sampleHeatColor(score);
    return {
      connId: conn.id,
      score,
      severity,
      domain: 'electrical',
      color,
      haloColor: hexToRgba(color, 0.14 + score * 0.32),
      badgeText: currentA >= 0.05 ? `${currentA.toFixed(2)} A` : null,
      detailText: `Conductor load ${currentA.toFixed(2)} A @ ${(connState.voltage ?? 0).toFixed(1)} V`,
      currentA,
    };
  }

  const color = sampleHeatColor(0);
  return {
    connId: conn.id,
    score: 0,
    severity: 'nominal',
    domain: 'digital',
    color,
    haloColor: hexToRgba(color, 0.06),
    badgeText: null,
    detailText: 'Digital logic signal',
  };
}

/**
 * Returns top active thermal/load bottlenecks across components and connections, sorted hottest first.
 */
export function collectHeatBottlenecks(
  components: CircuitComponent[],
  connections: CircuitConnection[],
  simSnapshot: SimulationSnapshot | null,
  simMode: SimMode,
  focus: HeatMapFocus = 'all',
  minScore = 0.22,
  options?: HeatMapEvaluationOptions
): HeatBottleneckEntry[] {
  if (!simSnapshot) return [];
  const entries: HeatBottleneckEntry[] = [];

  for (const comp of components) {
    const heat = evaluateComponentHeatStress(
      comp,
      simSnapshot.componentStates[comp.id],
      simMode,
      focus,
      options
    );
    if (heat.score >= minScore && heat.domain !== 'none') {
      entries.push({
        kind: 'component',
        id: comp.id,
        label: comp.name,
        score: heat.score,
        severity: heat.severity,
        domain: heat.domain,
        metricText: heat.badgeText ?? `${Math.round(heat.score * 100)}%`,
        detailText: heat.detailText,
        color: heat.color,
      });
    }
  }

  for (const conn of connections) {
    const heat = evaluateConnectionHeatStress(
      conn,
      simSnapshot.connectionStates[conn.id],
      simMode,
      focus,
      options
    );
    if (heat.score >= minScore && heat.domain !== 'digital') {
      const fromComp = components.find((c) => c.id === conn.from_component);
      const toComp = components.find((c) => c.id === conn.to_component);
      const label = `${fromComp?.name ?? conn.from_component} → ${toComp?.name ?? conn.to_component}`;
      entries.push({
        kind: 'connection',
        id: conn.id,
        label,
        score: heat.score,
        severity: heat.severity,
        domain: heat.domain,
        metricText: heat.badgeText ?? `${Math.round(heat.score * 100)}%`,
        detailText: heat.detailText,
        color: heat.color,
      });
    }
  }

  entries.sort((a, b) => b.score - a.score);
  return entries;
}

/**
 * Returns calibrated Green-to-Red severity threshold tiers for the active domain, focus mode, and custom Heat Map settings.
 */
export function getHeatThresholdTiers(
  simMode: SimMode,
  focus: HeatMapFocus = 'all',
  options?: HeatMapEvaluationOptions
): HeatThresholdTier[] {
  const cfg = resolveHeatMapConfig(options);
  const gain = getHeatSensitivityGain(cfg.sensitivity);
  const isElecOnly = focus === 'electrical' || simMode === 'electrical';
  const isPneuOnly = simMode === 'pneumatic' && focus !== 'electrical';
  const isHydOnly = simMode === 'hydraulic' && focus !== 'electrical';

  const fmtHyd = (ratio: number): string => String(Math.round((ratio * cfg.hydraulicPressureRefBar) / gain));
  const fmtPneu = (ratio: number): string => ((ratio * cfg.pneumaticPressureRefBar) / gain).toFixed(1);
  const fmtAmp = (ratio: number): string => ((ratio * cfg.electricalCurrentRefA) / gain).toFixed(1);

  const hydLow = fmtHyd(0.22);
  const hydMid = fmtHyd(0.48);
  const hydHigh = fmtHyd(0.75);

  const pneuLow = fmtPneu(0.22);
  const pneuMid = fmtPneu(0.48);
  const pneuHigh = fmtPneu(0.75);

  const ampLow = fmtAmp(0.22);
  const ampMid = fmtAmp(0.48);
  const ampHigh = fmtAmp(0.75);

  const thresholdLabels: Record<HeatSeverity, string> = isElecOnly
    ? {
        nominal: `< 22% rated (< ${ampLow} A)`,
        moderate: `22–48% rated (${ampLow}–${ampMid} A)`,
        elevated: `48–75% rated (${ampMid}–${ampHigh} A)`,
        critical: `≥ 75% / ≥ ${ampHigh} A / Fault`,
      }
    : isPneuOnly
      ? {
          nominal: `< ${pneuLow} bar ΔP`,
          moderate: `${pneuLow}–${pneuMid} bar ΔP`,
          elevated: `${pneuMid}–${pneuHigh} bar ΔP`,
          critical: `≥ ${pneuHigh} bar ΔP / Cavitation`,
        }
      : isHydOnly
        ? {
            nominal: `< ${hydLow} bar ΔP`,
            moderate: `${hydLow}–${hydMid} bar ΔP`,
            elevated: `${hydMid}–${hydHigh} bar ΔP`,
            critical: `≥ ${hydHigh} bar ΔP / Cavitation`,
          }
        : focus === 'pressure'
          ? {
              nominal: `< ${hydLow} bar Hyd · < ${pneuLow} bar Pneu`,
              moderate: `${hydLow}–${hydMid} bar · ${pneuLow}–${pneuMid} bar`,
              elevated: `${hydMid}–${hydHigh} bar · ${pneuMid}–${pneuHigh} bar`,
              critical: `≥ ${hydHigh} bar · ≥ ${pneuHigh} bar`,
            }
          : {
              nominal: `< ${hydLow} bar · < ${ampLow} A`,
              moderate: `${hydLow}–${hydMid} bar · ${ampLow}–${ampMid} A`,
              elevated: `${hydMid}–${hydHigh} bar · ${ampMid}–${ampHigh} A`,
              critical: `≥ ${hydHigh} bar · ≥ ${ampHigh} A / Fault`,
            };

  return [
    {
      severity: 'nominal',
      label: 'Nominal',
      symbol: '●',
      minScore: 0,
      maxScore: 0.22,
      pctRange: '0–22%',
      thresholdText: thresholdLabels.nominal,
      color: sampleHeatColor(0.0),
    },
    {
      severity: 'moderate',
      label: 'Moderate',
      symbol: '◆',
      minScore: 0.22,
      maxScore: 0.48,
      pctRange: '22–48%',
      thresholdText: thresholdLabels.moderate,
      color: sampleHeatColor(0.28),
    },
    {
      severity: 'elevated',
      label: 'Elevated',
      symbol: '▲',
      minScore: 0.48,
      maxScore: 0.75,
      pctRange: '48–75%',
      thresholdText: thresholdLabels.elevated,
      color: sampleHeatColor(0.55),
    },
    {
      severity: 'critical',
      label: 'Critical',
      symbol: '✖',
      minScore: 0.75,
      maxScore: 1.0,
      pctRange: '75–100%',
      thresholdText: thresholdLabels.critical,
      color: sampleHeatColor(0.85),
    },
  ];
}

/**
 * Tallies live component counts per thermal/load severity tier.
 */
export function countComponentsBySeverity(
  components: CircuitComponent[],
  compMap: Record<string, ComponentHeatStress>
): Record<HeatSeverity, number> {
  const counts: Record<HeatSeverity, number> = {
    nominal: 0,
    moderate: 0,
    elevated: 0,
    critical: 0,
  };
  for (const comp of components) {
    const heat = compMap[comp.id];
    const sev = heat?.severity ?? 'nominal';
    counts[sev] += 1;
  }
  return counts;
}

/**
 * Returns the Top N (default 3) components experiencing the highest stress/pressure levels
 * in the active simulation, optionally filtered to a specific severity tier.
 */
export function collectTopStressComponents(
  components: CircuitComponent[],
  simSnapshot: SimulationSnapshot | null,
  simMode: SimMode,
  focus: HeatMapFocus = 'all',
  limit = 3,
  severityFilter: HeatSeverity | null = null,
  options?: HeatMapEvaluationOptions
): TopStressComponentEntry[] {
  if (!simSnapshot || limit <= 0) return [];

  const ranked: Array<{
    comp: CircuitComponent;
    heat: ComponentHeatStress;
    pressureBar: number;
    metricText: string;
  }> = [];

  for (const comp of components) {
    const simState = simSnapshot.componentStates[comp.id];
    if (!simState) continue;
    const heat = evaluateComponentHeatStress(comp, simState, simMode, focus, options);
    if (heat.domain === 'none') continue;
    if (severityFilter && heat.severity !== severityFilter) continue;

    const portVals = Object.values(simState.portPressures ?? {});
    const pressureBar = Math.max(
      0,
      simState.pressureA ?? 0,
      simState.pressureB ?? 0,
      ...(portVals.length > 0 ? portVals : [0])
    );

    const hasActivity =
      heat.score > 0.005 ||
      (heat.pressureDropBar ?? 0) > 0.05 ||
      (heat.currentA ?? 0) > 0.01 ||
      (heat.powerLossW ?? 0) > 0.05 ||
      (heat.domain === 'fluid' && pressureBar > 0.05);

    if (!hasActivity && !severityFilter) continue;

    const metricText =
      heat.badgeText ??
      (heat.domain === 'electrical'
        ? (heat.currentA ?? 0) >= 0.05
          ? `${(heat.currentA ?? 0).toFixed(2)} A`
          : `${(heat.powerLossW ?? 0).toFixed(1)} W`
        : (heat.pressureDropBar ?? 0) >= 0.1
          ? `ΔP ${(heat.pressureDropBar ?? 0).toFixed(1)} bar`
          : `${pressureBar.toFixed(1)} bar`);

    ranked.push({ comp, heat, pressureBar, metricText });
  }

  ranked.sort((a, b) => {
    if (Math.abs(b.heat.score - a.heat.score) > 1e-4) {
      return b.heat.score - a.heat.score;
    }
    const dpDiff = (b.heat.pressureDropBar ?? 0) - (a.heat.pressureDropBar ?? 0);
    if (Math.abs(dpDiff) > 1e-4) return dpDiff;
    const pDiff = b.pressureBar - a.pressureBar;
    if (Math.abs(pDiff) > 1e-4) return pDiff;
    return (b.heat.currentA ?? 0) - (a.heat.currentA ?? 0);
  });

  return ranked.slice(0, limit).map((item, idx) => ({
    compId: item.comp.id,
    rank: idx + 1,
    name: item.comp.name,
    type: item.comp.type,
    score: item.heat.score,
    severity: item.heat.severity,
    domain: item.heat.domain,
    color: item.heat.color,
    metricText: item.metricText,
    detailText: item.heat.detailText,
    pressureBar: item.pressureBar,
    pressureDropBar: item.heat.pressureDropBar,
    currentA: item.heat.currentA,
    powerLossW: item.heat.powerLossW,
  }));
}

export interface ThermalAppearance3D {
  active: boolean;
  isSuffering: boolean;
  tintHex: string;
  tintStrength: number;
  emissiveHex: string;
  emissiveIntensity: number;
  haloVisible: boolean;
  haloOpacity: number;
  badgeText: string | null;
}

/**
 * Computes physically calibrated 3D PBR thermal tinting, emissive heat glow,
 * ground aura opacity, and badge status for a component rig in the 3D Digital Twin.
 */
export function compute3DThermalAppearance(
  heat: ComponentHeatStress | undefined,
  pulsePhase = 0
): ThermalAppearance3D {
  if (!heat || heat.domain === 'none') {
    return {
      active: false,
      isSuffering: false,
      tintHex: '#22C55E',
      tintStrength: 0,
      emissiveHex: '#000000',
      emissiveIntensity: 0,
      haloVisible: false,
      haloOpacity: 0,
      badgeText: null,
    };
  }

  const s = clamp01(heat.score);
  const isSuffering = heat.severity === 'elevated' || heat.severity === 'critical';
  const pulseWave = heat.severity === 'critical' ? 0.5 + 0.5 * Math.sin(pulsePhase) : 0;

  const tintStrength =
    heat.severity === 'critical'
      ? 0.86
      : heat.severity === 'elevated'
        ? 0.72
        : heat.severity === 'moderate'
          ? 0.52
          : 0.24;

  const emissiveIntensity =
    heat.severity === 'critical'
      ? 0.95 + pulseWave * 0.55
      : heat.severity === 'elevated'
        ? 0.58
        : heat.severity === 'moderate'
          ? 0.26
          : 0.06;

  return {
    active: true,
    isSuffering,
    tintHex: heat.color,
    tintStrength,
    emissiveHex: heat.color,
    emissiveIntensity,
    haloVisible: s >= 0.16 || heat.severity !== 'nominal',
    haloOpacity: Math.min(0.85, 0.22 + s * 0.55 + pulseWave * 0.12),
    badgeText: heat.badgeText,
  };
}


