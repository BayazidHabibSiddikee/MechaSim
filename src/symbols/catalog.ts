import { CircuitComponent, DomainMode, Point, PortDef, PortSide, WorldPort } from '../types/circuit';
import { DEFAULT_PLC_PROGRAM, PLC_INPUT_PORTS, PLC_OUTPUT_PORTS } from '../engine/plcEngine';
import { MCU_BOARD_SPECS } from '../engine/mcuEngine';
import { routeOrthogonalWireAvoidObstacles } from '../utils/wireRouter';

export interface SymbolElectricalMeta {
  spec: string;
  wiring: string;
  sensing: string;
}

export interface SymbolDefinition {
  id: string;
  name: string;
  shortName: string;
  domain: DomainMode;
  category: string;
  ports: PortDef[];
  defaults: Record<string, number | string | boolean>;
  defaultSize?: [number, number];
  meta?: SymbolElectricalMeta;
}

export const SYMBOL_LIST: SymbolDefinition[] = [
  // ==================== HYDRAULIC ====================
  // Sources
  {
    id: 'gear_pump',
    name: 'Gear Pump',
    shortName: 'Gear Pump',
    domain: 'hydraulic',
    category: 'Sources',
    ports: [
      { side: 'top', label: 'P' },
      { side: 'bottom', label: 'T' },
    ],
    defaults: { running: true, pressure_max: 150, flow_rate: 30, rpm: 1500, efficiency: 94 },
  },
  {
    id: 'pump',
    name: 'Fixed Displacement Pump',
    shortName: 'Fixed Pump',
    domain: 'hydraulic',
    category: 'Sources',
    ports: [
      { side: 'top', label: 'P' },
      { side: 'bottom', label: 'T' },
    ],
    defaults: { running: true, pressure_max: 200, flow_rate: 20, rpm: 1500, efficiency: 94 },
  },
  {
    id: 'pump_vane',
    name: 'Vane Pump',
    shortName: 'Vane Pump',
    domain: 'hydraulic',
    category: 'Sources',
    ports: [
      { side: 'top', label: 'P' },
      { side: 'bottom', label: 'T' },
    ],
    defaults: { running: true, pressure_max: 175, flow_rate: 15, rpm: 1500, efficiency: 92 },
  },
  {
    id: 'piston_pump',
    name: 'Piston Pump',
    shortName: 'Piston Pump',
    domain: 'hydraulic',
    category: 'Sources',
    ports: [
      { side: 'top', label: 'P' },
      { side: 'bottom', label: 'T' },
    ],
    defaults: { running: true, pressure_max: 350, flow_rate: 40, rpm: 1500, efficiency: 96 },
  },
  {
    id: 'variable_pump',
    name: 'Variable Displacement Pump',
    shortName: 'Var. Pump',
    domain: 'hydraulic',
    category: 'Sources',
    ports: [
      { side: 'top', label: 'P' },
      { side: 'bottom', label: 'T' },
    ],
    defaults: { running: true, pressure_max: 250, flow_rate: 60, rpm: 1500, efficiency: 95 },
  },
  {
    id: 'hydraulic_power_unit',
    name: 'Hydraulic Power Unit',
    shortName: 'Power Unit',
    domain: 'hydraulic',
    category: 'Sources',
    ports: [
      { side: 'top', label: 'P' },
      { side: 'bottom', label: 'T' },
    ],
    defaults: { running: true, pressure_max: 160, flow_rate: 25, rpm: 1500, efficiency: 92 },
    defaultSize: [96, 64],
  },

  // Actuators
  {
    id: 'cylinder_double',
    name: 'Double-Acting Cylinder',
    shortName: 'Double Cyl.',
    domain: 'hydraulic',
    category: 'Actuators',
    ports: [
      { side: 'bottom', label: 'A', offset: 0.25 },
      { side: 'bottom', label: 'B', offset: 0.75 },
    ],
    defaults: { bore: 50, stroke: 200, rod_diameter: 20, mass: 4, load_force: 0, friction: 40, efficiency: 94 },
    defaultSize: [120, 60],
  },
  {
    id: 'cylinder_single',
    name: 'Single-Acting Cylinder',
    shortName: 'Single Cyl.',
    domain: 'hydraulic',
    category: 'Actuators',
    ports: [
      { side: 'bottom', label: 'A', offset: 0.25 },
      { side: 'bottom', label: 'T', offset: 0.75 },
    ],
    defaults: { bore: 50, stroke: 200, rod_diameter: 20, mass: 3, spring_k: 45, load_force: 0, friction: 35, efficiency: 94 },
    defaultSize: [120, 60],
  },
  {
    id: 'cylinder_cushioned',
    name: 'Cushioned Cylinder',
    shortName: 'Cushioned Cyl.',
    domain: 'hydraulic',
    category: 'Actuators',
    ports: [
      { side: 'bottom', label: 'A', offset: 0.25 },
      { side: 'bottom', label: 'B', offset: 0.75 },
    ],
    defaults: { bore: 63, stroke: 250, rod_diameter: 25, mass: 5, load_force: 0, friction: 45, efficiency: 94 },
    defaultSize: [120, 60],
  },
  {
    id: 'cylinder_telescopic',
    name: 'Telescopic Cylinder',
    shortName: 'Telescopic',
    domain: 'hydraulic',
    category: 'Actuators',
    ports: [
      { side: 'bottom', label: 'A', offset: 0.25 },
      { side: 'bottom', label: 'B', offset: 0.75 },
    ],
    defaults: { bore: 80, stroke: 400, stages: 3, mass: 8, load_force: 0, friction: 60, efficiency: 92 },
    defaultSize: [120, 60],
  },
  {
    id: 'plunger_cylinder',
    name: 'Plunger Cylinder',
    shortName: 'Plunger Cyl.',
    domain: 'hydraulic',
    category: 'Actuators',
    ports: [{ side: 'bottom', label: 'A' }],
    defaults: { bore: 50, stroke: 200, mass: 5, spring_k: 35, load_force: 0, friction: 35, efficiency: 94 },
    defaultSize: [110, 60],
  },
  {
    id: 'motor',
    name: 'Hydraulic Motor',
    shortName: 'Hyd. Motor',
    domain: 'hydraulic',
    category: 'Actuators',
    ports: [
      { side: 'top', label: 'P' },
      { side: 'bottom', label: 'T' },
    ],
    defaults: { displacement: 25, rpm_max: 3000, efficiency: 85 },
  },
  {
    id: 'motor_bi',
    name: 'Reversible Motor',
    shortName: 'Bi-Motor',
    domain: 'hydraulic',
    category: 'Actuators',
    ports: [
      { side: 'left', label: 'A' },
      { side: 'right', label: 'B' },
    ],
    defaults: { displacement: 25, rpm_max: 3000, efficiency: 85 },
  },

  // Directional Valves
  {
    id: 'valve_2_2',
    name: '2/2 Way Valve',
    shortName: '2/2 Valve',
    domain: 'hydraulic',
    category: 'Directional Valves',
    ports: [
      { side: 'bottom', label: 'P' },
      { side: 'top', label: 'A' },
    ],
    defaults: { actuated: false, valve_pos: 0, actuation: 'solenoid' },
    defaultSize: [96, 56],
  },
  {
    id: 'valve_3_2',
    name: '3/2 Way Valve',
    shortName: '3/2 Valve',
    domain: 'hydraulic',
    category: 'Directional Valves',
    ports: [
      { side: 'bottom', label: 'P', offset: 0.3 },
      { side: 'bottom', label: 'T', offset: 0.7 },
      { side: 'top', label: 'A' },
    ],
    defaults: { actuated: false, valve_pos: 0, actuation: 'solenoid' },
    defaultSize: [96, 56],
  },
  {
    id: 'valve_4_2',
    name: '4/2 Way Valve',
    shortName: '4/2 Valve',
    domain: 'hydraulic',
    category: 'Directional Valves',
    ports: [
      { side: 'top', label: 'A', offset: 0.3 },
      { side: 'top', label: 'B', offset: 0.7 },
      { side: 'bottom', label: 'P', offset: 0.3 },
      { side: 'bottom', label: 'T', offset: 0.7 },
    ],
    defaults: { actuated: false, valve_pos: 0, actuation: 'solenoid' },
    defaultSize: [104, 56],
  },
  {
    id: 'valve_4_3',
    name: '4/3 Way Valve',
    shortName: '4/3 Valve',
    domain: 'hydraulic',
    category: 'Directional Valves',
    ports: [
      { side: 'top', label: 'A', offset: 0.3 },
      { side: 'top', label: 'B', offset: 0.7 },
      { side: 'bottom', label: 'P', offset: 0.3 },
      { side: 'bottom', label: 'T', offset: 0.7 },
    ],
    defaults: { actuated: false, valve_pos: 0, actuation: 'lever', center_type: 'closed' },
    defaultSize: [120, 56],
  },
  {
    id: 'valve_5_2',
    name: '5/2 Way Valve',
    shortName: '5/2 Valve',
    domain: 'hydraulic',
    category: 'Directional Valves',
    ports: [
      { side: 'top', label: 'A', offset: 0.3 },
      { side: 'top', label: 'B', offset: 0.7 },
      { side: 'bottom', label: 'P', offset: 0.5 },
      { side: 'bottom', label: 'R', offset: 0.2 },
      { side: 'bottom', label: 'S', offset: 0.8 },
    ],
    defaults: { actuated: false, valve_pos: 0, actuation: 'solenoid', solenoid_a: 'Y1' },
    defaultSize: [112, 56],
  },
  {
    id: 'valve_5_2_bistable',
    name: '5/2 Double-Solenoid Valve (Bistable)',
    shortName: '5/2 Bistable',
    domain: 'pneumatic',
    category: 'Directional Valves',
    ports: [
      { side: 'top', label: 'A', offset: 0.3 },
      { side: 'top', label: 'B', offset: 0.7 },
      { side: 'bottom', label: 'P', offset: 0.5 },
      { side: 'bottom', label: 'R', offset: 0.2 },
      { side: 'bottom', label: 'S', offset: 0.8 },
    ],
    defaults: {
      actuated: false,
      valve_pos: 0,
      actuation: 'double_solenoid',
      solenoid_a: 'Y1',
      solenoid_b: 'Y2',
    },
    defaultSize: [120, 56],
  },
  {
    id: 'valve_5_3',
    name: '5/3 Way Valve',
    shortName: '5/3 Valve',
    domain: 'hydraulic',
    category: 'Directional Valves',
    ports: [
      { side: 'top', label: 'A', offset: 0.3 },
      { side: 'top', label: 'B', offset: 0.7 },
      { side: 'bottom', label: 'P', offset: 0.5 },
      { side: 'bottom', label: 'R', offset: 0.2 },
      { side: 'bottom', label: 'S', offset: 0.8 },
    ],
    defaults: { actuated: false, valve_pos: 0, actuation: 'solenoid', center_type: 'closed' },
    defaultSize: [124, 56],
  },

  // Pressure & Flow Valves
  {
    id: 'check_valve',
    name: 'Check Valve',
    shortName: 'Check Valve',
    domain: 'hydraulic',
    category: 'Pressure & Flow',
    ports: [
      { side: 'left', label: 'A' },
      { side: 'right', label: 'B' },
    ],
    defaults: { cracking_pressure: 0.5 },
  },
  {
    id: 'pilot_check_valve',
    name: 'Pilot Check Valve',
    shortName: 'Pilot Check',
    domain: 'hydraulic',
    category: 'Pressure & Flow',
    ports: [
      { side: 'left', label: 'A' },
      { side: 'right', label: 'B' },
      { side: 'bottom', label: 'X' },
    ],
    defaults: { cracking_pressure: 0.5, pilot_pressure: 20 },
  },
  {
    id: 'relief_valve',
    name: 'Pressure Relief Valve',
    shortName: 'Relief Valve',
    domain: 'hydraulic',
    category: 'Pressure & Flow',
    ports: [
      { side: 'top', label: 'P' },
      { side: 'bottom', label: 'T' },
    ],
    defaults: { set_pressure: 120, flow_max: 50 },
  },
  {
    id: 'sequence_valve',
    name: 'Sequence Valve',
    shortName: 'Sequence',
    domain: 'hydraulic',
    category: 'Pressure & Flow',
    ports: [
      { side: 'left', label: 'P' },
      { side: 'right', label: 'A' },
    ],
    defaults: { set_pressure: 60, flow_max: 40 },
    defaultSize: [80, 60],
  },
  {
    id: 'pressure_reducer',
    name: 'Pressure Reducing Valve',
    shortName: 'Reducer',
    domain: 'hydraulic',
    category: 'Pressure & Flow',
    ports: [
      { side: 'left', label: 'P' },
      { side: 'right', label: 'A' },
    ],
    defaults: { set_pressure: 80, flow_max: 40 },
  },
  {
    id: 'throttle',
    name: 'Throttle Valve',
    shortName: 'Throttle',
    domain: 'hydraulic',
    category: 'Pressure & Flow',
    ports: [
      { side: 'left', label: 'A' },
      { side: 'right', label: 'B' },
    ],
    defaults: { opening: 60, flow_max: 30 },
  },
  {
    id: 'one_way_flow_control',
    name: 'One-Way Flow Control',
    shortName: 'Flow Control',
    domain: 'hydraulic',
    category: 'Pressure & Flow',
    ports: [
      { side: 'left', label: 'A' },
      { side: 'right', label: 'B' },
    ],
    defaults: { opening: 50, flow_max: 30 },
  },

  // Sensors
  {
    id: 'pressure_gauge',
    name: 'Pressure Gauge',
    shortName: 'Gauge',
    domain: 'hydraulic',
    category: 'Sensors',
    ports: [{ side: 'bottom', label: 'P' }],
    defaults: { range_max: 250 },
    defaultSize: [64, 64],
  },
  {
    id: 'bourdon_gauge',
    name: 'Bourdon Pressure Gauge',
    shortName: 'Bourdon',
    domain: 'hydraulic',
    category: 'Sensors',
    ports: [{ side: 'bottom', label: 'P' }],
    defaults: { range_max: 250 },
    defaultSize: [64, 64],
  },
  {
    id: 'flow_meter',
    name: 'Flow Meter',
    shortName: 'Flow Meter',
    domain: 'hydraulic',
    category: 'Sensors',
    ports: [
      { side: 'left', label: 'A' },
      { side: 'right', label: 'B' },
    ],
    defaults: { range_max: 100 },
    defaultSize: [72, 56],
  },
  {
    id: 'pressure_switch',
    name: 'Pressure Switch',
    shortName: 'Press. Switch',
    domain: 'hydraulic',
    category: 'Sensors',
    ports: [
      { side: 'bottom', label: 'P' },
      { side: 'top', label: 'S' },
    ],
    defaults: { set_pressure: 100, hysteresis: 10 },
    defaultSize: [68, 60],
  },

  // Accessories
  {
    id: 'tank',
    name: 'Tank / Reservoir',
    shortName: 'Tank',
    domain: 'hydraulic',
    category: 'Accessories',
    ports: [{ side: 'top', label: 'T' }],
    defaults: { volume: 50 },
    defaultSize: [72, 52],
  },
  {
    id: 'filter',
    name: 'Hydraulic Filter',
    shortName: 'Filter',
    domain: 'hydraulic',
    category: 'Accessories',
    ports: [
      { side: 'left', label: 'A' },
      { side: 'right', label: 'B' },
    ],
    defaults: { rating: 10 },
    defaultSize: [72, 56],
  },
  {
    id: 'accumulator',
    name: 'Hydraulic Accumulator',
    shortName: 'Accumulator',
    domain: 'hydraulic',
    category: 'Accessories',
    ports: [{ side: 'bottom', label: 'P' }],
    defaults: { volume: 1.0, pre_charge: 80 },
    defaultSize: [60, 76],
  },
  {
    id: 'heat_exchanger',
    name: 'Cooler / Heat Exchanger',
    shortName: 'Cooler',
    domain: 'hydraulic',
    category: 'Accessories',
    ports: [
      { side: 'left', label: 'A' },
      { side: 'right', label: 'B' },
    ],
    defaults: { power_kw: 5 },
    defaultSize: [72, 56],
  },

  // ==================== PNEUMATIC ====================
  {
    id: 'compressor',
    name: 'Air Compressor',
    shortName: 'Compressor',
    domain: 'pneumatic',
    category: 'Sources',
    ports: [{ side: 'top', label: 'P' }],
    defaults: { running: true, pressure_max: 6, flow_rate: 500, efficiency: 88 },
  },
  {
    id: 'air_supply',
    name: 'Compressed Air Supply',
    shortName: 'Air Supply',
    domain: 'pneumatic',
    category: 'Sources',
    ports: [{ side: 'top', label: 'P' }],
    defaults: { running: true, pressure: 6, flow_rate: 800, efficiency: 95 },
    defaultSize: [64, 56],
  },
  {
    id: 'air_service_unit',
    name: 'Air Service Unit (FRL)',
    shortName: 'FRL Unit',
    domain: 'pneumatic',
    category: 'Accessories',
    ports: [
      { side: 'left', label: 'P' },
      { side: 'right', label: 'A' },
    ],
    defaults: { set_pressure: 6 },
    defaultSize: [96, 56],
  },
  {
    id: 'silencer',
    name: 'Exhaust Silencer',
    shortName: 'Exhaust',
    domain: 'pneumatic',
    category: 'Accessories',
    ports: [{ side: 'top', label: 'T' }],
    defaults: {},
    defaultSize: [56, 48],
  },
  {
    id: 'pneu_cylinder_single',
    name: 'Pneumatic Single-Acting Cyl.',
    shortName: 'Pneu. Single',
    domain: 'pneumatic',
    category: 'Actuators',
    ports: [{ side: 'bottom', label: 'A', offset: 0.25 }],
    defaults: { bore: 40, stroke: 150, mass: 1.2, spring_k: 12, load_force: 0, friction: 12, efficiency: 92 },
    defaultSize: [120, 60],
  },
  {
    id: 'pneu_cylinder_double',
    name: 'Pneumatic Double-Acting Cyl.',
    shortName: 'Pneu. Double',
    domain: 'pneumatic',
    category: 'Actuators',
    ports: [
      { side: 'bottom', label: 'A', offset: 0.25 },
      { side: 'bottom', label: 'B', offset: 0.75 },
    ],
    defaults: { bore: 40, stroke: 150, rod_diameter: 16, mass: 1.5, load_force: 0, friction: 15, efficiency: 92 },
    defaultSize: [120, 60],
  },
  {
    id: 'air_motor',
    name: 'Pneumatic Air Motor',
    shortName: 'Air Motor',
    domain: 'pneumatic',
    category: 'Actuators',
    ports: [
      { side: 'top', label: 'P' },
      { side: 'bottom', label: 'T' },
    ],
    defaults: { displacement: 30, rpm_max: 6000, efficiency: 82 },
  },
  {
    id: 'valve_3_2_unloaded',
    name: '3/2 Pushbutton Valve',
    shortName: '3/2 Pushbtn',
    domain: 'pneumatic',
    category: 'Directional Valves',
    ports: [
      { side: 'bottom', label: 'P', offset: 0.3 },
      { side: 'bottom', label: 'T', offset: 0.7 },
      { side: 'top', label: 'A' },
    ],
    defaults: { actuated: false, valve_pos: 0, actuation: 'manual' },
    defaultSize: [96, 56],
  },
  {
    id: 'shuttle_valve',
    name: 'Shuttle Valve (OR)',
    shortName: 'Shuttle (OR)',
    domain: 'pneumatic',
    category: 'Logic & Flow',
    ports: [
      { side: 'left', label: 'A' },
      { side: 'right', label: 'B' },
      { side: 'top', label: 'C' },
    ],
    defaults: {},
    defaultSize: [88, 56],
  },
  {
    id: 'two_pressure_valve',
    name: 'Two-Pressure Valve (AND)',
    shortName: 'Two-Press (AND)',
    domain: 'pneumatic',
    category: 'Logic & Flow',
    ports: [
      { side: 'left', label: 'A' },
      { side: 'right', label: 'B' },
      { side: 'top', label: 'C' },
    ],
    defaults: {},
    defaultSize: [88, 56],
  },
  {
    id: 'quick_exhaust',
    name: 'Quick Exhaust Valve',
    shortName: 'Quick Exhaust',
    domain: 'pneumatic',
    category: 'Logic & Flow',
    ports: [
      { side: 'left', label: 'P' },
      { side: 'top', label: 'A' },
      { side: 'right', label: 'R' },
    ],
    defaults: {},
    defaultSize: [84, 56],
  },
  {
    id: 'time_delay_valve_nc',
    name: 'Time-Delay Valve (3/2 NC)',
    shortName: 'Timer 3/2 NC',
    domain: 'pneumatic',
    category: 'Logic & Flow',
    ports: [
      { side: 'bottom', label: 'P', offset: 0.3 },
      { side: 'bottom', label: 'T', offset: 0.7 },
      { side: 'top', label: 'A', offset: 0.5 },
      { side: 'left', label: 'Z', offset: 0.5 },
    ],
    defaults: { delay_s: 2.0, pilot_pressure: 1.5, valve_pos: 0, actuated: false, normally_open: false },
    defaultSize: [108, 64],
  },
  {
    id: 'time_delay_valve_no',
    name: 'Time-Delay Valve (3/2 NO)',
    shortName: 'Timer 3/2 NO',
    domain: 'pneumatic',
    category: 'Logic & Flow',
    ports: [
      { side: 'bottom', label: 'P', offset: 0.3 },
      { side: 'bottom', label: 'T', offset: 0.7 },
      { side: 'top', label: 'A', offset: 0.5 },
      { side: 'left', label: 'Z', offset: 0.5 },
    ],
    defaults: { delay_s: 2.0, pilot_pressure: 1.5, valve_pos: 0, actuated: false, normally_open: true },
    defaultSize: [108, 64],
  },

  // ==================== ELECTRICAL ====================
  {
    id: 'dc_supply',
    name: 'DC Voltage Source (0–600V)',
    shortName: 'DC Source',
    domain: 'electrical',
    category: 'Power',
    ports: [
      { side: 'top', label: '+' },
      { side: 'bottom', label: '-' },
    ],
    defaults: { voltage: 24, running: true, efficiency: 92 },
    defaultSize: [68, 60],
    meta: { spec: 'Regulated 0–600 VDC', wiring: '+ Output · - Return', sensing: 'Selectable Voltage' },
  },
  {
    id: 'battery',
    name: 'DC Battery',
    shortName: 'Battery',
    domain: 'electrical',
    category: 'Power',
    ports: [
      { side: 'top', label: '+' },
      { side: 'bottom', label: '-' },
    ],
    defaults: { voltage: 12, running: true, efficiency: 95 },
    defaultSize: [68, 60],
    meta: { spec: 'DC Cell · 1.5–48 VDC', wiring: '+ Anode · - Cathode', sensing: 'Stored DC Supply' },
  },
  {
    id: 'ac_source',
    name: 'AC Voltage Source (RMS / Hz)',
    shortName: 'AC Source',
    domain: 'electrical',
    category: 'Power',
    ports: [
      { side: 'top', label: 'L' },
      { side: 'bottom', label: 'N' },
    ],
    defaults: { voltage: 24, freq_hz: 50, waveform: 'sine', running: true, efficiency: 94 },
    defaultSize: [76, 64],
    meta: { spec: '1–1000V RMS · 1–400 Hz', wiring: 'L Line · N Neutral', sensing: 'Sine / Square / Tri' },
  },
  {
    id: 'three_phase_source',
    name: '3-Phase AC Supply (400V)',
    shortName: '3-Phase AC',
    domain: 'electrical',
    category: 'Power',
    ports: [
      { side: 'top', label: 'L1', offset: 0.2 },
      { side: 'top', label: 'L2', offset: 0.5 },
      { side: 'top', label: 'L3', offset: 0.8 },
      { side: 'bottom', label: 'N', offset: 0.5 },
    ],
    defaults: { voltage: 400, freq_hz: 50, running: true, efficiency: 95 },
    defaultSize: [120, 68],
    meta: { spec: '400V 3~ · 1–400 Hz', wiring: 'L1 / L2 / L3 + N', sensing: '120° Phase Balanced' },
  },
  {
    id: 'current_source',
    name: 'DC Constant Current / 4–20mA Loop',
    shortName: 'I Source',
    domain: 'electrical',
    category: 'Power',
    ports: [
      { side: 'top', label: '+' },
      { side: 'bottom', label: '-' },
    ],
    defaults: { current_a: 0.02, voltage: 24, running: true, efficiency: 90 },
    defaultSize: [72, 62],
    meta: { spec: 'Constant Current · 4-20mA', wiring: '+ Source -> Load -> -', sensing: 'Compliance Clamped' },
  },
  {
    id: 'ground',
    name: '0V Ground',
    shortName: '0V GND',
    domain: 'electrical',
    category: 'Power',
    ports: [{ side: 'top', label: 'G' }],
    defaults: {},
    defaultSize: [56, 48],
  },
  {
    id: 'rail_24v',
    name: '+24V Power Rail (IEC Bus)',
    shortName: '+24V Rail',
    domain: 'electrical',
    category: 'Power',
    ports: [
      { side: 'bottom', label: 'T1', offset: 0.14 },
      { side: 'bottom', label: 'T2', offset: 0.38 },
      { side: 'bottom', label: 'T3', offset: 0.62 },
      { side: 'bottom', label: 'T4', offset: 0.86 },
    ],
    defaults: { voltage: 24, running: true, efficiency: 95 },
    defaultSize: [280, 32],
    meta: { spec: '+24V IEC Control Bus', wiring: 'T1–T4 Bus Terminals', sensing: 'Configurable VDC' },
  },
  {
    id: 'rail_0v',
    name: '0V Return Rail (IEC Bus)',
    shortName: '0V Rail',
    domain: 'electrical',
    category: 'Power',
    ports: [
      { side: 'top', label: 'T1', offset: 0.14 },
      { side: 'top', label: 'T2', offset: 0.38 },
      { side: 'top', label: 'T3', offset: 0.62 },
      { side: 'top', label: 'T4', offset: 0.86 },
    ],
    defaults: {},
    defaultSize: [280, 32],
  },
  {
    id: 'switch_toggle',
    name: 'Toggle Switch (NO)',
    shortName: 'Toggle SW',
    domain: 'electrical',
    category: 'Switches',
    ports: [
      { side: 'left', label: '1' },
      { side: 'right', label: '2' },
    ],
    defaults: { actuated: false },
    defaultSize: [80, 48],
  },
  {
    id: 'switch_push',
    name: 'Push Button (NO)',
    shortName: 'Push NO',
    domain: 'electrical',
    category: 'Switches',
    ports: [
      { side: 'left', label: '1' },
      { side: 'right', label: '2' },
    ],
    defaults: { actuated: false },
    defaultSize: [80, 48],
  },
  {
    id: 'switch_push_nc',
    name: 'Push Button (NC)',
    shortName: 'Push NC',
    domain: 'electrical',
    category: 'Switches',
    ports: [
      { side: 'left', label: '1' },
      { side: 'right', label: '2' },
    ],
    defaults: { actuated: false },
    defaultSize: [80, 48],
  },
  {
    id: 'estop_nc',
    name: 'E-Stop Mushroom (NC Latching)',
    shortName: 'E-Stop NC',
    domain: 'electrical',
    category: 'Switches',
    ports: [
      { side: 'left', label: '1' },
      { side: 'right', label: '2' },
    ],
    defaults: { actuated: false, tag: 'S0' },
    defaultSize: [80, 52],
  },
  {
    id: 'limit_switch_no',
    name: 'Magnetic Reed / Limit Switch (NO)',
    shortName: 'Reed NO',
    domain: 'electrical',
    category: 'Sensors',
    ports: [
      { side: 'left', label: '1' },
      { side: 'right', label: '2' },
    ],
    defaults: { tag: 'a1', cylinder_tag: '1A1', trigger_pos: 0.96, tolerance: 0.06 },
    defaultSize: [80, 48],
    meta: { spec: '2-Wire NO · Reed', wiring: '24 VDC Contact', sensing: 'Magnetic Piston' },
  },
  {
    id: 'limit_switch_nc',
    name: 'Magnetic Reed / Limit Switch (NC)',
    shortName: 'Reed NC',
    domain: 'electrical',
    category: 'Sensors',
    ports: [
      { side: 'left', label: '1' },
      { side: 'right', label: '2' },
    ],
    defaults: { tag: 'a0', cylinder_tag: '1A1', trigger_pos: 0.04, tolerance: 0.06 },
    defaultSize: [80, 48],
    meta: { spec: '2-Wire NC · Reed', wiring: '24 VDC Contact', sensing: 'Magnetic Piston' },
  },
  {
    id: 'inductive_sensor',
    name: 'Inductive Proximity Sensor',
    shortName: 'Inductive',
    domain: 'electrical',
    category: 'Sensors',
    ports: [
      { side: 'left', label: '+', offset: 0.25 },
      { side: 'left', label: '-', offset: 0.75 },
      { side: 'right', label: 'OUT', offset: 0.5 },
    ],
    defaults: {
      tag: 'B1',
      output_type: 'PNP',
      contact_mode: 'NO',
      sensing_range_mm: 8,
      target_distance_mm: 20,
      target_material: 'steel',
      hysteresis_mm: 0.8,
      load_max_ma: 200,
      supply_min_v: 10,
      supply_max_v: 30,
      cylinder_tag: '',
      trigger_pos: 0.96,
      tolerance: 0.06,
      plc_input: '',
      actuated: false,
      efficiency: 94,
    },
    defaultSize: [96, 60],
    meta: { spec: 'PNP/NPN · Sn 8mm', wiring: '3-Wire 10–30 VDC', sensing: 'Ferrous / Metals' },
  },
  {
    id: 'capacitive_sensor',
    name: 'Capacitive Proximity Sensor',
    shortName: 'Capacitive',
    domain: 'electrical',
    category: 'Sensors',
    ports: [
      { side: 'left', label: '+', offset: 0.25 },
      { side: 'left', label: '-', offset: 0.75 },
      { side: 'right', label: 'OUT', offset: 0.5 },
    ],
    defaults: {
      tag: 'B2',
      output_type: 'PNP',
      contact_mode: 'NO',
      sensing_range_mm: 15,
      target_distance_mm: 25,
      target_material: 'water',
      sensitivity: 100,
      hysteresis_mm: 1.5,
      load_max_ma: 200,
      supply_min_v: 10,
      supply_max_v: 30,
      cylinder_tag: '',
      trigger_pos: 0.96,
      tolerance: 0.06,
      plc_input: '',
      actuated: false,
      efficiency: 94,
    },
    defaultSize: [96, 60],
    meta: { spec: 'PNP/NPN · Sn 15mm', wiring: '3-Wire 10–30 VDC', sensing: 'Metals, Liquids & Solids' },
  },
  {
    id: 'optical_sensor',
    name: 'Optical Photoelectric Sensor',
    shortName: 'Optical',
    domain: 'electrical',
    category: 'Sensors',
    ports: [
      { side: 'left', label: '+', offset: 0.25 },
      { side: 'left', label: '-', offset: 0.75 },
      { side: 'right', label: 'OUT', offset: 0.5 },
    ],
    defaults: {
      tag: 'B3',
      output_type: 'PNP',
      contact_mode: 'NO',
      optical_mode: 'diffuse',
      sensing_range_mm: 500,
      target_distance_mm: 750,
      hysteresis_mm: 15,
      load_max_ma: 150,
      supply_min_v: 10,
      supply_max_v: 30,
      cylinder_tag: '',
      trigger_pos: 0.96,
      tolerance: 0.06,
      plc_input: '',
      actuated: false,
      efficiency: 94,
    },
    defaultSize: [96, 60],
    meta: { spec: 'Diffuse/Retro · 500mm', wiring: '3-Wire 10–30 VDC', sensing: 'Light/Dark-ON Optical' },
  },
  {
    id: 'laser_sensor',
    name: 'Laser Precision Distance Sensor',
    shortName: 'Laser',
    domain: 'electrical',
    category: 'Sensors',
    ports: [
      { side: 'left', label: '+', offset: 0.25 },
      { side: 'left', label: '-', offset: 0.75 },
      { side: 'right', label: 'OUT', offset: 0.5 },
    ],
    defaults: {
      tag: 'B4',
      output_type: 'PNP',
      contact_mode: 'NO',
      sensing_range_mm: 2000,
      setpoint_mm: 250,
      target_distance_mm: 400,
      hysteresis_mm: 5,
      load_max_ma: 200,
      supply_min_v: 12,
      supply_max_v: 30,
      cylinder_tag: '',
      trigger_pos: 0.96,
      tolerance: 0.06,
      plc_input: '',
      actuated: false,
      efficiency: 94,
    },
    defaultSize: [96, 60],
    meta: { spec: 'Class 2 Red · 2000mm', wiring: '3-Wire 12–30 VDC', sensing: 'Precision Setpoint' },
  },
  {
    id: 'ir_sensor',
    name: 'IR Obstacle / Proximity Sensor',
    shortName: 'IR Sensor',
    domain: 'electrical',
    category: 'Sensors',
    ports: [
      { side: 'left', label: '+', offset: 0.25 },
      { side: 'left', label: '-', offset: 0.75 },
      { side: 'right', label: 'OUT', offset: 0.5 },
    ],
    defaults: {
      tag: 'IR1',
      output_type: 'PNP',
      contact_mode: 'NO',
      sensing_range_mm: 150,
      target_distance_mm: 240,
      hysteresis_mm: 10,
      ir_wavelength_nm: 940,
      load_max_ma: 100,
      supply_min_v: 3.3,
      supply_max_v: 24,
      cylinder_tag: '',
      trigger_pos: 0.96,
      tolerance: 0.06,
      plc_input: '',
      actuated: false,
      efficiency: 94,
    },
    defaultSize: [96, 60],
    meta: { spec: '940nm IR · 20–300mm', wiring: '3-Wire 3.3–24 VDC', sensing: 'IR Obstacle / Line Reflect' },
  },
  {
    id: 'ultrasonic_sensor',
    name: 'Ultrasonic Distance Sensor (HC-SR04)',
    shortName: 'Ultrasonic',
    domain: 'electrical',
    category: 'Sensors',
    ports: [
      { side: 'left', label: '+', offset: 0.25 },
      { side: 'left', label: '-', offset: 0.75 },
      { side: 'right', label: 'OUT', offset: 0.5 },
    ],
    defaults: {
      tag: 'US1',
      output_type: 'PNP',
      contact_mode: 'NO',
      sensing_range_mm: 4000,
      setpoint_mm: 300,
      target_distance_mm: 500,
      hysteresis_mm: 15,
      beam_angle_deg: 15,
      load_max_ma: 150,
      supply_min_v: 4.5,
      supply_max_v: 24,
      cylinder_tag: '',
      trigger_pos: 0.96,
      tolerance: 0.06,
      plc_input: '',
      actuated: false,
      efficiency: 94,
    },
    defaultSize: [96, 60],
    meta: { spec: '40kHz · 2cm–4m', wiring: '3-Wire 4.5–24 VDC', sensing: 'Ultrasonic Echo Threshold' },
  },
  {
    id: 'pir_sensor',
    name: 'PIR Motion Sensor (HC-SR501)',
    shortName: 'PIR Motion',
    domain: 'electrical',
    category: 'Sensors',
    ports: [
      { side: 'left', label: '+', offset: 0.25 },
      { side: 'left', label: '-', offset: 0.75 },
      { side: 'right', label: 'OUT', offset: 0.5 },
    ],
    defaults: {
      tag: 'PIR1',
      output_type: 'PNP',
      contact_mode: 'NO',
      sensing_range_mm: 7000,
      target_distance_mm: 9000,
      hysteresis_mm: 200,
      motion_detected: false,
      load_max_ma: 100,
      supply_min_v: 4.5,
      supply_max_v: 24,
      cylinder_tag: '',
      trigger_pos: 0.96,
      tolerance: 0.06,
      plc_input: '',
      actuated: false,
      efficiency: 94,
    },
    defaultSize: [96, 60],
    meta: { spec: 'Pyroelectric · 7m 120°', wiring: '3-Wire 4.5–24 VDC', sensing: 'Warm-Body Motion Detect' },
  },
  {
    id: 'ldr_sensor',
    name: 'LDR Photoresistor Light Sensor',
    shortName: 'LDR Light',
    domain: 'electrical',
    category: 'Sensors',
    ports: [
      { side: 'left', label: '+', offset: 0.25 },
      { side: 'left', label: '-', offset: 0.75 },
      { side: 'right', label: 'OUT', offset: 0.5 },
    ],
    defaults: {
      tag: 'LDR1',
      output_type: 'PNP',
      contact_mode: 'NO',
      light_lux: 150,
      lux_threshold: 400,
      hysteresis_lux: 25,
      sensing_range_mm: 400,
      target_distance_mm: 600,
      hysteresis_mm: 25,
      load_max_ma: 100,
      supply_min_v: 3.3,
      supply_max_v: 24,
      cylinder_tag: '',
      trigger_pos: 0.96,
      tolerance: 0.06,
      plc_input: '',
      actuated: false,
      efficiency: 94,
    },
    defaultSize: [96, 60],
    meta: { spec: 'CdS · 0–2000 Lux', wiring: '3-Wire 3.3–24 VDC', sensing: 'Ambient Light Comparator' },
  },
  {
    id: 'temp_sensor',
    name: 'LM35 / NTC Temperature Sensor',
    shortName: 'Temp LM35',
    domain: 'electrical',
    category: 'Sensors',
    ports: [
      { side: 'left', label: '+', offset: 0.25 },
      { side: 'left', label: '-', offset: 0.75 },
      { side: 'right', label: 'OUT', offset: 0.5 },
    ],
    defaults: {
      tag: 'TH1',
      output_type: 'PNP',
      contact_mode: 'NO',
      ambient_temp_c: 25,
      temp_threshold_c: 60,
      hysteresis_c: 2,
      sensing_range_mm: 60,
      target_distance_mm: 25,
      hysteresis_mm: 2,
      load_max_ma: 100,
      supply_min_v: 3.3,
      supply_max_v: 24,
      cylinder_tag: '',
      trigger_pos: 0.96,
      tolerance: 0.06,
      plc_input: '',
      actuated: false,
      efficiency: 94,
    },
    defaultSize: [96, 60],
    meta: { spec: '-40..150°C · LM35', wiring: '3-Wire 3.3–24 VDC', sensing: 'Thermal Setpoint Switch' },
  },
  {
    id: 'hall_sensor',
    name: 'Hall-Effect Magnetic Sensor',
    shortName: 'Hall Magnet',
    domain: 'electrical',
    category: 'Sensors',
    ports: [
      { side: 'left', label: '+', offset: 0.25 },
      { side: 'left', label: '-', offset: 0.75 },
      { side: 'right', label: 'OUT', offset: 0.5 },
    ],
    defaults: {
      tag: 'HAL1',
      output_type: 'PNP',
      contact_mode: 'NO',
      sensing_range_mm: 20,
      target_distance_mm: 35,
      hysteresis_mm: 2,
      flux_mt: 12,
      load_max_ma: 150,
      supply_min_v: 3.3,
      supply_max_v: 24,
      cylinder_tag: '',
      trigger_pos: 0.96,
      tolerance: 0.06,
      plc_input: '',
      actuated: false,
      efficiency: 94,
    },
    defaultSize: [96, 60],
    meta: { spec: 'A3144 · Sn 20mm', wiring: '3-Wire 3.3–24 VDC', sensing: 'Magnetic Field / Pole' },
  },
  {
    id: 'relay_contact_no',
    name: 'Relay Contact (NO)',
    shortName: 'Contact NO',
    domain: 'electrical',
    category: 'Switches',
    ports: [
      { side: 'left', label: '1' },
      { side: 'right', label: '2' },
    ],
    defaults: { tag: 'K1' },
    defaultSize: [80, 48],
  },
  {
    id: 'relay_contact_nc',
    name: 'Relay Contact (NC)',
    shortName: 'Contact NC',
    domain: 'electrical',
    category: 'Switches',
    ports: [
      { side: 'left', label: '1' },
      { side: 'right', label: '2' },
    ],
    defaults: { tag: 'K1' },
    defaultSize: [80, 48],
  },
  {
    id: 'lamp',
    name: 'Indicator Lamp',
    shortName: 'Lamp',
    domain: 'electrical',
    category: 'Loads',
    ports: [
      { side: 'left', label: 'A' },
      { side: 'right', label: 'K' },
    ],
    defaults: { color: '#f59e0b', resistance: 48, efficiency: 85 },
    defaultSize: [64, 56],
  },
  {
    id: 'led_indicator',
    name: 'Panel LED Indicator',
    shortName: 'LED',
    domain: 'electrical',
    category: 'Loads',
    ports: [
      { side: 'left', label: 'A' },
      { side: 'right', label: 'K' },
    ],
    defaults: {
      color: 'emerald',
      vf: 2.0,
      resistance: 220,
      max_current_ma: 20,
      led_style: '5mm',
      blink_mode: 'steady',
      efficiency: 88,
    },
    defaultSize: [64, 52],
    meta: { spec: '2.0V Vf · 20mA Pilot · Editable', wiring: 'A Anode -> K Cathode', sensing: 'Polarity Sensitive' },
  },
  {
    id: 'buzzer',
    name: 'Audible Alarm Buzzer',
    shortName: 'Buzzer',
    domain: 'electrical',
    category: 'Loads',
    ports: [
      { side: 'left', label: 'A' },
      { side: 'right', label: 'K' },
    ],
    defaults: { resistance: 120, freq_hz: 2400, efficiency: 75 },
    defaultSize: [68, 54],
  },
  {
    id: 'solenoid',
    name: 'Valve Solenoid Coil',
    shortName: 'Solenoid',
    domain: 'electrical',
    category: 'Loads',
    ports: [
      { side: 'left', label: 'A' },
      { side: 'right', label: 'K' },
    ],
    defaults: { tag: 'Y1', resistance: 24, inductance_mh: 40, frequency: 0, efficiency: 82 },
    defaultSize: [76, 52],
  },
  {
    id: 'relay',
    name: 'Relay Coil',
    shortName: 'Relay',
    domain: 'electrical',
    category: 'Loads',
    ports: [
      { side: 'left', label: 'A1' },
      { side: 'right', label: 'A2' },
    ],
    defaults: { tag: 'K1', resistance: 120, inductance_mh: 80, frequency: 0, efficiency: 86 },
    defaultSize: [76, 52],
  },
  {
    id: 'relay_module',
    name: '2-Ch Opto-Relay Module',
    shortName: '2-Ch Relay',
    domain: 'electrical',
    category: 'Loads',
    ports: [
      { side: 'left', label: 'VCC', offset: 0.2 },
      { side: 'left', label: 'GND', offset: 0.44 },
      { side: 'left', label: 'IN1', offset: 0.68 },
      { side: 'left', label: 'IN2', offset: 0.88 },
      { side: 'right', label: 'COM1', offset: 0.2 },
      { side: 'right', label: 'NO1', offset: 0.44 },
      { side: 'right', label: 'COM2', offset: 0.68 },
      { side: 'right', label: 'NO2', offset: 0.88 },
    ],
    defaults: {
      trigger_level: 'HIGH',
      resistance: 240,
      auto_power: true,
      efficiency: 92,
    },
    defaultSize: [144, 108],
    meta: {
      spec: '3.3–24V Opto Input · 2× 10A NO',
      wiring: 'IN1/IN2 -> MCU · COM/NO -> Load',
      sensing: 'Galvanic Optocoupler Isolation',
    },
  },
  // Passives & Power Electronics
  {
    id: 'resistor',
    name: 'Industrial Power Resistor',
    shortName: 'Resistor',
    domain: 'electrical',
    category: 'Passives',
    ports: [
      { side: 'left', label: '1' },
      { side: 'right', label: '2' },
    ],
    defaults: { resistance: 100, power_rating_w: 5, efficiency: 100 },
    defaultSize: [84, 44],
    meta: { spec: 'V = I·R · Ohmic Load', wiring: 'Non-Polarized 1 <-> 2', sensing: 'I²R Thermal Check' },
  },
  {
    id: 'potentiometer',
    name: 'Rotary Potentiometer (3-Term)',
    shortName: 'Potentiom.',
    domain: 'electrical',
    category: 'Passives',
    ports: [
      { side: 'left', label: '1' },
      { side: 'top', label: 'W' },
      { side: 'right', label: '2' },
    ],
    defaults: { resistance: 1000, wiper_pct: 50, efficiency: 100 },
    defaultSize: [88, 56],
    meta: { spec: 'Precision Divider · 0–100%', wiring: '1-W-2 Divider', sensing: 'Analog Reference' },
  },
  {
    id: 'capacitor',
    name: 'Electrolytic Filter Capacitor',
    shortName: 'Capacitor',
    domain: 'electrical',
    category: 'Passives',
    ports: [
      { side: 'left', label: '+' },
      { side: 'right', label: '-' },
    ],
    defaults: { capacitance_uf: 1000, rated_v: 50, esr_ohm: 0.2, frequency: 0, efficiency: 98 },
    defaultSize: [80, 52],
    meta: { spec: 'Xc = 1/(2πfC) · I = C·dV/dt', wiring: '+ Anode -> - Return', sensing: 'DC Storage & AC Reactance' },
  },
  {
    id: 'inductor',
    name: 'Choke / Line Inductor',
    shortName: 'Inductor',
    domain: 'electrical',
    category: 'Passives',
    ports: [
      { side: 'left', label: '1' },
      { side: 'right', label: '2' },
    ],
    defaults: { inductance_mh: 100, dcr_ohm: 2, frequency: 0, efficiency: 96 },
    defaultSize: [84, 48],
    meta: { spec: 'Xl = 2πfL · Z = √(R² + Xl²)', wiring: 'Series Line Choke', sensing: 'Inductive Reactance & Impedance' },
  },
  {
    id: 'ideal_diode',
    name: 'Ideal Diode (0V Forward Bias)',
    shortName: 'Ideal Diode',
    domain: 'electrical',
    category: 'Semiconductors',
    ports: [
      { side: 'left', label: 'A' },
      { side: 'right', label: 'K' },
    ],
    defaults: { vf: 0, max_current_a: 20, efficiency: 100 },
    defaultSize: [76, 46],
    meta: {
      spec: 'Vf = 0V · Ideal Forward-Bias',
      wiring: 'A Anode -> K Cathode',
      sensing: 'Va > Vk Conducts · Reverse Blocks',
    },
  },
  {
    id: 'diode',
    name: 'Power Rectifier Diode',
    shortName: 'PN Diode',
    domain: 'electrical',
    category: 'Semiconductors',
    ports: [
      { side: 'left', label: 'A' },
      { side: 'right', label: 'K' },
    ],
    defaults: { vf: 0.7, max_current_a: 10, efficiency: 95 },
    defaultSize: [76, 46],
    meta: { spec: '0.7V Silicon · 10A', wiring: 'A Anode -> K Cathode', sensing: 'PN Junction Rectifier' },
  },
  {
    id: 'schottky_diode',
    name: 'Schottky Barrier Diode',
    shortName: 'Schottky',
    domain: 'electrical',
    category: 'Semiconductors',
    ports: [
      { side: 'left', label: 'A' },
      { side: 'right', label: 'K' },
    ],
    defaults: { vf: 0.3, max_current_a: 15, efficiency: 97 },
    defaultSize: [76, 46],
    meta: { spec: '0.3V Low-Vf · 15A', wiring: 'A Anode -> K Cathode', sensing: 'Fast Schottky Barrier' },
  },
  {
    id: 'zener_diode',
    name: 'Zener Voltage Regulator Diode',
    shortName: 'Zener Diode',
    domain: 'electrical',
    category: 'Semiconductors',
    ports: [
      { side: 'left', label: 'A' },
      { side: 'right', label: 'K' },
    ],
    defaults: { vf: 0.7, vz: 5.1, max_current_a: 5, efficiency: 92 },
    defaultSize: [76, 46],
    meta: { spec: 'Vz = 5.1V Clamp · Vf = 0.7V', wiring: 'A Anode · K Reverse Clamp', sensing: 'Zener Voltage Clamp' },
  },
  {
    id: 'bridge_rectifier',
    name: 'Full-Wave Bridge Rectifier',
    shortName: 'Bridge Rect.',
    domain: 'electrical',
    category: 'Semiconductors',
    ports: [
      { side: 'left', label: 'AC1', offset: 0.3 },
      { side: 'left', label: 'AC2', offset: 0.7 },
      { side: 'right', label: '+', offset: 0.3 },
      { side: 'right', label: '-', offset: 0.7 },
    ],
    defaults: { vf: 1.4, efficiency: 94 },
    defaultSize: [104, 76],
    meta: { spec: '4-Diode Graetz Bridge', wiring: 'AC1/AC2 In · +/- DC Out', sensing: 'Full-Wave Rectification' },
  },
  {
    id: 'transformer',
    name: 'Ideal Transformer (Step-Up / Step-Down)',
    shortName: 'Transformer',
    domain: 'electrical',
    category: 'Passives',
    ports: [
      { side: 'left', label: 'P1', offset: 0.3 },
      { side: 'left', label: 'P2', offset: 0.7 },
      { side: 'right', label: 'S1', offset: 0.3 },
      { side: 'right', label: 'S2', offset: 0.7 },
    ],
    defaults: { primary_turns: 100, secondary_turns: 50, efficiency: 100 },
    defaultSize: [96, 68],
    meta: {
      spec: 'Vs = Vp·(Ns/Np) · Ip = Is·(Ns/Np)',
      wiring: 'P1/P2 Primary · S1/S2 Secondary',
      sensing: 'Galvanic AC Transformer',
    },
  },
  // Measuring Instruments
  {
    id: 'voltmeter',
    name: 'Digital Voltmeter (10 MΩ)',
    shortName: 'Voltmeter',
    domain: 'electrical',
    category: 'Instruments',
    ports: [
      { side: 'left', label: '+' },
      { side: 'right', label: '-' },
    ],
    defaults: { range_v: 500 },
    defaultSize: [88, 60],
    meta: { spec: '10 MΩ High-Z · True Readout', wiring: 'Parallel Across Nodes', sensing: 'ΔV = V+ - V-' },
  },
  {
    id: 'ammeter',
    name: 'Digital Ammeter (0.05 Ω Shunt)',
    shortName: 'Ammeter',
    domain: 'electrical',
    category: 'Instruments',
    ports: [
      { side: 'left', label: '+' },
      { side: 'right', label: '-' },
    ],
    defaults: { range_a: 20 },
    defaultSize: [88, 60],
    meta: { spec: '0.05 Ω Shunt · Series Loop', wiring: 'Wire in Series + -> -', sensing: 'Ohm Shunt Current' },
  },
  {
    id: 'multimeter',
    name: 'Industrial Digital Multimeter',
    shortName: 'Multimeter',
    domain: 'electrical',
    category: 'Instruments',
    ports: [
      { side: 'left', label: '+' },
      { side: 'right', label: '-' },
    ],
    defaults: { meter_mode: 'VOLTS' },
    defaultSize: [96, 68],
    meta: { spec: 'V / A / Ω / W Multi-Mode', wiring: '+ Red · - COM Black', sensing: 'Selectable Probe Mode' },
  },
  {
    id: 'wattmeter',
    name: 'Power & Efficiency Analyzer',
    shortName: 'Wattmeter',
    domain: 'electrical',
    category: 'Instruments',
    ports: [
      { side: 'left', label: 'IN+' },
      { side: 'right', label: 'OUT+' },
      { side: 'bottom', label: 'GND' },
    ],
    defaults: {},
    defaultSize: [104, 68],
    meta: { spec: 'True Active Power (W)', wiring: 'IN+ -> OUT+ Series + GND', sensing: 'P = V · I Real-Time' },
  },
  // Protection & Level-5 Automation Modules
  {
    id: 'fuse',
    name: 'Fuse',
    shortName: 'Fuse',
    domain: 'electrical',
    category: 'Protection',
    ports: [
      { side: 'left', label: '1' },
      { side: 'right', label: '2' },
    ],
    defaults: { rating_a: 5 },
    defaultSize: [76, 44],
  },
  {
    id: 'circuit_breaker',
    name: 'Thermal-Magnetic MCB Breaker',
    shortName: 'MCB Breaker',
    domain: 'electrical',
    category: 'Protection',
    ports: [
      { side: 'left', label: '1' },
      { side: 'right', label: '2' },
    ],
    defaults: { rating_a: 6, efficiency: 99, actuated: true },
    defaultSize: [84, 52],
    meta: { spec: 'Resettable Overcurrent MCB', wiring: 'Series Line Protection', sensing: 'Click to Trip/Reset' },
  },
  {
    id: 'vfd_drive',
    name: 'VFD Variable Frequency Drive',
    shortName: 'VFD Drive',
    domain: 'electrical',
    category: 'Automation L5',
    ports: [
      { side: 'left', label: 'L1', offset: 0.25 },
      { side: 'left', label: 'N', offset: 0.55 },
      { side: 'left', label: 'IN', offset: 0.85 },
      { side: 'right', label: 'U', offset: 0.3 },
      { side: 'right', label: 'V', offset: 0.7 },
    ],
    defaults: { freq_hz: 50, voltage: 230, auto_power: true, efficiency: 96 },
    defaultSize: [128, 92],
    meta: { spec: 'Level-5 Inverter · V/f Control', wiring: 'L1/N Mains · IN Run · U/V Out', sensing: 'Sine PWM Output' },
  },
  {
    id: 'buck_converter',
    name: 'DC-DC Buck Regulator',
    shortName: 'DC-DC Buck',
    domain: 'electrical',
    category: 'Automation L5',
    ports: [
      { side: 'left', label: 'IN+' },
      { side: 'bottom', label: 'GND' },
      { side: 'right', label: 'OUT+' },
    ],
    defaults: { v_out: 12, efficiency: 92 },
    defaultSize: [104, 64],
    meta: { spec: 'Step-Down Switching Reg', wiring: 'IN+ -> Regulated OUT+ / GND', sensing: 'Efficiency Loss Modeled' },
  },
  {
    id: 'ssr_module',
    name: 'Solid State Relay (SSR)',
    shortName: 'SSR',
    domain: 'electrical',
    category: 'Automation L5',
    ports: [
      { side: 'left', label: 'IN+', offset: 0.3 },
      { side: 'left', label: 'IN-', offset: 0.7 },
      { side: 'right', label: 'L1', offset: 0.3 },
      { side: 'right', label: 'T1', offset: 0.7 },
    ],
    defaults: { trigger_v: 3.0, resistance: 240, zero_cross: true, max_load_a: 25, actuated: false, efficiency: 98 },
    defaultSize: [108, 72],
    meta: { spec: '3–32V DC Control · 24–480V AC Load', wiring: 'IN+/IN- DC Gate · L1/T1 AC Switch', sensing: 'Opto-TRIAC · Zero-Cross' },
  },
  // Proteus Interactive Logic, Semiconductors, Actuators & Displays
  {
    id: 'logic_state',
    name: 'Logic State Toggle (0 / 1)',
    shortName: 'LOGICSTATE',
    domain: 'electrical',
    category: 'Logic & Probes',
    ports: [{ side: 'right', label: 'OUT' }],
    defaults: { actuated: false, high_v: 5 },
    defaultSize: [72, 48],
    meta: {
      spec: 'Proteus Interactive Source · 0V / 5V',
      wiring: 'OUT -> Digital Gate / MCU Pin',
      sensing: 'Click to Toggle 0 / 1',
    },
  },
  {
    id: 'logic_probe',
    name: 'Logic Probe Big (0 / 1 / ?)',
    shortName: 'LOGICPROBE',
    domain: 'electrical',
    category: 'Logic & Probes',
    ports: [{ side: 'left', label: 'IN' }],
    defaults: { threshold_v: 2.0, low_max_v: 0.8 },
    defaultSize: [72, 48],
    meta: {
      spec: 'TTL/CMOS Indicator · HIGH >= 2.0V',
      wiring: 'IN -> Any Logic / MCU Net',
      sensing: '1 HIGH · 0 LOW · ? Hi-Z',
    },
  },
  {
    id: 'clock_generator',
    name: 'Digital Clock Pulse Generator',
    shortName: 'DCLOCK',
    domain: 'electrical',
    category: 'Logic & Probes',
    ports: [{ side: 'right', label: 'CLK' }],
    defaults: { freq_hz: 2, voltage: 5, duty_pct: 50, running: true },
    defaultSize: [84, 54],
    meta: {
      spec: '0.2–20 Hz Square Pulse · 3.3–24V',
      wiring: 'CLK -> Clock / Interrupt Input',
      sensing: 'Programmable Duty & Frequency',
    },
  },
  {
    id: 'npn_transistor',
    name: 'NPN BJT Transistor (2N2222 / BC547)',
    shortName: 'NPN BJT',
    domain: 'electrical',
    category: 'Semiconductors',
    ports: [
      { side: 'left', label: 'B' },
      { side: 'top', label: 'C' },
      { side: 'bottom', label: 'E' },
    ],
    defaults: { vbe_on: 0.7, r_on: 1.5, r_be: 1000, max_current_a: 2, efficiency: 94 },
    defaultSize: [80, 80],
    meta: {
      spec: 'BJT NPN Switch · Vbe >= 0.7V',
      wiring: 'B Base · C Collector · E Emitter',
      sensing: 'Low-Side / Driver Stage',
    },
  },
  {
    id: 'nmos_fet',
    name: 'N-Channel Logic MOSFET (IRLZ44N)',
    shortName: 'N-MOSFET',
    domain: 'electrical',
    category: 'Semiconductors',
    ports: [
      { side: 'left', label: 'G' },
      { side: 'top', label: 'D' },
      { side: 'bottom', label: 'S' },
    ],
    defaults: { v_th: 2.0, r_ds_on: 0.2, max_current_a: 10, efficiency: 97 },
    defaultSize: [80, 80],
    meta: {
      spec: 'Logic-Level NMOS · Vgs >= 2.0V · 0.2 Ω',
      wiring: 'G Gate · D Drain · S Source',
      sensing: 'MCU-Driven Power MOSFET',
    },
  },
  {
    id: 'optocoupler',
    name: 'PC817 Optocoupler / Optoisolator',
    shortName: 'PC817 Opto',
    domain: 'electrical',
    category: 'Semiconductors',
    ports: [
      { side: 'left', label: 'A', offset: 0.28 },
      { side: 'left', label: 'K', offset: 0.72 },
      { side: 'right', label: 'C', offset: 0.28 },
      { side: 'right', label: 'E', offset: 0.72 },
    ],
    defaults: { vf: 1.2, r_led: 100, r_on: 2.0, efficiency: 92 },
    defaultSize: [96, 72],
    meta: {
      spec: 'Galvanic Opto-Isolator · Vf = 1.2V',
      wiring: 'A/K Input LED · C/E Phototransistor',
      sensing: 'MCU -> 24V Isolation',
    },
  },
  {
    id: 'dc_motor',
    name: 'Brushed DC Motor (Proteus Model)',
    shortName: 'DC Motor',
    domain: 'electrical',
    category: 'Motors & Servos',
    ports: [
      { side: 'left', label: '+' },
      { side: 'right', label: '-' },
    ],
    defaults: { resistance: 12, rated_v: 12, max_rpm: 3000, efficiency: 86 },
    defaultSize: [88, 76],
    meta: {
      spec: 'Bidirectional PMDC · CW / CCW',
      wiring: '+ / - Reversible Polarity',
      sensing: 'Live RPM & Rotor Angle',
    },
  },
  {
    id: 'servo_motor',
    name: 'SG90 Micro Servo Motor (0°–180°)',
    shortName: 'Servo SG90',
    domain: 'electrical',
    category: 'Motors & Servos',
    ports: [
      { side: 'left', label: 'VCC', offset: 0.22 },
      { side: 'left', label: 'GND', offset: 0.5 },
      { side: 'left', label: 'PWM', offset: 0.78 },
    ],
    defaults: { min_angle: 0, max_angle: 180, logic_v: 5, auto_power: true, efficiency: 85 },
    defaultSize: [108, 76],
    meta: {
      spec: '0°–180° Positional Servo · Servo.write / PWM',
      wiring: 'VCC (5V) · GND · PWM (MCU Pin)',
      sensing: 'Rotating Servo Horn Angle',
    },
  },
  {
    id: 'seven_seg',
    name: '7-Segment BCD / Hex LED Display',
    shortName: '7-Seg BCD',
    domain: 'electrical',
    category: 'Displays',
    ports: [
      { side: 'left', label: 'D0', offset: 0.2 },
      { side: 'left', label: 'D1', offset: 0.4 },
      { side: 'left', label: 'D2', offset: 0.6 },
      { side: 'left', label: 'D3', offset: 0.8 },
      { side: 'bottom', label: 'GND' },
    ],
    defaults: { color: 'red', threshold_v: 2.0, manual_digit: -1 },
    defaultSize: [88, 108],
    meta: {
      spec: '4-Bit BCD/Hex Decoder (0–F)',
      wiring: 'D0 (LSB)–D3 (MSB) · GND',
      sensing: 'Live 7-Segment LED Matrix',
    },
  },
  {
    id: 'lcd_16x2',
    name: 'LM016L 16×2 Character LCD',
    shortName: '16×2 LCD',
    domain: 'electrical',
    category: 'Displays',
    ports: [
      { side: 'bottom', label: 'VCC', offset: 0.12 },
      { side: 'bottom', label: 'GND', offset: 0.24 },
      { side: 'bottom', label: 'RS', offset: 0.4 },
      { side: 'bottom', label: 'EN', offset: 0.52 },
      { side: 'bottom', label: 'D4', offset: 0.66 },
      { side: 'bottom', label: 'D5', offset: 0.76 },
      { side: 'bottom', label: 'D6', offset: 0.86 },
      { side: 'bottom', label: 'D7', offset: 0.94 },
    ],
    defaults: { line1: 'FluidSim Studio', line2: 'Ready 5.0V', backlight_color: 'green', auto_power: true },
    defaultSize: [176, 96],
    meta: {
      spec: 'HD44780 4-Bit Bus · 16×2 Backlit',
      wiring: 'VCC/GND · RS/EN · D4–D7',
      sensing: 'Live Nibble & Text Display',
    },
  },

  // ==================== DIGITAL & CONTROL ====================
  {
    id: 'and_gate',
    name: 'AND Gate',
    shortName: 'AND',
    domain: 'digital',
    category: 'Logic Gates',
    ports: [
      { side: 'left', label: 'A', offset: 0.3 },
      { side: 'left', label: 'B', offset: 0.7 },
      { side: 'right', label: 'Y' },
    ],
    defaults: {},
    defaultSize: [84, 56],
  },
  {
    id: 'or_gate',
    name: 'OR Gate',
    shortName: 'OR',
    domain: 'digital',
    category: 'Logic Gates',
    ports: [
      { side: 'left', label: 'A', offset: 0.3 },
      { side: 'left', label: 'B', offset: 0.7 },
      { side: 'right', label: 'Y' },
    ],
    defaults: {},
    defaultSize: [84, 56],
  },
  {
    id: 'not_gate',
    name: 'NOT Gate',
    shortName: 'NOT',
    domain: 'digital',
    category: 'Logic Gates',
    ports: [
      { side: 'left', label: 'A' },
      { side: 'right', label: 'Y' },
    ],
    defaults: {},
    defaultSize: [76, 52],
  },
  {
    id: 'nand_gate',
    name: 'NAND Gate',
    shortName: 'NAND',
    domain: 'digital',
    category: 'Logic Gates',
    ports: [
      { side: 'left', label: 'A', offset: 0.3 },
      { side: 'left', label: 'B', offset: 0.7 },
      { side: 'right', label: 'Y' },
    ],
    defaults: {},
    defaultSize: [84, 56],
  },
  {
    id: 'nor_gate',
    name: 'NOR Gate',
    shortName: 'NOR',
    domain: 'digital',
    category: 'Logic Gates',
    ports: [
      { side: 'left', label: 'A', offset: 0.3 },
      { side: 'left', label: 'B', offset: 0.7 },
      { side: 'right', label: 'Y' },
    ],
    defaults: {},
    defaultSize: [84, 56],
  },
  {
    id: 'xor_gate',
    name: 'XOR Gate',
    shortName: 'XOR',
    domain: 'digital',
    category: 'Logic Gates',
    ports: [
      { side: 'left', label: 'A', offset: 0.3 },
      { side: 'left', label: 'B', offset: 0.7 },
      { side: 'right', label: 'Y' },
    ],
    defaults: {},
    defaultSize: [84, 56],
  },
  {
    id: 'timer',
    name: 'On-Delay Timer',
    shortName: 'Timer',
    domain: 'digital',
    category: 'Sequential',
    ports: [
      { side: 'left', label: 'IN' },
      { side: 'right', label: 'OUT' },
    ],
    defaults: { delay_s: 2.0 },
    defaultSize: [88, 56],
  },
  {
    id: 'sr_latch',
    name: 'SR Latch',
    shortName: 'SR Latch',
    domain: 'digital',
    category: 'Sequential',
    ports: [
      { side: 'left', label: 'S', offset: 0.3 },
      { side: 'left', label: 'R', offset: 0.7 },
      { side: 'right', label: 'Q' },
    ],
    defaults: {},
    defaultSize: [88, 56],
  },
  {
    id: 'plc',
    name: 'Mini Logic PLC (2I/2O)',
    shortName: 'Mini PLC',
    domain: 'digital',
    category: 'Controllers',
    ports: [
      { side: 'left', label: 'I1', offset: 0.3 },
      { side: 'left', label: 'I2', offset: 0.7 },
      { side: 'right', label: 'Q1', offset: 0.3 },
      { side: 'right', label: 'Q2', offset: 0.7 },
    ],
    defaults: { logic: 'AND' },
    defaultSize: [100, 68],
  },
  {
    id: 'plc_8i8o',
    name: 'Compact PLC (8 DI / 8 DO)',
    shortName: 'PLC 8I/8O',
    domain: 'digital',
    category: 'Controllers',
    ports: [
      { side: 'left', label: '24V', offset: 0.3 },
      { side: 'left', label: '0V', offset: 0.7 },
      ...PLC_INPUT_PORTS.map((lbl, idx) => ({
        side: 'top' as PortSide,
        label: lbl,
        offset: 0.1 + idx * (0.8 / 7),
      })),
      ...PLC_OUTPUT_PORTS.map((lbl, idx) => ({
        side: 'bottom' as PortSide,
        label: lbl,
        offset: 0.1 + idx * (0.8 / 7),
      })),
    ],
    defaults: { program: DEFAULT_PLC_PROGRAM, auto_power: true },
    defaultSize: [280, 100],
  },
  {
    id: 'esp32_devkit',
    name: 'ESP32-WROOM-32 DevKit V1 (Wi-Fi/BLE MCU)',
    shortName: 'ESP32 DevKit',
    domain: 'digital',
    category: 'Microcontrollers',
    ports: MCU_BOARD_SPECS.esp32_devkit.pins.map((p) => ({
      side: p.side as PortSide,
      label: p.label,
      offset: p.offset,
    })),
    defaults: {
      mode: 'follow',
      program: MCU_BOARD_SPECS.esp32_devkit.defaultProgram,
      uploaded_firmware: MCU_BOARD_SPECS.esp32_devkit.defaultFirmware,
      firmware_revision: 1,
      firmware_filename: 'esp32_sequencer.ino',
      delay_s: 1.5,
      blink_hz: 1.0,
      auto_power: true,
      efficiency: 90,
    },
    defaultSize: [...MCU_BOARD_SPECS.esp32_devkit.defaultSize],
    meta: {
      spec: 'ESP32-WROOM-32 · 30-Pin · 3.3V · 240MHz',
      wiring: 'EN Reset · VP/VN/ADC · PWM · GPIO2 LED',
      sensing: 'Wi-Fi/BLE Embedded MCU',
    },
  },
  {
    id: 'stm32_nucleo',
    name: 'STM32F446RE Nucleo-64 ARM Controller',
    shortName: 'STM32 Nucleo',
    domain: 'digital',
    category: 'Microcontrollers',
    ports: MCU_BOARD_SPECS.stm32_nucleo.pins.map((p) => ({
      side: p.side as PortSide,
      label: p.label,
      offset: p.offset,
    })),
    defaults: {
      mode: 'follow',
      program: MCU_BOARD_SPECS.stm32_nucleo.defaultProgram,
      uploaded_firmware: MCU_BOARD_SPECS.stm32_nucleo.defaultFirmware,
      firmware_revision: 1,
      firmware_filename: 'stm32_control.cpp',
      delay_s: 1.5,
      blink_hz: 1.0,
      auto_power: true,
      efficiency: 90,
    },
    defaultSize: [...MCU_BOARD_SPECS.stm32_nucleo.defaultSize],
    meta: {
      spec: 'STM32F446RE Nucleo-64 · 32-Pin · 3.3V · 180MHz',
      wiring: 'ST-LINK + Morpho · PA/PB/PC ADC & PWM · NRST · PC13 LED',
      sensing: 'Industrial ARM Cortex-M4 Controller',
    },
  },
  {
    id: 'mcu_arduino',
    name: 'Arduino Uno R3 (ATmega328P)',
    shortName: 'Arduino Uno',
    domain: 'digital',
    category: 'Microcontrollers',
    ports: MCU_BOARD_SPECS.mcu_arduino.pins.map((p) => ({
      side: p.side as PortSide,
      label: p.label,
      offset: p.offset,
    })),
    defaults: {
      mode: 'follow',
      program: MCU_BOARD_SPECS.mcu_arduino.defaultProgram,
      uploaded_firmware: MCU_BOARD_SPECS.mcu_arduino.defaultFirmware,
      firmware_revision: 1,
      firmware_filename: 'arduino_blink.ino',
      delay_s: 1.5,
      blink_hz: 1.0,
      auto_power: true,
      efficiency: 90,
    },
    defaultSize: [...MCU_BOARD_SPECS.mcu_arduino.defaultSize],
    meta: {
      spec: 'ATmega328P Uno R3 · 25-Pin · 5V · 16MHz',
      wiring: 'D0–D13 (6 PWM~) · A0–A5 ADC · VIN/5V/3V3/RST',
      sensing: '5V TTL Prototyping MCU',
    },
  },
  {
    id: 'arduino_nano',
    name: 'Arduino Nano V3 (ATmega328P)',
    shortName: 'Nano V3',
    domain: 'digital',
    category: 'Microcontrollers',
    ports: MCU_BOARD_SPECS.arduino_nano.pins.map((p) => ({
      side: p.side as PortSide,
      label: p.label,
      offset: p.offset,
    })),
    defaults: {
      mode: 'follow',
      program: MCU_BOARD_SPECS.arduino_nano.defaultProgram,
      uploaded_firmware: MCU_BOARD_SPECS.arduino_nano.defaultFirmware,
      firmware_revision: 1,
      firmware_filename: 'arduino_nano.ino',
      delay_s: 1.5,
      blink_hz: 1.0,
      auto_power: true,
      efficiency: 90,
    },
    defaultSize: [...MCU_BOARD_SPECS.arduino_nano.defaultSize],
    meta: {
      spec: 'Arduino Nano V3 · 30-Pin DIP · 5V · 16MHz',
      wiring: 'D0–D13 (6 PWM~) · A0–A7 ADC · VIN/5V/RST/RST2',
      sensing: 'Breadboard 5V AVR Board',
    },
  },
  {
    id: 'arduino_mega',
    name: 'Arduino Mega 2560 R3 (ATmega2560)',
    shortName: 'Mega 2560',
    domain: 'digital',
    category: 'Microcontrollers',
    ports: MCU_BOARD_SPECS.arduino_mega.pins.map((p) => ({
      side: p.side as PortSide,
      label: p.label,
      offset: p.offset,
    })),
    defaults: {
      mode: 'follow',
      program: MCU_BOARD_SPECS.arduino_mega.defaultProgram,
      uploaded_firmware: MCU_BOARD_SPECS.arduino_mega.defaultFirmware,
      firmware_revision: 1,
      firmware_filename: 'mega2560_seq.ino',
      delay_s: 1.5,
      blink_hz: 1.0,
      auto_power: true,
      efficiency: 90,
    },
    defaultSize: [...MCU_BOARD_SPECS.arduino_mega.defaultSize],
    meta: {
      spec: 'ATmega2560 Mega R3 · 41-Pin · 5V · 16MHz',
      wiring: 'D0–D53 PWM · A0–A11 ADC · VIN/5V/3V3/RST',
      sensing: 'High-I/O Industrial AVR Board',
    },
  },
  {
    id: 'atmega8',
    name: 'ATmega8A-PU (28-Pin PDIP AVR MCU)',
    shortName: 'ATmega8',
    domain: 'digital',
    category: 'Microcontrollers',
    ports: MCU_BOARD_SPECS.atmega8.pins.map((p) => ({
      side: p.side as PortSide,
      label: p.label,
      offset: p.offset,
    })),
    defaults: {
      mode: 'follow',
      program: MCU_BOARD_SPECS.atmega8.defaultProgram,
      uploaded_firmware: MCU_BOARD_SPECS.atmega8.defaultFirmware,
      firmware_revision: 1,
      firmware_filename: 'atmega8_main.c',
      delay_s: 1.5,
      blink_hz: 1.0,
      auto_power: true,
      efficiency: 90,
    },
    defaultSize: [...MCU_BOARD_SPECS.atmega8.defaultSize],
    meta: {
      spec: 'ATmega8A-PU · 28-Pin PDIP · 5V · 8KB Flash',
      wiring: 'Pins 1–14 (PC6 RST/VCC/PD0–7/PB0) · 15–28 (PB1–5/PC0–5)',
      sensing: 'Bare AVR Microcontroller IC',
    },
  },
  {
    id: 'atmega32',
    name: 'ATmega32A-PU (40-Pin PDIP AVR MCU)',
    shortName: 'ATmega32',
    domain: 'digital',
    category: 'Microcontrollers',
    ports: MCU_BOARD_SPECS.atmega32.pins.map((p) => ({
      side: p.side as PortSide,
      label: p.label,
      offset: p.offset,
    })),
    defaults: {
      mode: 'follow',
      program: MCU_BOARD_SPECS.atmega32.defaultProgram,
      uploaded_firmware: MCU_BOARD_SPECS.atmega32.defaultFirmware,
      firmware_revision: 1,
      firmware_filename: 'atmega32_main.c',
      delay_s: 1.5,
      blink_hz: 1.0,
      auto_power: true,
      efficiency: 90,
    },
    defaultSize: [...MCU_BOARD_SPECS.atmega32.defaultSize],
    meta: {
      spec: 'ATmega32A-PU · 40-Pin PDIP · 5V · 32KB Flash',
      wiring: 'Pins 1–20 (PB/RESET/VCC/PD) · 21–40 (PD7/PC/PA0–7 ADC)',
      sensing: '40-Pin Industrial AVR IC',
    },
  },
  {
    id: 'esp8266_nodemcu',
    name: 'ESP8266 NodeMCU (ESP-12E Wi-Fi)',
    shortName: 'ESP8266',
    domain: 'digital',
    category: 'Microcontrollers',
    ports: MCU_BOARD_SPECS.esp8266_nodemcu.pins.map((p) => ({
      side: p.side as PortSide,
      label: p.label,
      offset: p.offset,
    })),
    defaults: {
      mode: 'follow',
      program: MCU_BOARD_SPECS.esp8266_nodemcu.defaultProgram,
      uploaded_firmware: MCU_BOARD_SPECS.esp8266_nodemcu.defaultFirmware,
      firmware_revision: 1,
      firmware_filename: 'esp8266_nodemcu.ino',
      delay_s: 1.5,
      blink_hz: 1.0,
      auto_power: true,
      efficiency: 90,
    },
    defaultSize: [...MCU_BOARD_SPECS.esp8266_nodemcu.defaultSize],
    meta: {
      spec: 'ESP8266 NodeMCU ESP-12E · 26-Pin · 3.3V · 80MHz',
      wiring: 'A0 ADC · D0–D8/RX/TX · EN/RST · VU/5V/3V3',
      sensing: 'Wi-Fi IoT NodeMCU DevKit',
    },
  },
  {
    id: 'esp32_s3',
    name: 'ESP32-S3-DevKitC-1 (WROOM-1 AI MCU)',
    shortName: 'ESP32-S3',
    domain: 'digital',
    category: 'Microcontrollers',
    ports: MCU_BOARD_SPECS.esp32_s3.pins.map((p) => ({
      side: p.side as PortSide,
      label: p.label,
      offset: p.offset,
    })),
    defaults: {
      mode: 'follow',
      program: MCU_BOARD_SPECS.esp32_s3.defaultProgram,
      uploaded_firmware: MCU_BOARD_SPECS.esp32_s3.defaultFirmware,
      firmware_revision: 1,
      firmware_filename: 'esp32_s3_ctrl.ino',
      delay_s: 1.5,
      blink_hz: 1.0,
      auto_power: true,
      efficiency: 90,
    },
    defaultSize: [...MCU_BOARD_SPECS.esp32_s3.defaultSize],
    meta: {
      spec: 'ESP32-S3-DevKitC-1 · 34-Pin · 3.3V · 240MHz',
      wiring: 'GPIO0–21/35–48 · ADC1 · RST · GPIO48 RGB LED',
      sensing: 'Dual USB-C Wi-Fi/BLE 5 AI MCU',
    },
  },
  {
    id: 'rpi_pico',
    name: 'Raspberry Pi Pico (RP2040 MCU)',
    shortName: 'RPi Pico',
    domain: 'digital',
    category: 'Microcontrollers',
    ports: MCU_BOARD_SPECS.rpi_pico.pins.map((p) => ({
      side: p.side as PortSide,
      label: p.label,
      offset: p.offset,
    })),
    defaults: {
      mode: 'follow',
      program: MCU_BOARD_SPECS.rpi_pico.defaultProgram,
      uploaded_firmware: MCU_BOARD_SPECS.rpi_pico.defaultFirmware,
      firmware_revision: 1,
      firmware_filename: 'pico_rp2040.cpp',
      delay_s: 1.5,
      blink_hz: 1.0,
      auto_power: true,
      efficiency: 90,
    },
    defaultSize: [...MCU_BOARD_SPECS.rpi_pico.defaultSize],
    meta: {
      spec: 'RPi Pico RP2040 · 40-Pin + GP25 · 3.3V · 133MHz',
      wiring: 'Pins 1–20 GP0–15 · 21–40 GP16–28/VSYS/5V/3V3_EN/RUN',
      sensing: 'Dual-Core PIO Embedded MCU',
    },
  },
  {
    id: 'stm32_bluepill',
    name: 'STM32F103C8T6 Blue Pill MCU',
    shortName: 'Blue Pill',
    domain: 'digital',
    category: 'Microcontrollers',
    ports: MCU_BOARD_SPECS.stm32_bluepill.pins.map((p) => ({
      side: p.side as PortSide,
      label: p.label,
      offset: p.offset,
    })),
    defaults: {
      mode: 'follow',
      program: MCU_BOARD_SPECS.stm32_bluepill.defaultProgram,
      uploaded_firmware: MCU_BOARD_SPECS.stm32_bluepill.defaultFirmware,
      firmware_revision: 1,
      firmware_filename: 'bluepill_ctrl.cpp',
      delay_s: 1.5,
      blink_hz: 1.0,
      auto_power: true,
      efficiency: 90,
    },
    defaultSize: [...MCU_BOARD_SPECS.stm32_bluepill.defaultSize],
    meta: {
      spec: 'STM32F103C8T6 Blue Pill · 40-Pin · 3.3V · 72MHz',
      wiring: 'PA0–15 / PB0–15 / PC13–15 · NRST/VBAT/5V/3V3',
      sensing: 'Compact ARM Cortex-M3 Board',
    },
  },
  {
    id: 'sticky_note',
    name: 'Sticky Note / Annotation Card',
    shortName: 'Sticky Note',
    domain: 'all',
    category: 'Annotations',
    ports: [],
    defaults: {
      title: 'Note',
      text: 'Document circuit section or safety warning here.',
      note_color: 'amber',
    },
    defaultSize: [160, 110],
    meta: {
      spec: 'Sticky Note Annotation',
      wiring: 'Free-position note card',
      sensing: 'Documentation',
    },
  },
  {
    id: 'text_label',
    name: 'Free-Text Canvas Label',
    shortName: 'Text Label',
    domain: 'all',
    category: 'Annotations',
    ports: [],
    defaults: {
      text: 'Circuit Section Title',
      font_size: 14,
      text_color: '#E2E8F0',
    },
    defaultSize: [150, 40],
    meta: {
      spec: 'Free-Text Heading',
      wiring: 'Free-position text heading',
      sensing: 'Documentation',
    },
  },
];

