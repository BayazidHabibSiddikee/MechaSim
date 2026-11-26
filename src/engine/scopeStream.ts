import { CircuitComponent, SimulationSnapshot } from '../types/circuit';
import {
  CYLINDER_TYPES,
  INDUSTRIAL_SENSOR_TYPES,
  LIMIT_SWITCH_TYPES,
  MCU_TYPES,
  METER_TYPES,
  MOTOR_TYPES,
  PRESSURE_SOURCE_TYPES,
} from '../symbols/catalog';

export interface ScopeChannelOption {
  id: string;
  compId: string;
  compName: string;
  field: string;
  label: string;
  unit: string;
  minRange: number;
  maxRange: number;
}

export interface ScopeSampleFrame {
  t: number;
  values: Record<string, number>;
}

export type ScopeTriggerMode = 'auto' | 'normal' | 'single';
export type ScopeTriggerEdge = 'rising' | 'falling';

export interface ChannelStats {
  min: number;
  max: number;
  vpp: number;
  avg: number;
  rms: number;
  freqHz: number;
  latest: number;
  count: number;
}

/** Pure circular ring buffer holding fixed-capacity high-rate scope frames (Zero React/DOM). */
export class ScopeRingBuffer {
  private readonly capacity: number;
  private buf: ScopeSampleFrame[] = [];

  constructor(capacity = 2400) {
    this.capacity = Math.max(64, capacity);
  }

  push(frame: ScopeSampleFrame): void {
    this.buf.push(frame);
    if (this.buf.length > this.capacity) {
      this.buf.splice(0, this.buf.length - this.capacity);
    }
  }

  clear(): void {
    this.buf = [];
  }

  getFrames(): ScopeSampleFrame[] {
    return this.buf;
  }

  get length(): number {
    return this.buf.length;
  }
}

export function evalAcWaveNormalized(waveform: string, phaseRad: number): number {
  const twoPi = Math.PI * 2;
  const wrapped = ((phaseRad % twoPi) + twoPi) % twoPi;
  if (waveform === 'square') {
    return wrapped < Math.PI ? 1 : -1;
  }
  if (waveform === 'triangle') {
    const p = wrapped / twoPi;
    return p < 0.25 ? p * 4 : p < 0.75 ? 2 - p * 4 : p * 4 - 4;
  }
  return Math.sin(wrapped);
}

/**
 * Dynamically enumerates every probeable voltage, current, power, sensor logic,
 * pressure, speed, or cylinder stroke signal present in the active circuit.
 */
