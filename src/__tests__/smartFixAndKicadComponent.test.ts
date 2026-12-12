import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { validateCircuit } from '../engine/validator';
import { applyAllSmartFixes, applySmartFix } from '../engine/smartFix';
import { summarizeCircuitValidation } from '../hooks/useCircuitValidation';
import {
  buildKiCadImportThumbnailSvg,
  createLibraryPresetsFromKiCadImport,
  importKiCadSchematic,
} from '../core/ecad/kicadBridge';
import {
  buildSnapshotThumbnailDataUri,
  instantiateSubcircuitAtPoint,
  parsePartSnapshotsJson,
} from '../utils/partSnapshots';
import { FluidSimEngine } from '../engine/simulation';
import { EcadInteropModal } from '../components/EcadInteropModal';
import { SymbolLibraryPanel } from '../components/SymbolLibraryPanel';
import { CircuitComponent, CircuitConnection } from '../types/circuit';
import { SYMBOL_MAP } from '../symbols/catalog';

function makeComp(
  id: string,
  type: string,
  name: string,
  x = 120,
  y = 120,
  properties: Record<string, number | string | boolean> = {}
): CircuitComponent {
  const def = SYMBOL_MAP[type];
  const [w, h] = def?.defaultSize ?? [80, 60];
  return {
    id,
    type,
    name,
    x,
    y,
    width: w,
    height: h,
    rotation: 0,
    properties: { ...(def?.defaults ?? {}), ...properties },
  };
}

