import { CircuitComponent, CircuitConnection, CircuitData, SimMode } from '../types/circuit';
import { findPortOnComponent, routeOrthogonalWire } from '../symbols/catalog';

export interface CircuitPreset {
  id: string;
  title: string;
  subtitle: string;
  mode: SimMode;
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
      points: routeOrthogonalWire(fp.pos, tp.pos, fp.side, tp.side),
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
    subtitle: '24V DC + Dual Toggle Switches + AND Gate + Indicator Lamp',
    mode: 'hydraulic',
    data: buildWiredCircuit(
      '24V Interlock & AND Logic',
      'hydraulic',
      [
        {
          id: 'dc1',
          type: 'dc_supply',
          name: '24V Supply',
          x: 120,
          y: 220,
          width: 68,
          height: 60,
          rotation: 0,
          properties: { voltage: 24, running: true },
        },
        {
          id: 'sw1',
          type: 'switch_toggle',
          name: 'Enable Switch S1',
          x: 260,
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
          x: 260,
          y: 280,
          width: 80,
          height: 48,
          rotation: 0,
          properties: { actuated: false },
        },
        {
          id: 'and1',
          type: 'and_gate',
          name: 'Safety AND Gate',
          x: 420,
          y: 216,
          width: 84,
          height: 56,
          rotation: 0,
          properties: {},
        },
        {
          id: 'lamp1',
          type: 'lamp',
          name: 'Run Indicator Lamp',
          x: 580,
          y: 216,
          width: 64,
          height: 56,
          rotation: 0,
          properties: {},
        },
        {
          id: 'gnd1',
          type: 'ground',
          name: '0V GND',
          x: 680,
          y: 300,
          width: 56,
          height: 48,
          rotation: 0,
          properties: {},
        },
      ],
      [
        ['dc1', '+', 'sw1', '1'],
        ['dc1', '+', 'sw2', '1'],
        ['dc1', '-', 'gnd1', 'G'],
        ['sw1', '2', 'and1', 'A'],
        ['sw2', '2', 'and1', 'B'],
        ['and1', 'Y', 'lamp1', 'A'],
        ['lamp1', 'K', 'gnd1', 'G'],
      ]
    ),
  },
];