export function discoverScopeChannels(
  components: CircuitComponent[],
  snapshot?: SimulationSnapshot | null
): ScopeChannelOption[] {
  const channels: ScopeChannelOption[] = [];

  for (const comp of components) {
    const labelName = comp.name || comp.type;
    const st = snapshot?.componentStates[comp.id];

    if (comp.type === 'ac_source') {
      const vRms = Math.max(5, Number(comp.properties.voltage ?? 24));
      const bound = Math.max(10, Math.ceil(vRms * 1.6));
      channels.push({
        id: `${comp.id}::instantV`,
        compId: comp.id,
        compName: labelName,
        field: 'instantV',
        label: `${labelName} · Wave (V)`,
        unit: 'V',
        minRange: -bound,
        maxRange: bound,
      });
      channels.push({
        id: `${comp.id}::currentA`,
        compId: comp.id,
        compName: labelName,
        field: 'currentA',
        label: `${labelName} · Current (A)`,
        unit: 'A',
        minRange: -5,
        maxRange: 5,
      });
    } else if (comp.type === 'three_phase_source') {
      const vLL = Math.max(10, Number(comp.properties.voltage ?? 400));
      const bound = Math.max(20, Math.ceil((vLL / Math.sqrt(3)) * 1.6));
      for (const phase of ['L1', 'L2', 'L3'] as const) {
        channels.push({
          id: `${comp.id}::phase_${phase}`,
          compId: comp.id,
          compName: labelName,
          field: `phase_${phase}`,
          label: `${labelName} · ${phase} (V)`,
          unit: 'V',
          minRange: -bound,
          maxRange: bound,
        });
      }
    } else if (
      comp.type === 'dc_supply' ||
      comp.type === 'battery' ||
      comp.type === 'rail_24v' ||
      comp.type === 'current_source' ||
      comp.type === 'buck_converter' ||
      comp.type === 'vfd_drive'
    ) {
      const vRef = Math.max(
        5,
        Number(comp.properties.v_out ?? comp.properties.voltage ?? 24)
      );
      const isVfd = comp.type === 'vfd_drive';
      channels.push({
        id: `${comp.id}::voltage`,
        compId: comp.id,
        compName: labelName,
        field: 'voltage',
        label: `${labelName} · ${isVfd ? 'Out Wave (V)' : 'Voltage (V)'}`,
        unit: 'V',
        minRange: isVfd ? -Math.ceil(vRef * 1.6) : 0,
        maxRange: Math.ceil(vRef * (isVfd ? 1.6 : 1.25)),
      });
      channels.push({
        id: `${comp.id}::currentA`,
        compId: comp.id,
        compName: labelName,
        field: 'currentA',
        label: `${labelName} · Current (A)`,
        unit: 'A',
        minRange: 0,
        maxRange: 5,
      });
    } else if (comp.type === 'capacitor') {
      const rated = Math.max(12, Number(comp.properties.rated_v ?? 50));
      channels.push({
        id: `${comp.id}::capVoltage`,
        compId: comp.id,
        compName: labelName,
        field: 'capVoltage',
        label: `${labelName} · Cap Vc (V)`,
        unit: 'V',
        minRange: -rated * 0.2,
        maxRange: rated,
      });
    } else if (comp.type === 'inductor') {
      channels.push({
        id: `${comp.id}::indCurrentA`,
        compId: comp.id,
        compName: labelName,
        field: 'indCurrentA',
        label: `${labelName} · Coil I (A)`,
        unit: 'A',
        minRange: -2,
        maxRange: 5,
      });
      channels.push({
        id: `${comp.id}::voltage`,
        compId: comp.id,
        compName: labelName,
        field: 'voltage',
        label: `${labelName} · Drop (V)`,
        unit: 'V',
        minRange: -30,
        maxRange: 30,
      });
    } else if (comp.type === 'bridge_rectifier') {
      channels.push({
        id: `${comp.id}::rectVoltage`,
        compId: comp.id,
        compName: labelName,
        field: 'rectVoltage',
        label: `${labelName} · DC Out (V)`,
        unit: 'V',
        minRange: 0,
        maxRange: 50,
      });
      channels.push({
        id: `${comp.id}::currentA`,
        compId: comp.id,
        compName: labelName,
        field: 'currentA',
        label: `${labelName} · Current (A)`,
        unit: 'A',
        minRange: 0,
        maxRange: 5,
      });
    } else if (comp.type === 'transformer') {
      channels.push({
        id: `${comp.id}::rmsVoltage`,
        compId: comp.id,
        compName: labelName,
        field: 'rmsVoltage',
        label: `${labelName} · Sec Vs (V)`,
        unit: 'V',
        minRange: 0,
        maxRange: 260,
      });
      channels.push({
        id: `${comp.id}::currentA`,
        compId: comp.id,
        compName: labelName,
        field: 'currentA',
        label: `${labelName} · Sec Is (A)`,
        unit: 'A',
        minRange: 0,
        maxRange: 10,
      });
    } else if (METER_TYPES.has(comp.type)) {
      const unit =
        st?.measuredUnit ??
        (comp.type === 'ammeter' ? 'A' : comp.type === 'wattmeter' ? 'W' : 'V');
      const maxGuess = unit === 'W' ? 120 : unit === 'A' ? 5 : 40;
      channels.push({
        id: `${comp.id}::measuredValue`,
        compId: comp.id,
        compName: labelName,
        field: 'measuredValue',
        label: `${labelName} · Reading (${unit})`,
        unit,
        minRange: unit === 'V' ? -maxGuess : 0,
        maxRange: maxGuess,
      });
    } else if (
      comp.type === 'resistor' ||
      comp.type === 'potentiometer' ||
      comp.type === 'ideal_diode' ||
      comp.type === 'diode' ||
      comp.type === 'schottky_diode' ||
      comp.type === 'zener_diode' ||
      comp.type === 'lamp' ||
      comp.type === 'led_indicator' ||
      comp.type === 'buzzer' ||
      comp.type === 'solenoid' ||
      comp.type === 'relay' ||
      comp.type === 'ssr_module' ||
      comp.type === 'circuit_breaker'
    ) {
      channels.push({
        id: `${comp.id}::voltage`,
        compId: comp.id,
        compName: labelName,
        field: 'voltage',
        label: `${labelName} · Voltage (V)`,
        unit: 'V',
        minRange: -30,
        maxRange: 30,
      });
      channels.push({
        id: `${comp.id}::currentA`,
        compId: comp.id,
        compName: labelName,
        field: 'currentA',
        label: `${labelName} · Current (A)`,
        unit: 'A',
        minRange: -2,
        maxRange: 5,
      });
    } else if (
      INDUSTRIAL_SENSOR_TYPES.has(comp.type) ||
      LIMIT_SWITCH_TYPES.has(comp.type) ||
      MCU_TYPES.has(comp.type) ||
      comp.type === 'plc_8i8o' ||
      comp.type === 'plc'
    ) {
      channels.push({
        id: `${comp.id}::signalV`,
        compId: comp.id,
        compName: labelName,
        field: 'signalV',
        label: `${labelName} · Signal (V)`,
        unit: 'V',
        minRange: -1,
        maxRange: MCU_TYPES.has(comp.type) ? 6 : 28,
      });
    } else if (CYLINDER_TYPES.has(comp.type)) {
      channels.push({
        id: `${comp.id}::positionPct`,
        compId: comp.id,
        compName: labelName,
        field: 'positionPct',
        label: `${labelName} · Stroke (%)`,
        unit: '%',
        minRange: 0,
        maxRange: 100,
      });
      channels.push({
        id: `${comp.id}::pressureA`,
        compId: comp.id,
        compName: labelName,
        field: 'pressureA',
        label: `${labelName} · P-A (bar)`,
        unit: 'bar',
        minRange: 0,
        maxRange: 150,
      });
    } else if (MOTOR_TYPES.has(comp.type)) {
      channels.push({
        id: `${comp.id}::speed`,
        compId: comp.id,
        compName: labelName,
        field: 'speed',
        label: `${labelName} · Speed (RPM)`,
        unit: 'RPM',
        minRange: -1500,
        maxRange: 1500,
      });
    } else if (
      PRESSURE_SOURCE_TYPES.has(comp.type) ||
      comp.type === 'pressure_gauge' ||
      comp.type === 'flow_meter'
    ) {
      channels.push({
        id: `${comp.id}::pressureA`,
        compId: comp.id,
        compName: labelName,
        field: 'pressureA',
        label: `${labelName} · Pressure (bar)`,
        unit: 'bar',
        minRange: 0,
        maxRange: 150,
      });
      if (comp.type === 'flow_meter' || PRESSURE_SOURCE_TYPES.has(comp.type)) {
        channels.push({
          id: `${comp.id}::flowRate`,
          compId: comp.id,
          compName: labelName,
          field: 'flowRate',
          label: `${labelName} · Flow (L/min)`,
          unit: 'L/min',
          minRange: 0,
          maxRange: 60,
        });
      }
    }
  }

  return channels;
}