export const SYMBOL_MAP: Record<string, SymbolDefinition> = Object.fromEntries(
  SYMBOL_LIST.map((s) => [s.id, s])
);

export const DIRECTIONAL_VALVE_TYPES = new Set([
  'valve_2_2',
  'valve_3_2',
  'valve_3_2_unloaded',
  'valve_4_2',
  'valve_4_3',
  'valve_5_2',
  'valve_5_2_bistable',
  'valve_5_3',
]);

export const BISTABLE_VALVE_TYPES = new Set(['valve_5_2_bistable']);

export const THREE_POS_VALVE_TYPES = new Set(['valve_4_3', 'valve_5_3']);

export const TIME_DELAY_VALVE_TYPES = new Set(['time_delay_valve_nc', 'time_delay_valve_no']);

export type ValveOperatorType =
  | 'solenoid'
  | 'solenoid_pilot'
  | 'pushbutton'
  | 'lever'
  | 'detent'
  | 'pedal'
  | 'roller'
  | 'idle_roller'
  | 'pilot_fluid'
  | 'none';

export type ValveRightOperatorType =
  | 'spring'
  | 'spring_center'
  | 'detent'
  | 'solenoid'
  | 'solenoid_pilot'
  | 'pilot_fluid'
  | 'pushbutton'
  | 'lever'
  | 'roller'
  | 'idle_roller'
  | 'none';

