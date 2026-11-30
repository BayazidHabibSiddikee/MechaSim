import {
  CircuitComponent,
  CircuitConnection,
  CircuitData,
  DomainMode,
  SimMode,
} from '../types/circuit';
import { findPortOnComponent, routeOrthogonalWire } from '../symbols/catalog';
import { DEFAULT_PLC_PROGRAM } from '../engine/plcEngine';

export interface CircuitPreset {
  id: string;
  title: string;
  subtitle: string;
  mode: SimMode;
  recommendedDomain?: DomainMode;
  data: CircuitData;
}

function buildWiredCircuit(
  name: string,
  mode: SimMode,
  components: CircuitComponent[],
  links: Array<[string, string, string, string]>
): CircuitData {
  const compMap = new Map(components.map((c) => [c.id, c]));
  const connections: CircuitConnection[] = [];

  links.forEach(([fromId, fromPort, toId, toPort], idx) => {
    const fc = compMap.get(fromId);
    const tc = compMap.get(toId);
    if (!fc || !tc) return;
    const fp = findPortOnComponent(fc, fromPort);
    const tp = findPortOnComponent(tc, toPort);
    if (!fp || !tp) return;
    connections.push({
      id: `conn_${idx + 1}`,
      from_component: fromId,
      from_port: fp.label,
      to_component: toId,
      to_port: tp.label,
      points: routeOrthogonalWire(fp.pos, tp.pos, fp.side, tp.side, components, 20),
    });
  });

  return { name, mode, components, connections };
}

