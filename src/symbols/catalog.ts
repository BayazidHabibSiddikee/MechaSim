import { CircuitComponent, DomainMode, Point, PortDef, PortSide, WorldPort } from '../types/circuit';
import { DEFAULT_PLC_PROGRAM, PLC_INPUT_PORTS, PLC_OUTPUT_PORTS } from '../engine/plcEngine';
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
    defaults: { running: true, pressure_max: 150, flow_rate: 30, rpm: 1500 },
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
    defaults: { running: true, pressure_max: 200, flow_rate: 20, rpm: 1500 },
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
    defaults: { running: true, pressure_max: 175, flow_rate: 15, rpm: 1500 },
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
    defaults: { running: true, pressure_max: 350, flow_rate: 40, rpm: 1500 },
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
    defaults: { running: true, pressure_max: 250, flow_rate: 60, rpm: 1500 },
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
    defaults: { running: true, pressure_max: 160, flow_rate: 25, rpm: 1500 },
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
    defaults: { bore: 50, stroke: 200, rod_diameter: 20, mass: 4, load_force: 0, friction: 40 },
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
    defaults: { bore: 50, stroke: 200, rod_diameter: 20, mass: 3, spring_k: 45, load_force: 0, friction: 35 },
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
    defaults: { bore: 63, stroke: 250, rod_diameter: 25, mass: 5, load_force: 0, friction: 45 },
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
    defaults: { bore: 80, stroke: 400, stages: 3, mass: 8, load_force: 0, friction: 60 },
    defaultSize: [120, 60],
  },
  {
    id: 'plunger_cylinder',
    name: 'Plunger Cylinder',
    shortName: 'Plunger Cyl.',
    domain: 'hydraulic',
    category: 'Actuators',
    ports: [{ side: 'bottom', label: 'A' }],
    defaults: { bore: 50, stroke: 200, mass: 5, spring_k: 35, load_force: 0, friction: 35 },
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
    defaults: { displacement: 25, rpm_max: 3000 },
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
    defaults: { displacement: 25, rpm_max: 3000 },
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
    defaults: { running: true, pressure_max: 6, flow_rate: 500 },
  },
  {
    id: 'air_supply',
    name: 'Compressed Air Supply',
    shortName: 'Air Supply',
    domain: 'pneumatic',
    category: 'Sources',
    ports: [{ side: 'top', label: 'P' }],
    defaults: { running: true, pressure: 6, flow_rate: 800 },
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
    defaults: { bore: 40, stroke: 150, mass: 1.2, spring_k: 12, load_force: 0, friction: 12 },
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
    defaults: { bore: 40, stroke: 150, rod_diameter: 16, mass: 1.5, load_force: 0, friction: 15 },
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
    defaults: { displacement: 30, rpm_max: 6000 },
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

  // ==================== ELECTRICAL ====================
  {
    id: 'dc_supply',
    name: '24V DC Power Supply',
    shortName: '24V DC',
    domain: 'electrical',
    category: 'Power',
    ports: [
      { side: 'top', label: '+' },
      { side: 'bottom', label: '-' },
    ],
    defaults: { voltage: 24, running: true },
    defaultSize: [68, 60],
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
    defaults: { voltage: 12, running: true },
    defaultSize: [68, 60],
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
    defaults: { voltage: 24, running: true },
    defaultSize: [280, 32],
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
    },
    defaultSize: [96, 60],
    meta: { spec: 'Class 2 Red · 2000mm', wiring: '3-Wire 12–30 VDC', sensing: 'Precision Setpoint' },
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
    defaults: { color: '#f59e0b', resistance: 48 },
    defaultSize: [64, 56],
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
    defaults: { tag: 'Y1', resistance: 24 },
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
    defaults: { tag: 'K1', resistance: 120 },
    defaultSize: [76, 52],
  },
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
]);

export const SENSOR_TYPES = new Set([
  'limit_switch_no',
  'limit_switch_nc',
  'inductive_sensor',
  'capacitive_sensor',
  'optical_sensor',
  'laser_sensor',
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

export const ELECTRICAL_TYPES = new Set([
  'dc_supply',
  'battery',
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
  'relay_contact_no',
  'relay_contact_nc',
  'lamp',
  'solenoid',
  'relay',
  'fuse',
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
]);

export function isActuatable(type: string): boolean {
  return (
    DIRECTIONAL_VALVE_TYPES.has(type) ||
    INTERACTIVE_SWITCH_TYPES.has(type) ||
    INDUSTRIAL_SENSOR_TYPES.has(type)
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