describe('Circuit Diagnostics Smart Fix Engine', () => {
  it('suggests and applies Smart Fixes for unconnected pressure sources, valves, and floating actuators', () => {
    const pump = makeComp('p1', 'gear_pump', 'Main Pump', 120, 280);
    const valve = makeComp('v1', 'valve_4_2', 'Dir Valve', 120, 180);
    const cyl = makeComp('c1', 'cylinder_double', 'Lift Cylinder', 120, 80);

    const initialSummary = summarizeCircuitValidation([pump, valve, cyl], [], 'hydraulic');
    expect(initialSummary.errorCount).toBeGreaterThanOrEqual(3);
    expect(initialSummary.fixableCount).toBe(initialSummary.results.length);

    for (const res of initialSummary.results) {
      expect(res.smartFix).toBeDefined();
      expect(res.smartFix?.kind).toBe('connect_unconnected_port');
    }

    const batch = applyAllSmartFixes([pump, valve, cyl], [], 'hydraulic', 20);
    expect(batch.fixedCount).toBeGreaterThan(0);

    const afterSummary = summarizeCircuitValidation(
      batch.components,
      batch.connections,
      'hydraulic'
    );
    expect(afterSummary.errorCount).toBe(0);
    expect(afterSummary.isValid).toBe(true);
  });

  it('repairs incompatible cross-domain port coupling and hydraulic/pneumatic medium mismatches', () => {
    const pump = makeComp('p1', 'gear_pump', 'Hyd Pump', 100, 260);
    const hydCyl = makeComp('c1', 'cylinder_double', 'Hyd Cyl', 100, 100);
    const resistor = makeComp('r1', 'resistor', 'R1', 280, 260);

    // Invalid cross-domain connection: fluid pump P wired to electrical resistor port '1'
    const crossConn: CircuitConnection = {
      id: 'w_cross',
      from_component: 'p1',
      from_port: 'P',
      to_component: 'r1',
      to_port: '1',
      points: [
        { x: 140, y: 260 },
        { x: 280, y: 260 },
      ],
    };

    const crossResults = validateCircuit([pump, hydCyl, resistor], [crossConn], 'hydraulic');
    const crossErr = crossResults.find((r) => r.connId === 'w_cross');
    expect(crossErr).toBeDefined();
    expect(crossErr?.smartFix?.kind).toBe('reroute_compatible_port');

    const fixedCross = applySmartFix(
      [pump, hydCyl, resistor],
      [crossConn],
      crossErr!,
      'hydraulic'
    );
    expect(fixedCross.applied).toBe(true);
    // Re-routed from incompatible resistor to compatible hydraulic cylinder
    expect(fixedCross.connections[0].to_component).toBe('c1');

    // Fluid medium mismatch: hydraulic pump wired to pneumatic double-acting cylinder
    const pneuCyl = makeComp('pc1', 'pneu_cylinder_double', 'Pneu Cyl', 100, 100);
    const mismatchConn: CircuitConnection = {
      id: 'w_mismatch',
      from_component: 'p1',
      from_port: 'P',
      to_component: 'pc1',
      to_port: 'A',
      points: [
        { x: 140, y: 260 },
        { x: 130, y: 160 },
      ],
    };

    const mismatchResults = validateCircuit([pump, pneuCyl], [mismatchConn], 'hydraulic');
    const mismatchErr = mismatchResults.find((r) => r.connId === 'w_mismatch');
    expect(mismatchErr).toBeDefined();
    expect(mismatchErr?.smartFix?.kind).toBe('convert_medium_component');

    const fixedMedium = applySmartFix(
      [pump, pneuCyl],
      [mismatchConn],
      mismatchErr!,
      'hydraulic'
    );
    expect(fixedMedium.applied).toBe(true);
    const convertedCyl = fixedMedium.components.find((c) => c.id === 'pc1');
    expect(convertedCyl?.type).toBe('cylinder_double');
  });

  it('repairs 3-wire industrial sensor missing +24V, 0V, and OUT connections', () => {
    const rail24 = makeComp('r24', 'rail_24v', '+24V Rail', 200, 100);
    const sensor = makeComp('s1', 'inductive_sensor', 'Prox B1', 200, 200);
    const partialWire: CircuitConnection = {
      id: 'w_s1_pos',
      from_component: 'r24',
      from_port: 'T1',
      to_component: 's1',
      to_port: '+',
      points: [
        { x: 200, y: 132 },
        { x: 200, y: 200 },
      ],
    };
    const results = validateCircuit([rail24, sensor], [partialWire], 'electrical');
    const sensorErr = results.find((r) => r.compId === 's1');
    expect(sensorErr).toBeDefined();
    expect(sensorErr?.smartFix?.kind).toBe('supply_sensor_rails');

    const fixed = applySmartFix([rail24, sensor], [partialWire], sensorErr!, 'electrical');
    expect(fixed.applied).toBe(true);

    const postResults = validateCircuit(fixed.components, fixed.connections, 'electrical');
    expect(postResults.filter((r) => r.compId === 's1')).toHaveLength(0);
  });

  it('repairs invalid port labels, pump-to-tank direct short, and injected component faults', () => {
    const pump = makeComp('p1', 'gear_pump', 'Pump 1', 120, 260, {
      fault_mode: 'stuck',
    });
    const tank = makeComp('t1', 'tank', 'Tank 1', 260, 260);

    // 1) Invalid port label
    const badPortConn: CircuitConnection = {
      id: 'w_bad_port',
      from_component: 'p1',
      from_port: 'NON_EXISTENT_PORT',
      to_component: 't1',
      to_port: 'T',
      points: [],
    };
    const badPortResults = validateCircuit([pump, tank], [badPortConn], 'hydraulic');
    const portErr = badPortResults.find((r) => r.connId === 'w_bad_port');
    expect(portErr?.smartFix?.kind).toBe('repair_invalid_port');

    const repairedPort = applySmartFix([pump, tank], [badPortConn], portErr!, 'hydraulic');
    expect(repairedPort.applied).toBe(true);
    expect(repairedPort.connections[0].from_port).toBe('P');

    // 2) Now pump is connected directly to tank with no load + has active fault_mode: 'stuck'
    const batch = applyAllSmartFixes(
      repairedPort.components,
      repairedPort.connections,
      'hydraulic'
    );
    expect(batch.fixedCount).toBeGreaterThanOrEqual(2);
    const finalResults = validateCircuit(batch.components, batch.connections, 'hydraulic');
    expect(finalResults.filter((r) => r.level === 'error')).toHaveLength(0);
    expect(batch.components.find((c) => c.id === 'p1')?.properties.fault_mode).toBe('none');
  });
});

