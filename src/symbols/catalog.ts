import { CircuitComponent, DomainMode, Point, PortDef, PortSide, WorldPort } from '../types/circuit';
import {
  DEFAULT_PLC_PROGRAM,
  MTE3205_PLC_PROGRAM,
  PLC_16_INPUT_PORTS,
  PLC_16_OUTPUT_PORTS,
  PLC_INPUT_PORTS,
  PLC_OUTPUT_PORTS,
} from '../engine/plcEngine';
import { MCU_BOARD_SPECS } from '../engine/mcuEngine';
import { routeOrthogonalWireAvoidObstacles } from '../utils/wireRouter';
import {
  EXPANDED_HYDRAULIC_IDS,
  EXPANDED_HYDRAULIC_SYMBOLS,
  EXPANDED_MODERN_SMD_SYMBOLS,
  EXPANDED_PNEUMATIC_IDS,
  EXPANDED_PNEUMATIC_SYMBOLS,
  EXPANDED_SMD_IDS,
} from './expandedCatalog';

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
  {
    id: 'hyd_timer',
    name: 'Hydraulic Timer',
    shortName: 'Hyd Timer',
    domain: 'hydraulic',
    category: 'Pressure & Flow',
    ports: [
      { side: 'bottom', label: 'P', offset: 0.3 },
      { side: 'bottom', label: 'T', offset: 0.7 },
      { side: 'top', label: 'A', offset: 0.5 },
      { side: 'left', label: 'X', offset: 0.5 },
    ],
    defaults: {
      delay_s: 2.0,
      timer_mode: 'on_delay',
      normally_open: false,
      pilot_pressure: 15,
      valve_pos: 0,
      actuated: false,
    },
    defaultSize: [112, 66],
  },
  {
    id: 'hyd_counter',
    name: 'Hydraulic Counter',
    shortName: 'Hyd Counter',
    domain: 'hydraulic',
    category: 'Pressure & Flow',
    ports: [
      { side: 'bottom', label: 'P', offset: 0.3 },
      { side: 'bottom', label: 'T', offset: 0.7 },
      { side: 'top', label: 'A', offset: 0.5 },
      { side: 'left', label: 'X', offset: 0.3 },
      { side: 'left', label: 'Y', offset: 0.72 },
    ],
    defaults: {
      preset_count: 3,
      pilot_pressure: 15,
      valve_pos: 0,
      actuated: false,
      reset_token: 0,
    },
    defaultSize: [116, 72],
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
  {
    id: 'time_delay_valve_off_nc',
    name: 'Time-Delay Valve Off-Delay (3/2 TOF)',
    shortName: 'Off-Delay TOF',
    domain: 'pneumatic',
    category: 'Logic & Flow',
    ports: [
      { side: 'bottom', label: 'P', offset: 0.3 },
      { side: 'bottom', label: 'T', offset: 0.7 },
      { side: 'top', label: 'A', offset: 0.5 },
      { side: 'left', label: 'Z', offset: 0.5 },
    ],
    defaults: { delay_s: 2.0, pilot_pressure: 1.5, valve_pos: 0, actuated: false, timer_kind: 'off_delay' },
    defaultSize: [108, 64],
  },
  {
    id: 'pneu_timer',
    name: 'Pneumatic Timer',
    shortName: 'Pneu Timer',
    domain: 'pneumatic',
    category: 'Logic & Flow',
    ports: [
      { side: 'bottom', label: 'P', offset: 0.3 },
      { side: 'bottom', label: 'T', offset: 0.7 },
      { side: 'top', label: 'A', offset: 0.5 },
      { side: 'left', label: 'Z', offset: 0.5 },
    ],
    defaults: {
      delay_s: 2.0,
      timer_mode: 'on_delay',
      normally_open: false,
      pilot_pressure: 1.5,
      valve_pos: 0,
      actuated: false,
    },
    defaultSize: [112, 66],
  },
  {
    id: 'pneu_preset_counter',
    name: 'Pneumatic Counter (Preset PZV)',
    shortName: 'Pneu Counter',
    domain: 'pneumatic',
    category: 'Logic & Flow',
    ports: [
      { side: 'bottom', label: 'P', offset: 0.3 },
      { side: 'bottom', label: 'T', offset: 0.7 },
      { side: 'top', label: 'A', offset: 0.5 },
      { side: 'left', label: 'Z', offset: 0.3 },
      { side: 'left', label: 'Y', offset: 0.72 },
    ],
    defaults: { preset_count: 3, pilot_pressure: 1.5, valve_pos: 0, actuated: false, reset_token: 0 },
    defaultSize: [116, 72],
  },
  {
    id: 'pneu_pulse_generator',
    name: 'Pneumatic Pulse Generator (Oscillator)',
    shortName: 'Pulse Gen',
    domain: 'pneumatic',
    category: 'Logic & Flow',
    ports: [
      { side: 'bottom', label: 'P', offset: 0.3 },
      { side: 'bottom', label: 'T', offset: 0.7 },
      { side: 'top', label: 'A', offset: 0.5 },
      { side: 'left', label: 'Z', offset: 0.5 },
    ],
    defaults: { period_s: 1.2, duty_pct: 50, pilot_pressure: 1.5, valve_pos: 0, actuated: false },
    defaultSize: [108, 64],
  },
  {
    id: 'pneu_sequence_valve',
    name: 'Pneumatic Pressure Sequence Valve',
    shortName: 'Pneu Sequence',
    domain: 'pneumatic',
    category: 'Logic & Flow',
    ports: [
      { side: 'bottom', label: 'P', offset: 0.3 },
      { side: 'bottom', label: 'T', offset: 0.7 },
      { side: 'top', label: 'A', offset: 0.5 },
      { side: 'left', label: 'Z', offset: 0.5 },
    ],
    defaults: { set_pressure: 4.5, hysteresis: 0.3, valve_pos: 0, actuated: false },
    defaultSize: [108, 64],
  },
  {
    id: 'pneu_roller_valve_3_2',
    name: '3/2 Roller Lever Limit Valve',
    shortName: '3/2 Roller',
    domain: 'pneumatic',
    category: 'Directional Valves',
    ports: [
      { side: 'bottom', label: 'P', offset: 0.3 },
      { side: 'bottom', label: 'T', offset: 0.7 },
      { side: 'top', label: 'A', offset: 0.5 },
    ],
    defaults: {
      actuated: false,
      valve_pos: 0,
      left_operator: 'roller',
      right_operator: 'spring',
      cylinder_tag: '',
      trigger_pos: 0.95,
      tolerance: 0.08,
    },
    defaultSize: [104, 58],
  },
  {
    id: 'pneu_5_2_air_pilot',
    name: '5/2 Double Air-Pilot Valve (14/12)',
    shortName: '5/2 Air Pilot',
    domain: 'pneumatic',
    category: 'Directional Valves',
    ports: [
      { side: 'top', label: 'A', offset: 0.3 },
      { side: 'top', label: 'B', offset: 0.7 },
      { side: 'bottom', label: 'R', offset: 0.2 },
      { side: 'bottom', label: 'P', offset: 0.5 },
      { side: 'bottom', label: 'S', offset: 0.8 },
      { side: 'left', label: 'Z', offset: 0.5 },
      { side: 'right', label: 'Y', offset: 0.5 },
    ],
    defaults: {
      actuated: false,
      valve_pos: 0,
      pilot_pressure: 1.5,
      left_operator: 'pilot_fluid',
      right_operator: 'pilot_fluid',
    },
    defaultSize: [116, 62],
  },
  {
    id: 'pneu_air_reservoir',
    name: 'Compressed Air Reservoir (Receiver)',
    shortName: 'Air Reservoir',
    domain: 'pneumatic',
    category: 'Accessories',
    ports: [
      { side: 'left', label: 'P', offset: 0.5 },
      { side: 'right', label: 'A', offset: 0.5 },
    ],
    defaults: { volume: 0.5 },
    defaultSize: [96, 52],
  },
  {
    id: 'pneu_pressure_regulator',
    name: 'Pneumatic Pressure Regulator',
    shortName: 'Air Regulator',
    domain: 'pneumatic',
    category: 'Accessories',
    ports: [
      { side: 'left', label: 'P', offset: 0.5 },
      { side: 'right', label: 'A', offset: 0.5 },
      { side: 'bottom', label: 'T', offset: 0.5 },
    ],
    defaults: { set_pressure: 4.0, flow_max: 60 },
    defaultSize: [88, 64],
  },
  {
    id: 'pneu_manifold',
    name: 'Air Distribution Manifold (4-Port)',
    shortName: 'Air Manifold',
    domain: 'pneumatic',
    category: 'Accessories',
    ports: [
      { side: 'left', label: 'P', offset: 0.5 },
      { side: 'top', label: 'A1', offset: 0.2 },
      { side: 'top', label: 'A2', offset: 0.4 },
      { side: 'top', label: 'A3', offset: 0.6 },
      { side: 'top', label: 'A4', offset: 0.8 },
    ],
    defaults: {},
    defaultSize: [120, 42],
  },
  {
    id: 'pneu_indicator',
    name: 'Pneumatic Optical Indicator',
    shortName: 'Air Indicator',
    domain: 'pneumatic',
    category: 'Accessories',
    ports: [{ side: 'bottom', label: 'P', offset: 0.5 }],
    defaults: { trigger_bar: 1.5, color: 'emerald' },
    defaultSize: [56, 56],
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
    id: 'pwr_flag',
    name: 'Power Flag',
    shortName: 'PWR_FLAG',
    domain: 'electrical',
    category: 'Power',
    ports: [{ side: 'top', label: 'pwr' }],
    defaults: {},
    defaultSize: [48, 40],
    meta: { spec: 'ERC power-driver marker', wiring: 'Attach to a net to declare an external power source', sensing: 'Electrical rule-check marker only' },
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
    name: 'Non-Polarized Film Capacitor',
    shortName: 'Film Cap',
    domain: 'electrical',
    category: 'Passives',
    ports: [
      { side: 'left', label: '+' },
      { side: 'right', label: '-' },
    ],
    defaults: { capacitance_uf: 1000, rated_v: 50, esr_ohm: 0.2, frequency: 0, efficiency: 98 },
    defaultSize: [80, 52],
    meta: { spec: 'Xc = 1/(2πfC) · Non-Polarized AC/DC', wiring: 'Terminal 1 <-> Terminal 2', sensing: 'LC Filter & AC Reactance' },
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
  {
    id: 'lighting_controller',
    name: 'LightingController (On/Off & Dimmer Control)',
    shortName: 'LightingController',
    domain: 'electrical',
    category: 'Automation L5',
    ports: [
      { side: 'left', label: 'VCC', offset: 0.22 },
      { side: 'left', label: 'GND', offset: 0.50 },
      { side: 'left', label: 'CTRL', offset: 0.78 },
      { side: 'right', label: 'COM', offset: 0.30 },
      { side: 'right', label: 'OUT', offset: 0.70 },
    ],
    defaults: {
      actuated: false,
      brightness_pct: 100,
      supply_v: 24,
      r_on: 0.15,
      auto_power: true,
      reset_on_stop: true,
    },
    defaultSize: [112, 76],
    meta: {
      spec: 'Switched & Dimmed Lighting Controller · Master Reset on Stop',
      wiring: 'VCC/GND + CTRL (opt) · COM -> OUT (Lighting Loads)',
      sensing: 'Toggle ON/OFF · Auto-Off on Sim Stop',
    },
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
    defaults: { line1: 'RoboSim', line2: 'Ready 5.0V', backlight_color: 'green', auto_power: true },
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
    id: 'plc_16i16o',
    name: 'Industrial PLC (16 DI / 16 DO)',
    shortName: 'PLC 16I/16O',
    domain: 'digital',
    category: 'Controllers',
    ports: [
      { side: 'left', label: '24V', offset: 0.3 },
      { side: 'left', label: '0V', offset: 0.7 },
      ...PLC_16_INPUT_PORTS.map((lbl, idx) => ({
        side: 'top' as PortSide,
        label: lbl,
        offset: 0.06 + idx * (0.88 / 15),
      })),
      ...PLC_16_OUTPUT_PORTS.map((lbl, idx) => ({
        side: 'bottom' as PortSide,
        label: lbl,
        offset: 0.06 + idx * (0.88 / 15),
      })),
    ],
    defaults: { program: MTE3205_PLC_PROGRAM, auto_power: true },
    defaultSize: [440, 112],
    meta: {
      spec: '16 DI (I0.0–I1.7) · 16 DO (Q0.0–Q1.7) · SET/RESET/TON/CTU',
      wiring: 'Top: 24V DI · Bottom: 24V DO · Left: 24V/0V',
      sensing: 'IEC 61131-3 Multi-Cylinder PLC',
    },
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
  // ==================== EXPANDED MCU BOARDS (15) ====================
  ...(
    [
      {
        id: 'esp32_c3',
        name: 'ESP32-C3 SuperMini (RISC-V Wi-Fi/BLE)',
        shortName: 'ESP32-C3',
        firmware_filename: 'esp32_c3_supermini.ino',
        spec: 'ESP32-C3FN4 · 16-Pin · 3.3V · 160MHz RISC-V',
        wiring: 'GPIO0–10/20/21 · USB-C · GPIO8 LED',
        sensing: 'Ultra-Compact RISC-V Wi-Fi 4 / BLE 5',
      },
      {
        id: 'esp32_c6',
        name: 'ESP32-C6 DevKitC-1 (Wi-Fi 6 / Zigbee)',
        shortName: 'ESP32-C6',
        firmware_filename: 'esp32_c6_matter.ino',
        spec: 'ESP32-C6 · 25-Pin · 3.3V · 160MHz RISC-V',
        wiring: 'GPIO0–23 · Wi-Fi 6 · Thread/Zigbee · RGB GPIO8',
        sensing: 'Matter / IEEE 802.15.4 Smart IoT MCU',
      },
      {
        id: 'esp32_s2',
        name: 'ESP32-S2 Mini (Wemos S2 USB-OTG)',
        shortName: 'ESP32-S2',
        firmware_filename: 'esp32_s2_mini.ino',
        spec: 'ESP32-S2FN4R2 · 30-Pin · 3.3V · 240MHz',
        wiring: 'GPIO1–40 · DAC1/2 · USB-OTG · GPIO15 LED',
        sensing: 'Single-Core Wi-Fi MCU w/ 4MB Flash',
      },
      {
        id: 'esp32_cam',
        name: 'ESP32-CAM AI-Thinker (OV2640 + Flash)',
        shortName: 'ESP32-CAM',
        firmware_filename: 'esp32_cam_vision.ino',
        spec: 'ESP32-S · 16-Pin · 3.3V/5V · OV2640 Camera',
        wiring: 'GPIO0–16 · MicroSD · U0RX/TX · GPIO4 Flash LED',
        sensing: 'Embedded Wi-Fi Vision Node',
      },
      {
        id: 'esp8266_d1_mini',
        name: 'Wemos D1 Mini (ESP8266EX Shield)',
        shortName: 'D1 Mini',
        firmware_filename: 'wemos_d1_mini.ino',
        spec: 'ESP8266EX · 16-Pin · 3.3V · 80MHz',
        wiring: 'D0–D8 · A0 ADC · TX/RX · D4 Built-in LED',
        sensing: 'Compact Stackable Wi-Fi Board',
      },
      {
        id: 'arduino_pro_mini',
        name: 'Arduino Pro Mini 5V (ATmega328P)',
        shortName: 'Pro Mini',
        firmware_filename: 'pro_mini_5v.ino',
        spec: 'ATmega328P · 30-Pin · 5V · 16MHz',
        wiring: 'D0–D13 · A0–A7 · RAW/VCC/RST · D13 LED',
        sensing: 'Minimal Footprint Embedded AVR',
      },
      {
        id: 'arduino_leonardo',
        name: 'Arduino Leonardo (ATmega32U4 USB HID)',
        shortName: 'Leonardo',
        firmware_filename: 'leonardo_hid.ino',
        spec: 'ATmega32U4 · 25-Pin · 5V · 16MHz',
        wiring: 'D0–D13 · A0–A5 · Native USB HID · D13 LED',
        sensing: 'Keyboard / Mouse / CDC USB AVR',
      },
      {
        id: 'arduino_micro',
        name: 'Arduino Micro (ATmega32U4 Breadboard)',
        shortName: 'Micro 32U4',
        firmware_filename: 'arduino_micro.ino',
        spec: 'ATmega32U4 · 26-Pin · 5V · 16MHz',
        wiring: 'D0–D13 · A0–A3 · Native USB · D13 LED',
        sensing: 'Breadboard USB HID Controller',
      },
      {
        id: 'arduino_uno_r4',
        name: 'Arduino Uno R4 WiFi (RA4M1 + ESP32-S3)',
        shortName: 'Uno R4 WiFi',
        firmware_filename: 'uno_r4_wifi.ino',
        spec: 'Renesas RA4M1 32-bit + ESP32-S3 · 5V · 48MHz',
        wiring: 'Uno Shield · 12×8 LED Matrix · CAN/DAC · D13 LED',
        sensing: 'Modern 32-Bit Uno + Wi-Fi/BLE',
      },
      {
        id: 'arduino_due',
        name: 'Arduino Due (ATSAM3X8E 32-Bit ARM)',
        shortName: 'Arduino Due',
        firmware_filename: 'arduino_due_arm.ino',
        spec: 'SAM3X8E Cortex-M3 · 41-Pin · 3.3V · 84MHz',
        wiring: 'D0–D53 · A0–A11 · DAC0/DAC1 · D13 LED',
        sensing: 'High-Speed 32-Bit ARM Extended Board',
      },
      {
        id: 'arduino_nano_esp32',
        name: 'Arduino Nano ESP32 (ESP32-S3 IoT)',
        shortName: 'Nano ESP32',
        firmware_filename: 'nano_esp32_iot.ino',
        spec: 'ESP32-S3 · 26-Pin Nano · 3.3V · 240MHz',
        wiring: 'D0–D13 · A0–A3 · MicroPython / Arduino · D13 LED',
        sensing: 'Nano Form-Factor Wi-Fi/BLE 5',
      },
      {
        id: 'stm32_blackpill',
        name: 'STM32F411CEU6 Black Pill (USB-C)',
        shortName: 'Black Pill',
        firmware_filename: 'stm32f411_blackpill.cpp',
        spec: 'STM32F411CEU6 · 34-Pin · 3.3V · 100MHz',
        wiring: 'PA0–15 · PB0–15 · PC13 LED · USB-C',
        sensing: 'ARM Cortex-M4F w/ FPU',
      },
      {
        id: 'stm32_nucleo_g431',
        name: 'STM32G431KB Nucleo-32 (HRTIM Motor)',
        shortName: 'Nucleo G431',
        firmware_filename: 'stm32g431_motor.cpp',
        spec: 'STM32G431KB · 28-Pin · 3.3V · 170MHz',
        wiring: 'PA0–12 · PB0–8 · Cordic/FMAC · PB8 LED',
        sensing: 'High-Resolution Motor Control MCU',
      },
      {
        id: 'stm32_discovery',
        name: 'STM32F407G-DISC1 Discovery Kit',
        shortName: 'STM32 DISC1',
        firmware_filename: 'stm32f407_disc1.cpp',
        spec: 'STM32F407VGT6 · 32-Pin · 3.3V · 168MHz',
        wiring: 'PA/PB/PC/PD/PE · 4 User LEDs (PD12–15) · MEMS',
        sensing: 'DSP Cortex-M4F Evaluation Board',
      },
      {
        id: 'stm32_nucleo_h7',
        name: 'STM32H743ZI Nucleo-144 (480MHz M7)',
        shortName: 'Nucleo H7',
        firmware_filename: 'stm32h743_nucleo.cpp',
        spec: 'STM32H743ZI · 38-Pin · 3.3V · 480MHz',
        wiring: 'PA/PB/PC/PD/PE/PF · Ethernet · Dual ADC · PB0 LED',
        sensing: 'Flagship ARM Cortex-M7F PLC/RTU MCU',
      },
    ] as const
  ).map((cfg): SymbolDefinition => {
    const mcuId = cfg.id as keyof typeof MCU_BOARD_SPECS;
    const spec = MCU_BOARD_SPECS[mcuId];
    return {
      id: cfg.id,
      name: cfg.name,
      shortName: cfg.shortName,
      domain: 'digital',
      category: 'Microcontrollers',
      ports: spec.pins.map((p) => ({
        side: p.side as PortSide,
        label: p.label,
        offset: p.offset,
      })),
      defaults: {
        mode: 'follow',
        program: spec.defaultProgram,
        uploaded_firmware: spec.defaultFirmware,
        firmware_revision: 1,
        firmware_filename: cfg.firmware_filename,
        delay_s: 1.5,
        blink_hz: 1.0,
        auto_power: true,
        efficiency: 92,
      },
      defaultSize: [...spec.defaultSize],
      meta: {
        spec: cfg.spec,
        wiring: cfg.wiring,
        sensing: cfg.sensing,
      },
    };
  }),

  // ==================== EXPANDED SERVOS, MOTORS & DRIVERS (16) ====================
  ...(
    [
      {
        id: 'servo_mg90s',
        name: 'MG90S Metal-Gear Micro Servo (0°–180°)',
        shortName: 'Servo MG90S',
        min_angle: 0,
        max_angle: 180,
        logic_v: 5,
        spec: '0°–180° · 2.2 kg·cm Metal Gear · 4.8–6V',
        sensing: 'Fast Metal-Gear Micro Horn',
      },
      {
        id: 'servo_mg996r',
        name: 'MG996R High-Torque Servo (11 kg·cm)',
        shortName: 'Servo MG996R',
        min_angle: 0,
        max_angle: 180,
        logic_v: 6,
        spec: '0°–180° · 11 kg·cm · 4.8–7.2V Dual Bearing',
        sensing: 'Heavy-Duty Robotics Servo',
      },
      {
        id: 'servo_ds3218',
        name: 'DS3218 Digital Waterproof Servo (20 kg·cm)',
        shortName: 'Servo DS3218',
        min_angle: 0,
        max_angle: 270,
        logic_v: 6,
        spec: '0°–270° · 20 kg·cm Digital Metal Gear',
        sensing: 'High-Torque Waterproof Actuator',
      },
      {
        id: 'servo_ds3235',
        name: 'DS3235 Coreless 35 kg·cm Industrial Servo',
        shortName: 'Servo DS3235',
        min_angle: 0,
        max_angle: 270,
        logic_v: 7.4,
        spec: '0°–270° · 35 kg·cm · HV 6–8.4V Coreless',
        sensing: 'Industrial Heavy Robotic Joint',
      },
      {
        id: 'servo_270_arm',
        name: '270° Wide-Sweep Robotic Arm Servo',
        shortName: 'Servo 270°',
        min_angle: 0,
        max_angle: 270,
        logic_v: 6,
        spec: '0°–270° · 500–2500µs Wide Angle',
        sensing: 'Articulated Arm Pan/Tilt Joint',
      },
      {
        id: 'servo_360_continuous',
        name: 'FS90R 360° Continuous Rotation Servo',
        shortName: 'Servo 360°',
        min_angle: 0,
        max_angle: 360,
        logic_v: 5,
        spec: 'Continuous CW/Stop/CCW · 1.5ms Neutral',
        sensing: 'Continuous Wheel Drive Servo',
      },
      {
        id: 'servo_linear_act',
        name: 'RC Linear Micro Servo Actuator (30mm)',
        shortName: 'Linear Servo',
        min_angle: 0,
        max_angle: 180,
        logic_v: 5,
        spec: '0–30mm Linear Stroke · PWM Proportional',
        sensing: 'Leadscrew Micro Linear Stage',
      },
      {
        id: 'servo_smart_serial',
        name: 'Dynamixel / Smart Bus Serial Servo',
        shortName: 'Smart Servo',
        min_angle: 0,
        max_angle: 300,
        logic_v: 12,
        spec: '0°–300° · 12V Closed-Loop Feedback',
        sensing: 'Telemetry Torque/Angle Servo',
      },
      {
        id: 'servo_sub_micro',
        name: 'Sub-Micro 3.7g Nano Servo',
        shortName: 'Nano Servo',
        min_angle: 0,
        max_angle: 180,
        logic_v: 3.7,
        spec: '3.7g Ultra-Light · 3.3–5V Micro PWM',
        sensing: 'Drone / Micro Mechanism Servo',
      },
    ] as const
  ).map(
    (s): SymbolDefinition => ({
      id: s.id,
      name: s.name,
      shortName: s.shortName,
      domain: 'electrical',
      category: 'Motors & Servos',
      ports: [
        { side: 'left', label: 'VCC', offset: 0.22 },
        { side: 'left', label: 'GND', offset: 0.5 },
        { side: 'left', label: 'PWM', offset: 0.78 },
      ],
      defaults: {
        min_angle: s.min_angle,
        max_angle: s.max_angle,
        logic_v: s.logic_v,
        auto_power: true,
        efficiency: 86,
      },
      defaultSize: [108, 76],
      meta: {
        spec: s.spec,
        wiring: 'VCC · GND · PWM (MCU Pin)',
        sensing: s.sensing,
      },
    })
  ),
  {
    id: 'stepper_nema17',
    name: 'NEMA 17 Bipolar Stepper Motor (200 Steps/Rev)',
    shortName: 'NEMA 17',
    domain: 'electrical',
    category: 'Motors & Servos',
    ports: [
      { side: 'left', label: 'A+', offset: 0.15 },
      { side: 'left', label: 'A-', offset: 0.38 },
      { side: 'left', label: 'B+', offset: 0.62 },
      { side: 'left', label: 'B-', offset: 0.85 },
    ],
    defaults: { steps_per_rev: 200, coil_ohm: 2.8, rated_a: 1.5, efficiency: 88 },
    defaultSize: [108, 120],
    meta: { spec: '1.8°/Step · 0.45 N·m Bipolar', wiring: 'A+/A- Coil A · B+/B- Coil B', sensing: 'CNC / 3D Printer Stepper' },
  },
  {
    id: 'stepper_28byj',
    name: '28BYJ-48 Unipolar Stepper (5V + Gear)',
    shortName: '28BYJ-48',
    domain: 'electrical',
    category: 'Motors & Servos',
    ports: [
      { side: 'top', label: 'VCC', offset: 0.2 },
      { side: 'top', label: 'GND', offset: 0.5 },
      { side: 'top', label: 'IN1', offset: 0.8 },
      { side: 'bottom', label: 'IN2', offset: 0.2 },
      { side: 'bottom', label: 'IN3', offset: 0.5 },
      { side: 'bottom', label: 'IN4', offset: 0.8 },
    ],
    defaults: { steps_per_rev: 2048, coil_ohm: 50, rated_v: 5, efficiency: 80 },
    defaultSize: [192, 92],
    meta: { spec: '5V 4-Phase · 1:64 Geared', wiring: 'VCC/GND · IN1–IN4 Sequencer', sensing: 'Vent / Dial Geared Stepper' },
  },
  {
    id: 'bldc_motor',
    name: 'Brushless DC Outrunner Motor + ESC',
    shortName: 'BLDC Motor',
    domain: 'electrical',
    category: 'Motors & Servos',
    ports: [
      { side: 'left', label: 'VCC', offset: 0.25 },
      { side: 'left', label: 'GND', offset: 0.5 },
      { side: 'left', label: 'PWM', offset: 0.75 },
    ],
    defaults: { kv_rating: 1000, max_rpm: 12000, logic_v: 12, auto_power: true, efficiency: 92 },
    defaultSize: [104, 78],
    meta: { spec: '1000KV 3-Phase Brushless + ESC', wiring: 'VCC/GND Power · PWM Throttle', sensing: 'High-Speed Drone / Spindle' },
  },
  {
    id: 'vibration_motor',
    name: 'Coin / ERM Haptic Vibration Motor',
    shortName: 'Vib Motor',
    domain: 'electrical',
    category: 'Motors & Servos',
    ports: [
      { side: 'left', label: '+' },
      { side: 'right', label: '-' },
    ],
    defaults: { resistance: 30, rated_v: 3.3, max_rpm: 9000, efficiency: 78 },
    defaultSize: [84, 60],
    meta: { spec: '3–5V DC · 9000 RPM ERM', wiring: '+ / - Haptic Drive', sensing: 'Tactile Vibration Alert' },
  },
  {
    id: 'l298n_driver',
    name: 'L298N Dual H-Bridge Motor Driver',
    shortName: 'L298N Driver',
    domain: 'electrical',
    category: 'Motors & Servos',
    ports: [
      { side: 'left', label: 'VCC', offset: 0.16 },
      { side: 'left', label: 'GND', offset: 0.34 },
      { side: 'left', label: 'IN1', offset: 0.52 },
      { side: 'left', label: 'IN2', offset: 0.7 },
      { side: 'left', label: 'ENA', offset: 0.88 },
      { side: 'right', label: 'OUT1', offset: 0.32 },
      { side: 'right', label: 'OUT2', offset: 0.68 },
    ],
    defaults: { max_current_a: 2, voltage_drop_v: 1.4, efficiency: 88 },
    defaultSize: [120, 130],
    meta: { spec: '5–35V Dual H-Bridge · 2A/Ch', wiring: 'IN1/IN2 Dir · ENA PWM -> OUT1/OUT2', sensing: 'Reversible DC Motor Stage' },
  },
  {
    id: 'a4988_driver',
    name: 'A4988 Microstepping Stepper Driver',
    shortName: 'A4988 Stepper',
    domain: 'electrical',
    category: 'Motors & Servos',
    ports: [
      { side: 'left', label: 'VDD', offset: 0.16 },
      { side: 'left', label: 'GND', offset: 0.34 },
      { side: 'left', label: 'STEP', offset: 0.52 },
      { side: 'left', label: 'DIR', offset: 0.7 },
      { side: 'left', label: 'EN', offset: 0.88 },
      { side: 'right', label: 'VMOT', offset: 0.16 },
      { side: 'right', label: '1A', offset: 0.34 },
      { side: 'right', label: '1B', offset: 0.52 },
      { side: 'right', label: '2A', offset: 0.7 },
      { side: 'right', label: '2B', offset: 0.88 },
    ],
    defaults: { microstep: 16, vref_v: 0.8, efficiency: 92 },
    defaultSize: [124, 140],
    meta: { spec: '8–35V VMOT · 1/16 Microstep', wiring: 'STEP/DIR/EN -> 1A/1B/2A/2B Coils', sensing: 'Bipolar Stepper Controller' },
  },
  {
    id: 'tb6612_driver',
    name: 'TB6612FNG MOSFET Motor Driver',
    shortName: 'TB6612FNG',
    domain: 'electrical',
    category: 'Motors & Servos',
    ports: [
      { side: 'left', label: 'VCC', offset: 0.16 },
      { side: 'left', label: 'GND', offset: 0.34 },
      { side: 'left', label: 'AIN1', offset: 0.52 },
      { side: 'left', label: 'AIN2', offset: 0.7 },
      { side: 'left', label: 'PWMA', offset: 0.88 },
      { side: 'right', label: 'AO1', offset: 0.32 },
      { side: 'right', label: 'AO2', offset: 0.68 },
    ],
    defaults: { max_current_a: 1.2, efficiency: 95 },
    defaultSize: [120, 130],
    meta: { spec: '2.7–13.5V Low-Loss MOSFET H-Bridge', wiring: 'AIN1/AIN2/PWMA -> AO1/AO2', sensing: 'High-Efficiency Robot Driver' },
  },

  // ==================== EXPANDED SENSORS (28) ====================
  ...(
    [
      {
        id: 'dht11_sensor',
        name: 'DHT11 Temperature & Humidity Sensor',
        shortName: 'DHT11',
        tag: 'DHT1',
        spec: '0–50°C · 20–90% RH · 3.3–5.5V',
        sensing: 'Humidity Alarm / Digital Env',
        extraDefaults: { humidity_pct: 65, humidity_threshold_pct: 60, ambient_temp_c: 24, temp_threshold_c: 35 },
      },
      {
        id: 'dht22_sensor',
        name: 'DHT22 / AM2302 Precision Humidity Sensor',
        shortName: 'DHT22',
        tag: 'DHT2',
        spec: '-40..80°C · 0–100% RH · ±2%',
        sensing: 'Precision HVAC Humidity Trigger',
        extraDefaults: { humidity_pct: 72, humidity_threshold_pct: 65, ambient_temp_c: 23, temp_threshold_c: 32 },
      },
      {
        id: 'bme280_sensor',
        name: 'BME280 Barometric Pressure & Altitude',
        shortName: 'BME280',
        tag: 'BME1',
        spec: '300–1100 hPa · Temp + Humidity',
        sensing: 'Barometric / Weather Threshold',
        extraDefaults: { pressure_hpa: 1013, pressure_threshold_hpa: 1000, ambient_temp_c: 22 },
      },
      {
        id: 'ds18b20_sensor',
        name: 'DS18B20 Waterproof 1-Wire Temp Probe',
        shortName: 'DS18B20',
        tag: 'DS18',
        spec: '-55..125°C Stainless Probe · 3–5.5V',
        sensing: 'Liquid / Tank Thermal Switch',
        extraDefaults: { ambient_temp_c: 45, temp_threshold_c: 55, hysteresis_c: 2 },
      },
      {
        id: 'thermocouple_k',
        name: 'Type-K Thermocouple + MAX6675 Amp',
        shortName: 'Type-K TC',
        tag: 'TC1',
        spec: '0–1024°C High-Temp Kiln / Extruder',
        sensing: 'Furnace Over-Temp Alarm',
        extraDefaults: { ambient_temp_c: 180, temp_threshold_c: 200, hysteresis_c: 5 },
      },
      {
        id: 'pt100_sensor',
        name: 'PT100 RTD Platinum Temp Transmitter',
        shortName: 'PT100 RTD',
        tag: 'RTD1',
        spec: '-200..600°C Class A Industrial RTD',
        sensing: 'Process Heat Monitor',
        extraDefaults: { ambient_temp_c: 75, temp_threshold_c: 80, hysteresis_c: 2 },
      },
      {
        id: 'mq2_gas_sensor',
        name: 'MQ-2 Combustible Gas & Smoke Sensor',
        shortName: 'MQ-2 Gas',
        tag: 'MQ2',
        spec: 'LPG / Methane / Smoke 300–10000 ppm',
        sensing: 'Gas Leak / Smoke Alarm',
        extraDefaults: { gas_ppm: 250, gas_threshold_ppm: 400 },
      },
      {
        id: 'mq135_air_sensor',
        name: 'MQ-135 Air Quality / CO₂ / NH₃ Sensor',
        shortName: 'MQ-135 AQ',
        tag: 'AQ1',
        spec: 'NH₃ / NOx / Benzene / CO₂ 10–1000 ppm',
        sensing: 'Indoor Air Quality Alert',
        extraDefaults: { gas_ppm: 180, gas_threshold_ppm: 300 },
      },
      {
        id: 'flame_sensor',
        name: 'IR Flame / Fire Detector Module (760–1100nm)',
        shortName: 'Flame IR',
        tag: 'FLM1',
        spec: '760–1100nm IR · 60° Cone · 0.8m',
        sensing: 'Burner / Safety Flame Detect',
        extraDefaults: { sensing_range_mm: 800, target_distance_mm: 950, hysteresis_mm: 40 },
      },
      {
        id: 'soil_moisture_sensor',
        name: 'Capacitive Soil Moisture Sensor v1.2',
        shortName: 'Soil Moist',
        tag: 'SOIL1',
        spec: '0–100% VWC · Corrosion-Proof 3.3–5V',
        sensing: 'Smart Irrigation Moisture Switch',
        extraDefaults: { moisture_pct: 35, moisture_threshold_pct: 40 },
      },
      {
        id: 'rain_level_sensor',
        name: 'Raindrop / Water Leak Detection Pad',
        shortName: 'Rain / Leak',
        tag: 'RAIN1',
        spec: 'Conductive PCB Grid · 3.3–5V DO',
        sensing: 'Weather / Sump Leak Trigger',
        extraDefaults: { moisture_pct: 15, moisture_threshold_pct: 30 },
      },
      {
        id: 'float_switch_sensor',
        name: 'Tank Liquid Level Float Sensor',
        shortName: 'Float Level',
        tag: 'LVL1',
        spec: 'Magnetic Reed Float · High/Low Level',
        sensing: 'Reservoir Level Interlock',
        extraDefaults: { sensing_range_mm: 50, target_distance_mm: 80, hysteresis_mm: 5 },
      },
      {
        id: 'water_flow_sensor',
        name: 'YF-S201 Hall Water Flow Meter (1–30 L/min)',
        shortName: 'Water Flow',
        tag: 'FLOW1',
        spec: '1–30 L/min · 450 Pulses/L · 5–24V',
        sensing: 'Coolant / Pump Flow Switch',
        extraDefaults: { flow_lpm: 4.5, flow_threshold_lpm: 3.0 },
      },
      {
        id: 'tof_vl53l0x',
        name: 'VL53L0X Time-of-Flight Laser Ranging (2m)',
        shortName: 'ToF VL53L0X',
        tag: 'TOF1',
        spec: '940nm VCSEL ToF · 30–2000mm · ±3%',
        sensing: 'Precision ToF Proximity',
        extraDefaults: { sensing_range_mm: 2000, setpoint_mm: 250, target_distance_mm: 350, hysteresis_mm: 10 },
      },
      {
        id: 'radar_mmwave',
        name: 'RCWL-0516 / 24GHz Microwave Radar',
        shortName: 'Radar 24G',
        tag: 'RAD1',
        spec: 'Doppler Microwave · 5–7m Through-Wall',
        sensing: 'Non-Contact Presence Radar',
        extraDefaults: { sensing_range_mm: 5000, target_distance_mm: 6000, hysteresis_mm: 250 },
      },
      {
        id: 'vibration_sw420',
        name: 'SW-420 Seismic / Machine Vibration Sensor',
        shortName: 'Vib SW-420',
        tag: 'VIB1',
        spec: 'LM393 Comparator · 0–10 G Threshold',
        sensing: 'Bearing / Motor Vibration Trip',
        extraDefaults: { vib_level: 1.2, vib_threshold: 2.5 },
      },
      {
        id: 'tilt_sensor',
        name: 'SW-520D Tilt & Inclination Sensor',
        shortName: 'Tilt SW-520',
        tag: 'TILT1',
        spec: '0°–90° Ball / MEMS Inclination',
        sensing: 'Tip-Over Safety Interlock',
        extraDefaults: { tilt_deg: 10, tilt_threshold_deg: 30 },
      },
      {
        id: 'sound_mic_sensor',
        name: 'KY-037 Acoustic Sound / Clap Sensor',
        shortName: 'Sound Mic',
        tag: 'MIC1',
        spec: 'Electret Condenser · 30–110 dB SPL',
        sensing: 'Audio Threshold / Clap Trigger',
        extraDefaults: { sound_db: 45, sound_threshold_db: 70 },
      },
      {
        id: 'touch_ttp223',
        name: 'TTP223 Capacitive Touch Button Module',
        shortName: 'Touch TTP223',
        tag: 'TCH1',
        spec: '2.0–5.5V · Zero-Force Capacitive Pad',
        sensing: 'Touch HMI Input Switch',
        extraDefaults: { sensing_range_mm: 10, target_distance_mm: 20, hysteresis_mm: 2 },
      },
      {
        id: 'color_tcs3200',
        name: 'TCS3200 RGB Color Sorting Sensor',
        shortName: 'Color TCS3200',
        tag: 'RGB1',
        spec: '64-Photodiode RGB Matrix + White LEDs',
        sensing: 'Conveyor Color Match Trigger',
        extraDefaults: { sensing_range_mm: 40, target_distance_mm: 60, hysteresis_mm: 5 },
      },
      {
        id: 'uv_sensor',
        name: 'GUVA-S12SD Ultraviolet UV Index Sensor',
        shortName: 'UV Sensor',
        tag: 'UV1',
        spec: '240–370nm UVA/UVB · UV Index 0–12',
        sensing: 'UV Curing / Solar Index Switch',
        extraDefaults: { uv_index: 3.0, uv_threshold: 6.0 },
      },
      {
        id: 'slot_opto_sensor',
        name: 'LM393 Slotted Optical Fork / Speed Sensor',
        shortName: 'Opto Fork',
        tag: 'OPT1',
        spec: '5mm IR Slot · Encoder Wheel / Flag',
        sensing: 'Home Limit / RPM Indexer',
        extraDefaults: { sensing_range_mm: 5, target_distance_mm: 10, hysteresis_mm: 1 },
      },
      {
        id: 'acs712_current',
        name: 'ACS712 Hall Current Sensor (±20A Trip)',
        shortName: 'ACS712 20A',
        tag: 'CUR1',
        spec: '±20A Isolated Hall · 100 mV/A',
        sensing: 'Motor Over-Current Fault',
        extraDefaults: { current_a: 2.5, current_threshold_a: 10.0 },
      },
      {
        id: 'hx711_loadcell',
        name: 'HX711 Strain-Gauge Load Cell (0–20 kg)',
        shortName: 'Load Cell',
        tag: 'WT1',
        spec: '24-Bit Wheatstone Bridge · 0–20 kg',
        sensing: 'Batch Weighing Target Switch',
        extraDefaults: { load_kg: 2.5, load_threshold_kg: 5.0 },
      },
      {
        id: 'mpu6050_imu',
        name: 'MPU-6050 6-Axis Gyro + Accelerometer IMU',
        shortName: 'MPU-6050',
        tag: 'IMU1',
        spec: '3-Axis Gyro + 3-Axis Accel · Tilt Alert',
        sensing: 'Robotic Pitch/Roll Safety Limit',
        extraDefaults: { tilt_deg: 5, tilt_threshold_deg: 25 },
      },
      {
        id: 'pneu_flow_sensor',
        name: 'Pneumatic Mass Air Flow Sensor (0–200 L/min)',
        shortName: 'Air Flow',
        tag: 'AF1',
        spec: '0–200 NL/min Compressed Air MEMS',
        sensing: 'Air Leak / Purge Flow Monitor',
        extraDefaults: { flow_lpm: 35, flow_threshold_lpm: 50 },
      },
    ] as const
  ).map(
    (sen): SymbolDefinition => ({
      id: sen.id,
      name: sen.name,
      shortName: sen.shortName,
      domain: 'electrical',
      category: 'Sensors',
      ports: [
        { side: 'left', label: '+', offset: 0.25 },
        { side: 'left', label: '-', offset: 0.75 },
        { side: 'right', label: 'OUT', offset: 0.5 },
      ],
      defaults: {
        tag: sen.tag,
        output_type: 'PNP',
        contact_mode: 'NO',
        load_max_ma: 100,
        supply_min_v: 3.3,
        supply_max_v: 24,
        cylinder_tag: '',
        trigger_pos: 0.96,
        tolerance: 0.06,
        plc_input: '',
        actuated: false,
        efficiency: 94,
        ...sen.extraDefaults,
      },
      defaultSize: [96, 60],
      meta: {
        spec: sen.spec,
        wiring: '3-Wire 3.3–24 VDC (+ / - / OUT)',
        sensing: sen.sensing,
      },
    })
  ),
  {
    id: 'rotary_encoder',
    name: 'KY-040 Quadrature Rotary Encoder + Switch',
    shortName: 'Rotary Enc',
    domain: 'electrical',
    category: 'Sensors',
    ports: [
      { side: 'left', label: '+', offset: 0.25 },
      { side: 'left', label: '-', offset: 0.75 },
      { side: 'right', label: 'CLK', offset: 0.22 },
      { side: 'right', label: 'DT', offset: 0.5 },
      { side: 'right', label: 'SW', offset: 0.78 },
    ],
    defaults: { position_deg: 0, detent_step: 15, actuated: false, auto_spin: false, supply_min_v: 3.3 },
    defaultSize: [104, 82],
    meta: { spec: '20 PPR Quadrature A/B + Push', wiring: '+/- Power · CLK/DT Phase · SW Button', sensing: 'Knob Dial & Direction' },
  },
  {
    id: 'joystick_2axis',
    name: 'KY-023 Dual-Axis Analog Joystick + Switch',
    shortName: 'Joystick X/Y',
    domain: 'electrical',
    category: 'Sensors',
    ports: [
      { side: 'left', label: 'VCC', offset: 0.25 },
      { side: 'left', label: 'GND', offset: 0.75 },
      { side: 'right', label: 'VRX', offset: 0.22 },
      { side: 'right', label: 'VRY', offset: 0.5 },
      { side: 'right', label: 'SW', offset: 0.78 },
    ],
    defaults: { x_pct: 50, y_pct: 50, actuated: false, supply_min_v: 3.3 },
    defaultSize: [108, 86],
    meta: { spec: 'Dual 10kΩ Potentiometer + Push SW', wiring: 'VCC/GND · VRX (0–5V) · VRY · SW', sensing: '2-Axis Gimbal Control' },
  },

  // ==================== EXPANDED ELECTRONICS & POWER (14) ====================
  {
    id: 'ne555_timer',
    name: 'NE555 Precision Timer IC (Astable/Monostable)',
    shortName: 'NE555 Timer',
    domain: 'electrical',
    category: 'Power & ICs',
    ports: [
      { side: 'top', label: 'VCC', offset: 0.3 },
      { side: 'top', label: 'RST', offset: 0.7 },
      { side: 'left', label: 'TRIG', offset: 0.5 },
      { side: 'bottom', label: 'GND', offset: 0.5 },
      { side: 'right', label: 'OUT', offset: 0.5 },
    ],
    defaults: { mode: 'astable', freq_hz: 2, duty_pct: 50, pulse_s: 1.0, efficiency: 92 },
    defaultSize: [104, 76],
    meta: { spec: '4.5–16V NE555P · 200mA Totem-Pole', wiring: 'VCC/GND · TRIG/RST -> OUT', sensing: 'Astable Clock / One-Shot' },
  },
  {
    id: 'opamp_lm358',
    name: 'LM358 Operational Amplifier / Comparator',
    shortName: 'LM358 Op-Amp',
    domain: 'electrical',
    category: 'Power & ICs',
    ports: [
      { side: 'left', label: 'IN+', offset: 0.28 },
      { side: 'left', label: 'IN-', offset: 0.72 },
      { side: 'top', label: 'VCC', offset: 0.5 },
      { side: 'bottom', label: 'GND', offset: 0.5 },
      { side: 'right', label: 'OUT', offset: 0.5 },
    ],
    defaults: { mode: 'comparator', gain: 10, offset_mv: 0, efficiency: 94 },
    defaultSize: [96, 72],
    meta: { spec: '3–32V Single-Supply Op-Amp', wiring: 'IN+ / IN- Differential -> OUT', sensing: 'Comparator / Gain Stage' },
  },
  {
    id: 'reg_7805',
    name: 'L7805CV +5V Linear Voltage Regulator',
    shortName: '7805 (5V)',
    domain: 'electrical',
    category: 'Power',
    ports: [
      { side: 'left', label: 'IN' },
      { side: 'bottom', label: 'GND' },
      { side: 'right', label: 'OUT' },
    ],
    defaults: { v_out: 5.0, v_drop: 2.0, max_current_a: 1.5, efficiency: 78 },
    defaultSize: [92, 62],
    meta: { spec: '7–35V In -> Regulated 5.0V · 1.5A', wiring: 'IN · GND · OUT', sensing: 'TO-220 Linear Regulator' },
  },
  {
    id: 'reg_ams1117_3v3',
    name: 'AMS1117-3.3V Low-Dropout Regulator',
    shortName: 'AMS1117 3.3V',
    domain: 'electrical',
    category: 'Power',
    ports: [
      { side: 'left', label: 'IN' },
      { side: 'bottom', label: 'GND' },
      { side: 'right', label: 'OUT' },
    ],
    defaults: { v_out: 3.3, v_drop: 1.1, max_current_a: 1.0, efficiency: 82 },
    defaultSize: [92, 62],
    meta: { spec: '4.5–15V In -> Regulated 3.3V · 1.0A', wiring: 'IN · GND · OUT', sensing: 'ESP/STM32 3.3V LDO Rail' },
  },
  {
    id: 'reg_7812',
    name: 'L7812CV +12V Linear Voltage Regulator',
    shortName: '7812 (12V)',
    domain: 'electrical',
    category: 'Power',
    ports: [
      { side: 'left', label: 'IN' },
      { side: 'bottom', label: 'GND' },
      { side: 'right', label: 'OUT' },
    ],
    defaults: { v_out: 12.0, v_drop: 2.0, max_current_a: 1.5, efficiency: 84 },
    defaultSize: [92, 62],
    meta: { spec: '14.5–35V In -> Regulated 12.0V · 1.5A', wiring: 'IN · GND · OUT', sensing: '12V Rail Regulator' },
  },
  {
    id: 'oled_ssd1306',
    name: 'SSD1306 0.96" I²C OLED Display (128×64)',
    shortName: 'OLED 128×64',
    domain: 'electrical',
    category: 'Displays',
    ports: [
      { side: 'top', label: 'VCC', offset: 0.2 },
      { side: 'top', label: 'GND', offset: 0.4 },
      { side: 'top', label: 'SCL', offset: 0.6 },
      { side: 'top', label: 'SDA', offset: 0.8 },
    ],
    defaults: { title: 'OLED 128x64', message: 'I2C: 0x3C Ready', auto_power: true },
    defaultSize: [120, 86],
    meta: { spec: '128×64 Monochrome OLED · I²C 0x3C', wiring: 'VCC/GND · SCL/SDA', sensing: 'Live Telemetry OLED' },
  },
  {
    id: 'rgb_led',
    name: 'Common-Cathode RGB Indicator LED',
    shortName: 'RGB LED',
    domain: 'electrical',
    category: 'Displays',
    ports: [
      { side: 'left', label: 'R', offset: 0.22 },
      { side: 'left', label: 'G', offset: 0.5 },
      { side: 'left', label: 'B', offset: 0.78 },
      { side: 'bottom', label: 'GND', offset: 0.5 },
    ],
    defaults: { resistance: 220, vf: 2.0 },
    defaultSize: [88, 72],
    meta: { spec: 'Common-Cathode R/G/B · Color Mix', wiring: 'R / G / B Anodes · GND Cathode', sensing: 'Live Additive Color Mixer' },
  },
  {
    id: 'dip_switch_4',
    name: '4-Way DIP Configuration Switch Bank',
    shortName: 'DIP SW x4',
    domain: 'electrical',
    category: 'Switches',
    ports: [
      { side: 'left', label: '1A', offset: 0.16 },
      { side: 'left', label: '2A', offset: 0.39 },
      { side: 'left', label: '3A', offset: 0.61 },
      { side: 'left', label: '4A', offset: 0.84 },
      { side: 'right', label: '1B', offset: 0.16 },
      { side: 'right', label: '2B', offset: 0.39 },
      { side: 'right', label: '3B', offset: 0.61 },
      { side: 'right', label: '4B', offset: 0.84 },
    ],
    defaults: { sw1: false, sw2: false, sw3: false, sw4: false },
    defaultSize: [96, 92],
    meta: { spec: '4 Independent SPST Slide Switches', wiring: '1A–4A <-> 1B–4B', sensing: 'Address / Mode Selector' },
  },
  {
    id: 'spdt_switch',
    name: 'SPDT Changeover Slide Switch (COM/NO/NC)',
    shortName: 'SPDT Switch',
    domain: 'electrical',
    category: 'Switches',
    ports: [
      { side: 'left', label: 'COM' },
      { side: 'right', label: 'NO', offset: 0.28 },
      { side: 'right', label: 'NC', offset: 0.72 },
    ],
    defaults: { actuated: false },
    defaultSize: [88, 60],
    meta: { spec: 'Single-Pole Double-Throw Changeover', wiring: 'COM -> NC (Idle) / NO (Active)', sensing: '2-Way Selector Switch' },
  },
  {
    id: 'pnp_transistor',
    name: 'PNP BJT Transistor (2N2907 / BC557)',
    shortName: 'PNP BJT',
    domain: 'electrical',
    category: 'Semiconductors',
    ports: [
      { side: 'left', label: 'B' },
      { side: 'top', label: 'E' },
      { side: 'bottom', label: 'C' },
    ],
    defaults: { veb_on: 0.7, r_on: 1.5, r_be: 1000, max_current_a: 2, efficiency: 94 },
    defaultSize: [80, 80],
    meta: { spec: 'BJT PNP High-Side · Veb >= 0.7V', wiring: 'B Base · E Emitter · C Collector', sensing: 'Active-Low High-Side Driver' },
  },
  {
    id: 'pmos_fet',
    name: 'P-Channel Power MOSFET (IRF9540)',
    shortName: 'P-MOSFET',
    domain: 'electrical',
    category: 'Semiconductors',
    ports: [
      { side: 'left', label: 'G' },
      { side: 'top', label: 'S' },
      { side: 'bottom', label: 'D' },
    ],
    defaults: { v_th: 2.0, r_ds_on: 0.25, max_current_a: 10, efficiency: 97 },
    defaultSize: [80, 80],
    meta: { spec: 'PMOS High-Side · Vsg >= 2.0V', wiring: 'G Gate · S Source · D Drain', sensing: 'High-Side Load Switch' },
  },
  {
    id: 'thermistor_ntc',
    name: 'NTC 10kΩ Thermal Resistor (Beta 3950)',
    shortName: 'NTC 10k',
    domain: 'electrical',
    category: 'Passives',
    ports: [
      { side: 'left', label: '1' },
      { side: 'right', label: '2' },
    ],
    defaults: { r25_ohm: 10000, temp_c: 25, beta: 3950, resistance: 10000 },
    defaultSize: [84, 48],
    meta: { spec: '10kΩ @ 25°C · Negative Temp Coeff', wiring: '1 — 2 Passive Analog Divider', sensing: 'Temperature-Dependent R(T)' },
  },
  {
    id: 'photoresistor_ldr',
    name: 'CdS Photoresistor (LDR Analog Variable R)',
    shortName: 'LDR CdS',
    domain: 'electrical',
    category: 'Passives',
    ports: [
      { side: 'left', label: '1' },
      { side: 'right', label: '2' },
    ],
    defaults: { light_lux: 300, resistance: 2500 },
    defaultSize: [84, 48],
    meta: { spec: 'GL5528 · 100Ω (Bright)–1MΩ (Dark)', wiring: '1 — 2 Passive Analog Divider', sensing: 'Light-Dependent Resistor' },
  },
  {
    id: 'speaker_8ohm',
    name: 'Dynamic 8Ω Audio Speaker / Piezo Transducer',
    shortName: 'Speaker 8Ω',
    domain: 'electrical',
    category: 'Loads',
    ports: [
      { side: 'left', label: '+', offset: 0.3 },
      { side: 'left', label: '-', offset: 0.7 },
    ],
    defaults: { resistance: 8, rated_w: 2, tone_hz: 440, efficiency: 82 },
    defaultSize: [82, 70],
    meta: { spec: '8Ω · 2W Dynamic Transducer', wiring: '+ / - Audio / PWM Drive', sensing: 'Tone / Alarm Sounder' },
  },
  {
    id: 'microphone_input',
    name: 'MicrophoneInput (Live PCM / MCU Audio Bus)',
    shortName: 'MicrophoneInput',
    domain: 'electrical',
    category: 'Audio & Media',
    ports: [
      { side: 'left', label: 'VCC', offset: 0.25 },
      { side: 'left', label: 'GND', offset: 0.75 },
      { side: 'right', label: 'OUT', offset: 0.32 },
      { side: 'right', label: 'BUS', offset: 0.68 },
    ],
    defaults: {
      sample_rate_hz: 16000,
      gain_db: 0,
      bias_v: 2.5,
      sound_db: 40,
      mic_live: false,
      auto_power: true,
      bus_channel: 'MIC_IN_0',
    },
    defaultSize: [104, 74],
    meta: {
      spec: '16–48 kHz Live PC Mic -> C++ Audio Bus',
      wiring: 'VCC/GND · OUT (Analog ADC) · BUS (MCU PCM)',
      sensing: 'Real Hardware Mic Stream -> MCU',
    },
  },
  {
    id: 'speaker_output',
    name: 'SpeakerOutput (Live PCM / MP3 / MCU Audio Bus)',
    shortName: 'SpeakerOutput',
    domain: 'electrical',
    category: 'Audio & Media',
    ports: [
      { side: 'left', label: 'IN+', offset: 0.24 },
      { side: 'left', label: 'IN-', offset: 0.54 },
      { side: 'left', label: 'BUS', offset: 0.84 },
    ],
    defaults: {
      resistance: 8,
      rated_w: 3,
      sample_rate_hz: 16000,
      volume_pct: 85,
      tone_hz: 440,
      waveform: 'triangle',
      sound_pattern: 'steady',
      bus_channel: 'SPK_OUT_0',
    },
    defaultSize: [100, 78],
    meta: {
      spec: '8Ω 3W · C++ Audio Bus / Live Mic / MP3',
      wiring: 'IN+ / IN- (Audio) · BUS (MCU PCM Stream)',
      sensing: 'Web Audio PCM & MP3 Output Stage',
    },
  },

  // ==================== EXPANDED DIGITAL LOGIC ICs (8) ====================
  {
    id: 'd_flipflop',
    name: 'Positive-Edge D Flip-Flop (74HC74)',
    shortName: 'D Flip-Flop',
    domain: 'digital',
    category: 'Sequential',
    ports: [
      { side: 'left', label: 'D', offset: 0.3 },
      { side: 'left', label: 'CLK', offset: 0.7 },
      { side: 'right', label: 'Q', offset: 0.3 },
      { side: 'right', label: 'Qn', offset: 0.7 },
    ],
    defaults: {},
    defaultSize: [96, 68],
    meta: { spec: 'Rising-Edge Triggered D-FF', wiring: 'D Data · CLK Edge -> Q / Qn', sensing: '1-Bit Memory Register' },
  },
  {
    id: 'jk_flipflop',
    name: 'Rising-Edge JK Flip-Flop (74HC73)',
    shortName: 'JK Flip-Flop',
    domain: 'digital',
    category: 'Sequential',
    ports: [
      { side: 'left', label: 'J', offset: 0.22 },
      { side: 'left', label: 'CLK', offset: 0.5 },
      { side: 'left', label: 'K', offset: 0.78 },
      { side: 'right', label: 'Q', offset: 0.3 },
      { side: 'right', label: 'Qn', offset: 0.7 },
    ],
    defaults: {},
    defaultSize: [100, 76],
    meta: { spec: 'Set / Reset / Toggle on CLK ↑', wiring: 'J/K/CLK -> Q / Qn', sensing: 'Toggle Divider Flip-Flop' },
  },
  {
    id: 'mux_4_1',
    name: '4-to-1 Digital Multiplexer (74HC153)',
    shortName: '4:1 MUX',
    domain: 'digital',
    category: 'Logic Gates',
    ports: [
      { side: 'left', label: 'I0', offset: 0.16 },
      { side: 'left', label: 'I1', offset: 0.39 },
      { side: 'left', label: 'I2', offset: 0.61 },
      { side: 'left', label: 'I3', offset: 0.84 },
      { side: 'bottom', label: 'S0', offset: 0.35 },
      { side: 'bottom', label: 'S1', offset: 0.65 },
      { side: 'right', label: 'Y', offset: 0.5 },
    ],
    defaults: {},
    defaultSize: [104, 88],
    meta: { spec: '4-Input Data Selector · S1 S0', wiring: 'I0–I3 + Select S0/S1 -> Y', sensing: 'Signal Routing MUX' },
  },
  {
    id: 'counter_4bit',
    name: '4-Bit Synchronous Binary Counter (74HC161)',
    shortName: '4-Bit Counter',
    domain: 'digital',
    category: 'Sequential',
    ports: [
      { side: 'left', label: 'CLK', offset: 0.3 },
      { side: 'left', label: 'RST', offset: 0.7 },
      { side: 'right', label: 'Q0', offset: 0.16 },
      { side: 'right', label: 'Q1', offset: 0.39 },
      { side: 'right', label: 'Q2', offset: 0.61 },
      { side: 'right', label: 'Q3', offset: 0.84 },
    ],
    defaults: {},
    defaultSize: [108, 92],
    meta: { spec: 'Mod-16 Rising-Edge Counter (0–15)', wiring: 'CLK/RST -> Q0–Q3 Binary Out', sensing: 'BCD / 7-Seg Counter Source' },
  },
  {
    id: 'and3_gate',
    name: '3-Input AND Gate (74HC11)',
    shortName: 'AND3',
    domain: 'digital',
    category: 'Logic Gates',
    ports: [
      { side: 'left', label: 'A', offset: 0.22 },
      { side: 'left', label: 'B', offset: 0.5 },
      { side: 'left', label: 'C', offset: 0.78 },
      { side: 'right', label: 'Y' },
    ],
    defaults: {},
    defaultSize: [88, 64],
  },
  {
    id: 'or3_gate',
    name: '3-Input OR Gate (74HC4075)',
    shortName: 'OR3',
    domain: 'digital',
    category: 'Logic Gates',
    ports: [
      { side: 'left', label: 'A', offset: 0.22 },
      { side: 'left', label: 'B', offset: 0.5 },
      { side: 'left', label: 'C', offset: 0.78 },
      { side: 'right', label: 'Y' },
    ],
    defaults: {},
    defaultSize: [88, 64],
  },
  {
    id: 'xnor_gate',
    name: 'XNOR Equivalence Gate (74HC266)',
    shortName: 'XNOR',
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
    id: 'schmitt_trigger',
    name: 'Schmitt Trigger Inverter (74HC14)',
    shortName: 'Schmitt Inv',
    domain: 'digital',
    category: 'Logic Gates',
    ports: [
      { side: 'left', label: 'A' },
      { side: 'right', label: 'Y' },
    ],
    defaults: { v_high: 2.9, v_low: 1.5 },
    defaultSize: [80, 52],
  },

  // ==================== EXPANDED PNEUMATIC & HYDRAULIC (9) ====================
  {
    id: 'pneu_gripper',
    name: 'Pneumatic 2-Jaw Parallel Gripper',
    shortName: 'Gripper',
    domain: 'pneumatic',
    category: 'Actuators',
    ports: [
      { side: 'bottom', label: 'A', offset: 0.25 },
      { side: 'bottom', label: 'B', offset: 0.75 },
    ],
    defaults: { bore: 25, rod_diameter: 8, stroke: 0.04, mass: 1.5, friction: 0.08 },
    defaultSize: [110, 68],
  },
  {
    id: 'pneu_rotary_actuator',
    name: 'Pneumatic Vane Rotary Actuator (0°–180°)',
    shortName: 'Rotary Act',
    domain: 'pneumatic',
    category: 'Actuators',
    ports: [
      { side: 'left', label: 'A' },
      { side: 'right', label: 'B' },
    ],
    defaults: { displacement: 28, load_torque: 5, efficiency: 88 },
    defaultSize: [88, 68],
  },
  {
    id: 'vacuum_generator',
    name: 'Venturi Vacuum Ejector Generator',
    shortName: 'Vacuum Gen',
    domain: 'pneumatic',
    category: 'Accessories',
    ports: [
      { side: 'left', label: 'P' },
      { side: 'bottom', label: 'T' },
      { side: 'right', label: 'A' },
    ],
    defaults: { max_vacuum_bar: -0.85, nozzle_mm: 1.2 },
    defaultSize: [92, 64],
  },
  {
    id: 'vacuum_cup',
    name: 'Pneumatic Suction Vacuum Cup',
    shortName: 'Vacuum Cup',
    domain: 'pneumatic',
    category: 'Actuators',
    ports: [{ side: 'top', label: 'A' }],
    defaults: { cup_diameter_mm: 40, payload_n: 25 },
    defaultSize: [72, 60],
  },
  {
    id: 'pneu_rodless_cyl',
    name: 'Pneumatic Rodless Magnetic Linear Slide',
    shortName: 'Rodless Cyl',
    domain: 'pneumatic',
    category: 'Actuators',
    ports: [
      { side: 'bottom', label: 'A', offset: 0.25 },
      { side: 'bottom', label: 'B', offset: 0.75 },
    ],
    defaults: { bore: 32, rod_diameter: 12, stroke: 0.4, mass: 4, friction: 0.07 },
    defaultSize: [148, 64],
  },
  {
    id: 'hyd_proportional_valve',
    name: 'Proportional 4/3 Directional Valve',
    shortName: 'Prop. 4/3',
    domain: 'hydraulic',
    category: 'Directional Valves',
    ports: [
      { side: 'top', label: 'A', offset: 0.3 },
      { side: 'top', label: 'B', offset: 0.7 },
      { side: 'bottom', label: 'P', offset: 0.3 },
      { side: 'bottom', label: 'T', offset: 0.7 },
    ],
    defaults: {
      position: 1,
      center_type: 'closed',
      opening: 100,
      left_operator: 'solenoid',
      right_operator: 'solenoid',
      actuation: 'solenoid',
    },
    defaultSize: [120, 64],
  },
  {
    id: 'hyd_counterbalance_valve',
    name: 'Hydraulic Counterbalance / Overcenter Valve',
    shortName: 'Counterbal.',
    domain: 'hydraulic',
    category: 'Pressure & Flow',
    ports: [
      { side: 'left', label: 'P' },
      { side: 'right', label: 'A' },
      { side: 'bottom', label: 'X' },
    ],
    defaults: { set_pressure: 80, pilot_ratio: 3 },
    defaultSize: [88, 66],
  },
  {
    id: 'hyd_temp_gauge',
    name: 'Hydraulic Oil Temperature & Pressure Gauge',
    shortName: 'Oil Temp',
    domain: 'hydraulic',
    category: 'Sensors',
    ports: [{ side: 'bottom', label: 'P' }],
    defaults: { temp_c: 42, alarm_temp_c: 75 },
    defaultSize: [68, 68],
  },
  {
    id: 'hyd_bladder_accum',
    name: 'Bladder Hydraulic Accumulator (N₂)',
    shortName: 'Bladder Acc',
    domain: 'hydraulic',
    category: 'Accessories',
    ports: [{ side: 'bottom', label: 'P' }],
    defaults: { volume: 10, precharge: 50 },
    defaultSize: [72, 82],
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

  // ==================== MULTISIM VIRTUAL LAB INSTRUMENTS (8) ====================
  {
    id: 'function_generator',
    name: 'Function Generator (XFG)',
    shortName: 'Func. Gen',
    domain: 'electrical',
    category: 'Instruments',
    ports: [
      { side: 'right', label: '+', offset: 0.25 },
      { side: 'right', label: 'COM', offset: 0.5 },
      { side: 'right', label: '-', offset: 0.75 },
    ],
    defaults: {
      running: true,
      waveform: 'sine',
      freq_hz: 2,
      amplitude_v: 5,
      offset_v: 0,
      duty_pct: 50,
    },
    defaultSize: [104, 72],
    meta: {
      spec: 'Sine/Sq/Tri/Saw · 0.1Hz–1MHz',
      wiring: '+ / COM / - Output',
      sensing: 'Multisim XFG Source',
    },
  },
  {
    id: 'oscilloscope_2ch',
    name: '2-Channel Oscilloscope (XSC)',
    shortName: '2-Ch Scope',
    domain: 'electrical',
    category: 'Instruments',
    ports: [
      { side: 'left', label: 'CH1', offset: 0.22 },
      { side: 'left', label: 'CH2', offset: 0.48 },
      { side: 'left', label: 'TRIG', offset: 0.74 },
      { side: 'bottom', label: 'GND' },
    ],
    defaults: { timebase_ms: 10, ch1_scale_v: 5, ch2_scale_v: 5, trig_level_v: 1.0 },
    defaultSize: [112, 76],
    meta: {
      spec: 'Dual-Trace Benchtop Scope',
      wiring: 'CH1 / CH2 / TRIG / GND',
      sensing: 'Multisim XSC Scope',
    },
  },
  {
    id: 'bode_plotter',
    name: 'Bode Plotter (XBP)',
    shortName: 'Bode Plotter',
    domain: 'electrical',
    category: 'Instruments',
    ports: [
      { side: 'left', label: 'IN+', offset: 0.3 },
      { side: 'left', label: 'IN-', offset: 0.7 },
      { side: 'right', label: 'OUT+', offset: 0.3 },
      { side: 'right', label: 'OUT-', offset: 0.7 },
    ],
    defaults: { f_start_hz: 1, f_stop_hz: 100000, mode: 'magnitude' },
    defaultSize: [112, 72],
    meta: {
      spec: 'Gain (dB) & Phase Analyzer',
      wiring: 'IN+/- · OUT+/-',
      sensing: 'Multisim XBP Bode',
    },
  },
  {
    id: 'logic_analyzer',
    name: '4-Channel Logic Analyzer (XLA)',
    shortName: 'Logic Anlz.',
    domain: 'electrical',
    category: 'Instruments',
    ports: [
      { side: 'left', label: 'D0', offset: 0.2 },
      { side: 'left', label: 'D1', offset: 0.4 },
      { side: 'left', label: 'D2', offset: 0.6 },
      { side: 'left', label: 'D3', offset: 0.8 },
      { side: 'bottom', label: 'CLK', offset: 0.3 },
      { side: 'bottom', label: 'GND', offset: 0.7 },
    ],
    defaults: { threshold_v: 2.0 },
    defaultSize: [112, 80],
    meta: {
      spec: '4-Bit Digital Bus Capture',
      wiring: 'D0..D3 + CLK + GND',
      sensing: 'Multisim XLA Analyzer',
    },
  },
  {
    id: 'word_generator',
    name: '4-Bit Word Generator (XWG)',
    shortName: 'Word Gen',
    domain: 'electrical',
    category: 'Instruments',
    ports: [
      { side: 'right', label: 'D0', offset: 0.2 },
      { side: 'right', label: 'D1', offset: 0.4 },
      { side: 'right', label: 'D2', offset: 0.6 },
      { side: 'right', label: 'D3', offset: 0.8 },
      { side: 'bottom', label: 'CLK', offset: 0.3 },
      { side: 'bottom', label: 'GND', offset: 0.7 },
    ],
    defaults: { running: true, mode: 'counter', pattern_hex: 'A', freq_hz: 1, voltage: 5 },
    defaultSize: [112, 80],
    meta: {
      spec: '4-Bit Pattern / Counter Source',
      wiring: 'D0..D3 + CLK Out',
      sensing: 'Multisim XWG Generator',
    },
  },
  {
    id: 'frequency_counter',
    name: 'Frequency Counter (XFC)',
    shortName: 'Freq. Cntr',
    domain: 'electrical',
    category: 'Instruments',
    ports: [
      { side: 'left', label: 'IN' },
      { side: 'bottom', label: 'GND' },
    ],
    defaults: { trigger_v: 0.5 },
    defaultSize: [96, 56],
    meta: {
      spec: '0.1Hz–100MHz Freq Meter',
      wiring: 'IN / GND',
      sensing: 'Multisim XFC Counter',
    },
  },
  {
    id: 'voltage_probe',
    name: 'Voltage Measurement Probe (VP)',
    shortName: 'V-Probe',
    domain: 'electrical',
    category: 'Instruments',
    ports: [{ side: 'bottom', label: 'IN' }],
    defaults: { label: 'V1' },
    defaultSize: [72, 48],
    meta: {
      spec: 'Single-Node Live Voltage',
      wiring: '1-Pin Probe',
      sensing: 'Multisim V-Probe',
    },
  },
  {
    id: 'current_probe',
    name: 'Current Measurement Probe (IP)',
    shortName: 'I-Probe',
    domain: 'electrical',
    category: 'Instruments',
    ports: [
      { side: 'left', label: 'IN' },
      { side: 'right', label: 'OUT' },
    ],
    defaults: { label: 'I1' },
    defaultSize: [76, 48],
    meta: {
      spec: 'Inline Series Current Probe',
      wiring: 'IN -> OUT (0Ω)',
      sensing: 'Multisim I-Probe',
    },
  },

  // ==================== MULTISIM ANALOG ICs & CONTROLLED SOURCES (8) ====================
  {
    id: 'opamp_741',
    name: 'LM741 General-Purpose Op-Amp',
    shortName: 'LM741 OpAmp',
    domain: 'electrical',
    category: 'Power & ICs',
    ports: [
      { side: 'left', label: 'IN+', offset: 0.3 },
      { side: 'left', label: 'IN-', offset: 0.7 },
      { side: 'top', label: 'V+' },
      { side: 'bottom', label: 'V-' },
      { side: 'right', label: 'OUT' },
    ],
    defaults: { mode: 'amplifier', gain: 10, v_sat_margin: 1.2 },
    defaultSize: [92, 68],
    meta: {
      spec: 'Split-Rail Op-Amp (±15V)',
      wiring: 'IN+ / IN- / V+ / V- / OUT',
      sensing: 'Analog Op-Amp',
    },
  },
  {
    id: 'comparator_lm339',
    name: 'LM339 Voltage Comparator',
    shortName: 'LM339 Comp',
    domain: 'electrical',
    category: 'Power & ICs',
    ports: [
      { side: 'left', label: 'IN+', offset: 0.3 },
      { side: 'left', label: 'IN-', offset: 0.7 },
      { side: 'top', label: 'VCC' },
      { side: 'bottom', label: 'GND' },
      { side: 'right', label: 'OUT' },
    ],
    defaults: { hysteresis_v: 0.05 },
    defaultSize: [92, 68],
    meta: {
      spec: 'Precision Comparator + Hyst.',
      wiring: 'IN+ / IN- / VCC / GND / OUT',
      sensing: 'Voltage Comparator',
    },
  },
  {
    id: 'inst_amp_ina128',
    name: 'INA128 Instrumentation Amplifier',
    shortName: 'INA128 Amp',
    domain: 'electrical',
    category: 'Power & ICs',
    ports: [
      { side: 'left', label: 'IN+', offset: 0.3 },
      { side: 'left', label: 'IN-', offset: 0.7 },
      { side: 'top', label: 'VCC' },
      { side: 'bottom', label: 'GND', offset: 0.3 },
      { side: 'bottom', label: 'REF', offset: 0.7 },
      { side: 'right', label: 'OUT' },
    ],
    defaults: { rg_ohm: 5000, gain: 11 },
    defaultSize: [104, 72],
    meta: {
      spec: 'G = 1 + 50kΩ/Rg · Low Drift',
      wiring: 'IN+ / IN- / REF / OUT',
      sensing: 'Instrumentation Amp',
    },
  },
  {
    id: 'vcvs_source',
    name: 'VCVS (Voltage-Controlled Voltage Source)',
    shortName: 'VCVS (E)',
    domain: 'electrical',
    category: 'Power & ICs',
    ports: [
      { side: 'left', label: 'C+', offset: 0.3 },
      { side: 'left', label: 'C-', offset: 0.7 },
      { side: 'right', label: 'O+', offset: 0.3 },
      { side: 'right', label: 'O-', offset: 0.7 },
    ],
    defaults: { gain: 2.0 },
    defaultSize: [92, 64],
    meta: {
      spec: 'Vout = A · Vctrl (SPICE E)',
      wiring: 'C+/- -> O+/-',
      sensing: 'Dependent Source',
    },
  },
  {
    id: 'vccs_source',
    name: 'VCCS (Voltage-Controlled Current Source)',
    shortName: 'VCCS (G)',
    domain: 'electrical',
    category: 'Power & ICs',
    ports: [
      { side: 'left', label: 'C+', offset: 0.3 },
      { side: 'left', label: 'C-', offset: 0.7 },
      { side: 'right', label: 'O+', offset: 0.3 },
      { side: 'right', label: 'O-', offset: 0.7 },
    ],
    defaults: { gm: 0.01 },
    defaultSize: [92, 64],
    meta: {
      spec: 'Iout = gm · Vctrl (SPICE G)',
      wiring: 'C+/- -> O+/-',
      sensing: 'Transconductance',
    },
  },
  {
    id: 'ccvs_source',
    name: 'CCVS (Current-Controlled Voltage Source)',
    shortName: 'CCVS (H)',
    domain: 'electrical',
    category: 'Power & ICs',
    ports: [
      { side: 'left', label: 'C+', offset: 0.3 },
      { side: 'left', label: 'C-', offset: 0.7 },
      { side: 'right', label: 'O+', offset: 0.3 },
      { side: 'right', label: 'O-', offset: 0.7 },
    ],
    defaults: { rm: 100 },
    defaultSize: [92, 64],
    meta: {
      spec: 'Vout = Rm · Ictrl (SPICE H)',
      wiring: 'C+/- -> O+/-',
      sensing: 'Transresistance',
    },
  },
  {
    id: 'cccs_source',
    name: 'CCCS (Current-Controlled Current Source)',
    shortName: 'CCCS (F)',
    domain: 'electrical',
    category: 'Power & ICs',
    ports: [
      { side: 'left', label: 'C+', offset: 0.3 },
      { side: 'left', label: 'C-', offset: 0.7 },
      { side: 'right', label: 'O+', offset: 0.3 },
      { side: 'right', label: 'O-', offset: 0.7 },
    ],
    defaults: { gain: 5.0 },
    defaultSize: [92, 64],
    meta: {
      spec: 'Iout = B · Ictrl (SPICE F)',
      wiring: 'C+/- -> O+/-',
      sensing: 'Current Amplifier',
    },
  },
  {
    id: 'crystal_osc',
    name: 'Quartz Crystal Oscillator (XTAL)',
    shortName: 'Crystal Osc',
    domain: 'electrical',
    category: 'Power & ICs',
    ports: [
      { side: 'left', label: '1' },
      { side: 'right', label: 'OUT' },
      { side: 'bottom', label: 'GND' },
    ],
    defaults: { running: true, freq_hz: 1000, voltage: 5 },
    defaultSize: [84, 56],
    meta: {
      spec: 'Precision Quartz Reference',
      wiring: '1 / OUT / GND',
      sensing: 'Clock Reference',
    },
  },

  // ==================== MULTISIM POWER SEMICONDUCTORS & PASSIVES (9) ====================
  {
    id: 'njfet_transistor',
    name: 'N-Channel JFET (2N5457)',
    shortName: 'N-JFET',
    domain: 'electrical',
    category: 'Semiconductors',
    ports: [
      { side: 'top', label: 'D' },
      { side: 'left', label: 'G' },
      { side: 'bottom', label: 'S' },
    ],
    defaults: { idss_ma: 5, vp_v: -2.0, r_ds_on: 120 },
    defaultSize: [72, 64],
    meta: {
      spec: 'Depletion N-JFET · Vp=-2V',
      wiring: 'D / G / S',
      sensing: 'Analog Switch / Amp',
    },
  },
  {
    id: 'igbt_transistor',
    name: 'Power IGBT (IRG4BC)',
    shortName: 'Power IGBT',
    domain: 'electrical',
    category: 'Semiconductors',
    ports: [
      { side: 'top', label: 'C' },
      { side: 'left', label: 'G' },
      { side: 'bottom', label: 'E' },
    ],
    defaults: { v_th: 4.0, vce_sat: 1.7, r_on: 0.15 },
    defaultSize: [72, 64],
    meta: {
      spec: '600V Power IGBT · Vth 4V',
      wiring: 'C / G / E',
      sensing: 'Power Inverter Switch',
    },
  },
  {
    id: 'scr_thyristor',
    name: 'SCR Thyristor (2N5060)',
    shortName: 'SCR Thyristor',
    domain: 'electrical',
    category: 'Semiconductors',
    ports: [
      { side: 'left', label: 'A' },
      { side: 'bottom', label: 'G' },
      { side: 'right', label: 'K' },
    ],
    defaults: { v_gt: 0.8, v_on: 1.0, i_hold_ma: 5 },
    defaultSize: [80, 56],
    meta: {
      spec: 'Latching SCR · Vgt 0.8V',
      wiring: 'Anode / Gate / Cathode',
      sensing: 'Phase Control',
    },
  },
  {
    id: 'triac_switch',
    name: 'TRIAC AC Switch (BT136)',
    shortName: 'TRIAC',
    domain: 'electrical',
    category: 'Semiconductors',
    ports: [
      { side: 'top', label: 'MT2' },
      { side: 'left', label: 'G' },
      { side: 'bottom', label: 'MT1' },
    ],
    defaults: { v_gt: 1.0, r_on: 0.5 },
    defaultSize: [76, 64],
    meta: {
      spec: 'Bidirectional AC TRIAC',
      wiring: 'MT2 / Gate / MT1',
      sensing: 'AC Dimmer / Control',
    },
  },
  {
    id: 'varactor_diode',
    name: 'Varactor / Varicap Diode (BB112)',
    shortName: 'Varactor',
    domain: 'electrical',
    category: 'Semiconductors',
    ports: [
      { side: 'left', label: 'A' },
      { side: 'right', label: 'K' },
    ],
    defaults: { c0_pf: 100, vf: 0.7 },
    defaultSize: [76, 48],
    meta: {
      spec: 'Voltage-Tuned Cap Diode',
      wiring: 'Anode / Cathode',
      sensing: 'RF Tuning',
    },
  },
  {
    id: 'cap_electrolytic',
    name: 'Polarized Electrolytic Capacitor',
    shortName: 'Electrolytic Cap',
    domain: 'electrical',
    category: 'Passives',
    ports: [
      { side: 'top', label: '+' },
      { side: 'bottom', label: '-' },
    ],
    defaults: { capacitance_uf: 470, esr_ohm: 0.2, voltage_rating: 50 },
    defaultSize: [64, 60],
    meta: {
      spec: '470µF · 50V Polarized',
      wiring: '+ / - Polarized',
      sensing: 'Bulk Filter Cap',
    },
  },
  {
    id: 'cap_variable',
    name: 'Variable Trimmer Capacitor',
    shortName: 'Var. Cap',
    domain: 'electrical',
    category: 'Passives',
    ports: [
      { side: 'left', label: '1' },
      { side: 'right', label: '2' },
    ],
    defaults: { capacitance_uf: 100, position_pct: 50 },
    defaultSize: [72, 52],
    meta: {
      spec: 'Tunable Capacitor (0–100%)',
      wiring: '2-Pin Variable',
      sensing: 'LC Filter Tuning',
    },
  },
  {
    id: 'transformer_ct',
    name: 'Center-Tapped Transformer',
    shortName: 'CT Transf.',
    domain: 'electrical',
    category: 'Passives',
    ports: [
      { side: 'left', label: 'P1', offset: 0.25 },
      { side: 'left', label: 'P2', offset: 0.75 },
      { side: 'right', label: 'S1', offset: 0.2 },
      { side: 'right', label: 'CT', offset: 0.5 },
      { side: 'right', label: 'S2', offset: 0.8 },
    ],
    defaults: { turns_ratio: 0.1 },
    defaultSize: [96, 72],
    meta: {
      spec: 'Split-Rail / Full-Wave CT',
      wiring: 'P1,P2 -> S1,CT,S2',
      sensing: 'Power Isolation',
    },
  },
  {
    id: 'dpdt_switch',
    name: 'DPDT Dual Toggle Switch',
    shortName: 'DPDT Switch',
    domain: 'electrical',
    category: 'Switches',
    ports: [
      { side: 'left', label: 'C1', offset: 0.3 },
      { side: 'left', label: 'C2', offset: 0.7 },
      { side: 'right', label: 'NO1', offset: 0.15 },
      { side: 'right', label: 'NC1', offset: 0.38 },
      { side: 'right', label: 'NO2', offset: 0.62 },
      { side: 'right', label: 'NC2', offset: 0.85 },
    ],
    defaults: { actuated: false },
    defaultSize: [92, 76],
    meta: {
      spec: 'Dual-Pole Reversing Switch',
      wiring: 'C1/C2 -> NO/NC',
      sensing: 'H-Bridge / Polarity',
    },
  },

  // ==================== MULTISIM MIXED-SIGNAL & DIGITAL ICs (6) ====================
  {
    id: 'adc_8bit',
    name: '4-Bit Flash ADC (Analog-to-Digital)',
    shortName: 'Flash ADC',
    domain: 'digital',
    category: 'Sequential',
    ports: [
      { side: 'left', label: 'VIN', offset: 0.25 },
      { side: 'left', label: 'VREF', offset: 0.55 },
      { side: 'left', label: 'GND', offset: 0.82 },
      { side: 'right', label: 'D0', offset: 0.2 },
      { side: 'right', label: 'D1', offset: 0.4 },
      { side: 'right', label: 'D2', offset: 0.6 },
      { side: 'right', label: 'D3', offset: 0.8 },
    ],
    defaults: { vref_v: 5.0 },
    defaultSize: [108, 84],
    meta: {
      spec: 'Analog -> 4-Bit Binary',
      wiring: 'VIN/VREF -> D0..D3',
      sensing: 'Mixed-Signal ADC',
    },
  },
  {
    id: 'dac_4bit',
    name: '4-Bit R-2R DAC (Digital-to-Analog)',
    shortName: 'R-2R DAC',
    domain: 'digital',
    category: 'Sequential',
    ports: [
      { side: 'left', label: 'D0', offset: 0.2 },
      { side: 'left', label: 'D1', offset: 0.4 },
      { side: 'left', label: 'D2', offset: 0.6 },
      { side: 'left', label: 'D3', offset: 0.8 },
      { side: 'bottom', label: 'VREF', offset: 0.3 },
      { side: 'bottom', label: 'GND', offset: 0.7 },
      { side: 'right', label: 'VOUT' },
    ],
    defaults: { vref_v: 5.0 },
    defaultSize: [108, 84],
    meta: {
      spec: '4-Bit Binary -> Analog V',
      wiring: 'D0..D3 -> VOUT',
      sensing: 'Mixed-Signal DAC',
    },
  },
  {
    id: 'bcd_7seg_decoder',
    name: 'CD4511 BCD-to-7-Seg Decoder',
    shortName: 'BCD Decoder',
    domain: 'digital',
    category: 'Logic Gates',
    ports: [
      { side: 'left', label: 'A', offset: 0.2 },
      { side: 'left', label: 'B', offset: 0.4 },
      { side: 'left', label: 'C', offset: 0.6 },
      { side: 'left', label: 'D', offset: 0.8 },
      { side: 'bottom', label: 'LT' },
      { side: 'right', label: 'QA', offset: 0.2 },
      { side: 'right', label: 'QB', offset: 0.4 },
      { side: 'right', label: 'QC', offset: 0.6 },
      { side: 'right', label: 'QD', offset: 0.8 },
    ],
    defaults: { voltage: 5 },
    defaultSize: [104, 84],
    meta: {
      spec: 'CD4511 BCD Driver',
      wiring: 'A..D + LT -> QA..QD',
      sensing: 'TTL/CMOS Decoder',
    },
  },
  {
    id: 'adder_4bit',
    name: '74LS283 Binary Full Adder',
    shortName: 'Full Adder',
    domain: 'digital',
    category: 'Logic Gates',
    ports: [
      { side: 'left', label: 'A0', offset: 0.18 },
      { side: 'left', label: 'A1', offset: 0.36 },
      { side: 'left', label: 'B0', offset: 0.56 },
      { side: 'left', label: 'B1', offset: 0.74 },
      { side: 'bottom', label: 'CIN' },
      { side: 'right', label: 'S0', offset: 0.25 },
      { side: 'right', label: 'S1', offset: 0.5 },
      { side: 'right', label: 'COUT', offset: 0.78 },
    ],
    defaults: { voltage: 5 },
    defaultSize: [104, 88],
    meta: {
      spec: '2-Bit Cascadable ALU Adder',
      wiring: 'A,B,CIN -> S0,S1,COUT',
      sensing: 'Digital Arithmetic',
    },
  },
  {
    id: 'demux_1_4',
    name: '74LS139 1-to-4 Demultiplexer',
    shortName: '1:4 DEMUX',
    domain: 'digital',
    category: 'Logic Gates',
    ports: [
      { side: 'left', label: 'IN', offset: 0.5 },
      { side: 'bottom', label: 'S0', offset: 0.33 },
      { side: 'bottom', label: 'S1', offset: 0.67 },
      { side: 'right', label: 'Y0', offset: 0.2 },
      { side: 'right', label: 'Y1', offset: 0.4 },
      { side: 'right', label: 'Y2', offset: 0.6 },
      { side: 'right', label: 'Y3', offset: 0.8 },
    ],
    defaults: { voltage: 5 },
    defaultSize: [96, 84],
    meta: {
      spec: '1-to-4 Line Demux',
      wiring: 'IN + S0/S1 -> Y0..Y3',
      sensing: 'Signal Routing',
    },
  },
  {
    id: 'shift_reg_4bit',
    name: '74HC595 4-Bit Shift Register',
    shortName: 'Shift Reg',
    domain: 'digital',
    category: 'Sequential',
    ports: [
      { side: 'left', label: 'DIN', offset: 0.25 },
      { side: 'left', label: 'CLK', offset: 0.55 },
      { side: 'left', label: 'RST', offset: 0.82 },
      { side: 'right', label: 'Q0', offset: 0.2 },
      { side: 'right', label: 'Q1', offset: 0.4 },
      { side: 'right', label: 'Q2', offset: 0.6 },
      { side: 'right', label: 'Q3', offset: 0.8 },
    ],
    defaults: { voltage: 5 },
    defaultSize: [104, 84],
    meta: {
      spec: 'SIPO 4-Bit Shift Register',
      wiring: 'DIN/CLK/RST -> Q0..Q3',
      sensing: 'Sequential Logic',
    },
  },
  ...EXPANDED_HYDRAULIC_SYMBOLS,
  ...EXPANDED_PNEUMATIC_SYMBOLS,
  ...EXPANDED_MODERN_SMD_SYMBOLS,
];

export const SYMBOL_MAP: Record<string, SymbolDefinition> = Object.fromEntries(
  SYMBOL_LIST.map((s) => [s.id, s])
);

export const SERVO_TYPES = new Set([
  'servo_motor',
  'servo_mg90s',
  'servo_mg996r',
  'servo_ds3218',
  'servo_ds3235',
  'servo_270_arm',
  'servo_360_continuous',
  'servo_linear_act',
  'servo_smart_serial',
  'servo_sub_micro',
]);

export const STEPPER_MOTOR_TYPES = new Set(['stepper_nema17', 'stepper_28byj']);

export const MOTOR_DRIVER_TYPES = new Set(['l298n_driver', 'a4988_driver', 'tb6612_driver']);

export const LINEAR_REGULATOR_TYPES = new Set(['reg_7805', 'reg_ams1117_3v3', 'reg_7812']);

export const EXTRA_3WIRE_SENSOR_TYPES = new Set([
  'dht11_sensor',
  'dht22_sensor',
  'bme280_sensor',
  'ds18b20_sensor',
  'thermocouple_k',
  'pt100_sensor',
  'mq2_gas_sensor',
  'mq135_air_sensor',
  'flame_sensor',
  'soil_moisture_sensor',
  'rain_level_sensor',
  'float_switch_sensor',
  'water_flow_sensor',
  'tof_vl53l0x',
  'radar_mmwave',
  'vibration_sw420',
  'tilt_sensor',
  'sound_mic_sensor',
  'touch_ttp223',
  'color_tcs3200',
  'uv_sensor',
  'slot_opto_sensor',
  'acs712_current',
  'hx711_loadcell',
  'mpu6050_imu',
  'pneu_flow_sensor',
]);

export const EXTRA_DIGITAL_LOGIC_TYPES = new Set([
  'd_flipflop',
  'jk_flipflop',
  'mux_4_1',
  'counter_4bit',
  'and3_gate',
  'or3_gate',
  'xnor_gate',
  'schmitt_trigger',
  'adc_8bit',
  'dac_4bit',
  'bcd_7seg_decoder',
  'adder_4bit',
  'demux_1_4',
  'shift_reg_4bit',
]);

export const MULTISIM_INSTRUMENT_TYPES = new Set([
  'function_generator',
  'oscilloscope_2ch',
  'bode_plotter',
  'logic_analyzer',
  'word_generator',
  'frequency_counter',
  'voltage_probe',
  'current_probe',
]);

export const CONTROLLED_SOURCE_TYPES = new Set([
  'vcvs_source',
  'vccs_source',
  'ccvs_source',
  'cccs_source',
]);

export const OPAMP_TYPES = new Set([
  'opamp_lm358',
  'opamp_741',
  'comparator_lm339',
  'inst_amp_ina128',
]);

export const POWER_SEMI_TYPES = new Set([
  'njfet_transistor',
  'igbt_transistor',
  'scr_thyristor',
  'triac_switch',
  'varactor_diode',
]);

export const DIRECTIONAL_VALVE_TYPES = new Set([
  'valve_2_2',
  'valve_3_2',
  'valve_3_2_unloaded',
  'pneu_roller_valve_3_2',
  'valve_4_2',
  'valve_4_3',
  'hyd_proportional_valve',
  'valve_5_2',
  'valve_5_2_bistable',
  'pneu_5_2_air_pilot',
  'valve_5_3',
]);

export const BISTABLE_VALVE_TYPES = new Set(['valve_5_2_bistable', 'pneu_5_2_air_pilot']);

export const THREE_POS_VALVE_TYPES = new Set(['valve_4_3', 'hyd_proportional_valve', 'valve_5_3']);

export const TIME_DELAY_VALVE_TYPES = new Set([
  'time_delay_valve_nc',
  'time_delay_valve_no',
  'time_delay_valve_off_nc',
  'pneu_timer',
  'hyd_timer',
]);

export const FLUID_COUNTER_TYPES = new Set(['pneu_preset_counter', 'hyd_counter']);

export const PNEUMATIC_LOGIC_VALVE_TYPES = new Set([
  'pneu_preset_counter',
  'hyd_counter',
  'pneu_pulse_generator',
  'pneu_sequence_valve',
]);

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
  if (compType === 'pneu_roller_valve_3_2') return 'roller';
  if (compType === 'pneu_5_2_air_pilot') return 'pilot_fluid';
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
  } else if (type === 'pneu_5_2_air_pilot') {
    rightOp = 'pilot_fluid';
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
  'spdt_switch',
  'dpdt_switch',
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
  ...EXTRA_3WIRE_SENSOR_TYPES,
]);

export const PROTEUS_ELECTRONIC_SENSOR_TYPES = new Set([
  'ir_sensor',
  'ultrasonic_sensor',
  'pir_sensor',
  'ldr_sensor',
  'temp_sensor',
  'hall_sensor',
  ...EXTRA_3WIRE_SENSOR_TYPES,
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
  ...EXTRA_3WIRE_SENSOR_TYPES,
  'rotary_encoder',
  'joystick_2axis',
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
  'pneu_gripper',
  'pneu_rodless_cyl',
]);

export const MOTOR_TYPES = new Set(['motor', 'motor_bi', 'air_motor', 'pneu_rotary_actuator']);

export const GAUGE_TYPES = new Set(['pressure_gauge', 'bourdon_gauge', 'pressure_switch', 'hyd_temp_gauge']);

export const METER_TYPES = new Set([
  'voltmeter',
  'ammeter',
  'multimeter',
  'wattmeter',
  'oscilloscope_2ch',
  'bode_plotter',
  'logic_analyzer',
  'frequency_counter',
  'voltage_probe',
  'current_probe',
]);

export const DIODE_TYPES = new Set([
  'ideal_diode',
  'diode',
  'schottky_diode',
  'zener_diode',
  'varactor_diode',
]);

export const PASSIVE_TYPES = new Set([
  'resistor',
  'potentiometer',
  'thermistor_ntc',
  'photoresistor_ldr',
  'capacitor',
  'cap_electrolytic',
  'cap_variable',
  'inductor',
  'ideal_diode',
  'diode',
  'schottky_diode',
  'zener_diode',
  'varactor_diode',
  'bridge_rectifier',
  'transformer',
  'transformer_ct',
]);
export const INDUCTIVE_COMPONENT_TYPES = new Set(['inductor', 'solenoid', 'relay']);

export const AC_SOURCE_TYPES = new Set([
  'ac_source',
  'three_phase_source',
  'vfd_drive',
  'function_generator',
  'crystal_osc',
]);

export const VOLTAGE_SOURCE_TYPES = new Set(['dc_supply', 'battery', 'ac_source']);

export const AUTOMATION_MODULE_TYPES = new Set([
  'vfd_drive',
  'buck_converter',
  'ssr_module',
  'lighting_controller',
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
  'dip_switch_4',
  'spdt_switch',
  'dpdt_switch',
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
  ...EXTRA_3WIRE_SENSOR_TYPES,
  'rotary_encoder',
  'joystick_2axis',
  'relay_contact_no',
  'relay_contact_nc',
  'lamp',
  'led_indicator',
  'rgb_led',
  'buzzer',
  'speaker_8ohm',
  'microphone_input',
  'speaker_output',
  'solenoid',
  'relay',
  'relay_module',
  'resistor',
  'potentiometer',
  'thermistor_ntc',
  'photoresistor_ldr',
  'capacitor',
  'cap_electrolytic',
  'cap_variable',
  'inductor',
  'ideal_diode',
  'diode',
  'schottky_diode',
  'zener_diode',
  'varactor_diode',
  'bridge_rectifier',
  'transformer',
  'transformer_ct',
  'voltmeter',
  'ammeter',
  'multimeter',
  'wattmeter',
  ...MULTISIM_INSTRUMENT_TYPES,
  'fuse',
  'circuit_breaker',
  'vfd_drive',
  'buck_converter',
  ...LINEAR_REGULATOR_TYPES,
  'ne555_timer',
  ...OPAMP_TYPES,
  ...CONTROLLED_SOURCE_TYPES,
  'crystal_osc',
  'ssr_module',
  'lighting_controller',
  'logic_state',
  'logic_probe',
  'clock_generator',
  'npn_transistor',
  'pnp_transistor',
  'nmos_fet',
  'pmos_fet',
  ...POWER_SEMI_TYPES,
  'optocoupler',
  'dc_motor',
  'bldc_motor',
  'vibration_motor',
  ...SERVO_TYPES,
  ...STEPPER_MOTOR_TYPES,
  ...MOTOR_DRIVER_TYPES,
  'seven_seg',
  'lcd_16x2',
  'oled_ssd1306',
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
  'pnp_transistor',
  'nmos_fet',
  'pmos_fet',
  'optocoupler',
  ...POWER_SEMI_TYPES,
]);

export const MCU_TYPES = new Set([
  'esp32_devkit',
  'esp32_s3',
  'esp32_c3',
  'esp32_c6',
  'esp32_s2',
  'esp32_cam',
  'esp8266_nodemcu',
  'esp8266_d1_mini',
  'stm32_nucleo',
  'stm32_bluepill',
  'stm32_blackpill',
  'stm32_nucleo_g431',
  'stm32_discovery',
  'stm32_nucleo_h7',
  'mcu_arduino',
  'arduino_nano',
  'arduino_mega',
  'arduino_pro_mini',
  'arduino_leonardo',
  'arduino_micro',
  'arduino_uno_r4',
  'arduino_due',
  'arduino_nano_esp32',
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
  ...EXTRA_DIGITAL_LOGIC_TYPES,
  'plc',
  'plc_8i8o',
  'plc_16i16o',
  ...MCU_TYPES,
  ...EXPANDED_SMD_IDS,
]);

export const PNEUMATIC_ONLY_TYPES = new Set([
  'compressor',
  'air_supply',
  'air_service_unit',
  'silencer',
  'pneu_cylinder_single',
  'pneu_cylinder_double',
  'pneu_gripper',
  'pneu_rodless_cyl',
  'air_motor',
  'pneu_rotary_actuator',
  'vacuum_generator',
  'vacuum_cup',
  'valve_3_2_unloaded',
  'pneu_roller_valve_3_2',
  'shuttle_valve',
  'two_pressure_valve',
  'quick_exhaust',
  'time_delay_valve_nc',
  'time_delay_valve_no',
  'time_delay_valve_off_nc',
  'pneu_timer',
  'pneu_preset_counter',
  'pneu_pulse_generator',
  'pneu_sequence_valve',
  'valve_5_2_bistable',
  'pneu_5_2_air_pilot',
  'pneu_air_reservoir',
  'pneu_pressure_regulator',
  'pneu_manifold',
  'pneu_indicator',
  ...EXPANDED_PNEUMATIC_IDS,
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
  'hyd_bladder_accum',
  'heat_exchanger',
  'relief_valve',
  'hyd_proportional_valve',
  'hyd_counterbalance_valve',
  'hyd_temp_gauge',
  'hyd_timer',
  'hyd_counter',
  ...EXPANDED_HYDRAULIC_IDS,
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
    PNEUMATIC_LOGIC_VALVE_TYPES.has(type) ||
    INTERACTIVE_SWITCH_TYPES.has(type) ||
    INDUSTRIAL_SENSOR_TYPES.has(type) ||
    type === 'ssr_module' ||
    type === 'lighting_controller' ||
    type === 'circuit_breaker' ||
    type === 'ac_source' ||
    type === 'three_phase_source' ||
    type === 'current_source' ||
    type === 'function_generator' ||
    type === 'word_generator' ||
    type === 'crystal_osc' ||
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
  if (comp.type === 'vfd_drive') {
    const aliasMap: Record<string, string> = {
      '+Vdc': 'L1',
      '-Vdc': 'N',
      'DC+': 'L1',
      'DC-': 'N',
      EN: 'IN',
    };
    const mapped = aliasMap[portRef];
    if (mapped) {
      const hit = ports.find((p) => p.label === mapped);
      if (hit) return hit;
    }
  } else if (comp.type === 'capacitor') {
    const aliasMap: Record<string, string> = { '1': '+', '2': '-' };
    const mapped = aliasMap[portRef];
    if (mapped) {
      const hit = ports.find((p) => p.label === mapped);
      if (hit) return hit;
    }
  }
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