/** Computes a scalar channel map at exact snapshot state (non-subsampled baseline). */
export function extractScopeValues(
  components: CircuitComponent[],
  snapshot: SimulationSnapshot
): Record<string, number> {
  const out: Record<string, number> = {};

  for (const comp of components) {
    const st = snapshot.componentStates[comp.id];
    if (!st) continue;

    if (comp.type === 'ac_source') {
      out[`${comp.id}::instantV`] = st.instantVoltage ?? st.voltage ?? 0;
      out[`${comp.id}::currentA`] = st.currentA ?? 0;
    } else if (comp.type === 'three_phase_source') {
      out[`${comp.id}::phase_L1`] = st.phaseVoltages?.L1 ?? 0;
      out[`${comp.id}::phase_L2`] = st.phaseVoltages?.L2 ?? 0;
      out[`${comp.id}::phase_L3`] = st.phaseVoltages?.L3 ?? 0;
    } else if (
      comp.type === 'dc_supply' ||
      comp.type === 'battery' ||
      comp.type === 'rail_24v' ||
      comp.type === 'current_source' ||
      comp.type === 'buck_converter' ||
      comp.type === 'vfd_drive'
    ) {
      out[`${comp.id}::voltage`] = st.voltage ?? 0;
      out[`${comp.id}::currentA`] = st.currentA ?? 0;
    } else if (comp.type === 'capacitor') {
      out[`${comp.id}::capVoltage`] = st.capVoltage ?? st.voltage ?? 0;
    } else if (comp.type === 'inductor') {
      out[`${comp.id}::indCurrentA`] = st.indCurrentA ?? st.currentA ?? 0;
      out[`${comp.id}::voltage`] = st.voltage ?? 0;
    } else if (comp.type === 'bridge_rectifier') {
      out[`${comp.id}::rectVoltage`] = st.voltage ?? 0;
      out[`${comp.id}::currentA`] = st.currentA ?? 0;
    } else if (comp.type === 'transformer') {
      out[`${comp.id}::rmsVoltage`] = st.rmsVoltage ?? 0;
      out[`${comp.id}::currentA`] = st.currentA ?? 0;
    } else if (METER_TYPES.has(comp.type)) {
      out[`${comp.id}::measuredValue`] = st.measuredValue ?? st.voltage ?? st.currentA ?? 0;
    } else if (
      comp.type === 'resistor' ||
      comp.type === 'potentiometer' ||
      comp.type === 'ideal_diode' ||
      comp.type === 'diode' ||
      comp.type === 'schottky_diode' ||
      comp.type === 'zener_diode' ||
      comp.type === 'lamp' ||
      comp.type === 'led_indicator' ||
      comp.type === 'buzzer' ||
      comp.type === 'solenoid' ||
      comp.type === 'relay' ||
      comp.type === 'ssr_module' ||
      comp.type === 'circuit_breaker'
    ) {
      out[`${comp.id}::voltage`] = st.voltage ?? 0;
      out[`${comp.id}::currentA`] = st.currentA ?? 0;
    } else if (
      INDUSTRIAL_SENSOR_TYPES.has(comp.type) ||
      LIMIT_SWITCH_TYPES.has(comp.type) ||
      MCU_TYPES.has(comp.type) ||
      comp.type === 'plc_8i8o' ||
      comp.type === 'plc'
    ) {
      const mcuOutActive =
        MCU_TYPES.has(comp.type) &&
        Object.values(st.plcOutputs ?? {}).some(Boolean);
      const plcOutActive =
        comp.type === 'plc_8i8o' &&
        Object.values(st.plcOutputs ?? {}).some(Boolean);
      const high =
        Boolean(st.energized) ||
        Boolean(st.actuated) ||
        Boolean(st.logicOut) ||
        mcuOutActive ||
        plcOutActive;
      const hiV = MCU_TYPES.has(comp.type) ? (comp.type === 'mcu_arduino' ? 5 : 3.3) : 24;
      out[`${comp.id}::signalV`] = st.voltage && st.voltage > 0 ? st.voltage : high ? hiV : 0;
    } else if (CYLINDER_TYPES.has(comp.type)) {
      out[`${comp.id}::positionPct`] = (st.position ?? 0) * 100;
      out[`${comp.id}::pressureA`] = st.pressureA ?? 0;
    } else if (MOTOR_TYPES.has(comp.type)) {
      out[`${comp.id}::speed`] = st.speed ?? 0;
    } else if (
      PRESSURE_SOURCE_TYPES.has(comp.type) ||
      comp.type === 'pressure_gauge' ||
      comp.type === 'flow_meter'
    ) {
      out[`${comp.id}::pressureA`] = st.pressureA ?? st.reading ?? 0;
      if (comp.type === 'flow_meter' || PRESSURE_SOURCE_TYPES.has(comp.type)) {
        out[`${comp.id}::flowRate`] = st.flowRate ?? st.reading ?? 0;
      }
    }
  }

  return out;
}

