import {
  CircuitComponent,
  CircuitConnection,
  ScopeProbeMarker,
  ScopeProbeMetric,
  SimulationSnapshot,
} from '../types/circuit';
import {
  CYLINDER_TYPES,
  DIGITAL_TYPES,
  ELECTRICAL_TYPES,
  GAUGE_TYPES,
  INDUSTRIAL_SENSOR_TYPES,
  LIMIT_SWITCH_TYPES,
  MCU_TYPES,
  METER_TYPES,
  MOTOR_TYPES,
  PRESSURE_SOURCE_TYPES,
} from '../symbols/catalog';
import { getMcuBoardSpec } from './mcuEngine';
import { simulatePvInverter } from './pvInverterAnalysis';

export interface ScopeChannelOption {
  id: string;
  compId: string;
  compName: string;
  field: string;
  label: string;
  unit: string;
  minRange: number;
  maxRange: number;
  probeId?: string;
  connId?: string | null;
  metric?: ScopeProbeMetric;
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
  if (waveform === 'sawtooth') {
    const p = wrapped / twoPi;
    return p * 2 - 1;
  }
  return Math.sin(wrapped);
}

export function getScopeMetricMeta(metric: ScopeProbeMetric): {
  unit: string;
  minRange: number;
  maxRange: number;
} {
  switch (metric) {
    case 'current':
      return { unit: 'A', minRange: -2, maxRange: 5 };
    case 'pressure':
      return { unit: 'bar', minRange: 0, maxRange: 150 };
    case 'flow':
      return { unit: 'L/min', minRange: 0, maxRange: 60 };
    case 'voltage':
    default:
      return { unit: 'V', minRange: -30, maxRange: 30 };
  }
}

/**
 * Dynamically enumerates every probeable wire marker and component signal
 * (voltage, current, power, sensor logic, pressure, speed, or cylinder stroke).
 */
