import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { CircuitData } from '../types/circuit';
import {
  detectKiCadJunctions,
  exportCircuitToKiCadSch,
  getKiCadPinWorldPos,
  importKiCadSchematic,
  snapToKiCadGrid,
} from '../core/ecad/kicadBridge';
import {
  exportCircuitToSpiceNetlist,
  importSpiceNetlistToCircuit,
  parseSpiceNetlist,
} from '../core/ecad/spiceBridge';
import {
  exportCircuitToEdif,
  importEdifToCircuit,
  toEdifName,
} from '../core/ecad/edifExporter';
import { EcadInteropModal } from '../components/EcadInteropModal';

const ELECTRO_PNEUMATIC_PLC_CIRCUIT: CircuitData = {
  name: 'Electro-Pneumatic PLC Solenoid Bench',
  mode: 'master',
  components: [
    // Pure pneumatic cylinder — MUST be filtered out at the Tag Boundary
    {
      id: 'cyl1',
      type: 'pneu_cylinder_double',
      name: 'Cylinder A1',
      x: 500,
      y: 80,
      width: 120,
      height: 52,
      rotation: 0,
      properties: { tag: 'A1' },
    },
    // Electrical & PLC subgraph
    {
      id: 'pwr24',
      type: 'rail_24v',
      name: '+24V Rail',
      x: 80,
      y: 60,
      width: 120,
      height: 28,
      rotation: 0,
      properties: {},
    },
    {
      id: 'sw1',
      type: 'switch_push',
      name: 'Start S1',
      x: 200,
      y: 120,
      width: 60,
      height: 40,
      rotation: 0,
      properties: { tag: 'S1' },
    },
    {
      id: 'plc1',
      type: 'plc_8i8o',
      name: 'PLC 8I/8O',
      x: 340,
      y: 220,
      width: 280,
      height: 100,
      rotation: 0,
      properties: { tag: 'PLC1' },
    },
    {
      id: 'sol1',
      type: 'solenoid',
      name: 'Solenoid Y1',
      x: 520,
      y: 340,
      width: 56,
      height: 44,
      rotation: 0,
      properties: { tag: 'Y1', coil_resistance: 120 },
    },
    {
      id: 'lamp1',
      type: 'lamp',
      name: 'Status Lamp H1',
      x: 620,
      y: 340,
      width: 48,
      height: 48,
      rotation: 0,
      properties: { tag: 'H1' },
    },
    {
      id: 'gnd0',
      type: 'rail_0v',
      name: '0V GND Rail',
      x: 200,
      y: 440,
      width: 120,
      height: 28,
      rotation: 0,
      properties: {},
    },
  ],
  connections: [
    {
      id: 'c1',
      from_component: 'pwr24',
      from_port: 'T1',
      to_component: 'sw1',
      to_port: '1',
      points: [],
    },
    {
      id: 'c2',
      from_component: 'pwr24',
      from_port: 'T2',
      to_component: 'plc1',
      to_port: '24V',
      points: [],
    },
    {
      id: 'c3',
      from_component: 'sw1',
      from_port: '2',
      to_component: 'plc1',
      to_port: 'I0.0',
      points: [],
    },
    {
      id: 'c4',
      from_component: 'plc1',
      from_port: 'Q0.0',
      to_component: 'sol1',
      to_port: 'A',
      points: [],
    },
    {
      id: 'c5',
      from_component: 'plc1',
      from_port: 'Q0.1',
      to_component: 'lamp1',
      to_port: 'A',
      points: [],
    },
    {
      id: 'c6',
      from_component: 'sol1',
      from_port: 'K',
      to_component: 'gnd0',
      to_port: 'T1',
      points: [],
    },
    {
      id: 'c7',
      from_component: 'lamp1',
      from_port: 'K',
      to_component: 'gnd0',
      to_port: 'T2',
      points: [],
    },
    {
      id: 'c8',
      from_component: 'plc1',
      from_port: '0V',
      to_component: 'gnd0',
      to_port: 'T3',
      points: [],
    },
  ],
};