export type ValveTimerMode = 'none' | 'on_delay' | 'off_delay';

export interface ResolvedValveOperators {
  leftOp: ValveOperatorType;
  rightOp: ValveRightOperatorType;
  is3Pos: boolean;
  isSpringReturn: boolean;
  isSpringCentered: boolean;
  isDetentOrBistable: boolean;
  hasRightSolenoid: boolean;
  hasRightActuator: boolean;
  usesRoller: boolean;
  timerMode: ValveTimerMode;
  timerDelayS: number;
}

const VALID_LEFT_OPS = new Set<string>([
  'solenoid',
  'solenoid_pilot',
  'pushbutton',
  'lever',
  'detent',
  'pedal',
  'roller',
  'idle_roller',
  'pilot_fluid',
  'none',
]);

const VALID_RIGHT_OPS = new Set<string>([
  'spring',
  'spring_center',
  'detent',
  'solenoid',
  'solenoid_pilot',
  'pilot_fluid',
  'pushbutton',
  'lever',
  'roller',
  'idle_roller',
  'none',
]);

function mapLegacyActuationToLeftOp(actuation: unknown, compType: string): ValveOperatorType {
  const raw = String(actuation ?? '').trim().toLowerCase();
  if (raw === 'manual' || raw === 'pushbutton') return 'pushbutton';
  if (raw === 'lever') return 'lever';
  if (raw === 'detent') return 'detent';
  if (raw === 'pedal') return 'pedal';
  if (raw === 'roller') return 'roller';
  if (raw === 'idle_roller') return 'idle_roller';
  if (raw === 'pilot' || raw === 'pilot_fluid' || raw === 'pneumatic') return 'pilot_fluid';
  if (raw === 'solenoid_pilot') return 'solenoid_pilot';
  if (raw === 'double_solenoid' || raw === 'solenoid') return 'solenoid';
  if (compType === 'valve_3_2_unloaded') return 'pushbutton';
  if (compType === 'valve_4_3') return 'lever';
  return 'solenoid';
}

