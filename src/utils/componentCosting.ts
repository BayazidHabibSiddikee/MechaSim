import { CircuitComponent, DomainMode } from '../types/circuit';
import { getComponentFaultMode } from '../engine/faultSimulation';
import {
  CYLINDER_TYPES,
  DIGITAL_TYPES,
  DIRECTIONAL_VALVE_TYPES,
  DRAIN_TYPES,
  ELECTRICAL_TYPES,
  GAUGE_TYPES,
  MCU_TYPES,
  MOTOR_TYPES,
  PNEUMATIC_ONLY_TYPES,
  PRESSURE_SOURCE_TYPES,
  SYMBOL_MAP,
} from '../symbols/catalog';

export interface ComponentCostGroupRow {
  /** Display name used as grouping key (e.g. "CYL-1", "Relief Valve", "R1") */
  componentName: string;
  /** Unique catalog symbol names included under this component name */
  catalogNames: string[];
  compIds: string[];
  primaryCompId: string;
  /** Catalog symbol type of the primary component in this BOM group */
  primaryType: string;
  /** Snapshot of the primary component's configured properties for drag-to-place association */
  primaryProperties: Record<string, number | string | boolean>;
  domain: Exclude<DomainMode, 'all'>;
  quantity: number;
  unitCostUsd: number;
  subtotalUsd: number;
  hasFault: boolean;
  costSource: 'custom' | 'catalog';
}

export interface BomDragPlacementPayload {
  symbolId: string;
  label: string;
  customName: string;
  properties: Record<string, number | string | boolean>;
}

/** Builds a drag-and-drop placement payload from a BOM row, preserving symbol type, name, and properties. */
export function buildBomDragPayload(row: ComponentCostGroupRow): BomDragPlacementPayload {
  return {
    symbolId: row.primaryType,
    label: row.componentName,
    customName: row.componentName,
    properties: { ...row.primaryProperties },
  };
}

export interface ComponentCostingSummary {
  rows: ComponentCostGroupRow[];
  totalCostUsd: number;
  totalQuantity: number;
  domainTotals: Record<Exclude<DomainMode, 'all'>, number>;
  currency: 'USD';
}

function roundUsd(value: number): number {
  if (!Number.isFinite(value) || value < 0) return 0;
  return Math.round(value * 100) / 100;
}