export function discoverScopeChannels(
  components: CircuitComponent[],
  snapshot?: SimulationSnapshot | null,
  connections: CircuitConnection[] = [],
  probes: ScopeProbeMarker[] = []
): ScopeChannelOption[] {
  const channels: ScopeChannelOption[] = [];
  const compById = new Map(components.map((c) => [c.id, c]));
  const connById = new Map(connections.map((c) => [c.id, c]));

  // 1. User-placed wire probe markers (isolate individual wires)
  for (const probe of probes) {
    const conn = probe.connId ? connById.get(probe.connId) : undefined;
    const metricMeta = getScopeMetricMeta(probe.metric);
    const cs = conn ? snapshot?.connectionStates[conn.id] : undefined;
    let minRange = metricMeta.minRange;
    let maxRange = metricMeta.maxRange;

    if (probe.metric === 'voltage' && cs?.rmsVoltage && cs.rmsVoltage > 1) {
      const bound = Math.max(10, Math.ceil(cs.rmsVoltage * 1.6));
      minRange = -bound;
      maxRange = bound;
    }

    let desc = 'Unclipped (drag to wire)';
    if (conn) {
      const fromName = compById.get(conn.from_component)?.name ?? conn.from_component;
      const toName = compById.get(conn.to_component)?.name ?? conn.to_component;
      desc = `${fromName}:${conn.from_port} → ${toName}:${conn.to_port}`;
    }

    channels.push({
      id: `probe::${probe.id}`,
      compId: probe.id,
      compName: `${probe.label} Wire`,
      field: `probe_${probe.metric}`,
      label: `${probe.label} · ${desc} (${metricMeta.unit})`,
      unit: metricMeta.unit,
      minRange,
      maxRange,
      probeId: probe.id,
      connId: probe.connId,
      metric: probe.metric,
    });
  }

  for (const comp of components) {
    const labelName = comp.name || comp.type;
    const st = snapshot?.componentStates[comp.id];

    if (comp.type === 'ac_source' || comp.type === 'function_generator') {
      const vRef =
        comp.type === 'function_generator'
          ? Math.max(5, Number(comp.properties.amplitude_v ?? 5) + Math.abs(Number(comp.properties.offset_v ?? 0)))
          : Math.max(5, Number(comp.properties.voltage ?? 24));
      const bound = Math.max(10, Math.ceil(vRef * 1.6));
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
    } else if (comp.type === 'oscilloscope_2ch') {
      const hasPv = components.some(
        (c) => c.type === 'vfd_drive' && String(c.properties.inverter_mode ?? '') === 'spwm_full_bridge'
      );
      const bound = hasPv
        ? Math.max(480, Math.ceil(Math.max(Math.abs(st?.portVoltages?.CH1 ?? 0), Math.abs(st?.voltage ?? 400)) * 1.2))
        : Math.max(20, Math.ceil(Math.max(Math.abs(st?.portVoltages?.CH1 ?? 0), Math.abs(st?.portVoltages?.CH2 ?? 0)) * 1.35));
      channels.push({
        id: `${comp.id}::ch1`,
        compId: comp.id,
        compName: labelName,
        field: 'ch1',
        label: `${labelName} · CH1 (V)`,
        unit: 'V',
        minRange: -bound,
        maxRange: bound,
      });
      channels.push({
        id: `${comp.id}::ch2`,
        compId: comp.id,
        compName: labelName,
        field: 'ch2',
        label: `${labelName} · CH2 (V)`,
        unit: 'V',
        minRange: -bound,
        maxRange: bound,
      });
    } else if (comp.type === 'opamp_741' || comp.type === 'opamp_lm358' || comp.type === 'inst_amp_ina128' || comp.type === 'dac_4bit') {
      channels.push({
        id: `${comp.id}::voltage`,
        compId: comp.id,
        compName: labelName,
        field: 'voltage',
        label: `${labelName} · Out (V)`,
        unit: 'V',
        minRange: -20,
        maxRange: 20,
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
      const isSpwmPv =
        comp.type === 'vfd_drive' &&
        String(comp.properties.inverter_mode ?? '') === 'spwm_full_bridge';
      if (isSpwmPv) {
        const vBound = Math.max(450, Math.ceil(Number(st?.pvInverterMetrics?.vdc ?? comp.properties.dc_bus_v ?? 400) * 1.15));
        channels.push({
          id: `${comp.id}::vInv`,
          compId: comp.id,
          compName: labelName,
          field: 'vInv',
          label: `${labelName} · Vinv Pre-Filter (V)`,
          unit: 'V',
          minRange: -vBound,
          maxRange: vBound,
        });
        channels.push({
          id: `${comp.id}::voltage`,
          compId: comp.id,
          compName: labelName,
          field: 'voltage',
          label: `${labelName} · Vo Load Voltage (V)`,
          unit: 'V',
          minRange: -vBound,
          maxRange: vBound,
        });
        channels.push({
          id: `${comp.id}::currentA`,
          compId: comp.id,
          compName: labelName,
          field: 'currentA',
          label: `${labelName} · Iload Current (A)`,
          unit: 'A',
          minRange: -20,
          maxRange: 20,
        });
        for (const [gKey, gDesc] of [
          ['g1', 'G1 Gate Q1 (V)'],
          ['g4', 'G4 Gate Q4 (V)'],
          ['g3', 'G3 Gate Q3 (V)'],
          ['g2', 'G2 Gate Q2 (V)'],
        ] as const) {
          channels.push({
            id: `${comp.id}::${gKey}`,
            compId: comp.id,
            compName: labelName,
            field: gKey,
            label: `${labelName} · ${gDesc}`,
            unit: 'V',
            minRange: -1,
            maxRange: 17,
          });
        }
      } else {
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
      }
    } else if (comp.type === 'capacitor' || comp.type === 'cap_electrolytic' || comp.type === 'cap_variable') {
      const rated = Math.max(12, Number(comp.properties.rated_v ?? comp.properties.voltage_rating ?? 50));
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
      comp.type === 'plc_16i16o' ||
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
      GAUGE_TYPES.has(comp.type) ||
      comp.type === 'flow_meter'
    ) {
      const isTemp = comp.type === 'hyd_temp_gauge';
      channels.push({
        id: `${comp.id}::pressureA`,
        compId: comp.id,
        compName: labelName,
        field: 'pressureA',
        label: isTemp ? `${labelName} · Temp (°C)` : `${labelName} · Pressure (bar)`,
        unit: isTemp ? '°C' : 'bar',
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
    } else if (ELECTRICAL_TYPES.has(comp.type) || DIGITAL_TYPES.has(comp.type)) {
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
        minRange: -5,
        maxRange: 5,
      });
    } else {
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

  return channels;
}

/** Extracts isolated physical quantity from the snapped connection state for a wire probe. */
export function extractWireProbeValue(
  probe: ScopeProbeMarker,
  snapshot: SimulationSnapshot,
  connections: CircuitConnection[] = [],
  compMap?: Map<string, CircuitComponent>
): number {
  if (!probe.connId) return 0;
  const cs = snapshot.connectionStates[probe.connId];
  if (probe.metric === 'pressure') {
    return cs?.pressureBar ?? 0;
  }
  if (probe.metric === 'flow') {
    return cs?.flowLpm ?? 0;
  }
  if (probe.metric === 'current') {
    return cs?.currentA ?? 0;
  }
  // Electrical / digital wire voltage
  if (cs?.voltage !== undefined) {
    return cs.voltage;
  }
  const conn = connections.find((c) => c.id === probe.connId);
  if (conn && compMap) {
    const fc = compMap.get(conn.from_component);
    const tc = compMap.get(conn.to_component);
    const fSt = fc ? snapshot.componentStates[fc.id] : undefined;
    const tSt = tc ? snapshot.componentStates[tc.id] : undefined;
    if (fSt?.portVoltages?.[conn.from_port] !== undefined) {
      return fSt.portVoltages[conn.from_port];
    }
    if (tSt?.portVoltages?.[conn.to_port] !== undefined) {
      return tSt.portVoltages[conn.to_port];
    }
    if (fSt?.voltage !== undefined) return fSt.voltage;
    if (tSt?.voltage !== undefined) return tSt.voltage;
  }
  return 0;
}

/** Computes a scalar channel map at exact snapshot state (non-subsampled baseline). */
export function extractScopeValues(
  components: CircuitComponent[],
  snapshot: SimulationSnapshot,
  connections: CircuitConnection[] = [],
  probes: ScopeProbeMarker[] = []
): Record<string, number> {
  const out: Record<string, number> = {};
  const compMap = new Map(components.map((c) => [c.id, c]));

  for (const probe of probes) {
    out[`probe::${probe.id}`] = extractWireProbeValue(probe, snapshot, connections, compMap);
  }

  for (const comp of components) {
    const st = snapshot.componentStates[comp.id];
    if (!st) continue;

    if (comp.type === 'ac_source' || comp.type === 'function_generator') {
      out[`${comp.id}::instantV`] = st.instantVoltage ?? st.voltage ?? 0;
      out[`${comp.id}::currentA`] = st.currentA ?? 0;
    } else if (comp.type === 'oscilloscope_2ch') {
      out[`${comp.id}::ch1`] = st.portVoltages?.CH1 ?? st.voltage ?? 0;
      out[`${comp.id}::ch2`] = st.portVoltages?.CH2 ?? 0;
    } else if (comp.type === 'opamp_741' || comp.type === 'opamp_lm358' || comp.type === 'inst_amp_ina128' || comp.type === 'dac_4bit') {
      out[`${comp.id}::voltage`] = st.voltage ?? 0;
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
      if (comp.type === 'vfd_drive' && st.pvInverterMetrics) {
        const pm = st.pvInverterMetrics;
        const pvRes = simulatePvInverter({
          vdc: pm.vdc,
          f1Hz: pm.f1Hz,
          fsHz: pm.fsHz,
          deadTimeUs: pm.deadTimeUs,
          ma: pm.ma,
          scheme: pm.scheme,
          filterEnabled: pm.filterEnabled,
          filterCConnected: pm.filterCConnected,
          loadOpen: pm.loadOpen,
          filterL_mH: pm.filterL_mH,
          filterC_uF: pm.filterC_uF,
          loadMode: pm.loadMode,
          loadA_R_ohm: pm.loadMode === 'A' ? pm.loadR_ohm : 26.45,
          loadB_R_ohm: pm.loadMode === 'B' ? pm.loadR_ohm : 20,
          loadB_L_mH: pm.loadMode === 'B' ? pm.loadL_mH : 35,
          tSimSec: pm.tSimSec,
        });
        const pt = pvRes.sampleAtTime(snapshot.time);
        out[`${comp.id}::vInv`] = pt.vInv;
        out[`${comp.id}::voltage`] = pt.vOut;
        out[`${comp.id}::currentA`] = pt.iLoad;
        out[`${comp.id}::g1`] = pt.g1;
        out[`${comp.id}::g4`] = pt.g4;
        out[`${comp.id}::g3`] = pt.g3;
        out[`${comp.id}::g2`] = pt.g2;
      } else {
        out[`${comp.id}::voltage`] = st.voltage ?? 0;
        out[`${comp.id}::currentA`] = st.currentA ?? 0;
      }
    } else if (comp.type === 'capacitor' || comp.type === 'cap_electrolytic' || comp.type === 'cap_variable') {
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
      comp.type === 'plc_16i16o' ||
      comp.type === 'plc'
    ) {
      const mcuOutActive =
        MCU_TYPES.has(comp.type) &&
        Object.values(st.plcOutputs ?? {}).some(Boolean);
      const plcOutActive =
        (comp.type === 'plc_8i8o' || comp.type === 'plc_16i16o') &&
        Object.values(st.plcOutputs ?? {}).some(Boolean);
      const high =
        Boolean(st.energized) ||
        Boolean(st.actuated) ||
        Boolean(st.logicOut) ||
        mcuOutActive ||
        plcOutActive;
      const hiV = MCU_TYPES.has(comp.type) ? (getMcuBoardSpec(comp.type)?.logicVoltage ?? 3.3) : 24;
      out[`${comp.id}::signalV`] = st.voltage && st.voltage > 0 ? st.voltage : high ? hiV : 0;
    } else if (CYLINDER_TYPES.has(comp.type)) {
      out[`${comp.id}::positionPct`] = (st.position ?? 0) * 100;
      out[`${comp.id}::pressureA`] = st.pressureA ?? 0;
    } else if (MOTOR_TYPES.has(comp.type)) {
      out[`${comp.id}::speed`] = st.speed ?? 0;
    } else if (
      PRESSURE_SOURCE_TYPES.has(comp.type) ||
      GAUGE_TYPES.has(comp.type) ||
      comp.type === 'flow_meter'
    ) {
      out[`${comp.id}::pressureA`] = st.pressureA ?? st.reading ?? 0;
      if (comp.type === 'flow_meter' || PRESSURE_SOURCE_TYPES.has(comp.type)) {
        out[`${comp.id}::flowRate`] = st.flowRate ?? st.reading ?? 0;
      }
    } else if (ELECTRICAL_TYPES.has(comp.type) || DIGITAL_TYPES.has(comp.type)) {
      out[`${comp.id}::voltage`] =
        st.measuredValue ?? st.instantVoltage ?? st.voltage ?? (st.logicOut ? 5 : 0);
      out[`${comp.id}::currentA`] = st.currentA ?? 0;
    } else {
      out[`${comp.id}::pressureA`] = st.pressureA ?? st.reading ?? 0;
      out[`${comp.id}::flowRate`] = st.flowRate ?? 0;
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
  subSamples = 8,
  connections: CircuitConnection[] = [],
  probes: ScopeProbeMarker[] = []
): void {
  const prevVals = prevSnapshot
    ? extractScopeValues(components, prevSnapshot, connections, probes)
    : {};
  const currVals = extractScopeValues(components, snapshot, connections, probes);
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

  // Pre-resolve any cached SPWM PV inverter waveform tables for high-rate sub-cycle trace synthesis
  const pvWaveformByComp = new Map<string, ReturnType<typeof simulatePvInverter>>();
  for (const c of components) {
    const st = snapshot.componentStates[c.id];
    if (c.type === 'vfd_drive' && st?.pvInverterMetrics) {
      const pm = st.pvInverterMetrics;
      pvWaveformByComp.set(
        c.id,
        simulatePvInverter({
          vdc: pm.vdc,
          f1Hz: pm.f1Hz,
          fsHz: pm.fsHz,
          deadTimeUs: pm.deadTimeUs,
          ma: pm.ma,
          scheme: pm.scheme,
          filterEnabled: pm.filterEnabled,
          filterCConnected: pm.filterCConnected,
          loadOpen: pm.loadOpen,
          filterL_mH: pm.filterL_mH,
          filterC_uF: pm.filterC_uF,
          loadMode: pm.loadMode,
          loadA_R_ohm: pm.loadMode === 'A' ? pm.loadR_ohm : 26.45,
          loadB_R_ohm: pm.loadMode === 'B' ? pm.loadR_ohm : 20,
          loadB_L_mH: pm.loadMode === 'B' ? pm.loadL_mH : 35,
          tSimSec: pm.tSimSec,
        })
      );
    }
  }
  const primaryPvRes = pvWaveformByComp.values().next().value ?? null;

  const hasSpwmPv = pvWaveformByComp.size > 0;
  const effectiveSubs =
    prevSnapshot && snapshot.time > prevSnapshot.time
      ? Math.max(1, hasSpwmPv ? Math.max(subSamples, 800) : subSamples)
      : 1;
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

    // Analytical high-frequency waveforms for AC, 3-Phase, VFD, SPWM PV Inverter & Bridge Rectifiers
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
      } else if (comp.type === 'function_generator') {
        const on = comp.properties.running !== false && !st.shortCircuit;
        const amp = on ? Math.max(0, Number(comp.properties.amplitude_v ?? 5)) : 0;
        const offset = on ? Number(comp.properties.offset_v ?? 0) : 0;
        const freqHz = Math.max(0.1, Number(comp.properties.freq_hz ?? 2));
        const waveform = String(comp.properties.waveform ?? 'sine');
        values[`${comp.id}::instantV`] = on
          ? offset + amp * evalAcWaveNormalized(waveform, 2 * Math.PI * freqHz * tSub)
          : 0;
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
        const pvRes = pvWaveformByComp.get(comp.id);
        if (pvRes) {
          const pt = pvRes.sampleAtTime(tSub);
          values[`${comp.id}::vInv`] = pt.vInv;
          values[`${comp.id}::voltage`] = pt.vOut;
          values[`${comp.id}::currentA`] = pt.iLoad;
          values[`${comp.id}::g1`] = pt.g1;
          values[`${comp.id}::g4`] = pt.g4;
          values[`${comp.id}::g3`] = pt.g3;
          values[`${comp.id}::g2`] = pt.g2;
        } else {
          const on = Boolean(st.energized);
          const vRms = on ? Math.max(0, st.rmsVoltage ?? Number(comp.properties.voltage ?? 230)) : 0;
          const freqHz = Math.max(0.5, st.freqHz ?? Number(comp.properties.freq_hz ?? 50));
          values[`${comp.id}::voltage`] = on ? vRms * Math.SQRT2 * Math.sin(2 * Math.PI * freqHz * tSub) : 0;
        }
      } else if (comp.type === 'oscilloscope_2ch' && primaryPvRes && st.energized) {
        const pt = primaryPvRes.sampleAtTime(tSub);
        values[`${comp.id}::ch1`] = pt.vInv;
        values[`${comp.id}::ch2`] = pt.vOut;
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

    // Analytical high-frequency waveforms for user wire probes clipped onto >10 Hz AC nets
    for (const probe of probes) {
      if (!probe.connId || probe.metric !== 'voltage') continue;
      const cs = snapshot.connectionStates[probe.connId];
      if (cs?.rmsVoltage && cs.rmsVoltage > 0.05 && cs.freqHz && cs.freqHz > 10) {
        const waveform = cs.waveform ?? 'sine';
        const peak = waveform === 'square' ? cs.rmsVoltage : cs.rmsVoltage * Math.SQRT2;
        const phaseOffset = ((cs.phaseDeg ?? 0) * Math.PI) / 180;
        values[`probe::${probe.id}`] =
          peak * evalAcWaveNormalized(waveform, 2 * Math.PI * cs.freqHz * tSub + phaseOffset);
      }
    }

    buffer.push({ t: tSub, values });
  }
}

function escapeCsvCell(text: string): string {
  if (/[",\n\r]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

/**
 * Serializes a single Simulation Scope channel's time-series frames into RFC-4180 CSV text
 * (`time_s,<signal label>`). Pure TypeScript helper with zero DOM dependencies.
 */
export function buildScopeChannelCsv(
  frames: ScopeSampleFrame[],
  channelId: string,
  channelLabel?: string,
  unit?: string
): string {
  const baseLabel = (channelLabel || channelId || 'signal').trim();
  const headerCol =
    unit && !baseLabel.includes(`(${unit})`) ? `${baseLabel} (${unit})` : baseLabel;
  const lines: string[] = [`time_s,${escapeCsvCell(headerCol)}`];

  for (const frame of frames) {
    const val = frame.values[channelId];
    if (val === undefined || !Number.isFinite(val)) continue;
    lines.push(`${frame.t.toFixed(5)},${val.toFixed(6)}`);
  }

  return `${lines.join('\n')}\n`;
}

export interface StabilizedTriggerWindow {
  tMin: number;
  tMax: number;
  trigT: number | null;
  triggered: boolean;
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

/**
 * Anchors the oscilloscope time window (`[tMin, tMax]`) to a sub-sample interpolated
 * rising or falling edge crossing at 30% horizontal division (`preTrigger = 0.3 * windowSec`).
 * Eliminates horizontal phase jitter on periodic AC, PWM, and MCU blink waveforms.
 */
export function resolveStabilizedTriggerWindow(
  frames: ScopeSampleFrame[],
  channelKey: string,
  level: number,
  edge: ScopeTriggerEdge,
  windowSec: number,
  mode: ScopeTriggerMode = 'auto'
): StabilizedTriggerWindow {
  if (frames.length === 0) {
    return { tMin: 0, tMax: windowSec, trigT: null, triggered: false };
  }

  const latestT = frames[frames.length - 1].t;
  const preTriggerSec = windowSec * 0.3;
  const postTriggerSec = windowSec * 0.7;

  if (!channelKey || frames.length < 2) {
    return { tMin: latestT - windowSec, tMax: latestT, trigT: null, triggered: false };
  }

  const minSearchT = latestT - windowSec * 1.75;
  let fallbackLatestCross: number | null = null;

  for (let i = frames.length - 1; i >= 1; i--) {
    const fCurr = frames[i];
    const fPrev = frames[i - 1];
    if (fCurr.t < minSearchT) break;

    const prev = fPrev.values[channelKey];
    const curr = fCurr.values[channelKey];
    if (prev === undefined || curr === undefined) continue;
    if (!Number.isFinite(prev) || !Number.isFinite(curr)) continue;

    const crossed =
      (edge === 'rising' && prev < level && curr >= level) ||
      (edge === 'falling' && prev > level && curr <= level);
    if (!crossed) continue;

    const denom = curr - prev;
    const frac =
      Math.abs(denom) > 1e-9 ? Math.max(0, Math.min(1, (level - prev) / denom)) : 0.5;
    const tCross = fPrev.t + frac * (fCurr.t - fPrev.t);

    if (latestT - tCross >= postTriggerSec * 0.96) {
      return {
        tMin: tCross - preTriggerSec,
        tMax: tCross + postTriggerSec,
        trigT: tCross,
        triggered: true,
      };
    }

    if (fallbackLatestCross === null && latestT - tCross <= windowSec) {
      fallbackLatestCross = tCross;
    }
  }

  if (fallbackLatestCross !== null) {
    return {
      tMin: fallbackLatestCross - preTriggerSec,
      tMax: fallbackLatestCross + postTriggerSec,
      trigT: fallbackLatestCross,
      triggered: true,
    };
  }

  void mode;
  return { tMin: latestT - windowSec, tMax: latestT, trigT: null, triggered: false };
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

export type ScopeLayoutMode = 'stacked' | 'overlay' | 'fft';

export interface ScopePlotLane {
  slotIdx: number;
  laneIndex: number;
  laneCount: number;
  top: number;
  height: number;
  centerY: number;
  divisionsY: number;
}

export interface ScopeSlotYRange {
  scalePerDiv: number;
  centerVal: number;
  sharedGroup: boolean;
}

const DEFAULT_SCALE_OPTIONS = [0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000] as const;

export function pickNiceScalePerDiv(
  span: number,
  scaleOptions: readonly number[] = DEFAULT_SCALE_OPTIONS
): number {
  const target = Math.max(0.02, span / 6.2);
  for (const opt of scaleOptions) {
    if (opt >= target) return opt;
  }
  return scaleOptions[scaleOptions.length - 1] ?? 1000;
}

/**
 * Computes vertical plot lane geometry for each active scope channel slot.
 * - `overlay`: all enabled channels share the unified `0..canvasHeight` coordinate frame (8 divisions).
 * - `stacked`: divides `canvasHeight` evenly into one dedicated swimlane per enabled channel.
 */
export function computeScopePlotLanes(
  enabledSlotIndices: ReadonlyArray<number>,
  canvasHeight: number,
  layoutMode: ScopeLayoutMode
): ScopePlotLane[] {
  const count = enabledSlotIndices.length;
  if (count === 0 || canvasHeight <= 0) return [];

  if (layoutMode !== 'stacked') {
    return enabledSlotIndices.map((slotIdx) => ({
      slotIdx,
      laneIndex: 0,
      laneCount: 1,
      top: 0,
      height: canvasHeight,
      centerY: canvasHeight / 2,
      divisionsY: 8,
    }));
  }

  const laneH = canvasHeight / count;
  return enabledSlotIndices.map((slotIdx, laneIndex) => {
    const top = laneIndex * laneH;
    return {
      slotIdx,
      laneIndex,
      laneCount: count,
      top,
      height: laneH,
      centerY: top + laneH / 2,
      divisionsY: 8,
    };
  });
}

/** Converts a physical signal value into canvas pixel Y inside a given ScopePlotLane. */
export function valueToScopeLaneY(
  value: number,
  centerVal: number,
  scalePerDiv: number,
  offsetDiv: number,
  lane: Pick<ScopePlotLane, 'centerY' | 'height' | 'divisionsY'>
): number {
  const safeScale = Math.max(1e-6, scalePerDiv);
  const divFromCenter = (value - centerVal) / safeScale + offsetDiv;
  return lane.centerY - divFromCenter * (lane.height / lane.divisionsY);
}

/**
 * Resolves per-slot vertical scale and center value.
 * In `overlay` mode, auto-scaled channels sharing the same physical unit and compatible magnitude
 * share a unified Y scale so users can compare signal relationships directly on one grid.
 */
export function resolveScopeSlotYRanges(
  slots: ReadonlyArray<{
    enabled: boolean;
    channelId: string;
    autoScale: boolean;
    scalePerDiv: number;
  }>,
  statsBySlot: ReadonlyArray<ChannelStats | null>,
  channelMap: ReadonlyMap<string, ScopeChannelOption>,
  layoutMode: ScopeLayoutMode,
  scaleOptions: readonly number[] = DEFAULT_SCALE_OPTIONS
): ScopeSlotYRange[] {
  const singleRanges: ScopeSlotYRange[] = slots.map((slot, idx) => {
    const stats = statsBySlot[idx] ?? null;
    const chMeta = channelMap.get(slot.channelId);
    if (slot.autoScale) {
      if (stats && stats.count > 0) {
        const center = (stats.max + stats.min) / 2;
        const span =
          stats.vpp > 1e-4
            ? Math.max(0.15, stats.vpp * 1.35)
            : Math.max(1, Math.abs(stats.max) * 0.4);
        const scale = pickNiceScalePerDiv(span, scaleOptions);
        return {
          scalePerDiv: scale,
          centerVal: Math.abs(stats.min) < 0.05 && stats.min >= 0 ? scale * 3 : center,
          sharedGroup: false,
        };
      }
      if (chMeta) {
        const span = Math.max(2, chMeta.maxRange - chMeta.minRange);
        return {
          scalePerDiv: pickNiceScalePerDiv(span, scaleOptions),
          centerVal: (chMeta.maxRange + chMeta.minRange) / 2,
          sharedGroup: false,
        };
      }
    }
    return {
      scalePerDiv: slot.scalePerDiv,
      centerVal: 0,
      sharedGroup: false,
    };
  });

  if (layoutMode !== 'overlay') {
    return singleRanges;
  }

  const byUnit = new Map<string, number[]>();
  slots.forEach((slot, idx) => {
    if (!slot.enabled || !slot.channelId || !slot.autoScale) return;
    const stats = statsBySlot[idx];
    if (!stats || stats.count <= 0) return;
    const unit = channelMap.get(slot.channelId)?.unit ?? '';
    const arr = byUnit.get(unit) ?? [];
    arr.push(idx);
    byUnit.set(unit, arr);
  });

  for (const groupIndices of byUnit.values()) {
    if (groupIndices.length < 2) continue;

    let minIndivSpan = Infinity;
    let maxIndivSpan = 0;
    let combinedMin = Infinity;
    let combinedMax = -Infinity;

    for (const idx of groupIndices) {
      const st = statsBySlot[idx]!;
      const indivSpan = Math.max(2, st.vpp * 1.35);
      minIndivSpan = Math.min(minIndivSpan, indivSpan);
      maxIndivSpan = Math.max(maxIndivSpan, indivSpan);
      combinedMin = Math.min(combinedMin, st.min);
      combinedMax = Math.max(combinedMax, st.max);
    }

    const effMin = combinedMin >= 0 ? Math.min(0, combinedMin) : combinedMin;
    const combinedSpan = Math.max(2, (combinedMax - effMin) * 1.35);
    const compatibleScale =
      maxIndivSpan / Math.max(1e-6, minIndivSpan) <= 6 ||
      (maxIndivSpan <= 3 && combinedSpan <= 120);

    if (!compatibleScale) continue;

    const sharedScale = pickNiceScalePerDiv(combinedSpan, scaleOptions);
    const sharedCenter =
      Math.abs(effMin) < 0.05 && effMin >= 0
        ? sharedScale * 3
        : (combinedMax + combinedMin) / 2;

    for (const idx of groupIndices) {
      singleRanges[idx] = {
        scalePerDiv: sharedScale,
        centerVal: sharedCenter,
        sharedGroup: true,
      };
    }
  }

  return singleRanges;
}

export interface FftBin {
  freqHz: number;
  magnitude: number;
  db: number;
}

export interface FftPeak {
  freqHz: number;
  magnitude: number;
  db: number;
  harmonicOrder: number | null;
}

export interface ScopeFftResult {
  channelId: string;
  sampleCount: number;
  fftSize: number;
  sampleRateHz: number;
  nyquistHz: number;
  binResolutionHz: number;
  dcSigned: number;
  dcMagnitude: number;
  fundamentalHz: number;
  fundamentalMag: number;
  thdPct: number;
  noiseFloorDb: number;
  bins: FftBin[];
  peaks: FftPeak[];
}

function radix2FftInPlace(re: Float64Array, im: Float64Array): void {
  const n = re.length;
  let j = 0;
  for (let i = 1; i < n; i++) {
    let bit = n >> 1;
    while (j & bit) {
      j ^= bit;
      bit >>= 1;
    }
    j ^= bit;
    if (i < j) {
      const tmpRe = re[i];
      re[i] = re[j];
      re[j] = tmpRe;
      const tmpIm = im[i];
      im[i] = im[j];
      im[j] = tmpIm;
    }
  }

  for (let len = 2; len <= n; len <<= 1) {
    const half = len >> 1;
    const ang = (-2 * Math.PI) / len;
    const wLenRe = Math.cos(ang);
    const wLenIm = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let wRe = 1;
      let wIm = 0;
      for (let k = 0; k < half; k++) {
        const uRe = re[i + k];
        const uIm = im[i + k];
        const vRe = re[i + k + half] * wRe - im[i + k + half] * wIm;
        const vIm = re[i + k + half] * wIm + im[i + k + half] * wRe;
        re[i + k] = uRe + vRe;
        im[i + k] = uIm + vIm;
        re[i + k + half] = uRe - vRe;
        im[i + k + half] = uIm - vIm;
        const nextWRe = wRe * wLenRe - wIm * wLenIm;
        wIm = wRe * wLenIm + wIm * wLenRe;
        wRe = nextWRe;
      }
    }
  }
}

/**
 * Computes a Hann-windowed single-sided Radix-2 FFT spectrum for a scope channel.
 * Detects fundamental frequency (with parabolic sub-bin interpolation), harmonic multiples
 * (`H2..H16`), non-harmonic noise spurs, Total Harmonic Distortion (THD %), and noise floor.
 */
export function computeScopeFft(
  frames: ReadonlyArray<ScopeSampleFrame>,
  channelKey: string,
  maxSamples = 1024
): ScopeFftResult | null {
  if (!channelKey || frames.length < 16) return null;

  // 1. Extract the most recent continuous sample stream for this channel
  const revTimes: number[] = [];
  const revVals: number[] = [];
  const rawDts: number[] = [];

  for (let i = frames.length - 1; i >= 0 && revVals.length < maxSamples; i--) {
    const f = frames[i];
    const v = f.values[channelKey];
    if (v === undefined || !Number.isFinite(v)) continue;
    if (revTimes.length > 0) {
      const dt = revTimes[revTimes.length - 1] - f.t;
      if (dt <= 0) continue;
      if (rawDts.length >= 4) {
        const refDt = rawDts[Math.floor(rawDts.length / 2)];
        if (dt > refDt * 5) break; // stop at pause/reset discontinuity
      }
      rawDts.push(dt);
    }
    revTimes.push(f.t);
    revVals.push(v);
  }

  if (revVals.length < 16 || rawDts.length === 0) return null;

  const times = revTimes.reverse();
  const vals = revVals.reverse();
  const sortedDts = [...rawDts].sort((a, b) => a - b);
  const dtMedian = Math.max(1e-5, sortedDts[Math.floor(sortedDts.length / 2)]);
  const sampleRateHz = 1 / dtMedian;
  const nyquistHz = sampleRateHz / 2;

  // 2. Resample uniformly at dtMedian onto M samples so FFT frequency bins are strictly calibrated
  const tStart = times[0];
  const tEnd = times[times.length - 1];
  const rawSpan = Math.max(dtMedian * 15, tEnd - tStart);
  const M = Math.min(maxSamples, Math.max(16, Math.round(rawSpan / dtMedian) + 1));
  const uniform = new Float64Array(M);

  let cursor = 0;
  let sum = 0;
  for (let i = 0; i < M; i++) {
    const tTarget = tStart + i * dtMedian;
    while (cursor < times.length - 2 && times[cursor + 1] < tTarget) {
      cursor++;
    }
    const t0 = times[cursor];
    const t1 = times[Math.min(times.length - 1, cursor + 1)];
    const v0 = vals[cursor];
    const v1 = vals[Math.min(vals.length - 1, cursor + 1)];
    const frac = t1 > t0 ? Math.max(0, Math.min(1, (tTarget - t0) / (t1 - t0))) : 0;
    const sample = v0 + (v1 - v0) * frac;
    uniform[i] = sample;
    sum += sample;
  }

  const dcSigned = sum / M;
  const dcMagnitude = Math.abs(dcSigned);

  // 3. Choose Radix-2 FFT size >= M (256..1024) and apply Hann window on zero-mean signal
  let fftSize = 256;
  while (fftSize < M && fftSize < 1024) {
    fftSize <<= 1;
  }
  const re = new Float64Array(fftSize);
  const im = new Float64Array(fftSize);
  let windowSum = 0;
  for (let n = 0; n < M; n++) {
    const w = M > 1 ? 0.5 * (1 - Math.cos((2 * Math.PI * n) / (M - 1))) : 1;
    re[n] = (uniform[n] - dcSigned) * w;
    windowSum += w;
  }
  const normFactor = 2 / Math.max(1e-9, windowSum);

  radix2FftInPlace(re, im);

  // 4. Single-sided magnitudes and reference peak for dB scale
  const halfBins = fftSize >> 1;
  const binResolutionHz = sampleRateHz / fftSize;
  const rawMags = new Float64Array(halfBins + 1);
  rawMags[0] = dcMagnitude;

  let acPeakMax = 0;
  for (let k = 1; k <= halfBins; k++) {
    const mag = Math.hypot(re[k], im[k]) * normFactor * (k === halfBins ? 0.5 : 1);
    rawMags[k] = mag;
    if (k >= 2 && mag > acPeakMax) {
      acPeakMax = mag;
    }
  }

  const refPeak = Math.max(1e-6, acPeakMax > 1e-5 ? acPeakMax : dcMagnitude);
  const bins: FftBin[] = new Array(halfBins + 1);
  for (let k = 0; k <= halfBins; k++) {
    const mag = rawMags[k];
    const ratio = Math.max(1e-9, mag / refPeak);
    const db = Math.max(-90, Math.min(0, 20 * Math.log10(ratio)));
    bins[k] = {
      freqHz: k * binResolutionHz,
      magnitude: mag,
      db,
    };
  }

  // 5. Detect local spectral peaks (skipping DC bin 0 & bin 1 leakage) with parabolic interpolation
  const minPeakThreshold = Math.max(acPeakMax * 0.015, 1e-5);
  const candidatePeaks: Array<{ k: number; freqHz: number; magnitude: number; db: number }> = [];

  for (let k = 2; k < halfBins; k++) {
    const mPrev = rawMags[k - 1];
    const mCurr = rawMags[k];
    const mNext = rawMags[k + 1];
    if (mCurr > minPeakThreshold && mCurr >= mPrev && mCurr >= mNext) {
      const denom = mPrev - 2 * mCurr + mNext;
      const delta = Math.abs(denom) > 1e-12 ? Math.max(-0.5, Math.min(0.5, (0.5 * (mPrev - mNext)) / denom)) : 0;
      const interpFreq = Math.max(0, (k + delta) * binResolutionHz);
      candidatePeaks.push({
        k,
        freqHz: interpFreq,
        magnitude: mCurr,
        db: bins[k].db,
      });
    }
  }

  candidatePeaks.sort((a, b) => b.magnitude - a.magnitude);
  const fundamentalPeak = candidatePeaks[0] ?? null;
  const fundamentalHz = fundamentalPeak ? fundamentalPeak.freqHz : 0;
  const fundamentalMag = fundamentalPeak ? fundamentalPeak.magnitude : 0;

  const peaks: FftPeak[] = candidatePeaks.slice(0, 8).map((p) => {
    let harmonicOrder: number | null = null;
    if (fundamentalHz > 1e-3) {
      const ratio = p.freqHz / fundamentalHz;
      const nearestHarm = Math.round(ratio);
      const tolHz = Math.max(binResolutionHz * 1.6, fundamentalHz * 0.045);
      if (nearestHarm >= 1 && nearestHarm <= 16 && Math.abs(p.freqHz - nearestHarm * fundamentalHz) <= tolHz) {
        harmonicOrder = nearestHarm;
      }
    }
    return {
      freqHz: p.freqHz,
      magnitude: p.magnitude,
      db: p.db,
      harmonicOrder,
    };
  });

  // 6. Compute THD % from harmonics 2..10 within Nyquist and median noise floor (dB)
  let sumHarmSq = 0;
  if (fundamentalHz > 1e-3 && fundamentalMag > 1e-6) {
    for (let h = 2; h <= 10; h++) {
      const fHarm = h * fundamentalHz;
      if (fHarm >= nyquistHz - binResolutionHz) break;
      const centerK = Math.round(fHarm / binResolutionHz);
      let bestMag = 0;
      for (let dk = -1; dk <= 1; dk++) {
        const idx = centerK + dk;
        if (idx >= 2 && idx <= halfBins && rawMags[idx] > bestMag) {
          bestMag = rawMags[idx];
        }
      }
      if (bestMag > minPeakThreshold) {
        sumHarmSq += bestMag * bestMag;
      }
    }
  }
  const thdPct = fundamentalMag > 1e-6 ? Math.min(200, (Math.sqrt(sumHarmSq) / fundamentalMag) * 100) : 0;

  const acDbs = bins.slice(2).map((b) => b.db).sort((a, b) => a - b);
  const noiseFloorDb = acDbs.length > 0 ? acDbs[Math.floor(acDbs.length / 2)] : -90;

  return {
    channelId: channelKey,
    sampleCount: M,
    fftSize,
    sampleRateHz,
    nyquistHz,
    binResolutionHz,
    dcSigned,
    dcMagnitude,
    fundamentalHz,
    fundamentalMag,
    thdPct,
    noiseFloorDb,
    bins,
    peaks,
  };
}

export interface ChannelPeakHold {
  min: number;
  max: number;
  count: number;
}

/**
 * Updates historical minimum and maximum signal bounds for a single channel across buffered frames.
 * Pure TypeScript helper (zero DOM/React) so peaks remain latched even after earlier frames scroll out.
 */
export function updateChannelPeakHold(
  existing: ChannelPeakHold | null | undefined,
  frames: ReadonlyArray<ScopeSampleFrame>,
  channelKey: string
): ChannelPeakHold | null {
  if (!channelKey || frames.length === 0) return existing ?? null;
  let min = existing ? existing.min : Infinity;
  let max = existing ? existing.max : -Infinity;
  let count = existing ? existing.count : 0;
  let updated = false;

  for (const frame of frames) {
    const v = frame.values[channelKey];
    if (v === undefined || !Number.isFinite(v)) continue;
    if (v < min) min = v;
    if (v > max) max = v;
    count += 1;
    updated = true;
  }

  if (!updated && !existing) return null;
  return { min, max, count };
}

export interface FftPeakHoldBin {
  freqHz: number;
  maxMagnitude: number;
  maxDb: number;
}

/**
 * Updates per-frequency-bin historical maximum envelope for FFT Peak Hold visualization.
 */
export function updateFftPeakHold(
  existing: ReadonlyArray<FftPeakHoldBin> | null | undefined,
  fft: ScopeFftResult
): FftPeakHoldBin[] {
  if (!existing || existing.length !== fft.bins.length) {
    return fft.bins.map((b) => ({
      freqHz: b.freqHz,
      maxMagnitude: b.magnitude,
      maxDb: b.db,
    }));
  }

  return fft.bins.map((b, idx) => {
    const prev = existing[idx];
    return {
      freqHz: b.freqHz,
      maxMagnitude: Math.max(prev.maxMagnitude, b.magnitude),
      maxDb: Math.max(prev.maxDb, b.db),
    };
  });
}

export type ScopeMathOp = 'add' | 'sub' | 'mul';

export interface ScopeMathConfig {
  enabled: boolean;
  op: ScopeMathOp;
  slotA: 0 | 1 | 2 | 3;
  slotB: 0 | 1 | 2 | 3;
  autoScale: boolean;
  scalePerDiv: number;
  offsetDiv: number;
}

export const MATH_CHANNEL_KEY = 'math::trace';

/**
 * Evaluates a single point-wise mathematical operation between two channel samples.
 * Returns `undefined` when either operand sample is missing or non-finite.
 */
export function computeMathSampleValue(
  valA: number | undefined,
  valB: number | undefined,
  op: ScopeMathOp
): number | undefined {
  if (
    valA === undefined ||
    valB === undefined ||
    !Number.isFinite(valA) ||
    !Number.isFinite(valB)
  ) {
    return undefined;
  }
  if (op === 'add') return valA + valB;
  if (op === 'sub') return valA - valB;
  return valA * valB;
}

/**
 * Derives physical units for a mathematical trace (e.g. V × A -> W instantaneous power,
 * bar × L/min -> bar·L/m, V − V -> V differential voltage).
 */
export function resolveScopeMathUnit(op: ScopeMathOp, unitA: string, unitB: string): string {
  const a = unitA.trim();
  const b = unitB.trim();
  if (op === 'mul') {
    if ((a === 'V' && b === 'A') || (a === 'A' && b === 'V')) return 'W';
    if ((a === 'bar' && b === 'L/min') || (a === 'L/min' && b === 'bar')) return 'bar·L/m';
    if (a && b && a === b) return `${a}²`;
    return [a, b].filter(Boolean).join('·') || 'u';
  }
  if (a && b && a === b) return a;
  if (a && !b) return a;
  if (!a && b) return b;
  if (a && b) return `${a}/${b}`;
  return 'u';
}

export function formatScopeMathExpr(slotA: number, slotB: number, op: ScopeMathOp): string {
  const sym = op === 'add' ? '+' : op === 'sub' ? '−' : '×';
  return `CH${slotA + 1} ${sym} CH${slotB + 1}`;
}

/**
 * Augments oscilloscope sample frames with a synthetic Math Channel time-series trace
 * computed from two source channel keys (`+`, `−`, or `×`). Pure TypeScript (zero DOM/React).
 */
export function buildMathAugmentedFrames(
  frames: ReadonlyArray<ScopeSampleFrame>,
  keyA: string,
  keyB: string,
  op: ScopeMathOp,
  mathKey: string = MATH_CHANNEL_KEY
): ScopeSampleFrame[] {
  if (!keyA || !keyB || frames.length === 0) return frames as ScopeSampleFrame[];
  return frames.map((frame) => {
    const val = computeMathSampleValue(frame.values[keyA], frame.values[keyB], op);
    if (val === undefined) return frame;
    return {
      t: frame.t,
      values: {
        ...frame.values,
        [mathKey]: val,
      },
    };
  });
}