export function resolveValveOperators(
  compOrType: string | CircuitComponent,
  propsOverride?: Record<string, number | string | boolean>
): ResolvedValveOperators {
  const type = typeof compOrType === 'string' ? compOrType : compOrType.type;
  const props = propsOverride ?? (typeof compOrType === 'string' ? {} : compOrType.properties ?? {});
  const is3Pos = THREE_POS_VALVE_TYPES.has(type);

  const rawLeft = String(props.left_operator ?? '').trim().toLowerCase();
  const leftOp: ValveOperatorType = VALID_LEFT_OPS.has(rawLeft)
    ? (rawLeft as ValveOperatorType)
    : mapLegacyActuationToLeftOp(props.actuation, type);

  const rawRight = String(props.right_operator ?? '').trim().toLowerCase();
  let rightOp: ValveRightOperatorType;
  if (VALID_RIGHT_OPS.has(rawRight)) {
    rightOp = rawRight as ValveRightOperatorType;
  } else if (type === 'valve_5_2_bistable') {
    rightOp = 'solenoid';
  } else if (is3Pos) {
    rightOp = 'spring_center';
  } else if (leftOp === 'detent') {
    rightOp = 'detent';
  } else {
    rightOp = 'spring';
  }

  const isSpringCentered = is3Pos && (rightOp === 'spring_center' || rightOp === 'spring');
  const isSpringReturn = !is3Pos && (rightOp === 'spring' || rightOp === 'spring_center');
  const isDetentOrBistable =
    !is3Pos &&
    (rightOp === 'detent' ||
      rightOp === 'solenoid' ||
      rightOp === 'solenoid_pilot' ||
      rightOp === 'pilot_fluid' ||
      rightOp === 'pushbutton' ||
      rightOp === 'lever' ||
      rightOp === 'roller' ||
      rightOp === 'idle_roller');

  const hasRightSolenoid =
    rightOp === 'solenoid' ||
    rightOp === 'solenoid_pilot' ||
    (is3Pos && (leftOp === 'solenoid' || leftOp === 'solenoid_pilot' || Boolean(props.solenoid_b)));

  const hasRightActuator =
    is3Pos ||
    rightOp === 'solenoid' ||
    rightOp === 'solenoid_pilot' ||
    rightOp === 'pilot_fluid' ||
    rightOp === 'pushbutton' ||
    rightOp === 'lever' ||
    rightOp === 'roller' ||
    rightOp === 'idle_roller';

  const usesRoller =
    leftOp === 'roller' ||
    leftOp === 'idle_roller' ||
    rightOp === 'roller' ||
    rightOp === 'idle_roller';

  const rawTimer = String(props.timer_mode ?? 'none').trim().toLowerCase();
  const timerMode: ValveTimerMode =
    rawTimer === 'on_delay' || rawTimer === 'off_delay' ? rawTimer : 'none';
  const rawDelay = Number(props.timer_delay_s ?? 1.0);
  const timerDelayS = Number.isFinite(rawDelay) && rawDelay >= 0 ? rawDelay : 1.0;

  return {
    leftOp,
    rightOp,
    is3Pos,
    isSpringReturn,
    isSpringCentered,
    isDetentOrBistable,
    hasRightSolenoid,
    hasRightActuator,
    usesRoller,
    timerMode,
    timerDelayS,
  };
}