export const CIRCUIT_PRESETS: CircuitPreset[] = [
  {
    id: 'hydraulic_double_acting',
    title: 'Double-Acting Hydraulic Cylinder',
    subtitle: 'Gear Pump + 4/2 Valve + Pressure Gauge + Tank',
    mode: 'hydraulic',
    recommendedDomain: 'hydraulic',
    data: buildWiredCircuit(
      'Double-Acting Hydraulic Cylinder',
      'hydraulic',
      [
        {
          id: 'cyl1',
          type: 'cylinder_double',
          name: 'Double-Acting Cylinder 1',
          x: 360,
          y: 120,
          width: 140,
          height: 64,
          rotation: 0,
          properties: { bore: 50, stroke: 200, rod_diameter: 20, mass: 4 },
        },
        {
          id: 'val1',
          type: 'valve_4_2',
          name: '4/2 Way Valve 1',
          x: 376,
          y: 260,
          width: 108,
          height: 56,
          rotation: 0,
          properties: { actuated: false, valve_pos: 0, actuation: 'solenoid' },
        },
        {
          id: 'pump1',
          type: 'gear_pump',
          name: 'Gear Pump 1',
          x: 340,
          y: 400,
          width: 72,
          height: 64,
          rotation: 0,
          properties: { running: true, pressure_max: 150, flow_rate: 30, rpm: 1500 },
        },
        {
          id: 'tank1',
          type: 'tank',
          name: 'Tank 1',
          x: 460,
          y: 412,
          width: 72,
          height: 52,
          rotation: 0,
          properties: { volume: 50 },
        },
        {
          id: 'gauge1',
          type: 'pressure_gauge',
          name: 'Pressure Gauge 1',
          x: 200,
          y: 256,
          width: 64,
          height: 64,
          rotation: 0,
          properties: { range_max: 250 },
        },
      ],
      [
        ['pump1', 'P', 'val1', 'P'],
        ['pump1', 'P', 'gauge1', 'P'],
        ['val1', 'A', 'cyl1', 'A'],
        ['val1', 'B', 'cyl1', 'B'],
        ['val1', 'T', 'tank1', 'T'],
      ]
    ),
  },
  {
    id: 'pneumatic_single_acting',
    title: 'Pneumatic Cylinder with Throttle',
    subtitle: 'Air Supply + 3/2 Valve + Speed Throttle + Single Cylinder',
    mode: 'pneumatic',
    data: buildWiredCircuit(
      'Pneumatic Cylinder with Throttle',
      'pneumatic',
      [
        {
          id: 'pcyl1',
          type: 'pneu_cylinder_single',
          name: 'Pneumatic Cylinder 1',
          x: 380,
          y: 120,
          width: 132,
          height: 60,
          rotation: 0,
          properties: { bore: 40, stroke: 150, mass: 1.2, spring_k: 12 },
        },
        {
          id: 'thr1',
          type: 'throttle',
          name: 'Throttle Valve 1',
          x: 260,
          y: 220,
          width: 76,
          height: 48,
          rotation: 0,
          properties: { opening: 65, flow_max: 30 },
        },
        {
          id: 'pval1',
          type: 'valve_3_2_unloaded',
          name: '3/2 Pushbutton Valve',
          x: 240,
          y: 320,
          width: 100,
          height: 56,
          rotation: 0,
          properties: { actuated: false, valve_pos: 0 },
        },
        {
          id: 'air1',
          type: 'air_supply',
          name: 'Air Supply (6 bar)',
          x: 220,
          y: 440,
          width: 64,
          height: 56,
          rotation: 0,
          properties: { running: true, pressure: 6, flow_rate: 800 },
        },
        {
          id: 'sil1',
          type: 'silencer',
          name: 'Exhaust Silencer',
          x: 320,
          y: 444,
          width: 56,
          height: 48,
          rotation: 0,
          properties: {},
        },
        {
          id: 'pg1',
          type: 'pressure_gauge',
          name: 'Line Gauge',
          x: 420,
          y: 280,
          width: 64,
          height: 64,
          rotation: 0,
          properties: { range_max: 12 },
        },
      ],
      [
        ['air1', 'P', 'pval1', 'P'],
        ['pval1', 'T', 'sil1', 'T'],
        ['pval1', 'A', 'thr1', 'A'],
        ['thr1', 'B', 'pcyl1', 'A'],
        ['thr1', 'B', 'pg1', 'P'],
      ]
    ),
  },
  {
    id: 'relief_check_protection',
    title: 'Relief Valve & Motor Drive',
    subtitle: 'Pump + Relief Valve (100 bar) + 4/3 Center-Closed + Motor',
    mode: 'hydraulic',
    data: buildWiredCircuit(
      'Relief Valve & Motor Drive',
      'hydraulic',
      [
        {
          id: 'mot1',
          type: 'motor',
          name: 'Hydraulic Motor 1',
          x: 400,
          y: 120,
          width: 76,
          height: 68,
          rotation: 0,
          properties: { displacement: 25, rpm_max: 2500 },
        },
        {
          id: 'val43',
          type: 'valve_4_3',
          name: '4/3 Center-Closed Valve',
          x: 376,
          y: 260,
          width: 124,
          height: 56,
          rotation: 0,
          properties: { actuated: false, valve_pos: 0 },
        },
        {
          id: 'rv1',
          type: 'relief_valve',
          name: 'Relief Valve (100 bar)',
          x: 200,
          y: 260,
          width: 80,
          height: 60,
          rotation: 0,
          properties: { set_pressure: 100, flow_max: 50 },
        },
        {
          id: 'gp1',
          type: 'gear_pump',
          name: 'High-Pressure Pump',
          x: 340,
          y: 400,
          width: 72,
          height: 64,
          rotation: 0,
          properties: { running: true, pressure_max: 180, flow_rate: 40 },
        },
        {
          id: 'tk1',
          type: 'tank',
          name: 'Main Tank',
          x: 472,
          y: 412,
          width: 72,
          height: 52,
          rotation: 0,
          properties: { volume: 60 },
        },
        {
          id: 'tk2',
          type: 'tank',
          name: 'Relief Return',
          x: 204,
          y: 412,
          width: 72,
          height: 52,
          rotation: 0,
          properties: { volume: 60 },
        },
        {
          id: 'g2',
          type: 'pressure_gauge',
          name: 'System Gauge',
          x: 560,
          y: 256,
          width: 64,
          height: 64,
          rotation: 0,
          properties: { range_max: 250 },
        },
      ],
      [
        ['gp1', 'P', 'val43', 'P'],
        ['gp1', 'P', 'rv1', 'P'],
        ['gp1', 'P', 'g2', 'P'],
        ['rv1', 'T', 'tk2', 'T'],
        ['val43', 'A', 'mot1', 'P'],
        ['val43', 'B', 'mot1', 'T'],
        ['val43', 'T', 'tk1', 'T'],
      ]
    ),
  },
  {
    id: 'digital_electrical_logic',
    title: '24V Interlock & AND Logic',
    subtitle: '+24V / 0V IEC Power Rails + Dual Switches + AND Gate + Lamp',
    mode: 'hydraulic',
    recommendedDomain: 'electrical',
    data: buildWiredCircuit(
      '24V Interlock & AND Logic',
      'hydraulic',
      [
        {
          id: 'rail_pos',
          type: 'rail_24v',
          name: '+24V Bus Rail',
          x: 160,
          y: 80,
          width: 480,
          height: 32,
          rotation: 0,
          properties: { voltage: 24, running: true },
        },
        {
          id: 'sw1',
          type: 'switch_toggle',
          name: 'Enable Switch S1',
          x: 180,
          y: 160,
          width: 80,
          height: 48,
          rotation: 0,
          properties: { actuated: true },
        },
        {
          id: 'sw2',
          type: 'switch_toggle',
          name: 'Guard Switch S2',
          x: 180,
          y: 260,
          width: 80,
          height: 48,
          rotation: 0,
          properties: { actuated: false },
        },
        {
          id: 'and1',
          type: 'and_gate',
          name: 'Safety AND Gate',
          x: 360,
          y: 204,
          width: 84,
          height: 56,
          rotation: 0,
          properties: {},
        },
        {
          id: 'lamp1',
          type: 'lamp',
          name: 'Run Indicator Lamp',
          x: 520,
          y: 204,
          width: 64,
          height: 56,
          rotation: 0,
          properties: {},
        },
        {
          id: 'rail_neg',
          type: 'rail_0v',
          name: '0V Return Rail',
          x: 160,
          y: 360,
          width: 480,
          height: 32,
          rotation: 0,
          properties: {},
        },
      ],
      [
        ['rail_pos', 'T1', 'sw1', '1'],
        ['rail_pos', 'T2', 'sw2', '1'],
        ['sw1', '2', 'and1', 'A'],
        ['sw2', '2', 'and1', 'B'],
        ['and1', 'Y', 'lamp1', 'A'],
        ['lamp1', 'K', 'rail_neg', 'T4'],
      ]
    ),
  },
  {
    id: 'electro_hydraulic_solenoid',
    title: 'Electro-Hydraulic Solenoid Control',
    subtitle: '24V Relay K1 + Solenoid Y1 -> 4/2 Valve + Accumulator + Cylinder',
    mode: 'hydraulic',
    recommendedDomain: 'all',
    data: buildWiredCircuit(
      'Electro-Hydraulic Solenoid Control',
      'hydraulic',
      [
        // Left side: 24V DC Electro-Control Ladder (K1 Relay -> K1 NO -> Solenoid Y1)
        {
          id: 'eh_dc',
          type: 'dc_supply',
          name: '24V Control Supply',
          x: 60,
          y: 220,
          width: 68,
          height: 60,
          rotation: 0,
          properties: { voltage: 24, running: true },
        },
        {
          id: 'eh_sw',
          type: 'switch_toggle',
          name: 'Cycle Switch S1',
          x: 180,
          y: 160,
          width: 80,
          height: 48,
          rotation: 0,
          properties: { actuated: false },
        },
        {
          id: 'eh_k1',
          type: 'relay',
          name: 'Control Relay K1',
          x: 310,
          y: 156,
          width: 72,
          height: 56,
          rotation: 0,
          properties: { tag: 'K1', resistance: 120 },
        },
        {
          id: 'eh_k1_no',
          type: 'relay_contact_no',
          name: 'Relay Contact K1 (NO)',
          x: 180,
          y: 280,
          width: 80,
          height: 48,
          rotation: 0,
          properties: { tag: 'K1' },
        },
        {
          id: 'eh_y1',
          type: 'solenoid',
          name: 'Valve Solenoid Y1',
          x: 310,
          y: 278,
          width: 72,
          height: 52,
          rotation: 0,
          properties: { tag: 'Y1', resistance: 24 },
        },
        {
          id: 'eh_gnd',
          type: 'ground',
          name: '0V Control GND',
          x: 200,
          y: 380,
          width: 56,
          height: 48,
          rotation: 0,
          properties: {},
        },
        // Right side: Hydraulic Power Circuit controlled by Solenoid Y1
        {
          id: 'eh_cyl',
          type: 'cylinder_double',
          name: 'Actuator Cylinder',
          x: 560,
          y: 100,
          width: 140,
          height: 64,
          rotation: 0,
          properties: { bore: 50, stroke: 200, rod_diameter: 20, mass: 5 },
        },
        {
          id: 'eh_val',
          type: 'valve_4_2',
          name: '4/2 Solenoid Valve (Y1)',
          x: 576,
          y: 240,
          width: 108,
          height: 56,
          rotation: 0,
          properties: { actuated: false, valve_pos: 0, solenoid_a: 'Y1' },
        },
        {
          id: 'eh_acc',
          type: 'accumulator',
          name: 'N₂ Accumulator (1L)',
          x: 740,
          y: 230,
          width: 56,
          height: 76,
          rotation: 0,
          properties: { volume: 1.0, pre_charge: 60 },
        },
        {
          id: 'eh_rv',
          type: 'relief_valve',
          name: 'Relief Valve (120 bar)',
          x: 450,
          y: 330,
          width: 80,
          height: 60,
          rotation: 0,
          properties: { set_pressure: 120, flow_max: 50 },
        },
        {
          id: 'eh_pump',
          type: 'gear_pump',
          name: 'Hydraulic Pump',
          x: 560,
          y: 380,
          width: 72,
          height: 64,
          rotation: 0,
          properties: { running: true, pressure_max: 150, flow_rate: 30 },
        },
        {
          id: 'eh_tank',
          type: 'tank',
          name: 'Hydraulic Tank',
          x: 680,
          y: 392,
          width: 72,
          height: 52,
          rotation: 0,
          properties: { volume: 50 },
        },
      ],
      [
        // Electrical closed loops
        ['eh_dc', '+', 'eh_sw', '1'],
        ['eh_sw', '2', 'eh_k1', 'A1'],
        ['eh_k1', 'A2', 'eh_gnd', 'G'],
        ['eh_dc', '+', 'eh_k1_no', '1'],
        ['eh_k1_no', '2', 'eh_y1', 'A'],
        ['eh_y1', 'K', 'eh_gnd', 'G'],
        ['eh_dc', '-', 'eh_gnd', 'G'],
        // Hydraulic power circuit
        ['eh_pump', 'P', 'eh_val', 'P'],
        ['eh_pump', 'P', 'eh_acc', 'P'],
        ['eh_pump', 'P', 'eh_rv', 'P'],
        ['eh_rv', 'T', 'eh_tank', 'T'],
        ['eh_val', 'A', 'eh_cyl', 'A'],
        ['eh_val', 'B', 'eh_cyl', 'B'],
        ['eh_val', 'T', 'eh_tank', 'T'],
        ['eh_pump', 'T', 'eh_tank', 'T'],
      ]
    ),
  },
  {
    id: 'plc_electro_pneumatic_cycle',
    title: 'PLC Electro-Pneumatic Auto Cycle (A+ A-)',
    subtitle: '24V/0V Rails + PLC 8I/8O + Reed a0/a1 + 5/2 Bistable Valve + Cylinder 1A1',
    mode: 'pneumatic',
    recommendedDomain: 'all',
    data: buildWiredCircuit(
      'PLC Electro-Pneumatic Auto Cycle (A+ A-)',
      'pneumatic',
      [
        // Top +24V IEC Bus Rail
        {
          id: 'plc_24v',
          type: 'rail_24v',
          name: '+24V Power Rail',
          x: 60,
          y: 40,
          width: 440,
          height: 32,
          rotation: 0,
          properties: { voltage: 24, running: true },
        },
        // Input sensors & pushbuttons row
        {
          id: 'plc_start',
          type: 'switch_toggle',
          name: 'Start Cycle S1',
          x: 60,
          y: 120,
          width: 80,
          height: 48,
          rotation: 0,
          properties: { actuated: false },
        },
        {
          id: 'plc_estop',
          type: 'estop_nc',
          name: 'E-Stop S0 (NC)',
          x: 180,
          y: 120,
          width: 80,
          height: 48,
          rotation: 0,
          properties: { actuated: false },
        },
        {
          id: 'plc_a0',
          type: 'limit_switch_no',
          name: 'Reed Switch a0',
          x: 300,
          y: 120,
          width: 80,
          height: 48,
          rotation: 0,
          properties: { tag: 'a0', cylinder_tag: '1A1', trigger_pos: 0.04, tolerance: 0.08 },
        },
        {
          id: 'plc_a1',
          type: 'limit_switch_no',
          name: 'Reed Switch a1',
          x: 420,
          y: 120,
          width: 80,
          height: 48,
          rotation: 0,
          properties: { tag: 'a1', cylinder_tag: '1A1', trigger_pos: 0.96, tolerance: 0.08 },
        },
        // Compact Industrial PLC 8I/8O
        {
          id: 'plc_cpu',
          type: 'plc_8i8o',
          name: 'Compact PLC (8I/8O)',
          x: 140,
          y: 240,
          width: 280,
          height: 100,
          rotation: 0,
          properties: { program: DEFAULT_PLC_PROGRAM, auto_power: true },
        },
        // Output coils & indicator lamp row
        {
          id: 'plc_y1',
          type: 'solenoid',
          name: 'Solenoid Y1 (A+)',
          x: 80,
          y: 400,
          width: 76,
          height: 52,
          rotation: 0,
          properties: { tag: 'Y1', resistance: 24 },
        },
        {
          id: 'plc_y2',
          type: 'solenoid',
          name: 'Solenoid Y2 (A-)',
          x: 220,
          y: 400,
          width: 76,
          height: 52,
          rotation: 0,
          properties: { tag: 'Y2', resistance: 24 },
        },
        {
          id: 'plc_lamp',
          type: 'lamp',
          name: 'Auto Run Lamp',
          x: 360,
          y: 398,
          width: 64,
          height: 56,
          rotation: 0,
          properties: { resistance: 48 },
        },
        // Bottom 0V Return Bus Rail
        {
          id: 'plc_0v',
          type: 'rail_0v',
          name: '0V Return Rail',
          x: 60,
          y: 500,
          width: 440,
          height: 32,
          rotation: 0,
          properties: {},
        },
        // Right side: Pneumatic Power Circuit (Coupled via Tags Y1, Y2, 1A1)
        {
          id: 'plc_cyl',
          type: 'pneu_cylinder_double',
          name: 'Cylinder 1A1',
          x: 640,
          y: 100,
          width: 140,
          height: 60,
          rotation: 0,
          properties: {
            tag: '1A1',
            bore: 40,
            stroke: 150,
            rod_diameter: 16,
            mass: 1.5,
            friction: 12,
          },
        },
        {
          id: 'plc_v52',
          type: 'valve_5_2_bistable',
          name: '5/2 Bistable Valve (Y1/Y2)',
          x: 640,
          y: 260,
          width: 120,
          height: 56,
          rotation: 0,
          properties: {
            actuated: false,
            valve_pos: 0,
            actuation: 'double_solenoid',
            solenoid_a: 'Y1',
            solenoid_b: 'Y2',
          },
        },
        {
          id: 'plc_air',
          type: 'air_supply',
          name: 'Air Supply (6 bar)',
          x: 668,
          y: 420,
          width: 64,
          height: 56,
          rotation: 0,
          properties: { running: true, pressure: 6, flow_rate: 800 },
        },
        {
          id: 'plc_sil1',
          type: 'silencer',
          name: 'Exhaust R',
          x: 560,
          y: 424,
          width: 56,
          height: 48,
          rotation: 0,
          properties: {},
        },
        {
          id: 'plc_sil2',
          type: 'silencer',
          name: 'Exhaust S',
          x: 780,
          y: 424,
          width: 56,
          height: 48,
          rotation: 0,
          properties: {},
        },
        {
          id: 'plc_gauge',
          type: 'pressure_gauge',
          name: 'Supply Gauge',
          x: 820,
          y: 256,
          width: 64,
          height: 64,
          rotation: 0,
          properties: { range_max: 12 },
        },
      ],
      [
        // PLC Power + Inputs
        ['plc_24v', 'T1', 'plc_cpu', '24V'],
        ['plc_cpu', '0V', 'plc_0v', 'T1'],
        ['plc_24v', 'T1', 'plc_start', '1'],
        ['plc_start', '2', 'plc_cpu', 'I0.0'],
        ['plc_24v', 'T2', 'plc_estop', '1'],
        ['plc_estop', '2', 'plc_cpu', 'I0.1'],
        ['plc_24v', 'T3', 'plc_a0', '1'],
        ['plc_a0', '2', 'plc_cpu', 'I0.2'],
        ['plc_24v', 'T4', 'plc_a1', '1'],
        ['plc_a1', '2', 'plc_cpu', 'I0.3'],
        // PLC Outputs -> Solenoids & Lamp -> 0V Rail
        ['plc_cpu', 'Q0.0', 'plc_y1', 'A'],
        ['plc_y1', 'K', 'plc_0v', 'T1'],
        ['plc_cpu', 'Q0.1', 'plc_y2', 'A'],
        ['plc_y2', 'K', 'plc_0v', 'T2'],
        ['plc_cpu', 'Q0.2', 'plc_lamp', 'A'],
        ['plc_lamp', 'K', 'plc_0v', 'T3'],
        // Pneumatic Power Stage
        ['plc_air', 'P', 'plc_v52', 'P'],
        ['plc_air', 'P', 'plc_gauge', 'P'],
        ['plc_v52', 'R', 'plc_sil1', 'T'],
        ['plc_v52', 'S', 'plc_sil2', 'T'],
        ['plc_v52', 'A', 'plc_cyl', 'A'],
        ['plc_v52', 'B', 'plc_cyl', 'B'],
      ]
    ),
  },
  {
    id: 'esp32_relay_hydraulic',
    title: 'ESP32 + Relay Hydraulic Control',
    subtitle: 'ESP32 DevKit + 2-Ch Opto-Relay -> 24V Hydraulic Solenoid & Lamp',
    mode: 'hydraulic',
    recommendedDomain: 'digital',
    data: buildWiredCircuit(
      'ESP32 + Relay Hydraulic Control',
      'hydraulic',
      [
        {
          id: 'mcu_24v',
          type: 'dc_supply',
          name: '24V Power Supply',
          x: 60,
          y: 60,
          width: 72,
          height: 68,
          rotation: 0,
          properties: { running: true, voltage: 24 },
        },
        {
          id: 'mcu_sw1',
          type: 'switch_toggle',
          name: 'Extend Switch (GPIO4)',
          x: 180,
          y: 60,
          width: 76,
          height: 44,
          rotation: 0,
          properties: { actuated: false },
        },
        {
          id: 'mcu_sw2',
          type: 'switch_push',
          name: 'Lamp Test (GPIO5)',
          x: 300,
          y: 60,
          width: 76,
          height: 44,
          rotation: 0,
          properties: { actuated: false },
        },
        {
          id: 'mcu_esp32',
          type: 'esp32_devkit',
          name: 'ESP32 Controller',
          x: 160,
          y: 160,
          width: 200,
          height: 120,
          rotation: 0,
          properties: { mode: 'follow', auto_power: true },
        },
        {
          id: 'mcu_rmod',
          type: 'relay_module',
          name: '2-Ch Opto-Relay',
          x: 180,
          y: 340,
          width: 144,
          height: 108,
          rotation: 0,
          properties: { trigger_level: 'HIGH', resistance: 240, auto_power: true },
        },
        {
          id: 'mcu_sol1',
          type: 'solenoid',
          name: 'Valve Coil Y1',
          x: 400,
          y: 320,
          width: 76,
          height: 52,
          rotation: 0,
          properties: { tag: 'Y1', resistance: 24 },
        },
        {
          id: 'mcu_lamp',
          type: 'lamp',
          name: 'Run Indicator',
          x: 400,
          y: 400,
          width: 64,
          height: 56,
          rotation: 0,
          properties: { color: '#22c55e', resistance: 48 },
        },
        {
          id: 'mcu_gnd',
          type: 'ground',
          name: '0V Reference',
          x: 520,
          y: 440,
          width: 48,
          height: 48,
          rotation: 0,
          properties: {},
        },
        {
          id: 'mcu_cyl',
          type: 'cylinder_double',
          name: 'Hydraulic Cylinder 1A1',
          x: 620,
          y: 100,
          width: 140,
          height: 64,
          rotation: 0,
          properties: { tag: '1A1', bore: 50, stroke: 200, rod_diameter: 20, mass: 4 },
        },
        {
          id: 'mcu_val',
          type: 'valve_4_2',
          name: '4/2 Solenoid Valve (Y1)',
          x: 636,
          y: 240,
          width: 108,
          height: 56,
          rotation: 0,
          properties: { actuated: false, valve_pos: 0, actuation: 'solenoid', solenoid_a: 'Y1' },
        },
        {
          id: 'mcu_pump',
          type: 'gear_pump',
          name: 'Hydraulic Pump',
          x: 600,
          y: 380,
          width: 72,
          height: 64,
          rotation: 0,
          properties: { running: true, pressure_max: 150, flow_rate: 30, rpm: 1500 },
        },
        {
          id: 'mcu_tank',
          type: 'tank',
          name: 'Reservoir',
          x: 720,
          y: 392,
          width: 72,
          height: 52,
          rotation: 0,
          properties: { volume: 50 },
        },
      ],
      [
        // ESP32 3V3 Rail -> Switches -> GPIO Inputs
        ['mcu_esp32', '3V3', 'mcu_sw1', '1'],
        ['mcu_sw1', '2', 'mcu_esp32', 'GPIO4'],
        ['mcu_esp32', '3V3', 'mcu_sw2', '1'],
        ['mcu_sw2', '2', 'mcu_esp32', 'GPIO5'],
        // ESP32 5V & GND & GPIO12/18 -> 2-Ch Opto-Relay Driver
        ['mcu_esp32', '5V', 'mcu_rmod', 'VCC'],
        ['mcu_esp32', 'GND', 'mcu_rmod', 'GND'],
        ['mcu_esp32', 'GPIO12', 'mcu_rmod', 'IN1'],
        ['mcu_esp32', 'GPIO18', 'mcu_rmod', 'IN2'],
        // 24V Power Stage through Opto-Relay NO1/NO2 Contacts -> Solenoid Y1 & Lamp
        ['mcu_24v', '+', 'mcu_rmod', 'COM1'],
        ['mcu_rmod', 'NO1', 'mcu_sol1', 'A'],
        ['mcu_sol1', 'K', 'mcu_gnd', 'G'],
        ['mcu_24v', '+', 'mcu_rmod', 'COM2'],
        ['mcu_rmod', 'NO2', 'mcu_lamp', 'A'],
        ['mcu_lamp', 'K', 'mcu_gnd', 'G'],
        ['mcu_24v', '-', 'mcu_gnd', 'G'],
        // Hydraulic Stage
        ['mcu_pump', 'P', 'mcu_val', 'P'],
        ['mcu_val', 'A', 'mcu_cyl', 'A'],
        ['mcu_val', 'B', 'mcu_cyl', 'B'],
        ['mcu_val', 'T', 'mcu_tank', 'T'],
      ]
    ),
  },
  {
    id: 'ac_rectifier_scope_lab',
    title: 'AC Rectifier, Filter & Scope Lab',
    subtitle: '24V 50Hz AC -> MCB -> Bridge Rectifier -> Capacitor Filter + Meters & Load',
    mode: 'electrical',
    recommendedDomain: 'electrical',
    data: buildWiredCircuit(
      'AC Rectifier, Filter & Scope Lab',
      'electrical',
      [
        {
          id: 'ac_src',
          type: 'ac_source',
          name: '24V 50Hz AC Supply',
          x: 80,
          y: 180,
          width: 76,
          height: 64,
          rotation: 0,
          properties: { voltage: 24, freq_hz: 50, waveform: 'sine', running: true, efficiency: 94 },
        },
        {
          id: 'mcb_1',
          type: 'circuit_breaker',
          name: 'MCB 6A Breaker',
          x: 200,
          y: 140,
          width: 84,
          height: 52,
          rotation: 0,
          properties: { rating_a: 6, actuated: true, efficiency: 99 },
        },
        {
          id: 'bridge_1',
          type: 'bridge_rectifier',
          name: 'Graetz Bridge Rectifier',
          x: 340,
          y: 174,
          width: 104,
          height: 76,
          rotation: 0,
          properties: { vf: 1.4, efficiency: 94 },
        },
        {
          id: 'cap_1',
          type: 'capacitor',
          name: 'Filter Cap 1000µF',
          x: 500,
          y: 112,
          width: 80,
          height: 52,
          rotation: 0,
          properties: { capacitance_uf: 1000, rated_v: 50, esr_ohm: 0.2, efficiency: 98 },
        },
        {
          id: 'watt_1',
          type: 'wattmeter',
          name: 'DC Power Analyzer',
          x: 500,
          y: 224,
          width: 104,
          height: 68,
          rotation: 0,
          properties: {},
        },
        {
          id: 'volt_1',
          type: 'voltmeter',
          name: 'DC Bus Voltmeter',
          x: 650,
          y: 112,
          width: 88,
          height: 60,
          rotation: 0,
          properties: { range_v: 100 },
        },
        {
          id: 'amm_1',
          type: 'ammeter',
          name: 'Load Ammeter',
          x: 650,
          y: 228,
          width: 88,
          height: 60,
          rotation: 0,
          properties: { range_a: 20 },
        },
        {
          id: 'res_1',
          type: 'resistor',
          name: 'Load Resistor 100Ω',
          x: 790,
          y: 176,
          width: 84,
          height: 44,
          rotation: 0,
          properties: { resistance: 100, power_rating_w: 15, efficiency: 100 },
        },
        {
          id: 'led_1',
          type: 'led_indicator',
          name: 'DC Pilot LED',
          x: 790,
          y: 272,
          width: 64,
          height: 52,
          rotation: 0,
          properties: {
            color: 'emerald',
            vf: 2.0,
            resistance: 220,
            max_current_ma: 20,
            led_style: 'panel_22mm',
            blink_mode: 'steady',
            efficiency: 88,
          },
        },
        {
          id: 'gnd_1',
          type: 'ground',
          name: '0V Reference',
          x: 660,
          y: 364,
          width: 56,
          height: 48,
          rotation: 0,
          properties: {},
        },
      ],
      [
        ['ac_src', 'L', 'mcb_1', '1'],
        ['mcb_1', '2', 'bridge_1', 'AC1'],
        ['ac_src', 'N', 'bridge_1', 'AC2'],
        ['bridge_1', '+', 'cap_1', '+'],
        ['cap_1', '-', 'gnd_1', 'G'],
        ['bridge_1', '-', 'gnd_1', 'G'],
        ['bridge_1', '+', 'watt_1', 'IN+'],
        ['watt_1', 'GND', 'gnd_1', 'G'],
        ['watt_1', 'OUT+', 'amm_1', '+'],
        ['amm_1', '-', 'res_1', '1'],
        ['res_1', '2', 'gnd_1', 'G'],
        ['amm_1', '-', 'led_1', 'A'],
        ['led_1', 'K', 'gnd_1', 'G'],
        ['amm_1', '-', 'volt_1', '+'],
        ['volt_1', '-', 'gnd_1', 'G'],
      ]
    ),
  },
  {
    id: 'arduino_opto_relay_lab',
    title: 'ATmega328P Arduino + Relay & LEDs',
    subtitle: 'Programmable Arduino Uno C++ Firmware -> Opto-Relay & Panel LEDs',
    mode: 'electrical',
    recommendedDomain: 'electrical',
    data: buildWiredCircuit(
      'ATmega328P Arduino + Relay & LEDs',
      'electrical',
      [
        {
          id: 'ard_sw_start',
          type: 'switch_toggle',
          name: 'Cycle Enable (D2)',
          x: 160,
          y: 60,
          width: 76,
          height: 44,
          rotation: 0,
          properties: { actuated: true },
        },
        {
          id: 'ard_uno',
          type: 'mcu_arduino',
          name: 'Arduino Uno ATmega328P',
          x: 160,
          y: 160,
          width: 200,
          height: 120,
          rotation: 0,
          properties: {
            mode: 'firmware',
            auto_power: true,
            firmware_revision: 1,
            firmware_filename: 'arduino_relay_blink.ino',
            uploaded_firmware: `// ATmega328P Relay + Dual LED Blinker
void setup() {
  Serial.begin(115200);
  pinMode(D2, INPUT);
  pinMode(D8, OUTPUT);
  pinMode(D9, OUTPUT);
  pinMode(LED_BUILTIN, OUTPUT);
  Serial.println("ATmega328P Firmware Ready");
}

void loop() {
  if (digitalRead(D2) == HIGH) {
    digitalWrite(D8, HIGH);
    digitalWrite(D9, LOW);
    digitalWrite(LED_BUILTIN, HIGH);
    Serial.println("D8=HIGH · Relay K1 ON");
    delay(400);

    digitalWrite(D8, LOW);
    digitalWrite(D9, HIGH);
    digitalWrite(LED_BUILTIN, LOW);
    Serial.println("D9=HIGH · LED2 ON");
    delay(400);
  } else {
    digitalWrite(D8, LOW);
    digitalWrite(D9, LOW);
    digitalWrite(LED_BUILTIN, LOW);
    delay(100);
  }
}`,
          },
        },
        {
          id: 'ard_rmod',
          type: 'relay_module',
          name: '2-Ch Relay Module',
          x: 180,
          y: 340,
          width: 144,
          height: 108,
          rotation: 0,
          properties: { trigger_level: 'HIGH', resistance: 240, auto_power: true },
        },
        {
          id: 'ard_24v',
          type: 'dc_supply',
          name: '24V Load Supply',
          x: 420,
          y: 140,
          width: 72,
          height: 68,
          rotation: 0,
          properties: { running: true, voltage: 24 },
        },
        {
          id: 'ard_led1',
          type: 'led_indicator',
          name: 'Relay K1 Pilot LED',
          x: 420,
          y: 280,
          width: 64,
          height: 52,
          rotation: 0,
          properties: {
            color: 'emerald',
            vf: 2.0,
            resistance: 1000,
            max_current_ma: 25,
            led_style: 'panel_22mm',
            blink_mode: 'steady',
          },
        },
        {
          id: 'ard_led2',
          type: 'led_indicator',
          name: 'D9 Signal LED',
          x: 420,
          y: 380,
          width: 64,
          height: 52,
          rotation: 0,
          properties: {
            color: 'amber',
            vf: 2.0,
            resistance: 150,
            max_current_ma: 20,
            led_style: '5mm',
            blink_mode: 'steady',
          },
        },
        {
          id: 'ard_gnd',
          type: 'ground',
          name: 'GND',
          x: 540,
          y: 340,
          width: 48,
          height: 48,
          rotation: 0,
          properties: {},
        },
      ],
      [
        ['ard_uno', '5V', 'ard_sw_start', '1'],
        ['ard_sw_start', '2', 'ard_uno', 'D2'],
        ['ard_uno', '5V', 'ard_rmod', 'VCC'],
        ['ard_uno', 'GND', 'ard_rmod', 'GND'],
        ['ard_uno', 'D8', 'ard_rmod', 'IN1'],
        ['ard_24v', '+', 'ard_rmod', 'COM1'],
        ['ard_rmod', 'NO1', 'ard_led1', 'A'],
        ['ard_led1', 'K', 'ard_gnd', 'G'],
        ['ard_uno', 'D9', 'ard_led2', 'A'],
        ['ard_led2', 'K', 'ard_gnd', 'G'],
        ['ard_24v', '-', 'ard_gnd', 'G'],
        ['ard_uno', 'GND', 'ard_gnd', 'G'],
      ]
    ),
  },
  {
    id: 'multisim_opamp_scope',
    title: 'Multisim Op-Amp & Bode Bench',
    subtitle: 'Function Gen + LM741 (2×) + 2-Ch Scope + Bode Plotter + Probes',
    mode: 'electrical',
    recommendedDomain: 'electrical',
    data: buildWiredCircuit(
      'Multisim Op-Amp & Bode Bench',
      'electrical',
      [
        {
          id: 'ms_xfg',
          type: 'function_generator',
          name: 'XFG1',
          x: 60,
          y: 180,
          width: 104,
          height: 72,
          rotation: 0,
          properties: {
            running: true,
            waveform: 'sine',
            freq_hz: 2,
            amplitude_v: 2.5,
            offset_v: 0,
            duty_pct: 50,
          },
        },
        {
          id: 'ms_opamp',
          type: 'opamp_741',
          name: 'U1 LM741',
          x: 240,
          y: 180,
          width: 92,
          height: 68,
          rotation: 0,
          properties: { mode: 'amplifier', gain: 2, v_sat_margin: 1.2 },
        },
        {
          id: 'ms_iprobe',
          type: 'current_probe',
          name: 'I1',
          x: 380,
          y: 190,
          width: 76,
          height: 48,
          rotation: 0,
          properties: { label: 'I1' },
        },
        {
          id: 'ms_rload',
          type: 'resistor',
          name: 'RL 1kΩ',
          x: 500,
          y: 200,
          width: 68,
          height: 36,
          rotation: 90,
          properties: { resistance: 1000 },
        },
        {
          id: 'ms_vprobe',
          type: 'voltage_probe',
          name: 'Vout',
          x: 420,
          y: 110,
          width: 72,
          height: 48,
          rotation: 0,
          properties: { label: 'Vout' },
        },
        {
          id: 'ms_xsc',
          type: 'oscilloscope_2ch',
          name: 'XSC1',
          x: 620,
          y: 120,
          width: 112,
          height: 76,
          rotation: 0,
          properties: { timebase_ms: 10, ch1_scale_v: 5, ch2_scale_v: 5, trig_level_v: 0.5 },
        },
        {
          id: 'ms_xbp',
          type: 'bode_plotter',
          name: 'XBP1',
          x: 260,
          y: 340,
          width: 112,
          height: 72,
          rotation: 0,
          properties: { f_start_hz: 1, f_stop_hz: 100000, mode: 'magnitude' },
        },
        {
          id: 'ms_gnd',
          type: 'ground',
          name: 'GND',
          x: 500,
          y: 340,
          width: 48,
          height: 48,
          rotation: 0,
          properties: {},
        },
      ],
      [
        ['ms_xfg', '+', 'ms_opamp', 'IN+'],
        ['ms_xfg', 'COM', 'ms_gnd', 'G'],
        ['ms_opamp', 'IN-', 'ms_gnd', 'G'],
        ['ms_opamp', 'OUT', 'ms_iprobe', 'IN'],
        ['ms_iprobe', 'OUT', 'ms_rload', '1'],
        ['ms_rload', '2', 'ms_gnd', 'G'],
        ['ms_iprobe', 'OUT', 'ms_vprobe', 'IN'],
        ['ms_xfg', '+', 'ms_xsc', 'CH1'],
        ['ms_iprobe', 'OUT', 'ms_xsc', 'CH2'],
        ['ms_xsc', 'GND', 'ms_gnd', 'G'],
        ['ms_xfg', '+', 'ms_xbp', 'IN+'],
        ['ms_xbp', 'IN-', 'ms_gnd', 'G'],
        ['ms_iprobe', 'OUT', 'ms_xbp', 'OUT+'],
        ['ms_xbp', 'OUT-', 'ms_gnd', 'G'],
      ]
    ),
  },
  {
    id: 'multisim_mixed_signal_dac',
    title: 'Multisim Mixed-Signal DAC / ADC',
    subtitle: 'Word Gen + 4-Bit R-2R DAC + V-Probe + Flash ADC + Logic Analyzer',
    mode: 'electrical',
    recommendedDomain: 'electrical',
    data: buildWiredCircuit(
      'Multisim Mixed-Signal DAC / ADC',
      'electrical',
      [
        {
          id: 'ms_xwg',
          type: 'word_generator',
          name: 'XWG1',
          x: 60,
          y: 180,
          width: 112,
          height: 80,
          rotation: 0,
          properties: { running: true, mode: 'counter', pattern_hex: 'A', freq_hz: 1, voltage: 5 },
        },
        {
          id: 'ms_dac',
          type: 'dac_4bit',
          name: 'U1 DAC',
          x: 240,
          y: 180,
          width: 108,
          height: 84,
          rotation: 0,
          properties: { vref_v: 5.0 },
        },
        {
          id: 'ms_vp',
          type: 'voltage_probe',
          name: 'Vdac',
          x: 380,
          y: 110,
          width: 72,
          height: 48,
          rotation: 0,
          properties: { label: 'Vdac' },
        },
        {
          id: 'ms_adc',
          type: 'adc_8bit',
          name: 'U2 ADC',
          x: 440,
          y: 180,
          width: 108,
          height: 84,
          rotation: 0,
          properties: { vref_v: 5.0 },
        },
        {
          id: 'ms_xla',
          type: 'logic_analyzer',
          name: 'XLA1',
          x: 620,
          y: 180,
          width: 112,
          height: 80,
          rotation: 0,
          properties: { threshold_v: 2.0 },
        },
        {
          id: 'ms_gnd2',
          type: 'ground',
          name: 'GND',
          x: 380,
          y: 340,
          width: 48,
          height: 48,
          rotation: 0,
          properties: {},
        },
      ],
      [
        ['ms_xwg', 'D0', 'ms_dac', 'D0'],
        ['ms_xwg', 'D1', 'ms_dac', 'D1'],
        ['ms_xwg', 'D2', 'ms_dac', 'D2'],
        ['ms_xwg', 'D3', 'ms_dac', 'D3'],
        ['ms_dac', 'VOUT', 'ms_adc', 'VIN'],
        ['ms_dac', 'VOUT', 'ms_vp', 'IN'],
        ['ms_adc', 'D0', 'ms_xla', 'D0'],
        ['ms_adc', 'D1', 'ms_xla', 'D1'],
        ['ms_adc', 'D2', 'ms_xla', 'D2'],
        ['ms_adc', 'D3', 'ms_xla', 'D3'],
        ['ms_xwg', 'GND', 'ms_gnd2', 'G'],
        ['ms_dac', 'GND', 'ms_gnd2', 'G'],
        ['ms_adc', 'GND', 'ms_gnd2', 'G'],
        ['ms_xla', 'GND', 'ms_gnd2', 'G'],
      ]
    ),
  },
  {
    id: 'mcu_hydraulic_lcd_press',
    title: 'Arduino Hydraulic Press + 16×2 LCD',
    subtitle: 'Arduino Uno Firmware + Reed Sensors -> 24V Hydraulic Press, Buzzer & Live 16×2 LCD',
    mode: 'hydraulic',
    recommendedDomain: 'digital',
    data: buildWiredCircuit(
      'Arduino Hydraulic Press + 16×2 LCD',
      'hydraulic',
      [
        {
          id: 'hp_24v',
          type: 'dc_supply',
          name: '24V Industrial Supply',
          x: 40,
          y: 340,
          width: 72,
          height: 68,
          rotation: 0,
          properties: { running: true, voltage: 24 },
        },
        {
          id: 'hp_mcb',
          type: 'circuit_breaker',
          name: 'MCB 6A Protection',
          x: 140,
          y: 348,
          width: 72,
          height: 48,
          rotation: 0,
          properties: { actuated: true, rating_a: 6 },
        },
        {
          id: 'hp_sw_run',
          type: 'switch_toggle',
          name: 'Auto Press Cycle (D2)',
          x: 60,
          y: 60,
          width: 76,
          height: 44,
          rotation: 0,
          properties: { actuated: true },
        },
        {
          id: 'hp_ls_home',
          type: 'limit_switch_no',
          name: 'Home Reed a0 (D3)',
          x: 180,
          y: 60,
          width: 76,
          height: 48,
          rotation: 0,
          properties: { cylinder_tag: '1A1', trigger_pos: 0.04, tolerance: 0.08 },
        },
        {
          id: 'hp_ls_ext',
          type: 'limit_switch_no',
          name: 'Extended Reed a1 (D4)',
          x: 300,
          y: 60,
          width: 76,
          height: 48,
          rotation: 0,
          properties: { cylinder_tag: '1A1', trigger_pos: 0.95, tolerance: 0.08 },
        },
        {
          id: 'hp_uno',
          type: 'mcu_arduino',
          name: 'Arduino Uno Press MCU',
          x: 120,
          y: 160,
          width: 220,
          height: 132,
          rotation: 0,
          properties: {
            mode: 'firmware',
            auto_power: true,
            firmware_revision: 1,
            uploaded_firmware: `#include <LiquidCrystal.h>
LiquidCrystal lcd(12, 11, 7, 6, 5, 4);
int cycles = 0;
int dir = 1;

void setup() {
  pinMode(D2, INPUT);
  pinMode(D3, INPUT);
  pinMode(D4, INPUT);
  pinMode(D8, OUTPUT);
  pinMode(D9, OUTPUT);
  pinMode(D10, OUTPUT);
  lcd.begin(16, 2);
  lcd.setCursor(0, 0);
  lcd.print("HYD PRESS: INIT ");
}

void loop() {
  int runSw = digitalRead(D2);
  int atHome = digitalRead(D3);
  int atExt = digitalRead(D4);

  if (runSw == HIGH) {
    if (atExt == HIGH && dir == 1) {
      dir = 0;
      cycles = cycles + 1;
      tone(D10, 2400);
    } else if (atHome == HIGH && dir == 0) {
      dir = 1;
      noTone(D10);
    }
    digitalWrite(D8, dir == 1 ? HIGH : LOW);
    digitalWrite(D9, HIGH);
    lcd.setCursor(0, 0);
    if (atExt == HIGH) {
      lcd.print("1A1:EXT  150bar ");
    } else if (atHome == HIGH) {
      lcd.print("1A1:HOME 150bar ");
    } else if (dir == 1) {
      lcd.print("1A1:PRESSING >> ");
    } else {
      lcd.print("1A1:RETRACT  << ");
    }
    lcd.setCursor(0, 1);
    lcd.print("CYC:" + String(cycles) + " Y1:" + (dir == 1 ? "ON " : "OFF"));
  } else {
    digitalWrite(D8, LOW);
    digitalWrite(D9, LOW);
    noTone(D10);
    lcd.setCursor(0, 0);
    lcd.print("HYD PRESS: IDLE ");
    lcd.setCursor(0, 1);
    lcd.print("D2=START CYC:" + String(cycles));
  }
  delay(40);
}`,
          },
        },
        {
          id: 'hp_lcd',
          type: 'lcd_16x2',
          name: 'Press Telemetry LCD',
          x: 410,
          y: 50,
          width: 176,
          height: 96,
          rotation: 0,
          properties: {
            line1: '1A1:PRESSING >> ',
            line2: 'CYC:0 Y1:ON     ',
            backlight_color: 'green',
            auto_power: true,
          },
        },
        {
          id: 'hp_buz',
          type: 'buzzer',
          name: 'Stroke Alarm Buzzer',
          x: 430,
          y: 190,
          width: 68,
          height: 54,
          rotation: 0,
          properties: { resistance: 120, freq_hz: 2400, sound_pattern: 'pulse' },
        },
        {
          id: 'hp_rmod',
          type: 'relay_module',
          name: '2-Ch Opto-Relay',
          x: 240,
          y: 340,
          width: 144,
          height: 108,
          rotation: 0,
          properties: { trigger_level: 'HIGH', resistance: 240, auto_power: true },
        },
        {
          id: 'hp_sol',
          type: 'solenoid',
          name: 'Press Solenoid Y1',
          x: 430,
          y: 330,
          width: 76,
          height: 52,
          rotation: 0,
          properties: { tag: 'Y1', resistance: 24 },
        },
        {
          id: 'hp_lamp',
          type: 'lamp',
          name: 'Cycle Active Lamp',
          x: 436,
          y: 404,
          width: 64,
          height: 56,
          rotation: 0,
          properties: { color: '#22c55e', resistance: 48 },
        },
        {
          id: 'hp_gnd',
          type: 'ground',
          name: '0V Reference',
          x: 540,
          y: 412,
          width: 48,
          height: 48,
          rotation: 0,
          properties: {},
        },
        {
          id: 'hp_cyl',
          type: 'cylinder_double',
          name: 'Hydraulic Press Cylinder 1A1',
          x: 650,
          y: 80,
          width: 140,
          height: 64,
          rotation: 0,
          properties: { tag: '1A1', bore: 50, stroke: 200, rod_diameter: 20, mass: 4 },
        },
        {
          id: 'hp_val',
          type: 'valve_4_2',
          name: '4/2 Press Valve (Y1)',
          x: 666,
          y: 220,
          width: 108,
          height: 56,
          rotation: 0,
          properties: { actuated: false, valve_pos: 0, actuation: 'solenoid', solenoid_a: 'Y1' },
        },
        {
          id: 'hp_pump',
          type: 'gear_pump',
          name: 'Hydraulic Pump (150 bar)',
          x: 630,
          y: 370,
          width: 72,
          height: 64,
          rotation: 0,
          properties: { running: true, pressure_max: 150, flow_rate: 35, rpm: 1500 },
        },
        {
          id: 'hp_gauge',
          type: 'pressure_gauge',
          name: 'Line Gauge',
          x: 790,
          y: 280,
          width: 56,
          height: 56,
          rotation: 0,
          properties: {},
        },
        {
          id: 'hp_tank',
          type: 'tank',
          name: 'Hydraulic Tank',
          x: 740,
          y: 382,
          width: 72,
          height: 52,
          rotation: 0,
          properties: { volume: 60 },
        },
      ],
      [
        // Arduino 5V Rail -> Run Switch & Cylinder Reed Switches -> D2, D3, D4
        ['hp_uno', '5V', 'hp_sw_run', '1'],
        ['hp_sw_run', '2', 'hp_uno', 'D2'],
        ['hp_uno', '5V', 'hp_ls_home', '1'],
        ['hp_ls_home', '2', 'hp_uno', 'D3'],
        ['hp_uno', '5V', 'hp_ls_ext', '1'],
        ['hp_ls_ext', '2', 'hp_uno', 'D4'],
        // Arduino -> 16x2 Character LCD (4-bit HD44780 Bus)
        ['hp_uno', '5V', 'hp_lcd', 'VCC'],
        ['hp_uno', 'GND', 'hp_lcd', 'GND'],
        ['hp_uno', 'D12', 'hp_lcd', 'RS'],
        ['hp_uno', 'D11', 'hp_lcd', 'EN'],
        ['hp_uno', 'D7', 'hp_lcd', 'D4'],
        ['hp_uno', 'D6', 'hp_lcd', 'D5'],
        // Arduino D10 PWM Tone -> Piezo Alarm Buzzer
        ['hp_uno', 'D10', 'hp_buz', 'A'],
        ['hp_buz', 'K', 'hp_gnd', 'G'],
        // Arduino D8/D9 -> 2-Ch Opto-Relay Module
        ['hp_uno', '5V', 'hp_rmod', 'VCC'],
        ['hp_uno', 'GND', 'hp_rmod', 'GND'],
        ['hp_uno', 'D8', 'hp_rmod', 'IN1'],
        ['hp_uno', 'D9', 'hp_rmod', 'IN2'],
        ['hp_uno', 'GND', 'hp_gnd', 'G'],
        // 24V Supply -> MCB -> Relay Contacts -> Valve Solenoid Y1 & Status Lamp
        ['hp_24v', '+', 'hp_mcb', '1'],
        ['hp_mcb', '2', 'hp_rmod', 'COM1'],
        ['hp_mcb', '2', 'hp_rmod', 'COM2'],
        ['hp_rmod', 'NO1', 'hp_sol', 'A'],
        ['hp_sol', 'K', 'hp_gnd', 'G'],
        ['hp_rmod', 'NO2', 'hp_lamp', 'A'],
        ['hp_lamp', 'K', 'hp_gnd', 'G'],
        ['hp_24v', '-', 'hp_gnd', 'G'],
        // Hydraulic Power Stage
        ['hp_pump', 'P', 'hp_val', 'P'],
        ['hp_pump', 'P', 'hp_gauge', 'P'],
        ['hp_val', 'A', 'hp_cyl', 'A'],
        ['hp_val', 'B', 'hp_cyl', 'B'],
        ['hp_val', 'T', 'hp_tank', 'T'],
      ]
    ),
  },
  {
    id: 'mcu_pneumatic_oled_sorter',
    title: 'ESP32 Pneumatic Sorter + I²C OLED',
    subtitle: 'ESP32 Firmware + Limit Sensors -> 5/2 Pneumatic Cylinder, 8Ω Speaker & Live OLED',
    mode: 'pneumatic',
    recommendedDomain: 'pneumatic',
    data: buildWiredCircuit(
      'ESP32 Pneumatic Sorter + I²C OLED',
      'pneumatic',
      [
        {
          id: 'ps_24v',
          type: 'dc_supply',
          name: '24V DC Rail',
          x: 40,
          y: 340,
          width: 72,
          height: 68,
          rotation: 0,
          properties: { running: true, voltage: 24 },
        },
        {
          id: 'ps_fuse',
          type: 'fuse',
          name: 'Fuse 5A',
          x: 140,
          y: 352,
          width: 68,
          height: 40,
          rotation: 0,
          properties: { rating_a: 5 },
        },
        {
          id: 'ps_sw_auto',
          type: 'switch_toggle',
          name: 'Auto Sort Enable (GPIO4)',
          x: 60,
          y: 60,
          width: 76,
          height: 44,
          rotation: 0,
          properties: { actuated: true },
        },
        {
          id: 'ps_ls_home',
          type: 'limit_switch_no',
          name: 'Retracted Sensor b0 (GPIO5)',
          x: 180,
          y: 60,
          width: 76,
          height: 48,
          rotation: 0,
          properties: { cylinder_tag: '2A1', trigger_pos: 0.04, tolerance: 0.08 },
        },
        {
          id: 'ps_ls_ext',
          type: 'limit_switch_no',
          name: 'Extended Sensor b1 (GPIO13)',
          x: 300,
          y: 60,
          width: 76,
          height: 48,
          rotation: 0,
          properties: { cylinder_tag: '2A1', trigger_pos: 0.95, tolerance: 0.08 },
        },
        {
          id: 'ps_esp32',
          type: 'esp32_devkit',
          name: 'ESP32 Pneumatic Controller',
          x: 130,
          y: 160,
          width: 210,
          height: 128,
          rotation: 0,
          properties: {
            mode: 'firmware',
            auto_power: true,
            firmware_revision: 1,
            uploaded_firmware: `#include <Wire.h>
#include <Adafruit_SSD1306.h>
Adafruit_SSD1306 display(128, 64, &Wire, -1);
int sortedCount = 0;
int pushOut = 1;

void setup() {
  pinMode(4, INPUT);
  pinMode(5, INPUT);
  pinMode(13, INPUT);
  pinMode(12, OUTPUT);
  pinMode(18, OUTPUT);
  pinMode(19, OUTPUT);
  Wire.begin();
  display.begin(2, 60);
}

void loop() {
  int autoEn = digitalRead(4);
  int atHome = digitalRead(5);
  int atExt = digitalRead(13);

  display.clearDisplay();
  display.setCursor(0, 0);
  display.println("ESP32 PNEU SORTER");

  if (autoEn == HIGH) {
    if (atExt == HIGH && pushOut == 1) {
      pushOut = 0;
      sortedCount = sortedCount + 1;
      tone(19, 660);
    } else if (atHome == HIGH && pushOut == 0) {
      pushOut = 1;
      noTone(19);
    }
    digitalWrite(12, pushOut == 1 ? HIGH : LOW);
    digitalWrite(18, HIGH);

    display.setCursor(0, 16);
    if (atExt == HIGH) {
      display.println("2A1: EXTENDED 6bar");
    } else if (atHome == HIGH) {
      display.println("2A1: HOME     6bar");
    } else if (pushOut == 1) {
      display.println("2A1: EJECTING >>");
    } else {
      display.println("2A1: RETURN   <<");
    }
    display.setCursor(0, 32);
    display.println("VALVE Y2: " + String(pushOut == 1 ? "ACTIVE" : "SPRING"));
    display.setCursor(0, 48);
    display.println("SORTED: " + String(sortedCount) + " PCS");
  } else {
    digitalWrite(12, LOW);
    digitalWrite(18, LOW);
    noTone(19);
    display.setCursor(0, 16);
    display.println("STATUS: STANDBY");
    display.setCursor(0, 32);
    display.println("FRL LINE: 6.0 BAR");
    display.setCursor(0, 48);
    display.println("SORTED: " + String(sortedCount) + " PCS");
  }
  display.display();
  delay(40);
}`,
          },
        },
        {
          id: 'ps_oled',
          type: 'oled_ssd1306',
          name: 'I²C OLED Telemetry (0x3C)',
          x: 420,
          y: 56,
          width: 128,
          height: 90,
          rotation: 0,
          properties: {
            title: 'ESP32 PNEU SORTER',
            message: '2A1: EJECTING >>',
            auto_power: true,
          },
        },
        {
          id: 'ps_spk',
          type: 'speaker_8ohm',
          name: 'Sort Chime Speaker 8Ω',
          x: 430,
          y: 184,
          width: 82,
          height: 70,
          rotation: 0,
          properties: { resistance: 8, rated_w: 2, tone_hz: 660, waveform: 'triangle', sound_pattern: 'steady' },
        },
        {
          id: 'ps_rmod',
          type: 'relay_module',
          name: '2-Ch Opto-Relay',
          x: 240,
          y: 340,
          width: 144,
          height: 108,
          rotation: 0,
          properties: { trigger_level: 'HIGH', resistance: 240, auto_power: true },
        },
        {
          id: 'ps_sol',
          type: 'solenoid',
          name: '5/2 Solenoid Y2',
          x: 430,
          y: 330,
          width: 76,
          height: 52,
          rotation: 0,
          properties: { tag: 'Y2', resistance: 24 },
        },
        {
          id: 'ps_lamp',
          type: 'lamp',
          name: 'Sorter Run Lamp',
          x: 436,
          y: 404,
          width: 64,
          height: 56,
          rotation: 0,
          properties: { color: '#38bdf8', resistance: 48 },
        },
        {
          id: 'ps_gnd',
          type: 'ground',
          name: '0V Reference',
          x: 540,
          y: 412,
          width: 48,
          height: 48,
          rotation: 0,
          properties: {},
        },
        {
          id: 'ps_cyl',
          type: 'pneu_cylinder_double',
          name: 'Pneumatic Pusher 2A1',
          x: 650,
          y: 80,
          width: 132,
          height: 60,
          rotation: 0,
          properties: { tag: '2A1', bore: 40, stroke: 150, rod_diameter: 16, mass: 1.5 },
        },
        {
          id: 'ps_val',
          type: 'valve_5_2',
          name: '5/2 Pneumatic Solenoid Valve (Y2)',
          x: 660,
          y: 220,
          width: 112,
          height: 56,
          rotation: 0,
          properties: { actuated: false, valve_pos: 0, actuation: 'solenoid', solenoid_a: 'Y2' },
        },
        {
          id: 'ps_comp',
          type: 'compressor',
          name: 'Air Compressor (6 bar)',
          x: 590,
          y: 380,
          width: 68,
          height: 60,
          rotation: 0,
          properties: { running: true, pressure_max: 6, flow_rate: 500 },
        },
        {
          id: 'ps_frl',
          type: 'air_service_unit',
          name: 'FRL Service Unit (6 bar)',
          x: 680,
          y: 382,
          width: 96,
          height: 56,
          rotation: 0,
          properties: { set_pressure: 6 },
        },
        {
          id: 'ps_sil1',
          type: 'silencer',
          name: 'Exhaust Silencer R/S',
          x: 800,
          y: 310,
          width: 56,
          height: 48,
          rotation: 0,
          properties: {},
        },
      ],
      [
        // ESP32 3V3 -> Auto Switch & Pneumatic Cylinder Reed Switches -> GPIO4, GPIO5, GPIO13
        ['ps_esp32', '3V3', 'ps_sw_auto', '1'],
        ['ps_sw_auto', '2', 'ps_esp32', 'GPIO4'],
        ['ps_esp32', '3V3', 'ps_ls_home', '1'],
        ['ps_ls_home', '2', 'ps_esp32', 'GPIO5'],
        ['ps_esp32', '3V3', 'ps_ls_ext', '1'],
        ['ps_ls_ext', '2', 'ps_esp32', 'GPIO13'],
        // ESP32 I2C Bus (GPIO22 SCL, GPIO21 SDA) -> SSD1306 128x64 OLED Display
        ['ps_esp32', '3V3', 'ps_oled', 'VCC'],
        ['ps_esp32', 'GND', 'ps_oled', 'GND'],
        ['ps_esp32', 'GPIO22', 'ps_oled', 'SCL'],
        ['ps_esp32', 'GPIO21', 'ps_oled', 'SDA'],
        // ESP32 GPIO19 Tone Output -> 8-Ohm Dynamic Audio Speaker
        ['ps_esp32', 'GPIO19', 'ps_spk', '+'],
        ['ps_spk', '-', 'ps_gnd', 'G'],
        // ESP32 GPIO12/GPIO18 -> 2-Ch Opto-Relay Driver
        ['ps_esp32', '5V', 'ps_rmod', 'VCC'],
        ['ps_esp32', 'GND', 'ps_rmod', 'GND'],
        ['ps_esp32', 'GPIO12', 'ps_rmod', 'IN1'],
        ['ps_esp32', 'GPIO18', 'ps_rmod', 'IN2'],
        ['ps_esp32', 'GND', 'ps_gnd', 'G'],
        // 24V Supply -> Fuse -> Relay Contacts -> 5/2 Solenoid Y2 & Status Lamp
        ['ps_24v', '+', 'ps_fuse', '1'],
        ['ps_fuse', '2', 'ps_rmod', 'COM1'],
        ['ps_fuse', '2', 'ps_rmod', 'COM2'],
        ['ps_rmod', 'NO1', 'ps_sol', 'A'],
        ['ps_sol', 'K', 'ps_gnd', 'G'],
        ['ps_rmod', 'NO2', 'ps_lamp', 'A'],
        ['ps_lamp', 'K', 'ps_gnd', 'G'],
        ['ps_24v', '-', 'ps_gnd', 'G'],
        // Pneumatic Power Stage: Compressor -> FRL -> 5/2 Valve -> Double-Acting Pneumatic Cylinder & Silencer
        ['ps_comp', 'P', 'ps_frl', 'P'],
        ['ps_frl', 'A', 'ps_val', 'P'],
        ['ps_val', 'A', 'ps_cyl', 'A'],
        ['ps_val', 'B', 'ps_cyl', 'B'],
        ['ps_val', 'R', 'ps_sil1', 'T'],
        ['ps_val', 'S', 'ps_sil1', 'T'],
      ]
    ),
  },
  {
    id: 'mcu_electro_fluid_fault_monitor',
    title: 'MCU Electro-Fluid Telemetry & Alarm',
    subtitle: 'Arduino Uno + Dual LCD/OLED + Buzzer & Speaker -> Hydraulic Clamp & Fault Alarm',
    mode: 'hydraulic',
    recommendedDomain: 'electrical',
    data: buildWiredCircuit(
      'MCU Electro-Fluid Telemetry & Alarm',
      'hydraulic',
      [
        {
          id: 'ef_24v',
          type: 'dc_supply',
          name: '24V Main Bus',
          x: 40,
          y: 350,
          width: 72,
          height: 68,
          rotation: 0,
          properties: { running: true, voltage: 24 },
        },
        {
          id: 'ef_mcb',
          type: 'circuit_breaker',
          name: 'Main Breaker 6A',
          x: 140,
          y: 358,
          width: 72,
          height: 48,
          rotation: 0,
          properties: { actuated: true, rating_a: 6 },
        },
        {
          id: 'ef_sw_clamp',
          type: 'switch_toggle',
          name: 'Clamp Command (D2)',
          x: 60,
          y: 56,
          width: 76,
          height: 44,
          rotation: 0,
          properties: { actuated: true },
        },
        {
          id: 'ef_sw_alarm',
          type: 'switch_toggle',
          name: 'Overload Siren Test (D3)',
          x: 180,
          y: 56,
          width: 76,
          height: 44,
          rotation: 0,
          properties: { actuated: false },
        },
        {
          id: 'ef_ls_locked',
          type: 'limit_switch_no',
          name: 'Clamp Locked Reed (D4)',
          x: 300,
          y: 56,
          width: 76,
          height: 48,
          rotation: 0,
          properties: { cylinder_tag: '3A1', trigger_pos: 0.94, tolerance: 0.08 },
        },
        {
          id: 'ef_uno',
          type: 'mcu_arduino',
          name: 'Arduino Supervisory MCU',
          x: 110,
          y: 160,
          width: 220,
          height: 132,
          rotation: 0,
          properties: {
            mode: 'firmware',
            auto_power: true,
            firmware_revision: 1,
            uploaded_firmware: `#include <LiquidCrystal.h>
#include <Adafruit_SSD1306.h>
LiquidCrystal lcd(12, 11, 7, 6, 5, 4);
Adafruit_SSD1306 oled(128, 64, &Wire, -1);

void setup() {
  pinMode(D2, INPUT);
  pinMode(D3, INPUT);
  pinMode(D4, INPUT);
  pinMode(D8, OUTPUT);
  pinMode(D9, OUTPUT);
  pinMode(D10, OUTPUT);
  lcd.begin(16, 2);
  oled.begin(2, 60);
}

void loop() {
  int clampCmd = digitalRead(D2);
  int alarmSw = digitalRead(D3);
  int locked = digitalRead(D4);

  oled.clearDisplay();
  oled.setCursor(0, 0);
  oled.println("DIAGNOSTIC MONITOR");

  if (alarmSw == HIGH) {
    digitalWrite(D8, LOW);
    tone(D10, 2800);
    tone(D9, 520);
    lcd.setCursor(0, 0);
    lcd.print("!! FAULT ALARM!!");
    lcd.setCursor(0, 1);
    lcd.print("Y3 TRIP  0.0 bar");
    oled.setCursor(0, 16);
    oled.println("FAULT: OVERPRESSURE");
    oled.setCursor(0, 32);
    oled.println("CLAMP 3A1: RELEASED");
    oled.setCursor(0, 48);
    oled.println("BUZZER: 2800Hz SIREN");
  } else if (clampCmd == HIGH) {
    digitalWrite(D8, HIGH);
    if (locked == HIGH) {
      noTone(D10);
      tone(D9, 880);
      lcd.setCursor(0, 0);
      lcd.print("3A1:CLAMP LOCKED");
      lcd.setCursor(0, 1);
      lcd.print("P:140bar  Y3:ON ");
      oled.setCursor(0, 16);
      oled.println("STATE: LOCKED 100%");
      oled.setCursor(0, 32);
      oled.println("PRESSURE: 140.0 BAR");
      oled.setCursor(0, 48);
      oled.println("SPEAKER: 880Hz OK");
    } else {
      noTone(D10);
      noTone(D9);
      lcd.setCursor(0, 0);
      lcd.print("3A1:CLOSING  >> ");
      lcd.setCursor(0, 1);
      lcd.print("P:140bar  Y3:ON ");
      oled.setCursor(0, 16);
      oled.println("STATE: CLOSING >>");
      oled.setCursor(0, 32);
      oled.println("VALVE Y3: ENERGIZED");
      oled.setCursor(0, 48);
      oled.println("AUDIO: STANDBY");
    }
  } else {
    digitalWrite(D8, LOW);
    noTone(D10);
    noTone(D9);
    lcd.setCursor(0, 0);
    lcd.print("3A1:UNCLAMPED   ");
    lcd.setCursor(0, 1);
    lcd.print("P:0.0bar  Y3:OFF");
    oled.setCursor(0, 16);
    oled.println("STATE: UNCLAMPED");
    oled.setCursor(0, 32);
    oled.println("VALVE Y3: OFF");
    oled.setCursor(0, 48);
    oled.println("AUDIO: MUTE");
  }
  oled.display();
  delay(40);
}`,
          },
        },
        {
          id: 'ef_lcd',
          type: 'lcd_16x2',
          name: 'Operator 16×2 LCD',
          x: 400,
          y: 44,
          width: 176,
          height: 96,
          rotation: 0,
          properties: {
            line1: '3A1:CLOSING  >> ',
            line2: 'P:140bar  Y3:ON ',
            backlight_color: 'blue',
            auto_power: true,
          },
        },
        {
          id: 'ef_oled',
          type: 'oled_ssd1306',
          name: 'Diagnostic OLED Screen',
          x: 410,
          y: 162,
          width: 128,
          height: 86,
          rotation: 0,
          properties: {
            title: 'DIAGNOSTIC MONITOR',
            message: 'STATE: CLOSING >>',
            auto_power: true,
          },
        },
        {
          id: 'ef_buz',
          type: 'buzzer',
          name: 'Fault Siren Buzzer',
          x: 560,
          y: 160,
          width: 68,
          height: 54,
          rotation: 0,
          properties: { resistance: 120, freq_hz: 2800, sound_pattern: 'siren' },
        },
        {
          id: 'ef_spk',
          type: 'speaker_8ohm',
          name: 'Lock Confirm Speaker',
          x: 556,
          y: 234,
          width: 82,
          height: 70,
          rotation: 0,
          properties: { resistance: 8, rated_w: 2, tone_hz: 880, waveform: 'sine', sound_pattern: 'chirp' },
        },
        {
          id: 'ef_rmod',
          type: 'relay_module',
          name: 'Clamp Relay Driver',
          x: 240,
          y: 350,
          width: 144,
          height: 108,
          rotation: 0,
          properties: { trigger_level: 'HIGH', resistance: 240, auto_power: true },
        },
        {
          id: 'ef_sol',
          type: 'solenoid',
          name: 'Clamp Solenoid Y3',
          x: 430,
          y: 350,
          width: 76,
          height: 52,
          rotation: 0,
          properties: { tag: 'Y3', resistance: 24 },
        },
        {
          id: 'ef_gnd',
          type: 'ground',
          name: '0V Reference',
          x: 540,
          y: 412,
          width: 48,
          height: 48,
          rotation: 0,
          properties: {},
        },
        {
          id: 'ef_cyl',
          type: 'cylinder_double',
          name: 'Hydraulic Clamp 3A1',
          x: 670,
          y: 80,
          width: 140,
          height: 64,
          rotation: 0,
          properties: { tag: '3A1', bore: 50, stroke: 180, rod_diameter: 20, mass: 3.5 },
        },
        {
          id: 'ef_val',
          type: 'valve_4_2',
          name: '4/2 Clamp Valve (Y3)',
          x: 686,
          y: 220,
          width: 108,
          height: 56,
          rotation: 0,
          properties: { actuated: false, valve_pos: 0, actuation: 'solenoid', solenoid_a: 'Y3' },
        },
        {
          id: 'ef_pump',
          type: 'gear_pump',
          name: 'Hydraulic Pump (140 bar)',
          x: 650,
          y: 370,
          width: 72,
          height: 64,
          rotation: 0,
          properties: { running: true, pressure_max: 140, flow_rate: 32, rpm: 1500 },
        },
        {
          id: 'ef_tank',
          type: 'tank',
          name: 'Reservoir',
          x: 760,
          y: 382,
          width: 72,
          height: 52,
          rotation: 0,
          properties: { volume: 50 },
        },
      ],
      [
        ['ef_uno', '5V', 'ef_sw_clamp', '1'],
        ['ef_sw_clamp', '2', 'ef_uno', 'D2'],
        ['ef_uno', '5V', 'ef_sw_alarm', '1'],
        ['ef_sw_alarm', '2', 'ef_uno', 'D3'],
        ['ef_uno', '5V', 'ef_ls_locked', '1'],
        ['ef_ls_locked', '2', 'ef_uno', 'D4'],
        // Dual Screens: 16x2 LCD + I2C OLED
        ['ef_uno', '5V', 'ef_lcd', 'VCC'],
        ['ef_uno', 'GND', 'ef_lcd', 'GND'],
        ['ef_uno', 'D12', 'ef_lcd', 'RS'],
        ['ef_uno', 'D11', 'ef_lcd', 'EN'],
        ['ef_uno', 'D7', 'ef_lcd', 'D4'],
        ['ef_uno', 'D6', 'ef_lcd', 'D5'],
        ['ef_uno', '5V', 'ef_oled', 'VCC'],
        ['ef_uno', 'GND', 'ef_oled', 'GND'],
        ['ef_uno', 'A5', 'ef_oled', 'SCL'],
        ['ef_uno', 'A4', 'ef_oled', 'SDA'],
        // Dual Acoustic Transducers: Buzzer (D10) & 8-Ohm Speaker (D9)
        ['ef_uno', 'D10', 'ef_buz', 'A'],
        ['ef_buz', 'K', 'ef_gnd', 'G'],
        ['ef_uno', 'D9', 'ef_spk', '+'],
        ['ef_spk', '-', 'ef_gnd', 'G'],
        // Relay & 24V Power Stage
        ['ef_uno', '5V', 'ef_rmod', 'VCC'],
        ['ef_uno', 'GND', 'ef_rmod', 'GND'],
        ['ef_uno', 'D8', 'ef_rmod', 'IN1'],
        ['ef_uno', 'GND', 'ef_gnd', 'G'],
        ['ef_24v', '+', 'ef_mcb', '1'],
        ['ef_mcb', '2', 'ef_rmod', 'COM1'],
        ['ef_rmod', 'NO1', 'ef_sol', 'A'],
        ['ef_sol', 'K', 'ef_gnd', 'G'],
        ['ef_24v', '-', 'ef_gnd', 'G'],
        // Hydraulic Clamp Stage
        ['ef_pump', 'P', 'ef_val', 'P'],
        ['ef_val', 'A', 'ef_cyl', 'A'],
        ['ef_val', 'B', 'ef_cyl', 'B'],
        ['ef_val', 'T', 'ef_tank', 'T'],
      ]
    ),
  },
  {
    id: 'pv_single_phase_inverter',
    title: 'Single-Phase PV Inverter (SPWM & Harmonics)',
    subtitle: '400V PV DC Link -> Full-Bridge VSI (10 kHz, td=2µs) -> LC Filter (fc=1kHz) -> Load A/B',
    mode: 'electrical',
    recommendedDomain: 'electrical',
    data: buildWiredCircuit(
      'Single-Phase PV Inverter (SPWM & Harmonics)',
      'electrical',
      [
        {
          id: 'lbl_stage1',
          type: 'text_label',
          name: 'Stage 1 Label',
          x: 24,
          y: 14,
          width: 205,
          height: 30,
          rotation: 0,
          properties: {
            text: '1. PV & 400V DC Link',
            font_size: 13,
            text_color: '#FBBF24',
          },
        },
        {
          id: 'lbl_stage2',
          type: 'text_label',
          name: 'Stage 2 Label',
          x: 280,
          y: 14,
          width: 248,
          height: 30,
          rotation: 0,
          properties: {
            text: '2. Full-Bridge VSI (Q1–Q4 + D1–D4)',
            font_size: 13,
            text_color: '#38BDF8',
          },
        },
        {
          id: 'lbl_stage3',
          type: 'text_label',
          name: 'Stage 3 Label',
          x: 580,
          y: 14,
          width: 266,
          height: 30,
          rotation: 0,
          properties: {
            text: '3. LC Filter (L=2mH, C=12.67µF)',
            font_size: 13,
            text_color: '#34D399',
          },
        },
        {
          id: 'lbl_stage4',
          type: 'text_label',
          name: 'Stage 4 Label',
          x: 850,
          y: 14,
          width: 250,
          height: 30,
          rotation: 0,
          properties: {
            text: '4. Instruments & Load A / Load B',
            font_size: 13,
            text_color: '#F472B6',
          },
        },
        {
          id: 'pv_dc',
          type: 'dc_supply',
          name: 'PV Array + DC Link (320–400V)',
          x: 36,
          y: 138,
          width: 68,
          height: 60,
          rotation: 0,
          properties: { running: true, voltage: 400, efficiency: 98 },
        },
        {
          id: 'dc_cap',
          type: 'cap_electrolytic',
          name: 'Cdc Link Bank (2200µF)',
          x: 154,
          y: 138,
          width: 64,
          height: 60,
          rotation: 0,
          properties: { capacitance_uf: 2200, esr_ohm: 0.05, voltage_rating: 450 },
        },
        {
          id: 'vm_dc',
          type: 'voltmeter',
          name: 'Vdc Bus Meter',
          x: 92,
          y: 268,
          width: 88,
          height: 60,
          rotation: 0,
          properties: { range_v: 600 },
        },
        {
          id: 'gnd_pv',
          type: 'ground',
          name: 'DC- Reference',
          x: 42,
          y: 380,
          width: 56,
          height: 48,
          rotation: 0,
          properties: {},
        },
        {
          id: 'vsi_bridge',
          type: 'vfd_drive',
          name: '1-Φ Full-Bridge SPWM VSI',
          x: 292,
          y: 128,
          width: 160,
          height: 112,
          rotation: 0,
          properties: {
            inverter_mode: 'spwm_full_bridge',
            spwm_scheme: 'unipolar',
            freq_hz: 50,
            fs_khz: 10,
            dead_time_us: 2,
            mod_index: 0.865,
            auto_power: true,
            t_sim_s: 0.3,
            switch_rating_v: 600,
            switch_rating_a: 20,
            safety_margin_pct: 20,
            efficiency: 97,
          },
        },
        {
          id: 'vp_inv',
          type: 'voltage_probe',
          name: 'Vinv (Pre-Filter)',
          x: 500,
          y: 72,
          width: 72,
          height: 48,
          rotation: 0,
          properties: { label: 'Vinv' },
        },
        {
          id: 'sw_filter',
          type: 'dpdt_switch',
          name: 'LC Filter Enable / Bypass',
          x: 582,
          y: 152,
          width: 92,
          height: 76,
          rotation: 0,
          properties: { actuated: true },
        },
        {
          id: 'lf_choke',
          type: 'inductor',
          name: 'Lf Filter Choke (2mH)',
          x: 732,
          y: 102,
          width: 84,
          height: 48,
          rotation: 0,
          properties: { inductance_mh: 2, dcr_ohm: 0.05, efficiency: 99 },
        },
        {
          id: 'cf_cap',
          type: 'capacitor',
          name: 'Cf Filter Cap (12.665µF)',
          x: 734,
          y: 206,
          width: 80,
          height: 52,
          rotation: 0,
          properties: { capacitance_uf: 12.665, rated_v: 600, esr_ohm: 0.05, efficiency: 99 },
        },
        {
          id: 'amm_load',
          type: 'ammeter',
          name: 'Iload RMS Ammeter',
          x: 878,
          y: 126,
          width: 88,
          height: 60,
          rotation: 0,
          properties: { range_a: 25 },
        },
        {
          id: 'watt_load',
          type: 'wattmeter',
          name: 'Load Active Power (W)',
          x: 1012,
          y: 122,
          width: 104,
          height: 68,
          rotation: 0,
          properties: {},
        },
        {
          id: 'vp_out',
          type: 'voltage_probe',
          name: 'Vo (Load Voltage)',
          x: 1130,
          y: 42,
          width: 72,
          height: 48,
          rotation: 0,
          properties: { label: 'Vo' },
        },
        {
          id: 'ip_load',
          type: 'current_probe',
          name: 'Iload Probe',
          x: 1226,
          y: 132,
          width: 76,
          height: 48,
          rotation: 0,
          properties: { label: 'Iload' },
        },
        {
          id: 'vm_out',
          type: 'voltmeter',
          name: 'Vo Load RMS Voltmeter',
          x: 878,
          y: 250,
          width: 88,
          height: 60,
          rotation: 0,
          properties: { range_v: 500 },
        },
        {
          id: 'sw_load',
          type: 'spdt_switch',
          name: 'Load Selector (NC=A / NO=B)',
          x: 1026,
          y: 250,
          width: 88,
          height: 60,
          rotation: 0,
          properties: { actuated: false },
        },
        {
          id: 'r_load_b',
          type: 'resistor',
          name: 'Load B Resistor (RB = 20Ω)',
          x: 1182,
          y: 224,
          width: 84,
          height: 44,
          rotation: 0,
          properties: { resistance: 20, power_rating_w: 3000, efficiency: 100 },
        },
        {
          id: 'l_load_b',
          type: 'inductor',
          name: 'Load B Inductor (LB = 35mH)',
          x: 1312,
          y: 222,
          width: 84,
          height: 48,
          rotation: 0,
          properties: { inductance_mh: 35, dcr_ohm: 0.05, efficiency: 99 },
        },
        {
          id: 'r_load_a',
          type: 'resistor',
          name: 'Load A (RA = 26.45Ω)',
          x: 1182,
          y: 326,
          width: 84,
          height: 44,
          rotation: 0,
          properties: { resistance: 26.45, power_rating_w: 3000, efficiency: 100 },
        },
        {
          id: 'xsc_pv',
          type: 'oscilloscope_2ch',
          name: 'XSC1 Vinv & Vo Scope',
          x: 472,
          y: 336,
          width: 112,
          height: 76,
          rotation: 0,
          properties: { timebase_ms: 10, ch1_scale_v: 200, ch2_scale_v: 200, trig_level_v: 5 },
        },
        {
          id: 'xbp_lc',
          type: 'bode_plotter',
          name: 'XBP1 LC Filter Attenuation',
          x: 644,
          y: 336,
          width: 112,
          height: 72,
          rotation: 0,
          properties: { f_start_hz: 10, f_stop_hz: 50000, mode: 'magnitude' },
        },
        {
          id: 'pv_note',
          type: 'sticky_note',
          name: 'MTE 3201 Design Equations',
          x: 24,
          y: 472,
          width: 416,
          height: 116,
          rotation: 0,
          properties: {
            title: 'PV Inverter Q1–Q5 Design Targets',
            text: 'f1=50Hz, fs=10kHz, td=2µs, ma_ideal=0.8132, ma_comp=0.865 | L=2mH, fc=1kHz -> C=12.665µF (shunt) | Toggle sw_filter (LC/Bypass), sw_load (Load A 26.45Ω / B 20Ω+35mH), & VSI scheme (Unipolar/Bipolar) or pv_dc (400V/320V). FFT: 0.20–0.30s.',
            note_color: 'cyan',
          },
        },
      ],
      [
        // Stage 1: PV DC Source & Link Capacitor (DC+ and DC- bus; EN/IN left independent)
        ['pv_dc', '+', 'dc_cap', '+'],
        ['pv_dc', '+', 'vsi_bridge', 'L1'],
        ['pv_dc', '+', 'vm_dc', '+'],
        ['pv_dc', '-', 'dc_cap', '-'],
        ['pv_dc', '-', 'vsi_bridge', 'N'],
        ['pv_dc', '-', 'vm_dc', '-'],
        ['pv_dc', '-', 'gnd_pv', 'G'],
        // Stage 2 -> Stage 3: Pre-Filter Inverter Bridge Output & Diagnostics
        ['vsi_bridge', 'U', 'vp_inv', 'IN'],
        ['vsi_bridge', 'U', 'sw_filter', 'C1'],
        ['vsi_bridge', 'U', 'xsc_pv', 'CH1'],
        ['vsi_bridge', 'U', 'xbp_lc', 'IN+'],
        ['vsi_bridge', 'V', 'xbp_lc', 'IN-'],
        // Stage 3: LC Filter (NO1/NO2 shunt Cf across post-Lf hot & V) & Bypass (NC1)
        ['sw_filter', 'NO1', 'lf_choke', '1'],
        ['lf_choke', '2', 'cf_cap', '+'],
        ['lf_choke', '2', 'amm_load', '+'],
        ['sw_filter', 'NC1', 'amm_load', '+'],
        ['cf_cap', '-', 'sw_filter', 'C2'],
        ['sw_filter', 'NO2', 'vsi_bridge', 'V'],
        // Stage 4: Series Measurement Chain -> Load Bus -> Load Selector
        ['amm_load', '-', 'watt_load', 'IN+'],
        ['watt_load', 'GND', 'vsi_bridge', 'V'],
        ['watt_load', 'OUT+', 'ip_load', 'IN'],
        ['ip_load', 'OUT', 'sw_load', 'COM'],
        ['ip_load', 'OUT', 'vp_out', 'IN'],
        ['ip_load', 'OUT', 'vm_out', '+'],
        ['vm_out', '-', 'vsi_bridge', 'V'],
        ['ip_load', 'OUT', 'xsc_pv', 'CH2'],
        ['xsc_pv', 'GND', 'vsi_bridge', 'V'],
        ['ip_load', 'OUT', 'xbp_lc', 'OUT+'],
        ['vsi_bridge', 'V', 'xbp_lc', 'OUT-'],
        // Load A (NC, 26.45 Ohm) & Load B (NO, 20 Ohm + 35 mH)
        ['sw_load', 'NC', 'r_load_a', '1'],
        ['r_load_a', '2', 'vsi_bridge', 'V'],
        ['sw_load', 'NO', 'r_load_b', '1'],
        ['r_load_b', '2', 'l_load_b', '1'],
        ['l_load_b', '2', 'vsi_bridge', 'V'],
      ]
    ),
  },
];