describe('ECAD Interoperability Bridges (KiCad 8/9, Multisim SPICE, Proteus EDIF 2.0)', () => {
  it('enforces KiCad 2.54mm grid snapping, Y-up to Y-down pin flip, and T-junction detection', () => {
    expect(snapToKiCadGrid(5.0)).toBe(5.08);
    expect(snapToKiCadGrid(2.54 * 10 + 0.1)).toBe(25.4);

    // Pin at local (0, +5.08) in Y-UP symbol space must map to (100, 100 - 5.08) in Y-DOWN sheet space
    const world0 = getKiCadPinWorldPos(100, 100, 0, {
      portId: 'A',
      number: '1',
      name: 'A1',
      x: 0,
      y: 5.08,
      angle: 270,
      length: 2.54,
      elecType: 'passive',
    });
    expect(world0).toEqual({ x: 100, y: 94.92 });

    // T-junction: vertical wire terminates on interior of horizontal wire
    const junctions = detectKiCadJunctions([
      { x1: 50.8, y1: 50.8, x2: 101.6, y2: 50.8 },
      { x1: 76.2, y1: 50.8, x2: 76.2, y2: 76.2 },
    ]);
    expect(junctions).toEqual([{ x: 76.2, y: 50.8 }]);
  });

  it('exports valid self-contained KiCad 8/9 .kicad_sch filtering fluid parts and round-trips cleanly', () => {
    const exp = exportCircuitToKiCadSch(ELECTRO_PNEUMATIC_PLC_CIRCUIT, {
      includePwrFlags: true,
    });

    expect(exp.filteredFluidCount).toBe(1);
    expect(exp.symbolCount).toBe(6);
    expect(exp.wireSegmentCount).toBeGreaterThan(0);
    expect(exp.content).toContain('(kicad_sch');
    expect(exp.content).toContain('(version 20231120)');
    expect(exp.content).toContain('(lib_symbols');
    expect(exp.content).toContain('"FluidSim:PLC_8I8O"');
    expect(exp.content).toContain('"FluidSim:Solenoid_Coil"');
    expect(exp.content).toContain('"power:PWR_FLAG"');
    expect(exp.content).toContain('(instances');
    expect(exp.content).not.toContain('pneu_cylinder_double');

    // Full round-trip back into RoboSim
    const imp = importKiCadSchematic(exp.content);
    expect(imp.componentCount).toBe(6);
    expect(imp.connectionCount).toBeGreaterThan(0);
    expect(imp.circuit.components.some((c) => c.type === 'plc_8i8o')).toBe(true);
    expect(imp.circuit.components.some((c) => c.type === 'solenoid')).toBe(true);
  });

  it('exports Multisim-compatible SPICE .cir with inductive solenoid model and imports with 2D auto-layout', () => {
    const exp = exportCircuitToSpiceNetlist(ELECTRO_PNEUMATIC_PLC_CIRCUIT, {
      inductiveSolenoidModel: true,
      includeDeviceModels: true,
    });

    expect(exp.filteredFluidCount).toBe(1);
    expect(exp.content).toContain('V_RAIL24');
    expect(exp.content).toContain('R_Y1');
    expect(exp.content).toContain('L_Y1');
    expect(exp.content).toContain('100m');
    expect(exp.content).toContain('ROBOSIM_PLC_8I8O');
    expect(exp.content).toContain('.END');

    const parsed = parseSpiceNetlist(`
* Multisim RC + Solenoid Flyback Test
V1 VCC 0 DC 24V
R1 VCC N001 1k
C1 N001 0 10u
L_Y1 N001 0 100m
D1 0 N001 D1N4148
.END
`);
    expect(parsed.length).toBe(5);
    expect(parsed.map((e) => e.kind)).toEqual([
      'voltage_source',
      'resistor',
      'capacitor',
      'inductor',
      'diode',
    ]);

    const imp = importSpiceNetlistToCircuit(`
* Multisim RC + Solenoid Flyback Test
V1 VCC 0 DC 24V
R1 VCC N001 1k
L_Y1 N001 0 100m
D1 0 N001 D1N4148
.END
`);
    // 4 elements + auto-inserted GND symbol for SPICE node '0'
    expect(imp.componentCount).toBe(5);
    expect(imp.circuit.components.some((c) => c.type === 'ground')).toBe(true);
    expect(imp.circuit.components.some((c) => c.type === 'solenoid')).toBe(true);
    expect(imp.connectionCount).toBeGreaterThanOrEqual(4);
  });

  it('exports Proteus OrCAD-compatible EDIF 2.0.0 .edf with strict identifier escaping & Union-Find nets and round-trips cleanly', () => {
    // Strict EDIF identifier escaping check
    expect(toEdifName('+24V')).toEqual({ id: '&_24V', decl: '(rename &_24V "+24V")' });
    expect(toEdifName('1S1')).toEqual({ id: '&1S1', decl: '(rename &1S1 "1S1")' });
    expect(toEdifName('I0.0')).toEqual({ id: 'I0_0', decl: '(rename I0_0 "I0.0")' });
    expect(toEdifName('VCC_24V')).toEqual({ id: 'VCC_24V', decl: 'VCC_24V' });

    const exp = exportCircuitToEdif(ELECTRO_PNEUMATIC_PLC_CIRCUIT);
    expect(exp.filteredFluidCount).toBe(1);
    expect(exp.instanceCount).toBe(6);
    expect(exp.netCount).toBeGreaterThanOrEqual(4);
    expect(exp.content).toContain('(edifVersion 2 0 0)');
    expect(exp.content).toContain('(scale distance 1 (e 254 -6) (unit DISTANCE))');
    expect(exp.content).toContain('(library PARTS_LIB');
    expect(exp.content).toContain('(cell PLC_8I8O');
    expect(exp.content).toContain('(cell SOLENOID_COIL');
    expect(exp.content).toContain('(net VCC_24V');
    expect(exp.content).toContain('(net GND');

    // Round-trip EDIF 2.0 import back into RoboSim
    const imp = importEdifToCircuit(exp.content);
    expect(imp.componentCount).toBe(6);
    expect(imp.connectionCount).toBeGreaterThan(0);
    expect(imp.circuit.components.some((c) => c.type === 'plc_8i8o')).toBe(true);
  });

  it('renders EcadInteropModal cleanly across Export, Import, and Matrix tabs', () => {
    const htmlExport = renderToStaticMarkup(
      React.createElement(EcadInteropModal, {
        open: true,
        initialTab: 'export',
        circuitName: ELECTRO_PNEUMATIC_PLC_CIRCUIT.name ?? 'Test',
        components: ELECTRO_PNEUMATIC_PLC_CIRCUIT.components,
        connections: ELECTRO_PNEUMATIC_PLC_CIRCUIT.connections,
        onClose: () => {},
        onImportCircuit: () => {},
      })
    );
    expect(htmlExport).toContain('data-testid="ecad-interop-modal"');
    expect(htmlExport).toContain('data-testid="ecad-panel-export"');
    expect(htmlExport).toContain('KiCad 8 / 9 Schematic');
    expect(htmlExport).toContain('Multisim / SPICE Netlist');
    expect(htmlExport).toContain('Proteus EDIF 2.0.0');

    const htmlMatrix = renderToStaticMarkup(
      React.createElement(EcadInteropModal, {
        open: true,
        initialTab: 'matrix',
        circuitName: 'Test',
        components: [],
        connections: [],
        onClose: () => {},
        onImportCircuit: () => {},
      })
    );
    expect(htmlMatrix).toContain('data-testid="ecad-panel-matrix"');
    expect(htmlMatrix).toContain('kicad-cli sch erc');
  });
});