export const INTERACTIVE_SWITCH_TYPES = new Set([
  'switch_toggle',
  'switch_push',
  'switch_push_nc',
  'estop_nc',
]);

export const LIMIT_SWITCH_TYPES = new Set(['limit_switch_no', 'limit_switch_nc']);

export const INDUSTRIAL_SENSOR_TYPES = new Set([
  'inductive_sensor',
  'capacitive_sensor',
  'optical_sensor',
  'laser_sensor',
  'ir_sensor',
  'ultrasonic_sensor',
  'pir_sensor',
  'ldr_sensor',
  'temp_sensor',
  'hall_sensor',
]);

export const PROTEUS_ELECTRONIC_SENSOR_TYPES = new Set([
  'ir_sensor',
  'ultrasonic_sensor',
  'pir_sensor',
  'ldr_sensor',
  'temp_sensor',
  'hall_sensor',
]);

export const SENSOR_TYPES = new Set([
  'limit_switch_no',
  'limit_switch_nc',
  'inductive_sensor',
  'capacitive_sensor',
  'optical_sensor',
  'laser_sensor',
  'ir_sensor',
  'ultrasonic_sensor',
  'pir_sensor',
  'ldr_sensor',
  'temp_sensor',
  'hall_sensor',
]);

export const POWER_RAIL_TYPES = new Set(['rail_24v', 'rail_0v']);

