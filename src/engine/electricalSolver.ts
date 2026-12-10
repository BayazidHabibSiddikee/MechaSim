import {
  CircuitComponent,
  CircuitConnection,
  ComponentSimState,
  SimulationSnapshot,
} from '../types/circuit';
import {
  CYLINDER_TYPES,
  DIGITAL_TYPES,
  DIODE_TYPES,
  ELECTRICAL_TYPES,
  EXTRA_3WIRE_SENSOR_TYPES,
  INDUSTRIAL_SENSOR_TYPES,
  LIMIT_SWITCH_TYPES,
  LINEAR_REGULATOR_TYPES,
  MCU_TYPES,
  SERVO_TYPES,
  SYMBOL_MAP,
  findPortOnComponent,
} from '../symbols/catalog';
import {
  DEFAULT_PLC_PROGRAM,
  PLC_16_INPUT_PORTS,
  PLC_16_OUTPUT_PORTS,
  PLC_INPUT_PORTS,
  PLC_OUTPUT_PORTS,
  PlcScanMemory,
  executePlcScanCycle,
} from './plcEngine';
import {
  McuBoardType,
  McuOperatingMode,
  McuRuntimeMemory,
  executeMcuStep,
  getMcuBoardSpec,
} from './mcuEngine';
import type { McuCycleInstanceSnapshot, McuPatchMode } from './mcuCycleSimulator';
import { getComponentFaultMode } from './faultSimulation';
import { HardwareRealismConfig, resolveComponentEfficiency } from './efficiencySystem';
import {
  detectControllerOutputConflicts,
  extractPhysicalIoDevices,
  mergeLogicalPlcInputs,
  resolveEffectivePlcInputs,
  resolvePlcOutputPatches,
} from '../plc/ioMapping';
import {
  extractPvInverterConfigFromCircuit,
  simulatePvInverter,
  type PvInverterAnalysisResult,
} from './pvInverterAnalysis';
import { audioStreamBus } from './audioStreamBus';
import type { McuAudioBusPinSample } from './mcuFirmwareCompiler';

class UnionFind {
  private parent = new Map<string, string>();
  find(x: string): string {
    if (!this.parent.has(x)) this.parent.set(x, x);
    let root = x;
    while (this.parent.get(root) !== root) {
      root = this.parent.get(root)!;
    }
    let cur = x;
    while (cur !== root) {
      const nxt = this.parent.get(cur)!;
      this.parent.set(cur, root);
      cur = nxt;
    }
    return root;
  }
  union(a: string, b: string) {
    const ra = this.find(a);
    const rb = this.find(b);
    if (ra !== rb) this.parent.set(ra, rb);
  }
}

const INDUCTIVE_MATERIAL_FACTOR: Record<string, number> = {
  steel: 1.0,
  ferrous: 1.0,
  aluminum: 0.4,
  copper: 0.35,
  brass: 0.45,
  plastic: 0.0,
};

const CAPACITIVE_MATERIAL_FACTOR: Record<string, number> = {
  water: 1.0,
  liquid: 1.0,
  steel: 1.0,
  glass: 0.85,
  wood: 0.65,
  plastic: 0.55,
};

export interface IndustrialSensorEval {
  detected: boolean;
  outputActive: boolean;
  effectiveRangeMm: number;
  targetDistanceMm: number;
  outputType: 'PNP' | 'NPN';
  contactMode: 'NO' | 'NC';
  supplyMinV: number;
}

/**
 * Computes target detection for inductive, capacitive, optical, and laser sensors:
 * - Supports manual target simulation (`properties.actuated`)
 * - Supports coupled fluid cylinder stroke position (`cylinder_tag`, `trigger_pos`, `tolerance`)
 * - Supports physical sensing distance with material/optical/setpoint & hysteresis curves
 */
export function evaluateIndustrialSensor(
  comp: CircuitComponent,
  allComponents: CircuitComponent[],
  states: Record<string, ComponentSimState>,
  wasDetected = false,
  realism?: HardwareRealismConfig | null,
  simTimeSec = 0
): IndustrialSensorEval {
  const props = comp.properties;
  const resolvedEff = resolveComponentEfficiency(
    comp,
    Number(props.efficiency ?? 94),
    realism,
    simTimeSec
  );
  const outputType = String(props.output_type ?? 'PNP').toUpperCase() === 'NPN' ? 'NPN' : 'PNP';
  const contactMode = String(props.contact_mode ?? 'NO').toUpperCase() === 'NC' ? 'NC' : 'NO';
  const defaultMinV =
    comp.type === 'laser_sensor'
      ? 12
      : comp.type === 'ultrasonic_sensor' || comp.type === 'pir_sensor'
        ? 4.5
        : comp.type === 'ir_sensor' ||
            comp.type === 'ldr_sensor' ||
            comp.type === 'temp_sensor' ||
            comp.type === 'hall_sensor' ||
            EXTRA_3WIRE_SENSOR_TYPES.has(comp.type)
          ? 3.3
          : 10;
  const supplyMinV = Math.max(2.5, Number(props.supply_min_v ?? defaultMinV));
  const nomRange = Math.max(0.5, Number(props.sensing_range_mm ?? 8));
  const hystMm = Math.max(0, Number(props.hysteresis_mm ?? 0.8));
  const targetDistanceMm = Math.max(0, Number(props.target_distance_mm ?? nomRange * 2));

  let effectiveRangeMm = nomRange;
  if (comp.type === 'inductive_sensor') {
    const mat = String(props.target_material ?? 'steel').toLowerCase();
    const factor = INDUCTIVE_MATERIAL_FACTOR[mat] ?? 1.0;
    effectiveRangeMm = nomRange * factor;
  } else if (comp.type === 'capacitive_sensor') {
    const mat = String(props.target_material ?? 'water').toLowerCase();
    const matFactor = CAPACITIVE_MATERIAL_FACTOR[mat] ?? 0.7;
    const sens = Math.max(0.1, Math.min(1.5, Number(props.sensitivity ?? 100) / 100));
    effectiveRangeMm = nomRange * sens * matFactor;
  } else if (comp.type === 'optical_sensor') {
    const mode = String(props.optical_mode ?? 'diffuse').toLowerCase();
    if (mode === 'thru_beam') effectiveRangeMm = Math.max(nomRange, 2000);
    else if (mode === 'retroreflective') effectiveRangeMm = Math.max(nomRange, 1200);
  } else if (comp.type === 'laser_sensor' || comp.type === 'ultrasonic_sensor' || comp.type === 'tof_vl53l0x') {
    const setpoint = Math.max(1, Number(props.setpoint_mm ?? (comp.type === 'ultrasonic_sensor' ? 300 : 250)));
    effectiveRangeMm = Math.min(nomRange, setpoint);
  }

  if (resolvedEff.activeImperfection) {
    const rangeScale = Math.max(0.5, Math.min(1.25, 1 + resolvedEff.deltaPct / 100));
    effectiveRangeMm = Math.max(0.5, effectiveRangeMm * rangeScale);
  }

  let detected = Boolean(props.actuated);
  if (comp.type === 'pir_sensor' && Boolean(props.motion_detected)) {
    detected = true;
  }

  // Linked cylinder proximity check when cylinder_tag matches a cylinder
  if (!detected) {
    const cylTag = String(props.cylinder_tag ?? '').trim().toUpperCase();
    if (cylTag) {
      const cylinders = allComponents.filter((c) => CYLINDER_TYPES.has(c.type));
      const matched =
        cylinders.find((cyl) => String(cyl.properties.tag ?? '').trim().toUpperCase() === cylTag) ??
        cylinders.find((cyl) => cyl.name.trim().toUpperCase().includes(cylTag));
      if (matched) {
        const pos = Math.max(0, Math.min(1, states[matched.id]?.position ?? 0));
        const triggerPos = Math.max(0, Math.min(1, Number(props.trigger_pos ?? 0.96)));
        const tol = Math.max(0.02, Math.min(0.25, Number(props.tolerance ?? 0.06)));
        if (Math.abs(pos - triggerPos) <= tol) {
          detected = true;
        }
      }
    }
  }

  // Environmental setpoint evaluation for specialized sensor modules
  if (!detected && comp.type === 'ldr_sensor') {
    const lux = Math.max(0, Number(props.light_lux ?? 150));
    const baseThresh = Math.max(1, Number(props.lux_threshold ?? 400));
    const thresh = resolvedEff.activeImperfection
      ? Math.max(1, baseThresh * (1 - (resolvedEff.deltaPct / 100) * 0.6))
      : baseThresh;
    const hystLux = Math.max(0, Number(props.hysteresis_lux ?? 25));
    const effThresh = wasDetected ? Math.max(0, thresh - hystLux) : thresh;
    if (lux >= effThresh) detected = true;
  } else if (
    !detected &&
    (comp.type === 'temp_sensor' ||
      comp.type === 'ds18b20_sensor' ||
      comp.type === 'thermocouple_k' ||
      comp.type === 'pt100_sensor')
  ) {
    const tempC = Number(props.ambient_temp_c ?? 25);
    const baseThreshC = Number(props.temp_threshold_c ?? 60);
    const threshC = resolvedEff.activeImperfection
      ? baseThreshC * (1 - (resolvedEff.deltaPct / 100) * 0.4)
      : baseThreshC;
    const hystC = Math.max(0, Number(props.hysteresis_c ?? 2));
    const effThresh = wasDetected ? threshC - hystC : threshC;
    if (tempC >= effThresh) detected = true;
  } else if (!detected && (comp.type === 'dht11_sensor' || comp.type === 'dht22_sensor')) {
    const hum = Number(props.humidity_pct ?? 50);
    const humThresh = Number(props.humidity_threshold_pct ?? 60);
    const tempC = Number(props.ambient_temp_c ?? 24);
    const tempThresh = Number(props.temp_threshold_c ?? 35);
    if (hum >= humThresh || tempC >= tempThresh) detected = true;
  } else if (!detected && comp.type === 'bme280_sensor') {
    const pHpa = Number(props.pressure_hpa ?? 1013);
    const pThresh = Number(props.pressure_threshold_hpa ?? 1000);
    if (pHpa >= pThresh) detected = true;
  } else if (!detected && (comp.type === 'mq2_gas_sensor' || comp.type === 'mq135_air_sensor')) {
    const gas = Number(props.gas_ppm ?? 200);
    const thresh = Number(props.gas_threshold_ppm ?? 350);
    if (gas >= thresh) detected = true;
  } else if (!detected && (comp.type === 'water_flow_sensor' || comp.type === 'pneu_flow_sensor')) {
    const flow = Number(props.flow_lpm ?? 0);
    const thresh = Number(props.flow_threshold_lpm ?? 3);
    if (flow >= thresh) detected = true;
  } else if (!detected && (comp.type === 'soil_moisture_sensor' || comp.type === 'rain_level_sensor')) {
    const m = Number(props.moisture_pct ?? 20);
    const thresh = Number(props.moisture_threshold_pct ?? 40);
    if (m >= thresh) detected = true;
  } else if (!detected && comp.type === 'vibration_sw420') {
    if (Number(props.vib_level ?? 0) >= Number(props.vib_threshold ?? 2.5)) detected = true;
  } else if (!detected && (comp.type === 'tilt_sensor' || comp.type === 'mpu6050_imu')) {
    if (Math.abs(Number(props.tilt_deg ?? 0)) >= Number(props.tilt_threshold_deg ?? 25)) detected = true;
  } else if (!detected && comp.type === 'sound_mic_sensor') {
    if (
      Boolean(props.mic_live) ||
      Number(props.sound_db ?? 45) >= Number(props.sound_threshold_db ?? 70)
    ) {
      detected = true;
    }
  } else if (!detected && comp.type === 'uv_sensor') {
    if (Number(props.uv_index ?? 3) >= Number(props.uv_threshold ?? 6)) detected = true;
  } else if (!detected && comp.type === 'acs712_current') {
    if (Math.abs(Number(props.current_a ?? 0)) >= Number(props.current_threshold_a ?? 10)) detected = true;
  } else if (!detected && comp.type === 'hx711_loadcell') {
    if (Number(props.load_kg ?? 0) >= Number(props.load_threshold_kg ?? 5)) detected = true;
  } else if (!detected && comp.type !== 'pir_sensor' && effectiveRangeMm > 0) {
    // Distance + hysteresis threshold check (Inductive, Capacitive, Optical, Laser, IR, Ultrasonic, ToF, Radar, Hall)
    const threshold = wasDetected ? effectiveRangeMm + hystMm : effectiveRangeMm;
    if (targetDistanceMm <= threshold) {
      detected = true;
    }
  }

  const outputActive = contactMode === 'NC' ? !detected : detected;
  return {
    detected,
    outputActive,
    effectiveRangeMm,
    targetDistanceMm,
    outputType,
    contactMode,
    supplyMinV,
  };
}

function evalAcWaveform(waveform: string, phaseRad: number, dutyPct = 50): number {
  const w = waveform.toLowerCase();
  const twoPi = Math.PI * 2;
  const frac = (((phaseRad % twoPi) + twoPi) % twoPi) / twoPi;
  if (w === 'square') {
    const duty = Math.max(0.05, Math.min(0.95, dutyPct / 100));
    return frac < duty ? 1 : -1;
  }
  if (w === 'triangle') return (2 / Math.PI) * Math.asin(Math.sin(phaseRad));
  if (w === 'sawtooth') return frac * 2 - 1;
  return Math.sin(phaseRad);
}

/**
 * Computes inductive reactance (XL = 2*pi*f*L) and series impedance magnitude (|Z| = sqrt(R^2 + XL^2)).
 */
export function computeInductiveImpedance(
  inductanceMh: number,
  resistanceOhm: number,
  freqHz: number
): { xlOhm: number; impedanceOhm: number } {
  const r = Math.max(0.05, resistanceOhm);
  const f = Math.max(0, freqHz);
  const indH = Math.max(0, inductanceMh) * 1e-3;
  if (f <= 0 || indH <= 0) {
    return { xlOhm: 0, impedanceOhm: r };
  }
  const xl = 2 * Math.PI * f * indH;
  return { xlOhm: xl, impedanceOhm: Math.hypot(r, xl) };
}

/**
 * Computes capacitive reactance (Xc = 1/(2*pi*f*C)) and series impedance magnitude (|Z| = sqrt(ESR^2 + Xc^2)).
 */
export function computeCapacitiveImpedance(
  capacitanceUf: number,
  esrOhm: number,
  freqHz: number
): { xcOhm: number; impedanceOhm: number } {
  const esr = Math.max(0.05, esrOhm);
  const f = Math.max(0, freqHz);
  const capF = Math.max(1e-7, capacitanceUf * 1e-6);
  if (f <= 0) {
    return { xcOhm: Infinity, impedanceOhm: Infinity };
  }
  const xc = 1 / (2 * Math.PI * f * capF);
  return { xcOhm: xc, impedanceOhm: Math.hypot(esr, xc) };
}

export interface TransformerScalingResult {
  primaryTurns: number;
  secondaryTurns: number;
  voltageRatio: number;
  currentRatio: number;
  vSecondary: number;
  iPrimary: number;
}

/**
 * Computes ideal transformer voltage and current scaling adjusted by efficiency (eta):
 * - Vs = Vp * (Ns / Np) * sqrt(eta)  (exact Vp * Ns / Np at 100%)
 * - Ip = Is * (Ns / Np) / sqrt(eta)  (exact Is * Ns / Np at 100%, preserving Pin * eta = Pout)
 */
export function computeTransformerScaling(
  vPrimary: number,
  primaryTurns: number,
  secondaryTurns: number,
  iSecondaryA: number,
  efficiencyPct = 100
): TransformerScalingResult {
  const np = Math.max(1, primaryTurns);
  const ns = Math.max(1, secondaryTurns);
  const eta = Math.max(0.1, Math.min(1, efficiencyPct / 100));
  const voltageRatio = ns / np;
  const currentRatio = np / ns;
  const vSecondary = vPrimary * voltageRatio * Math.sqrt(eta);
  const iPrimary = (Math.abs(iSecondaryA) * voltageRatio) / Math.sqrt(eta);
  return {
    primaryTurns: np,
    secondaryTurns: ns,
    voltageRatio,
    currentRatio,
    vSecondary,
    iPrimary,
  };
}

export interface IdealDiodeEvalResult {
  forwardBiased: boolean;
  vAnode: number;
  vCathode: number;
  vDiff: number;
  rBranchOhm: number;
}

/**
 * Evaluates ideal diode forward-bias conduction logic:
 * - Forward biased (Va > Vk): conducts with zero threshold voltage drop (Vf = 0 V)
 * - Zero or reverse biased (Va <= Vk): blocks current completely
 */
export function evaluateIdealDiodeConduction(
  vAnode: number,
  vCathode: number,
  wasConducting = false
): IdealDiodeEvalResult {
  const vDiff = vAnode - vCathode;
  const threshold = wasConducting ? -1e-4 : 1e-4;
  const forwardBiased = vDiff > threshold;
  return {
    forwardBiased,
    vAnode,
    vCathode,
    vDiff,
    rBranchOhm: forwardBiased ? 0.05 : 1e8,
  };
}

/**
 * Multi-domain AC/DC electrical, reactive (C/L), instrumentation, power-electronics & digital logic solver:
 * - Closed-loop KCL nodal analysis with Norton companion models for C, L, diodes, bridge rectifiers & current sources
 * - Exact spanning-tree DFS branch current computation for wires, ammeters, wattmeters, multimeters & MCB breakers
 * - AC RMS/instantaneous dual tracking (1–10 Hz real-time wave steps; >10 Hz RMS steady + sub-cycle phase metadata)
 * - Input/Output/Loss power & efficiency (%) telemetry across every source, converter, motor relay, and load
 */
export function solveElectricalAndDigital(
  components: CircuitComponent[],
  connections: CircuitConnection[],
  compMap: Map<string, CircuitComponent>,
  states: Record<string, ComponentSimState>,
  connStates: SimulationSnapshot['connectionStates'],
  dt: number,
  triggeredLimitIds?: Set<string>,
  simTimeSec = 0,
  externalMcuSnapshots?: Record<string, McuCycleInstanceSnapshot>,
  realism?: HardwareRealismConfig | null
) {
  const elecComps = components.filter(
    (c) => ELECTRICAL_TYPES.has(c.type) || DIGITAL_TYPES.has(c.type) || c.type === 'pressure_switch'
  );
  if (elecComps.length === 0) return;

  // Collect electrical & digital connections
  const elecConns: Array<{ conn: CircuitConnection; u: string; v: string; domain: 'electrical' | 'digital' }> = [];
  for (const conn of connections) {
    const fc = compMap.get(conn.from_component);
    const tc = compMap.get(conn.to_component);
    if (!fc || !tc) continue;
    const isElecOrDig =
      ELECTRICAL_TYPES.has(fc.type) ||
      DIGITAL_TYPES.has(fc.type) ||
      ELECTRICAL_TYPES.has(tc.type) ||
      DIGITAL_TYPES.has(tc.type);
    if (!isElecOrDig) continue;
    const fp = findPortOnComponent(fc, conn.from_port);
    const tp = findPortOnComponent(tc, conn.to_port);
    if (!fp || !tp) continue;
    const u = `${fc.id}::${fp.label}`;
    const v = `${tc.id}::${tp.label}`;
    const isDig = DIGITAL_TYPES.has(fc.type) || DIGITAL_TYPES.has(tc.type);
    elecConns.push({ conn, u, v, domain: isDig ? 'digital' : 'electrical' });
  }

  const normalizeTag = (raw: unknown, fallback: string) =>
    String(raw ?? fallback).trim().toUpperCase();

  // Seed energized relay tags, SSRs, relay modules, industrial sensors & dynamic diode/bridge conduction state
  let energizedRelayTags = new Set<string>();
  let relayModuleActive = new Map<string, { ch1: boolean; ch2: boolean }>();
  const ssrActive = new Map<string, boolean>();
  const lightingActive = new Map<string, boolean>();
  const diodeConducting = new Map<string, boolean>();
  const zenerBreakdown = new Map<string, boolean>();
  const npnConducting = new Map<string, boolean>();
  const mosfetConducting = new Map<string, boolean>();
  const optoConducting = new Map<string, boolean>();
  const scrLatched = new Map<string, boolean>();
  const sensorEvalMap = new Map<string, IndustrialSensorEval>();
  const sensorPoweredMap = new Map<string, boolean>();

  for (const c of elecComps) {
    if (c.type === 'relay' && states[c.id]?.energized) {
      energizedRelayTags.add(normalizeTag(c.properties.tag, 'K1'));
    } else if (c.type === 'relay_module') {
      relayModuleActive.set(c.id, {
        ch1: Boolean(states[c.id]?.plcOutputs?.K1),
        ch2: Boolean(states[c.id]?.plcOutputs?.K2),
      });
    } else if (c.type === 'ssr_module') {
      ssrActive.set(c.id, Boolean(states[c.id]?.energized || c.properties.actuated));
    } else if (c.type === 'lighting_controller') {
      lightingActive.set(c.id, Boolean(c.properties.actuated));
    } else if (DIODE_TYPES.has(c.type)) {
      const prevV = states[c.id]?.voltage ?? 0;
      const prevOn = Boolean(states[c.id]?.energized);
      if (c.type === 'zener_diode' && prevOn && prevV < -0.5) {
        zenerBreakdown.set(c.id, true);
      } else {
        diodeConducting.set(c.id, prevOn);
      }
    } else if (c.type === 'npn_transistor') {
      npnConducting.set(c.id, Boolean(states[c.id]?.actuated));
    } else if (c.type === 'nmos_fet') {
      mosfetConducting.set(c.id, Boolean(states[c.id]?.actuated));
    } else if (c.type === 'optocoupler') {
      optoConducting.set(c.id, Boolean(states[c.id]?.actuated));
    } else if (c.type === 'scr_thyristor') {
      scrLatched.set(c.id, Boolean(states[c.id]?.actuated));
    } else if (INDUSTRIAL_SENSOR_TYPES.has(c.type)) {
      const ev = evaluateIndustrialSensor(
        c,
        components,
        states,
        Boolean(states[c.id]?.open),
        realism,
        simTimeSec
      );
      sensorEvalMap.set(c.id, ev);
      sensorPoweredMap.set(c.id, Boolean(states[c.id]?.voltage && (states[c.id]?.voltage ?? 0) >= ev.supplyMinV));
    }
  }

  const wiredPorts = new Set<string>();
  for (const ec of elecConns) {
    wiredPorts.add(ec.u);
    wiredPorts.add(ec.v);
  }

  // Helper to build conducting equipotential nets
  const buildNets = (
    activeRelayTags: Set<string>,
    poweredSensors: Map<string, boolean>,
    activeRelayModules: Map<string, { ch1: boolean; ch2: boolean }>,
    activeSsrs: Map<string, boolean>,
    activeLighting: Map<string, boolean>
  ) => {
    const uf = new UnionFind();
    const allPorts = new Set<string>();

    const register = (pk: string) => {
      uf.find(pk);
      allPorts.add(pk);
    };

    const GND_BUS = '__COMMON_GND__';
    const RAIL_24V_BUS = '__COMMON_24V__';
    let hasGround = false;
    let hasRail24V = false;
    const RAIL_TAPS = ['T1', 'T2', 'T3', 'T4'];

    for (const c of elecComps) {
      const k = (lbl: string) => `${c.id}::${lbl}`;
      const fault = getComponentFaultMode(c);
      const isOpenFault = fault === 'open_circuit';
      const isStuckFault = fault === 'stuck';
      if (c.type === 'dc_supply' || c.type === 'battery' || c.type === 'current_source') {
        register(k('+'));
        register(k('-'));
      } else if (c.type === 'ac_source') {
        register(k('L'));
        register(k('N'));
      } else if (c.type === 'three_phase_source') {
        register(k('L1'));
        register(k('L2'));
        register(k('L3'));
        register(k('N'));
      } else if (c.type === 'ground') {
        register(k('G'));
        uf.union(k('G'), GND_BUS);
        hasGround = true;
      } else if (c.type === 'rail_24v') {
        for (const t of RAIL_TAPS) {
          register(k(t));
          uf.union(k(t), RAIL_24V_BUS);
        }
        hasRail24V = true;
      } else if (c.type === 'rail_0v') {
        for (const t of RAIL_TAPS) {
          register(k(t));
          uf.union(k(t), GND_BUS);
        }
        hasGround = true;
      } else if (c.type === 'switch_toggle' || c.type === 'switch_push') {
        register(k('1'));
        register(k('2'));
        const closed = isStuckFault ? Boolean(states[c.id]?.actuated) : Boolean(c.properties.actuated);
        if (!isOpenFault && closed) {
          uf.union(k('1'), k('2'));
        }
      } else if (c.type === 'switch_push_nc' || c.type === 'estop_nc') {
        register(k('1'));
        register(k('2'));
        const closed = isStuckFault ? !Boolean(states[c.id]?.actuated) : !Boolean(c.properties.actuated);
        if (!isOpenFault && closed) {
          uf.union(k('1'), k('2'));
        }
      } else if (c.type === 'limit_switch_no') {
        register(k('1'));
        register(k('2'));
        const closed = isStuckFault ? Boolean(states[c.id]?.actuated) : Boolean(triggeredLimitIds?.has(c.id));
        if (!isOpenFault && closed) {
          uf.union(k('1'), k('2'));
        }
      } else if (c.type === 'limit_switch_nc') {
        register(k('1'));
        register(k('2'));
        const closed = isStuckFault ? !Boolean(states[c.id]?.actuated) : !triggeredLimitIds?.has(c.id);
        if (!isOpenFault && closed) {
          uf.union(k('1'), k('2'));
        }
      } else if (INDUSTRIAL_SENSOR_TYPES.has(c.type)) {
        register(k('+'));
        register(k('-'));
        register(k('OUT'));
        const ev = sensorEvalMap.get(c.id);
        if (!isOpenFault && ev && poweredSensors.get(c.id) && ev.outputActive) {
          uf.union(ev.outputType === 'PNP' ? k('+') : k('-'), k('OUT'));
        }
      } else if (c.type === 'relay_contact_no') {
        register(k('1'));
        register(k('2'));
        const closed = isStuckFault
          ? Boolean(states[c.id]?.actuated)
          : activeRelayTags.has(normalizeTag(c.properties.tag, 'K1'));
        if (!isOpenFault && closed) {
          uf.union(k('1'), k('2'));
        }
      } else if (c.type === 'relay_contact_nc') {
        register(k('1'));
        register(k('2'));
        const closed = isStuckFault
          ? Boolean(states[c.id]?.actuated)
          : !activeRelayTags.has(normalizeTag(c.properties.tag, 'K1'));
        if (!isOpenFault && closed) {
          uf.union(k('1'), k('2'));
        }
      } else if (c.type === 'fuse') {
        register(k('1'));
        register(k('2'));
        if (!isOpenFault && !states[c.id]?.blown) {
          uf.union(k('1'), k('2'));
        }
      } else if (c.type === 'circuit_breaker') {
        register(k('1'));
        register(k('2'));
        const closed =
          !isOpenFault &&
          (isStuckFault
            ? Boolean(states[c.id]?.actuated ?? true)
            : c.properties.actuated !== false && !states[c.id]?.tripped);
        if (closed) {
          uf.union(k('1'), k('2'));
        }
      } else if (c.type === 'ammeter') {
        register(k('+'));
        register(k('-'));
        uf.union(k('+'), k('-'));
      } else if (c.type === 'multimeter') {
        register(k('+'));
        register(k('-'));
        const mmMode = String(c.properties.meter_mode ?? 'VOLTS').toUpperCase();
        if (mmMode === 'AMPS') {
          uf.union(k('+'), k('-'));
        }
      } else if (c.type === 'wattmeter') {
        register(k('IN+'));
        register(k('OUT+'));
        register(k('GND'));
        uf.union(k('IN+'), k('OUT+'));
      } else if (c.type === 'voltmeter') {
        register(k('+'));
        register(k('-'));
      } else if (
        c.type === 'lamp' ||
        c.type === 'led_indicator' ||
        c.type === 'buzzer' ||
        c.type === 'solenoid' ||
        DIODE_TYPES.has(c.type)
      ) {
        register(k('A'));
        register(k('K'));
      } else if (c.type === 'relay') {
        register(k('A1'));
        register(k('A2'));
      } else if (c.type === 'resistor' || c.type === 'inductor') {
        register(k('1'));
        register(k('2'));
      } else if (c.type === 'potentiometer') {
        register(k('1'));
        register(k('W'));
        register(k('2'));
      } else if (c.type === 'capacitor') {
        register(k('+'));
        register(k('-'));
      } else if (c.type === 'bridge_rectifier') {
        register(k('AC1'));
        register(k('AC2'));
        register(k('+'));
        register(k('-'));
      } else if (c.type === 'transformer') {
        register(k('P1'));
        register(k('P2'));
        register(k('S1'));
        register(k('S2'));
      } else if (c.type === 'vfd_drive') {
        for (const p of ['L1', 'N', 'IN', 'U', 'V']) register(k(p));
      } else if (c.type === 'buck_converter') {
        for (const p of ['IN+', 'GND', 'OUT+']) register(k(p));
      } else if (c.type === 'ssr_module') {
        for (const p of ['IN+', 'IN-', 'L1', 'T1']) register(k(p));
        if (activeSsrs.get(c.id)) {
          uf.union(k('L1'), k('T1'));
        }
      } else if (c.type === 'lighting_controller') {
        for (const p of ['VCC', 'GND', 'CTRL', 'COM', 'OUT']) register(k(p));
        const brightness = Math.max(0, Math.min(100, Number(c.properties.brightness_pct ?? 100)));
        if (activeLighting.get(c.id) && brightness >= 99 && !isOpenFault) {
          uf.union(k('COM'), k('OUT'));
        }
      } else if (c.type === 'relay_module') {
        for (const p of ['VCC', 'GND', 'IN1', 'IN2', 'COM1', 'NO1', 'COM2', 'NO2']) {
          register(k(p));
        }
        const modState = activeRelayModules.get(c.id);
        if (modState?.ch1) uf.union(k('COM1'), k('NO1'));
        if (modState?.ch2) uf.union(k('COM2'), k('NO2'));
      } else if (c.type === 'pressure_switch') {
        register(k('S'));
      } else if (c.type === 'plc_8i8o' || c.type === 'plc_16i16o') {
        register(k('24V'));
        register(k('0V'));
        const inPorts = c.type === 'plc_16i16o' ? PLC_16_INPUT_PORTS : PLC_INPUT_PORTS;
        const outPorts = c.type === 'plc_16i16o' ? PLC_16_OUTPUT_PORTS : PLC_OUTPUT_PORTS;
        for (const p of inPorts) register(k(p));
        for (const p of outPorts) register(k(p));
      } else if (MCU_TYPES.has(c.type)) {
        const spec = getMcuBoardSpec(c.type);
        if (spec) {
          for (const p of spec.pins) {
            register(k(p.label));
            if (p.role === 'gnd' && p.label !== 'GND' && spec.pins.some((q) => q.label === 'GND')) {
              uf.union(k('GND'), k(p.label));
            }
            if (
              p.role === 'power_rail' &&
              p.label.startsWith('3V3_') &&
              spec.pins.some((q) => q.label === '3V3')
            ) {
              uf.union(k('3V3'), k(p.label));
            }
            if (p.role === 'reset' && p.label === 'RST2' && spec.pins.some((q) => q.label === 'RST')) {
              uf.union(k('RST'), k('RST2'));
            }
          }
        }
      } else if (c.type === 'logic_state') {
        register(k('OUT'));
      } else if (c.type === 'logic_probe') {
        register(k('IN'));
      } else if (c.type === 'clock_generator') {
        register(k('CLK'));
      } else if (c.type === 'npn_transistor') {
        register(k('B'));
        register(k('C'));
        register(k('E'));
      } else if (c.type === 'nmos_fet') {
        register(k('G'));
        register(k('D'));
        register(k('S'));
      } else if (c.type === 'optocoupler') {
        register(k('A'));
        register(k('K'));
        register(k('C'));
        register(k('E'));
      } else if (c.type === 'dc_motor' || c.type === 'vibration_motor') {
        register(k('+'));
        register(k('-'));
      } else if (SERVO_TYPES.has(c.type) || c.type === 'bldc_motor') {
        register(k('VCC'));
        register(k('GND'));
        register(k('PWM'));
      } else if (c.type === 'stepper_nema17') {
        for (const p of ['A+', 'A-', 'B+', 'B-']) register(k(p));
      } else if (c.type === 'stepper_28byj') {
        for (const p of ['VCC', 'GND', 'IN1', 'IN2', 'IN3', 'IN4']) register(k(p));
      } else if (c.type === 'l298n_driver') {
        for (const p of ['VCC', 'GND', 'IN1', 'IN2', 'ENA', 'OUT1', 'OUT2']) register(k(p));
      } else if (c.type === 'tb6612_driver') {
        for (const p of ['VCC', 'GND', 'AIN1', 'AIN2', 'PWMA', 'AO1', 'AO2']) register(k(p));
      } else if (c.type === 'a4988_driver') {
        for (const p of ['VDD', 'GND', 'STEP', 'DIR', 'EN', 'VMOT', '1A', '1B', '2A', '2B']) register(k(p));
      } else if (c.type === 'dip_switch_4') {
        for (const idx of [1, 2, 3, 4]) {
          register(k(`${idx}A`));
          register(k(`${idx}B`));
          if (!isOpenFault && Boolean(c.properties[`sw${idx}`])) {
            uf.union(k(`${idx}A`), k(`${idx}B`));
          }
        }
      } else if (c.type === 'spdt_switch') {
        register(k('COM'));
        register(k('NO'));
        register(k('NC'));
        if (!isOpenFault) {
          uf.union(k('COM'), Boolean(c.properties.actuated) ? k('NO') : k('NC'));
        }
      } else if (c.type === 'thermistor_ntc' || c.type === 'photoresistor_ldr') {
        register(k('1'));
        register(k('2'));
      } else if (c.type === 'speaker_8ohm') {
        register(k('+'));
        register(k('-'));
      } else if (c.type === 'microphone_input') {
        for (const p of ['VCC', 'GND', 'OUT', 'BUS']) register(k(p));
      } else if (c.type === 'speaker_output') {
        for (const p of ['IN+', 'IN-', 'BUS']) register(k(p));
      } else if (c.type === 'pnp_transistor') {
        register(k('B'));
        register(k('E'));
        register(k('C'));
      } else if (c.type === 'pmos_fet') {
        register(k('G'));
        register(k('S'));
        register(k('D'));
      } else if (LINEAR_REGULATOR_TYPES.has(c.type)) {
        register(k('IN'));
        register(k('GND'));
        register(k('OUT'));
      } else if (c.type === 'ne555_timer') {
        for (const p of ['VCC', 'RST', 'TRIG', 'GND', 'OUT']) register(k(p));
      } else if (c.type === 'opamp_lm358') {
        for (const p of ['IN+', 'IN-', 'VCC', 'GND', 'OUT']) register(k(p));
      } else if (c.type === 'oled_ssd1306') {
        for (const p of ['VCC', 'GND', 'SCL', 'SDA']) register(k(p));
      } else if (c.type === 'rgb_led') {
        for (const p of ['R', 'G', 'B', 'GND']) register(k(p));
      } else if (c.type === 'rotary_encoder') {
        for (const p of ['+', '-', 'CLK', 'DT', 'SW']) register(k(p));
      } else if (c.type === 'joystick_2axis') {
        for (const p of ['VCC', 'GND', 'VRX', 'VRY', 'SW']) register(k(p));
      } else if (c.type === 'seven_seg') {
        for (const p of ['D0', 'D1', 'D2', 'D3', 'GND']) register(k(p));
      } else if (c.type === 'lcd_16x2') {
        for (const p of ['VCC', 'GND', 'RS', 'EN', 'D4', 'D5', 'D6', 'D7']) register(k(p));
      } else if (c.type === 'function_generator') {
        for (const p of ['+', 'COM', '-']) register(k(p));
      } else if (c.type === 'oscilloscope_2ch') {
        for (const p of ['CH1', 'CH2', 'TRIG', 'GND']) register(k(p));
      } else if (c.type === 'bode_plotter') {
        for (const p of ['IN+', 'IN-', 'OUT+', 'OUT-']) register(k(p));
      } else if (c.type === 'logic_analyzer' || c.type === 'word_generator') {
        for (const p of ['D0', 'D1', 'D2', 'D3', 'CLK', 'GND']) register(k(p));
      } else if (c.type === 'frequency_counter') {
        register(k('IN'));
        register(k('GND'));
      } else if (c.type === 'voltage_probe') {
        register(k('IN'));
      } else if (c.type === 'current_probe') {
        register(k('IN'));
        register(k('OUT'));
        uf.union(k('IN'), k('OUT'));
      } else if (c.type === 'opamp_741') {
        for (const p of ['IN+', 'IN-', 'V+', 'V-', 'OUT']) register(k(p));
      } else if (c.type === 'comparator_lm339') {
        for (const p of ['IN+', 'IN-', 'VCC', 'GND', 'OUT']) register(k(p));
      } else if (c.type === 'inst_amp_ina128') {
        for (const p of ['IN+', 'IN-', 'VCC', 'GND', 'REF', 'OUT']) register(k(p));
      } else if (
        c.type === 'vcvs_source' ||
        c.type === 'vccs_source' ||
        c.type === 'ccvs_source' ||
        c.type === 'cccs_source'
      ) {
        for (const p of ['C+', 'C-', 'O+', 'O-']) register(k(p));
      } else if (c.type === 'crystal_osc') {
        for (const p of ['1', 'OUT', 'GND']) register(k(p));
      } else if (c.type === 'njfet_transistor') {
        for (const p of ['D', 'G', 'S']) register(k(p));
      } else if (c.type === 'igbt_transistor') {
        for (const p of ['C', 'G', 'E']) register(k(p));
      } else if (c.type === 'scr_thyristor') {
        for (const p of ['A', 'G', 'K']) register(k(p));
      } else if (c.type === 'triac_switch') {
        for (const p of ['MT2', 'G', 'MT1']) register(k(p));
      } else if (c.type === 'cap_electrolytic') {
        register(k('+'));
        register(k('-'));
      } else if (c.type === 'cap_variable') {
        register(k('1'));
        register(k('2'));
      } else if (c.type === 'transformer_ct') {
        for (const p of ['P1', 'P2', 'S1', 'CT', 'S2']) register(k(p));
      } else if (c.type === 'dpdt_switch') {
        for (const p of ['C1', 'C2', 'NO1', 'NC1', 'NO2', 'NC2']) register(k(p));
        if (!isOpenFault) {
          const act = Boolean(c.properties.actuated);
          uf.union(k('C1'), act ? k('NO1') : k('NC1'));
          uf.union(k('C2'), act ? k('NO2') : k('NC2'));
        }
      } else if (DIGITAL_TYPES.has(c.type)) {
        for (const p of [
          'A', 'B', 'C', 'Y', 'IN', 'OUT', 'S', 'R', 'Q', 'Qn', 'I1', 'I2', 'Q1', 'Q2',
          'D', 'CLK', 'J', 'K', 'I0', 'I3', 'S0', 'S1', 'RST', 'Q0', 'Q3',
          'VIN', 'VREF', 'GND', 'D0', 'D1', 'D2', 'D3', 'VOUT', 'LT',
          'QA', 'QB', 'QC', 'QD', 'A0', 'A1', 'B0', 'B1', 'CIN', 'COUT',
          'Y0', 'Y1', 'Y2', 'Y3', 'DIN',
        ]) {
          register(k(p));
        }
      }
    }

    for (const ec of elecConns) {
      register(ec.u);
      register(ec.v);
      uf.union(ec.u, ec.v);
    }

    return { uf, allPorts, GND_BUS, RAIL_24V_BUS, hasGround, hasRail24V };
  };

  interface LinearBranch {
    compId: string;
    kind: string;
    portA: string;
    portB: string;
    resistanceOhm: number;
    /** Norton source pushing current into portA from portB: I(A->B) = g*(V_A - V_B) - iNorton */
    iNorton?: number;
    reactanceOhm?: number;
    freqHz?: number;
  }

  let finalNodeVoltage = new Map<string, number>();
  let finalUf = new UnionFind();
  let finalBranches: LinearBranch[] = [];
  let finalClosedInternalEdges: Array<{ u: string; v: string; tag?: string }> = [];
  let finalDrivenRoots = new Set<string>();
  let finalGroundRoots = new Set<string>();
  let finalBranchRoots = new Set<string>();
  let shortDetectedOnSupply = new Set<string>();
  const acInfoMap = new Map<string, { instantV: number; rmsV: number; freqHz: number; phases?: { L1: number; L2: number; L3: number } }>();
  const pvInverterMap = new Map<string, PvInverterAnalysisResult>();
  const prevPassSecCurrent = new Map<string, number>();
  const finalTxAcFreqMap = new Map<string, number>();
  const dtEff = dt > 0 ? dt : 0.02;

  for (let pass = 0; pass < 5; pass++) {
    const { uf, allPorts, GND_BUS, RAIL_24V_BUS, hasGround, hasRail24V } = buildNets(
      energizedRelayTags,
      sensorPoweredMap,
      relayModuleActive,
      ssrActive,
      lightingActive
    );
    shortDetectedOnSupply = new Set<string>();

    const fixedVoltage = new Map<string, number>();
    const groundRoots = new Set<string>();

    if (hasGround) {
      groundRoots.add(uf.find(GND_BUS));
    }

    // Check direct short-circuits & establish reference ground roots
    for (const c of elecComps) {
      if (c.type === 'dc_supply' || c.type === 'battery') {
        const on = c.properties.running !== false;
        const vSupply = on ? Math.max(0, Number(c.properties.voltage ?? (c.type === 'battery' ? 12 : 24))) : 0;
        const posRoot = uf.find(`${c.id}::+`);
        const negRoot = uf.find(`${c.id}::-`);
        groundRoots.add(negRoot);

        if (on && vSupply > 0 && posRoot === negRoot) {
          const inlineFuses = elecComps.filter(
            (f) => f.type === 'fuse' && !states[f.id]?.blown && uf.find(`${f.id}::1`) === posRoot
          );
          const inlineBreakers = elecComps.filter(
            (b) =>
              b.type === 'circuit_breaker' &&
              b.properties.actuated !== false &&
              !states[b.id]?.tripped &&
              uf.find(`${b.id}::1`) === posRoot
          );
          if (inlineFuses.length > 0 || inlineBreakers.length > 0) {
            for (const f of inlineFuses) {
              states[f.id].blown = true;
              states[f.id].shortCircuit = true;
            }
            for (const b of inlineBreakers) {
              states[b.id].tripped = true;
              states[b.id].shortCircuit = true;
            }
            continue;
          } else {
            shortDetectedOnSupply.add(c.id);
          }
        }
      } else if (c.type === 'rail_24v') {
        const on = c.properties.running !== false;
        const vSupply = on ? Math.max(0, Number(c.properties.voltage ?? 24)) : 0;
        const posRoot = uf.find(RAIL_24V_BUS);
        if (on && vSupply > 0 && hasGround && posRoot === uf.find(GND_BUS)) {
          shortDetectedOnSupply.add(c.id);
        }
      } else if (c.type === 'ac_source') {
        const on = c.properties.running !== false;
        const vRms = on ? Math.max(0, Number(c.properties.voltage ?? 24)) : 0;
        const lRoot = uf.find(`${c.id}::L`);
        const nRoot = uf.find(`${c.id}::N`);
        // Ground N only when not wired to an isolated bridge rectifier negative DC terminal
        const hasBridgeOnAC = elecComps.some(
          (b) =>
            b.type === 'bridge_rectifier' &&
            (uf.find(`${b.id}::AC1`) === lRoot ||
              uf.find(`${b.id}::AC2`) === lRoot ||
              uf.find(`${b.id}::AC1`) === nRoot ||
              uf.find(`${b.id}::AC2`) === nRoot) &&
            uf.find(`${b.id}::-`) !== nRoot
        );
        if (!hasBridgeOnAC) {
          groundRoots.add(nRoot);
        }
        if (on && vRms > 0 && lRoot === nRoot) {
          shortDetectedOnSupply.add(c.id);
        }
      } else if (c.type === 'three_phase_source') {
        const on = c.properties.running !== false;
        const vLL = on ? Math.max(0, Number(c.properties.voltage ?? 400)) : 0;
        const nRoot = uf.find(`${c.id}::N`);
        groundRoots.add(nRoot);
        if (
          on &&
          vLL > 0 &&
          (uf.find(`${c.id}::L1`) === nRoot ||
            uf.find(`${c.id}::L2`) === nRoot ||
            uf.find(`${c.id}::L3`) === nRoot ||
            uf.find(`${c.id}::L1`) === uf.find(`${c.id}::L2`))
        ) {
          shortDetectedOnSupply.add(c.id);
        }
      } else if (c.type === 'current_source') {
        const negRoot = uf.find(`${c.id}::-`);
        groundRoots.add(negRoot);
      } else if (c.type === 'bridge_rectifier') {
        groundRoots.add(uf.find(`${c.id}::-`));
      } else if (c.type === 'buck_converter') {
        groundRoots.add(uf.find(`${c.id}::GND`));
      } else if (c.type === 'function_generator') {
        groundRoots.add(uf.find(`${c.id}::COM`));
      } else if (c.type === 'word_generator' || c.type === 'crystal_osc') {
        groundRoots.add(uf.find(`${c.id}::GND`));
      } else if (c.type === 'oscilloscope_2ch' || c.type === 'logic_analyzer' || c.type === 'frequency_counter') {
        if (wiredPorts.has(`${c.id}::GND`)) {
          groundRoots.add(uf.find(`${c.id}::GND`));
        }
      }
    }

    for (const gr of groundRoots) {
      fixedVoltage.set(gr, 0);
    }

    // Apply fixed DC, AC, 3-phase & controlled voltage sources
    for (const c of elecComps) {
      const fault = getComponentFaultMode(c);
      const sourceFaultOpen = fault === 'open_circuit';
      if (c.type === 'dc_supply' || c.type === 'battery') {
        const on = c.properties.running !== false && !sourceFaultOpen;
        const resolvedSup = resolveComponentEfficiency(
          c,
          c.type === 'battery' ? 95 : 92,
          realism,
          simTimeSec,
          0.5
        );
        const baseSupply = Number(c.properties.voltage ?? (c.type === 'battery' ? 12 : 24));
        const vSupply = on
          ? Math.max(0, baseSupply * (resolvedSup.activeImperfection ? resolvedSup.voltageFactor : 1))
          : 0;
        const posRoot = uf.find(`${c.id}::+`);
        if (on && vSupply > 0 && !shortDetectedOnSupply.has(c.id)) {
          fixedVoltage.set(posRoot, Math.max(fixedVoltage.get(posRoot) ?? 0, vSupply));
        }
      } else if (c.type === 'rail_24v') {
        const on = c.properties.running !== false && !sourceFaultOpen;
        const resolvedRail = resolveComponentEfficiency(c, 96, realism, simTimeSec, 0.4);
        const baseRail = Number(c.properties.voltage ?? 24);
        const vSupply = on
          ? Math.max(0, baseRail * (resolvedRail.activeImperfection ? resolvedRail.voltageFactor : 1))
          : 0;
        const posRoot = uf.find(RAIL_24V_BUS);
        if (hasRail24V && on && vSupply > 0 && !shortDetectedOnSupply.has(c.id)) {
          fixedVoltage.set(posRoot, Math.max(fixedVoltage.get(posRoot) ?? 0, vSupply));
        }
      } else if (c.type === 'ac_source') {
        const on = c.properties.running !== false && !sourceFaultOpen;
        const resolvedAc = resolveComponentEfficiency(c, 94, realism, simTimeSec, 0.5);
        const baseAc = Number(c.properties.voltage ?? 24);
        const vRms = on
          ? Math.max(0, baseAc * (resolvedAc.activeImperfection ? resolvedAc.voltageFactor : 1))
          : 0;
        const freqHz = Math.max(0.1, Number(c.properties.freq_hz ?? 50));
        const waveform = String(c.properties.waveform ?? 'sine');
        const peak = waveform === 'square' ? vRms : vRms * Math.SQRT2;
        const phaseRad = 2 * Math.PI * freqHz * simTimeSec;
        const instV = on ? peak * evalAcWaveform(waveform, phaseRad) : 0;
        acInfoMap.set(c.id, { instantV: instV, rmsV: vRms, freqHz });

        const lRoot = uf.find(`${c.id}::L`);
        const nRoot = uf.find(`${c.id}::N`);
        if (on && vRms > 0 && !shortDetectedOnSupply.has(c.id) && lRoot !== nRoot) {
          // Low frequency (<= 10 Hz): step instantaneous voltage directly so users watch live AC cycles!
          // High frequency (> 10 Hz mains): drive effective RMS potential for lamps/meters while Scope renders sub-cycle 50 Hz wave.
          const vDrive = freqHz <= 10 ? instV : vRms;
          const nV = fixedVoltage.get(nRoot) ?? 0;
          fixedVoltage.set(lRoot, nV + vDrive);
        }
      } else if (c.type === 'three_phase_source') {
        const on = c.properties.running !== false;
        const resolved3P = resolveComponentEfficiency(c, 95, realism, simTimeSec, 0.5);
        const baseLL = Number(c.properties.voltage ?? 400);
        const vLL = on
          ? Math.max(0, baseLL * (resolved3P.activeImperfection ? resolved3P.voltageFactor : 1))
          : 0;
        const vPhaseRms = vLL / Math.sqrt(3);
        const freqHz = Math.max(0.1, Number(c.properties.freq_hz ?? 50));
        const base = 2 * Math.PI * freqHz * simTimeSec;
        const peak = vPhaseRms * Math.SQRT2;
        const vL1 = on ? peak * Math.sin(base) : 0;
        const vL2 = on ? peak * Math.sin(base - (2 * Math.PI) / 3) : 0;
        const vL3 = on ? peak * Math.sin(base - (4 * Math.PI) / 3) : 0;
        acInfoMap.set(c.id, {
          instantV: vL1,
          rmsV: vPhaseRms,
          freqHz,
          phases: { L1: vL1, L2: vL2, L3: vL3 },
        });
        if (on && vLL > 0 && !shortDetectedOnSupply.has(c.id)) {
          const r1 = uf.find(`${c.id}::L1`);
          const r2 = uf.find(`${c.id}::L2`);
          const r3 = uf.find(`${c.id}::L3`);
          const rN = uf.find(`${c.id}::N`);
          if (freqHz <= 10) {
            if (r1 !== rN) fixedVoltage.set(r1, vL1);
            if (r2 !== rN) fixedVoltage.set(r2, vL2);
            if (r3 !== rN) fixedVoltage.set(r3, vL3);
          } else {
            if (r1 !== rN) fixedVoltage.set(r1, vPhaseRms);
            if (r2 !== rN) fixedVoltage.set(r2, vPhaseRms);
            if (r3 !== rN) fixedVoltage.set(r3, vPhaseRms);
          }
        }
      } else if (c.type === 'pressure_switch') {
        if (states[c.id]?.open) {
          const r = uf.find(`${c.id}::S`);
          if (!groundRoots.has(r)) {
            fixedVoltage.set(r, Math.max(fixedVoltage.get(r) ?? 0, 24));
          }
        }
      } else if (c.type === 'logic_state') {
        const high = Boolean(c.properties.actuated);
        const highV = Math.max(0.5, Number(c.properties.high_v ?? 5));
        const r = uf.find(`${c.id}::OUT`);
        if (!groundRoots.has(r)) {
          if (high) {
            fixedVoltage.set(r, Math.max(fixedVoltage.get(r) ?? 0, highV));
          } else if (!fixedVoltage.has(r)) {
            fixedVoltage.set(r, 0);
          }
        }
      } else if (c.type === 'clock_generator') {
        const running = c.properties.running !== false;
        const freqHz = Math.max(0.1, Math.min(100, Number(c.properties.freq_hz ?? 2)));
        const duty = Math.max(5, Math.min(95, Number(c.properties.duty_pct ?? 50))) / 100;
        const highV = Math.max(0.5, Number(c.properties.voltage ?? 5));
        const phase = ((simTimeSec * freqHz) % 1 + 1) % 1;
        const high = running && phase < duty;
        const r = uf.find(`${c.id}::CLK`);
        if (!groundRoots.has(r)) {
          if (high) {
            fixedVoltage.set(r, Math.max(fixedVoltage.get(r) ?? 0, highV));
          } else if (!fixedVoltage.has(r)) {
            fixedVoltage.set(r, 0);
          }
        }
      } else if (c.type === 'function_generator') {
        const on = c.properties.running !== false && !sourceFaultOpen;
        const freqHz = Math.max(0.1, Number(c.properties.freq_hz ?? 2));
        const ampV = on ? Math.max(0, Number(c.properties.amplitude_v ?? 5)) : 0;
        const offV = on ? Number(c.properties.offset_v ?? 0) : 0;
        const wf = String(c.properties.waveform ?? 'sine');
        const dutyPct = Number(c.properties.duty_pct ?? 50);
        const phaseRad = 2 * Math.PI * freqHz * simTimeSec;
        const instV = on ? offV + ampV * evalAcWaveform(wf, phaseRad, dutyPct) : 0;
        const rmsV = on ? (wf === 'square' ? ampV : ampV * Math.SQRT1_2) : 0;
        acInfoMap.set(c.id, { instantV: instV, rmsV, freqHz });

        const comRoot = uf.find(`${c.id}::COM`);
        const posRoot = uf.find(`${c.id}::+`);
        const negRoot = uf.find(`${c.id}::-`);
        const vCom = fixedVoltage.get(comRoot) ?? 0;
        if (on && posRoot !== comRoot) {
          const vDrive = freqHz <= 10 ? instV : offV + rmsV;
          fixedVoltage.set(posRoot, vCom + vDrive);
        }
        if (on && negRoot !== comRoot && negRoot !== posRoot) {
          const vDrive = freqHz <= 10 ? instV : offV + rmsV;
          fixedVoltage.set(negRoot, vCom - vDrive);
        }
      } else if (c.type === 'crystal_osc') {
        const running = c.properties.running !== false && !sourceFaultOpen;
        const freqHz = Math.max(1, Number(c.properties.freq_hz ?? 1000));
        const highV = Math.max(0.5, Number(c.properties.voltage ?? 5));
        const phase = ((simTimeSec * freqHz) % 1 + 1) % 1;
        const high = running && phase < 0.5;
        const instV = high ? highV : 0;
        acInfoMap.set(c.id, { instantV: instV, rmsV: running ? highV * 0.5 : 0, freqHz });
        const r = uf.find(`${c.id}::OUT`);
        if (!groundRoots.has(r)) {
          const vOut = running ? (freqHz <= 10 ? instV : highV * 0.5) : 0;
          fixedVoltage.set(r, vOut);
        }
      } else if (c.type === 'word_generator') {
        const running = c.properties.running !== false && !sourceFaultOpen;
        const mode = String(c.properties.mode ?? 'counter').toLowerCase();
        const freqHz = Math.max(0.1, Number(c.properties.freq_hz ?? 1));
        const highV = Math.max(0.5, Number(c.properties.voltage ?? 5));
        const stepIdx = Math.floor(simTimeSec * freqHz);
        let word = 0;
        if (running) {
          if (mode === 'static') {
            const parsed = parseInt(String(c.properties.pattern_hex ?? 'A'), 16);
            word = Number.isFinite(parsed) ? parsed & 15 : 0xa;
          } else if (mode === 'shift') {
            word = 1 << (stepIdx & 3);
          } else {
            word = stepIdx & 15;
          }
        }
        const clkPhase = ((simTimeSec * freqHz) % 1 + 1) % 1;
        const clkHi = running && clkPhase < 0.5;
        for (let b = 0; b < 4; b++) {
          const r = uf.find(`${c.id}::D${b}`);
          if (!groundRoots.has(r)) {
            fixedVoltage.set(r, (word >> b) & 1 ? highV : 0);
          }
        }
        const rClk = uf.find(`${c.id}::CLK`);
        if (!groundRoots.has(rClk)) {
          fixedVoltage.set(rClk, clkHi ? highV : 0);
        }
      } else if (MCU_TYPES.has(c.type)) {
        const spec = getMcuBoardSpec(c.type);
        if (spec) {
          const resolvedMcu = resolveComponentEfficiency(c, 90, realism, simTimeSec, 0.35);
          const vScale = resolvedMcu.activeImperfection ? resolvedMcu.voltageFactor : 1;
          const gndRoot = uf.find(`${c.id}::GND`);
          const p5Key = spec.powerPins.includes('5V')
            ? '5V'
            : spec.powerPins.includes('VCC')
              ? 'VCC'
              : null;
          const vinKey = spec.powerPins.includes('VIN')
            ? 'VIN'
            : spec.powerPins.includes('VSYS')
              ? 'VSYS'
              : null;
          const r5 = p5Key ? uf.find(`${c.id}::${p5Key}`) : null;
          const r3 = spec.powerPins.includes('3V3') ? uf.find(`${c.id}::3V3`) : null;
          const rVin = vinKey ? uf.find(`${c.id}::${vinKey}`) : null;

          if (c.properties.auto_power !== false) {
            if ((!r5 || r5 !== gndRoot) && (!r3 || r3 !== gndRoot)) {
              groundRoots.add(gndRoot);
              fixedVoltage.set(gndRoot, 0);
              if (r5 && !groundRoots.has(r5)) {
                fixedVoltage.set(r5, Math.max(fixedVoltage.get(r5) ?? 0, 5.0 * vScale));
              }
              if (r3 && !groundRoots.has(r3)) {
                fixedVoltage.set(r3, Math.max(fixedVoltage.get(r3) ?? 0, 3.3 * vScale));
              }
              if (spec.powerPins.includes('VU')) {
                const rVu = uf.find(`${c.id}::VU`);
                if (!groundRoots.has(rVu)) {
                  fixedVoltage.set(rVu, Math.max(fixedVoltage.get(rVu) ?? 0, 5.0 * vScale));
                }
              }
              if (spec.powerPins.includes('AVCC')) {
                const rAvcc = uf.find(`${c.id}::AVCC`);
                if (!groundRoots.has(rAvcc)) {
                  fixedVoltage.set(rAvcc, Math.max(fixedVoltage.get(rAvcc) ?? 0, 5.0 * vScale));
                }
              }
            }
          } else {
            // External supply mode: regulate onboard 5V/3V3 rails from VIN / VSYS / 5V / VCC
            const vGndNow = fixedVoltage.get(gndRoot) ?? finalNodeVoltage.get(`${c.id}::GND`) ?? 0;
            const vVinNow = vinKey
              ? (fixedVoltage.get(rVin!) ?? finalNodeVoltage.get(`${c.id}::${vinKey}`) ?? 0) - vGndNow
              : 0;
            const v5Now = p5Key
              ? (fixedVoltage.get(r5!) ?? finalNodeVoltage.get(`${c.id}::${p5Key}`) ?? 0) - vGndNow
              : 0;
            const vinMinThreshold =
              vinKey === 'VSYS' ? 2.0 : spec.logicVoltage === 3.3 ? 4.5 : 6.0;
            const vinRegulates = Boolean(vinKey && wiredPorts.has(`${c.id}::${vinKey}`) && vVinNow >= vinMinThreshold);
            const has5VSource = Boolean(p5Key && wiredPorts.has(`${c.id}::${p5Key}`) && v5Now >= 4.0);

            if (vinRegulates && r5 && r5 !== gndRoot && !groundRoots.has(r5)) {
              fixedVoltage.set(r5, Math.max(fixedVoltage.get(r5) ?? 0, vGndNow + 5.0 * vScale));
            }
            if ((vinRegulates || has5VSource) && r3 && r3 !== gndRoot && !groundRoots.has(r3)) {
              fixedVoltage.set(r3, Math.max(fixedVoltage.get(r3) ?? 0, vGndNow + 3.3 * vScale));
            }
          }
        }
      }
    }

    const applyDigitalOutputs = () => {
      for (const c of elecComps) {
        if (!DIGITAL_TYPES.has(c.type)) continue;
        const st = states[c.id];
        if (!st) continue;
        const drive = (portLbl: string, high: boolean, highV = 24) => {
          const r = uf.find(`${c.id}::${portLbl}`);
          if (groundRoots.has(r)) return;
          if (high) {
            fixedVoltage.set(r, Math.max(fixedVoltage.get(r) ?? 0, highV));
          } else if (!fixedVoltage.has(r)) {
            fixedVoltage.set(r, 0);
          }
        };
        if (c.type === 'plc_8i8o' || c.type === 'plc_16i16o') {
          const outPorts = c.type === 'plc_16i16o' ? PLC_16_OUTPUT_PORTS : PLC_OUTPUT_PORTS;
          for (const outPort of outPorts) {
            drive(outPort, Boolean(st.plcOutputs?.[outPort]), 24);
          }
        } else if (MCU_TYPES.has(c.type)) {
          const spec = getMcuBoardSpec(c.type);
          if (spec && st.energized && !st.brownout) {
            const resolvedMcu = resolveComponentEfficiency(c, 90, realism, simTimeSec, 0.35);
            const vScale = resolvedMcu.activeImperfection ? resolvedMcu.voltageFactor : 1;
            const mcuMode = String(c.properties.mode ?? 'follow');
            const pinModes = st.mcuMemory?.pinModes ?? {};
            const gndRoot = uf.find(`${c.id}::GND`);
            const vGndBase = fixedVoltage.get(gndRoot) ?? 0;
            const hasMcuAudioStream =
              (Boolean(c.properties.audio_track_name) && c.properties.audio_playing !== false) ||
              Boolean(c.properties.mic_passthrough);
            const targetAudioPin = String(c.properties.audio_pin ?? 'ALL').trim();
            for (const pin of spec.gpioPins) {
              const analogV = st.mcuAnalogOutputs?.[pin];
              const pm = pinModes[pin];
              const isAudioPin =
                hasMcuAudioStream &&
                wiredPorts.has(`${c.id}::${pin}`) &&
                (targetAudioPin === 'ALL' || targetAudioPin === '' || targetAudioPin === pin);
              const isDriven =
                isAudioPin ||
                pm === 'OUTPUT' ||
                analogV !== undefined ||
                (pm !== 'INPUT' &&
                  pm !== 'INPUT_PULLUP' &&
                  (Boolean(st.plcOutputs?.[pin]) ||
                    (mcuMode !== 'firmware' && spec.outputPins.includes(pin))));
              if (!isDriven) continue;
              if (isAudioPin && analogV === undefined && !st.plcOutputs?.[pin]) {
                const r = uf.find(`${c.id}::${pin}`);
                if (!groundRoots.has(r)) {
                  fixedVoltage.set(
                    r,
                    Math.max(fixedVoltage.get(r) ?? 0, vGndBase + spec.logicVoltage * 0.78 * vScale)
                  );
                }
              } else if (analogV !== undefined) {
                const scaledAnalogV = analogV * vScale;
                const vAbs = vGndBase + scaledAnalogV;
                const r = uf.find(`${c.id}::${pin}`);
                if (!groundRoots.has(r)) {
                  if (scaledAnalogV > 0.05) {
                    fixedVoltage.set(r, Math.max(fixedVoltage.get(r) ?? 0, vAbs));
                  } else if (!fixedVoltage.has(r)) {
                    fixedVoltage.set(r, vGndBase);
                  }
                }
              } else {
                const high = Boolean(st.plcOutputs?.[pin]);
                const r = uf.find(`${c.id}::${pin}`);
                if (!groundRoots.has(r)) {
                  if (high) {
                    fixedVoltage.set(r, Math.max(fixedVoltage.get(r) ?? 0, vGndBase + spec.logicVoltage * vScale));
                  } else if (!fixedVoltage.has(r)) {
                    fixedVoltage.set(r, vGndBase);
                  }
                }
              }
            }
          }
        } else if (c.type === 'plc') {
          drive('Q1', Boolean(st.logicOut));
          drive('Q2', !Boolean(st.logicOut));
        } else if (c.type === 'sr_latch') {
          drive('Q', Boolean(st.logicOut));
        } else if (c.type === 'd_flipflop' || c.type === 'jk_flipflop') {
          drive('Q', Boolean(st.logicOut));
          drive('Qn', !Boolean(st.logicOut));
        } else if (c.type === 'counter_4bit') {
          const cnt = (st.count ?? 0) & 15;
          drive('Q0', Boolean(cnt & 1), 5);
          drive('Q1', Boolean(cnt & 2), 5);
          drive('Q2', Boolean(cnt & 4), 5);
          drive('Q3', Boolean(cnt & 8), 5);
        } else if (c.type === 'adc_8bit') {
          const code = (st.count ?? 0) & 15;
          drive('D0', Boolean(code & 1), 5);
          drive('D1', Boolean(code & 2), 5);
          drive('D2', Boolean(code & 4), 5);
          drive('D3', Boolean(code & 8), 5);
        } else if (c.type === 'dac_4bit') {
          const rOut = uf.find(`${c.id}::VOUT`);
          if (!groundRoots.has(rOut)) {
            fixedVoltage.set(rOut, st.voltage ?? 0);
          }
        } else if (c.type === 'bcd_7seg_decoder') {
          const vHi = Math.max(1, Number(c.properties.voltage ?? 5));
          const code = (st.count ?? 0) & 15;
          drive('QA', Boolean(code & 1), vHi);
          drive('QB', Boolean(code & 2), vHi);
          drive('QC', Boolean(code & 4), vHi);
          drive('QD', Boolean(code & 8), vHi);
        } else if (c.type === 'adder_4bit') {
          const vHi = Math.max(1, Number(c.properties.voltage ?? 5));
          const sum = st.count ?? 0;
          drive('S0', Boolean(sum & 1), vHi);
          drive('S1', Boolean(sum & 2), vHi);
          drive('COUT', Boolean(sum & 4), vHi);
        } else if (c.type === 'demux_1_4') {
          const vHi = Math.max(1, Number(c.properties.voltage ?? 5));
          const sel = (st.count ?? 0) & 3;
          const inHi = Boolean(st.logicOut);
          for (let yi = 0; yi < 4; yi++) {
            drive(`Y${yi}`, inHi && sel === yi, vHi);
          }
        } else if (c.type === 'shift_reg_4bit') {
          const vHi = Math.max(1, Number(c.properties.voltage ?? 5));
          const reg = (st.count ?? 0) & 15;
          drive('Q0', Boolean(reg & 1), vHi);
          drive('Q1', Boolean(reg & 2), vHi);
          drive('Q2', Boolean(reg & 4), vHi);
          drive('Q3', Boolean(reg & 8), vHi);
        } else if (c.type === 'timer') {
          drive('OUT', Boolean(st.logicOut));
        } else {
          drive('Y', Boolean(st.logicOut));
        }
      }

      // Active analog/driver/regulator voltage outputs resolved from previous pass voltages
      for (const c of elecComps) {
        if (c.type === 'sound_mic_sensor') {
          const micActive =
            Boolean(c.properties.mic_live) ||
            Number(c.properties.sound_db ?? 45) >= Number(c.properties.sound_threshold_db ?? 70);
          const autoBias = c.properties.auto_power !== false || Boolean(c.properties.mic_live);
          const rMinus = uf.find(`${c.id}::-`);
          const rPlus = uf.find(`${c.id}::+`);
          const rOut = uf.find(`${c.id}::OUT`);
          if (autoBias && rPlus !== rMinus) {
            if (!fixedVoltage.has(rMinus)) {
              groundRoots.add(rMinus);
              fixedVoltage.set(rMinus, 0);
            }
            const vGndMic = fixedVoltage.get(rMinus) ?? 0;
            if (!groundRoots.has(rPlus) && !fixedVoltage.has(rPlus)) {
              fixedVoltage.set(rPlus, vGndMic + 5.0);
            }
            if (micActive && !groundRoots.has(rOut)) {
              const dbNorm = Math.max(0.35, Math.min(1, (Number(c.properties.sound_db ?? 75) - 30) / 70));
              fixedVoltage.set(rOut, Math.max(fixedVoltage.get(rOut) ?? 0, vGndMic + 5.0 * dbNorm));
            }
          }
        } else if (c.type === 'microphone_input') {
          const micStream = audioStreamBus.getMicStream(c.id);
          const micLive = Boolean(c.properties.mic_live) || Boolean(micStream?.active);
          const dbVal = micStream?.active ? micStream.levelDb : Number(c.properties.sound_db ?? 40);
          const micActive = micLive || dbVal >= 65;
          const autoBias = c.properties.auto_power !== false || micLive;
          const rGnd = uf.find(`${c.id}::GND`);
          const rVcc = uf.find(`${c.id}::VCC`);
          const rOut = uf.find(`${c.id}::OUT`);
          const rBus = uf.find(`${c.id}::BUS`);
          if (autoBias && rVcc !== rGnd) {
            if (!fixedVoltage.has(rGnd)) {
              groundRoots.add(rGnd);
              fixedVoltage.set(rGnd, 0);
            }
            const vGndMic = fixedVoltage.get(rGnd) ?? 0;
            if (!groundRoots.has(rVcc) && !fixedVoltage.has(rVcc)) {
              fixedVoltage.set(rVcc, vGndMic + 5.0);
            }
            const biasV = Number(c.properties.bias_v ?? 2.5);
            if (micActive) {
              const outV = micStream?.active
                ? micStream.adcVoltageV
                : Math.min(4.8, biasV + Math.max(0.4, (dbVal - 32) / 50));
              if (!groundRoots.has(rOut)) {
                fixedVoltage.set(rOut, Math.max(fixedVoltage.get(rOut) ?? 0, vGndMic + outV));
              }
              if (!groundRoots.has(rBus)) {
                fixedVoltage.set(rBus, Math.max(fixedVoltage.get(rBus) ?? 0, vGndMic + 3.3));
              }
            } else if (!groundRoots.has(rOut) && !fixedVoltage.has(rOut)) {
              fixedVoltage.set(rOut, vGndMic + biasV);
            }
          }
        } else if (c.type === 'lighting_controller') {
          if (lightingActive.get(c.id) && !wiredPorts.has(`${c.id}::COM`) && wiredPorts.has(`${c.id}::OUT`)) {
            const rGnd = uf.find(`${c.id}::GND`);
            const rVcc = uf.find(`${c.id}::VCC`);
            const rOut = uf.find(`${c.id}::OUT`);
            const vccWired = wiredPorts.has(`${c.id}::VCC`);
            if (!fixedVoltage.has(rGnd) && !vccWired && c.properties.auto_power !== false) {
              groundRoots.add(rGnd);
              fixedVoltage.set(rGnd, 0);
            }
            const vGndLc = fixedVoltage.get(rGnd) ?? finalNodeVoltage.get(`${c.id}::GND`) ?? 0;
            const vVccLc = vccWired
              ? Math.max(0, (fixedVoltage.get(rVcc) ?? finalNodeVoltage.get(`${c.id}::VCC`) ?? 0) - vGndLc)
              : Math.max(1, Number(c.properties.supply_v ?? 24));
            const brightness = Math.max(0, Math.min(100, Number(c.properties.brightness_pct ?? 100)));
            const vOutTarget = vVccLc * (brightness / 100);
            if (!groundRoots.has(rOut) && vOutTarget > 0) {
              fixedVoltage.set(rOut, Math.max(fixedVoltage.get(rOut) ?? 0, vGndLc + vOutTarget));
            }
          }
        } else if (LINEAR_REGULATOR_TYPES.has(c.type)) {
          const vIn = finalNodeVoltage.get(`${c.id}::IN`) ?? 0;
          const vGnd = finalNodeVoltage.get(`${c.id}::GND`) ?? 0;
          const vOutNom = Number(c.properties.v_out ?? (c.type === 'reg_ams1117_3v3' ? 3.3 : c.type === 'reg_7812' ? 12 : 5));
          const vDrop = Number(c.properties.v_drop ?? 1.5);
          const vDiff = vIn - vGnd;
          const rOut = uf.find(`${c.id}::OUT`);
          if (vDiff > 0.5 && !groundRoots.has(rOut)) {
            const regulated = Math.min(vOutNom, Math.max(0, vDiff - vDrop));
            fixedVoltage.set(rOut, Math.max(fixedVoltage.get(rOut) ?? 0, vGnd + regulated));
          }
        } else if (c.type === 'ne555_timer') {
          const vVcc = finalNodeVoltage.get(`${c.id}::VCC`) ?? 0;
          const vGnd = finalNodeVoltage.get(`${c.id}::GND`) ?? 0;
          const vRst = finalNodeVoltage.get(`${c.id}::RST`) ?? vVcc;
          const rstOk = !wiredPorts.has(`${c.id}::RST`) || vRst - vGnd >= 1.0;
          const powered = vVcc - vGnd >= 4.0 && rstOk;
          const freqHz = Math.max(0.1, Math.min(50, Number(c.properties.freq_hz ?? 2)));
          const duty = Math.max(5, Math.min(95, Number(c.properties.duty_pct ?? 50))) / 100;
          const phase = ((simTimeSec * freqHz) % 1 + 1) % 1;
          const high = powered && phase < duty;
          const rOut = uf.find(`${c.id}::OUT`);
          if (!groundRoots.has(rOut)) {
            if (high) fixedVoltage.set(rOut, Math.max(fixedVoltage.get(rOut) ?? 0, Math.max(0, vVcc - 1.2)));
            else if (!fixedVoltage.has(rOut)) fixedVoltage.set(rOut, vGnd);
          }
        } else if (c.type === 'opamp_lm358') {
          const vVcc = finalNodeVoltage.get(`${c.id}::VCC`) ?? 0;
          const vGnd = finalNodeVoltage.get(`${c.id}::GND`) ?? 0;
          const vP = finalNodeVoltage.get(`${c.id}::IN+`) ?? 0;
          const vM = finalNodeVoltage.get(`${c.id}::IN-`) ?? 0;
          const rOut = uf.find(`${c.id}::OUT`);
          if (vVcc - vGnd >= 2.8 && !groundRoots.has(rOut)) {
            const isComp = String(c.properties.mode ?? 'comparator') === 'comparator';
            const gain = Math.max(1, Number(c.properties.gain ?? 10));
            const vSwing = isComp
              ? vP >= vM
                ? Math.max(0, vVcc - vGnd - 1.2)
                : 0
              : Math.max(0, Math.min(vVcc - vGnd - 1.2, (vP - vM) * gain));
            fixedVoltage.set(rOut, Math.max(fixedVoltage.get(rOut) ?? 0, vGnd + vSwing));
          }
        } else if (c.type === 'opamp_741') {
          const vpWired = wiredPorts.has(`${c.id}::V+`);
          const vmWired = wiredPorts.has(`${c.id}::V-`);
          const vPlus = vpWired ? (finalNodeVoltage.get(`${c.id}::V+`) ?? 15) : 15;
          const vMinus = vmWired ? (finalNodeVoltage.get(`${c.id}::V-`) ?? -15) : -15;
          const vP = finalNodeVoltage.get(`${c.id}::IN+`) ?? 0;
          const vM = finalNodeVoltage.get(`${c.id}::IN-`) ?? 0;
          const rOut = uf.find(`${c.id}::OUT`);
          if (vPlus - vMinus >= 2.0 && !groundRoots.has(rOut)) {
            const margin = Math.max(0, Number(c.properties.v_sat_margin ?? 1.2));
            const vHi = vPlus - margin;
            const vLo = vMinus + margin;
            const mode = String(c.properties.mode ?? 'amplifier');
            const gain = Math.max(1, Number(c.properties.gain ?? 10));
            const rawOut =
              mode === 'comparator'
                ? vP >= vM
                  ? vHi
                  : vLo
                : mode === 'buffer'
                  ? vP
                  : (vP - vM) * gain;
            const clamped = Math.max(vLo, Math.min(vHi, rawOut));
            fixedVoltage.set(rOut, clamped);
          }
        } else if (c.type === 'comparator_lm339') {
          const vccWired = wiredPorts.has(`${c.id}::VCC`);
          const vVcc = vccWired ? (finalNodeVoltage.get(`${c.id}::VCC`) ?? 5) : 5;
          const vGnd = wiredPorts.has(`${c.id}::GND`) ? (finalNodeVoltage.get(`${c.id}::GND`) ?? 0) : 0;
          const vP = finalNodeVoltage.get(`${c.id}::IN+`) ?? 0;
          const vM = finalNodeVoltage.get(`${c.id}::IN-`) ?? 0;
          const hyst = Math.max(0, Number(c.properties.hysteresis_v ?? 0.05));
          const st = states[c.id];
          const prevOut = Boolean(st?.logicOut);
          let nextOut = prevOut;
          if (!prevOut && vP - vM >= hyst) nextOut = true;
          else if (prevOut && vM - vP >= hyst) nextOut = false;
          if (st) st.logicOut = nextOut;
          const rOut = uf.find(`${c.id}::OUT`);
          if (vVcc - vGnd >= 2.0 && !groundRoots.has(rOut)) {
            fixedVoltage.set(rOut, nextOut ? vVcc : vGnd);
          }
        } else if (c.type === 'inst_amp_ina128') {
          const vVcc = wiredPorts.has(`${c.id}::VCC`) ? (finalNodeVoltage.get(`${c.id}::VCC`) ?? 15) : 15;
          const vGnd = wiredPorts.has(`${c.id}::GND`) ? (finalNodeVoltage.get(`${c.id}::GND`) ?? 0) : 0;
          const vRef = wiredPorts.has(`${c.id}::REF`) ? (finalNodeVoltage.get(`${c.id}::REF`) ?? vGnd) : vGnd;
          const vP = finalNodeVoltage.get(`${c.id}::IN+`) ?? 0;
          const vM = finalNodeVoltage.get(`${c.id}::IN-`) ?? 0;
          const rg = Math.max(10, Number(c.properties.rg_ohm ?? 5000));
          const gain = 1 + 50000 / rg;
          const vOut = Math.max(vGnd, Math.min(vVcc, vRef + (vP - vM) * gain));
          const rOut = uf.find(`${c.id}::OUT`);
          if (!groundRoots.has(rOut)) {
            fixedVoltage.set(rOut, vOut);
          }
        } else if (c.type === 'vcvs_source') {
          const vCp = finalNodeVoltage.get(`${c.id}::C+`) ?? 0;
          const vCm = finalNodeVoltage.get(`${c.id}::C-`) ?? 0;
          const gain = Number(c.properties.gain ?? 2.0);
          const rOm = uf.find(`${c.id}::O-`);
          const rOp = uf.find(`${c.id}::O+`);
          if (!fixedVoltage.has(rOm)) fixedVoltage.set(rOm, 0);
          const vOm = fixedVoltage.get(rOm) ?? 0;
          if (rOp !== rOm && !groundRoots.has(rOp)) {
            fixedVoltage.set(rOp, vOm + gain * (vCp - vCm));
          }
        } else if (c.type === 'ccvs_source') {
          const vCp = finalNodeVoltage.get(`${c.id}::C+`) ?? 0;
          const vCm = finalNodeVoltage.get(`${c.id}::C-`) ?? 0;
          const iCtrl = (vCp - vCm) / 0.1;
          const rm = Number(c.properties.rm ?? 100);
          const rOm = uf.find(`${c.id}::O-`);
          const rOp = uf.find(`${c.id}::O+`);
          if (!fixedVoltage.has(rOm)) fixedVoltage.set(rOm, 0);
          const vOm = fixedVoltage.get(rOm) ?? 0;
          if (rOp !== rOm && !groundRoots.has(rOp)) {
            fixedVoltage.set(rOp, vOm + rm * iCtrl);
          }
        } else if (c.type === 'l298n_driver' || c.type === 'tb6612_driver') {
          const isTb = c.type === 'tb6612_driver';
          const vVcc = finalNodeVoltage.get(`${c.id}::VCC`) ?? 0;
          const vGnd = finalNodeVoltage.get(`${c.id}::GND`) ?? 0;
          const in1Lbl = isTb ? 'AIN1' : 'IN1';
          const in2Lbl = isTb ? 'AIN2' : 'IN2';
          const enLbl = isTb ? 'PWMA' : 'ENA';
          const out1Lbl = isTb ? 'AO1' : 'OUT1';
          const out2Lbl = isTb ? 'AO2' : 'OUT2';
          const in1Hi = (finalNodeVoltage.get(`${c.id}::${in1Lbl}`) ?? 0) - vGnd >= 1.8;
          const in2Hi = (finalNodeVoltage.get(`${c.id}::${in2Lbl}`) ?? 0) - vGnd >= 1.8;
          const enOk = !wiredPorts.has(`${c.id}::${enLbl}`) || (finalNodeVoltage.get(`${c.id}::${enLbl}`) ?? 0) - vGnd >= 1.8;
          const vDrop = isTb ? 0.2 : Number(c.properties.voltage_drop_v ?? 1.4);
          const vDrive = Math.max(0, vVcc - vGnd - vDrop);
          if (vVcc - vGnd >= 2.7 && enOk && in1Hi !== in2Hi) {
            const r1 = uf.find(`${c.id}::${out1Lbl}`);
            const r2 = uf.find(`${c.id}::${out2Lbl}`);
            if (in1Hi && !groundRoots.has(r1)) fixedVoltage.set(r1, vGnd + vDrive);
            else if (!groundRoots.has(r1)) fixedVoltage.set(r1, vGnd);
            if (in2Hi && !groundRoots.has(r2)) fixedVoltage.set(r2, vGnd + vDrive);
            else if (!groundRoots.has(r2)) fixedVoltage.set(r2, vGnd);
          }
        } else if (c.type === 'rotary_encoder') {
          const vP = finalNodeVoltage.get(`${c.id}::+`) ?? 0;
          const vM = finalNodeVoltage.get(`${c.id}::-`) ?? 0;
          if (vP - vM >= 3.0) {
            const step = Math.max(5, Number(c.properties.detent_step ?? 15));
            const deg = Number(c.properties.position_deg ?? 0) + (c.properties.auto_spin ? simTimeSec * 90 : 0);
            const idx = Math.floor(deg / step) & 3;
            const clkHi = idx === 1 || idx === 2;
            const dtHi = idx === 2 || idx === 3;
            const swHi = !Boolean(c.properties.actuated);
            const setPin = (lbl: string, hi: boolean) => {
              const r = uf.find(`${c.id}::${lbl}`);
              if (!groundRoots.has(r)) fixedVoltage.set(r, hi ? vP : vM);
            };
            setPin('CLK', clkHi);
            setPin('DT', dtHi);
            setPin('SW', swHi);
          }
        } else if (c.type === 'joystick_2axis') {
          const vP = finalNodeVoltage.get(`${c.id}::VCC`) ?? 0;
          const vM = finalNodeVoltage.get(`${c.id}::GND`) ?? 0;
          if (vP - vM >= 3.0) {
            const vSpan = vP - vM;
            const vx = vM + (Math.max(0, Math.min(100, Number(c.properties.x_pct ?? 50))) / 100) * vSpan;
            const vy = vM + (Math.max(0, Math.min(100, Number(c.properties.y_pct ?? 50))) / 100) * vSpan;
            const rX = uf.find(`${c.id}::VRX`);
            const rY = uf.find(`${c.id}::VRY`);
            const rSw = uf.find(`${c.id}::SW`);
            if (!groundRoots.has(rX)) fixedVoltage.set(rX, vx);
            if (!groundRoots.has(rY)) fixedVoltage.set(rY, vy);
            if (!groundRoots.has(rSw)) fixedVoltage.set(rSw, c.properties.actuated ? vM : vP);
          }
        }
      }
    };

    if (pass > 0) {
      applyDigitalOutputs();
    }

    // Collect linear, reactive (C/L), semiconductor, meter, and module branches
    const branches: LinearBranch[] = [];
    const currentSourceClamps: Array<{ rootPos: string; rootNeg: string; maxV: number }> = [];

    // Precompute AC/DC connectivity graph once per pass for reactive impedance resolution
    const acUf = new UnionFind();
    for (const ec of elecConns) acUf.union(ec.u, ec.v);
    for (const oc of elecComps) {
      if (oc.type === 'switch_toggle' || oc.type === 'switch_push') {
        if (Boolean(oc.properties.actuated)) acUf.union(`${oc.id}::1`, `${oc.id}::2`);
      } else if (oc.type === 'switch_push_nc' || oc.type === 'estop_nc') {
        if (!Boolean(oc.properties.actuated)) acUf.union(`${oc.id}::1`, `${oc.id}::2`);
      } else if (oc.type === 'fuse' && !states[oc.id]?.blown) {
        acUf.union(`${oc.id}::1`, `${oc.id}::2`);
      } else if (oc.type === 'circuit_breaker' && oc.properties.actuated !== false && !states[oc.id]?.tripped) {
        acUf.union(`${oc.id}::1`, `${oc.id}::2`);
      } else if (oc.type === 'ammeter') {
        acUf.union(`${oc.id}::+`, `${oc.id}::-`);
      } else if (oc.type === 'current_probe') {
        acUf.union(`${oc.id}::IN`, `${oc.id}::OUT`);
      } else if (oc.type === 'wattmeter') {
        acUf.union(`${oc.id}::IN+`, `${oc.id}::OUT+`);
      } else if (oc.type === 'resistor' || oc.type === 'inductor' || oc.type === 'thermistor_ntc' || oc.type === 'photoresistor_ldr') {
        acUf.union(`${oc.id}::1`, `${oc.id}::2`);
      } else if (oc.type === 'spdt_switch') {
        acUf.union(`${oc.id}::COM`, Boolean(oc.properties.actuated) ? `${oc.id}::NO` : `${oc.id}::NC`);
      } else if (oc.type === 'dpdt_switch') {
        const act = Boolean(oc.properties.actuated);
        acUf.union(`${oc.id}::C1`, act ? `${oc.id}::NO1` : `${oc.id}::NC1`);
        acUf.union(`${oc.id}::C2`, act ? `${oc.id}::NO2` : `${oc.id}::NC2`);
      } else if (oc.type === 'dip_switch_4') {
        for (const idx of [1, 2, 3, 4]) {
          if (Boolean(oc.properties[`sw${idx}`])) acUf.union(`${oc.id}::${idx}A`, `${oc.id}::${idx}B`);
        }
      } else if (oc.type === 'capacitor' || oc.type === 'cap_electrolytic') {
        acUf.union(`${oc.id}::+`, `${oc.id}::-`);
      } else if (oc.type === 'cap_variable') {
        acUf.union(`${oc.id}::1`, `${oc.id}::2`);
      } else if (oc.type === 'lamp' || oc.type === 'solenoid' || oc.type === 'buzzer') {
        acUf.union(`${oc.id}::A`, `${oc.id}::K`);
      } else if (oc.type === 'dc_motor' || oc.type === 'vibration_motor' || oc.type === 'speaker_8ohm') {
        acUf.union(`${oc.id}::+`, `${oc.id}::-`);
      } else if (oc.type === 'relay') {
        acUf.union(`${oc.id}::A1`, `${oc.id}::A2`);
      } else if (oc.type === 'ssr_module' && ssrActive.get(oc.id)) {
        acUf.union(`${oc.id}::L1`, `${oc.id}::T1`);
      } else if (oc.type === 'lighting_controller' && lightingActive.get(oc.id)) {
        acUf.union(`${oc.id}::COM`, `${oc.id}::OUT`);
      } else if (oc.type === 'relay_contact_no' && energizedRelayTags.has(normalizeTag(oc.properties.tag, 'K1'))) {
        acUf.union(`${oc.id}::1`, `${oc.id}::2`);
      } else if (oc.type === 'relay_contact_nc' && !energizedRelayTags.has(normalizeTag(oc.properties.tag, 'K1'))) {
        acUf.union(`${oc.id}::1`, `${oc.id}::2`);
      } else if (oc.type === 'relay_module') {
        const modState = relayModuleActive.get(oc.id);
        if (modState?.ch1) acUf.union(`${oc.id}::COM1`, `${oc.id}::NO1`);
        if (modState?.ch2) acUf.union(`${oc.id}::COM2`, `${oc.id}::NO2`);
      }
    }

    // Detect active AC excitation across transformer primaries (supports cascaded transformers)
    const txAcFreqMap = new Map<string, number>();
    for (let hop = 0; hop < 3; hop++) {
      for (const tx of elecComps) {
        if (tx.type !== 'transformer' || txAcFreqMap.has(tx.id)) continue;
        const p1Root = acUf.find(`${tx.id}::P1`);
        const p2Root = acUf.find(`${tx.id}::P2`);
        if (p1Root === p2Root) continue;
        let detectedFreq = 0;
        let hasDcOnPri = false;
        for (const oc of elecComps) {
          if (oc.type === 'dc_supply' || oc.type === 'battery' || oc.type === 'buck_converter') {
            const r = oc.type === 'buck_converter' ? acUf.find(`${oc.id}::OUT+`) : acUf.find(`${oc.id}::+`);
            if (r === p1Root || r === p2Root) hasDcOnPri = true;
          } else if (oc.type === 'ac_source' && oc.properties.running !== false) {
            const rl = acUf.find(`${oc.id}::L`);
            const rn = acUf.find(`${oc.id}::N`);
            if (rl === p1Root || rl === p2Root || rn === p1Root || rn === p2Root) {
              detectedFreq = Math.max(detectedFreq, Math.max(0.1, Number(oc.properties.freq_hz ?? 50)));
            }
          } else if (oc.type === 'vfd_drive' && states[oc.id]?.energized) {
            const ru = acUf.find(`${oc.id}::U`);
            const rv = acUf.find(`${oc.id}::V`);
            if (ru === p1Root || ru === p2Root || rv === p1Root || rv === p2Root) {
              detectedFreq = Math.max(detectedFreq, Math.max(0.5, Number(oc.properties.freq_hz ?? 50)));
            }
          } else if (oc.type === 'three_phase_source' && oc.properties.running !== false) {
            const r1 = acUf.find(`${oc.id}::L1`);
            const r2 = acUf.find(`${oc.id}::L2`);
            const r3 = acUf.find(`${oc.id}::L3`);
            if (
              r1 === p1Root ||
              r2 === p1Root ||
              r3 === p1Root ||
              r1 === p2Root ||
              r2 === p2Root ||
              r3 === p2Root
            ) {
              detectedFreq = Math.max(detectedFreq, Math.max(0.1, Number(oc.properties.freq_hz ?? 50)));
            }
          } else if (oc.type === 'transformer' && oc.id !== tx.id && txAcFreqMap.has(oc.id)) {
            const rs1 = acUf.find(`${oc.id}::S1`);
            const rs2 = acUf.find(`${oc.id}::S2`);
            if (rs1 === p1Root || rs2 === p1Root || rs1 === p2Root || rs2 === p2Root) {
              detectedFreq = Math.max(detectedFreq, txAcFreqMap.get(oc.id)!);
            }
          }
        }
        if (!hasDcOnPri && detectedFreq > 0) {
          txAcFreqMap.set(tx.id, detectedFreq);
        }
      }
    }

    const resolveEffectiveAcFreq = (comp: CircuitComponent, primaryPort: string): number => {
      const explicitFreq = Math.max(0, Number(comp.properties.frequency ?? 0));
      if (explicitFreq > 0) return explicitFreq;
      const compRoot = acUf.find(`${comp.id}::${primaryPort}`);
      let acZoneFreq = 0;
      let hasDcInZone = false;
      for (const oc of elecComps) {
        if (oc.type === 'dc_supply' || oc.type === 'battery' || oc.type === 'buck_converter') {
          const r = oc.type === 'buck_converter' ? acUf.find(`${oc.id}::OUT+`) : acUf.find(`${oc.id}::+`);
          if (r === compRoot) hasDcInZone = true;
        } else if (oc.type === 'bridge_rectifier') {
          if (acUf.find(`${oc.id}::+`) === compRoot) hasDcInZone = true;
        } else if (oc.type === 'ac_source' && oc.properties.running !== false) {
          const f = Math.max(0.1, Number(oc.properties.freq_hz ?? 50));
          if (f > 10 && acUf.find(`${oc.id}::L`) === compRoot) {
            acZoneFreq = Math.max(acZoneFreq, f);
          }
        } else if (oc.type === 'function_generator' && oc.properties.running !== false) {
          const f = Math.max(0.1, Number(oc.properties.freq_hz ?? 2));
          if (f > 10 && (acUf.find(`${oc.id}::+`) === compRoot || acUf.find(`${oc.id}::-`) === compRoot)) {
            acZoneFreq = Math.max(acZoneFreq, f);
          }
        } else if (oc.type === 'crystal_osc' && oc.properties.running !== false) {
          const f = Math.max(1, Number(oc.properties.freq_hz ?? 1000));
          if (f > 10 && acUf.find(`${oc.id}::OUT`) === compRoot) {
            acZoneFreq = Math.max(acZoneFreq, f);
          }
        } else if (oc.type === 'vfd_drive' && states[oc.id]?.energized) {
          const f = Math.max(0.5, Number(oc.properties.freq_hz ?? 50));
          if (f > 10 && acUf.find(`${oc.id}::U`) === compRoot) {
            acZoneFreq = Math.max(acZoneFreq, f);
          }
        } else if (oc.type === 'three_phase_source' && oc.properties.running !== false) {
          const f = Math.max(0.1, Number(oc.properties.freq_hz ?? 50));
          if (
            f > 10 &&
            (acUf.find(`${oc.id}::L1`) === compRoot ||
              acUf.find(`${oc.id}::L2`) === compRoot ||
              acUf.find(`${oc.id}::L3`) === compRoot)
          ) {
            acZoneFreq = Math.max(acZoneFreq, f);
          }
        } else if (oc.type === 'transformer') {
          const txF = txAcFreqMap.get(oc.id) ?? 0;
          if (
            txF > 10 &&
            (acUf.find(`${oc.id}::S1`) === compRoot || acUf.find(`${oc.id}::S2`) === compRoot)
          ) {
            acZoneFreq = Math.max(acZoneFreq, txF);
          }
        }
      }
      return !hasDcInZone && acZoneFreq > 10 ? acZoneFreq : 0;
    };

    for (const c of elecComps) {
      const fault = getComponentFaultMode(c);
      if (c.type === 'lamp') {
        branches.push({
          compId: c.id,
          kind: 'load',
          portA: `${c.id}::A`,
          portB: `${c.id}::K`,
          resistanceOhm:
            fault === 'open_circuit'
              ? 1e8
              : fault === 'short_circuit'
                ? 0.05
                : Math.max(0.5, Number(c.properties.resistance ?? 48)),
        });
      } else if (c.type === 'buzzer') {
        branches.push({
          compId: c.id,
          kind: 'load',
          portA: `${c.id}::A`,
          portB: `${c.id}::K`,
          resistanceOhm:
            fault === 'open_circuit'
              ? 1e8
              : fault === 'short_circuit'
                ? 0.05
                : Math.max(1, Number(c.properties.resistance ?? 120)),
        });
      } else if (c.type === 'solenoid') {
        const rCoil = Math.max(0.5, Number(c.properties.resistance ?? 24));
        const indMh = Math.max(0, Number(c.properties.inductance_mh ?? 40));
        const effFreq = resolveEffectiveAcFreq(c, 'A');
        const { xlOhm, impedanceOhm } = computeInductiveImpedance(indMh, rCoil, effFreq);
        branches.push({
          compId: c.id,
          kind: 'solenoid',
          portA: `${c.id}::A`,
          portB: `${c.id}::K`,
          resistanceOhm:
            fault === 'open_circuit' ? 1e8 : fault === 'short_circuit' ? 0.05 : impedanceOhm,
          reactanceOhm: fault === 'none' ? xlOhm : 0,
          freqHz: effFreq,
        });
      } else if (c.type === 'relay') {
        const rCoil = Math.max(0.5, Number(c.properties.resistance ?? 120));
        const indMh = Math.max(0, Number(c.properties.inductance_mh ?? 80));
        const effFreq = resolveEffectiveAcFreq(c, 'A1');
        const { xlOhm, impedanceOhm } = computeInductiveImpedance(indMh, rCoil, effFreq);
        branches.push({
          compId: c.id,
          kind: 'relay',
          portA: `${c.id}::A1`,
          portB: `${c.id}::A2`,
          resistanceOhm:
            fault === 'open_circuit' ? 1e8 : fault === 'short_circuit' ? 0.05 : impedanceOhm,
          reactanceOhm: fault === 'none' ? xlOhm : 0,
          freqHz: effFreq,
        });
      } else if (c.type === 'resistor') {
        branches.push({
          compId: c.id,
          kind: 'resistor',
          portA: `${c.id}::1`,
          portB: `${c.id}::2`,
          resistanceOhm:
            fault === 'open_circuit'
              ? 1e8
              : fault === 'short_circuit'
                ? 0.05
                : Math.max(0.1, Number(c.properties.resistance ?? 100)),
        });
      } else if (c.type === 'potentiometer') {
        const rTotal = Math.max(1, Number(c.properties.resistance ?? 1000));
        const wiper = Math.max(0.01, Math.min(0.99, Number(c.properties.wiper_pct ?? 50) / 100));
        branches.push({
          compId: c.id,
          kind: 'pot_1w',
          portA: `${c.id}::1`,
          portB: `${c.id}::W`,
          resistanceOhm: Math.max(0.5, rTotal * (1 - wiper)),
        });
        branches.push({
          compId: c.id,
          kind: 'pot_w2',
          portA: `${c.id}::W`,
          portB: `${c.id}::2`,
          resistanceOhm: Math.max(0.5, rTotal * wiper),
        });
      } else if (c.type === 'capacitor' || c.type === 'cap_electrolytic' || c.type === 'cap_variable') {
        const portA = c.type === 'cap_variable' ? '1' : '+';
        const portB = c.type === 'cap_variable' ? '2' : '-';
        const baseUf = Math.max(0.1, Number(c.properties.capacitance_uf ?? (c.type === 'cap_electrolytic' ? 470 : c.type === 'cap_variable' ? 100 : 1000)));
        const varScale =
          c.type === 'cap_variable'
            ? Math.max(0.05, Math.min(1, Number(c.properties.position_pct ?? 50) / 100))
            : 1;
        const capUf = Math.max(0.1, baseUf * varScale);
        const capF = capUf * 1e-6;
        const esr = Math.max(0.05, Number(c.properties.esr_ohm ?? 0.2));
        const effFreq = resolveEffectiveAcFreq(c, portA);
        if (effFreq > 0) {
          const { xcOhm, impedanceOhm } = computeCapacitiveImpedance(capUf, esr, effFreq);
          branches.push({
            compId: c.id,
            kind: 'capacitor',
            portA: `${c.id}::${portA}`,
            portB: `${c.id}::${portB}`,
            resistanceOhm: impedanceOhm,
            reactanceOhm: xcOhm,
            freqHz: effFreq,
          });
        } else {
          const rEq = esr + dtEff / capF;
          const vPrev = states[c.id]?.capVoltage ?? 0;
          branches.push({
            compId: c.id,
            kind: 'capacitor',
            portA: `${c.id}::${portA}`,
            portB: `${c.id}::${portB}`,
            resistanceOhm: rEq,
            iNorton: vPrev / rEq,
          });
        }
      } else if (c.type === 'inductor') {
        const indMh = Math.max(0.01, Number(c.properties.inductance_mh ?? 100));
        const indH = indMh * 1e-3;
        const dcr = Math.max(0.2, Number(c.properties.dcr_ohm ?? 2));
        const effFreq = resolveEffectiveAcFreq(c, '1');
        if (effFreq > 0) {
          const { xlOhm, impedanceOhm } = computeInductiveImpedance(indMh, dcr, effFreq);
          branches.push({
            compId: c.id,
            kind: 'inductor',
            portA: `${c.id}::1`,
            portB: `${c.id}::2`,
            resistanceOhm: impedanceOhm,
            reactanceOhm: xlOhm,
            freqHz: effFreq,
          });
        } else {
          const rEq = dcr + indH / dtEff;
          const iPrev = states[c.id]?.indCurrentA ?? 0;
          branches.push({
            compId: c.id,
            kind: 'inductor',
            portA: `${c.id}::1`,
            portB: `${c.id}::2`,
            resistanceOhm: rEq,
            iNorton: -((indH / dtEff) * iPrev) / rEq,
          });
        }
      } else if (c.type === 'ideal_diode') {
        const vA = finalNodeVoltage.get(`${c.id}::A`) ?? 0;
        const vK = finalNodeVoltage.get(`${c.id}::K`) ?? 0;
        const wasOn = Boolean(diodeConducting.get(c.id));
        const evalRes =
          pass === 0
            ? { forwardBiased: wasOn, rBranchOhm: wasOn ? 0.05 : 1e8 }
            : evaluateIdealDiodeConduction(vA, vK, wasOn);
        diodeConducting.set(c.id, evalRes.forwardBiased);
        branches.push({
          compId: c.id,
          kind: evalRes.forwardBiased ? 'ideal_diode_on' : 'ideal_diode_off',
          portA: `${c.id}::A`,
          portB: `${c.id}::K`,
          resistanceOhm: evalRes.rBranchOhm,
        });
      } else if (c.type === 'diode' || c.type === 'schottky_diode') {
        const defaultVf = c.type === 'schottky_diode' ? 0.3 : 0.7;
        const vf = Math.max(0, Number(c.properties.vf ?? defaultVf));
        const vA = finalNodeVoltage.get(`${c.id}::A`) ?? 0;
        const vK = finalNodeVoltage.get(`${c.id}::K`) ?? 0;
        const thresh = vf === 0 ? (Boolean(diodeConducting.get(c.id)) ? -1e-4 : 1e-4) : vf - 0.02;
        const cond = pass === 0 ? Boolean(diodeConducting.get(c.id)) : vA - vK >= thresh;
        diodeConducting.set(c.id, cond);
        if (cond) {
          const rOn = vf === 0 ? 0.05 : 0.5;
          branches.push({
            compId: c.id,
            kind: 'diode_on',
            portA: `${c.id}::A`,
            portB: `${c.id}::K`,
            resistanceOhm: rOn,
            iNorton: vf / rOn,
          });
        } else {
          branches.push({
            compId: c.id,
            kind: 'diode_off',
            portA: `${c.id}::A`,
            portB: `${c.id}::K`,
            resistanceOhm: 1e7,
          });
        }
      } else if (c.type === 'zener_diode') {
        const vf = Math.max(0.1, Number(c.properties.vf ?? 0.7));
        const vz = Math.max(1.0, Number(c.properties.vz ?? 5.1));
        const vA = finalNodeVoltage.get(`${c.id}::A`) ?? 0;
        const vK = finalNodeVoltage.get(`${c.id}::K`) ?? 0;
        const fwdCond = pass === 0 ? Boolean(diodeConducting.get(c.id)) : vA - vK >= vf - 0.02;
        const revCond = !fwdCond && (pass === 0 ? Boolean(zenerBreakdown.get(c.id)) : vK - vA >= vz - 0.02);
        diodeConducting.set(c.id, fwdCond);
        zenerBreakdown.set(c.id, revCond);
        if (fwdCond) {
          const rOn = 0.5;
          branches.push({
            compId: c.id,
            kind: 'zener_fwd',
            portA: `${c.id}::A`,
            portB: `${c.id}::K`,
            resistanceOhm: rOn,
            iNorton: vf / rOn,
          });
        } else if (revCond) {
          const rZ = 0.5;
          branches.push({
            compId: c.id,
            kind: 'zener_rev',
            portA: `${c.id}::K`,
            portB: `${c.id}::A`,
            resistanceOhm: rZ,
            iNorton: vz / rZ,
          });
        } else {
          branches.push({
            compId: c.id,
            kind: 'diode_off',
            portA: `${c.id}::A`,
            portB: `${c.id}::K`,
            resistanceOhm: 1e7,
          });
        }
      } else if (c.type === 'led_indicator') {
        if (fault === 'open_circuit') {
          branches.push({
            compId: c.id,
            kind: 'led_off',
            portA: `${c.id}::A`,
            portB: `${c.id}::K`,
            resistanceOhm: 1e8,
          });
        } else if (fault === 'short_circuit') {
          branches.push({
            compId: c.id,
            kind: 'led_on',
            portA: `${c.id}::A`,
            portB: `${c.id}::K`,
            resistanceOhm: 0.05,
          });
        } else {
          const vf = Math.max(0.5, Number(c.properties.vf ?? 2.0));
          const rLed = Math.max(1, Number(c.properties.resistance ?? 220));
          const blinkMode = String(c.properties.blink_mode ?? 'steady');
          const blinkOn =
            blinkMode === 'blink_1hz'
              ? Math.sin(2 * Math.PI * 1 * simTimeSec) >= 0
              : blinkMode === 'blink_2hz'
                ? Math.sin(2 * Math.PI * 2 * simTimeSec) >= 0
                : true;
          const vA = finalNodeVoltage.get(`${c.id}::A`) ?? 0;
          const vK = finalNodeVoltage.get(`${c.id}::K`) ?? 0;
          const cond = blinkOn && (pass === 0 ? Boolean(states[c.id]?.energized) : vA - vK >= vf);
          if (cond) {
            branches.push({
              compId: c.id,
              kind: 'led_on',
              portA: `${c.id}::A`,
              portB: `${c.id}::K`,
              resistanceOhm: rLed,
              iNorton: vf / rLed,
            });
          } else {
            branches.push({
              compId: c.id,
              kind: 'led_off',
              portA: `${c.id}::A`,
              portB: `${c.id}::K`,
              resistanceOhm: 1e7,
            });
          }
        }
      } else if (c.type === 'bridge_rectifier') {
        const vf = Math.max(0.2, Number(c.properties.vf ?? 1.4));
        const vAc1 = finalNodeVoltage.get(`${c.id}::AC1`) ?? 0;
        const vAc2 = finalNodeVoltage.get(`${c.id}::AC2`) ?? 0;
        // Detect if connected to an AC source for peak/RMS bridge action
        const rAc1 = uf.find(`${c.id}::AC1`);
        const rAc2 = uf.find(`${c.id}::AC2`);
        let vAcPeak = Math.abs(vAc1 - vAc2);
        for (const src of elecComps) {
          if (src.type === 'ac_source' && src.properties.running !== false) {
            const rl = uf.find(`${src.id}::L`);
            const rn = uf.find(`${src.id}::N`);
            if ((rl === rAc1 && rn === rAc2) || (rl === rAc2 && rn === rAc1)) {
              const rms = Math.max(0, Number(src.properties.voltage ?? 24));
              const freq = Math.max(0.1, Number(src.properties.freq_hz ?? 50));
              if (freq > 10) {
                const hasCapOnDc = elecComps.some(
                  (cap) => cap.type === 'capacitor' && uf.find(`${cap.id}::+`) === uf.find(`${c.id}::+`)
                );
                vAcPeak = hasCapOnDc ? rms * Math.SQRT2 : rms * 0.9;
              }
            }
          } else if (src.type === 'transformer') {
            const rs1 = uf.find(`${src.id}::S1`);
            const rs2 = uf.find(`${src.id}::S2`);
            if ((rs1 === rAc1 && rs2 === rAc2) || (rs1 === rAc2 && rs2 === rAc1)) {
              const txFreq = txAcFreqMap.get(src.id) ?? 0;
              if (txFreq > 10) {
                const rms = Math.abs(
                  (finalNodeVoltage.get(`${src.id}::S1`) ?? 0) -
                    (finalNodeVoltage.get(`${src.id}::S2`) ?? 0)
                );
                const hasCapOnDc = elecComps.some(
                  (cap) => cap.type === 'capacitor' && uf.find(`${cap.id}::+`) === uf.find(`${c.id}::+`)
                );
                vAcPeak = hasCapOnDc ? rms * Math.SQRT2 : rms * 0.9;
              }
            }
          }
        }
        const vDcEmf = Math.max(0, vAcPeak - vf);
        const vPlus = finalNodeVoltage.get(`${c.id}::+`) ?? 0;
        const vMinus = finalNodeVoltage.get(`${c.id}::-`) ?? 0;
        if (vDcEmf > 0 && (pass === 0 || vDcEmf >= vPlus - vMinus - 0.1)) {
          const rBridge = 1.0;
          branches.push({
            compId: c.id,
            kind: 'bridge_dc',
            portA: `${c.id}::+`,
            portB: `${c.id}::-`,
            resistanceOhm: rBridge,
            iNorton: vDcEmf / rBridge,
          });
        } else {
          branches.push({
            compId: c.id,
            kind: 'bridge_off',
            portA: `${c.id}::+`,
            portB: `${c.id}::-`,
            resistanceOhm: 1e6,
          });
        }
        // AC-side burden representing bridge load draw
        const rOutLoad = Math.max(5, Math.abs(vAcPeak) / Math.max(0.01, Math.abs((states[c.id]?.currentA ?? 0.05))));
        branches.push({
          compId: c.id,
          kind: 'bridge_ac',
          portA: `${c.id}::AC1`,
          portB: `${c.id}::AC2`,
          resistanceOhm: wiredPorts.has(`${c.id}::+`) ? Math.min(2000, rOutLoad) : 1e6,
        });
      } else if (c.type === 'transformer') {
        const txFreq = txAcFreqMap.get(c.id) ?? 0;
        const np = Math.max(1, Number(c.properties.primary_turns ?? 100));
        const ns = Math.max(1, Number(c.properties.secondary_turns ?? 50));
        const resolvedTx = resolveComponentEfficiency(c, 100, realism, simTimeSec, 0.5);
        const effPct = resolvedTx.effectivePct;
        const vPri = (finalNodeVoltage.get(`${c.id}::P1`) ?? 0) - (finalNodeVoltage.get(`${c.id}::P2`) ?? 0);
        const prevIs = prevPassSecCurrent.get(c.id) ?? 0;
        const { vSecondary, iPrimary } = computeTransformerScaling(
          txFreq > 0 ? vPri : 0,
          np,
          ns,
          prevIs,
          effPct
        );

        const s1Root = uf.find(`${c.id}::S1`);
        const s2Root = uf.find(`${c.id}::S2`);
        const hasBridgeOnSec = elecComps.some(
          (b) =>
            b.type === 'bridge_rectifier' &&
            (uf.find(`${b.id}::AC1`) === s1Root ||
              uf.find(`${b.id}::AC2`) === s1Root ||
              uf.find(`${b.id}::AC1`) === s2Root ||
              uf.find(`${b.id}::AC2`) === s2Root) &&
            uf.find(`${b.id}::-`) !== s2Root
        );

        if (txFreq > 0 && Math.abs(vSecondary) > 0.01) {
          if (s1Root === s2Root) {
            shortDetectedOnSupply.add(c.id);
          } else {
            if (!hasBridgeOnSec && !fixedVoltage.has(s2Root)) {
              groundRoots.add(s2Root);
              fixedVoltage.set(s2Root, 0);
            }
            const vS2Ref = fixedVoltage.get(s2Root) ?? 0;
            fixedVoltage.set(s1Root, vS2Ref + vSecondary);
          }
        }

        // Reflected primary impedance from secondary load current (high-Z magnetizing when open)
        const rPrimaryRefl =
          txFreq > 0 && Math.abs(vPri) > 0.01 && iPrimary > 1e-6 && !shortDetectedOnSupply.has(c.id)
            ? Math.max(0.05, Math.abs(vPri) / iPrimary)
            : 1e6;
        branches.push({
          compId: c.id,
          kind: 'transformer_pri',
          portA: `${c.id}::P1`,
          portB: `${c.id}::P2`,
          resistanceOhm: rPrimaryRefl,
        });
      } else if (c.type === 'current_source') {
        const on = c.properties.running !== false;
        const iTarget = on ? Math.max(0, Number(c.properties.current_a ?? 0.02)) : 0;
        const vComp = Math.max(1, Number(c.properties.voltage ?? 24));
        const rShunt = 1e5; // high output impedance
        branches.push({
          compId: c.id,
          kind: 'current_source',
          portA: `${c.id}::+`,
          portB: `${c.id}::-`,
          resistanceOhm: rShunt,
          iNorton: -iTarget, // injects +iTarget into '+' node
        });
        if (on) {
          currentSourceClamps.push({
            rootPos: uf.find(`${c.id}::+`),
            rootNeg: uf.find(`${c.id}::-`),
            maxV: vComp,
          });
        }
      } else if (c.type === 'voltmeter') {
        branches.push({
          compId: c.id,
          kind: 'voltmeter',
          portA: `${c.id}::+`,
          portB: `${c.id}::-`,
          resistanceOhm: 1e7,
        });
      } else if (c.type === 'multimeter') {
        const mmMode = String(c.properties.meter_mode ?? 'VOLTS').toUpperCase();
        if (mmMode === 'VOLTS' || mmMode === 'POWER') {
          branches.push({
            compId: c.id,
            kind: 'multimeter_v',
            portA: `${c.id}::+`,
            portB: `${c.id}::-`,
            resistanceOhm: 1e7,
          });
        } else if (mmMode === 'OHMS') {
          // Gentle 1 mA ohmmeter test current when unpowered
          branches.push({
            compId: c.id,
            kind: 'multimeter_ohm',
            portA: `${c.id}::+`,
            portB: `${c.id}::-`,
            resistanceOhm: 1e5,
            iNorton: -0.001,
          });
        }
      } else if (c.type === 'wattmeter') {
        branches.push({
          compId: c.id,
          kind: 'wattmeter_v',
          portA: `${c.id}::IN+`,
          portB: `${c.id}::GND`,
          resistanceOhm: 1e7,
        });
      } else if (c.type === 'buck_converter') {
        const vIn = (finalNodeVoltage.get(`${c.id}::IN+`) ?? 0) - (finalNodeVoltage.get(`${c.id}::GND`) ?? 0);
        const vTarget = Math.max(0.5, Number(c.properties.v_out ?? 12));
        const eta = Math.max(0.1, Math.min(1, Number(c.properties.efficiency ?? 92) / 100));
        if (vIn >= 3.0) {
          const vOutReg = Math.min(vIn, vTarget);
          const outRoot = uf.find(`${c.id}::OUT+`);
          if (!groundRoots.has(outRoot)) {
            fixedVoltage.set(outRoot, vOutReg);
          }
          // Reflected input burden based on last step output power / efficiency
          const pOutEst = Math.max(0.1, states[c.id]?.outputPowerW ?? 0.2);
          const pInEst = pOutEst / eta;
          const rInRefl = Math.min(5000, Math.max(5, (vIn * vIn) / pInEst));
          branches.push({
            compId: c.id,
            kind: 'buck_in',
            portA: `${c.id}::IN+`,
            portB: `${c.id}::GND`,
            resistanceOhm: rInRefl,
          });
        }
      } else if (c.type === 'vfd_drive') {
        const l1Wired = wiredPorts.has(`${c.id}::L1`);
        const vL1 = finalNodeVoltage.get(`${c.id}::L1`) ?? 0;
        const vN = finalNodeVoltage.get(`${c.id}::N`) ?? 0;
        const inWired = wiredPorts.has(`${c.id}::IN`);
        const vIn = finalNodeVoltage.get(`${c.id}::IN`) ?? 0;
        const powered = l1Wired ? Math.abs(vL1 - vN) >= 12 : c.properties.auto_power !== false;
        const runEnabled = inWired ? vIn - vN >= 3.0 : true;
        const isSpwmPv = String(c.properties.inverter_mode ?? '') === 'spwm_full_bridge';

        if (isSpwmPv) {
          if (powered && runEnabled) {
            const pvCfg = extractPvInverterConfigFromCircuit(c, elecComps, (k) => uf.find(k));
            if (l1Wired) {
              const l1Root = uf.find(`${c.id}::L1`);
              for (const sup of elecComps) {
                if ((sup.type === 'dc_supply' || sup.type === 'battery') && uf.find(`${sup.id}::+`) === l1Root) {
                  if (shortDetectedOnSupply.has(sup.id)) pvCfg.vdc = 0;
                }
              }
            }
            const pvRes = simulatePvInverter(pvCfg);
            pvInverterMap.set(c.id, pvRes);
            const eta = Math.max(0.1, Math.min(1, Number(c.properties.efficiency ?? 96) / 100));
            const rInRefl =
              pvRes.metrics.vdc > 12 && pvRes.metrics.pLoadW > 1
                ? Math.min(5000, Math.max(5, (pvRes.metrics.vdc * pvRes.metrics.vdc) / (pvRes.metrics.pLoadW / eta)))
                : 2500;
            branches.push({
              compId: c.id,
              kind: 'vfd_in',
              portA: `${c.id}::L1`,
              portB: `${c.id}::N`,
              resistanceOhm: rInRefl,
            });
            const rV = uf.find(`${c.id}::V`);
            const rU = uf.find(`${c.id}::U`);
            groundRoots.add(rV);
            fixedVoltage.set(rV, 0);
            if (rU !== rV && pvRes.metrics.vdc > 12) {
              fixedVoltage.set(rU, pvRes.metrics.vInvRms);
            }
            acInfoMap.set(c.id, {
              instantV: pvRes.sampleAtTime(simTimeSec).vOut,
              rmsV: pvRes.metrics.vOutRms,
              freqHz: pvRes.metrics.f1Hz,
            });
          } else {
            pvInverterMap.delete(c.id);
          }
        } else {
          if (powered) {
            branches.push({
              compId: c.id,
              kind: 'vfd_in',
              portA: `${c.id}::L1`,
              portB: `${c.id}::N`,
              resistanceOhm: runEnabled ? 120 : 2500,
            });
          }
          if (powered && runEnabled) {
            const vBase = Math.max(1, Number(c.properties.voltage ?? 230));
            const freq = Math.max(1, Math.min(200, Number(c.properties.freq_hz ?? 50)));
            const eta = Math.max(0.1, Math.min(1, Number(c.properties.efficiency ?? 96) / 100));
            // V/f scalar drive output scaled gently by efficiency
            const vOutRms = vBase * Math.min(1, freq / 50) * Math.sqrt(eta);
            const phaseRad = 2 * Math.PI * freq * simTimeSec;
            const vInst = vOutRms * Math.SQRT2 * Math.sin(phaseRad);
            const vDrive = freq <= 10 ? vInst : vOutRms;
            const rV = uf.find(`${c.id}::V`);
            const rU = uf.find(`${c.id}::U`);
            groundRoots.add(rV);
            fixedVoltage.set(rV, 0);
            if (rU !== rV) {
              fixedVoltage.set(rU, vDrive);
            }
            acInfoMap.set(c.id, { instantV: vInst, rmsV: vOutRms, freqHz: freq });
          }
        }
      } else if (c.type === 'ssr_module') {
        branches.push({
          compId: c.id,
          kind: 'ssr_in',
          portA: `${c.id}::IN+`,
          portB: `${c.id}::IN-`,
          resistanceOhm: Math.max(50, Number(c.properties.resistance ?? 240)),
        });
      } else if (c.type === 'lighting_controller') {
        if (wiredPorts.has(`${c.id}::VCC`) && wiredPorts.has(`${c.id}::GND`)) {
          branches.push({
            compId: c.id,
            kind: 'lighting_ctrl_pwr',
            portA: `${c.id}::VCC`,
            portB: `${c.id}::GND`,
            resistanceOhm: 1000,
          });
        }
        if (wiredPorts.has(`${c.id}::CTRL`) && wiredPorts.has(`${c.id}::GND`)) {
          branches.push({
            compId: c.id,
            kind: 'lighting_ctrl_in',
            portA: `${c.id}::CTRL`,
            portB: `${c.id}::GND`,
            resistanceOhm: 10000,
          });
        }
        const brightness = Math.max(0, Math.min(100, Number(c.properties.brightness_pct ?? 100)));
        if (lightingActive.get(c.id) && wiredPorts.has(`${c.id}::COM`) && brightness < 99) {
          const rDim = Math.max(0.15, ((100 - brightness) / Math.max(5, brightness)) * 48);
          branches.push({
            compId: c.id,
            kind: 'lighting_ctrl_dim',
            portA: `${c.id}::COM`,
            portB: `${c.id}::OUT`,
            resistanceOhm: rDim,
          });
        }
      } else if (MCU_TYPES.has(c.type)) {
        const spec = getMcuBoardSpec(c.type);
        const st = states[c.id];
        if (spec) {
          const logicRail =
            spec.logicVoltage === 3.3 && spec.powerPins.includes('3V3')
              ? '3V3'
              : spec.powerPins.includes('5V')
                ? '5V'
                : spec.powerPins.includes('VCC')
                  ? 'VCC'
                  : null;
          if (c.properties.auto_power === false) {
            for (const p of ['VIN', 'VSYS', '5V', 'VCC', '3V3']) {
              if (spec.powerPins.includes(p) && wiredPorts.has(`${c.id}::${p}`)) {
                branches.push({
                  compId: c.id,
                  kind: 'mcu_supply_iq',
                  portA: `${c.id}::${p}`,
                  portB: `${c.id}::GND`,
                  resistanceOhm: 1000,
                });
              }
            }
          }
          if (logicRail) {
            const pinModes = st?.mcuMemory?.pinModes ?? {};
            for (const pin of spec.gpioPins) {
              if (pinModes[pin] === 'INPUT_PULLUP' && st?.energized) {
                branches.push({
                  compId: c.id,
                  kind: 'mcu_pullup',
                  portA: `${c.id}::${logicRail}`,
                  portB: `${c.id}::${pin}`,
                  resistanceOhm: 33000,
                });
              }
            }
            for (const rp of spec.pins) {
              if (rp.role === 'reset' && wiredPorts.has(`${c.id}::${rp.label}`)) {
                branches.push({
                  compId: c.id,
                  kind: 'mcu_reset_pullup',
                  portA: `${c.id}::${logicRail}`,
                  portB: `${c.id}::${rp.label}`,
                  resistanceOhm: 47000,
                });
              }
            }
          }
        }
      } else if (c.type === 'relay_module') {
        const optoR = Math.max(80, Number(c.properties.resistance ?? 240));
        if (wiredPorts.has(`${c.id}::IN1`)) {
          branches.push({
            compId: c.id,
            kind: 'load',
            portA: `${c.id}::IN1`,
            portB: `${c.id}::GND`,
            resistanceOhm: optoR,
          });
        }
        if (wiredPorts.has(`${c.id}::IN2`)) {
          branches.push({
            compId: c.id,
            kind: 'load',
            portA: `${c.id}::IN2`,
            portB: `${c.id}::GND`,
            resistanceOhm: optoR,
          });
        }
      } else if (c.type === 'npn_transistor') {
        const vB = finalNodeVoltage.get(`${c.id}::B`) ?? 0;
        const vE = finalNodeVoltage.get(`${c.id}::E`) ?? 0;
        const vbeOn = Math.max(0.2, Number(c.properties.vbe_on ?? 0.7));
        const rBe = Math.max(50, Number(c.properties.r_be ?? 1000));
        const rOn = Math.max(0.1, Number(c.properties.r_on ?? 1.5));
        const baseBiased =
          fault !== 'open_circuit' &&
          (fault === 'short_circuit' ||
            (pass === 0 ? Boolean(npnConducting.get(c.id)) : vB - vE >= vbeOn - 0.05));
        npnConducting.set(c.id, baseBiased);
        if (fault !== 'open_circuit' && (pass === 0 ? baseBiased : vB - vE >= vbeOn - 0.05)) {
          branches.push({
            compId: c.id,
            kind: 'npn_be_on',
            portA: `${c.id}::B`,
            portB: `${c.id}::E`,
            resistanceOhm: rBe,
            iNorton: vbeOn / rBe,
          });
        } else {
          branches.push({
            compId: c.id,
            kind: 'npn_be_off',
            portA: `${c.id}::B`,
            portB: `${c.id}::E`,
            resistanceOhm: 1e7,
          });
        }
        branches.push({
          compId: c.id,
          kind: baseBiased ? 'npn_ce_on' : 'npn_ce_off',
          portA: `${c.id}::C`,
          portB: `${c.id}::E`,
          resistanceOhm:
            fault === 'open_circuit'
              ? 1e8
              : fault === 'short_circuit'
                ? 0.05
                : baseBiased
                  ? rOn
                  : 1e7,
        });
      } else if (c.type === 'nmos_fet') {
        const vG = finalNodeVoltage.get(`${c.id}::G`) ?? 0;
        const vS = finalNodeVoltage.get(`${c.id}::S`) ?? 0;
        const vTh = Math.max(0.5, Number(c.properties.v_th ?? 2.0));
        const rDsOn = Math.max(0.05, Number(c.properties.r_ds_on ?? 0.2));
        const gateOn =
          fault !== 'open_circuit' &&
          (fault === 'short_circuit' ||
            (pass === 0 ? Boolean(mosfetConducting.get(c.id)) : vG - vS >= vTh - 0.05));
        mosfetConducting.set(c.id, gateOn);
        branches.push({
          compId: c.id,
          kind: 'nmos_gs',
          portA: `${c.id}::G`,
          portB: `${c.id}::S`,
          resistanceOhm: 1e7,
        });
        branches.push({
          compId: c.id,
          kind: gateOn ? 'nmos_ds_on' : 'nmos_ds_off',
          portA: `${c.id}::D`,
          portB: `${c.id}::S`,
          resistanceOhm:
            fault === 'open_circuit'
              ? 1e8
              : fault === 'short_circuit'
                ? 0.05
                : gateOn
                  ? rDsOn
                  : 1e7,
        });
      } else if (c.type === 'optocoupler') {
        const vA = finalNodeVoltage.get(`${c.id}::A`) ?? 0;
        const vK = finalNodeVoltage.get(`${c.id}::K`) ?? 0;
        const vf = Math.max(0.4, Number(c.properties.vf ?? 1.2));
        const rLed = Math.max(10, Number(c.properties.r_led ?? 100));
        const rOn = Math.max(0.1, Number(c.properties.r_on ?? 2.0));
        const ledOn =
          fault !== 'open_circuit' &&
          (pass === 0 ? Boolean(optoConducting.get(c.id)) : vA - vK >= vf - 0.05);
        optoConducting.set(c.id, ledOn);
        if (ledOn) {
          branches.push({
            compId: c.id,
            kind: 'opto_led_on',
            portA: `${c.id}::A`,
            portB: `${c.id}::K`,
            resistanceOhm: rLed,
            iNorton: vf / rLed,
          });
        } else {
          branches.push({
            compId: c.id,
            kind: 'opto_led_off',
            portA: `${c.id}::A`,
            portB: `${c.id}::K`,
            resistanceOhm: 1e7,
          });
        }
        branches.push({
          compId: c.id,
          kind: ledOn ? 'opto_ce_on' : 'opto_ce_off',
          portA: `${c.id}::C`,
          portB: `${c.id}::E`,
          resistanceOhm:
            fault === 'open_circuit'
              ? 1e8
              : fault === 'short_circuit'
                ? 0.05
                : ledOn
                  ? rOn
                  : 1e7,
        });
      } else if (c.type === 'dc_motor' || c.type === 'vibration_motor' || c.type === 'speaker_8ohm') {
        branches.push({
          compId: c.id,
          kind: c.type,
          portA: `${c.id}::+`,
          portB: `${c.id}::-`,
          resistanceOhm:
            fault === 'open_circuit'
              ? 1e8
              : fault === 'short_circuit'
                ? 0.05
                : Math.max(0.5, Number(c.properties.resistance ?? (c.type === 'speaker_8ohm' ? 8 : c.type === 'vibration_motor' ? 30 : 12))),
        });
      } else if (c.type === 'speaker_output') {
        if (wiredPorts.has(`${c.id}::IN+`) && wiredPorts.has(`${c.id}::IN-`)) {
          branches.push({
            compId: c.id,
            kind: 'speaker_output',
            portA: `${c.id}::IN+`,
            portB: `${c.id}::IN-`,
            resistanceOhm:
              fault === 'open_circuit'
                ? 1e8
                : fault === 'short_circuit'
                  ? 0.05
                  : Math.max(0.5, Number(c.properties.resistance ?? 8)),
          });
        } else if (wiredPorts.has(`${c.id}::BUS`) && wiredPorts.has(`${c.id}::IN-`)) {
          branches.push({
            compId: c.id,
            kind: 'speaker_output_bus',
            portA: `${c.id}::BUS`,
            portB: `${c.id}::IN-`,
            resistanceOhm: 10000,
          });
        }
      } else if (c.type === 'microphone_input') {
        if (wiredPorts.has(`${c.id}::VCC`) && wiredPorts.has(`${c.id}::GND`)) {
          branches.push({
            compId: c.id,
            kind: 'microphone_input_pwr',
            portA: `${c.id}::VCC`,
            portB: `${c.id}::GND`,
            resistanceOhm: 1000,
          });
        }
      } else if (c.type === 'thermistor_ntc') {
        const r25 = Math.max(100, Number(c.properties.r25_ohm ?? 10000));
        const tempC = Number(c.properties.temp_c ?? 25);
        const beta = Math.max(1000, Number(c.properties.beta ?? 3950));
        const rT = r25 * Math.exp(beta * (1 / Math.max(173, tempC + 273.15) - 1 / 298.15));
        branches.push({
          compId: c.id,
          kind: 'resistor',
          portA: `${c.id}::1`,
          portB: `${c.id}::2`,
          resistanceOhm: Math.max(10, Math.min(1e6, rT)),
        });
      } else if (c.type === 'photoresistor_ldr') {
        const lux = Math.max(1, Number(c.properties.light_lux ?? 300));
        const rLdr = Math.max(100, Math.min(1e6, 750000 / lux));
        branches.push({
          compId: c.id,
          kind: 'resistor',
          portA: `${c.id}::1`,
          portB: `${c.id}::2`,
          resistanceOhm: rLdr,
        });
      } else if (c.type === 'pnp_transistor') {
        const vE = finalNodeVoltage.get(`${c.id}::E`) ?? 0;
        const vB = finalNodeVoltage.get(`${c.id}::B`) ?? 0;
        const vebOn = Math.max(0.2, Number(c.properties.veb_on ?? 0.7));
        const rBe = Math.max(50, Number(c.properties.r_be ?? 1000));
        const rOn = Math.max(0.1, Number(c.properties.r_on ?? 1.5));
        const baseOn = fault !== 'open_circuit' && (fault === 'short_circuit' || vE - vB >= vebOn - 0.05);
        branches.push({
          compId: c.id,
          kind: baseOn ? 'pnp_eb_on' : 'pnp_eb_off',
          portA: `${c.id}::E`,
          portB: `${c.id}::B`,
          resistanceOhm: baseOn ? rBe : 1e7,
          iNorton: baseOn ? vebOn / rBe : 0,
        });
        branches.push({
          compId: c.id,
          kind: baseOn ? 'pnp_ec_on' : 'pnp_ec_off',
          portA: `${c.id}::E`,
          portB: `${c.id}::C`,
          resistanceOhm: fault === 'open_circuit' ? 1e8 : fault === 'short_circuit' ? 0.05 : baseOn ? rOn : 1e7,
        });
      } else if (c.type === 'pmos_fet') {
        const vS = finalNodeVoltage.get(`${c.id}::S`) ?? 0;
        const vG = finalNodeVoltage.get(`${c.id}::G`) ?? 0;
        const vTh = Math.max(0.5, Number(c.properties.v_th ?? 2.0));
        const rDsOn = Math.max(0.05, Number(c.properties.r_ds_on ?? 0.25));
        const gateOn = fault !== 'open_circuit' && (fault === 'short_circuit' || vS - vG >= vTh - 0.05);
        branches.push({
          compId: c.id,
          kind: 'pmos_sg',
          portA: `${c.id}::S`,
          portB: `${c.id}::G`,
          resistanceOhm: 1e7,
        });
        branches.push({
          compId: c.id,
          kind: gateOn ? 'pmos_sd_on' : 'pmos_sd_off',
          portA: `${c.id}::S`,
          portB: `${c.id}::D`,
          resistanceOhm: fault === 'open_circuit' ? 1e8 : fault === 'short_circuit' ? 0.05 : gateOn ? rDsOn : 1e7,
        });
      } else if (LINEAR_REGULATOR_TYPES.has(c.type)) {
        if (wiredPorts.has(`${c.id}::IN`) && wiredPorts.has(`${c.id}::GND`)) {
          branches.push({
            compId: c.id,
            kind: 'reg_iq',
            portA: `${c.id}::IN`,
            portB: `${c.id}::GND`,
            resistanceOhm: 5000,
          });
        }
      } else if (c.type === 'ne555_timer' || c.type === 'opamp_lm358' || c.type === 'oled_ssd1306') {
        if (wiredPorts.has(`${c.id}::VCC`) && wiredPorts.has(`${c.id}::GND`)) {
          branches.push({
            compId: c.id,
            kind: `${c.type}_pwr`,
            portA: `${c.id}::VCC`,
            portB: `${c.id}::GND`,
            resistanceOhm: 500,
          });
        }
      } else if (c.type === 'rgb_led') {
        const rLim = Math.max(10, Number(c.properties.resistance ?? 220));
        const vf = Math.max(1.2, Number(c.properties.vf ?? 2.0));
        for (const ch of ['R', 'G', 'B']) {
          if (wiredPorts.has(`${c.id}::${ch}`) && wiredPorts.has(`${c.id}::GND`)) {
            const vC = finalNodeVoltage.get(`${c.id}::${ch}`) ?? 0;
            const vG = finalNodeVoltage.get(`${c.id}::GND`) ?? 0;
            if (vC - vG >= vf) {
              branches.push({
                compId: c.id,
                kind: `rgb_${ch}`,
                portA: `${c.id}::${ch}`,
                portB: `${c.id}::GND`,
                resistanceOhm: rLim,
                iNorton: vf / rLim,
              });
            }
          }
        }
      } else if (c.type === 'stepper_nema17') {
        const rCoil = Math.max(0.5, Number(c.properties.coil_ohm ?? 2.8));
        branches.push({ compId: c.id, kind: 'stepper_a', portA: `${c.id}::A+`, portB: `${c.id}::A-`, resistanceOhm: rCoil });
        branches.push({ compId: c.id, kind: 'stepper_b', portA: `${c.id}::B+`, portB: `${c.id}::B-`, resistanceOhm: rCoil });
      } else if (c.type === 'stepper_28byj') {
        const rCoil = Math.max(10, Number(c.properties.coil_ohm ?? 50));
        for (const p of ['IN1', 'IN2', 'IN3', 'IN4']) {
          if (wiredPorts.has(`${c.id}::${p}`) && wiredPorts.has(`${c.id}::GND`)) {
            branches.push({ compId: c.id, kind: `stepper_${p}`, portA: `${c.id}::${p}`, portB: `${c.id}::GND`, resistanceOhm: rCoil });
          }
        }
      } else if (SERVO_TYPES.has(c.type) || c.type === 'bldc_motor') {
        if (wiredPorts.has(`${c.id}::VCC`) && wiredPorts.has(`${c.id}::GND`)) {
          branches.push({
            compId: c.id,
            kind: 'servo_pwr',
            portA: `${c.id}::VCC`,
            portB: `${c.id}::GND`,
            resistanceOhm: 200,
          });
        }
        if (wiredPorts.has(`${c.id}::PWM`) && wiredPorts.has(`${c.id}::GND`)) {
          branches.push({
            compId: c.id,
            kind: 'servo_pwm',
            portA: `${c.id}::PWM`,
            portB: `${c.id}::GND`,
            resistanceOhm: 100000,
          });
        }
      } else if (c.type === 'seven_seg') {
        if (wiredPorts.has(`${c.id}::GND`)) {
          for (const p of ['D0', 'D1', 'D2', 'D3']) {
            if (wiredPorts.has(`${c.id}::${p}`)) {
              branches.push({
                compId: c.id,
                kind: 'seven_seg_in',
                portA: `${c.id}::${p}`,
                portB: `${c.id}::GND`,
                resistanceOhm: 100000,
              });
            }
          }
        }
      } else if (c.type === 'vccs_source') {
        const vCp = finalNodeVoltage.get(`${c.id}::C+`) ?? 0;
        const vCm = finalNodeVoltage.get(`${c.id}::C-`) ?? 0;
        const gm = Number(c.properties.gm ?? 0.01);
        const iOut = gm * (vCp - vCm);
        branches.push({
          compId: c.id,
          kind: 'vccs_out',
          portA: `${c.id}::O+`,
          portB: `${c.id}::O-`,
          resistanceOhm: 1e6,
          iNorton: iOut,
        });
      } else if (c.type === 'ccvs_source') {
        branches.push({
          compId: c.id,
          kind: 'ccvs_sense',
          portA: `${c.id}::C+`,
          portB: `${c.id}::C-`,
          resistanceOhm: 0.1,
        });
      } else if (c.type === 'cccs_source') {
        branches.push({
          compId: c.id,
          kind: 'cccs_sense',
          portA: `${c.id}::C+`,
          portB: `${c.id}::C-`,
          resistanceOhm: 0.1,
        });
        const vCp = finalNodeVoltage.get(`${c.id}::C+`) ?? 0;
        const vCm = finalNodeVoltage.get(`${c.id}::C-`) ?? 0;
        const iCtrl = (vCp - vCm) / 0.1;
        const gain = Number(c.properties.gain ?? 5.0);
        const iOut = gain * iCtrl;
        branches.push({
          compId: c.id,
          kind: 'cccs_out',
          portA: `${c.id}::O+`,
          portB: `${c.id}::O-`,
          resistanceOhm: 1e6,
          iNorton: iOut,
        });
      } else if (c.type === 'njfet_transistor') {
        const vG = finalNodeVoltage.get(`${c.id}::G`) ?? 0;
        const vS = finalNodeVoltage.get(`${c.id}::S`) ?? 0;
        const vGs = vG - vS;
        const vp = Math.min(-0.2, Number(c.properties.vp_v ?? -2.0));
        const rDsOn = Math.max(1, Number(c.properties.r_ds_on ?? 120));
        const cond = fault !== 'open_circuit' && (fault === 'short_circuit' || vGs > vp);
        const factor = cond ? Math.max(0.05, Math.min(2, 1 - vGs / vp)) : 0;
        const rChan =
          fault === 'open_circuit'
            ? 1e8
            : fault === 'short_circuit'
              ? 0.05
              : cond
                ? Math.min(1e6, rDsOn / (factor * factor))
                : 1e7;
        branches.push({ compId: c.id, kind: 'njfet_gs', portA: `${c.id}::G`, portB: `${c.id}::S`, resistanceOhm: 1e7 });
        branches.push({ compId: c.id, kind: cond ? 'njfet_ds_on' : 'njfet_ds_off', portA: `${c.id}::D`, portB: `${c.id}::S`, resistanceOhm: rChan });
      } else if (c.type === 'igbt_transistor') {
        const vG = finalNodeVoltage.get(`${c.id}::G`) ?? 0;
        const vE = finalNodeVoltage.get(`${c.id}::E`) ?? 0;
        const vTh = Math.max(0.5, Number(c.properties.v_th ?? 4.0));
        const rOn = Math.max(0.05, Number(c.properties.r_on ?? 0.15));
        const vceSat = Math.max(0, Number(c.properties.vce_sat ?? 1.7));
        const gateOn = fault !== 'open_circuit' && (fault === 'short_circuit' || vG - vE >= vTh - 0.05);
        branches.push({ compId: c.id, kind: 'igbt_ge', portA: `${c.id}::G`, portB: `${c.id}::E`, resistanceOhm: 1e7 });
        branches.push({
          compId: c.id,
          kind: gateOn ? 'igbt_ce_on' : 'igbt_ce_off',
          portA: `${c.id}::C`,
          portB: `${c.id}::E`,
          resistanceOhm: fault === 'open_circuit' ? 1e8 : fault === 'short_circuit' ? 0.05 : gateOn ? rOn : 1e7,
          iNorton: gateOn && fault === 'none' ? vceSat / rOn : 0,
        });
      } else if (c.type === 'scr_thyristor') {
        const vA = finalNodeVoltage.get(`${c.id}::A`) ?? 0;
        const vK = finalNodeVoltage.get(`${c.id}::K`) ?? 0;
        const vG = finalNodeVoltage.get(`${c.id}::G`) ?? 0;
        const vGt = Math.max(0.2, Number(c.properties.v_gt ?? 0.8));
        const vOn = Math.max(0.2, Number(c.properties.v_on ?? 1.0));
        const wasLatched = Boolean(scrLatched.get(c.id));
        const trig = pass > 0 && vA > vK + vOn && vG - vK >= vGt;
        const hold = wasLatched && (pass === 0 || vA > vK + 0.4);
        const latched = fault !== 'open_circuit' && (fault === 'short_circuit' || trig || hold);
        scrLatched.set(c.id, latched);
        if (pass === 4 && states[c.id]) states[c.id].actuated = latched;
        branches.push({ compId: c.id, kind: 'scr_gk', portA: `${c.id}::G`, portB: `${c.id}::K`, resistanceOhm: 1000 });
        branches.push({
          compId: c.id,
          kind: latched ? 'scr_ak_on' : 'scr_ak_off',
          portA: `${c.id}::A`,
          portB: `${c.id}::K`,
          resistanceOhm: fault === 'open_circuit' ? 1e8 : fault === 'short_circuit' ? 0.05 : latched ? 0.5 : 1e7,
          iNorton: latched && fault === 'none' ? vOn / 0.5 : 0,
        });
      } else if (c.type === 'triac_switch') {
        const vG = finalNodeVoltage.get(`${c.id}::G`) ?? 0;
        const vMt1 = finalNodeVoltage.get(`${c.id}::MT1`) ?? 0;
        const vGt = Math.max(0.2, Number(c.properties.v_gt ?? 1.0));
        const rOn = Math.max(0.05, Number(c.properties.r_on ?? 0.5));
        const cond = fault !== 'open_circuit' && (fault === 'short_circuit' || Math.abs(vG - vMt1) >= vGt);
        branches.push({ compId: c.id, kind: 'triac_g', portA: `${c.id}::G`, portB: `${c.id}::MT1`, resistanceOhm: 1000 });
        branches.push({
          compId: c.id,
          kind: cond ? 'triac_on' : 'triac_off',
          portA: `${c.id}::MT2`,
          portB: `${c.id}::MT1`,
          resistanceOhm: fault === 'open_circuit' ? 1e8 : fault === 'short_circuit' ? 0.05 : cond ? rOn : 1e7,
        });
      } else if (c.type === 'varactor_diode') {
        const vf = Math.max(0.1, Number(c.properties.vf ?? 0.7));
        const vA = finalNodeVoltage.get(`${c.id}::A`) ?? 0;
        const vK = finalNodeVoltage.get(`${c.id}::K`) ?? 0;
        const cond = vA - vK >= vf - 0.02;
        branches.push({
          compId: c.id,
          kind: cond ? 'diode_on' : 'diode_off',
          portA: `${c.id}::A`,
          portB: `${c.id}::K`,
          resistanceOhm: cond ? 0.5 : 1e7,
          iNorton: cond ? vf / 0.5 : 0,
        });
      } else if (c.type === 'transformer_ct') {
        const ratio = Math.max(0.01, Number(c.properties.turns_ratio ?? 0.1));
        const vPri = (finalNodeVoltage.get(`${c.id}::P1`) ?? 0) - (finalNodeVoltage.get(`${c.id}::P2`) ?? 0);
        const vHalf = vPri * ratio * 0.5;
        const ctRoot = uf.find(`${c.id}::CT`);
        const s1Root = uf.find(`${c.id}::S1`);
        const s2Root = uf.find(`${c.id}::S2`);
        if (!fixedVoltage.has(ctRoot)) {
          groundRoots.add(ctRoot);
          fixedVoltage.set(ctRoot, 0);
        }
        const vCt = fixedVoltage.get(ctRoot) ?? 0;
        if (Math.abs(vHalf) > 1e-4) {
          if (s1Root !== ctRoot) fixedVoltage.set(s1Root, vCt + vHalf);
          if (s2Root !== ctRoot) fixedVoltage.set(s2Root, vCt - vHalf);
        }
        branches.push({
          compId: c.id,
          kind: 'transformer_ct_pri',
          portA: `${c.id}::P1`,
          portB: `${c.id}::P2`,
          resistanceOhm: 1e4,
        });
      } else if (c.type === 'lcd_16x2') {
        if (wiredPorts.has(`${c.id}::VCC`) && wiredPorts.has(`${c.id}::GND`)) {
          branches.push({
            compId: c.id,
            kind: 'lcd_pwr',
            portA: `${c.id}::VCC`,
            portB: `${c.id}::GND`,
            resistanceOhm: 150,
          });
        }
        if (wiredPorts.has(`${c.id}::GND`)) {
          for (const p of ['RS', 'EN', 'D4', 'D5', 'D6', 'D7']) {
            if (wiredPorts.has(`${c.id}::${p}`)) {
              branches.push({
                compId: c.id,
                kind: 'lcd_in',
                portA: `${c.id}::${p}`,
                portB: `${c.id}::GND`,
                resistanceOhm: 100000,
              });
            }
          }
        }
      }
    }

    // Build resistive + Norton adjacency between net roots for exact KCL + Ohm's law
    const netRoots = new Set<string>();
    for (const pk of allPorts) netRoots.add(uf.find(pk));

    const resAdj = new Map<string, Array<{ nbr: string; g: number }>>();
    const netIinj = new Map<string, number>();
    for (const b of branches) {
      const ra = uf.find(b.portA);
      const rb = uf.find(b.portB);
      if (ra === rb) continue;
      const g = 1 / b.resistanceOhm;
      if (!resAdj.has(ra)) resAdj.set(ra, []);
      if (!resAdj.has(rb)) resAdj.set(rb, []);
      resAdj.get(ra)!.push({ nbr: rb, g });
      resAdj.get(rb)!.push({ nbr: ra, g });
      if (b.iNorton) {
        netIinj.set(ra, (netIinj.get(ra) ?? 0) + b.iNorton);
        netIinj.set(rb, (netIinj.get(rb) ?? 0) - b.iNorton);
      }
    }

    // Solve nodal voltages via Gauss-Seidel (120 sweeps handles unequal divider ratios cleanly)
    const netV = new Map<string, number>();
    for (const nr of netRoots) {
      netV.set(nr, fixedVoltage.get(nr) ?? 0);
    }

    for (let iter = 0; iter < 120; iter++) {
      for (const nr of netRoots) {
        if (fixedVoltage.has(nr)) {
          netV.set(nr, fixedVoltage.get(nr)!);
          continue;
        }
        const edges = resAdj.get(nr);
        if (!edges || edges.length === 0) {
          netV.set(nr, 0);
          continue;
        }
        let sumGV = netIinj.get(nr) ?? 0;
        let sumG = 0;
        for (const e of edges) {
          sumGV += e.g * (netV.get(e.nbr) ?? 0);
          sumG += e.g;
        }
        if (sumG > 0) {
          netV.set(nr, sumGV / sumG);
        }
      }
      // Enforce current-source compliance ceiling
      for (const cs of currentSourceClamps) {
        if (fixedVoltage.has(cs.rootPos)) continue;
        const vNeg = netV.get(cs.rootNeg) ?? 0;
        const vPos = netV.get(cs.rootPos) ?? 0;
        if (vPos - vNeg > cs.maxV) {
          netV.set(cs.rootPos, vNeg + cs.maxV);
        } else if (vPos - vNeg < -cs.maxV) {
          netV.set(cs.rootPos, vNeg - cs.maxV);
        }
      }
    }

    // Evaluate Digital Logic Gates, PLC & Microcontrollers (TTL >= 2.0V or 12V PLC rail compatible)
    const isHigh = (compId: string, lbl: string) => {
      const r = uf.find(`${compId}::${lbl}`);
      return (netV.get(r) ?? 0) >= 2.0;
    };

    for (const c of elecComps) {
      if (!DIGITAL_TYPES.has(c.type)) continue;
      const st = states[c.id];
      if (!st) continue;

      if (c.type === 'and_gate') {
        st.logicOut = isHigh(c.id, 'A') && isHigh(c.id, 'B');
      } else if (c.type === 'and3_gate') {
        st.logicOut = isHigh(c.id, 'A') && isHigh(c.id, 'B') && isHigh(c.id, 'C');
      } else if (c.type === 'or_gate') {
        st.logicOut = isHigh(c.id, 'A') || isHigh(c.id, 'B');
      } else if (c.type === 'or3_gate') {
        st.logicOut = isHigh(c.id, 'A') || isHigh(c.id, 'B') || isHigh(c.id, 'C');
      } else if (c.type === 'not_gate') {
        st.logicOut = !isHigh(c.id, 'A');
      } else if (c.type === 'nand_gate') {
        st.logicOut = !(isHigh(c.id, 'A') && isHigh(c.id, 'B'));
      } else if (c.type === 'nor_gate') {
        st.logicOut = !(isHigh(c.id, 'A') || isHigh(c.id, 'B'));
      } else if (c.type === 'xor_gate') {
        st.logicOut = isHigh(c.id, 'A') !== isHigh(c.id, 'B');
      } else if (c.type === 'xnor_gate') {
        st.logicOut = isHigh(c.id, 'A') === isHigh(c.id, 'B');
      } else if (c.type === 'schmitt_trigger') {
        const vA = netV.get(uf.find(`${c.id}::A`)) ?? 0;
        const vHi = Number(c.properties.v_high ?? 2.9);
        const vLo = Number(c.properties.v_low ?? 1.5);
        const wasOut = st.logicOut ?? true;
        if (wasOut && vA >= vHi) st.logicOut = false;
        else if (!wasOut && vA <= vLo) st.logicOut = true;
      } else if (c.type === 'mux_4_1') {
        const s0 = isHigh(c.id, 'S0') ? 1 : 0;
        const s1 = isHigh(c.id, 'S1') ? 2 : 0;
        const sel = s0 + s1;
        st.logicOut = isHigh(c.id, `I${sel}`);
      } else if (c.type === 'd_flipflop') {
        const clk = isHigh(c.id, 'CLK');
        if (pass === 3) {
          if (clk && !st.prevClk) {
            st.logicOut = isHigh(c.id, 'D');
          }
          st.prevClk = clk;
        }
      } else if (c.type === 'jk_flipflop') {
        const clk = isHigh(c.id, 'CLK');
        if (pass === 3) {
          if (clk && !st.prevClk) {
            const j = isHigh(c.id, 'J');
            const k = isHigh(c.id, 'K');
            if (j && k) st.logicOut = !Boolean(st.logicOut);
            else if (j) st.logicOut = true;
            else if (k) st.logicOut = false;
          }
          st.prevClk = clk;
        }
      } else if (c.type === 'counter_4bit') {
        const rst = isHigh(c.id, 'RST');
        const clk = isHigh(c.id, 'CLK');
        if (rst) {
          st.count = 0;
        } else if (pass === 3) {
          if (clk && !st.prevClk) {
            st.count = ((st.count ?? 0) + 1) & 15;
          }
          st.prevClk = clk;
        }
        st.logicOut = (st.count ?? 0) > 0;
      } else if (c.type === 'adc_8bit') {
        const vIn = netV.get(uf.find(`${c.id}::VIN`)) ?? 0;
        const vGnd = wiredPorts.has(`${c.id}::GND`) ? (netV.get(uf.find(`${c.id}::GND`)) ?? 0) : 0;
        const vRef = wiredPorts.has(`${c.id}::VREF`)
          ? (netV.get(uf.find(`${c.id}::VREF`)) ?? Number(c.properties.vref_v ?? 5))
          : Number(c.properties.vref_v ?? 5);
        const span = Math.max(0.1, vRef - vGnd);
        const norm = Math.max(0, Math.min(1, (vIn - vGnd) / span));
        st.count = Math.round(norm * 15);
        st.logicOut = st.count > 0;
        st.energized = wiredPorts.has(`${c.id}::VIN`);
      } else if (c.type === 'dac_4bit') {
        const vGnd = wiredPorts.has(`${c.id}::GND`) ? (netV.get(uf.find(`${c.id}::GND`)) ?? 0) : 0;
        const vRef = wiredPorts.has(`${c.id}::VREF`)
          ? (netV.get(uf.find(`${c.id}::VREF`)) ?? Number(c.properties.vref_v ?? 5))
          : Number(c.properties.vref_v ?? 5);
        const code =
          (isHigh(c.id, 'D0') ? 1 : 0) +
          (isHigh(c.id, 'D1') ? 2 : 0) +
          (isHigh(c.id, 'D2') ? 4 : 0) +
          (isHigh(c.id, 'D3') ? 8 : 0);
        const vOut = vGnd + Math.max(0.1, vRef - vGnd) * (code / 15);
        st.count = code;
        st.voltage = Number(vOut.toFixed(3));
        st.logicOut = code > 0;
        st.energized = code > 0;
      } else if (c.type === 'bcd_7seg_decoder') {
        const lt = isHigh(c.id, 'LT');
        const val = lt
          ? 8
          : (isHigh(c.id, 'A') ? 1 : 0) +
            (isHigh(c.id, 'B') ? 2 : 0) +
            (isHigh(c.id, 'C') ? 4 : 0) +
            (isHigh(c.id, 'D') ? 8 : 0);
        st.count = val > 9 ? 9 : val;
        st.logicOut = st.count > 0;
        st.energized = true;
      } else if (c.type === 'adder_4bit') {
        const a = (isHigh(c.id, 'A0') ? 1 : 0) + (isHigh(c.id, 'A1') ? 2 : 0);
        const b = (isHigh(c.id, 'B0') ? 1 : 0) + (isHigh(c.id, 'B1') ? 2 : 0);
        const cin = isHigh(c.id, 'CIN') ? 1 : 0;
        st.count = a + b + cin;
        st.logicOut = st.count > 0;
        st.energized = st.count > 0;
      } else if (c.type === 'demux_1_4') {
        const sel = (isHigh(c.id, 'S0') ? 1 : 0) + (isHigh(c.id, 'S1') ? 2 : 0);
        st.count = sel;
        st.logicOut = isHigh(c.id, 'IN');
        st.energized = st.logicOut;
      } else if (c.type === 'shift_reg_4bit') {
        const rst = isHigh(c.id, 'RST');
        const clk = isHigh(c.id, 'CLK');
        if (rst) {
          st.count = 0;
        } else if (pass === 3) {
          if (clk && !st.prevClk) {
            const din = isHigh(c.id, 'DIN') ? 1 : 0;
            st.count = (((st.count ?? 0) << 1) | din) & 15;
          }
          st.prevClk = clk;
        }
        st.logicOut = (st.count ?? 0) > 0;
        st.energized = st.logicOut;
      } else if (c.type === 'sr_latch') {
        if (isHigh(c.id, 'R')) st.logicOut = false;
        else if (isHigh(c.id, 'S')) st.logicOut = true;
      } else if (c.type === 'timer') {
        const delay = Math.max(0.1, Number(c.properties.delay_s ?? 2.0));
        if (pass === 3) {
          if (isHigh(c.id, 'IN')) {
            st.timerAcc = Math.min(delay, (st.timerAcc ?? 0) + dt);
          } else {
            st.timerAcc = 0;
          }
        }
        st.logicOut = (st.timerAcc ?? 0) >= delay - 1e-4;
      } else if (c.type === 'plc') {
        const logicMode = String(c.properties.logic ?? 'AND').toUpperCase();
        const i1 = isHigh(c.id, 'I1');
        const i2 = isHigh(c.id, 'I2');
        st.logicOut = logicMode === 'OR' ? i1 || i2 : logicMode === 'XOR' ? i1 !== i2 : i1 && i2;
      } else if (c.type === 'plc_8i8o' || c.type === 'plc_16i16o') {
        const is16 = c.type === 'plc_16i16o';
        const inPorts = is16 ? PLC_16_INPUT_PORTS : PLC_INPUT_PORTS;
        const outPorts = is16 ? PLC_16_OUTPUT_PORTS : PLC_OUTPUT_PORTS;
        const v24Wired = elecConns.some((ec) => ec.u === `${c.id}::24V` || ec.v === `${c.id}::24V`);
        const v24 = netV.get(uf.find(`${c.id}::24V`)) ?? 0;
        const v0 = netV.get(uf.find(`${c.id}::0V`)) ?? 0;
        const powered = v24Wired ? v24 - v0 >= 15 : c.properties.auto_power !== false;
        const wiredInputVoltages: Record<string, number> = {};
        for (const p of inPorts) {
          wiredInputVoltages[p] = netV.get(uf.find(`${c.id}::${p}`)) ?? 0;
        }

        // The physical terminal wins whenever it is wired, even when its current
        // voltage is 0V. Logical field-device bindings are used only for open
        // hardware inputs, so the same channel is never driven twice.
        const mappedComponentStates: Record<string, ComponentSimState> = { ...states };
        for (const [sensorId, sensorEval] of sensorEvalMap) {
          const sensorState = mappedComponentStates[sensorId];
          if (!sensorState) continue;
          mappedComponentStates[sensorId] = {
            ...sensorState,
            actuated: sensorEval.outputActive,
            energized: sensorEval.outputActive,
            open: sensorEval.outputActive,
          };
        }
        for (const inputComponent of components) {
          if (!LIMIT_SWITCH_TYPES.has(inputComponent.type)) continue;
          const inputState = mappedComponentStates[inputComponent.id];
          if (!inputState) continue;
          mappedComponentStates[inputComponent.id] = {
            ...inputState,
            actuated: Boolean(triggeredLimitIds?.has(inputComponent.id)),
          };
        }
        const logicalInputVoltages = resolveEffectivePlcInputs(
          components,
          {
            time: simTimeSec,
            componentStates: mappedComponentStates,
            connectionStates: {},
          },
          c.id,
          inPorts
        );
        const wiredInputChannels = new Set(
          inPorts.filter((port) => wiredPorts.has(`${c.id}::${port}`))
        );
        const inputVoltages = mergeLogicalPlcInputs(
          wiredInputVoltages,
          logicalInputVoltages,
          wiredInputChannels
        );

        const prevMem: PlcScanMemory | undefined = st.plcInputs
          ? {
              inputs: st.plcInputs,
              outputs: st.plcOutputs ?? {},
              markers: st.plcMarkers ?? {},
              timers: st.plcTimers ?? {},
              counters: st.plcCounters ?? {},
              edges: st.plcEdges ?? {},
              scanCount: st.plcScanCount ?? 0,
            }
          : undefined;
        const programCode = String(c.properties.program ?? DEFAULT_PLC_PROGRAM);
        const nextMem = executePlcScanCycle(
          programCode,
          inputVoltages,
          prevMem,
          dt,
          powered,
          pass === 3 && dt > 0,
          inPorts,
          outPorts,
          st.plcForces ?? {}
        );
        // Forces are volatile simulation state: a cold power loss or rejected
        // program clears them so restoration cannot unexpectedly re-energize IO.
        if (!powered || (nextMem.errors?.length ?? 0) > 0) {
          st.plcForces = undefined;
        }
        st.plcInputs = nextMem.inputs;
        st.plcOutputs = nextMem.outputs;
        st.plcMarkers = nextMem.markers;
        st.plcTimers = nextMem.timers;
        st.plcCounters = nextMem.counters;
        st.plcEdges = nextMem.edges;
        st.plcScanCount = nextMem.scanCount;
        st.plcErrors = nextMem.errors ?? [];
        st.energized = powered;
        st.logicOut = Object.values(nextMem.outputs).some(Boolean);
      } else if (MCU_TYPES.has(c.type)) {
        const spec = getMcuBoardSpec(c.type as McuBoardType);
        if (spec) {
          const vGnd = netV.get(uf.find(`${c.id}::GND`)) ?? 0;
          const p5Key = spec.powerPins.includes('5V')
            ? '5V'
            : spec.powerPins.includes('VCC')
              ? 'VCC'
              : null;
          const vinKey = spec.powerPins.includes('VIN')
            ? 'VIN'
            : spec.powerPins.includes('VSYS')
              ? 'VSYS'
              : null;
          const v5 = p5Key ? netV.get(uf.find(`${c.id}::${p5Key}`)) ?? 0 : 0;
          const v3 = spec.powerPins.includes('3V3') ? netV.get(uf.find(`${c.id}::3V3`)) ?? 0 : 0;
          const vVin = vinKey ? netV.get(uf.find(`${c.id}::${vinKey}`)) ?? 0 : 0;
          const vinMinThreshold =
            vinKey === 'VSYS' ? 2.0 : spec.logicVoltage === 3.3 ? 4.5 : 6.0;
          const powerWired =
            (p5Key ? wiredPorts.has(`${c.id}::${p5Key}`) : false) ||
            (spec.powerPins.includes('3V3') ? wiredPorts.has(`${c.id}::3V3`) : false) ||
            (vinKey ? wiredPorts.has(`${c.id}::${vinKey}`) : false);
          const powerPresent =
            c.properties.auto_power !== false
              ? true
              : powerWired &&
                (v5 - vGnd >= 4.0 ||
                  v3 - vGnd >= 2.7 ||
                  (vinKey !== null && vVin - vGnd >= vinMinThreshold));

          const resolvedMcu = resolveComponentEfficiency(c, 90, realism, simTimeSec, 0.35);
          const vScale = resolvedMcu.activeImperfection ? resolvedMcu.voltageFactor : 1;
          const effLogicV = spec.logicVoltage * vScale;
          const brownoutThresholdV = spec.logicVoltage * 0.72;
          const extBrownout =
            c.properties.auto_power === false &&
            powerWired &&
            !powerPresent &&
            ((p5Key !== null && wiredPorts.has(`${c.id}::${p5Key}`) && v5 - vGnd > 0.4) ||
              (spec.powerPins.includes('3V3') && wiredPorts.has(`${c.id}::3V3`) && v3 - vGnd > 0.4) ||
              (vinKey !== null && wiredPorts.has(`${c.id}::${vinKey}`) && vVin - vGnd > 0.4));
          const effSagBrownout = powerPresent && effLogicV < brownoutThresholdV;
          const brownout = extBrownout || effSagBrownout;

          // Active-low hardware RESET / EN / NRST / RUN pin detection (only when wired externally LOW)
          const inReset =
            powerPresent &&
            spec.pins.some(
              (rp) =>
                rp.role === 'reset' &&
                wiredPorts.has(`${c.id}::${rp.label}`) &&
                (netV.get(uf.find(`${c.id}::${rp.label}`)) ?? 0) - vGnd < 0.8
            );
          const powered = powerPresent && !inReset && !brownout;
          st.brownout = brownout;

          const inputVoltages: Record<string, number> = {};
          const pinVoltagesAll: Record<string, number> = {};
          for (const pin of spec.pins) {
            const vRel = (netV.get(uf.find(`${c.id}::${pin.label}`)) ?? 0) - vGnd;
            pinVoltagesAll[pin.label] = Number(vRel.toFixed(2));
          }
          for (const pin of spec.gpioPins) {
            const rawV = (netV.get(uf.find(`${c.id}::${pin}`)) ?? 0) - vGnd;
            inputVoltages[pin] =
              resolvedMcu.activeImperfection && Math.abs(rawV) > 0.05
                ? Math.max(0, rawV + resolvedMcu.noiseAmplitude * spec.logicVoltage * 0.15)
                : rawV;
          }
          st.portVoltages = { ...(st.portVoltages ?? {}), ...pinVoltagesAll };

          const mcuMode = String(c.properties.mode ?? 'follow') as McuOperatingMode;
          const fwRev = Number(c.properties.firmware_revision ?? 1);
          const patchMode: McuPatchMode = c.properties.patch_mode === 'hot' ? 'hot' : 'reboot';
          const halted = Boolean(c.properties.cpu_halted);
          const extSnap = externalMcuSnapshots?.[c.id];

          const extMatchesInputs =
            extSnap !== undefined &&
            spec.gpioPins.every((pin) => {
              const highNow = powered && (inputVoltages[pin] ?? 0) >= spec.logicHighThresholdV;
              return Boolean(extSnap.inputs[pin]) === highNow;
            });

          const useExternalParallelSnap =
            mcuMode === 'firmware' &&
            extSnap !== undefined &&
            extSnap.boardType === spec.type &&
            extSnap.revision === fwRev &&
            extSnap.powered === powered &&
            extSnap.halted === halted &&
            extMatchesInputs;

          if (useExternalParallelSnap && extSnap) {
            st.plcInputs = { ...extSnap.inputs };
            st.plcOutputs = { ...extSnap.outputs };
            st.plcTimers = st.plcTimers ?? {};
            st.plcScanCount = (st.plcScanCount ?? 0) + (pass === 3 && dt > 0 ? 1 : 0);
            st.mcuAnalogOutputs = { ...extSnap.analogOutputs };
            st.mcuConsole = [...extSnap.consoleLines];
            st.mcuFirmwareErrors = [...extSnap.firmwareErrors];
            st.mcuDisassembly = extSnap.disassembly;
            st.mcuMemory = {
              prevInputs: { ...extSnap.inputs },
              toggleStates: st.mcuMemory?.toggleStates ?? {},
              blinkAcc: st.mcuMemory?.blinkAcc ?? 0,
              analogOutputs: { ...extSnap.analogOutputs },
              pinModes: { ...extSnap.pinModes },
              vars: { ...extSnap.vars },
              pc: extSnap.pc,
              pcAddress: extSnap.pcAddress,
              sp: extSnap.sp,
              sramEnd: extSnap.sramEnd,
              registerWidthBits: extSnap.registerWidthBits,
              registers: [...extSnap.registers],
              statusFlags: { ...extSnap.statusFlags },
              changedRegisters: [...extSnap.changedRegisters],
              eepromWrites: { ...extSnap.eepromWrites },
              changedEepromAddrs: [...extSnap.changedEepromAddrs],
              setupDone: extSnap.setupDone,
              waitUntilMs: extSnap.waitUntilMs,
              waitRemainingMs: extSnap.waitRemainingMs,
              booted: extSnap.booted,
              revision: extSnap.revision,
              serialBaud: extSnap.serialBaud,
              serialBuffer: extSnap.serialBuffer,
              consoleLines: [...extSnap.consoleLines],
              cycleCount: extSnap.cycleCount,
              instructionCount: extSnap.instructionCount,
              lastStepCycles: extSnap.lastStepCycles,
              cyclesPerSec: extSnap.cyclesPerSec,
              phase: extSnap.phase,
              segment: extSnap.segment,
              lastInstrText: extSnap.lastInstrText,
              halted: extSnap.halted,
              patchMode: extSnap.patchMode,
            } as any;
            st.energized = powered;
            st.voltage = powered ? Number(effLogicV.toFixed(2)) : brownout ? Number(effLogicV.toFixed(2)) : 0;
            st.logicOut = powered && Object.values(extSnap.outputs).some(Boolean);
          } else {
            const prevMcuMem: McuRuntimeMemory | undefined = st.plcInputs
              ? {
                  inputs: st.plcInputs,
                  outputs: st.plcOutputs ?? {},
                  timers: st.plcTimers ?? {},
                  prevInputs: st.mcuMemory?.prevInputs ?? st.plcInputs,
                  toggleStates: st.mcuMemory?.toggleStates ?? {},
                  blinkAcc: st.mcuMemory?.blinkAcc ?? 0,
                  scanCount: st.plcScanCount ?? 0,
                  analogOutputs: st.mcuMemory?.analogOutputs,
                  pinModes: st.mcuMemory?.pinModes,
                  vars: st.mcuMemory?.vars,
                  pc: st.mcuMemory?.pc,
                  pcAddress: st.mcuMemory?.pcAddress,
                  sp: st.mcuMemory?.sp,
                  sramEnd: st.mcuMemory?.sramEnd,
                  registerWidthBits: st.mcuMemory?.registerWidthBits,
                  registers: st.mcuMemory?.registers,
                  statusFlags: st.mcuMemory?.statusFlags,
                  changedRegisters: st.mcuMemory?.changedRegisters,
                  eepromWrites: st.mcuMemory?.eepromWrites,
                  changedEepromAddrs: st.mcuMemory?.changedEepromAddrs,
                  setupDone: st.mcuMemory?.setupDone,
                  waitUntilMs: st.mcuMemory?.waitUntilMs,
                  waitRemainingMs: st.mcuMemory?.waitRemainingMs,
                  booted: st.mcuMemory?.booted,
                  revision: st.mcuMemory?.revision,
                  serialBaud: st.mcuMemory?.serialBaud,
                  serialBuffer: st.mcuMemory?.serialBuffer,
                  consoleLines: st.mcuMemory?.consoleLines,
                  cycleCount: st.mcuMemory?.cycleCount,
                  instructionCount: st.mcuMemory?.instructionCount,
                  lastStepCycles: st.mcuMemory?.lastStepCycles,
                  cyclesPerSec: st.mcuMemory?.cyclesPerSec,
                  phase: st.mcuMemory?.phase,
                  segment: st.mcuMemory?.segment,
                  lastInstrText: st.mcuMemory?.lastInstrText,
                  halted: st.mcuMemory?.halted,
                  patchMode: st.mcuMemory?.patchMode,
                }
              : undefined;

          const audioBusInputs: Record<string, McuAudioBusPinSample> = {};
          for (const mic of elecComps) {
            if (mic.type !== 'microphone_input' && mic.type !== 'sound_mic_sensor') continue;
            const micStream = audioStreamBus.getMicStream(mic.id);
            const micLive = Boolean(mic.properties.mic_live) || Boolean(micStream?.active);
            const levelDb = micStream?.active
              ? micStream.levelDb
              : Number(mic.properties.sound_db ?? 40);
            const thresholdDb = Number(mic.properties.sound_threshold_db ?? 65);
            const isMicActive = micLive || levelDb >= thresholdDb;
            const sampleVal = micStream?.active
              ? micStream.latestSample
              : isMicActive
                ? Math.max(-1, Math.min(1, ((levelDb - 40) / 60) * Math.sin(simTimeSec * 220 * Math.PI * 2)))
                : 0;
            const rmsVal = micStream?.active
              ? micStream.rms
              : isMicActive
                ? Number(Math.max(0.05, Math.min(0.95, (levelDb - 35) / 70)).toFixed(4))
                : 0;
            const outRoot = uf.find(`${mic.id}::OUT`);
            const busRoot = mic.type === 'microphone_input' ? uf.find(`${mic.id}::BUS`) : null;
            for (const pin of spec.gpioPins) {
              const pRoot = uf.find(`${c.id}::${pin}`);
              if (pRoot === outRoot || (busRoot !== null && pRoot === busRoot)) {
                audioBusInputs[pin] = {
                  micCompId: mic.id,
                  sample: sampleVal,
                  rms: rmsVal,
                  levelDb,
                  active: isMicActive,
                };
              }
            }
          }

          const nextMcuMem = executeMcuStep({
              boardType: spec.type,
              mode: mcuMode,
              program: String(c.properties.program ?? spec.defaultProgram),
              uploadedFirmware:
                typeof c.properties.uploaded_firmware === 'string'
                  ? c.properties.uploaded_firmware
                  : spec.defaultFirmware,
              firmwareRevision: fwRev,
              patchMode,
              halted,
              delayS: Number(c.properties.delay_s ?? 1.5),
              blinkHz: Number(c.properties.blink_hz ?? 1.0),
              inputVoltages,
              audioBusInputs,
              prevMem: prevMcuMem,
              prevOutputs: st.plcOutputs,
              dt,
              simTimeSec,
              powered: powerPresent && !brownout,
              inReset,
              advanceState: pass === 3 && dt > 0,
            });

            if (pass === 3 && powered && nextMcuMem.vars) {
              for (const [vk, vv] of Object.entries(nextMcuMem.vars)) {
                if (vk.startsWith('__audioPassPin_') && typeof vv === 'string') {
                  const outPin = vk.slice('__audioPassPin_'.length);
                  const inPin = vv;
                  const gain = Number(nextMcuMem.vars[`__audioPassGain_${outPin}`] ?? 1.0);
                  const busIn = audioBusInputs[inPin];
                  audioStreamBus.setMcuAudioRoute({
                    mcuId: c.id,
                    inPin,
                    outPin,
                    gain,
                    active: true,
                    sourceMicId: busIn?.micCompId,
                  });
                  const outPinRoot = uf.find(`${c.id}::${outPin}`);
                  for (const spk of elecComps) {
                    if (spk.type !== 'speaker_output' && spk.type !== 'speaker_8ohm') continue;
                    const pPos = spk.type === 'speaker_output' ? 'IN+' : '+';
                    const spkConnected =
                      uf.find(`${spk.id}::${pPos}`) === outPinRoot ||
                      (spk.type === 'speaker_output' && uf.find(`${spk.id}::BUS`) === outPinRoot);
                    if (spkConnected && busIn?.micCompId) {
                      const micFrame = audioStreamBus.getMicStream(busIn.micCompId)?.samples;
                      if (micFrame && micFrame.length > 0) {
                        audioStreamBus.pushSpeakerFrame(spk.id, micFrame, {
                          gain,
                          sourceCompId: c.id,
                          passthroughMicCompId: busIn.micCompId,
                        });
                      }
                    }
                  }
                } else if (vk.startsWith('__audioOut_') && typeof vv === 'number') {
                  const outPin = vk.slice('__audioOut_'.length);
                  const outPinRoot = uf.find(`${c.id}::${outPin}`);
                  for (const spk of elecComps) {
                    if (spk.type !== 'speaker_output' && spk.type !== 'speaker_8ohm') continue;
                    const pPos = spk.type === 'speaker_output' ? 'IN+' : '+';
                    const spkConnected =
                      uf.find(`${spk.id}::${pPos}`) === outPinRoot ||
                      (spk.type === 'speaker_output' && uf.find(`${spk.id}::BUS`) === outPinRoot);
                    if (spkConnected) {
                      audioStreamBus.pushSpeakerSample(spk.id, vv, { sourceCompId: c.id });
                    }
                  }
                }
              }
            }

            st.plcInputs = nextMcuMem.inputs;
            st.plcOutputs = nextMcuMem.outputs;
            st.plcTimers = nextMcuMem.timers;
            st.plcScanCount = nextMcuMem.scanCount;
            st.mcuAnalogOutputs = nextMcuMem.analogOutputs;
            st.mcuConsole = nextMcuMem.consoleLines;
            st.mcuFirmwareErrors = nextMcuMem.firmwareErrors;
            if (nextMcuMem.disassembly) {
              st.mcuDisassembly = nextMcuMem.disassembly;
            }
            st.mcuMemory = {
              prevInputs: nextMcuMem.prevInputs,
              toggleStates: nextMcuMem.toggleStates,
              blinkAcc: nextMcuMem.blinkAcc,
              analogOutputs: nextMcuMem.analogOutputs,
              pinModes: nextMcuMem.pinModes,
              vars: nextMcuMem.vars,
              pc: nextMcuMem.pc,
              pcAddress: nextMcuMem.pcAddress,
              sp: nextMcuMem.sp,
              sramEnd: nextMcuMem.sramEnd,
              registerWidthBits: nextMcuMem.registerWidthBits,
              registers: nextMcuMem.registers,
              statusFlags: nextMcuMem.statusFlags,
              changedRegisters: nextMcuMem.changedRegisters,
              eepromWrites: nextMcuMem.eepromWrites,
              changedEepromAddrs: nextMcuMem.changedEepromAddrs,
              setupDone: nextMcuMem.setupDone,
              waitUntilMs: nextMcuMem.waitUntilMs,
              waitRemainingMs: nextMcuMem.waitRemainingMs,
              booted: nextMcuMem.booted,
              revision: nextMcuMem.revision,
              serialBaud: nextMcuMem.serialBaud,
              serialBuffer: nextMcuMem.serialBuffer,
              consoleLines: nextMcuMem.consoleLines,
              cycleCount: nextMcuMem.cycleCount,
              instructionCount: nextMcuMem.instructionCount,
              lastStepCycles: nextMcuMem.lastStepCycles,
              cyclesPerSec: nextMcuMem.cyclesPerSec,
              phase: nextMcuMem.phase,
              segment: nextMcuMem.segment,
              lastInstrText: nextMcuMem.lastInstrText,
              halted: nextMcuMem.halted,
              patchMode: nextMcuMem.patchMode,
            } as any;
            st.energized = powered;
            st.voltage = powered ? Number(effLogicV.toFixed(2)) : brownout ? Number(effLogicV.toFixed(2)) : 0;
            st.logicOut = powered && Object.values(nextMcuMem.outputs).some(Boolean);
          }
        }
      }
    }

    // Re-check fuse & breaker overcurrent trips before final pass
    let protectionTripped = false;
    if (pass < 4) {
      for (const r of branches) {
        if (r.kind === 'voltmeter' || r.kind === 'multimeter_v' || r.kind === 'wattmeter_v') continue;
        const vA = netV.get(uf.find(r.portA)) ?? 0;
        const vB = netV.get(uf.find(r.portB)) ?? 0;
        const currentA = Math.abs((vA - vB) / r.resistanceOhm - (r.iNorton ?? 0));
        for (const f of elecComps) {
          if (f.type === 'fuse' && !states[f.id]?.blown) {
            const rating = Math.max(0.1, Number(f.properties.rating_a ?? 5));
            const fRoot = uf.find(`${f.id}::1`);
            if ((fRoot === uf.find(r.portA) || fRoot === uf.find(r.portB)) && currentA > rating) {
              states[f.id].blown = true;
              protectionTripped = true;
            }
          } else if (
            f.type === 'circuit_breaker' &&
            f.properties.actuated !== false &&
            !states[f.id]?.tripped
          ) {
            const rating = Math.max(0.1, Number(f.properties.rating_a ?? 6));
            const bRoot = uf.find(`${f.id}::1`);
            if ((bRoot === uf.find(r.portA) || bRoot === uf.find(r.portB)) && currentA > rating) {
              states[f.id].tripped = true;
              protectionTripped = true;
            }
          }
        }
      }
    }

    // Collect closed internal conducting edges (tagged for exact series meter/breaker current readout)
    const closedEdges: Array<{ u: string; v: string; tag?: string }> = [];
    for (const c of elecComps) {
      const k = (lbl: string) => `${c.id}::${lbl}`;
      if (c.type === 'ground') {
        closedEdges.push({ u: k('G'), v: GND_BUS });
      } else if (c.type === 'rail_24v') {
        closedEdges.push({ u: k('T1'), v: k('T2') }, { u: k('T2'), v: k('T3') }, { u: k('T3'), v: k('T4') });
      } else if (c.type === 'rail_0v') {
        closedEdges.push(
          { u: k('T1'), v: GND_BUS },
          { u: k('T2'), v: GND_BUS },
          { u: k('T3'), v: GND_BUS },
          { u: k('T4'), v: GND_BUS }
        );
      } else if (c.type === 'switch_toggle' || c.type === 'switch_push') {
        if (Boolean(c.properties.actuated)) closedEdges.push({ u: k('1'), v: k('2') });
      } else if (c.type === 'switch_push_nc' || c.type === 'estop_nc') {
        if (!Boolean(c.properties.actuated)) closedEdges.push({ u: k('1'), v: k('2') });
      } else if (c.type === 'spdt_switch') {
        closedEdges.push({ u: k('COM'), v: Boolean(c.properties.actuated) ? k('NO') : k('NC') });
      } else if (c.type === 'dpdt_switch') {
        const act = Boolean(c.properties.actuated);
        closedEdges.push({ u: k('C1'), v: act ? k('NO1') : k('NC1') });
        closedEdges.push({ u: k('C2'), v: act ? k('NO2') : k('NC2') });
      } else if (c.type === 'dip_switch_4') {
        for (const idx of [1, 2, 3, 4]) {
          if (Boolean(c.properties[`sw${idx}`])) closedEdges.push({ u: k(`${idx}A`), v: k(`${idx}B`) });
        }
      } else if (c.type === 'limit_switch_no') {
        if (triggeredLimitIds?.has(c.id)) closedEdges.push({ u: k('1'), v: k('2') });
      } else if (c.type === 'limit_switch_nc') {
        if (!triggeredLimitIds?.has(c.id)) closedEdges.push({ u: k('1'), v: k('2') });
      } else if (INDUSTRIAL_SENSOR_TYPES.has(c.type)) {
        const ev = sensorEvalMap.get(c.id);
        if (ev && sensorPoweredMap.get(c.id) && ev.outputActive) {
          closedEdges.push({ u: ev.outputType === 'PNP' ? k('+') : k('-'), v: k('OUT') });
        }
      } else if (c.type === 'relay_contact_no') {
        if (energizedRelayTags.has(normalizeTag(c.properties.tag, 'K1'))) closedEdges.push({ u: k('1'), v: k('2') });
      } else if (c.type === 'relay_contact_nc') {
        if (!energizedRelayTags.has(normalizeTag(c.properties.tag, 'K1'))) closedEdges.push({ u: k('1'), v: k('2') });
      } else if (c.type === 'ssr_module') {
        if (ssrActive.get(c.id)) closedEdges.push({ u: k('L1'), v: k('T1'), tag: `ssr::${c.id}` });
      } else if (c.type === 'lighting_controller') {
        const brightness = Math.max(0, Math.min(100, Number(c.properties.brightness_pct ?? 100)));
        if (lightingActive.get(c.id) && brightness >= 99 && getComponentFaultMode(c) !== 'open_circuit') {
          closedEdges.push({ u: k('COM'), v: k('OUT'), tag: `lighting::${c.id}` });
        }
      } else if (c.type === 'relay_module') {
        const modState = relayModuleActive.get(c.id);
        if (modState?.ch1) closedEdges.push({ u: k('COM1'), v: k('NO1') });
        if (modState?.ch2) closedEdges.push({ u: k('COM2'), v: k('NO2') });
      } else if (c.type === 'fuse') {
        if (!states[c.id]?.blown) closedEdges.push({ u: k('1'), v: k('2') });
      } else if (c.type === 'circuit_breaker') {
        if (c.properties.actuated !== false && !states[c.id]?.tripped) {
          closedEdges.push({ u: k('1'), v: k('2'), tag: `breaker::${c.id}` });
        }
      } else if (c.type === 'ammeter') {
        closedEdges.push({ u: k('+'), v: k('-'), tag: `meter::${c.id}` });
      } else if (c.type === 'current_probe') {
        closedEdges.push({ u: k('IN'), v: k('OUT'), tag: `meter::${c.id}` });
      } else if (c.type === 'multimeter') {
        if (String(c.properties.meter_mode ?? 'VOLTS').toUpperCase() === 'AMPS') {
          closedEdges.push({ u: k('+'), v: k('-'), tag: `meter::${c.id}` });
        }
      } else if (c.type === 'wattmeter') {
        closedEdges.push({ u: k('IN+'), v: k('OUT+'), tag: `meter::${c.id}` });
      }
    }

    // Re-evaluate sensors, relay coils, relay modules & SSRs
    for (const c of elecComps) {
      if (!INDUSTRIAL_SENSOR_TYPES.has(c.type)) continue;
      const ev = sensorEvalMap.get(c.id);
      if (!ev) continue;
      const vPlus = netV.get(uf.find(`${c.id}::+`)) ?? 0;
      const vMinus = netV.get(uf.find(`${c.id}::-`)) ?? 0;
      const minusConnectedToGnd = groundRoots.has(uf.find(`${c.id}::-`));
      const vSupply = vPlus - vMinus;
      sensorPoweredMap.set(c.id, minusConnectedToGnd && vSupply >= ev.supplyMinV);
    }

    const nextRelayTags = new Set<string>();
    const nextRelayModules = new Map<string, { ch1: boolean; ch2: boolean }>();
    const nextSsr = new Map<string, boolean>();
    const nextLighting = new Map<string, boolean>();
    for (const c of elecComps) {
      const cFault = getComponentFaultMode(c);
      if (c.type === 'relay') {
        if (cFault === 'open_circuit' || cFault === 'short_circuit') continue;
        const v1 = netV.get(uf.find(`${c.id}::A1`)) ?? 0;
        const v2 = netV.get(uf.find(`${c.id}::A2`)) ?? 0;
        const rOhm = Math.max(0.5, Number(c.properties.resistance ?? 120));
        const vDrop = Math.abs(v1 - v2);
        if (vDrop >= 3.0 && vDrop / rOhm > 0.005) {
          nextRelayTags.add(normalizeTag(c.properties.tag, 'K1'));
        }
      } else if (c.type === 'ssr_module') {
        const vInP = netV.get(uf.find(`${c.id}::IN+`)) ?? 0;
        const vInM = netV.get(uf.find(`${c.id}::IN-`)) ?? 0;
        const trigV = Math.max(1.0, Number(c.properties.trigger_v ?? 3.0));
        const dcTriggered = vInP - vInM >= trigV;
        nextSsr.set(c.id, dcTriggered || Boolean(c.properties.actuated));
      } else if (c.type === 'lighting_controller') {
        const vVcc = netV.get(uf.find(`${c.id}::VCC`)) ?? 0;
        const vGnd = netV.get(uf.find(`${c.id}::GND`)) ?? 0;
        const vCtrl = netV.get(uf.find(`${c.id}::CTRL`)) ?? 0;
        const vccWired = wiredPorts.has(`${c.id}::VCC`);
        const gndConnected =
          groundRoots.has(uf.find(`${c.id}::GND`)) || wiredPorts.has(`${c.id}::GND`);
        const powered = vccWired
          ? gndConnected && vVcc - vGnd >= 2.5
          : c.properties.auto_power !== false;
        const ctrlHigh = wiredPorts.has(`${c.id}::CTRL`) && vCtrl - vGnd >= 2.0;
        const manualOn = Boolean(c.properties.actuated);
        const brightness = Math.max(0, Math.min(100, Number(c.properties.brightness_pct ?? 100)));
        const active =
          cFault !== 'open_circuit' &&
          powered &&
          brightness > 0 &&
          (manualOn || ctrlHigh || cFault === 'short_circuit');
        nextLighting.set(c.id, active);
      } else if (c.type === 'relay_module') {
        const vVcc = netV.get(uf.find(`${c.id}::VCC`)) ?? 0;
        const vGnd = netV.get(uf.find(`${c.id}::GND`)) ?? 0;
        const vIn1 = netV.get(uf.find(`${c.id}::IN1`)) ?? 0;
        const vIn2 = netV.get(uf.find(`${c.id}::IN2`)) ?? 0;
        const vccWired = wiredPorts.has(`${c.id}::VCC`);
        const gndConnected =
          groundRoots.has(uf.find(`${c.id}::GND`)) || wiredPorts.has(`${c.id}::GND`);
        const powered = gndConnected && (vccWired ? vVcc - vGnd >= 2.8 : c.properties.auto_power !== false);
        const trigMode = String(c.properties.trigger_level ?? 'HIGH').toUpperCase();
        const ch1 =
          powered &&
          wiredPorts.has(`${c.id}::IN1`) &&
          (trigMode === 'LOW' ? vIn1 - vGnd <= 1.0 : vIn1 - vGnd >= 2.0);
        const ch2 =
          powered &&
          wiredPorts.has(`${c.id}::IN2`) &&
          (trigMode === 'LOW' ? vIn2 - vGnd <= 1.0 : vIn2 - vGnd >= 2.0);
        nextRelayModules.set(c.id, { ch1, ch2 });
      }
    }
    energizedRelayTags = nextRelayTags;
    relayModuleActive = nextRelayModules;
    for (const [k, v] of nextSsr.entries()) ssrActive.set(k, v);
    for (const [k, v] of nextLighting.entries()) lightingActive.set(k, v);

    finalUf = uf;
    finalBranches = branches;
    finalClosedInternalEdges = closedEdges;
    finalDrivenRoots = new Set<string>(fixedVoltage.keys());
    finalGroundRoots = new Set<string>(groundRoots);
    finalBranchRoots = new Set<string>(resAdj.keys());
    finalTxAcFreqMap.clear();
    for (const [k, v] of txAcFreqMap.entries()) finalTxAcFreqMap.set(k, v);

    // Update per-transformer secondary load current for next pass's reflected primary impedance
    prevPassSecCurrent.clear();
    for (const tx of elecComps) {
      if (tx.type !== 'transformer') continue;
      const s1Root = uf.find(`${tx.id}::S1`);
      const s2Root = uf.find(`${tx.id}::S2`);
      if (s1Root === s2Root) {
        prevPassSecCurrent.set(tx.id, 0);
        continue;
      }
      let s1Outflow = 0;
      for (const b of branches) {
        const ra = uf.find(b.portA);
        const rb = uf.find(b.portB);
        if (ra !== s1Root && rb !== s1Root) continue;
        const vA = netV.get(ra) ?? 0;
        const vB = netV.get(rb) ?? 0;
        const iAB = (vA - vB) / b.resistanceOhm - (b.iNorton ?? 0);
        if (ra === s1Root) s1Outflow += iAB;
        if (rb === s1Root) s1Outflow -= iAB;
      }
      prevPassSecCurrent.set(tx.id, Math.abs(s1Outflow));
    }

    finalNodeVoltage = new Map<string, number>();
    for (const pk of allPorts) {
      finalNodeVoltage.set(pk, netV.get(uf.find(pk)) ?? 0);
    }

    if (pass === 4 && !protectionTripped) break;
  }

  // Exact per-net KCL current accounting & per-port current injections
  const netOutflowA = new Map<string, number>();
  const portInjectionA = new Map<string, number>();

  const addMap = (m: Map<string, number>, key: string, delta: number) => {
    m.set(key, (m.get(key) ?? 0) + delta);
  };

  for (const b of finalBranches) {
    const vA = finalNodeVoltage.get(b.portA) ?? 0;
    const vB = finalNodeVoltage.get(b.portB) ?? 0;
    const signedI = (vA - vB) / b.resistanceOhm - (b.iNorton ?? 0);
    const ra = finalUf.find(b.portA);
    const rb = finalUf.find(b.portB);
    addMap(netOutflowA, ra, signedI);
    addMap(netOutflowA, rb, -signedI);
    addMap(portInjectionA, b.portA, -signedI);
    addMap(portInjectionA, b.portB, signedI);
  }

  // Count active non-shorted supplies per driven net & return sinks per negative/ground net
  const activeSuppliesPerPosNet = new Map<string, string[]>();
  const returnSinksPerNet = new Map<string, string[]>();

  for (const c of elecComps) {
    if (c.type === 'dc_supply' || c.type === 'battery') {
      const isShort = shortDetectedOnSupply.has(c.id);
      const on = c.properties.running !== false;
      const vPos = finalNodeVoltage.get(`${c.id}::+`) ?? 0;
      if (on && !isShort && vPos > 0) {
        const posRoot = finalUf.find(`${c.id}::+`);
        if (!activeSuppliesPerPosNet.has(posRoot)) activeSuppliesPerPosNet.set(posRoot, []);
        activeSuppliesPerPosNet.get(posRoot)!.push(`${c.id}::+`);
      }
      const negKey = `${c.id}::-`;
      const negRoot = finalUf.find(negKey);
      if (!returnSinksPerNet.has(negRoot)) returnSinksPerNet.set(negRoot, []);
      returnSinksPerNet.get(negRoot)!.push(negKey);
    } else if (c.type === 'ac_source') {
      const isShort = shortDetectedOnSupply.has(c.id);
      const on = c.properties.running !== false;
      if (on && !isShort) {
        const lRoot = finalUf.find(`${c.id}::L`);
        if (!activeSuppliesPerPosNet.has(lRoot)) activeSuppliesPerPosNet.set(lRoot, []);
        activeSuppliesPerPosNet.get(lRoot)!.push(`${c.id}::L`);
      }
      const nKey = `${c.id}::N`;
      const nRoot = finalUf.find(nKey);
      if (!returnSinksPerNet.has(nRoot)) returnSinksPerNet.set(nRoot, []);
      returnSinksPerNet.get(nRoot)!.push(nKey);
    } else if (c.type === 'three_phase_source') {
      const isShort = shortDetectedOnSupply.has(c.id);
      const on = c.properties.running !== false;
      if (on && !isShort) {
        for (const p of ['L1', 'L2', 'L3']) {
          const pr = finalUf.find(`${c.id}::${p}`);
          if (!activeSuppliesPerPosNet.has(pr)) activeSuppliesPerPosNet.set(pr, []);
          activeSuppliesPerPosNet.get(pr)!.push(`${c.id}::${p}`);
        }
      }
      const nKey = `${c.id}::N`;
      const nRoot = finalUf.find(nKey);
      if (!returnSinksPerNet.has(nRoot)) returnSinksPerNet.set(nRoot, []);
      returnSinksPerNet.get(nRoot)!.push(nKey);
    } else if (c.type === 'vfd_drive') {
      const uKey = `${c.id}::U`;
      const uRoot = finalUf.find(uKey);
      if (!activeSuppliesPerPosNet.has(uRoot)) activeSuppliesPerPosNet.set(uRoot, []);
      activeSuppliesPerPosNet.get(uRoot)!.push(uKey);
      const vKey = `${c.id}::V`;
      const vRoot = finalUf.find(vKey);
      if (!returnSinksPerNet.has(vRoot)) returnSinksPerNet.set(vRoot, []);
      returnSinksPerNet.get(vRoot)!.push(vKey);
    } else if (c.type === 'buck_converter') {
      const outKey = `${c.id}::OUT+`;
      const outRoot = finalUf.find(outKey);
      if (!activeSuppliesPerPosNet.has(outRoot)) activeSuppliesPerPosNet.set(outRoot, []);
      activeSuppliesPerPosNet.get(outRoot)!.push(outKey);
      const gKey = `${c.id}::GND`;
      const gRoot = finalUf.find(gKey);
      if (!returnSinksPerNet.has(gRoot)) returnSinksPerNet.set(gRoot, []);
      returnSinksPerNet.get(gRoot)!.push(gKey);
    } else if (c.type === 'transformer') {
      const vS1 = finalNodeVoltage.get(`${c.id}::S1`) ?? 0;
      const vS2 = finalNodeVoltage.get(`${c.id}::S2`) ?? 0;
      const isShort = shortDetectedOnSupply.has(c.id);
      const posLbl = vS1 >= vS2 ? 'S1' : 'S2';
      const negLbl = vS1 >= vS2 ? 'S2' : 'S1';
      if (!isShort && (finalTxAcFreqMap.get(c.id) ?? 0) > 0 && Math.abs(vS1 - vS2) > 0.01) {
        const sPosKey = `${c.id}::${posLbl}`;
        const sPosRoot = finalUf.find(sPosKey);
        if (!activeSuppliesPerPosNet.has(sPosRoot)) activeSuppliesPerPosNet.set(sPosRoot, []);
        activeSuppliesPerPosNet.get(sPosRoot)!.push(sPosKey);
      }
      const sNegKey = `${c.id}::${negLbl}`;
      const sNegRoot = finalUf.find(sNegKey);
      if (!returnSinksPerNet.has(sNegRoot)) returnSinksPerNet.set(sNegRoot, []);
      returnSinksPerNet.get(sNegRoot)!.push(sNegKey);
    } else if (c.type === 'rail_24v') {
      const isShort = shortDetectedOnSupply.has(c.id);
      const on = c.properties.running !== false;
      const vPos = finalNodeVoltage.get(`${c.id}::T1`) ?? 0;
      if (on && !isShort && vPos > 0) {
        const posRoot = finalUf.find(`${c.id}::T1`);
        if (!activeSuppliesPerPosNet.has(posRoot)) activeSuppliesPerPosNet.set(posRoot, []);
        activeSuppliesPerPosNet.get(posRoot)!.push(`${c.id}::T1`);
      }
    } else if (c.type === 'rail_0v') {
      for (const t of ['T1', 'T2', 'T3', 'T4']) {
        const gKey = `${c.id}::${t}`;
        const gRoot = finalUf.find(gKey);
        if (!returnSinksPerNet.has(gRoot)) returnSinksPerNet.set(gRoot, []);
        returnSinksPerNet.get(gRoot)!.push(gKey);
      }
    } else if (c.type === 'function_generator') {
      const on = c.properties.running !== false;
      if (on) {
        for (const p of ['+', '-']) {
          const pr = finalUf.find(`${c.id}::${p}`);
          if (!activeSuppliesPerPosNet.has(pr)) activeSuppliesPerPosNet.set(pr, []);
          activeSuppliesPerPosNet.get(pr)!.push(`${c.id}::${p}`);
        }
      }
      const cKey = `${c.id}::COM`;
      const cRoot = finalUf.find(cKey);
      if (!returnSinksPerNet.has(cRoot)) returnSinksPerNet.set(cRoot, []);
      returnSinksPerNet.get(cRoot)!.push(cKey);
    } else if (c.type === 'ground') {
      const gKey = `${c.id}::G`;
      const gRoot = finalUf.find(gKey);
      if (!returnSinksPerNet.has(gRoot)) returnSinksPerNet.set(gRoot, []);
      returnSinksPerNet.get(gRoot)!.push(gKey);
    }
  }

  for (const [posRoot, portKeys] of activeSuppliesPerPosNet.entries()) {
    const netI = netOutflowA.get(posRoot) ?? 0;
    const share = netI / Math.max(1, portKeys.length);
    for (const pk of portKeys) {
      addMap(portInjectionA, pk, share);
    }
  }

  for (const c of elecComps) {
    const drivePorts: string[] = [];
    if (c.type === 'pressure_switch' && states[c.id]?.open) {
      drivePorts.push(`${c.id}::S`);
    } else if (c.type === 'logic_state' && Boolean(c.properties.actuated)) {
      drivePorts.push(`${c.id}::OUT`);
    } else if (c.type === 'opamp_741' || c.type === 'comparator_lm339' || c.type === 'inst_amp_ina128' || c.type === 'opamp_lm358') {
      drivePorts.push(`${c.id}::OUT`);
    } else if (c.type === 'vcvs_source' || c.type === 'ccvs_source') {
      drivePorts.push(`${c.id}::O+`);
    } else if (c.type === 'dac_4bit') {
      drivePorts.push(`${c.id}::VOUT`);
    } else if (c.type === 'clock_generator') {
      const running = c.properties.running !== false;
      const freqHz = Math.max(0.1, Math.min(100, Number(c.properties.freq_hz ?? 2)));
      const duty = Math.max(5, Math.min(95, Number(c.properties.duty_pct ?? 50))) / 100;
      const phase = ((simTimeSec * freqHz) % 1 + 1) % 1;
      if (running && phase < duty) {
        drivePorts.push(`${c.id}::CLK`);
      }
    } else if (DIGITAL_TYPES.has(c.type)) {
      if (c.type === 'plc_8i8o' || c.type === 'plc_16i16o') {
        const outPorts = c.type === 'plc_16i16o' ? PLC_16_OUTPUT_PORTS : PLC_OUTPUT_PORTS;
        for (const outPort of outPorts) {
          if (states[c.id]?.plcOutputs?.[outPort]) drivePorts.push(`${c.id}::${outPort}`);
        }
      } else if (MCU_TYPES.has(c.type)) {
        const spec = getMcuBoardSpec(c.type);
        if (spec && states[c.id]?.energized) {
          for (const p of ['5V', 'VCC', '3V3', 'VU']) {
            if (spec.powerPins.includes(p)) drivePorts.push(`${c.id}::${p}`);
          }
          const hasMcuAudioStream =
            (Boolean(c.properties.audio_track_name) && c.properties.audio_playing !== false) ||
            Boolean(c.properties.mic_passthrough);
          const targetAudioPin = String(c.properties.audio_pin ?? 'ALL').trim();
          for (const pin of spec.gpioPins) {
            const isAudioPin =
              hasMcuAudioStream &&
              wiredPorts.has(`${c.id}::${pin}`) &&
              (targetAudioPin === 'ALL' || targetAudioPin === '' || targetAudioPin === pin);
            if (
              isAudioPin ||
              states[c.id]?.plcOutputs?.[pin] ||
              (states[c.id]?.mcuAnalogOutputs?.[pin] ?? 0) > 0.05
            ) {
              drivePorts.push(`${c.id}::${pin}`);
            }
          }
        }
      } else if (c.type === 'plc') {
        if (states[c.id]?.logicOut) drivePorts.push(`${c.id}::Q1`);
        else drivePorts.push(`${c.id}::Q2`);
      } else if (c.type === 'sr_latch' && states[c.id]?.logicOut) {
        drivePorts.push(`${c.id}::Q`);
      } else if (c.type === 'timer' && states[c.id]?.logicOut) {
        drivePorts.push(`${c.id}::OUT`);
      } else if (states[c.id]?.logicOut) {
        drivePorts.push(`${c.id}::Y`);
      }
    }
    for (const pk of drivePorts) {
      const root = finalUf.find(pk);
      if (!activeSuppliesPerPosNet.has(root)) {
        const netI = Math.max(0, netOutflowA.get(root) ?? 0);
        if (netI > 1e-6) {
          addMap(portInjectionA, pk, netI);
          activeSuppliesPerPosNet.set(root, [pk]);
        }
      }
    }
  }

  for (const [negRoot, sinkKeys] of returnSinksPerNet.entries()) {
    const returnI = Math.max(0, -(netOutflowA.get(negRoot) ?? 0));
    const share = returnI / Math.max(1, sinkKeys.length);
    for (const sk of sinkKeys) {
      addMap(portInjectionA, sk, -share);
    }
  }

  // Solve exact per-wire and internal series meter/breaker branch current via spanning-tree DFS
  interface WireGraphEdge {
    to: string;
    edgeId: string;
    connId?: string;
    internalTag?: string;
  }
  const wireAdj = new Map<string, WireGraphEdge[]>();
  const addGraphEdge = (u: string, v: string, edgeId: string, connId?: string, internalTag?: string) => {
    if (!wireAdj.has(u)) wireAdj.set(u, []);
    if (!wireAdj.has(v)) wireAdj.set(v, []);
    wireAdj.get(u)!.push({ to: v, edgeId, connId, internalTag });
    wireAdj.get(v)!.push({ to: u, edgeId, connId, internalTag });
  };

  for (const ec of elecConns) {
    addGraphEdge(ec.u, ec.v, `conn:${ec.conn.id}`, ec.conn.id);
  }
  finalClosedInternalEdges.forEach((ie, idx) => {
    addGraphEdge(ie.u, ie.v, `int:${idx}`, undefined, ie.tag);
  });

  const connCurrentA = new Map<string, number>();
  const internalCurrentA = new Map<string, number>();
  const visitedNodes = new Set<string>();
  const visitedEdges = new Set<string>();

  const dfsCurrent = (node: string, parentEdge: WireGraphEdge | null): number => {
    visitedNodes.add(node);
    let subtreeSum = portInjectionA.get(node) ?? 0;
    const neighbors = wireAdj.get(node) ?? [];
    for (const e of neighbors) {
      if (visitedEdges.has(e.edgeId)) continue;
      if (!visitedNodes.has(e.to)) {
        visitedEdges.add(e.edgeId);
        subtreeSum += dfsCurrent(e.to, e);
      }
    }
    if (parentEdge?.connId) {
      connCurrentA.set(parentEdge.connId, Math.abs(subtreeSum));
    }
    if (parentEdge?.internalTag) {
      internalCurrentA.set(parentEdge.internalTag, Math.abs(subtreeSum));
    }
    return subtreeSum;
  };

  for (const node of wireAdj.keys()) {
    if (!visitedNodes.has(node)) {
      dfsCurrent(node, null);
    }
  }

  // Helper for efficiency & power accounting (including +/- tolerance & bias telemetry)
  const applyEfficiencyMeta = (
    comp: CircuitComponent,
    st: ComponentSimState,
    defaultNominalPct: number,
    loadRatio = 0.5
  ) => {
    const resolved = resolveComponentEfficiency(comp, defaultNominalPct, realism, simTimeSec, loadRatio);
    st.efficiencyPct = resolved.effectivePct;
    st.nominalEfficiencyPct = resolved.nominalPct;
    st.efficiencyDeltaPct = resolved.deltaPct;
    st.efficiencyTolerancePct = resolved.tolerancePct;
    return resolved;
  };

  const setEfficiencyPower = (
    comp: CircuitComponent,
    st: ComponentSimState,
    pInW: number,
    defaultNominalPct: number
  ) => {
    const resolved = applyEfficiencyMeta(comp, st, defaultNominalPct, 0.5);
    const eta = resolved.effectiveRatio;
    const pIn = Math.max(0, pInW);
    const pOut = pIn * eta;
    const loss = Math.max(0, pIn - pOut);
    st.powerW = Number(pIn.toFixed(2));
    st.inputPowerW = Number(pIn.toFixed(2));
    st.outputPowerW = Number(pOut.toFixed(2));
    st.lossW = Number(loss.toFixed(2));
  };

  // Helper to resolve live driving frequency (Hz) for buzzers and speakers from MCU tone(), wave sources, or properties
  const resolveSounderFreqHz = (
    comp: CircuitComponent,
    posPort: string,
    negPort: string,
    fallbackHz: number
  ): number => {
    const posRoot = finalUf.find(`${comp.id}::${posPort}`);
    const negRoot = finalUf.find(`${comp.id}::${negPort}`);
    // 1. Check wired MCU GPIO tone(pin, freqHz)
    for (const mcu of elecComps) {
      if (!MCU_TYPES.has(mcu.type)) continue;
      const mcuSt = states[mcu.id];
      if (!mcuSt?.energized) continue;
      const spec = getMcuBoardSpec(mcu.type);
      if (!spec) continue;
      const vars = mcuSt.mcuMemory?.vars;
      if (!vars) continue;
      for (const pin of spec.gpioPins) {
        const pinRoot = finalUf.find(`${mcu.id}::${pin}`);
        if (pinRoot === posRoot || pinRoot === negRoot) {
          const tf = vars[`__toneFreq_${pin}`];
          if (typeof tf === 'number' && Number.isFinite(tf) && tf > 0) {
            return tf;
          }
        }
      }
    }
    // 2. Check AC / signal generator / crystal / clock / 555 sources on the driven net
    for (const src of elecComps) {
      if (src.properties.running === false) continue;
      if (src.type === 'function_generator') {
        const rp = finalUf.find(`${src.id}::+`);
        const rm = finalUf.find(`${src.id}::-`);
        if (rp === posRoot || rm === posRoot || rp === negRoot || rm === negRoot) {
          const f = Number(src.properties.freq_hz ?? 440);
          if (Number.isFinite(f) && f > 0) return f;
        }
      } else if (src.type === 'ac_source') {
        const rl = finalUf.find(`${src.id}::L`);
        if (rl === posRoot || rl === negRoot) {
          const f = Number(src.properties.freq_hz ?? 50);
          if (Number.isFinite(f) && f > 0) return f;
        }
      } else if (src.type === 'crystal_osc') {
        const ro = finalUf.find(`${src.id}::OUT`);
        if (ro === posRoot || ro === negRoot) {
          const f = Number(src.properties.freq_hz ?? 1000);
          if (Number.isFinite(f) && f > 0) return f;
        }
      } else if (src.type === 'clock_generator') {
        const rc = finalUf.find(`${src.id}::CLK`);
        if (rc === posRoot || rc === negRoot) {
          const f = Number(src.properties.freq_hz ?? 2);
          if (Number.isFinite(f) && f > 0) return f;
        }
      } else if (src.type === 'ne555_timer' && states[src.id]?.energized) {
        const ro = finalUf.find(`${src.id}::OUT`);
        if (ro === posRoot || ro === negRoot) {
          const f = Number(src.properties.freq_hz ?? 440);
          if (Number.isFinite(f) && f > 0) return f;
        }
      }
    }
    return fallbackHz;
  };

  // Helper to resolve whether an energized speaker/buzzer is driven by an uploaded MP3 or live Microphone stream
  const resolveSounderAudioSource = (
    comp: CircuitComponent,
    posPort: string,
    negPort: string
  ): {
    audioMode: 'tone' | 'mp3' | 'mic';
    audioSourceCompId?: string;
    audioTrackName?: string;
  } => {
    if (Boolean(comp.properties.mic_passthrough)) {
      return { audioMode: 'mic', audioSourceCompId: comp.id };
    }
    if (Boolean(comp.properties.audio_track_name) && comp.properties.audio_playing !== false) {
      return {
        audioMode: 'mp3',
        audioSourceCompId: comp.id,
        audioTrackName: String(comp.properties.audio_track_name),
      };
    }
    const posRoot = finalUf.find(`${comp.id}::${posPort}`);
    const negRoot = finalUf.find(`${comp.id}::${negPort}`);
    const busRoot = comp.type === 'speaker_output' ? finalUf.find(`${comp.id}::BUS`) : undefined;

    // 1. Direct or amplified/attenuated analog audio chain from a sound_mic_sensor or microphone_input
    const audioSignalRoots = new Set<string>();
    const rootQueue: string[] = [];
    const enqueueRoot = (r: string | undefined) => {
      if (!r || finalGroundRoots.has(r) || audioSignalRoots.has(r)) return;
      audioSignalRoots.add(r);
      rootQueue.push(r);
    };
    enqueueRoot(posRoot);
    enqueueRoot(negRoot);
    enqueueRoot(busRoot);

    while (rootQueue.length > 0) {
      const curRoot = rootQueue.shift()!;
      for (const stage of elecComps) {
        if (stage.id === comp.id) continue;
        if (
          stage.type === 'opamp_lm358' ||
          stage.type === 'opamp_741' ||
          stage.type === 'inst_amp_ina128'
        ) {
          if (finalUf.find(`${stage.id}::OUT`) === curRoot) {
            enqueueRoot(finalUf.find(`${stage.id}::IN+`));
            enqueueRoot(finalUf.find(`${stage.id}::IN-`));
          }
        } else if (stage.type === 'potentiometer') {
          const r1 = finalUf.find(`${stage.id}::1`);
          const rW = finalUf.find(`${stage.id}::W`);
          const r2 = finalUf.find(`${stage.id}::2`);
          if (curRoot === rW || curRoot === r1 || curRoot === r2) {
            enqueueRoot(r1);
            enqueueRoot(rW);
            enqueueRoot(r2);
          }
        } else if (
          stage.type === 'resistor' ||
          stage.type === 'capacitor' ||
          stage.type === 'cap_electrolytic'
        ) {
          const pA = stage.type === 'resistor' ? '1' : '+';
          const pB = stage.type === 'resistor' ? '2' : '-';
          const rA = finalUf.find(`${stage.id}::${pA}`);
          const rB = finalUf.find(`${stage.id}::${pB}`);
          if (curRoot === rA) enqueueRoot(rB);
          else if (curRoot === rB) enqueueRoot(rA);
        } else if (stage.type === 'npn_transistor' || stage.type === 'pnp_transistor') {
          const rC = finalUf.find(`${stage.id}::C`);
          const rE = finalUf.find(`${stage.id}::E`);
          if (curRoot === rC || curRoot === rE) {
            enqueueRoot(finalUf.find(`${stage.id}::B`));
          }
        } else if (stage.type === 'nmos_fet' || stage.type === 'pmos_fet') {
          const rD = finalUf.find(`${stage.id}::D`);
          const rS = finalUf.find(`${stage.id}::S`);
          if (curRoot === rD || curRoot === rS) {
            enqueueRoot(finalUf.find(`${stage.id}::G`));
          }
        }
      }
    }

    for (const mic of elecComps) {
      if (mic.type !== 'sound_mic_sensor' && mic.type !== 'microphone_input') continue;
      const outRoot = finalUf.find(`${mic.id}::OUT`);
      const micBusRoot = mic.type === 'microphone_input' ? finalUf.find(`${mic.id}::BUS`) : undefined;
      if (audioSignalRoots.has(outRoot) || (micBusRoot !== undefined && audioSignalRoots.has(micBusRoot))) {
        const micStream = audioStreamBus.getMicStream(mic.id);
        const liveOrThresh =
          Boolean(mic.properties.mic_live) ||
          Boolean(micStream?.active) ||
          (mic.type === 'sound_mic_sensor' &&
            Number(mic.properties.sound_db ?? 45) >= Number(mic.properties.sound_threshold_db ?? 70));
        if (liveOrThresh) {
          return { audioMode: 'mic', audioSourceCompId: mic.id };
        }
      }
    }

    // 2. Connection from an energized Arduino/MCU to the transducer
    for (const mcu of elecComps) {
      if (!MCU_TYPES.has(mcu.type)) continue;
      if (!states[mcu.id]?.energized) continue;
      const spec = getMcuBoardSpec(mcu.type);
      if (!spec) continue;
      let mcuConnected = false;
      for (const pin of spec.gpioPins) {
        const pinRoot = finalUf.find(`${mcu.id}::${pin}`);
        if (pinRoot === posRoot || pinRoot === negRoot || (busRoot !== undefined && pinRoot === busRoot)) {
          mcuConnected = true;
          break;
        }
      }
      if (!mcuConnected) continue;

      if (Boolean(mcu.properties.mic_passthrough)) {
        return { audioMode: 'mic', audioSourceCompId: mcu.id };
      }

      if (Boolean(mcu.properties.audio_track_name) && mcu.properties.audio_playing !== false) {
        return {
          audioMode: 'mp3',
          audioSourceCompId: mcu.id,
          audioTrackName: String(mcu.properties.audio_track_name),
        };
      }

      // Check if MCU firmware called audioPassthrough() or wired a live mic into any MCU input pin
      const mcuVars = states[mcu.id]?.mcuMemory?.vars;
      if (mcuVars) {
        for (const [vk, vv] of Object.entries(mcuVars)) {
          if (vk.startsWith('__audioPassPin_') && typeof vv === 'string') {
            const outPin = vk.slice('__audioPassPin_'.length);
            const outPinRoot = finalUf.find(`${mcu.id}::${outPin}`);
            if (outPinRoot === posRoot || outPinRoot === negRoot || (busRoot !== undefined && outPinRoot === busRoot)) {
              const inPinRoot = finalUf.find(`${mcu.id}::${vv}`);
              for (const mic of elecComps) {
                if (mic.type !== 'sound_mic_sensor' && mic.type !== 'microphone_input') continue;
                if (
                  finalUf.find(`${mic.id}::OUT`) === inPinRoot ||
                  (mic.type === 'microphone_input' && finalUf.find(`${mic.id}::BUS`) === inPinRoot)
                ) {
                  return { audioMode: 'mic', audioSourceCompId: mic.id };
                }
              }
              return { audioMode: 'mic', audioSourceCompId: mcu.id };
            }
          }
        }
      }

      // Check if a live sound_mic_sensor or microphone_input is wired into any input pin of this MCU
      for (const mic of elecComps) {
        if (mic.type !== 'sound_mic_sensor' && mic.type !== 'microphone_input') continue;
        const micOutRoot = finalUf.find(`${mic.id}::OUT`);
        const micBusRoot = mic.type === 'microphone_input' ? finalUf.find(`${mic.id}::BUS`) : undefined;
        const micStream = audioStreamBus.getMicStream(mic.id);
        for (const pin of spec.gpioPins) {
          const pRoot = finalUf.find(`${mcu.id}::${pin}`);
          if (pRoot === micOutRoot || (micBusRoot !== undefined && pRoot === micBusRoot)) {
            if (
              Boolean(mic.properties.mic_live) ||
              Boolean(micStream?.active) ||
              (mic.type === 'sound_mic_sensor' &&
                Number(mic.properties.sound_db ?? 45) >= Number(mic.properties.sound_threshold_db ?? 70))
            ) {
              return { audioMode: 'mic', audioSourceCompId: mic.id };
            }
          }
        }
      }
    }

    return { audioMode: 'tone' };
  };

  // Write final electrical states & reactive memory updates
  for (const c of elecComps) {
    const st = states[c.id];
    if (!st) continue;
    const effProp = Number(c.properties.efficiency ?? 100);
    const fault = getComponentFaultMode(c);
    st.faultMode = fault;

    if (c.type === 'lamp' || c.type === 'buzzer') {
      const vA = finalNodeVoltage.get(`${c.id}::A`) ?? 0;
      const vK = finalNodeVoltage.get(`${c.id}::K`) ?? 0;
      const vDrop = Math.abs(vA - vK);
      const rOhm =
        fault === 'open_circuit'
          ? 1e8
          : fault === 'short_circuit'
            ? 0.05
            : Math.max(0.5, Number(c.properties.resistance ?? (c.type === 'buzzer' ? 120 : 48)));
      const currentA = fault === 'open_circuit' ? 0 : vDrop / rOhm;
      st.voltage = Number(vDrop.toFixed(2));
      st.currentA = Number(currentA.toFixed(3));
      st.impedanceOhm = Number(rOhm.toFixed(2));
      const minEnergizeV = c.type === 'buzzer' ? 1.5 : 3.0;
      const minEnergizeA = c.type === 'buzzer' ? 0.003 : 0.005;
      st.energized = fault === 'none' && vDrop >= minEnergizeV && currentA > minEnergizeA;
      st.shortCircuit = fault === 'short_circuit';
      if (c.type === 'buzzer') {
        const defaultBzHz = Math.max(80, Number(c.properties.freq_hz ?? 2400));
        st.freqHz = st.energized ? resolveSounderFreqHz(c, 'A', 'K', defaultBzHz) : undefined;
        const audioSrc = st.energized ? resolveSounderAudioSource(c, 'A', 'K') : { audioMode: 'tone' as const };
        st.audioMode = audioSrc.audioMode;
        st.audioSourceCompId = audioSrc.audioSourceCompId;
        st.audioTrackName = audioSrc.audioTrackName;
      }
      setEfficiencyPower(c, st, vDrop * currentA, c.type === 'buzzer' ? 75 : 85);
    } else if (c.type === 'solenoid') {
      const vA = finalNodeVoltage.get(`${c.id}::A`) ?? 0;
      const vK = finalNodeVoltage.get(`${c.id}::K`) ?? 0;
      const vDrop = Math.abs(vA - vK);
      const rOhm = Math.max(0.5, Number(c.properties.resistance ?? 24));
      const matchedBranch = finalBranches.find((b) => b.compId === c.id && b.kind === 'solenoid');
      const zTotal =
        fault === 'open_circuit'
          ? 1e8
          : fault === 'short_circuit'
            ? 0.05
            : matchedBranch?.resistanceOhm ?? rOhm;
      const currentA = fault === 'open_circuit' ? 0 : vDrop / zTotal;
      const effFreq = matchedBranch?.freqHz ?? 0;
      st.voltage = Number(vDrop.toFixed(2));
      st.currentA = Number(currentA.toFixed(3));
      st.impedanceOhm = Number(zTotal.toFixed(2));
      st.reactanceOhm = effFreq > 0 ? Number((matchedBranch?.reactanceOhm ?? 0).toFixed(2)) : undefined;
      st.freqHz = effFreq > 0 ? effFreq : undefined;
      st.energized = fault === 'none' && vDrop >= 3.0 && currentA > 0.005;
      st.shortCircuit = fault === 'short_circuit';
      setEfficiencyPower(c, st, currentA * currentA * rOhm, 82);
    } else if (c.type === 'led_indicator') {
      const vA = finalNodeVoltage.get(`${c.id}::A`) ?? 0;
      const vK = finalNodeVoltage.get(`${c.id}::K`) ?? 0;
      const vf = Math.max(0.5, Number(c.properties.vf ?? 2.0));
      const rOhm = Math.max(1, Number(c.properties.resistance ?? 220));
      const maxCurrA = Math.max(1, Number(c.properties.max_current_ma ?? 20)) / 1000;
      const blinkMode = String(c.properties.blink_mode ?? 'steady');
      const blinkMod =
        blinkMode === 'blink_1hz'
          ? Math.sin(2 * Math.PI * 1 * simTimeSec) >= 0
            ? 1
            : 0
          : blinkMode === 'blink_2hz'
            ? Math.sin(2 * Math.PI * 2 * simTimeSec) >= 0
              ? 1
              : 0
            : blinkMode === 'pulse'
              ? 0.25 + 0.75 * (0.5 + 0.5 * Math.sin(2 * Math.PI * 1.5 * simTimeSec))
              : 1;
      const vDiff = vA - vK;
      const iLed =
        fault === 'open_circuit'
          ? 0
          : fault === 'short_circuit'
            ? Math.abs(vDiff) / 0.05
            : vDiff > vf && blinkMod > 0
              ? (vDiff - vf) / rOhm
              : 0;
      const brightnessPct =
        fault === 'none' && iLed >= 0.0005 ? Math.min(100, (iLed / maxCurrA) * 100 * blinkMod) : 0;
      st.voltage = Number(Math.max(0, vDiff).toFixed(2));
      st.currentA = Number(iLed.toFixed(4));
      st.energized = fault === 'none' && iLed >= 0.0005 && blinkMod > 0.1;
      st.ledBrightnessPct = Number(brightnessPct.toFixed(1));
      st.shortCircuit = fault === 'short_circuit' || iLed > maxCurrA * 1.5;
      setEfficiencyPower(c, st, Math.max(0, vDiff) * iLed, 88);
    } else if (c.type === 'relay') {
      const v1 = finalNodeVoltage.get(`${c.id}::A1`) ?? 0;
      const v2 = finalNodeVoltage.get(`${c.id}::A2`) ?? 0;
      const vDrop = Math.abs(v1 - v2);
      const rOhm = Math.max(0.5, Number(c.properties.resistance ?? 120));
      const matchedBranch = finalBranches.find((b) => b.compId === c.id && b.kind === 'relay');
      const zTotal =
        fault === 'open_circuit'
          ? 1e8
          : fault === 'short_circuit'
            ? 0.05
            : matchedBranch?.resistanceOhm ?? rOhm;
      const currentA = fault === 'open_circuit' ? 0 : vDrop / zTotal;
      const effFreq = matchedBranch?.freqHz ?? 0;
      st.voltage = Number(vDrop.toFixed(2));
      st.currentA = Number(currentA.toFixed(3));
      st.impedanceOhm = Number(zTotal.toFixed(2));
      st.reactanceOhm = effFreq > 0 ? Number((matchedBranch?.reactanceOhm ?? 0).toFixed(2)) : undefined;
      st.freqHz = effFreq > 0 ? effFreq : undefined;
      st.energized = fault === 'none' && vDrop >= 3.0 && currentA > 0.005;
      st.shortCircuit = fault === 'short_circuit';
      setEfficiencyPower(c, st, currentA * currentA * rOhm, 86);
    } else if (c.type === 'resistor') {
      const v1 = finalNodeVoltage.get(`${c.id}::1`) ?? 0;
      const v2 = finalNodeVoltage.get(`${c.id}::2`) ?? 0;
      const vDrop = Math.abs(v1 - v2);
      const rOhm =
        fault === 'open_circuit'
          ? 1e8
          : fault === 'short_circuit'
            ? 0.05
            : Math.max(0.1, Number(c.properties.resistance ?? 100));
      const currentA = fault === 'open_circuit' ? 0 : vDrop / rOhm;
      const pDiss = vDrop * currentA;
      st.voltage = Number(vDrop.toFixed(3));
      st.currentA = Number(currentA.toFixed(4));
      st.impedanceOhm = Number(rOhm.toFixed(2));
      st.energized = currentA > 0.001;
      st.shortCircuit = fault === 'short_circuit' || pDiss > Number(c.properties.power_rating_w ?? 5);
      setEfficiencyPower(c, st, pDiss, effProp);
    } else if (c.type === 'potentiometer') {
      const v1 = finalNodeVoltage.get(`${c.id}::1`) ?? 0;
      const vW = finalNodeVoltage.get(`${c.id}::W`) ?? 0;
      const v2 = finalNodeVoltage.get(`${c.id}::2`) ?? 0;
      const rTotal = Math.max(1, Number(c.properties.resistance ?? 1000));
      const wiper = Math.max(0.01, Math.min(0.99, Number(c.properties.wiper_pct ?? 50) / 100));
      const i1W = (v1 - vW) / Math.max(0.5, rTotal * (1 - wiper));
      const iW2 = (vW - v2) / Math.max(0.5, rTotal * wiper);
      st.voltage = Number(vW.toFixed(3));
      st.currentA = Number(Math.max(Math.abs(i1W), Math.abs(iW2)).toFixed(4));
      st.energized = Math.abs(v1 - v2) > 0.05;
      st.portVoltages = { '1': v1, W: vW, '2': v2 };
      setEfficiencyPower(c, st, Math.abs((v1 - vW) * i1W) + Math.abs((vW - v2) * iW2), effProp);
    } else if (c.type === 'capacitor' || c.type === 'cap_electrolytic' || c.type === 'cap_variable') {
      const portA = c.type === 'cap_variable' ? '1' : '+';
      const portB = c.type === 'cap_variable' ? '2' : '-';
      const vP = finalNodeVoltage.get(`${c.id}::${portA}`) ?? 0;
      const vM = finalNodeVoltage.get(`${c.id}::${portB}`) ?? 0;
      const vNow = vP - vM;
      const baseUf = Math.max(0.1, Number(c.properties.capacitance_uf ?? (c.type === 'cap_electrolytic' ? 470 : c.type === 'cap_variable' ? 100 : 1000)));
      const varScale =
        c.type === 'cap_variable'
          ? Math.max(0.05, Math.min(1, Number(c.properties.position_pct ?? 50) / 100))
          : 1;
      const capF = Math.max(1e-7, baseUf * varScale * 1e-6);
      const esr = Math.max(0.05, Number(c.properties.esr_ohm ?? 0.2));
      const matchedBranch = finalBranches.find((b) => b.compId === c.id && b.kind === 'capacitor');
      const isAcReactance = matchedBranch !== undefined && matchedBranch.iNorton === undefined;
      const ratedV = Math.max(1, Number(c.properties.rated_v ?? c.properties.voltage_rating ?? 50));
      if (isAcReactance) {
        const iCap = vNow / matchedBranch.resistanceOhm;
        const xc = matchedBranch.reactanceOhm ?? Math.sqrt(Math.max(0, matchedBranch.resistanceOhm * matchedBranch.resistanceOhm - esr * esr));
        st.capVoltage = vNow;
        st.reactanceOhm = Number(xc.toFixed(2));
        st.impedanceOhm = Number(matchedBranch.resistanceOhm.toFixed(2));
        st.freqHz = matchedBranch.freqHz;
        st.voltage = Number(Math.abs(vNow).toFixed(3));
        st.currentA = Number(Math.abs(iCap).toFixed(4));
        st.energized = Math.abs(iCap) > 0.001 || Math.abs(vNow) > 0.1;
        st.shortCircuit = Math.abs(vNow) * Math.SQRT2 > ratedV;
        setEfficiencyPower(c, st, Math.abs(vNow * iCap), 98);
      } else {
        const rEq = esr + dtEff / capF;
        const vPrev = st.capVoltage ?? 0;
        const iCap = (vNow - vPrev) / rEq;
        if (dt > 0) {
          st.capVoltage = vNow;
        }
        st.reactanceOhm = undefined;
        st.impedanceOhm = undefined;
        st.freqHz = undefined;
        st.voltage = Number(vNow.toFixed(3));
        st.currentA = Number(Math.abs(iCap).toFixed(4));
        st.energized = Math.abs(vNow) > 0.1;
        st.shortCircuit = Math.abs(vNow) > ratedV;
        setEfficiencyPower(c, st, Math.abs(vNow * iCap), 98);
      }
    } else if (c.type === 'inductor') {
      const v1 = finalNodeVoltage.get(`${c.id}::1`) ?? 0;
      const v2 = finalNodeVoltage.get(`${c.id}::2`) ?? 0;
      const indH = Math.max(1e-5, Number(c.properties.inductance_mh ?? 100) * 1e-3);
      const dcr = Math.max(0.2, Number(c.properties.dcr_ohm ?? 2));
      const matchedBranch = finalBranches.find((b) => b.compId === c.id && b.kind === 'inductor');
      const isAcReactance = matchedBranch !== undefined && matchedBranch.iNorton === undefined;
      if (isAcReactance) {
        const iNext = (v1 - v2) / matchedBranch.resistanceOhm;
        const xl = matchedBranch.reactanceOhm ?? Math.sqrt(Math.max(0, matchedBranch.resistanceOhm * matchedBranch.resistanceOhm - dcr * dcr));
        st.indCurrentA = iNext;
        st.reactanceOhm = Number(xl.toFixed(2));
        st.impedanceOhm = Number(matchedBranch.resistanceOhm.toFixed(2));
        st.freqHz = matchedBranch.freqHz;
        st.voltage = Number(Math.abs(v1 - v2).toFixed(3));
        st.currentA = Number(Math.abs(iNext).toFixed(4));
        st.energized = Math.abs(iNext) > 0.001;
        setEfficiencyPower(c, st, iNext * iNext * dcr, 96);
      } else {
        const rEq = dcr + indH / dtEff;
        const iPrev = st.indCurrentA ?? 0;
        const iNext = ((v1 - v2) + (indH / dtEff) * iPrev) / rEq;
        if (dt > 0) {
          st.indCurrentA = iNext;
        }
        st.reactanceOhm = undefined;
        st.impedanceOhm = Number(dcr.toFixed(2));
        st.freqHz = undefined;
        st.voltage = Number(Math.abs(v1 - v2).toFixed(3));
        st.currentA = Number(Math.abs(iNext).toFixed(4));
        st.energized = Math.abs(iNext) > 0.001;
        setEfficiencyPower(c, st, Math.abs((v1 - v2) * iNext), 96);
      }
    } else if (c.type === 'ideal_diode') {
      const vA = finalNodeVoltage.get(`${c.id}::A`) ?? 0;
      const vK = finalNodeVoltage.get(`${c.id}::K`) ?? 0;
      const cond = Boolean(diodeConducting.get(c.id));
      const iD = cond ? Math.max(0, (vA - vK) / 0.05) : 0;
      const maxI = Math.max(0.1, Number(c.properties.max_current_a ?? 20));
      st.voltage = Number((vA - vK).toFixed(3));
      st.currentA = Number(iD.toFixed(4));
      st.energized = cond && iD > 0.0005;
      st.actuated = cond;
      st.shortCircuit = iD > maxI;
      st.portVoltages = { A: vA, K: vK };
      setEfficiencyPower(c, st, cond ? Math.max(0, vA - vK) * iD : 0, effProp);
    } else if (c.type === 'diode' || c.type === 'schottky_diode') {
      const vA = finalNodeVoltage.get(`${c.id}::A`) ?? 0;
      const vK = finalNodeVoltage.get(`${c.id}::K`) ?? 0;
      const defaultVf = c.type === 'schottky_diode' ? 0.3 : 0.7;
      const vf = Math.max(0, Number(c.properties.vf ?? defaultVf));
      const rOn = vf === 0 ? 0.05 : 0.5;
      const cond = Boolean(diodeConducting.get(c.id)) && vA - vK >= (vf === 0 ? -1e-4 : vf - 0.02);
      const iD = cond ? Math.max(0, (vA - vK - vf) / rOn) : 0;
      const maxI = Math.max(0.1, Number(c.properties.max_current_a ?? 10));
      st.voltage = Number((vA - vK).toFixed(3));
      st.currentA = Number(iD.toFixed(4));
      st.energized = cond && iD > 0.0005;
      st.actuated = cond;
      st.shortCircuit = iD > maxI;
      st.portVoltages = { A: vA, K: vK };
      st.powerW = Number((vf * iD).toFixed(3));
    } else if (c.type === 'zener_diode') {
      const vA = finalNodeVoltage.get(`${c.id}::A`) ?? 0;
      const vK = finalNodeVoltage.get(`${c.id}::K`) ?? 0;
      const vf = Math.max(0.1, Number(c.properties.vf ?? 0.7));
      const vz = Math.max(1.0, Number(c.properties.vz ?? 5.1));
      const fwd = Boolean(diodeConducting.get(c.id)) && vA - vK >= vf - 0.02;
      const rev = !fwd && Boolean(zenerBreakdown.get(c.id)) && vK - vA >= vz - 0.02;
      const iD = fwd ? Math.max(0, (vA - vK - vf) / 0.5) : rev ? Math.max(0, (vK - vA - vz) / 0.5) : 0;
      const maxI = Math.max(0.1, Number(c.properties.max_current_a ?? 5));
      st.voltage = Number((vA - vK).toFixed(3));
      st.currentA = Number(iD.toFixed(4));
      st.energized = (fwd || rev) && iD > 0.0005;
      st.actuated = fwd || rev;
      st.shortCircuit = iD > maxI;
      st.portVoltages = { A: vA, K: vK };
      st.powerW = Number(((fwd ? vf : rev ? vz : 0) * iD).toFixed(3));
    } else if (c.type === 'bridge_rectifier') {
      const vP = finalNodeVoltage.get(`${c.id}::+`) ?? 0;
      const vM = finalNodeVoltage.get(`${c.id}::-`) ?? 0;
      const vAc1 = finalNodeVoltage.get(`${c.id}::AC1`) ?? 0;
      const vAc2 = finalNodeVoltage.get(`${c.id}::AC2`) ?? 0;
      const dcOutRoot = finalUf.find(`${c.id}::+`);
      const dcI = Math.max(0, netOutflowA.get(dcOutRoot) ?? 0);
      st.voltage = Number(Math.max(0, vP - vM).toFixed(2));
      st.currentA = Number(dcI.toFixed(3));
      st.energized = st.voltage >= 0.5;
      st.portVoltages = { AC1: vAc1, AC2: vAc2, '+': vP, '-': vM };
      setEfficiencyPower(c, st, Math.abs(vP - vM) * dcI, 94);
    } else if (c.type === 'transformer') {
      const txFreq = finalTxAcFreqMap.get(c.id) ?? 0;
      const isShort = shortDetectedOnSupply.has(c.id);
      const resolvedTx = applyEfficiencyMeta(c, st, 100, 0.5);
      const eta = resolvedTx.effectiveRatio;
      const vP1 = finalNodeVoltage.get(`${c.id}::P1`) ?? 0;
      const vP2 = finalNodeVoltage.get(`${c.id}::P2`) ?? 0;
      const vS1 = finalNodeVoltage.get(`${c.id}::S1`) ?? 0;
      const vS2 = finalNodeVoltage.get(`${c.id}::S2`) ?? 0;
      const vPri = Math.abs(vP1 - vP2);
      const vSec = txFreq > 0 && !isShort ? Math.abs(vS1 - vS2) : 0;
      const s1Root = finalUf.find(`${c.id}::S1`);
      const iSec = txFreq > 0 && !isShort ? Math.abs(netOutflowA.get(s1Root) ?? 0) : 0;
      const pOut = vSec * iSec;
      const pIn = pOut > 0 ? pOut / eta : 0;
      st.voltage = Number(vPri.toFixed(2));
      st.rmsVoltage = Number(vSec.toFixed(2));
      st.currentA = Number(iSec.toFixed(4));
      st.freqHz = txFreq > 0 ? txFreq : undefined;
      st.shortCircuit = isShort;
      st.energized = txFreq > 0 && !isShort && vPri > 0.1;
      st.portVoltages = { P1: vP1, P2: vP2, S1: vS1, S2: vS2 };
      st.outputPowerW = Number(pOut.toFixed(2));
      st.inputPowerW = Number(pIn.toFixed(2));
      st.lossW = Number(Math.max(0, pIn - pOut).toFixed(2));
      st.powerW = st.outputPowerW;
      if (st.energized && txFreq > 0) {
        const phaseRad = 2 * Math.PI * txFreq * simTimeSec;
        st.instantVoltage = Number((vSec * Math.SQRT2 * Math.sin(phaseRad)).toFixed(2));
      } else {
        st.instantVoltage = 0;
      }
    } else if (c.type === 'voltmeter') {
      const bothWired = wiredPorts.has(`${c.id}::+`) && wiredPorts.has(`${c.id}::-`);
      const vP = bothWired ? (finalNodeVoltage.get(`${c.id}::+`) ?? 0) : 0;
      const vM = bothWired ? (finalNodeVoltage.get(`${c.id}::-`) ?? 0) : 0;
      const vDiff = bothWired ? vP - vM : 0;
      st.voltage = Number(vDiff.toFixed(2));
      st.currentA = 0;
      st.measuredValue = st.voltage;
      st.measuredUnit = 'V';
      st.reading = st.voltage;
      st.energized = bothWired && Math.abs(vDiff) >= 0.05;
      st.portVoltages = { '+': vP, '-': vM };
    } else if (c.type === 'ammeter') {
      const bothWired = wiredPorts.has(`${c.id}::+`) && wiredPorts.has(`${c.id}::-`);
      const iLoop = bothWired ? (internalCurrentA.get(`meter::${c.id}`) ?? 0) : 0;
      const vLine = bothWired ? (finalNodeVoltage.get(`${c.id}::+`) ?? 0) : 0;
      st.voltage = Number(vLine.toFixed(2));
      st.currentA = Number(iLoop.toFixed(3));
      st.measuredValue = st.currentA;
      st.measuredUnit = 'A';
      st.reading = st.currentA;
      st.energized = bothWired && iLoop > 0.0005;
    } else if (c.type === 'multimeter') {
      const mmMode = String(c.properties.meter_mode ?? 'VOLTS').toUpperCase();
      const bothWired = wiredPorts.has(`${c.id}::+`) && wiredPorts.has(`${c.id}::-`);
      const vP = bothWired ? (finalNodeVoltage.get(`${c.id}::+`) ?? 0) : 0;
      const vM = bothWired ? (finalNodeVoltage.get(`${c.id}::-`) ?? 0) : 0;
      const vDiff = bothWired ? vP - vM : 0;
      if (mmMode === 'AMPS') {
        const iLoop = bothWired ? (internalCurrentA.get(`meter::${c.id}`) ?? 0) : 0;
        st.currentA = Number(iLoop.toFixed(3));
        st.voltage = Number(vP.toFixed(2));
        st.measuredValue = st.currentA;
        st.measuredUnit = 'A';
      } else if (mmMode === 'OHMS') {
        const iProbe = 0.001;
        const rEst = Math.abs(vDiff) / iProbe;
        st.measuredValue = bothWired && Math.abs(vDiff) < 99 ? Number(rEst.toFixed(1)) : 999999;
        st.measuredUnit = bothWired && Math.abs(vDiff) < 99 ? 'Ω' : 'OL';
        st.voltage = Number(vDiff.toFixed(2));
      } else if (mmMode === 'POWER') {
        const pRoot = finalUf.find(`${c.id}::+`);
        const pI = bothWired ? Math.abs(netOutflowA.get(pRoot) ?? 0) : 0;
        const pW = Math.abs(vDiff) * pI;
        st.measuredValue = Number(pW.toFixed(2));
        st.measuredUnit = 'W';
        st.voltage = Number(vDiff.toFixed(2));
        st.currentA = Number(pI.toFixed(3));
      } else {
        st.voltage = Number(vDiff.toFixed(2));
        st.measuredValue = st.voltage;
        st.measuredUnit = 'V';
      }
      st.reading = st.measuredValue;
      st.energized = bothWired && Math.abs(Number(st.measuredValue ?? 0)) > 0.001;
      st.portVoltages = { '+': vP, '-': vM };
    } else if (c.type === 'wattmeter') {
      const allWired =
        wiredPorts.has(`${c.id}::IN+`) &&
        wiredPorts.has(`${c.id}::OUT+`) &&
        wiredPorts.has(`${c.id}::GND`);
      const vIn = allWired ? (finalNodeVoltage.get(`${c.id}::IN+`) ?? 0) : 0;
      const vGnd = allWired ? (finalNodeVoltage.get(`${c.id}::GND`) ?? 0) : 0;
      const vDiff = allWired ? Math.abs(vIn - vGnd) : 0;
      const iPass = allWired ? (internalCurrentA.get(`meter::${c.id}`) ?? 0) : 0;
      const pActive = vDiff * iPass;
      st.voltage = Number(vDiff.toFixed(2));
      st.currentA = Number(iPass.toFixed(3));
      st.powerW = Number(pActive.toFixed(2));
      st.measuredValue = st.powerW;
      st.measuredUnit = 'W';
      st.reading = st.powerW;
      st.energized = allWired && pActive > 0.01;
    } else if (c.type === 'circuit_breaker') {
      const v1 = finalNodeVoltage.get(`${c.id}::1`) ?? 0;
      const v2 = finalNodeVoltage.get(`${c.id}::2`) ?? 0;
      const closed = c.properties.actuated !== false && !st.tripped;
      const iFlow = closed ? internalCurrentA.get(`breaker::${c.id}`) ?? 0 : 0;
      const rating = Math.max(0.1, Number(c.properties.rating_a ?? 6));
      if (closed && iFlow > rating) {
        st.tripped = true;
      }
      st.voltage = Number(Math.max(v1, v2).toFixed(2));
      st.currentA = Number(iFlow.toFixed(3));
      st.actuated = closed && !st.tripped;
      st.energized = st.actuated && st.voltage >= 3.0;
      setEfficiencyPower(c, st, st.voltage * iFlow, 99);
    } else if (c.type === 'vfd_drive') {
      const pvRes = pvInverterMap.get(c.id);
      if (pvRes) {
        const m = pvRes.metrics;
        const resolvedVfd = applyEfficiencyMeta(c, st, Number(c.properties.efficiency ?? 96), 0.7);
        const eta = resolvedVfd.effectiveRatio;
        const inW = m.pLoadW > 0 ? m.pLoadW / eta : 0;
        st.pvInverterMetrics = m;
        st.voltage = m.vOutRms;
        st.currentA = m.iLoadRms;
        st.rmsVoltage = m.vOutRms;
        st.instantVoltage = Number(pvRes.sampleAtTime(simTimeSec).vOut.toFixed(2));
        st.freqHz = m.f1Hz;
        st.energized = m.vdc > 12;
        st.outputPowerW = m.pLoadW;
        st.inputPowerW = Number(inW.toFixed(2));
        st.lossW = Number(Math.max(0, inW - m.pLoadW).toFixed(2));
        st.powerW = m.pLoadW;
      } else {
        const info = acInfoMap.get(c.id);
        const uRoot = finalUf.find(`${c.id}::U`);
        const outI = Math.max(0, netOutflowA.get(uRoot) ?? 0);
        const outV = info?.rmsV ?? 0;
        const outW = outV * outI;
        const resolvedVfd = applyEfficiencyMeta(c, st, 96, 0.5);
        const eta = resolvedVfd.effectiveRatio;
        const inW = outW > 0 ? outW / eta : 0;
        st.pvInverterMetrics = undefined;
        st.voltage = Number(outV.toFixed(1));
        st.currentA = Number(outI.toFixed(3));
        st.rmsVoltage = info?.rmsV ?? 0;
        st.instantVoltage = info?.instantV ?? 0;
        st.freqHz = info?.freqHz ?? Number(c.properties.freq_hz ?? 50);
        st.energized = outV > 1;
        st.outputPowerW = Number(outW.toFixed(2));
        st.inputPowerW = Number(inW.toFixed(2));
        st.lossW = Number(Math.max(0, inW - outW).toFixed(2));
        st.powerW = st.outputPowerW;
      }
    } else if (c.type === 'buck_converter') {
      const vIn = (finalNodeVoltage.get(`${c.id}::IN+`) ?? 0) - (finalNodeVoltage.get(`${c.id}::GND`) ?? 0);
      const vOut = (finalNodeVoltage.get(`${c.id}::OUT+`) ?? 0) - (finalNodeVoltage.get(`${c.id}::GND`) ?? 0);
      const outRoot = finalUf.find(`${c.id}::OUT+`);
      const outI = Math.max(0, netOutflowA.get(outRoot) ?? 0);
      const outW = Math.max(0, vOut) * outI;
      const resolvedBuck = applyEfficiencyMeta(c, st, 92, 0.5);
      const eta = resolvedBuck.effectiveRatio;
      const inW = outW > 0 ? outW / eta : 0;
      st.voltage = Number(Math.max(0, vOut).toFixed(2));
      st.currentA = Number(outI.toFixed(3));
      st.energized = vIn >= 3.0 && vOut > 0.5;
      st.outputPowerW = Number(outW.toFixed(2));
      st.inputPowerW = Number(inW.toFixed(2));
      st.lossW = Number(Math.max(0, inW - outW).toFixed(2));
      st.powerW = st.outputPowerW;
    } else if (c.type === 'ssr_module') {
      const on = Boolean(ssrActive.get(c.id));
      const vInP = finalNodeVoltage.get(`${c.id}::IN+`) ?? 0;
      const vInM = finalNodeVoltage.get(`${c.id}::IN-`) ?? 0;
      const vCtrl = Math.max(0, vInP - vInM);
      const iLoad = on ? internalCurrentA.get(`ssr::${c.id}`) ?? 0 : 0;
      const vL1 = finalNodeVoltage.get(`${c.id}::L1`) ?? 0;
      const vT1 = finalNodeVoltage.get(`${c.id}::T1`) ?? 0;
      const vLoad = on ? Math.max(Math.abs(vL1), Math.abs(vT1)) : 0;
      const maxLoadA = Math.max(1, Number(c.properties.max_load_a ?? 25));
      st.voltage = Number(vCtrl.toFixed(2));
      st.rmsVoltage = Number(vLoad.toFixed(2));
      st.currentA = Number(iLoad.toFixed(3));
      st.energized = on;
      st.actuated = on;
      st.shortCircuit = iLoad > maxLoadA;
      st.portVoltages = { 'IN+': vInP, 'IN-': vInM, L1: vL1, T1: vT1 };
      setEfficiencyPower(c, st, vLoad * iLoad, 98);
    } else if (c.type === 'lighting_controller') {
      const on = Boolean(lightingActive.get(c.id));
      const vVcc = finalNodeVoltage.get(`${c.id}::VCC`) ?? 0;
      const vGnd = wiredPorts.has(`${c.id}::GND`) ? finalNodeVoltage.get(`${c.id}::GND`) ?? 0 : 0;
      const vCtrl = finalNodeVoltage.get(`${c.id}::CTRL`) ?? 0;
      const vCom = finalNodeVoltage.get(`${c.id}::COM`) ?? 0;
      const vOut = finalNodeVoltage.get(`${c.id}::OUT`) ?? 0;
      const brightness = Math.max(0, Math.min(100, Number(c.properties.brightness_pct ?? 100)));
      const ctrlHigh = wiredPorts.has(`${c.id}::CTRL`) && vCtrl - vGnd >= 2.0;
      let iLoad = 0;
      if (on) {
        if (wiredPorts.has(`${c.id}::COM`)) {
          if (brightness >= 99) {
            iLoad = internalCurrentA.get(`lighting::${c.id}`) ?? 0;
          } else {
            const rDim = Math.max(0.15, ((100 - brightness) / Math.max(5, brightness)) * 48);
            iLoad = Math.abs(vCom - vOut) / rDim;
          }
        } else if (wiredPorts.has(`${c.id}::OUT`)) {
          iLoad = Math.max(0, netOutflowA.get(finalUf.find(`${c.id}::OUT`)) ?? 0);
        }
      }
      const vLoad = on ? Math.max(0, Math.abs(vOut - vGnd), Math.abs(vCom - vGnd)) : 0;
      st.voltage = Number(vLoad.toFixed(2));
      st.currentA = Number(iLoad.toFixed(3));
      st.energized = on;
      st.actuated = on;
      st.logicOut = ctrlHigh;
      st.ledBrightnessPct = on ? brightness : 0;
      st.portVoltages = {
        VCC: Number(vVcc.toFixed(2)),
        GND: Number(vGnd.toFixed(2)),
        CTRL: Number(vCtrl.toFixed(2)),
        COM: Number(vCom.toFixed(2)),
        OUT: Number(vOut.toFixed(2)),
      };
      setEfficiencyPower(c, st, vLoad * iLoad, 97);
    } else if (
      c.type === 'switch_toggle' ||
      c.type === 'switch_push' ||
      c.type === 'switch_push_nc' ||
      c.type === 'estop_nc'
    ) {
      const v1 = finalNodeVoltage.get(`${c.id}::1`) ?? 0;
      const v2 = finalNodeVoltage.get(`${c.id}::2`) ?? 0;
      st.voltage = Number(Math.max(v1, v2).toFixed(2));
      st.energized = st.voltage >= 3.0;
    } else if (c.type === 'spdt_switch') {
      const vCom = finalNodeVoltage.get(`${c.id}::COM`) ?? 0;
      st.voltage = Number(vCom.toFixed(2));
      st.actuated = Boolean(c.properties.actuated);
      st.energized = vCom >= 2.0;
    } else if (c.type === 'dip_switch_4') {
      st.energized = [1, 2, 3, 4].some((idx) => Boolean(c.properties[`sw${idx}`]));
    } else if (c.type === 'thermistor_ntc' || c.type === 'photoresistor_ldr') {
      const v1 = finalNodeVoltage.get(`${c.id}::1`) ?? 0;
      const v2 = finalNodeVoltage.get(`${c.id}::2`) ?? 0;
      const vDrop = Math.abs(v1 - v2);
      const rVal =
        c.type === 'thermistor_ntc'
          ? Math.max(10, Math.min(1e6, Number(c.properties.r25_ohm ?? 10000) * Math.exp(Number(c.properties.beta ?? 3950) * (1 / Math.max(173, Number(c.properties.temp_c ?? 25) + 273.15) - 1 / 298.15))))
          : Math.max(100, Math.min(1e6, 750000 / Math.max(1, Number(c.properties.light_lux ?? 300))));
      const iA = vDrop / rVal;
      st.voltage = Number(vDrop.toFixed(3));
      st.currentA = Number(iA.toFixed(4));
      st.impedanceOhm = Number(rVal.toFixed(1));
      st.energized = iA > 0.0001;
    } else if (c.type === 'limit_switch_no' || c.type === 'limit_switch_nc') {
      const triggered = Boolean(triggeredLimitIds?.has(c.id));
      const closed = c.type === 'limit_switch_no' ? triggered : !triggered;
      const v1 = finalNodeVoltage.get(`${c.id}::1`) ?? 0;
      const v2 = finalNodeVoltage.get(`${c.id}::2`) ?? 0;
      st.actuated = closed;
      st.open = triggered;
      st.voltage = Number(Math.max(v1, v2).toFixed(2));
      st.energized = closed && st.voltage >= 3.0;
    } else if (INDUSTRIAL_SENSOR_TYPES.has(c.type)) {
      const ev = sensorEvalMap.get(c.id);
      const vPlus = finalNodeVoltage.get(`${c.id}::+`) ?? 0;
      const vMinus = finalNodeVoltage.get(`${c.id}::-`) ?? 0;
      const vOut = finalNodeVoltage.get(`${c.id}::OUT`) ?? 0;
      const vSupply = Math.max(0, vPlus - vMinus);
      const powered = Boolean(sensorPoweredMap.get(c.id));
      const outputActive = Boolean(ev?.outputActive);
      const switchingOn = powered && outputActive;
      const outWireI = Math.abs(netOutflowA.get(finalUf.find(`${c.id}::OUT`)) ?? 0);
      st.voltage = Number(vSupply.toFixed(2));
      st.currentA = Number((switchingOn ? outWireI : 0).toFixed(3));
      st.open = Boolean(ev?.detected);
      st.actuated = switchingOn;
      st.energized = switchingOn;
      st.logicOut = switchingOn;
      st.reading =
        c.type === 'ldr_sensor'
          ? Number(c.properties.light_lux ?? 150)
          : c.type === 'temp_sensor' ||
              c.type === 'ds18b20_sensor' ||
              c.type === 'thermocouple_k' ||
              c.type === 'pt100_sensor'
            ? Number(c.properties.ambient_temp_c ?? 25)
            : c.type === 'dht11_sensor' || c.type === 'dht22_sensor'
              ? Number(c.properties.humidity_pct ?? 50)
              : c.type === 'bme280_sensor'
                ? Number(c.properties.pressure_hpa ?? 1013)
                : c.type === 'mq2_gas_sensor' || c.type === 'mq135_air_sensor'
                  ? Number(c.properties.gas_ppm ?? 200)
                  : c.type === 'water_flow_sensor' || c.type === 'pneu_flow_sensor'
                    ? Number(c.properties.flow_lpm ?? 0)
                    : c.type === 'acs712_current'
                      ? Number(c.properties.current_a ?? 0)
                      : c.type === 'hx711_loadcell'
                        ? Number(c.properties.load_kg ?? 0)
                        : ev?.targetDistanceMm ?? 0;
      st.portVoltages = { '+': vPlus, '-': vMinus, OUT: vOut };
      applyEfficiencyMeta(c, st, 94, 0.25);
    } else if (c.type === 'rotary_encoder') {
      const vP = finalNodeVoltage.get(`${c.id}::+`) ?? 0;
      const vM = finalNodeVoltage.get(`${c.id}::-`) ?? 0;
      const deg = Number(c.properties.position_deg ?? 0) + (c.properties.auto_spin ? simTimeSec * 90 : 0);
      st.voltage = Number(Math.max(0, vP - vM).toFixed(2));
      st.angle = ((deg % 360) + 360) % 360;
      st.energized = st.voltage >= 3.0;
      st.portVoltages = {
        '+': vP,
        '-': vM,
        CLK: finalNodeVoltage.get(`${c.id}::CLK`) ?? 0,
        DT: finalNodeVoltage.get(`${c.id}::DT`) ?? 0,
        SW: finalNodeVoltage.get(`${c.id}::SW`) ?? 0,
      };
    } else if (c.type === 'joystick_2axis') {
      const vP = finalNodeVoltage.get(`${c.id}::VCC`) ?? 0;
      const vM = finalNodeVoltage.get(`${c.id}::GND`) ?? 0;
      st.voltage = Number(Math.max(0, vP - vM).toFixed(2));
      st.energized = st.voltage >= 3.0;
      st.actuated = Boolean(c.properties.actuated);
      st.portVoltages = {
        VCC: vP,
        GND: vM,
        VRX: finalNodeVoltage.get(`${c.id}::VRX`) ?? 0,
        VRY: finalNodeVoltage.get(`${c.id}::VRY`) ?? 0,
        SW: finalNodeVoltage.get(`${c.id}::SW`) ?? 0,
      };
    } else if (c.type === 'relay_contact_no' || c.type === 'relay_contact_nc') {
      const tag = normalizeTag(c.properties.tag, 'K1');
      const coilOn = energizedRelayTags.has(tag);
      const closed = c.type === 'relay_contact_no' ? coilOn : !coilOn;
      const v1 = finalNodeVoltage.get(`${c.id}::1`) ?? 0;
      const v2 = finalNodeVoltage.get(`${c.id}::2`) ?? 0;
      st.actuated = closed;
      st.voltage = Number(Math.max(v1, v2).toFixed(2));
      st.energized = closed && st.voltage >= 3.0;
    } else if (c.type === 'relay_module') {
      const modState = relayModuleActive.get(c.id) ?? { ch1: false, ch2: false };
      const vIn1 = finalNodeVoltage.get(`${c.id}::IN1`) ?? 0;
      const vIn2 = finalNodeVoltage.get(`${c.id}::IN2`) ?? 0;
      const vGnd = finalNodeVoltage.get(`${c.id}::GND`) ?? 0;
      const optoR = Math.max(80, Number(c.properties.resistance ?? 240));
      const i1 = wiredPorts.has(`${c.id}::IN1`) ? Math.abs(vIn1 - vGnd) / optoR : 0;
      const i2 = wiredPorts.has(`${c.id}::IN2`) ? Math.abs(vIn2 - vGnd) / optoR : 0;
      st.plcOutputs = { K1: modState.ch1, K2: modState.ch2 };
      st.actuated = modState.ch1 || modState.ch2;
      st.energized = modState.ch1 || modState.ch2;
      st.voltage = Number(Math.max(vIn1 - vGnd, vIn2 - vGnd).toFixed(2));
      st.currentA = Number((i1 + i2).toFixed(3));
      st.portVoltages = {
        VCC: finalNodeVoltage.get(`${c.id}::VCC`) ?? 0,
        GND: vGnd,
        IN1: vIn1,
        IN2: vIn2,
        COM1: finalNodeVoltage.get(`${c.id}::COM1`) ?? 0,
        NO1: finalNodeVoltage.get(`${c.id}::NO1`) ?? 0,
        COM2: finalNodeVoltage.get(`${c.id}::COM2`) ?? 0,
        NO2: finalNodeVoltage.get(`${c.id}::NO2`) ?? 0,
      };
      setEfficiencyPower(c, st, st.voltage * st.currentA, 92);
    } else if (MCU_TYPES.has(c.type)) {
      const spec = getMcuBoardSpec(c.type);
      if (spec) {
        const vGnd = finalNodeVoltage.get(`${c.id}::GND`) ?? 0;
        const pv: Record<string, number> = {};
        for (const p of spec.pins) {
          pv[p.label] = Number(((finalNodeVoltage.get(`${c.id}::${p.label}`) ?? 0) - vGnd).toFixed(2));
        }
        st.portVoltages = pv;
        let outCurrent = 0;
        for (const pin of spec.gpioPins) {
          if (st.plcOutputs?.[pin] || (st.mcuAnalogOutputs?.[pin] ?? 0) > 0.05) {
            outCurrent += Math.max(0, netOutflowA.get(finalUf.find(`${c.id}::${pin}`)) ?? 0);
          }
        }
        st.currentA = Number(outCurrent.toFixed(3));
        const resolvedMcu = applyEfficiencyMeta(c, st, 90, 0.35);
        const coreW = st.energized ? 0.25 : 0;
        const pOut = coreW + Math.max(0, st.voltage ?? spec.logicVoltage) * outCurrent;
        const pIn = pOut > 0 ? pOut / resolvedMcu.effectiveRatio : 0;
        st.outputPowerW = Number(pOut.toFixed(2));
        st.inputPowerW = Number(pIn.toFixed(2));
        st.lossW = Number(Math.max(0, pIn - pOut).toFixed(2));
        st.powerW = st.outputPowerW;
      }
    } else if (c.type === 'logic_state') {
      const on = Boolean(c.properties.actuated);
      const vOut = finalNodeVoltage.get(`${c.id}::OUT`) ?? 0;
      const outI = Math.max(0, netOutflowA.get(finalUf.find(`${c.id}::OUT`)) ?? 0);
      st.actuated = on;
      st.logicOut = on;
      st.energized = on;
      st.voltage = Number(vOut.toFixed(2));
      st.currentA = Number(outI.toFixed(4));
      st.powerW = Number((vOut * outI).toFixed(3));
    } else if (c.type === 'logic_probe') {
      const wired = wiredPorts.has(`${c.id}::IN`);
      const inRoot = finalUf.find(`${c.id}::IN`);
      const vIn = finalNodeVoltage.get(`${c.id}::IN`) ?? 0;
      const thresh = Number(c.properties.threshold_v ?? 2.0);
      const lowMax = Number(c.properties.low_max_v ?? 0.8);
      const hasPotentialRef = wired && (finalDrivenRoots.has(inRoot) || finalBranchRoots.has(inRoot));
      const isHi = hasPotentialRef && vIn >= thresh;
      const isLo = hasPotentialRef && vIn <= lowMax;
      const isFloating = !hasPotentialRef || (!isHi && !isLo);
      st.open = isFloating;
      st.logicOut = isHi;
      st.energized = isHi;
      st.actuated = isHi;
      st.voltage = Number(vIn.toFixed(2));
      st.measuredValue = isFloating ? -1 : isHi ? 1 : 0;
      st.measuredUnit = isFloating ? '?' : isHi ? 'HIGH' : 'LOW';
    } else if (c.type === 'clock_generator') {
      const running = c.properties.running !== false;
      const freqHz = Math.max(0.1, Math.min(100, Number(c.properties.freq_hz ?? 2)));
      const duty = Math.max(5, Math.min(95, Number(c.properties.duty_pct ?? 50))) / 100;
      const phase = ((simTimeSec * freqHz) % 1 + 1) % 1;
      const high = running && phase < duty;
      const vOut = finalNodeVoltage.get(`${c.id}::CLK`) ?? 0;
      const outI = Math.max(0, netOutflowA.get(finalUf.find(`${c.id}::CLK`)) ?? 0);
      st.energized = running;
      st.logicOut = high;
      st.actuated = high;
      st.freqHz = freqHz;
      st.voltage = Number(vOut.toFixed(2));
      st.currentA = Number(outI.toFixed(4));
    } else if (c.type === 'npn_transistor') {
      const vB = finalNodeVoltage.get(`${c.id}::B`) ?? 0;
      const vC = finalNodeVoltage.get(`${c.id}::C`) ?? 0;
      const vE = finalNodeVoltage.get(`${c.id}::E`) ?? 0;
      const vbeOn = Math.max(0.2, Number(c.properties.vbe_on ?? 0.7));
      const rBe = Math.max(50, Number(c.properties.r_be ?? 1000));
      const rOn = Math.max(0.1, Number(c.properties.r_on ?? 1.5));
      const cond = Boolean(npnConducting.get(c.id)) && fault !== 'open_circuit';
      const iB = cond && fault !== 'short_circuit' ? Math.max(0, (vB - vE - vbeOn) / rBe) : 0;
      const iC =
        fault === 'short_circuit'
          ? Math.abs(vC - vE) / 0.05
          : cond
            ? (vC - vE) / rOn
            : 0;
      const maxI = Math.max(0.1, Number(c.properties.max_current_a ?? 2));
      st.actuated = cond;
      st.energized = cond && (Math.abs(iC) > 0.0005 || iB > 0.0002);
      st.voltage = Number((vC - vE).toFixed(2));
      st.currentA = Number(Math.abs(iC).toFixed(4));
      st.shortCircuit = fault === 'short_circuit' || Math.abs(iC) > maxI;
      st.portVoltages = { B: vB, C: vC, E: vE };
      setEfficiencyPower(c, st, Math.abs((vC - vE) * iC), 94);
    } else if (c.type === 'pnp_transistor') {
      const vE = finalNodeVoltage.get(`${c.id}::E`) ?? 0;
      const vB = finalNodeVoltage.get(`${c.id}::B`) ?? 0;
      const vC = finalNodeVoltage.get(`${c.id}::C`) ?? 0;
      const vebOn = Math.max(0.2, Number(c.properties.veb_on ?? 0.7));
      const rOn = Math.max(0.1, Number(c.properties.r_on ?? 1.5));
      const cond = fault !== 'open_circuit' && (fault === 'short_circuit' || vE - vB >= vebOn - 0.05);
      const iC = cond ? (vE - vC) / rOn : 0;
      st.actuated = cond;
      st.energized = cond && Math.abs(iC) > 0.0005;
      st.voltage = Number((vE - vC).toFixed(2));
      st.currentA = Number(Math.abs(iC).toFixed(4));
      st.portVoltages = { B: vB, E: vE, C: vC };
    } else if (c.type === 'nmos_fet') {
      const vG = finalNodeVoltage.get(`${c.id}::G`) ?? 0;
      const vD = finalNodeVoltage.get(`${c.id}::D`) ?? 0;
      const vS = finalNodeVoltage.get(`${c.id}::S`) ?? 0;
      const rDsOn = Math.max(0.05, Number(c.properties.r_ds_on ?? 0.2));
      const cond = Boolean(mosfetConducting.get(c.id)) && fault !== 'open_circuit';
      const iD =
        fault === 'short_circuit'
          ? Math.abs(vD - vS) / 0.05
          : cond
            ? (vD - vS) / rDsOn
            : 0;
      const maxI = Math.max(0.1, Number(c.properties.max_current_a ?? 10));
      st.actuated = cond;
      st.energized = cond && Math.abs(iD) > 0.0005;
      st.voltage = Number((vD - vS).toFixed(2));
      st.currentA = Number(Math.abs(iD).toFixed(4));
      st.shortCircuit = fault === 'short_circuit' || Math.abs(iD) > maxI;
      st.portVoltages = { G: vG, D: vD, S: vS };
      setEfficiencyPower(c, st, Math.abs((vD - vS) * iD), 97);
    } else if (c.type === 'pmos_fet') {
      const vS = finalNodeVoltage.get(`${c.id}::S`) ?? 0;
      const vG = finalNodeVoltage.get(`${c.id}::G`) ?? 0;
      const vD = finalNodeVoltage.get(`${c.id}::D`) ?? 0;
      const vTh = Math.max(0.5, Number(c.properties.v_th ?? 2.0));
      const rDsOn = Math.max(0.05, Number(c.properties.r_ds_on ?? 0.25));
      const cond = fault !== 'open_circuit' && (fault === 'short_circuit' || vS - vG >= vTh - 0.05);
      const iD = cond ? (vS - vD) / rDsOn : 0;
      st.actuated = cond;
      st.energized = cond && Math.abs(iD) > 0.0005;
      st.voltage = Number((vS - vD).toFixed(2));
      st.currentA = Number(Math.abs(iD).toFixed(4));
      st.portVoltages = { G: vG, S: vS, D: vD };
    } else if (c.type === 'optocoupler') {
      const vA = finalNodeVoltage.get(`${c.id}::A`) ?? 0;
      const vK = finalNodeVoltage.get(`${c.id}::K`) ?? 0;
      const vC = finalNodeVoltage.get(`${c.id}::C`) ?? 0;
      const vE = finalNodeVoltage.get(`${c.id}::E`) ?? 0;
      const vf = Math.max(0.4, Number(c.properties.vf ?? 1.2));
      const rLed = Math.max(10, Number(c.properties.r_led ?? 100));
      const rOn = Math.max(0.1, Number(c.properties.r_on ?? 2.0));
      const ledOn = Boolean(optoConducting.get(c.id)) && fault !== 'open_circuit';
      const iLed = ledOn ? Math.max(0, (vA - vK - vf) / rLed) : 0;
      const iOut =
        fault === 'short_circuit'
          ? Math.abs(vC - vE) / 0.05
          : ledOn
            ? (vC - vE) / rOn
            : 0;
      st.actuated = ledOn;
      st.energized = ledOn;
      st.voltage = Number((vA - vK).toFixed(2));
      st.currentA = Number(Math.abs(iOut).toFixed(4));
      st.shortCircuit = fault === 'short_circuit';
      st.portVoltages = { A: vA, K: vK, C: vC, E: vE };
      setEfficiencyPower(c, st, Math.max(0, (vA - vK) * iLed) + Math.abs((vC - vE) * iOut), 92);
    } else if (c.type === 'dc_motor' || c.type === 'vibration_motor' || c.type === 'speaker_8ohm') {
      const vP = finalNodeVoltage.get(`${c.id}::+`) ?? 0;
      const vM = finalNodeVoltage.get(`${c.id}::-`) ?? 0;
      const vDiff = vP - vM;
      const rOhm =
        fault === 'open_circuit'
          ? 1e8
          : fault === 'short_circuit'
            ? 0.05
            : Math.max(0.5, Number(c.properties.resistance ?? (c.type === 'speaker_8ohm' ? 8 : c.type === 'vibration_motor' ? 30 : 12)));
      const currentA = fault === 'open_circuit' ? 0 : vDiff / rOhm;
      const ratedV = Math.max(1, Number(c.properties.rated_v ?? (c.type === 'vibration_motor' ? 3.3 : 12)));
      const maxRpm = Math.max(100, Number(c.properties.max_rpm ?? (c.type === 'vibration_motor' ? 9000 : 3000)));
      const resolvedMotor = applyEfficiencyMeta(c, st, 86, 0.5);
      const rpm = fault === 'none' && c.type !== 'speaker_8ohm' ? (vDiff / ratedV) * maxRpm * resolvedMotor.effectiveRatio : 0;
      if (dt > 0 && c.type !== 'speaker_8ohm') {
        st.angle = (((st.angle ?? 0) + rpm * 6 * dt) % 360 + 360) % 360;
      }
      st.speed = Number(rpm.toFixed(1));
      st.voltage = Number(vDiff.toFixed(2));
      st.currentA = Number(Math.abs(currentA).toFixed(3));
      st.energized = fault === 'none' && Math.abs(vDiff) >= 0.5 && Math.abs(currentA) > 0.005;
      if (c.type === 'speaker_8ohm') {
        const defaultSpkHz = Math.max(40, Number(c.properties.tone_hz ?? c.properties.freq_hz ?? 440));
        st.freqHz = st.energized ? resolveSounderFreqHz(c, '+', '-', defaultSpkHz) : undefined;
        const audioSrc = st.energized ? resolveSounderAudioSource(c, '+', '-') : { audioMode: 'tone' as const };
        st.audioMode = audioSrc.audioMode;
        st.audioSourceCompId = audioSrc.audioSourceCompId;
        st.audioTrackName = audioSrc.audioTrackName;
      }
      st.shortCircuit = fault === 'short_circuit';
      setEfficiencyPower(c, st, Math.abs(vDiff * currentA), 86);
    } else if (c.type === 'speaker_output') {
      const vInP = finalNodeVoltage.get(`${c.id}::IN+`) ?? 0;
      const vInM = finalNodeVoltage.get(`${c.id}::IN-`) ?? 0;
      const vBus = finalNodeVoltage.get(`${c.id}::BUS`) ?? 0;
      const vDiff = Math.abs(vInP - vInM) >= 0.25 ? vInP - vInM : vBus - vInM;
      const rOhm =
        fault === 'open_circuit'
          ? 1e8
          : fault === 'short_circuit'
            ? 0.05
            : Math.max(0.5, Number(c.properties.resistance ?? 8));
      const currentA = fault === 'open_circuit' ? 0 : (vInP - vInM) / rOhm;
      const spkStream = audioStreamBus.getSpeakerStream(c.id);
      const busActive = Boolean(spkStream?.active) || Math.abs(vBus - vInM) >= 0.4;
      st.voltage = Number(vDiff.toFixed(2));
      st.currentA = Number(Math.abs(currentA).toFixed(3));
      st.energized =
        fault === 'none' &&
        ((Math.abs(vInP - vInM) >= 0.4 && Math.abs(currentA) > 0.005) || busActive);
      const defaultSpkHz = Math.max(40, Number(c.properties.tone_hz ?? 440));
      st.freqHz = st.energized ? resolveSounderFreqHz(c, 'IN+', 'IN-', defaultSpkHz) : undefined;
      const audioSrc = st.energized
        ? resolveSounderAudioSource(c, 'IN+', 'IN-')
        : { audioMode: 'tone' as const };
      st.audioMode = audioSrc.audioMode;
      st.audioSourceCompId = audioSrc.audioSourceCompId ?? spkStream?.passthroughMicCompId ?? spkStream?.sourceCompId;
      st.audioTrackName = audioSrc.audioTrackName;
      st.portVoltages = {
        'IN+': Number(vInP.toFixed(2)),
        'IN-': Number(vInM.toFixed(2)),
        BUS: Number(vBus.toFixed(2)),
      };
      st.shortCircuit = fault === 'short_circuit';
      setEfficiencyPower(c, st, Math.abs(vDiff * currentA), 86);
    } else if (c.type === 'microphone_input') {
      const vVcc = finalNodeVoltage.get(`${c.id}::VCC`) ?? 0;
      const vGnd = finalNodeVoltage.get(`${c.id}::GND`) ?? 0;
      const vOut = finalNodeVoltage.get(`${c.id}::OUT`) ?? 0;
      const vBus = finalNodeVoltage.get(`${c.id}::BUS`) ?? 0;
      const micStream = audioStreamBus.getMicStream(c.id);
      const micLive = Boolean(c.properties.mic_live) || Boolean(micStream?.active);
      const powered = vVcc - vGnd >= 2.5 || c.properties.auto_power !== false || micLive;
      const dbVal = micStream?.active ? micStream.levelDb : Number(c.properties.sound_db ?? 40);
      st.energized = powered;
      st.voltage = Number((vOut - vGnd).toFixed(2));
      st.analogValue = Math.round(dbVal);
      st.audioMode = micLive ? 'mic' : undefined;
      st.logicOut = micLive || dbVal >= 65;
      st.portVoltages = {
        VCC: Number(vVcc.toFixed(2)),
        GND: Number(vGnd.toFixed(2)),
        OUT: Number(vOut.toFixed(2)),
        BUS: Number(vBus.toFixed(2)),
      };
    } else if (SERVO_TYPES.has(c.type) || c.type === 'bldc_motor') {
      const vVcc = finalNodeVoltage.get(`${c.id}::VCC`) ?? 0;
      const vGnd = wiredPorts.has(`${c.id}::GND`) ? finalNodeVoltage.get(`${c.id}::GND`) ?? 0 : 0;
      const vPwm = finalNodeVoltage.get(`${c.id}::PWM`) ?? 0;
      const powered = wiredPorts.has(`${c.id}::VCC`)
        ? vVcc - vGnd >= 3.0
        : c.properties.auto_power !== false;
      const minAngle = Number(c.properties.min_angle ?? 0);
      const maxAngle = Number(c.properties.max_angle ?? 180);
      const pwmWired = wiredPorts.has(`${c.id}::PWM`);
      const pwmRoot = finalUf.find(`${c.id}::PWM`);
      let exactMcuDeg: number | null = null;
      let refLogicV = Math.max(1, Number(c.properties.logic_v ?? 5));
      for (const mcu of elecComps) {
        if (!MCU_TYPES.has(mcu.type)) continue;
        const spec = getMcuBoardSpec(mcu.type);
        if (!spec) continue;
        for (const pin of spec.gpioPins) {
          if (finalUf.find(`${mcu.id}::${pin}`) === pwmRoot) {
            refLogicV = spec.logicVoltage;
            const rawDeg = states[mcu.id]?.mcuMemory?.vars?.[`__servoPinDeg_${pin}`];
            if (typeof rawDeg === 'number' && Number.isFinite(rawDeg)) {
              exactMcuDeg = rawDeg;
            }
          }
        }
      }
      const sigV = Math.max(0, vPwm - vGnd);
      if (c.type === 'servo_360_continuous') {
        const throttle = powered && pwmWired ? ((exactMcuDeg !== null ? exactMcuDeg / 180 : Math.min(1, sigV / refLogicV)) - 0.5) * 2 : 0;
        const rpm = Math.abs(throttle) > 0.08 ? throttle * 120 : 0;
        if (dt > 0) st.angle = (((st.angle ?? 0) + rpm * 6 * dt) % 360 + 360) % 360;
        st.speed = Number(rpm.toFixed(1));
        st.energized = powered && pwmWired && Math.abs(rpm) > 1;
        st.measuredValue = st.speed;
        st.measuredUnit = 'RPM';
      } else if (c.type === 'bldc_motor') {
        const throttle = powered && pwmWired ? Math.min(1, sigV / refLogicV) : 0;
        const rpm = throttle * Number(c.properties.max_rpm ?? 12000);
        if (dt > 0) st.angle = (((st.angle ?? 0) + rpm * 6 * dt) % 360 + 360) % 360;
        st.speed = Number(rpm.toFixed(1));
        st.energized = powered && pwmWired && rpm > 50;
        st.measuredValue = st.speed;
        st.measuredUnit = 'RPM';
      } else {
        const targetAngle =
          !powered || !pwmWired
            ? st.angle ?? 90
            : exactMcuDeg !== null
              ? Math.max(minAngle, Math.min(maxAngle, exactMcuDeg))
              : Math.max(
                  minAngle,
                  Math.min(maxAngle, minAngle + (Math.min(refLogicV, sigV) / refLogicV) * (maxAngle - minAngle))
                );
        st.angle = Number(targetAngle.toFixed(1));
        st.energized = powered && pwmWired;
        st.measuredValue = st.angle;
        st.measuredUnit = '°';
      }
      st.voltage = Number(sigV.toFixed(2));
      st.portVoltages = { VCC: vVcc, GND: vGnd, PWM: vPwm };
    } else if (c.type === 'stepper_nema17' || c.type === 'stepper_28byj') {
      const pA =
        c.type === 'stepper_nema17'
          ? (finalNodeVoltage.get(`${c.id}::A+`) ?? 0) - (finalNodeVoltage.get(`${c.id}::A-`) ?? 0)
          : (finalNodeVoltage.get(`${c.id}::IN1`) ?? 0) - (finalNodeVoltage.get(`${c.id}::GND`) ?? 0);
      const pB =
        c.type === 'stepper_nema17'
          ? (finalNodeVoltage.get(`${c.id}::B+`) ?? 0) - (finalNodeVoltage.get(`${c.id}::B-`) ?? 0)
          : (finalNodeVoltage.get(`${c.id}::IN2`) ?? 0) - (finalNodeVoltage.get(`${c.id}::GND`) ?? 0);
      const active = Math.abs(pA) >= 2.0 || Math.abs(pB) >= 2.0;
      if (active && dt > 0) {
        st.angle = (((st.angle ?? 0) + (pA >= 0 ? 1.8 : -1.8)) % 360 + 360) % 360;
      }
      st.energized = active;
      st.voltage = Number(Math.max(Math.abs(pA), Math.abs(pB)).toFixed(2));
    } else if (c.type === 'l298n_driver' || c.type === 'tb6612_driver' || c.type === 'a4988_driver') {
      const vccLbl = c.type === 'a4988_driver' ? 'VDD' : 'VCC';
      const vSup = finalNodeVoltage.get(`${c.id}::${vccLbl}`) ?? 0;
      const vGnd = finalNodeVoltage.get(`${c.id}::GND`) ?? 0;
      st.voltage = Number(Math.max(0, vSup - vGnd).toFixed(2));
      st.energized = st.voltage >= 2.7;
    } else if (LINEAR_REGULATOR_TYPES.has(c.type)) {
      const vIn = finalNodeVoltage.get(`${c.id}::IN`) ?? 0;
      const vGnd = finalNodeVoltage.get(`${c.id}::GND`) ?? 0;
      const vOut = finalNodeVoltage.get(`${c.id}::OUT`) ?? 0;
      st.voltage = Number(Math.max(0, vOut - vGnd).toFixed(2));
      st.energized = vIn - vGnd >= 2.5 && vOut - vGnd >= 1.5;
      st.portVoltages = { IN: vIn, GND: vGnd, OUT: vOut };
    } else if (c.type === 'ne555_timer') {
      const vVcc = finalNodeVoltage.get(`${c.id}::VCC`) ?? 0;
      const vGnd = finalNodeVoltage.get(`${c.id}::GND`) ?? 0;
      const vOut = finalNodeVoltage.get(`${c.id}::OUT`) ?? 0;
      st.voltage = Number(Math.max(0, vVcc - vGnd).toFixed(2));
      st.energized = st.voltage >= 4.0;
      st.logicOut = vOut - vGnd >= 2.0;
      st.portVoltages = { VCC: vVcc, GND: vGnd, OUT: vOut };
    } else if (c.type === 'opamp_lm358') {
      const vVcc = finalNodeVoltage.get(`${c.id}::VCC`) ?? 0;
      const vGnd = finalNodeVoltage.get(`${c.id}::GND`) ?? 0;
      const vOut = finalNodeVoltage.get(`${c.id}::OUT`) ?? 0;
      st.voltage = Number((vOut - vGnd).toFixed(2));
      st.energized = vVcc - vGnd >= 2.8;
      st.portVoltages = {
        'IN+': finalNodeVoltage.get(`${c.id}::IN+`) ?? 0,
        'IN-': finalNodeVoltage.get(`${c.id}::IN-`) ?? 0,
        VCC: vVcc,
        GND: vGnd,
        OUT: vOut,
      };
    } else if (c.type === 'oled_ssd1306') {
      const vVcc = finalNodeVoltage.get(`${c.id}::VCC`) ?? 0;
      const vGnd = wiredPorts.has(`${c.id}::GND`) ? finalNodeVoltage.get(`${c.id}::GND`) ?? 0 : 0;
      const powered = wiredPorts.has(`${c.id}::VCC`) ? vVcc - vGnd >= 2.8 : c.properties.auto_power !== false;
      st.energized = powered;
      st.voltage = Number((wiredPorts.has(`${c.id}::VCC`) ? Math.max(0, vVcc - vGnd) : powered ? 3.3 : 0).toFixed(2));
      st.portVoltages = {
        VCC: vVcc,
        GND: vGnd,
        SCL: finalNodeVoltage.get(`${c.id}::SCL`) ?? 0,
        SDA: finalNodeVoltage.get(`${c.id}::SDA`) ?? 0,
      };
      let mcuOledLines: string[] | undefined;
      if (powered) {
        const busRoots = new Set<string>();
        for (const p of ['SDA', 'SCL']) {
          if (wiredPorts.has(`${c.id}::${p}`)) busRoots.add(finalUf.find(`${c.id}::${p}`));
        }
        for (const mcu of elecComps) {
          if (!MCU_TYPES.has(mcu.type)) continue;
          const mcuSt = states[mcu.id];
          if (!mcuSt?.energized) continue;
          const vars = mcuSt.mcuMemory?.vars;
          if (!vars || vars.__oledLine0 === undefined) continue;
          const spec = getMcuBoardSpec(mcu.type);
          if (!spec) continue;
          const connected =
            busRoots.size > 0 &&
            spec.gpioPins.some((pin) => busRoots.has(finalUf.find(`${mcu.id}::${pin}`)));
          if (connected) {
            mcuOledLines = [0, 1, 2, 3].map((i) => String(vars[`__oledLine${i}`] ?? '').slice(0, 21));
            break;
          }
        }
      }
      st.displayLines = powered
        ? mcuOledLines ?? [
            String(c.properties.title ?? 'SSD1306').slice(0, 21),
            String(c.properties.message ?? 'I2C 128x64').slice(0, 21),
          ]
        : ['OLED OFF'];
    } else if (c.type === 'rgb_led') {
      const vGnd = wiredPorts.has(`${c.id}::GND`) ? finalNodeVoltage.get(`${c.id}::GND`) ?? 0 : 0;
      const vf = Math.max(1.2, Number(c.properties.vf ?? 2.0));
      const vR = (finalNodeVoltage.get(`${c.id}::R`) ?? 0) - vGnd;
      const vG = (finalNodeVoltage.get(`${c.id}::G`) ?? 0) - vGnd;
      const vB = (finalNodeVoltage.get(`${c.id}::B`) ?? 0) - vGnd;
      st.portVoltages = { R: Number(Math.max(0, vR).toFixed(2)), G: Number(Math.max(0, vG).toFixed(2)), B: Number(Math.max(0, vB).toFixed(2)) };
      st.energized = vR >= vf || vG >= vf || vB >= vf;
      st.voltage = Number(Math.max(0, vR, vG, vB).toFixed(2));
    } else if (c.type === 'seven_seg') {
      const vGnd = wiredPorts.has(`${c.id}::GND`) ? finalNodeVoltage.get(`${c.id}::GND`) ?? 0 : 0;
      const thresh = Number(c.properties.threshold_v ?? 2.0);
      const d0 = (finalNodeVoltage.get(`${c.id}::D0`) ?? 0) - vGnd >= thresh;
      const d1 = (finalNodeVoltage.get(`${c.id}::D1`) ?? 0) - vGnd >= thresh;
      const d2 = (finalNodeVoltage.get(`${c.id}::D2`) ?? 0) - vGnd >= thresh;
      const d3 = (finalNodeVoltage.get(`${c.id}::D3`) ?? 0) - vGnd >= thresh;
      const manualDigit = Number(c.properties.manual_digit ?? -1);
      const anyWired = ['D0', 'D1', 'D2', 'D3'].some((p) => wiredPorts.has(`${c.id}::${p}`));
      const val =
        !anyWired && manualDigit >= 0 && manualDigit <= 15
          ? Math.floor(manualDigit)
          : (d0 ? 1 : 0) + (d1 ? 2 : 0) + (d2 ? 4 : 0) + (d3 ? 8 : 0);
      st.count = val;
      st.energized = anyWired || (manualDigit >= 0 && manualDigit <= 15);
      st.voltage = Number(
        Math.max(
          finalNodeVoltage.get(`${c.id}::D0`) ?? 0,
          finalNodeVoltage.get(`${c.id}::D1`) ?? 0,
          finalNodeVoltage.get(`${c.id}::D2`) ?? 0,
          finalNodeVoltage.get(`${c.id}::D3`) ?? 0
        ).toFixed(2)
      );
      st.portVoltages = { D0: d0 ? 1 : 0, D1: d1 ? 1 : 0, D2: d2 ? 1 : 0, D3: d3 ? 1 : 0 };
    } else if (c.type === 'lcd_16x2') {
      const vVcc = finalNodeVoltage.get(`${c.id}::VCC`) ?? 0;
      const vGnd = wiredPorts.has(`${c.id}::GND`) ? finalNodeVoltage.get(`${c.id}::GND`) ?? 0 : 0;
      const powered = wiredPorts.has(`${c.id}::VCC`)
        ? vVcc - vGnd >= 3.0
        : c.properties.auto_power !== false;
      st.energized = powered;
      st.voltage = Number(
        (wiredPorts.has(`${c.id}::VCC`) ? Math.max(0, vVcc - vGnd) : powered ? 5.0 : 0).toFixed(2)
      );
      st.portVoltages = {
        VCC: vVcc,
        GND: vGnd,
        RS: finalNodeVoltage.get(`${c.id}::RS`) ?? 0,
        EN: finalNodeVoltage.get(`${c.id}::EN`) ?? 0,
        D4: finalNodeVoltage.get(`${c.id}::D4`) ?? 0,
        D5: finalNodeVoltage.get(`${c.id}::D5`) ?? 0,
        D6: finalNodeVoltage.get(`${c.id}::D6`) ?? 0,
        D7: finalNodeVoltage.get(`${c.id}::D7`) ?? 0,
      };
      let mcuLcdLines: string[] | undefined;
      if (powered) {
        const busRoots = new Set<string>();
        for (const p of ['RS', 'EN', 'D4', 'D5', 'D6', 'D7']) {
          if (wiredPorts.has(`${c.id}::${p}`)) busRoots.add(finalUf.find(`${c.id}::${p}`));
        }
        for (const mcu of elecComps) {
          if (!MCU_TYPES.has(mcu.type)) continue;
          const mcuSt = states[mcu.id];
          if (!mcuSt?.energized) continue;
          const vars = mcuSt.mcuMemory?.vars;
          if (!vars || (vars.__lcdLine0 === undefined && vars.__lcdLine1 === undefined)) continue;
          const spec = getMcuBoardSpec(mcu.type);
          if (!spec) continue;
          const connected =
            busRoots.size > 0 &&
            spec.gpioPins.some((pin) => busRoots.has(finalUf.find(`${mcu.id}::${pin}`)));
          if (connected) {
            mcuLcdLines = [
              String(vars.__lcdLine0 ?? '').slice(0, 16),
              String(vars.__lcdLine1 ?? '').slice(0, 16),
            ];
            break;
          }
        }
      }
      st.displayLines = powered
        ? mcuLcdLines ?? [
            String(c.properties.line1 ?? 'RoboSim').slice(0, 16),
            String(c.properties.line2 ?? 'Ready 5.0V').slice(0, 16),
          ]
        : ['                ', '     LCD OFF    '];
    } else if (c.type === 'function_generator') {
      const on = c.properties.running !== false;
      const info = acInfoMap.get(c.id);
      const vPos = finalNodeVoltage.get(`${c.id}::+`) ?? 0;
      const iOut = on ? Math.abs(netOutflowA.get(finalUf.find(`${c.id}::+`)) ?? 0) : 0;
      st.instantVoltage = Number((info?.instantV ?? vPos).toFixed(3));
      st.rmsVoltage = Number((info?.rmsV ?? 0).toFixed(3));
      st.freqHz = info?.freqHz ?? Number(c.properties.freq_hz ?? 2);
      st.voltage = Number(vPos.toFixed(3));
      st.currentA = Number(iOut.toFixed(4));
      st.energized = on;
      st.portVoltages = {
        '+': vPos,
        COM: finalNodeVoltage.get(`${c.id}::COM`) ?? 0,
        '-': finalNodeVoltage.get(`${c.id}::-`) ?? 0,
      };
    } else if (c.type === 'oscilloscope_2ch') {
      const vGnd = wiredPorts.has(`${c.id}::GND`) ? (finalNodeVoltage.get(`${c.id}::GND`) ?? 0) : 0;
      const ch1 = (finalNodeVoltage.get(`${c.id}::CH1`) ?? 0) - vGnd;
      const ch2 = (finalNodeVoltage.get(`${c.id}::CH2`) ?? 0) - vGnd;
      const trig = (finalNodeVoltage.get(`${c.id}::TRIG`) ?? 0) - vGnd;
      st.voltage = Number(ch1.toFixed(3));
      st.measuredValue = st.voltage;
      st.measuredUnit = 'V';
      st.energized = wiredPorts.has(`${c.id}::CH1`) || wiredPorts.has(`${c.id}::CH2`);
      st.portVoltages = { CH1: Number(ch1.toFixed(3)), CH2: Number(ch2.toFixed(3)), TRIG: Number(trig.toFixed(3)), GND: vGnd };
    } else if (c.type === 'bode_plotter') {
      const vIn = (finalNodeVoltage.get(`${c.id}::IN+`) ?? 0) - (finalNodeVoltage.get(`${c.id}::IN-`) ?? 0);
      const vOut = (finalNodeVoltage.get(`${c.id}::OUT+`) ?? 0) - (finalNodeVoltage.get(`${c.id}::OUT-`) ?? 0);
      const magIn = Math.abs(vIn);
      const magOut = Math.abs(vOut);
      const gainDb = magIn > 1e-4 ? 20 * Math.log10(Math.max(1e-6, magOut / magIn)) : 0;
      st.measuredValue = Number(gainDb.toFixed(2));
      st.measuredUnit = 'dB';
      st.voltage = Number(vOut.toFixed(3));
      st.energized = magIn > 1e-4 || magOut > 1e-4;
      st.portVoltages = {
        'IN+': finalNodeVoltage.get(`${c.id}::IN+`) ?? 0,
        'IN-': finalNodeVoltage.get(`${c.id}::IN-`) ?? 0,
        'OUT+': finalNodeVoltage.get(`${c.id}::OUT+`) ?? 0,
        'OUT-': finalNodeVoltage.get(`${c.id}::OUT-`) ?? 0,
      };
    } else if (c.type === 'logic_analyzer') {
      const vGnd = wiredPorts.has(`${c.id}::GND`) ? (finalNodeVoltage.get(`${c.id}::GND`) ?? 0) : 0;
      const thresh = Number(c.properties.threshold_v ?? 2.0);
      let word = 0;
      const pv: Record<string, number> = { GND: vGnd };
      for (let b = 0; b < 4; b++) {
        const vb = (finalNodeVoltage.get(`${c.id}::D${b}`) ?? 0) - vGnd;
        pv[`D${b}`] = Number(vb.toFixed(2));
        if (vb >= thresh) word |= 1 << b;
      }
      st.count = word;
      st.measuredValue = word;
      st.measuredUnit = `0x${word.toString(16).toUpperCase()}`;
      st.energized = ['D0', 'D1', 'D2', 'D3'].some((p) => wiredPorts.has(`${c.id}::${p}`));
      st.portVoltages = pv;
    } else if (c.type === 'word_generator') {
      const running = c.properties.running !== false;
      const mode = String(c.properties.mode ?? 'counter').toLowerCase();
      const freqHz = Math.max(0.1, Number(c.properties.freq_hz ?? 1));
      const stepIdx = Math.floor(simTimeSec * freqHz);
      let word = 0;
      if (running) {
        if (mode === 'static') {
          const parsed = parseInt(String(c.properties.pattern_hex ?? 'A'), 16);
          word = Number.isFinite(parsed) ? parsed & 15 : 0xa;
        } else if (mode === 'shift') {
          word = 1 << (stepIdx & 3);
        } else {
          word = stepIdx & 15;
        }
      }
      st.count = word;
      st.freqHz = freqHz;
      st.energized = running;
      st.voltage = Number((finalNodeVoltage.get(`${c.id}::D0`) ?? 0).toFixed(2));
      st.measuredValue = word;
      st.measuredUnit = `0x${word.toString(16).toUpperCase()}`;
    } else if (c.type === 'frequency_counter') {
      const inRoot = finalUf.find(`${c.id}::IN`);
      let detectedHz = 0;
      for (const src of elecComps) {
        if (src.properties.running === false) continue;
        if (src.type === 'function_generator' && (finalUf.find(`${src.id}::+`) === inRoot || finalUf.find(`${src.id}::-`) === inRoot)) {
          detectedHz = Math.max(detectedHz, Number(src.properties.freq_hz ?? 2));
        } else if (src.type === 'ac_source' && finalUf.find(`${src.id}::L`) === inRoot) {
          detectedHz = Math.max(detectedHz, Number(src.properties.freq_hz ?? 50));
        } else if (src.type === 'crystal_osc' && finalUf.find(`${src.id}::OUT`) === inRoot) {
          detectedHz = Math.max(detectedHz, Number(src.properties.freq_hz ?? 1000));
        } else if (src.type === 'clock_generator' && finalUf.find(`${src.id}::CLK`) === inRoot) {
          detectedHz = Math.max(detectedHz, Number(src.properties.freq_hz ?? 2));
        } else if (src.type === 'word_generator' && finalUf.find(`${src.id}::CLK`) === inRoot) {
          detectedHz = Math.max(detectedHz, Number(src.properties.freq_hz ?? 1));
        } else if (src.type === 'ne555_timer' && finalUf.find(`${src.id}::OUT`) === inRoot) {
          detectedHz = Math.max(detectedHz, Number(src.properties.freq_hz ?? 2));
        }
      }
      st.freqHz = detectedHz;
      st.measuredValue = detectedHz;
      st.measuredUnit = 'Hz';
      st.voltage = Number((finalNodeVoltage.get(`${c.id}::IN`) ?? 0).toFixed(3));
      st.energized = detectedHz > 0;
    } else if (c.type === 'voltage_probe') {
      const vIn = finalNodeVoltage.get(`${c.id}::IN`) ?? 0;
      st.voltage = Number(vIn.toFixed(3));
      st.measuredValue = st.voltage;
      st.measuredUnit = 'V';
      st.energized = Math.abs(vIn) > 0.01;
      st.portVoltages = { IN: st.voltage };
    } else if (c.type === 'current_probe') {
      const bothWired = wiredPorts.has(`${c.id}::IN`) && wiredPorts.has(`${c.id}::OUT`);
      const iSeries = bothWired ? (internalCurrentA.get(`meter::${c.id}`) ?? 0) : 0;
      const vNode = bothWired ? (finalNodeVoltage.get(`${c.id}::IN`) ?? 0) : 0;
      st.currentA = Number(iSeries.toFixed(4));
      st.measuredValue = st.currentA;
      st.measuredUnit = 'A';
      st.voltage = Number(vNode.toFixed(3));
      st.energized = bothWired && iSeries > 1e-4;
    } else if (c.type === 'opamp_741' || c.type === 'comparator_lm339' || c.type === 'inst_amp_ina128') {
      const vOut = finalNodeVoltage.get(`${c.id}::OUT`) ?? 0;
      st.voltage = Number(vOut.toFixed(3));
      st.energized = Math.abs(vOut) > 0.01 || Boolean(st.logicOut);
      st.portVoltages = {
        'IN+': finalNodeVoltage.get(`${c.id}::IN+`) ?? 0,
        'IN-': finalNodeVoltage.get(`${c.id}::IN-`) ?? 0,
        OUT: vOut,
      };
    } else if (c.type === 'vcvs_source' || c.type === 'vccs_source' || c.type === 'ccvs_source' || c.type === 'cccs_source') {
      const vOp = finalNodeVoltage.get(`${c.id}::O+`) ?? 0;
      const vOm = finalNodeVoltage.get(`${c.id}::O-`) ?? 0;
      const vCp = finalNodeVoltage.get(`${c.id}::C+`) ?? 0;
      const vCm = finalNodeVoltage.get(`${c.id}::C-`) ?? 0;
      const outWired = wiredPorts.has(`${c.id}::O+`) && wiredPorts.has(`${c.id}::O-`);
      let iVal = Math.abs(netOutflowA.get(finalUf.find(`${c.id}::O+`)) ?? 0);
      if (c.type === 'vccs_source') {
        const gm = Number(c.properties.gm ?? 0.01);
        iVal = outWired ? Math.abs(gm * (vCp - vCm)) : 0;
      } else if (c.type === 'cccs_source') {
        const gain = Number(c.properties.gain ?? 5.0);
        const iCtrl = (vCp - vCm) / 0.1;
        iVal = outWired ? Math.abs(gain * iCtrl) : 0;
      }
      st.voltage = Number((vOp - vOm).toFixed(3));
      st.currentA = Number(iVal.toFixed(4));
      st.energized = Math.abs(vOp - vOm) > 0.01 || Math.abs(vCp - vCm) > 0.01 || iVal > 1e-4;
      st.portVoltages = { 'C+': vCp, 'C-': vCm, 'O+': vOp, 'O-': vOm };
    } else if (c.type === 'crystal_osc') {
      const running = c.properties.running !== false;
      st.freqHz = Number(c.properties.freq_hz ?? 1000);
      st.voltage = Number((finalNodeVoltage.get(`${c.id}::OUT`) ?? 0).toFixed(2));
      st.energized = running;
    } else if (c.type === 'njfet_transistor') {
      const vD = finalNodeVoltage.get(`${c.id}::D`) ?? 0;
      const vG = finalNodeVoltage.get(`${c.id}::G`) ?? 0;
      const vS = finalNodeVoltage.get(`${c.id}::S`) ?? 0;
      const vp = Math.min(-0.2, Number(c.properties.vp_v ?? -2.0));
      const cond = vG - vS > vp;
      st.actuated = cond;
      st.energized = cond && Math.abs(vD - vS) > 0.01;
      st.voltage = Number((vD - vS).toFixed(3));
      st.portVoltages = { D: vD, G: vG, S: vS };
    } else if (c.type === 'igbt_transistor') {
      const vC = finalNodeVoltage.get(`${c.id}::C`) ?? 0;
      const vG = finalNodeVoltage.get(`${c.id}::G`) ?? 0;
      const vE = finalNodeVoltage.get(`${c.id}::E`) ?? 0;
      const vTh = Math.max(0.5, Number(c.properties.v_th ?? 4.0));
      const cond = vG - vE >= vTh - 0.05;
      st.actuated = cond;
      st.energized = cond;
      st.voltage = Number((vC - vE).toFixed(3));
      st.portVoltages = { C: vC, G: vG, E: vE };
    } else if (c.type === 'scr_thyristor') {
      const vA = finalNodeVoltage.get(`${c.id}::A`) ?? 0;
      const vK = finalNodeVoltage.get(`${c.id}::K`) ?? 0;
      const vG = finalNodeVoltage.get(`${c.id}::G`) ?? 0;
      const latched = Boolean(scrLatched.get(c.id));
      st.actuated = latched;
      st.energized = latched;
      st.voltage = Number((vA - vK).toFixed(3));
      st.currentA = latched ? Number(Math.max(0, (vA - vK) / 0.5).toFixed(4)) : 0;
      st.portVoltages = { A: vA, G: vG, K: vK };
    } else if (c.type === 'triac_switch') {
      const v2 = finalNodeVoltage.get(`${c.id}::MT2`) ?? 0;
      const v1 = finalNodeVoltage.get(`${c.id}::MT1`) ?? 0;
      const vG = finalNodeVoltage.get(`${c.id}::G`) ?? 0;
      const cond = Math.abs(vG - v1) >= Math.max(0.2, Number(c.properties.v_gt ?? 1.0));
      st.actuated = cond;
      st.energized = cond;
      st.voltage = Number((v2 - v1).toFixed(3));
      st.portVoltages = { MT2: v2, G: vG, MT1: v1 };
    } else if (c.type === 'varactor_diode') {
      const vA = finalNodeVoltage.get(`${c.id}::A`) ?? 0;
      const vK = finalNodeVoltage.get(`${c.id}::K`) ?? 0;
      const c0 = Math.max(1, Number(c.properties.c0_pf ?? 100));
      const vRev = Math.max(0, vK - vA);
      const cEffPf = c0 / Math.sqrt(1 + vRev);
      st.voltage = Number((vA - vK).toFixed(3));
      st.measuredValue = Number(cEffPf.toFixed(1));
      st.measuredUnit = 'pF';
      st.energized = Math.abs(vA - vK) > 0.05;
    } else if (c.type === 'transformer_ct') {
      const vP = (finalNodeVoltage.get(`${c.id}::P1`) ?? 0) - (finalNodeVoltage.get(`${c.id}::P2`) ?? 0);
      const vS1 = finalNodeVoltage.get(`${c.id}::S1`) ?? 0;
      const vCt = finalNodeVoltage.get(`${c.id}::CT`) ?? 0;
      const vS2 = finalNodeVoltage.get(`${c.id}::S2`) ?? 0;
      st.voltage = Number(Math.abs(vS1 - vS2).toFixed(3));
      st.energized = Math.abs(vP) > 0.05;
      st.portVoltages = { S1: vS1, CT: vCt, S2: vS2 };
    } else if (c.type === 'dpdt_switch') {
      const act = Boolean(c.properties.actuated);
      st.actuated = act;
      st.energized = Math.abs(finalNodeVoltage.get(`${c.id}::C1`) ?? 0) > 0.5 || Math.abs(finalNodeVoltage.get(`${c.id}::C2`) ?? 0) > 0.5;
    } else if (DIGITAL_TYPES.has(c.type)) {
      const def = SYMBOL_MAP[c.type];
      if (def) {
        const pv: Record<string, number> = {};
        for (const p of def.ports) {
          pv[p.label] = Number((finalNodeVoltage.get(`${c.id}::${p.label}`) ?? 0).toFixed(3));
        }
        st.portVoltages = pv;
        if (st.voltage === undefined) {
          st.voltage = Number(Math.max(0, ...Object.values(pv)).toFixed(3));
        }
      }
    } else if (c.type === 'fuse') {
      const v1 = finalNodeVoltage.get(`${c.id}::1`) ?? 0;
      const v2 = finalNodeVoltage.get(`${c.id}::2`) ?? 0;
      st.voltage = Number(Math.max(v1, v2).toFixed(2));
      st.energized = !st.blown && st.voltage >= 3.0;
    } else if (c.type === 'ground' || c.type === 'rail_0v') {
      const key = c.type === 'rail_0v' ? `${c.id}::T1` : `${c.id}::G`;
      const gRoot = finalUf.find(key);
      const gReturnI = Math.max(0, -(netOutflowA.get(gRoot) ?? 0));
      st.voltage = 0;
      st.currentA = Number(gReturnI.toFixed(3));
      st.energized = false;
    }
  }

  // Stamp exact sub-microsecond SPWM PV inverter AC RMS voltages, currents, power & Bode filter gain onto verified connected instruments
  if (pvInverterMap.size > 0) {
    for (const [vsiId, pvRes] of pvInverterMap.entries()) {
      const m = pvRes.metrics;
      if (m.vdc <= 12) continue;

      const uRoot = finalUf.find(`${vsiId}::U`);
      const vRoot = finalUf.find(`${vsiId}::V`);

      // Resolve true post-filter hot root via DPDT switch + series Lf inductor (using wire/switch/meter UF)
      let outRoot = uRoot;
      const dpdtSw = elecComps.find(
        (dc) =>
          dc.type === 'dpdt_switch' &&
          (finalUf.find(`${dc.id}::C1`) === uRoot || `${dc.id} ${dc.name}`.toLowerCase().includes('filter'))
      );
      if (dpdtSw) {
        if (finalUf.find(`${dpdtSw.id}::C1`) !== uRoot) {
          outRoot = '__BROKEN__';
        } else if (Boolean(dpdtSw.properties.actuated)) {
          const no1Root = finalUf.find(`${dpdtSw.id}::NO1`);
          const filterLf = elecComps.find(
            (ic) =>
              ic.type === 'inductor' &&
              (Number(ic.properties.inductance_mh ?? 100) <= 10 ||
                `${ic.id} ${ic.name}`.toLowerCase().includes('lf') ||
                `${ic.id} ${ic.name}`.toLowerCase().includes('filter'))
          );
          if (filterLf) {
            const r1 = finalUf.find(`${filterLf.id}::1`);
            const r2 = finalUf.find(`${filterLf.id}::2`);
            outRoot = r1 === no1Root && r2 !== no1Root ? r2 : r2 === no1Root && r1 !== no1Root ? r1 : '__BROKEN__';
          } else {
            outRoot = no1Root;
          }
        } else {
          outRoot = finalUf.find(`${dpdtSw.id}::NC1`);
        }
      } else if (m.filterEnabled) {
        const filterLf = elecComps.find(
          (ic) =>
            ic.type === 'inductor' &&
            (Number(ic.properties.inductance_mh ?? 100) <= 10 ||
              `${ic.id} ${ic.name}`.toLowerCase().includes('lf') ||
              `${ic.id} ${ic.name}`.toLowerCase().includes('filter'))
        );
        if (filterLf) {
          const r1 = finalUf.find(`${filterLf.id}::1`);
          const r2 = finalUf.find(`${filterLf.id}::2`);
          outRoot = r1 === uRoot && r2 !== uRoot ? r2 : r2 === uRoot && r1 !== uRoot ? r1 : '__BROKEN__';
        }
      }

      const loadBranchRoots = new Set<string>();
      if (outRoot !== '__BROKEN__') {
        loadBranchRoots.add(outRoot);
        for (const sw of elecComps) {
          if (sw.type === 'spdt_switch' && finalUf.find(`${sw.id}::COM`) === outRoot) {
            loadBranchRoots.add(
              finalUf.find(`${sw.id}::${Boolean(sw.properties.actuated) ? 'NO' : 'NC'}`)
            );
          }
        }
      }

      const inst = pvRes.sampleAtTime(simTimeSec);

      for (const c of elecComps) {
        const st = states[c.id];
        if (!st) continue;
        if (c.type === 'voltmeter') {
          const bothWired = wiredPorts.has(`${c.id}::+`) && wiredPorts.has(`${c.id}::-`);
          if (!bothWired) continue;
          const rP = finalUf.find(`${c.id}::+`);
          const rM = finalUf.find(`${c.id}::-`);
          if (rM === vRoot) {
            if (loadBranchRoots.has(rP)) {
              st.voltage = m.vOutRms;
              st.rmsVoltage = m.vOutRms;
              st.measuredValue = m.vOutRms;
              st.energized = m.vOutRms >= 0.5;
              st.portVoltages = { '+': m.vOutRms, '-': 0 };
            } else if (rP === uRoot) {
              st.voltage = m.vInvRms;
              st.rmsVoltage = m.vInvRms;
              st.measuredValue = m.vInvRms;
              st.energized = m.vInvRms >= 0.5;
              st.portVoltages = { '+': m.vInvRms, '-': 0 };
            }
          }
        } else if (c.type === 'voltage_probe') {
          if (!wiredPorts.has(`${c.id}::IN`)) continue;
          const rIn = finalUf.find(`${c.id}::IN`);
          if (rIn === uRoot && (m.filterEnabled || rIn !== outRoot)) {
            st.voltage = m.vInvRms;
            st.rmsVoltage = m.vInvRms;
            st.measuredValue = m.vInvRms;
            st.energized = m.vInvRms >= 0.5;
            st.portVoltages = { IN: m.vInvRms };
          } else if (loadBranchRoots.has(rIn)) {
            st.voltage = m.vOutRms;
            st.rmsVoltage = m.vOutRms;
            st.measuredValue = m.vOutRms;
            st.energized = m.vOutRms >= 0.5;
            st.portVoltages = { IN: m.vOutRms };
          }
        } else if (c.type === 'ammeter' || c.type === 'current_probe') {
          const pPort = c.type === 'ammeter' ? '+' : 'IN';
          const nPort = c.type === 'ammeter' ? '-' : 'OUT';
          const bothWired = wiredPorts.has(`${c.id}::${pPort}`) && wiredPorts.has(`${c.id}::${nPort}`);
          const mnaCurrent = internalCurrentA.get(`meter::${c.id}`) ?? 0;
          const rIn = finalUf.find(`${c.id}::${pPort}`);
          if (bothWired && mnaCurrent > 1e-5 && (loadBranchRoots.has(rIn) || rIn === vRoot)) {
            st.currentA = m.iLoadRms;
            st.measuredValue = m.iLoadRms;
            st.reading = m.iLoadRms;
            st.voltage = m.vOutRms;
            st.energized = m.iLoadRms > 0.001;
          }
        } else if (c.type === 'wattmeter') {
          const allWired =
            wiredPorts.has(`${c.id}::IN+`) &&
            wiredPorts.has(`${c.id}::OUT+`) &&
            wiredPorts.has(`${c.id}::GND`);
          const mnaCurrent = internalCurrentA.get(`meter::${c.id}`) ?? 0;
          const rIn = finalUf.find(`${c.id}::IN+`);
          const rG = finalUf.find(`${c.id}::GND`);
          if (allWired && mnaCurrent > 1e-5 && loadBranchRoots.has(rIn) && rG === vRoot) {
            st.voltage = m.vOutRms;
            st.currentA = m.iLoadRms;
            st.powerW = m.pLoadW;
            st.measuredValue = m.pLoadW;
            st.reading = m.pLoadW;
            st.energized = m.pLoadW > 0.1;
          }
        } else if (c.type === 'oscilloscope_2ch') {
          const gndWired = wiredPorts.has(`${c.id}::GND`) && finalUf.find(`${c.id}::GND`) === vRoot;
          if (!gndWired) continue;
          const ch1Root = wiredPorts.has(`${c.id}::CH1`) ? finalUf.find(`${c.id}::CH1`) : '__OPEN__';
          const ch2Root = wiredPorts.has(`${c.id}::CH2`) ? finalUf.find(`${c.id}::CH2`) : '__OPEN__';
          if (ch1Root === uRoot || loadBranchRoots.has(ch1Root) || ch2Root === uRoot || loadBranchRoots.has(ch2Root)) {
            const ch1Val = ch1Root === uRoot ? inst.vInv : loadBranchRoots.has(ch1Root) ? inst.vOut : 0;
            const ch2Val = loadBranchRoots.has(ch2Root) ? inst.vOut : ch2Root === uRoot ? inst.vInv : 0;
            st.portVoltages = {
              ...(st.portVoltages ?? {}),
              CH1: Number(ch1Val.toFixed(2)),
              CH2: Number(ch2Val.toFixed(2)),
            };
            st.voltage = Number(ch1Val.toFixed(2));
            st.measuredValue = loadBranchRoots.has(ch2Root) ? m.vOutRms : m.vInvRms;
            st.energized = m.vdc > 12;
          }
        } else if (c.type === 'bode_plotter') {
          const allWired =
            wiredPorts.has(`${c.id}::IN+`) &&
            wiredPorts.has(`${c.id}::IN-`) &&
            wiredPorts.has(`${c.id}::OUT+`) &&
            wiredPorts.has(`${c.id}::OUT-`);
          if (!allWired) continue;
          const inP = finalUf.find(`${c.id}::IN+`);
          const inM = finalUf.find(`${c.id}::IN-`);
          const outP = finalUf.find(`${c.id}::OUT+`);
          const outM = finalUf.find(`${c.id}::OUT-`);
          if (inP === uRoot && inM === vRoot && loadBranchRoots.has(outP) && outM === vRoot) {
            const thdAttenDb =
              m.filterEnabled && m.vInvThdPct > 0.1 && m.vOutThdPct > 0.01
                ? 20 * Math.log10(m.vOutThdPct / m.vInvThdPct)
                : 0;
            st.measuredValue = Number(thdAttenDb.toFixed(2));
            st.measuredUnit = 'dB';
            st.voltage = m.vOutRms;
            st.freqHz = m.fcHz;
            st.energized = m.vdc > 12;
          }
        }
      }
    }
  }

  // Update DC, AC, 3-Phase & Constant Current Power Supplies
  for (const c of elecComps) {
    const st = states[c.id];
    if (!st) continue;
    if (c.type === 'dc_supply' || c.type === 'battery' || c.type === 'rail_24v') {
      const isShort = shortDetectedOnSupply.has(c.id);
      const on = c.properties.running !== false;
      const ratedV = on ? Math.max(0, Number(c.properties.voltage ?? (c.type === 'battery' ? 12 : 24))) : 0;
      const resolvedSup = applyEfficiencyMeta(
        c,
        st,
        c.type === 'dc_supply' ? 92 : c.type === 'rail_24v' ? 96 : 95,
        0.5
      );
      const eta = resolvedSup.effectiveRatio;

      st.shortCircuit = isShort;
      if (isShort) {
        st.voltage = 0;
        st.currentA = Number((ratedV / 0.1).toFixed(1));
        st.energized = false;
        st.outputPowerW = 0;
        st.inputPowerW = Number((ratedV * st.currentA).toFixed(1));
        st.lossW = st.inputPowerW;
      } else {
        const posKey = c.type === 'rail_24v' ? `${c.id}::T1` : `${c.id}::+`;
        const posRoot = finalUf.find(posKey);
        const shareCount = Math.max(1, activeSuppliesPerPosNet.get(posRoot)?.length ?? 1);
        const supplyCurrentA = on ? Math.max(0, netOutflowA.get(posRoot) ?? 0) / shareCount : 0;
        st.voltage = Number((finalNodeVoltage.get(posKey) ?? 0).toFixed(2));
        st.currentA = Number(supplyCurrentA.toFixed(3));
        st.energized = on && st.voltage > 0;
        const pOut = st.voltage * supplyCurrentA;
        const pIn = pOut > 0 ? pOut / eta : 0;
        st.outputPowerW = Number(pOut.toFixed(2));
        st.inputPowerW = Number(pIn.toFixed(2));
        st.lossW = Number(Math.max(0, pIn - pOut).toFixed(2));
        st.powerW = st.outputPowerW;
      }
    } else if (c.type === 'ac_source') {
      const isShort = shortDetectedOnSupply.has(c.id);
      const on = c.properties.running !== false;
      const info = acInfoMap.get(c.id);
      const resolvedAc = applyEfficiencyMeta(c, st, 94, 0.5);
      const eta = resolvedAc.effectiveRatio;
      const lRoot = finalUf.find(`${c.id}::L`);
      const iOut = on && !isShort ? Math.abs(netOutflowA.get(lRoot) ?? 0) : 0;
      const vRms = on && !isShort ? info?.rmsV ?? Number(c.properties.voltage ?? 24) : 0;
      st.shortCircuit = isShort;
      st.rmsVoltage = Number(vRms.toFixed(2));
      st.instantVoltage = Number((info?.instantV ?? 0).toFixed(2));
      st.freqHz = info?.freqHz ?? Number(c.properties.freq_hz ?? 50);
      st.voltage = Number(((st.freqHz ?? 50) <= 10 ? st.instantVoltage : st.rmsVoltage).toFixed(2));
      st.currentA = Number(iOut.toFixed(3));
      st.energized = on && !isShort && vRms > 0;
      const pOut = vRms * iOut;
      const pIn = pOut > 0 ? pOut / eta : 0;
      st.outputPowerW = Number(pOut.toFixed(2));
      st.inputPowerW = Number(pIn.toFixed(2));
      st.lossW = Number(Math.max(0, pIn - pOut).toFixed(2));
      st.powerW = st.outputPowerW;
    } else if (c.type === 'three_phase_source') {
      const isShort = shortDetectedOnSupply.has(c.id);
      const on = c.properties.running !== false;
      const info = acInfoMap.get(c.id);
      const resolved3P = applyEfficiencyMeta(c, st, 95, 0.5);
      const eta = resolved3P.effectiveRatio;
      const i1 = Math.abs(netOutflowA.get(finalUf.find(`${c.id}::L1`)) ?? 0);
      const i2 = Math.abs(netOutflowA.get(finalUf.find(`${c.id}::L2`)) ?? 0);
      const i3 = Math.abs(netOutflowA.get(finalUf.find(`${c.id}::L3`)) ?? 0);
      const avgI = (i1 + i2 + i3) / 3;
      const vPh = on && !isShort ? info?.rmsV ?? 230.9 : 0;
      st.shortCircuit = isShort;
      st.rmsVoltage = Number((on && !isShort ? Number(c.properties.voltage ?? 400) : 0).toFixed(1));
      st.instantVoltage = Number((info?.instantV ?? 0).toFixed(2));
      st.freqHz = info?.freqHz ?? Number(c.properties.freq_hz ?? 50);
      st.phaseVoltages = info?.phases;
      st.voltage = st.rmsVoltage;
      st.currentA = Number(avgI.toFixed(3));
      st.energized = on && !isShort && st.rmsVoltage > 0;
      const pOut = vPh * (i1 + i2 + i3);
      const pIn = pOut > 0 ? pOut / eta : 0;
      st.outputPowerW = Number(pOut.toFixed(2));
      st.inputPowerW = Number(pIn.toFixed(2));
      st.lossW = Number(Math.max(0, pIn - pOut).toFixed(2));
      st.powerW = st.outputPowerW;
    } else if (c.type === 'current_source') {
      const on = c.properties.running !== false;
      const vP = finalNodeVoltage.get(`${c.id}::+`) ?? 0;
      const vM = finalNodeVoltage.get(`${c.id}::-`) ?? 0;
      const vDiff = Math.max(0, vP - vM);
      const iSet = on ? Math.max(0, Number(c.properties.current_a ?? 0.02)) : 0;
      const posRoot = finalUf.find(`${c.id}::+`);
      const negRoot = finalUf.find(`${c.id}::-`);
      const loaded = posRoot !== negRoot && wiredPorts.has(`${c.id}::+`) && wiredPorts.has(`${c.id}::-`);
      const iActual = on && loaded ? iSet : 0;
      const resolvedCs = applyEfficiencyMeta(c, st, 90, 0.5);
      const eta = resolvedCs.effectiveRatio;
      st.voltage = Number(vDiff.toFixed(2));
      st.currentA = Number(iActual.toFixed(4));
      st.energized = on && vDiff > 0.1;
      const pOut = vDiff * iActual;
      const pIn = pOut > 0 ? pOut / eta : 0;
      st.outputPowerW = Number(pOut.toFixed(3));
      st.inputPowerW = Number(pIn.toFixed(3));
      st.lossW = Number(Math.max(0, pIn - pOut).toFixed(3));
      st.powerW = st.outputPowerW;
    }
  }

  // Build active AC carrier lookup per equipotential net root so wire probes render exact sub-cycle AC waves
  const netAcCarrier = new Map<
    string,
    { rmsV: number; freqHz: number; waveform: string; phaseDeg: number }
  >();
  for (const c of elecComps) {
    if (c.type === 'ac_source' && c.properties.running !== false && !shortDetectedOnSupply.has(c.id)) {
      const freqHz = Math.max(0.1, Number(c.properties.freq_hz ?? 50));
      const rmsV = Math.max(0, Number(c.properties.voltage ?? 24));
      const waveform = String(c.properties.waveform ?? 'sine');
      if (rmsV > 0) {
        netAcCarrier.set(finalUf.find(`${c.id}::L`), { rmsV, freqHz, waveform, phaseDeg: 0 });
      }
    } else if (
      c.type === 'three_phase_source' &&
      c.properties.running !== false &&
      !shortDetectedOnSupply.has(c.id)
    ) {
      const freqHz = Math.max(0.1, Number(c.properties.freq_hz ?? 50));
      const vLL = Math.max(0, Number(c.properties.voltage ?? 400));
      const rmsV = vLL / Math.sqrt(3);
      if (rmsV > 0) {
        netAcCarrier.set(finalUf.find(`${c.id}::L1`), { rmsV, freqHz, waveform: 'sine', phaseDeg: 0 });
        netAcCarrier.set(finalUf.find(`${c.id}::L2`), { rmsV, freqHz, waveform: 'sine', phaseDeg: -120 });
        netAcCarrier.set(finalUf.find(`${c.id}::L3`), { rmsV, freqHz, waveform: 'sine', phaseDeg: -240 });
      }
    } else if (c.type === 'vfd_drive' && states[c.id]?.energized) {
      const info = acInfoMap.get(c.id);
      const rmsV = info?.rmsV ?? 0;
      const freqHz = info?.freqHz ?? Number(c.properties.freq_hz ?? 50);
      if (rmsV > 0) {
        netAcCarrier.set(finalUf.find(`${c.id}::U`), { rmsV, freqHz, waveform: 'sine', phaseDeg: 0 });
      }
    } else if (c.type === 'transformer') {
      const txFreq = finalTxAcFreqMap.get(c.id) ?? 0;
      const vS1 = finalNodeVoltage.get(`${c.id}::S1`) ?? 0;
      const vS2 = finalNodeVoltage.get(`${c.id}::S2`) ?? 0;
      const vSec = txFreq > 0 && !shortDetectedOnSupply.has(c.id) ? Math.abs(vS1 - vS2) : 0;
      if (txFreq > 0 && vSec > 0.05) {
        const hotPort = Math.abs(vS1) >= Math.abs(vS2) ? 'S1' : 'S2';
        netAcCarrier.set(finalUf.find(`${c.id}::${hotPort}`), {
          rmsV: vSec,
          freqHz: txFreq,
          waveform: 'sine',
          phaseDeg: 0,
        });
      }
    }
  }

  // Populate connection visual states using exact per-wire nodal voltage & branch current
  for (const ec of elecConns) {
    const vu = finalNodeVoltage.get(ec.u) ?? 0;
    const vv = finalNodeVoltage.get(ec.v) ?? 0;
    const wireV = Math.abs(vu) >= Math.abs(vv) ? vu : vv;
    const maxV = Math.max(Math.abs(vu), Math.abs(vv));
    const energized = maxV >= 2.0;
    const branchI = connCurrentA.get(ec.conn.id) ?? 0;
    const isFlowing = ec.domain === 'digital' ? energized : branchI > 0.0005;
    const carrier = netAcCarrier.get(finalUf.find(ec.u));

    connStates[ec.conn.id] = {
      pressureBar: 0,
      currentA: Number(branchI.toFixed(4)),
      voltage: Number(wireV.toFixed(3)),
      ...(carrier
        ? {
            rmsVoltage: Number(carrier.rmsV.toFixed(3)),
            freqHz: carrier.freqHz,
            waveform: carrier.waveform,
            phaseDeg: carrier.phaseDeg,
          }
        : {}),
      energized,
      flowing: isFlowing,
      domain: ec.domain,
    };
  }
  // Apply logical output bindings only for PLC output terminals that have no
  // electrical connection. Wired Q terminals remain electrically authoritative.
  // Preserve the last mapped spool position while evaluating bistable valve
  // output images, then clear stale overlays before computing this step's image.
  const previousMappedValvePositions = new Map<string, number>();
  const previousMappedRunningTargets = new Set<string>();
  const previousMappedOutputOwners = new Map<string, string>();
  for (const [compId, state] of Object.entries(states)) {
    if (typeof state.plcMappedValvePos === 'number') {
      previousMappedValvePositions.set(compId, state.plcMappedValvePos);
    }
    if (typeof state.plcMappedRunning === 'boolean') {
      previousMappedRunningTargets.add(compId);
    }
    if (state.plcMappedControllerId) {
      previousMappedOutputOwners.set(compId, state.plcMappedControllerId);
    }
    state.plcMappedControllerId = undefined;
    state.plcMappedValvePos = undefined;
    state.plcMappedRunning = undefined;
  }

  const outputConflicts = detectControllerOutputConflicts(components);
  const blockedOutputComponentIds = new Set(Object.keys(outputConflicts));
  for (const component of components) {
    if (component.type !== 'plc_8i8o' && component.type !== 'plc_16i16o') continue;
    const controllerState = states[component.id];
    if (!controllerState?.plcErrors) continue;
    controllerState.plcErrors = controllerState.plcErrors.filter(
      (error) => !error.startsWith('IO_OUTPUT_CONFLICT:')
    );
  }
  for (const [compId, controllerIds] of Object.entries(outputConflicts)) {
    const message =
      `IO_OUTPUT_CONFLICT:${compId}: This field device is mapped by multiple physical PLCs (${controllerIds.join(', ')}). Assign it to only one controller.`;
    for (const controllerId of controllerIds) {
      const controllerState = states[controllerId];
      if (!controllerState) continue;
      const existingErrors = (controllerState.plcErrors ?? []).filter(
        (error) => !error.startsWith(`IO_OUTPUT_CONFLICT:${compId}:`)
      );
      controllerState.plcErrors = [...existingErrors, message];
    }
  }
  const activeMappedOutputTargets = new Set<string>();
  const componentsWithMappedValveState = components.map((component) => {
    const previousPosition = previousMappedValvePositions.get(component.id);
    if (previousPosition === undefined) return component;
    return {
      ...component,
      properties: {
        ...component.properties,
        valve_pos: previousPosition,
        actuated: previousPosition !== 0,
      },
    };
  });

  for (const plcComponent of components) {
    if (plcComponent.type !== 'plc_8i8o' && plcComponent.type !== 'plc_16i16o') continue;
    const plcState = states[plcComponent.id];
    if (!plcState) continue;
    const outputPorts =
      plcComponent.type === 'plc_16i16o' ? PLC_16_OUTPUT_PORTS : PLC_OUTPUT_PORTS;
    const unwiredOutputPorts = outputPorts.filter(
      (port) => !wiredPorts.has(`${plcComponent.id}::${port}`)
    );
    if (unwiredOutputPorts.length === 0) continue;

    const outputVoltages = Object.fromEntries(
      outputPorts.map((port) => [port, plcState.plcOutputs?.[port] ? 24 : 0])
    );
    const logicalPatches = resolvePlcOutputPatches(
      componentsWithMappedValveState,
      outputVoltages,
      plcComponent.id,
      unwiredOutputPorts,
      true,
      blockedOutputComponentIds
    );

    for (const item of logicalPatches) {
      const targetState = states[item.compId];
      if (!targetState) continue;
      targetState.plcMappedControllerId = plcComponent.id;
      activeMappedOutputTargets.add(item.compId);
      if ('valve_pos' in item.patch) {
        targetState.plcMappedValvePos = Number(item.patch.valve_pos ?? 0);
      }
      if ('running' in item.patch) {
        targetState.plcMappedRunning = Boolean(item.patch.running);
      }
      if ('actuated' in item.patch) {
        targetState.actuated = Boolean(item.patch.actuated);
        targetState.energized = Boolean(item.patch.actuated);
      }
    }
  }

  // Drop stale logical commands when their selected binding disappears or its
  // controller is removed. If the field device is now driven through a wired
  // physical PLC terminal, the electrical network retains authority instead.
  for (const [compId, previousControllerId] of previousMappedOutputOwners) {
    if (activeMappedOutputTargets.has(compId)) continue;
    const targetState = states[compId];
    const targetComponent = compMap.get(compId);
    if (!targetState || !targetComponent) continue;

    const previousOwnerExists = components.some(
      (component) =>
        component.id === previousControllerId &&
        (component.type === 'plc_8i8o' || component.type === 'plc_16i16o')
    );
    const wiredPhysicalClaim = components.some((plcComponent) => {
      if (plcComponent.type !== 'plc_8i8o' && plcComponent.type !== 'plc_16i16o') return false;
      return extractPhysicalIoDevices(components, undefined, plcComponent.id).some(
        (device) =>
          device.compId === compId &&
          device.direction === 'DO' &&
          Boolean(device.effectiveAddress) &&
          wiredPorts.has(`${plcComponent.id}::${device.effectiveAddress}`)
      );
    });
    if (wiredPhysicalClaim) continue;

    if (previousMappedValvePositions.has(compId)) {
      targetState.plcMappedValvePos = 0;
      targetState.valvePos = 0;
    }
    if (previousMappedRunningTargets.has(compId)) {
      targetState.plcMappedRunning = false;
    }
    if (!previousOwnerExists || !activeMappedOutputTargets.has(compId)) {
      targetState.actuated = false;
      targetState.energized = false;
    }
  }
}