describe('KiCad Design Import as Reusable Component & Subcircuit Verification', () => {
  const KICAD_DRIVER_SCH = `(kicad_sch
    (version 20231120)
    (generator "kicad_unit_test")
    (paper "A4")
    (title_block (title "KiCad 24V Valve Driver Module"))
    (wire (pts (xy 50.8 38.1) (xy 60.96 38.1)))
    (wire (pts (xy 71.12 38.1) (xy 81.28 38.1)))
    (wire (pts (xy 81.28 48.26) (xy 81.28 55.88)))
    (symbol (lib_id "power:+24V") (at 50.8 38.1 0) (unit 1)
      (property "Reference" "#PWR01" (at 50.8 35.56 0))
      (property "Value" "+24V" (at 50.8 40.64 0))
    )
    (symbol (lib_id "Switch:SW_Push") (at 66.04 38.1 0) (unit 1)
      (property "Reference" "S1" (at 66.04 33.02 0))
      (property "Value" "Start" (at 66.04 43.18 0))
    )
    (symbol (lib_id "FluidSim:Solenoid_Coil") (at 81.28 43.18 0) (unit 1)
      (property "Reference" "Y1" (at 81.28 38.1 0))
      (property "Value" "Y1" (at 81.28 48.26 0))
    )
    (symbol (lib_id "power:GND") (at 81.28 55.88 0) (unit 1)
      (property "Reference" "#PWR02" (at 81.28 53.34 0))
      (property "Value" "GND" (at 81.28 58.42 0))
    )
  )`;

  it('imports a KiCad schematic, creates reusable Symbol Library component presets with SVG thumbnails, and places & simulates the subcircuit', () => {
    const imported = importKiCadSchematic(KICAD_DRIVER_SCH);
    expect(imported.componentCount).toBe(4);
    expect(imported.connectionCount).toBeGreaterThanOrEqual(3);
    expect(imported.fidelitySummary.exactCount).toBe(4);

    // Generate SVG thumbnail and library presets
    const thumbSvg = buildKiCadImportThumbnailSvg(imported.circuit, imported.circuit.name);
    expect(thumbSvg).toContain('<svg');
    expect(buildSnapshotThumbnailDataUri(thumbSvg)).toContain('data:image/svg+xml');

    const presets = createLibraryPresetsFromKiCadImport(imported);
    expect(presets.length).toBeGreaterThanOrEqual(2);
    const modulePreset = presets[0];
    expect(modulePreset.name).toContain('KiCad 24V Valve Driver Module (KiCad Module)');
    expect(modulePreset.subcircuit).toBeDefined();
    expect(modulePreset.subcircuit?.components).toHaveLength(4);

    // Round-trip through JSON storage parser
    const roundTripped = parsePartSnapshotsJson(JSON.parse(JSON.stringify(presets)));
    expect(roundTripped).toHaveLength(presets.length);
    expect(roundTripped[0].subcircuit?.components).toHaveLength(4);

    // Instantiate the saved KiCad module into an existing schematic at (400, 300)
    const existingRes = makeComp('r_existing', 'resistor', 'R_EXISTING', 80, 80);
    const placed = instantiateSubcircuitAtPoint(
      roundTripped[0].subcircuit!,
      { x: 400, y: 300 },
      [existingRes],
      [],
      20,
      true
    );
    expect(placed.components).toHaveLength(5);
    expect(placed.addedCompIds).toHaveLength(4);
    expect(placed.addedConnIds.length).toBeGreaterThanOrEqual(3);

    // Verify the imported KiCad subcircuit simulates cleanly in FluidSimEngine
    const engine = new FluidSimEngine();
    const snap = engine.step(placed.components, placed.connections);
    expect(snap.time).toBeGreaterThan(0);

    // Render SymbolLibraryPanel with the imported KiCad presets
    const libHtml = renderToStaticMarkup(
      React.createElement(SymbolLibraryPanel, {
        activeTool: 'select',
        onSelectTool: () => {},
        activeDomain: 'all',
        activeSymbolId: null,
        onSelectSymbol: () => {},
        simRunning: false,
        partSnapshots: roundTripped,
      })
    );
    expect(libHtml).toContain(`part-snapshot-card-${roundTripped[0].id}`);

    // Render EcadInteropModal Import tab
    const modalHtml = renderToStaticMarkup(
      React.createElement(EcadInteropModal, {
        open: true,
        initialTab: 'import',
        circuitName: 'Demo',
        components: [existingRes],
        connections: [],
        onClose: () => {},
        onImportCircuit: () => {},
        onAppendCircuit: () => {},
        onSaveAsLibraryPresets: () => {},
      })
    );
    expect(modalHtml).toContain('ecad-load-sample-kicad');
  });
});