export const PRESSURE_SOURCE_TYPES = new Set([
  'gear_pump',
  'pump',
  'pump_vane',
  'piston_pump',
  'variable_pump',
  'hydraulic_power_unit',
  'compressor',
  'air_supply',
]);

export const DRAIN_TYPES = new Set(['tank', 'silencer']);

export const CYLINDER_TYPES = new Set([
  'cylinder_single',
  'cylinder_double',
  'cylinder_cushioned',
  'cylinder_telescopic',
  'plunger_cylinder',
  'pneu_cylinder_single',
  'pneu_cylinder_double',
]);

export const MOTOR_TYPES = new Set(['motor', 'motor_bi', 'air_motor']);

export const GAUGE_TYPES = new Set(['pressure_gauge', 'bourdon_gauge', 'pressure_switch']);

export const METER_TYPES = new Set(['voltmeter', 'ammeter', 'multimeter', 'wattmeter']);

export const DIODE_TYPES = new Set([
  'ideal_diode',
  'diode',
  'schottky_diode',
  'zener_diode',
]);

export const PASSIVE_TYPES = new Set([
  'resistor',
  'potentiometer',
  'capacitor',
  'inductor',
  'ideal_diode',
  'diode',
  'schottky_diode',
  'zener_diode',
  'bridge_rectifier',
  'transformer',
]);
export const INDUCTIVE_COMPONENT_TYPES = new Set(['inductor', 'solenoid', 'relay']);

