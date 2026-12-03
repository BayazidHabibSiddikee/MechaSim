import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { CIRCUIT_PRESETS } from '../presets/circuits';
import { buildBoxTriangles } from '../core/cad/stepParser';
import type { ImportedCadModel } from '../core/cad/types';
import type { CircuitComponent, CircuitConnection } from '../types/circuit';
import {
  inspectCadModelConnectivity,
  validateCircuitConnectivityForExport,
} from '../utils/exportValidation';
import { PreExportValidationModal } from '../components/PreExportValidationModal';

function makeCadModel(meshes: ImportedCadModel['meshes'], name = 'CAD_Part'): ImportedCadModel {
  return {
    id: `cad_${name}`,
    name,
    fileName: `${name}.step`,
    sourceApp: 'exchange',
    format: 'step',
    fidelity: 'step_brep_tessellated',
    fileSize: 2048,
    importedAt: '2026-12-03T00:00:00.000Z',
    metadata: {
      software: 'ISO STEP AP214',
      partCount: meshes.length,
      triangleCount: meshes.reduce((sum, m) => sum + Math.floor(m.positions.length / 9), 0),
      edgeCount: 12,
      boundingBox: {
        min: [-100, 0, -40],
        max: [100, 60, 40],
        size: [200, 60, 80],
      },
      notes: [],
    },
    assemblyTree: [{ id: 'root', name, type: 'solid' }],
    meshes,
    transform: { x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0, scale: 1 },
    unitSystem: 'mm',
    materialFinish: 'anodized_aluminum',
    wireframeOverlay: false,
    visible: true,
    linkedComponentId: null,
    kinematicLink: 'static',
  };
}

