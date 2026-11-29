import * as THREE from 'three';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  buildComponentCostingSummary,
  formatUsd,
  resolveComponentUnitCostUsd,
} from '../utils/componentCosting';
import {
  compute3DThermalAppearance,
  evaluateComponentHeatStress,
} from '../utils/heatMap';
import { HeatMapLegendOverlay } from '../components/HeatMapLegendOverlay';
import { DigitalTwinView } from '../components/DigitalTwinView';
import {
  applyRigThermalVisuals,
  buildComponentAssembly3D,
} from '../components/digitalTwin/componentBuilders';
import { TwinMaterialLibrary } from '../components/digitalTwin/materials';
import { CircuitComponent, SimulationSnapshot } from '../types/circuit';

function makeComp(
  id: string,
  type: string,
  name: string,
  properties: Record<string, number | string | boolean> = {}
): CircuitComponent {
  return {
    id,
    type,
    name,
    x: 100,
    y: 100,
    width: 80,
    height: 60,
    rotation: 0,
    properties,
  };
}

describe('Circuit Diagnostics Component Costing Summary (By Name)', () => {
  it('groups and totals component costs according to component name with custom unit_cost overrides', () => {
    const components: CircuitComponent[] = [
      makeComp('r1', 'resistor', 'Load Resistor', { resistance: 100, unit_cost: 1.5 }),
      makeComp('r2', 'resistor', 'Load Resistor', { resistance: 220, unit_cost: 1.5 }),
      makeComp('p1', 'gear_pump', 'Main Pump', { flow_rate: 12 }),
      makeComp('c1', 'cylinder_double', 'Lift Cylinder', {
        bore_diameter: 50,
        stroke_length: 200,
      }),
      makeComp('v1', 'valve_4_3_closed', 'Directional Valve', {
        fault_mode: 'stuck',
      }),
    ];

    const summary = buildComponentCostingSummary(components);

    expect(summary.totalQuantity).toBe(5);
    expect(summary.rows).toHaveLength(4);
    expect(summary.rows.map((r) => r.componentName)).toEqual([
      'Directional Valve',
      'Lift Cylinder',
      'Load Resistor',
      'Main Pump',
    ]);

    const resistorGroup = summary.rows.find((r) => r.componentName === 'Load Resistor');
    expect(resistorGroup).toBeDefined();
    expect(resistorGroup?.quantity).toBe(2);
    expect(resistorGroup?.unitCostUsd).toBe(1.5);
    expect(resistorGroup?.subtotalUsd).toBe(3);
    expect(resistorGroup?.costSource).toBe('custom');

    const valveGroup = summary.rows.find((r) => r.componentName === 'Directional Valve');
    expect(valveGroup?.hasFault).toBe(true);

    const expectedTotal = summary.rows.reduce((acc, r) => acc + r.subtotalUsd, 0);
    expect(summary.totalCostUsd).toBeCloseTo(expectedTotal, 2);
    expect(summary.domainTotals.electrical).toBe(3);
    expect(summary.domainTotals.hydraulic).toBeCloseTo(expectedTotal - 3, 2);
    expect(formatUsd(1234.5)).toBe('$1,234.50');
  });

  it('scales cylinder unit cost deterministically by bore diameter and stroke length', () => {
    const smallCyl = makeComp('c_sm', 'cylinder_double', 'Small Cyl', {
      bore_diameter: 25,
      stroke_length: 100,
    });
    const bigCyl = makeComp('c_lg', 'cylinder_double', 'Large Cyl', {
      bore_diameter: 100,
      stroke_length: 400,
    });

    const smallCost = resolveComponentUnitCostUsd(smallCyl);
    const bigCost = resolveComponentUnitCostUsd(bigCyl);
    expect(bigCost.unitCostUsd).toBeGreaterThan(smallCost.unitCostUsd);
    expect(smallCost.source).toBe('catalog');
  });
});