export const AC_SOURCE_TYPES = new Set(['ac_source', 'three_phase_source', 'vfd_drive']);

export const VOLTAGE_SOURCE_TYPES = new Set(['dc_supply', 'battery', 'ac_source']);

export const AUTOMATION_MODULE_TYPES = new Set([
  'vfd_drive',
  'buck_converter',
  'ssr_module',
  'relay_module',
]);

export const ELECTRICAL_TYPES = new Set([
  'dc_supply',
  'battery',
  'ac_source',
  'three_phase_source',
  'current_source',
  'ground',
  'rail_24v',
  'rail_0v',
  'switch_toggle',
  'switch_push',
  'switch_push_nc',
  'estop_nc',
  'limit_switch_no',
  'limit_switch_nc',
  'inductive_sensor',
  'capacitive_sensor',
  'optical_sensor',
  'laser_sensor',
  'ir_sensor',
  'ultrasonic_sensor',
  'pir_sensor',
  'ldr_sensor',
  'temp_sensor',
  'hall_sensor',
  'relay_contact_no',
  'relay_contact_nc',
  'lamp',
  'led_indicator',
  'buzzer',
  'solenoid',
  'relay',
  'relay_module',
  'resistor',
  'potentiometer',
  'capacitor',
  'inductor',
  'ideal_diode',
  'diode',
  'schottky_diode',
  'zener_diode',
  'bridge_rectifier',
  'transformer',
  'voltmeter',
  'ammeter',
  'multimeter',
  'wattmeter',
  'fuse',
  'circuit_breaker',
  'vfd_drive',
  'buck_converter',
  'ssr_module',
  'logic_state',
  'logic_probe',
  'clock_generator',
  'npn_transistor',
  'nmos_fet',
  'optocoupler',
  'dc_motor',
  'servo_motor',
  'seven_seg',
  'lcd_16x2',
]);