/**
 * Generates `subSamples` (default 8 -> 400 Hz at dt = 0.02s) interpolated and analytically
 * synthesized sub-cycle samples into `buffer` so 50 Hz / 60 Hz AC waves & rectifiers draw smoothly.
 */
export function pushStepFrames(
  buffer: ScopeRingBuffer,
  prevSnapshot: SimulationSnapshot | null,
  snapshot: SimulationSnapshot,
  components: CircuitComponent[],
  dt = 0.02,
  subSamples = 8
): void {
  const prevVals = prevSnapshot ? extractScopeValues(components, prevSnapshot) : {};
  const currVals = extractScopeValues(components, snapshot);
  const keys = Object.keys(currVals);

  // Detect highest active AC carrier for bridge_rectifier pulsation synthesis when mains > 10 Hz
  let activeMainsAc: { freqHz: number; vPeak: number } | null = null;
  let activeCapUf = 0;
  for (const c of components) {
    const st = snapshot.componentStates[c.id];
    if (c.type === 'ac_source' && st && !st.shortCircuit && c.properties.running !== false) {
      const f = Math.max(0.1, Number(c.properties.freq_hz ?? 50));
      const vRms = Math.max(0, Number(c.properties.voltage ?? 24));
      if (vRms > 0 && (!activeMainsAc || vRms > activeMainsAc.vPeak)) {
        activeMainsAc = { freqHz: f, vPeak: vRms * Math.SQRT2 };
      }
    } else if (c.type === 'capacitor' && st && Math.abs(st.capVoltage ?? 0) > 0.2) {
      activeCapUf = Math.max(activeCapUf, Number(c.properties.capacitance_uf ?? 1000));
    }
  }

  const effectiveSubs = prevSnapshot && snapshot.time > prevSnapshot.time ? Math.max(1, subSamples) : 1;
  const tStart = prevSnapshot ? prevSnapshot.time : Math.max(0, snapshot.time - dt);
  const stepSpan = Math.max(1e-5, snapshot.time - tStart);

  for (let s = 1; s <= effectiveSubs; s++) {
    const frac = effectiveSubs === 1 ? 1 : s / effectiveSubs;
    const tSub = Number((tStart + stepSpan * frac).toFixed(5));
    const values: Record<string, number> = {};

    for (const key of keys) {
      const a = prevVals[key] ?? currVals[key];
      const b = currVals[key];
      values[key] = a + (b - a) * frac;
    }

    // Analytical high-frequency waveforms for AC, 3-Phase, VFD & Full-Wave Bridge Rectifiers
    for (const comp of components) {
      const st = snapshot.componentStates[comp.id];
      if (!st) continue;

      if (comp.type === 'ac_source') {
        const on = comp.properties.running !== false && !st.shortCircuit;
        const vRms = on ? Math.max(0, Number(comp.properties.voltage ?? 24)) : 0;
        const freqHz = Math.max(0.1, Number(comp.properties.freq_hz ?? 50));
        const waveform = String(comp.properties.waveform ?? 'sine');
        const peak = waveform === 'square' ? vRms : vRms * Math.SQRT2;
        values[`${comp.id}::instantV`] = on ? peak * evalAcWaveNormalized(waveform, 2 * Math.PI * freqHz * tSub) : 0;
      } else if (comp.type === 'three_phase_source') {
        const on = comp.properties.running !== false && !st.shortCircuit;
        const vLL = on ? Math.max(0, Number(comp.properties.voltage ?? 400)) : 0;
        const vPhasePeak = (vLL / Math.sqrt(3)) * Math.SQRT2;
        const freqHz = Math.max(0.1, Number(comp.properties.freq_hz ?? 50));
        const base = 2 * Math.PI * freqHz * tSub;
        values[`${comp.id}::phase_L1`] = on ? vPhasePeak * Math.sin(base) : 0;
        values[`${comp.id}::phase_L2`] = on ? vPhasePeak * Math.sin(base - (2 * Math.PI) / 3) : 0;
        values[`${comp.id}::phase_L3`] = on ? vPhasePeak * Math.sin(base - (4 * Math.PI) / 3) : 0;
      } else if (comp.type === 'vfd_drive') {
        const on = Boolean(st.energized);
        const vRms = on ? Math.max(0, st.rmsVoltage ?? Number(comp.properties.voltage ?? 230)) : 0;
        const freqHz = Math.max(0.5, st.freqHz ?? Number(comp.properties.freq_hz ?? 50));
        values[`${comp.id}::voltage`] = on ? vRms * Math.SQRT2 * Math.sin(2 * Math.PI * freqHz * tSub) : 0;
      } else if (comp.type === 'bridge_rectifier' && activeMainsAc && activeMainsAc.freqHz > 10) {
        const baseOut = st.voltage ?? 0;
        if (baseOut > 0.2) {
          const vf = Math.max(0.2, Number(comp.properties.vf ?? 1.4));
          const fullWave = Math.max(
            0,
            activeMainsAc.vPeak * Math.abs(Math.sin(2 * Math.PI * activeMainsAc.freqHz * tSub)) - vf
          );
          const smoothBlend = activeCapUf > 0 ? Math.min(0.92, activeCapUf / 1100) : 0.1;
          values[`${comp.id}::rectVoltage`] = baseOut * smoothBlend + fullWave * (1 - smoothBlend);
        }
      }
    }

    buffer.push({ t: tSub, values });
  }
}

