import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { CircuitData } from '../types/circuit';
import {
  detectKiCadJunctions,
  exportCircuitToKiCadSch,
  exportPcbLayoutToKiCadPcb,
  getKiCadPinWorldPos,
  importKiCadPcb,
  importKiCadSchematic,
  snapToKiCadGrid,
} from '../core/ecad/kicadBridge';
import {
  buildPcbLayoutFromCircuit,
  createDefaultPcbBoardConfig,
} from '../engine/ultiboardPcbEngine';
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
import {
  detectEcadFormat,
  isEcadFileName,
  parseEcadFileContent,
} from '../core/ecad/ecadFileImport';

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

    // Full round-trip back into MechaSim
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

    // Round-trip EDIF 2.0 import back into MechaSim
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
    expect(htmlExport).toContain('KiCad 8 / 9 2-Layer PCB');
    expect(htmlExport).toContain('Multisim / SPICE Netlist');
    expect(htmlExport).toContain('Proteus EDIF 2.0.0');
    expect(htmlExport).toContain('data-testid="ecad-download-export-btn"');
    expect(htmlExport).toContain('data-testid="ecad-toggle-export-preview-btn"');
    expect(htmlExport).not.toContain('data-testid="ecad-export-preview"');

    const htmlImport = renderToStaticMarkup(
      React.createElement(EcadInteropModal, {
        open: true,
        initialTab: 'import',
        circuitName: 'Test',
        components: [],
        connections: [],
        onClose: () => {},
        onImportCircuit: () => {},
      })
    );
    expect(htmlImport).toContain('data-testid="ecad-panel-import"');
    expect(htmlImport).toContain('data-testid="ecad-dropzone"');
    expect(htmlImport).toContain('data-testid="ecad-upload-file-btn"');
    expect(htmlImport).toContain('data-testid="ecad-toggle-raw-import-btn"');
    expect(htmlImport).not.toContain('data-testid="ecad-import-textarea"');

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

  it('imports native KiCad 8 .kicad_sch files with embedded lib_symbols pins, net labels, shared power rails, and T-junctions', () => {
    const nativeKiCadSch = `(kicad_sch
  (version 20231120)
  (generator "eeschema")
  (title_block (title "KiCad Native RC Filter"))
  (lib_symbols
    (symbol "Device:R"
      (symbol "R_1_1"
        (pin passive line (at 0 3.81 270) (length 1.27) (name "~") (number "1"))
        (pin passive line (at 0 -3.81 90) (length 1.27) (name "~") (number "2"))
      )
    )
    (symbol "Device:C"
      (symbol "C_1_1"
        (pin passive line (at 0 3.81 270) (length 1.27) (name "~") (number "1"))
        (pin passive line (at 0 -3.81 90) (length 1.27) (name "~") (number "2"))
      )
    )
    (symbol "power:GND"
      (power)
      (symbol "GND_0_1"
        (pin power_in line (at 0 0 90) (length 0) (name "GND") (number "1"))
      )
    )
  )
  (symbol (lib_id "Device:R") (at 100 100 0)
    (property "Reference" "R1")
    (property "Value" "10k")
  )
  (symbol (lib_id "Device:C") (at 130 100 0)
    (property "Reference" "C1")
    (property "Value" "100n")
  )
  (symbol (lib_id "power:GND") (at 100 110 0)
    (property "Reference" "#PWR01")
    (property "Value" "GND")
  )
  (symbol (lib_id "power:GND") (at 130 110 0)
    (property "Reference" "#PWR02")
    (property "Value" "GND")
  )
  (wire (pts (xy 100 96.19) (xy 115 96.19)))
  (label "VOUT" (at 115 96.19 0))
  (wire (pts (xy 125 96.19) (xy 130 96.19)))
  (label "VOUT" (at 125 96.19 0))
  (wire (pts (xy 100 103.81) (xy 100 110)))
  (wire (pts (xy 130 103.81) (xy 130 110)))
)`;

    const imp = importKiCadSchematic(nativeKiCadSch);
    expect(imp.circuit.name).toBe('KiCad Native RC Filter');
    // R1, C1, plus 2 GND symbols
    expect(imp.componentCount).toBe(4);
    expect(imp.circuit.components.some((c) => c.type === 'resistor' && c.name.startsWith('R1'))).toBe(true);
    expect(imp.circuit.components.some((c) => c.type === 'capacitor' && c.name.startsWith('C1'))).toBe(true);
    // VOUT label bridges R1 pin 1 to C1 pin 1, and shared GND power net bridges bottom pins
    expect(imp.connectionCount).toBeGreaterThanOrEqual(2);
    const hasR1ToC1 = imp.circuit.connections.some((conn) => {
      const a = imp.circuit.components.find((c) => c.id === conn.from_component)?.name ?? '';
      const b = imp.circuit.components.find((c) => c.id === conn.to_component)?.name ?? '';
      return (a.startsWith('R1') && b.startsWith('C1')) || (a.startsWith('C1') && b.startsWith('R1'));
    });
    expect(hasR1ToC1).toBe(true);
  });

  it('exports valid KiCad 8/9 .kicad_pcb board files and imports them back with footprints, traces, vias, and DRC', () => {
    const cfg = createDefaultPcbBoardConfig('RoundTrip_Board');
    const layout = buildPcbLayoutFromCircuit(
      [
        { id: 'r1', type: 'resistor', name: 'R1', x: 100, y: 100, width: 64, height: 48, rotation: 0, properties: {} },
        { id: 'v1', type: 'dc_supply', name: 'V1', x: 240, y: 100, width: 64, height: 48, rotation: 0, properties: {} },
      ],
      [
        { id: 'w1', from_component: 'r1', from_port: '1', to_component: 'v1', to_port: '+', points: [] },
        { id: 'w2', from_component: 'r1', from_port: '2', to_component: 'v1', to_port: '-', points: [] },
      ],
      { ...cfg, excludeFluidComponents: true }
    );

    const kicadPcbExport = exportPcbLayoutToKiCadPcb(layout);
    expect(kicadPcbExport.filename).toBe('RoundTrip_Board.kicad_pcb');
    expect(kicadPcbExport.content).toContain('(kicad_pcb');
    expect(kicadPcbExport.content).toContain('(version 20240108)');
    expect(kicadPcbExport.content).toContain('(layer "Edge.Cuts")');
    expect(kicadPcbExport.content).toContain('(footprint ');
    expect(kicadPcbExport.content).toContain('(segment ');

    const expectedSegmentCount = layout.traces.reduce(
      (acc, trk) => acc + Math.max(0, trk.points.length - 1),
      0
    );
    const imported = importKiCadPcb(kicadPcbExport.content, 'RoundTrip_Board');
    expect(imported.footprintCount).toBe(layout.footprints.length);
    expect(imported.traceCount).toBe(expectedSegmentCount);
    expect(imported.viaCount).toBe(layout.vias.length);
    expect(imported.layout.config.widthMm).toBeCloseTo(layout.config.widthMm, 1);
    expect(imported.layout.config.heightMm).toBeCloseTo(layout.config.heightMm, 1);
    expect(imported.layout.drc.totalTraceLengthMm).toBeGreaterThan(0);

    // Also test a minimal hand-crafted native KiCad 8 .kicad_pcb file with rotated SMD pads & vias
    const nativePcb = `(kicad_pcb
  (version 20240108)
  (generator "pcbnew")
  (net 0 "")
  (net 1 "VCC")
  (net 2 "GND")
  (gr_rect (start 10 20) (end 90 70) (layer "Edge.Cuts"))
  (footprint "Resistor_SMD:R_0805" (layer "F.Cu") (at 30 40 90)
    (property "Reference" "R1")
    (property "Value" "4.7k")
    (pad "1" smd roundrect (at -1.0035 0) (size 0.5035 0.7) (solder_mask_margin 0.05) (layers "F.Cu" "F.Mask") (net 1 "VCC"))
    (pad "2" smd roundrect (at 1.0 0) (size 1.0 1.2) (layers "F.Cu" "F.Mask") (net 2 "GND"))
  )
  (footprint "LED_THT:LED_D5.0mm" (layer "F.Cu") (at 60 40 0)
    (property "Reference" "D1")
    (property "Value" "RED")
    (pad "1" thru_hole circle (at -1.27 0) (size 1.8 1.8) (drill 0.9) (layers "*.Cu") (net 1 "VCC"))
    (pad "2" thru_hole rect (at 1.27 0) (size 1.8 1.8) (drill 0.9) (layers "*.Cu") (net 2 "GND"))
  )
  (segment (start 30 39) (end 58.73 40) (width 0.35) (layer "F.Cu") (net 1))
  (segment (start 30 41) (end 61.27 40) (width 0.35) (layer "B.Cu") (net 2))
  (via (at 45 40) (size 0.8) (drill 0.4) (layers "F.Cu" "B.Cu") (net 2))
)`;
    const nativeImp = importKiCadPcb(nativePcb, 'Native_KiCad_Test');
    expect(nativeImp.layout.config.widthMm).toBeCloseTo(80, 1);
    expect(nativeImp.layout.config.heightMm).toBeCloseTo(50, 1);
    expect(nativeImp.footprintCount).toBe(2);
    expect(nativeImp.traceCount).toBe(2);
    expect(nativeImp.viaCount).toBe(1);
    expect(nativeImp.netCount).toBe(2);
    expect(nativeImp.layout.fabricationBlockers).toContainEqual(expect.stringContaining('Round-rectangle KiCad pad'));
    const missingDrills = importKiCadPcb(nativePcb.replaceAll('(drill 0.9)', ''), 'Missing_Drill_Test');
    expect(missingDrills.layout.fabricationBlockers).toContainEqual(expect.stringContaining('Missing drill definition'));
    const missingViaDimensions = importKiCadPcb(nativePcb.replace('(size 0.8) (drill 0.4)', ''), 'Missing_Via_Test');
    expect(missingViaDimensions.layout.fabricationBlockers).toContainEqual(expect.stringContaining('Missing or invalid KiCad via size/drill'));

    // R1 is rotated 90 deg and normalized to origin (10,20) -> center at (20,20), pads along Y axis
    const r1Fp = nativeImp.layout.footprints.find((f) => f.designator === 'R1');
    expect(r1Fp?.pads.length).toBe(2);
    expect(r1Fp?.pads[0].drillMm).toBe(0);
    expect(r1Fp?.pads[0].solderMaskMarginMm).toBe(0.05);
    expect(r1Fp?.pads[0].widthMm).toBe(0.5035);
    expect(r1Fp?.pads[0].heightMm).toBe(0.7);
    expect(r1Fp?.pads[0].yMm).toBe(21.0035);
    expect(Math.abs((r1Fp?.pads[0].yMm ?? 0) - (r1Fp?.pads[1].yMm ?? 0))).toBeCloseTo(2.0, 1);
  });

  it('detects and parses direct ECAD files across .kicad_sch, .kicad_pcb, .cir, and .edf formats', () => {
    expect(isEcadFileName('controller.kicad_sch')).toBe(true);
    expect(isEcadFileName('board.kicad_pcb')).toBe(true);
    expect(isEcadFileName('amp.cir')).toBe(true);
    expect(isEcadFileName('proteus.edf')).toBe(true);
    expect(isEcadFileName('circuit.ct')).toBe(false);

    expect(detectEcadFormat('', 'demo.kicad_pcb')).toBe('kicad_pcb');
    expect(detectEcadFormat('', 'demo.kicad_sch')).toBe('kicad_sch');
    expect(detectEcadFormat('', 'demo.cir')).toBe('spice');
    expect(detectEcadFormat('', 'demo.edf')).toBe('edif');

    const kicadExp = exportCircuitToKiCadSch(ELECTRO_PNEUMATIC_PLC_CIRCUIT);
    const parsedSch = parseEcadFileContent(kicadExp.content, kicadExp.filename);
    expect(parsedSch.kind).toBe('schematic');
    if (parsedSch.kind === 'schematic') {
      expect(parsedSch.componentCount).toBe(6);
    }

    const pcbLayout = buildPcbLayoutFromCircuit(
      [
        { id: 'r1', type: 'resistor', name: 'R1', x: 100, y: 100, width: 64, height: 48, rotation: 0, properties: {} },
        { id: 'v1', type: 'dc_supply', name: 'V1', x: 240, y: 100, width: 64, height: 48, rotation: 0, properties: {} },
      ],
      [
        { id: 'w1', from_component: 'r1', from_port: '1', to_component: 'v1', to_port: '+', points: [] },
        { id: 'w2', from_component: 'r1', from_port: '2', to_component: 'v1', to_port: '-', points: [] },
      ],
      createDefaultPcbBoardConfig('Direct_PCB_Test')
    );
    const kicadPcb = exportPcbLayoutToKiCadPcb(pcbLayout);
    const parsedPcb = parseEcadFileContent(kicadPcb.content, kicadPcb.filename);
    expect(parsedPcb.kind).toBe('pcb');
    if (parsedPcb.kind === 'pcb') {
      expect(parsedPcb.footprintCount).toBeGreaterThan(0);
    }
  });
});