export const PROTEUS_COMPONENT_TYPES = new Set([
  'logic_state',
  'logic_probe',
  'clock_generator',
  'npn_transistor',
  'nmos_fet',
  'optocoupler',
  'dc_motor',
  'servo_motor',
  'seven_seg',
  'lcd_16x2',
]);

export const SEMICONDUCTOR_TYPES = new Set([
  'npn_transistor',
  'nmos_fet',
  'optocoupler',
]);

export const MCU_TYPES = new Set([
  'esp32_devkit',
  'esp32_s3',
  'esp8266_nodemcu',
  'stm32_nucleo',
  'stm32_bluepill',
  'mcu_arduino',
  'arduino_nano',
  'arduino_mega',
  'atmega8',
  'atmega32',
  'rpi_pico',
]);

export const DIGITAL_TYPES = new Set([
  'and_gate',
  'or_gate',
  'not_gate',
  'nand_gate',
  'nor_gate',
  'xor_gate',
  'timer',
  'sr_latch',
  'plc',
  'plc_8i8o',
  'esp32_devkit',
  'esp32_s3',
  'esp8266_nodemcu',
  'stm32_nucleo',
  'stm32_bluepill',
  'mcu_arduino',
  'arduino_nano',
  'arduino_mega',
  'atmega8',
  'atmega32',
  'rpi_pico',
]);

export const PNEUMATIC_ONLY_TYPES = new Set([
  'compressor',
  'air_supply',
  'air_service_unit',
  'silencer',
  'pneu_cylinder_single',
  'pneu_cylinder_double',
  'air_motor',
  'valve_3_2_unloaded',
  'shuttle_valve',
  'two_pressure_valve',
  'quick_exhaust',
  'time_delay_valve_nc',
  'time_delay_valve_no',
  'valve_5_2_bistable',
]);

export const HYDRAULIC_ONLY_TYPES = new Set([
  'gear_pump',
  'pump',
  'pump_vane',
  'piston_pump',
  'variable_pump',
  'hydraulic_power_unit',
  'cylinder_double',
  'cylinder_single',
  'cylinder_cushioned',
  'cylinder_telescopic',
  'plunger_cylinder',
  'motor',
  'motor_bi',
  'tank',
  'filter',
  'accumulator',
  'heat_exchanger',
  'relief_valve',
]);

export const SHARED_PNEUMATIC_FLUID_TYPES = new Set([
  'valve_2_2',
  'valve_3_2',
  'valve_4_2',
  'valve_4_3',
  'valve_5_2',
  'valve_5_3',
  'check_valve',
  'pilot_check_valve',
  'pressure_reducer',
  'sequence_valve',
  'throttle',
  'one_way_flow_control',
  'pressure_gauge',
  'bourdon_gauge',
  'flow_meter',
  'pressure_switch',
]);

/**
 * Matches a symbol against the active domain selector:
 * - `'all'` (Master): shows every component across Hydraulic, Pneumatic, Electrical, Sensors, and Digital.
 * - `'electrical'`: shows all Electrical components + Proteus Sensors + Digital/PLC/MCU logic & controllers.
 * - `'pneumatic'`: shows all Pneumatic components + shared valves, throttles, check valves, and pressure gauges.
 * - `'hydraulic'`: shows all Hydraulic components.
 * - `'digital'`: shows Logic gates, Timers, SR Latch, PLCs, and Microcontrollers.
 */
export function matchesSymbolDomain(sym: SymbolDefinition, activeDomain: DomainMode): boolean {
  if (activeDomain === 'all') return true;
  if (activeDomain === 'electrical') {
    return sym.domain === 'electrical' || sym.domain === 'digital';
  }
  if (activeDomain === 'pneumatic') {
    return sym.domain === 'pneumatic' || SHARED_PNEUMATIC_FLUID_TYPES.has(sym.id);
  }
  return sym.domain === activeDomain;
}

export type PortMedium = 'fluid' | 'electrical' | 'digital';
export type FluidMediumKind = 'hydraulic' | 'pneumatic' | 'shared';

export interface PortDomainClassification {
  medium: PortMedium;
  fluidKind?: FluidMediumKind;
}

/**
 * Classifies a specific port on a component as fluid (hydraulic / pneumatic / shared piping),
 * electrical wire, or digital signal wire. Handles multi-domain parts like `pressure_switch`
 * (fluid port `P` vs. electrical contact port `S`).
 */
export function getPortDomainClassification(
  comp: CircuitComponent,
  portLabel: string
): PortDomainClassification {
  if (comp.type === 'pressure_switch') {
    const clean = portLabel.trim().toUpperCase();
    if (clean === 'S' || clean === 'TOP') {
      return { medium: 'electrical' };
    }
    return { medium: 'fluid', fluidKind: 'shared' };
  }
  if (ELECTRICAL_TYPES.has(comp.type)) {
    return { medium: 'electrical' };
  }
  if (DIGITAL_TYPES.has(comp.type)) {
    return { medium: 'digital' };
  }
  if (PNEUMATIC_ONLY_TYPES.has(comp.type)) {
    return { medium: 'fluid', fluidKind: 'pneumatic' };
  }
  if (HYDRAULIC_ONLY_TYPES.has(comp.type)) {
    return { medium: 'fluid', fluidKind: 'hydraulic' };
  }
  return { medium: 'fluid', fluidKind: 'shared' };
}

export function isActuatable(type: string): boolean {
  return (
    DIRECTIONAL_VALVE_TYPES.has(type) ||
    TIME_DELAY_VALVE_TYPES.has(type) ||
    INTERACTIVE_SWITCH_TYPES.has(type) ||
    INDUSTRIAL_SENSOR_TYPES.has(type) ||
    type === 'ssr_module' ||
    type === 'circuit_breaker' ||
    type === 'ac_source' ||
    type === 'three_phase_source' ||
    type === 'current_source' ||
    type === 'logic_state' ||
    type === 'clock_generator'
  );
}

/**
 * Compute rotated world-space port coordinates for a component.
 * Guarantees ports, hitboxes, and rendered SVG symbols stay 100% aligned at any rotation.
 */
export function getComponentPorts(comp: CircuitComponent): WorldPort[] {
  const def = SYMBOL_MAP[comp.type];
  const portDefs: PortDef[] = def?.ports ?? [
    { side: 'top', label: 'A' },
    { side: 'bottom', label: 'B' },
  ];

  const { x, y, width: w, height: h } = comp;
  const cx = x + w / 2;
  const cy = y + h / 2;
  const rad = ((comp.rotation || 0) * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);

  return portDefs.map((pd) => {
    const frac = pd.offset ?? 0.5;
    let lx = cx;
    let ly = cy;
    switch (pd.side) {
      case 'top':
        lx = x + w * frac;
        ly = y;
        break;
      case 'bottom':
        lx = x + w * frac;
        ly = y + h;
        break;
      case 'left':
        lx = x;
        ly = y + h * frac;
        break;
      case 'right':
        lx = x + w;
        ly = y + h * frac;
        break;
    }

    // Rotate around component center
    const dx = lx - cx;
    const dy = ly - cy;
    const wx = cx + dx * cos - dy * sin;
    const wy = cy + dx * sin + dy * cos;

    return {
      compId: comp.id,
      side: pd.side,
      label: pd.label,
      key: `${pd.side}:${pd.label}`,
      pos: { x: Math.round(wx * 100) / 100, y: Math.round(wy * 100) / 100 },
    };
  });
}

/**
 * Resolve a port reference strictly (supports label, `${side}:${label}` key, or unambiguous legacy side string).
 * Returns null if the port reference does not exist — never silently falls back to ports[0].
 */
export function findPortOnComponent(comp: CircuitComponent, portRef: string): WorldPort | null {
  if (!portRef || typeof portRef !== 'string') return null;
  const ports = getComponentPorts(comp);
  if (!ports.length) return null;
  const byLabel = ports.find((p) => p.label === portRef);
  if (byLabel) return byLabel;
  const byKey = ports.find((p) => p.key === portRef);
  if (byKey) return byKey;
  const bySide = ports.filter((p) => p.side === portRef);
  if (bySide.length === 1) return bySide[0];
  return null;
}

/**
 * Obstacle-avoiding, grid-snapped orthogonal Manhattan / A* wire router.
 * Supports negative coordinates cleanly and routes around component bounding boxes when provided.
 */
export function routeOrthogonalWire(
  p1: Point,
  p2: Point,
  s1?: PortSide,
  s2?: PortSide,
  components: CircuitComponent[] = [],
  gridSize = 20
): Point[] {
  return routeOrthogonalWireAvoidObstacles(p1, p2, s1, s2, components, gridSize);
}