/** Finds sample index matching rising or falling trigger crossing near recent end of capture. */
export function findTriggerIndex(
  frames: ScopeSampleFrame[],
  channelKey: string,
  level: number,
  edge: ScopeTriggerEdge,
  windowFrames: number
): number | null {
  if (frames.length < 3) return null;
  const searchStart = Math.max(1, frames.length - Math.max(4, Math.floor(windowFrames * 0.85)));
  for (let i = frames.length - 1; i >= searchStart; i--) {
    const prev = frames[i - 1].values[channelKey];
    const curr = frames[i].values[channelKey];
    if (prev === undefined || curr === undefined) continue;
    if (edge === 'rising' && prev < level && curr >= level) return i;
    if (edge === 'falling' && prev > level && curr <= level) return i;
  }
  return null;
}

/** Computes Min, Max, Vpp, Avg, True RMS, and zero/mid-crossing Frequency in Hz. */
export function computeChannelStats(
  frames: ScopeSampleFrame[],
  channelKey: string
): ChannelStats | null {
  if (frames.length === 0) return null;
  let min = Infinity;
  let max = -Infinity;
  let sum = 0;
  let sqSum = 0;
  let count = 0;
  let latest = 0;

  for (const frame of frames) {
    const v = frame.values[channelKey];
    if (v === undefined || !Number.isFinite(v)) continue;
    if (v < min) min = v;
    if (v > max) max = v;
    sum += v;
    sqSum += v * v;
    latest = v;
    count++;
  }

  if (count === 0) return null;
  const avg = sum / count;
  const rms = Math.sqrt(sqSum / count);
  const vpp = max - min;

  // Estimate frequency using rising crossings of the waveform midpoint (hysteresis >= 4% Vpp)
  let freqHz = 0;
  if (vpp > 1e-4 && count >= 4) {
    const mid = (min + max) / 2;
    const hyst = vpp * 0.05;
    let armed = false;
    const crossings: number[] = [];

    for (const frame of frames) {
      const v = frame.values[channelKey];
      if (v === undefined || !Number.isFinite(v)) continue;
      if (!armed && v <= mid - hyst) {
        armed = true;
      } else if (armed && v >= mid + hyst) {
        crossings.push(frame.t);
        armed = false;
      }
    }

    if (crossings.length >= 2) {
      const span = crossings[crossings.length - 1] - crossings[0];
      if (span > 1e-6) {
        freqHz = (crossings.length - 1) / span;
      }
    }
  }

  return {
    min,
    max,
    vpp,
    avg,
    rms,
    freqHz,
    latest,
    count,
  };
}
