import {
  CircuitComponent,
  CircuitConnection,
  ComponentSimState,
} from '../types/circuit';
import {
  EXTRA_3WIRE_SENSOR_TYPES,
  INDUSTRIAL_SENSOR_TYPES,
  LIMIT_SWITCH_TYPES,
  SENSOR_TYPES,
  SYMBOL_MAP,
} from '../symbols/catalog';

export interface SensorConnectionStatus {
  isSensor: boolean;
  isIndustrial: boolean;
  isConnected: boolean;
  isPowered: boolean;
  isDetecting: boolean;
  isOutputActive: boolean;
  shouldGlowPulse: boolean;
  connectedPorts: Set<string>;
}

const SHARED_INDUSTRIAL_SENSOR_KEYS = [
  'tag',
  'output_type',
  'contact_mode',
  'plc_input',
  'cylinder_tag',
  'trigger_pos',
  'tolerance',
  'actuated',
  'spec_note',
] as const;

const SHARED_LIMIT_SWITCH_KEYS = [
  'tag',
  'cylinder_tag',
  'trigger_pos',
  'tolerance',
  'plc_input',
  'spec_note',
] as const;

/**
 * Evaluates whether a schematic sensor component is wired into the circuit,
 * electrically energized (for active 3-wire sensors), and actively detecting a target/object.
 */
export function getSensorConnectionStatus(
  comp: CircuitComponent,
  connections: CircuitConnection[],
  simState?: ComponentSimState
): SensorConnectionStatus {
  const connectedPorts = new Set<string>();
  for (const conn of connections) {
    if (conn.from_component === comp.id) connectedPorts.add(conn.from_port);
    if (conn.to_component === comp.id) connectedPorts.add(conn.to_port);
  }

  const isIndustrial = INDUSTRIAL_SENSOR_TYPES.has(comp.type);
  const isLimit = LIMIT_SWITCH_TYPES.has(comp.type);
  const isSensor = SENSOR_TYPES.has(comp.type);

  if (!isSensor) {
    return {
      isSensor: false,
      isIndustrial: false,
      isConnected: connectedPorts.size > 0,
      isPowered: false,
      isDetecting: false,
      isOutputActive: false,
      shouldGlowPulse: false,
      connectedPorts,
    };
  }

  const defaultSupplyMin =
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
  const supplyMin = Number(comp.properties.supply_min_v ?? defaultSupplyMin);
  const isConnected = isIndustrial
    ? (connectedPorts.has('+') && connectedPorts.has('-')) || connectedPorts.has('OUT')
    : isLimit
      ? connectedPorts.size >= 1
      : false;

  const isPowered = isIndustrial
    ? connectedPorts.has('+') &&
      connectedPorts.has('-') &&
      Boolean(simState && (simState.voltage ?? 0) >= supplyMin)
    : Boolean(simState);

  const isDetecting = Boolean(simState?.open);
  const isOutputActive = Boolean(simState?.energized || simState?.actuated);

  // Highlight connected sensors when simulation detects an object or target:
  // - 2-wire Reed / Limit switches highlight when wired and piston triggers them.
  // - 3-wire Industrial sensors highlight when wired, powered within supply ratings, and target is detected.
  const shouldGlowPulse = isConnected && isPowered && isDetecting;

  return {
    isSensor: true,
    isIndustrial,
    isConnected,
    isPowered,
    isDetecting,
    isOutputActive,
    shouldGlowPulse,
    connectedPorts,
  };
}

export const VOLTAGE_SOURCE_SWAP_TYPES = new Set(['dc_supply', 'battery', 'ac_source']);

export function isCompatibleSensorSwap(currentType: string, nextType: string): boolean {
  if (currentType === nextType) return false;
  if (INDUSTRIAL_SENSOR_TYPES.has(currentType) && INDUSTRIAL_SENSOR_TYPES.has(nextType)) {
    return true;
  }
  if (LIMIT_SWITCH_TYPES.has(currentType) && LIMIT_SWITCH_TYPES.has(nextType)) {
    return true;
  }
  if (VOLTAGE_SOURCE_SWAP_TYPES.has(currentType) && VOLTAGE_SOURCE_SWAP_TYPES.has(nextType)) {
    return true;
  }
  return false;
}

const SHARED_VOLTAGE_SOURCE_KEYS = ['voltage', 'running', 'efficiency', 'freq_hz', 'waveform'] as const;

export function remapSwappedComponentPorts(
  connections: CircuitConnection[],
  compId: string,
  prevType: string,
  nextType: string
): CircuitConnection[] {
  const prevIsAc = prevType === 'ac_source';
  const nextIsAc = nextType === 'ac_source';
  if (prevIsAc === nextIsAc) return connections;

  const mapPort = (port: string): string => {
    if (nextIsAc) {
      if (port === '+') return 'L';
      if (port === '-') return 'N';
    } else {
      if (port === 'L') return '+';
      if (port === 'N') return '-';
    }
    return port;
  };

  return connections.map((c) => {
    if (c.from_component !== compId && c.to_component !== compId) return c;
    return {
      ...c,
      from_port: c.from_component === compId ? mapPort(c.from_port) : c.from_port,
      to_port: c.to_component === compId ? mapPort(c.to_port) : c.to_port,
    };
  });
}

/**
 * Produces an updated CircuitComponent when swapping a sensor model (e.g., Inductive <-> Optical),
 * reed contact polarity (NO <-> NC), or voltage source mode (DC Supply <-> Battery <-> AC Source)
 * while preserving existing wiring ports and shared user metadata.
 */
export function buildSensorTypeSwap(
  comp: CircuitComponent,
  nextType: string
): CircuitComponent | null {
  if (!isCompatibleSensorSwap(comp.type, nextType)) return null;
  const prevDef = SYMBOL_MAP[comp.type];
  const nextDef = SYMBOL_MAP[nextType];
  if (!nextDef) return null;

  const nextProps: Record<string, number | string | boolean> = { ...nextDef.defaults };
  const sharedKeys = VOLTAGE_SOURCE_SWAP_TYPES.has(nextType)
    ? SHARED_VOLTAGE_SOURCE_KEYS
    : INDUSTRIAL_SENSOR_TYPES.has(nextType)
      ? SHARED_INDUSTRIAL_SENSOR_KEYS
      : SHARED_LIMIT_SWITCH_KEYS;

  for (const key of sharedKeys) {
    if (comp.properties[key] !== undefined) {
      nextProps[key] = comp.properties[key];
    }
  }

  // Keep user-customized name unless it matches the auto-generated "{shortName} N" pattern
  let nextName = comp.name;
  if (prevDef) {
    const autoPrefix = `${prevDef.shortName} `;
    if (comp.name === prevDef.shortName) {
      nextName = nextDef.shortName;
    } else if (comp.name.startsWith(autoPrefix)) {
      nextName = `${nextDef.shortName} ${comp.name.slice(autoPrefix.length)}`;
    }
  }

  return {
    ...comp,
    type: nextType,
    name: nextName,
    properties: nextProps,
  };
}