describe('Heat Map Suffering States & Complete 3D Digital Twin Heat Map', () => {
  it('flags MCU brownouts and injected fault modes as heated/suffering parts', () => {
    const mcu = makeComp('mcu1', 'arduino_uno', 'UNO-1');
    const brownoutStress = evaluateComponentHeatStress(
      mcu,
      {
        energized: false,
        voltage: 3.1,
        currentA: 0.08,
        brownout: true,
        portPressures: {},
      },
      'master',
      'all'
    );
    expect(brownoutStress.severity).toBe('critical');
    expect(brownoutStress.badgeText).toBe('BROWNOUT');

    const stuckValve = makeComp('v_stuck', 'valve_4_2', 'Stuck Valve', {
      fault_mode: 'stuck',
    });
    const stuckStress = evaluateComponentHeatStress(
      stuckValve,
      {
        energized: true,
        portPressures: { P: 80, A: 80 },
        flowRate: 0,
      },
      'hydraulic',
      'all'
    );
    expect(stuckStress.severity).toBe('critical');
    expect(stuckStress.badgeText).toBe('STUCK');

    const appearanceCritical = compute3DThermalAppearance(stuckStress, 0);
    expect(appearanceCritical.active).toBe(true);
    expect(appearanceCritical.isSuffering).toBe(true);
    expect(appearanceCritical.haloVisible).toBe(true);
    expect(appearanceCritical.emissiveIntensity).toBeGreaterThan(0.9);
    expect(appearanceCritical.badgeText).toBe('STUCK');

    const appearanceIdle = compute3DThermalAppearance(undefined);
    expect(appearanceIdle.active).toBe(false);
    expect(appearanceIdle.emissiveIntensity).toBe(0);
  });

function createHeadlessMaterials(): TwinMaterialLibrary {
  const std = (hex = 0x475569) => new THREE.MeshStandardMaterial({ color: hex });
  const phys = new THREE.MeshPhysicalMaterial();
  const line = new THREE.LineBasicMaterial();
  const dummyTex = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
  return {
    anodizedAluminum: std(0xaab8c9),
    castIron: std(0x334155),
    darkSteel: std(0x1e242c),
    hardChrome: std(0xd9e2ec),
    hydraulicBlue: std(0x1d5fa8),
    safetyAmber: std(0xf59e0b),
    brassFitting: std(0xd4a64a),
    pneumaticCollet: std(0x38bdf8),
    terminalRed: std(0xef4444),
    terminalBlack: std(0x111827),
    sinteredBronze: std(0xb45309),
    matteRubber: std(0x1f2937),
    polycarbonateGlass: phys,
    hydraulicOil: std(0xfbbf24),
    dinRailBody: std(0x64748b),
    selectionAccent: std(0x38bdf8),
    collisionAccent: std(0xef4444),
    collisionWireMat: line,
    collisionMarkerMat: std(0xef4444),
    workbenchTop: std(0x1e293b),
    gaugeDialTex: dummyTex as unknown as THREE.CanvasTexture,
    workbenchTex: dummyTex as unknown as THREE.CanvasTexture,
    dispose: () => {},
  };
}

  it('applies per-rig cloned thermal PBR materials and restores shared base materials on disable', () => {
    const mats = createHeadlessMaterials();
    const baseCastIronHex = mats.castIron.color.getHex();
    const pump = makeComp('p_heat', 'pump', 'Hot Pump', { pressure_max: 150 });
    const valve = makeComp('v_cool', 'valve_4_2', 'Cool Valve');

    const pumpRig = buildComponentAssembly3D(pump, 100, 100, mats);
    const valveRig = buildComponentAssembly3D(valve, 100, 100, mats);

    const hotHeat = evaluateComponentHeatStress(
      pump,
      {
        energized: true,
        portPressures: { P: 120, T: -0.9 },
        pressureA: 120,
        flowRate: 25,
        cavitation: true,
      },
      'hydraulic',
      'all'
    );

    applyRigThermalVisuals(pumpRig, pump.name, hotHeat, true, false, false, 0);

    // Hot pump uses cloned thermal materials & visible ground halo without mutating shared mats
    expect(pumpRig.thermalSlots && pumpRig.thermalSlots.length > 0).toBe(true);
    expect(pumpRig.thermalHalo?.visible).toBe(true);
    expect(mats.castIron.color.getHex()).toBe(baseCastIronHex);

    // Cool valve meshes were never mutated by hot pump
    const valveUsesBase = valveRig.thermalSlots?.every((s) => s.mesh.material === s.baseMat) ?? true;
    expect(valveUsesBase).toBe(true);

    // Disabling Heat Map cleanly restores original base materials and hides thermal halo
    applyRigThermalVisuals(pumpRig, pump.name, hotHeat, false, false, false, 0);
    expect(pumpRig.thermalHalo?.visible).toBe(false);
    expect(pumpRig.thermalSlots?.every((s) => s.mesh.material === s.baseMat)).toBe(true);

    for (const m of pumpRig.ownedMaterials) m.dispose();
    for (const m of valveRig.ownedMaterials) m.dispose();
    mats.dispose();
  });

  it('renders improved HeatMapLegendOverlay in both 2D and 3D placements and 3D Heat dock toggle', () => {
    const r1 = makeComp('r1', 'resistor', 'Heater R1', { resistance: 10, power_rating_w: 1 });
    const snap: SimulationSnapshot = {
      time: 3.4,
      componentStates: {
        r1: {
          energized: true,
          voltage: 12,
          currentA: 1.2,
          powerW: 14.4,
          lossW: 14.4,
          portPressures: {},
        },
      },
      connectionStates: {},
    };

    const htmlLegend3d = renderToStaticMarkup(
      React.createElement(HeatMapLegendOverlay, {
        placement: '3d',
        simMode: 'electrical',
        simTime: 3.4,
        heatMapFocus: 'all',
        activeTierFilter: null,
        severityCounts: { nominal: 0, moderate: 0, elevated: 0, critical: 1 },
        topComponents: [
          {
            compId: 'r1',
            rank: 1,
            name: 'Heater R1',
            type: 'resistor',
            score: 1,
            severity: 'critical',
            domain: 'electrical',
            color: '#991B1B',
            metricText: '14.4/1W',
            detailText: '14.40 W dissipated (rated 1 W · 1440%)',
            pressureBar: 0,
            powerLossW: 14.4,
          },
        ],
        collapsed: false,
        onToggleCollapse: () => {},
        onToggleTierFilter: () => {},
        onSelectComponent: () => {},
      })
    );

    expect(htmlLegend3d).toContain('heatmap-legend-3d');
    expect(htmlLegend3d).toContain('top-3 right-3');
    expect(htmlLegend3d).toContain('3D Thermal &amp; Stress Map');
    expect(htmlLegend3d).toContain('Heated / Suffering Parts');
    expect(htmlLegend3d).toContain('1 hot');
    expect(htmlLegend3d).toContain('Heater R1');

    const html3dView = renderToStaticMarkup(
      React.createElement(DigitalTwinView, {
        components: [r1],
        connections: [],
        selectedCompId: null,
        simSnapshot: snap,
        simRunning: true,
        simMode: 'electrical',
        heatMapEnabled: true,
        heatMapFocus: 'all',
        onToggleHeatMap: () => {},
        onSelectComp: () => {},
        onToggleActuation: () => {},
      })
    );

    expect(html3dView).toContain('toggle-3d-heatmap-btn');
    expect(html3dView).toContain('heatmap-legend-3d');
    expect(html3dView).toContain('Heater R1');
  });
});