describe('Pre-export disconnected component validation', () => {
  it('passes cleanly on connected hydraulic preset circuits and ignores portless text_box annotations', () => {
    const preset = CIRCUIT_PRESETS[0];
    const withAnnotation: CircuitComponent[] = [
      ...preset.data.components,
      {
        id: 'note_1',
        type: 'text_box',
        name: 'Title Note',
        x: 40,
        y: 40,
        width: 140,
        height: 40,
        rotation: 0,
        properties: { text: 'Test Sheet' },
      },
    ];

    const report = validateCircuitConnectivityForExport({
      components: withAnnotation,
      connections: preset.data.connections,
      targetKind: 'circuit_file',
      targetLabel: 'hydraulic_press.ct',
    });

    expect(report.hasIssues).toBe(false);
    expect(report.unwiredCount).toBe(0);
    expect(report.clusterCount).toBe(1);
    expect(report.issues).toHaveLength(0);
  });

  it('recognizes electro-pneumatic circuits coupled by solenoid tag as one connected assembly', () => {
    const comps: CircuitComponent[] = [
      {
        id: 'comp_1',
        type: 'compressor',
        name: 'Compressor',
        x: 80,
        y: 300,
        width: 60,
        height: 60,
        rotation: 0,
        properties: {},
      },
      {
        id: 'valve_1',
        type: 'valve_5_2',
        name: '5/2 Valve',
        x: 200,
        y: 260,
        width: 100,
        height: 56,
        rotation: 0,
        properties: { solenoid_a: 'Y1' },
      },
      {
        id: 'psu_1',
        type: 'dc_supply',
        name: '24V PSU',
        x: 420,
        y: 220,
        width: 60,
        height: 60,
        rotation: 0,
        properties: { voltage: 24 },
      },
      {
        id: 'sol_1',
        type: 'solenoid',
        name: 'Solenoid Y1',
        x: 420,
        y: 320,
        width: 60,
        height: 44,
        rotation: 0,
        properties: { tag: 'Y1' },
      },
    ];
    const conns: CircuitConnection[] = [
      {
        id: 'p1',
        from_component: 'comp_1',
        from_port: 'P',
        to_component: 'valve_1',
        to_port: 'P',
        points: [],
      },
      {
        id: 'e1',
        from_component: 'psu_1',
        from_port: '+',
        to_component: 'sol_1',
        to_port: 'A',
        points: [],
      },
    ];

    const report = validateCircuitConnectivityForExport({
      components: comps,
      connections: conns,
      targetKind: '3d_assembly',
      targetLabel: '3D Model (.glb)',
    });

    expect(report.hasIssues).toBe(false);
    expect(report.clusterCount).toBe(1);
  });

  it('flags unwired floating components before circuit or 3D export', () => {
    const preset = CIRCUIT_PRESETS[0];
    const floatingCyl: CircuitComponent = {
      id: 'cyl_floating',
      type: 'cylinder_double',
      name: 'Floating Cylinder 99',
      x: 700,
      y: 200,
      width: 140,
      height: 64,
      rotation: 0,
      properties: {},
    };

    const report = validateCircuitConnectivityForExport({
      components: [...preset.data.components, floatingCyl],
      connections: preset.data.connections,
      targetKind: 'circuit_file',
      targetLabel: 'rig.ct',
    });

    expect(report.hasIssues).toBe(true);
    expect(report.unwiredCount).toBe(1);
    expect(report.issues.some((i) => i.kind === 'unwired_component' && i.componentId === 'cyl_floating')).toBe(
      true
    );
    expect(report.summary).toContain('1 unwired component');
  });

  it('flags multiple disconnected sub-circuits even when every component has at least one wire', () => {
    const comps: CircuitComponent[] = [
      {
        id: 'psu_a',
        type: 'dc_supply',
        name: 'Supply A',
        x: 80,
        y: 120,
        width: 60,
        height: 60,
        rotation: 0,
        properties: { voltage: 24 },
      },
      {
        id: 'res_a',
        type: 'resistor',
        name: 'Resistor A',
        x: 200,
        y: 120,
        width: 64,
        height: 32,
        rotation: 0,
        properties: { resistance_ohm: 100 },
      },
      {
        id: 'psu_b',
        type: 'dc_supply',
        name: 'Supply B',
        x: 80,
        y: 320,
        width: 60,
        height: 60,
        rotation: 0,
        properties: { voltage: 12 },
      },
      {
        id: 'res_b',
        type: 'resistor',
        name: 'Resistor B',
        x: 200,
        y: 320,
        width: 64,
        height: 32,
        rotation: 0,
        properties: { resistance_ohm: 220 },
      },
    ];
    const conns: CircuitConnection[] = [
      {
        id: 'c1',
        from_component: 'psu_a',
        from_port: '+',
        to_component: 'res_a',
        to_port: '1',
        points: [],
      },
      {
        id: 'c2',
        from_component: 'psu_b',
        from_port: '+',
        to_component: 'res_b',
        to_port: '1',
        points: [],
      },
    ];

    const report = validateCircuitConnectivityForExport({
      components: comps,
      connections: conns,
      targetKind: '3d_assembly',
      targetLabel: '3D Model (.glb)',
    });

    expect(report.hasIssues).toBe(true);
    expect(report.unwiredCount).toBe(0);
    expect(report.clusterCount).toBe(2);
    expect(report.issues.some((i) => i.kind === 'disconnected_cluster')).toBe(true);
    expect(report.summary).toContain('2 disconnected sub-circuits');
  });

  it('detects broken connections pointing to missing components or invalid ports', () => {
    const preset = CIRCUIT_PRESETS[0];
    const brokenConn: CircuitConnection = {
      id: 'broken_wire',
      from_component: preset.data.components[0].id,
      from_port: 'NONEXISTENT_PORT',
      to_component: 'missing_comp',
      to_port: 'A',
      points: [],
    };

    const report = validateCircuitConnectivityForExport({
      components: preset.data.components,
      connections: [...preset.data.connections, brokenConn],
      targetKind: 'circuit_file',
      targetLabel: 'broken.ct',
    });

    expect(report.hasIssues).toBe(true);
    expect(report.brokenConnectionCount).toBe(1);
    expect(report.issues.some((i) => i.kind === 'broken_connection')).toBe(true);
  });

  it('allows touching/mating multi-part CAD geometry while flagging floating disconnected 3D shells', () => {
    const base = buildBoxTriangles(-60, 0, -40, 60, 48, 40);
    const bossTouching = buildBoxTriangles(-30, 48, -20, 30, 66, 20);
    const connectedCad = makeCadModel(
      [
        {
          name: 'MatingManifold',
          positions: [...base.positions, ...bossTouching.positions],
        },
      ],
      'ConnectedManifold'
    );

    expect(inspectCadModelConnectivity(connectedCad).disjointPartCount).toBe(1);
    const okReport = validateCircuitConnectivityForExport({
      components: [],
      connections: [],
      cadModels: [connectedCad],
      targetKind: 'cad_model',
      targetLabel: 'ConnectedManifold.glb',
    });
    expect(okReport.hasIssues).toBe(false);

    const leftFloating = buildBoxTriangles(-100, 0, -20, -60, 30, 20);
    const rightFloating = buildBoxTriangles(60, 0, -20, 100, 30, 20);
    const disjointCad = makeCadModel(
      [
        {
          name: 'FloatingAssembly',
          positions: [...leftFloating.positions, ...rightFloating.positions],
        },
      ],
      'FloatingAssembly'
    );

    expect(inspectCadModelConnectivity(disjointCad).disjointPartCount).toBe(2);
    const badReport = validateCircuitConnectivityForExport({
      components: [],
      connections: [],
      cadModels: [disjointCad],
      targetKind: 'cad_model',
      targetLabel: 'FloatingAssembly.glb',
    });
    expect(badReport.hasIssues).toBe(true);
    expect(badReport.disjoint3dPartCount).toBe(2);
    expect(badReport.issues.some((i) => i.kind === 'disconnected_3d_mesh')).toBe(true);
  });

  it('renders PreExportValidationModal with issue details and Cancel & Fix / Export Anyway actions', () => {
    const preset = CIRCUIT_PRESETS[0];
    const report = validateCircuitConnectivityForExport({
      components: [
        ...preset.data.components,
        {
          id: 'float_pump',
          type: 'gear_pump',
          name: 'Spare Pump',
          x: 680,
          y: 400,
          width: 72,
          height: 64,
          rotation: 0,
          properties: {},
        },
      ],
      connections: preset.data.connections,
      targetKind: '3d_assembly',
      targetLabel: '3D Model (.glb)',
    });

    const html = renderToStaticMarkup(
      React.createElement(PreExportValidationModal, {
        open: true,
        report,
        onCancel: () => {},
        onExportAnyway: () => {},
        onInspectComponent: () => {},
      })
    );

    expect(html).toContain('data-testid="pre-export-validation-modal"');
    expect(html).toContain('Disconnected Components Detected');
    expect(html).toContain('3D Model (.glb)');
    expect(html).toContain('Spare Pump is not connected');
    expect(html).toContain('data-testid="pre-export-cancel-btn"');
    expect(html).toContain('Cancel &amp; Fix');
    expect(html).toContain('data-testid="pre-export-proceed-btn"');
    expect(html).toContain('Export Anyway');
  });
});