export function formatUsd(amount: number): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  return `$${safe.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

const EXACT_TYPE_COST_USD: Record<string, number> = {
  pump: 340,
  gear_pump: 360,
  vane_pump: 440,
  piston_pump: 620,
  variable_pump: 680,
  hand_pump: 145,
  compressor: 390,
  vacuum_pump: 285,
  frl_unit: 115,
  air_filter: 48,
  air_regulator: 62,
  air_lubricator: 54,
  dryer: 195,
  tank: 135,
  reservoir: 145,
  accumulator: 260,
  heat_exchanger: 240,
  oil_cooler: 225,
  filter: 64,
  suction_filter: 52,
  return_filter: 68,
  pressure_filter: 92,
  relief_valve: 115,
  sequence_valve: 135,
  counterbalance_valve: 155,
  pressure_reducing_valve: 145,
  check_valve: 42,
  pilot_check_valve: 78,
  shuttle_valve: 56,
  dual_pressure_valve: 58,
  quick_exhaust_valve: 46,
  throttle: 48,
  one_way_flow_control: 64,
  flow_divider: 165,
  proportional_valve: 380,
  servo_valve: 590,
  silencer: 12,
  pressure_gauge: 38,
  vacuum_gauge: 44,
  flow_meter: 125,
  temp_gauge: 52,
  level_switch: 64,
  pressure_switch: 72,
  motor: 310,
  motor_bi: 345,
  air_motor: 215,
  rotary_actuator: 275,
  plc_8i8o: 340,
  plc_16i16o: 520,
  vfd_drive: 245,
  dc_supply: 88,
  ac_source: 95,
  three_phase_source: 140,
  current_source: 62,
  battery: 24,
  ground: 1.5,
  fuse: 4.5,
  circuit_breaker: 34,
  relay: 22,
  contactor: 54,
  overload_relay: 46,
  estop_nc: 28,
  pushbutton_no: 14,
  pushbutton_nc: 14,
  toggle_switch: 11,
  limit_switch_no: 24,
  limit_switch_nc: 24,
  inductive_sensor: 42,
  capacitive_sensor: 46,
  optical_sensor: 48,
  laser_sensor: 74,
  ir_sensor: 28,
  ultrasonic_sensor: 52,
  pir_sensor: 18,
  ldr_sensor: 4.5,
  temp_sensor: 24,
  hall_sensor: 19,
  reed_switch: 18,
  solenoid_coil: 32,
  lamp: 12,
  buzzer: 9.5,
  buck_converter: 16,
  boost_converter: 18,
  voltage_regulator: 3.5,
  transformer: 42,
  voltmeter: 34,
  ammeter: 36,
  multimeter: 68,
  wattmeter: 74,
  oscilloscope: 280,
  potentiometer: 3.8,
  resistor: 0.45,
  capacitor: 1.2,
  inductor: 2.4,
  ideal_diode: 0.9,
  diode: 0.9,
  schottky_diode: 1.4,
  zener_diode: 1.1,
  led_indicator: 0.85,
  npn_transistor: 1.6,
  pnp_transistor: 1.6,
  nmos_fet: 2.8,
  pmos_fet: 2.9,
  op_amp: 3.2,
  arduino_uno: 24,
  arduino_mega: 38,
  arduino_nano: 14,
  esp32_devkit: 12,
  stm32_bluepill: 11,
  rp2040_pico: 7.5,
};

function inferDomain(type: string): Exclude<DomainMode, 'all'> {
  const def = SYMBOL_MAP[type];
  if (def && def.domain !== 'all') {
    return def.domain;
  }
  if (DIGITAL_TYPES.has(type) || MCU_TYPES.has(type)) return 'digital';
  if (ELECTRICAL_TYPES.has(type)) return 'electrical';
  if (PNEUMATIC_ONLY_TYPES.has(type)) return 'pneumatic';
  return 'hydraulic';
}

/**
 * Computes a deterministic USD unit cost estimate for any circuit component,
 * honoring explicit `properties.unit_cost` or `properties.cost` overrides first.
 */
export function resolveComponentUnitCostUsd(comp: CircuitComponent): {
  unitCostUsd: number;
  source: 'custom' | 'catalog';
} {
  const explicit = comp.properties.unit_cost ?? comp.properties.cost;
  if (typeof explicit === 'number' && Number.isFinite(explicit) && explicit >= 0) {
    return { unitCostUsd: roundUsd(explicit), source: 'custom' };
  }
  if (typeof explicit === 'string' && explicit.trim() !== '') {
    const parsed = Number(explicit);
    if (Number.isFinite(parsed) && parsed >= 0) {
      return { unitCostUsd: roundUsd(parsed), source: 'custom' };
    }
  }

  const domain = inferDomain(comp.type);
  const p = comp.properties;

  if (CYLINDER_TYPES.has(comp.type)) {
    const bore = Math.max(10, Number(p.bore_diameter ?? (domain === 'pneumatic' ? 32 : 50)));
    const stroke = Math.max(25, Number(p.stroke_length ?? 200));
    const isTelescopic = comp.type.includes('telescopic');
    const base = domain === 'pneumatic' ? 68 : 145;
    const sized =
      base +
      bore * (domain === 'pneumatic' ? 0.85 : 1.55) +
      stroke * (domain === 'pneumatic' ? 0.12 : 0.28);
    return {
      unitCostUsd: roundUsd(isTelescopic ? sized * 1.65 : sized),
      source: 'catalog',
    };
  }

  if (EXACT_TYPE_COST_USD[comp.type] !== undefined) {
    let base = EXACT_TYPE_COST_USD[comp.type];
    if (PRESSURE_SOURCE_TYPES.has(comp.type) && typeof p.flow_rate === 'number') {
      base += Math.max(0, p.flow_rate - 10) * 4.5;
    }
    return { unitCostUsd: roundUsd(base), source: 'catalog' };
  }

  if (DIRECTIONAL_VALVE_TYPES.has(comp.type)) {
    const isPneu = domain === 'pneumatic' || comp.type.includes('5_');
    const isElectricPilot =
      String(p.actuation ?? '').includes('solenoid') || comp.type.includes('sol');
    const portFactor = comp.type.includes('4_3') || comp.type.includes('5_3') ? 1.35 : 1.0;
    const base = isPneu ? 74 : 148;
    return {
      unitCostUsd: roundUsd(base * portFactor + (isElectricPilot ? 28 : 0)),
      source: 'catalog',
    };
  }

  if (PRESSURE_SOURCE_TYPES.has(comp.type)) {
    return { unitCostUsd: domain === 'pneumatic' ? 360 : 380, source: 'catalog' };
  }
  if (MOTOR_TYPES.has(comp.type)) {
    return { unitCostUsd: domain === 'pneumatic' ? 215 : 320, source: 'catalog' };
  }
  if (MCU_TYPES.has(comp.type)) {
    return { unitCostUsd: 22, source: 'catalog' };
  }
  if (GAUGE_TYPES.has(comp.type)) {
    return { unitCostUsd: 42, source: 'catalog' };
  }
  if (DRAIN_TYPES.has(comp.type)) {
    return { unitCostUsd: domain === 'pneumatic' ? 14 : 135, source: 'catalog' };
  }
  if (DIGITAL_TYPES.has(comp.type)) {
    if (comp.type.startsWith('logic_') || comp.type.includes('gate')) {
      return { unitCostUsd: 1.8, source: 'catalog' };
    }
    if (comp.type.includes('flip') || comp.type.includes('counter') || comp.type.includes('timer')) {
      return { unitCostUsd: 4.5, source: 'catalog' };
    }
    return { unitCostUsd: 3.2, source: 'catalog' };
  }

  if (domain === 'hydraulic') return { unitCostUsd: 95, source: 'catalog' };
  if (domain === 'pneumatic') return { unitCostUsd: 55, source: 'catalog' };
  if (domain === 'electrical') return { unitCostUsd: 18, source: 'catalog' };
  return { unitCostUsd: 2.5, source: 'catalog' };
}

/**
 * Aggregates circuit component costs grouped according to component name,
 * sorted alphabetically by component name with per-domain and total USD rollups.
 */
export function buildComponentCostingSummary(
  components: CircuitComponent[]
): ComponentCostingSummary {
  const domainTotals: Record<Exclude<DomainMode, 'all'>, number> = {
    hydraulic: 0,
    pneumatic: 0,
    electrical: 0,
    digital: 0,
  };

  interface Accumulator {
    componentName: string;
    catalogNames: Set<string>;
    compIds: string[];
    primaryCompId: string;
    primaryType: string;
    primaryProperties: Record<string, number | string | boolean>;
    domain: Exclude<DomainMode, 'all'>;
    quantity: number;
    subtotalUsd: number;
    hasFault: boolean;
    hasCustomCost: boolean;
  }

  const byName = new Map<string, Accumulator>();

  for (const comp of components) {
    const def = SYMBOL_MAP[comp.type];
    const componentName = comp.name?.trim() || def?.name || comp.type;
    const catalogName = def?.name ?? comp.type;
    const domain = inferDomain(comp.type);
    const { unitCostUsd, source } = resolveComponentUnitCostUsd(comp);
    const hasFault = getComponentFaultMode(comp) !== 'none';

    domainTotals[domain] = roundUsd(domainTotals[domain] + unitCostUsd);

    const existing = byName.get(componentName);
    if (existing) {
      existing.catalogNames.add(catalogName);
      existing.compIds.push(comp.id);
      existing.quantity += 1;
      existing.subtotalUsd = roundUsd(existing.subtotalUsd + unitCostUsd);
      if (hasFault) existing.hasFault = true;
      if (source === 'custom') existing.hasCustomCost = true;
    } else {
      byName.set(componentName, {
        componentName,
        catalogNames: new Set([catalogName]),
        compIds: [comp.id],
        primaryCompId: comp.id,
        primaryType: comp.type,
        primaryProperties: { ...(comp.properties ?? {}) },
        domain,
        quantity: 1,
        subtotalUsd: unitCostUsd,
        hasFault,
        hasCustomCost: source === 'custom',
      });
    }
  }

  const rows: ComponentCostGroupRow[] = Array.from(byName.values())
    .map((entry) => ({
      componentName: entry.componentName,
      catalogNames: Array.from(entry.catalogNames),
      compIds: entry.compIds,
      primaryCompId: entry.primaryCompId,
      primaryType: entry.primaryType,
      primaryProperties: entry.primaryProperties,
      domain: entry.domain,
      quantity: entry.quantity,
      unitCostUsd: roundUsd(entry.subtotalUsd / entry.quantity),
      subtotalUsd: entry.subtotalUsd,
      hasFault: entry.hasFault,
      costSource: entry.hasCustomCost ? ('custom' as const) : ('catalog' as const),
    }))
    .sort((a, b) => a.componentName.localeCompare(b.componentName));

  const totalCostUsd = roundUsd(rows.reduce((sum, r) => sum + r.subtotalUsd, 0));

  return {
    rows,
    totalCostUsd,
    totalQuantity: components.length,
    domainTotals,
    currency: 'USD',
  };
}
