import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  createCircuitNode,
  createDefaultFluidSimProject,
} from '../core/filesystem/projectStore';
import { ProjectExplorerPanel } from '../components/ProjectExplorerPanel';
import { CircuitComponent, CircuitConnection, SimulationSnapshot } from '../types/circuit';
import {
  computeCircuitPowerSummary,
  computeConnectionPolylineLengthPx,
  computeProjectStatistics,
  formatPowerWatts,
  formatWireLengthMeters,
} from '../utils/projectStats';

function makeComp(id: string, type: string, x = 0, y = 0): CircuitComponent {
  return {
    id,
    type,
    name: id,
    x,
    y,
    width: 60,
    height: 40,
    rotation: 0,
    properties: {},
  };
}

describe('Project Explorer Summary Statistics Panel', () => {
  it('computes polyline wire length in px and physical meters accurately', () => {
    const conn: CircuitConnection = {
      id: 'w1',
      from_component: 'a',
      from_port: '1',
      to_component: 'b',
      to_port: '2',
      points: [
        { x: 0, y: 0 },
        { x: 300, y: 0 },
        { x: 300, y: 400 },
      ],
    };
    const px = computeConnectionPolylineLengthPx(conn);
    expect(px).toBeCloseTo(700, 6);

    const connExplicit: CircuitConnection = {
      ...conn,
      length_m: 12.5,
    };
    const project = createDefaultFluidSimProject();
    const res = createCircuitNode(project, 'explicit.ct', {
      name: 'explicit',
      mode: 'hydraulic',
      components: [makeComp('a', 'dc_supply'), makeComp('b', 'lamp')],
      connections: [connExplicit],
    });
    const stats = computeProjectStatistics({ project: res.project });
    // Default project circuit + explicit.ct
    expect(stats.totalWireLengthM).toBeGreaterThanOrEqual(12.5);
  });

  it('aggregates live simulation power without double-counting supplies and loads', () => {
    const comps: CircuitComponent[] = [
      makeComp('psu1', 'dc_supply'),
      makeComp('lamp1', 'lamp'),
      makeComp('pump1', 'gear_pump'),
      makeComp('cyl1', 'double_acting_cyl'),
    ];
    const snapshot: SimulationSnapshot = {
      time: 1.5,
      componentStates: {
        psu1: { portPressures: {}, voltage: 24, currentA: 2, inputPowerW: 52, outputPowerW: 48, lossW: 4 },
        lamp1: { portPressures: {}, voltage: 24, currentA: 2, inputPowerW: 48, outputPowerW: 48 },
        pump1: { portPressures: {}, inputPowerW: 420, outputPowerW: 360, lossW: 60 },
        cyl1: { portPressures: {}, inputPowerW: 360, outputPowerW: 330, lossW: 30 },
      },
      connectionStates: {},
    };

    const power = computeCircuitPowerSummary(comps, snapshot);
    expect(power.hasLiveTelemetry).toBe(true);
    expect(power.electricalPowerW).toBeCloseTo(52, 4);
    expect(power.fluidPowerW).toBeCloseTo(420, 4);
    expect(power.totalPowerW).toBeCloseTo(472, 4);
    expect(power.totalLossW).toBeCloseTo(94, 4);
  });

  it('renders Project Summary panel inside ProjectExplorerPanel with live component, power, and wire length totals', () => {
    const base = createDefaultFluidSimProject();
    const activeComps: CircuitComponent[] = [
      makeComp('psu1', 'dc_supply', 100, 100),
      makeComp('r1', 'resistor', 300, 100),
      makeComp('pump1', 'gear_pump', 100, 260),
    ];
    const activeConns: CircuitConnection[] = [
      {
        id: 'w_elec',
        from_component: 'psu1',
        from_port: '+',
        to_component: 'r1',
        to_port: '1',
        points: [
          { x: 160, y: 120 },
          { x: 310, y: 120 },
        ],
      },
    ];
    const snapshot: SimulationSnapshot = {
      time: 2.0,
      componentStates: {
        psu1: { portPressures: {}, voltage: 24, currentA: 1.5, inputPowerW: 38.4, outputPowerW: 36, lossW: 2.4 },
        r1: { portPressures: {}, voltage: 24, currentA: 1.5, inputPowerW: 36, outputPowerW: 0, lossW: 36 },
        pump1: { portPressures: {}, inputPowerW: 250, outputPowerW: 215, lossW: 35 },
      },
      connectionStates: {},
    };

    const stats = computeProjectStatistics({
      project: base,
      activeComponents: activeComps,
      activeConnections: activeConns,
      simSnapshot: snapshot,
    });

    const noop = () => {};
    const html = renderToStaticMarkup(
      React.createElement(ProjectExplorerPanel, {
        project: base,
        dirtyTabIds: new Set<string>(),
        selectedCadId: null,
        activeComponents: activeComps,
        activeConnections: activeConns,
        simSnapshot: snapshot,
        simRunning: true,
        onOpenCircuit: noop,
        onSelectCad: noop,
        onToggleCadVisibility: noop,
        onCreateCircuit: noop,
        onCreateFolder: noop,
        onRenameNode: noop,
        onDuplicateNode: noop,
        onDeleteNode: noop,
        onOpenCadModal: noop,
        onImportFiles: noop,
        onExportPrj: noop,
        onRenameProject: noop,
        onResetWorkspace: noop,
      })
    );

    expect(html).toContain('data-testid="project-summary-panel"');
    expect(html).toContain('Project Summary');
    expect(html).toContain('Total Components');
    expect(html).toContain('Est. Power');
    expect(html).toContain('Total Wire Length');
    expect(html).toContain('LIVE');
    expect(html).toContain(String(stats.totalComponents));
    expect(html).toContain(formatPowerWatts(stats.power.totalPowerW));
    expect(html).toContain(formatWireLengthMeters(stats.totalWireLengthM));
  });

  it('tracks Created At and Last Modified timestamps for circuit files, supports sorting, and renders them in ProjectExplorerPanel', async () => {
    const {
      DEFAULT_FOLDER_IDS,
      getChildNodes,
      normalizeProjectTimestamps,
      renameFsNode,
    } = await import('../core/filesystem/projectStore');
    const { formatCircuitTimestamp } = await import('../components/ProjectExplorerPanel');

    const base = createDefaultFluidSimProject();
    const res = createCircuitNode(base, 'alpha_valve.ct', {
      name: 'Alpha Valve',
      mode: 'hydraulic',
      components: [],
      connections: [],
    });
    const nodeId = res.nodeId;
    const nowMs = Date.now();
    const olderCreated = new Date(nowMs - 30 * 24 * 60 * 60 * 1000).toISOString();
    const newerUpdated = new Date(nowMs + 60 * 60 * 1000).toISOString();

    const customProject = {
      ...res.project,
      nodes: {
        ...res.project.nodes,
        [nodeId]: {
          ...res.project.nodes[nodeId],
          createdAt: olderCreated,
          updatedAt: newerUpdated,
        },
      },
    };

    // Renaming preserves createdAt while updating updatedAt
    const renamed = renameFsNode(customProject, nodeId, 'alpha_valve_rev2.ct');
    expect(renamed.nodes[nodeId].createdAt).toBe(olderCreated);
    expect(renamed.nodes[nodeId].updatedAt).not.toBe(olderCreated);

    // Legacy normalization backfills missing createdAt from updatedAt
    const legacy = {
      ...customProject,
      nodes: {
        ...customProject.nodes,
        [nodeId]: {
          ...customProject.nodes[nodeId],
          createdAt: undefined,
        },
      },
    };
    const normalized = normalizeProjectTimestamps(legacy);
    expect(normalized.nodes[nodeId].createdAt).toBe(newerUpdated);

    // Sorting by updatedAt places most recently modified circuit first
    const byModified = getChildNodes(customProject, DEFAULT_FOLDER_IDS.circuits, 'updatedAt');
    expect(byModified[0].id).toBe(nodeId);

    const noop = () => {};
    const html = renderToStaticMarkup(
      React.createElement(ProjectExplorerPanel, {
        project: customProject,
        dirtyTabIds: new Set<string>(),
        selectedCadId: null,
        onOpenCircuit: noop,
        onSelectCad: noop,
        onToggleCadVisibility: noop,
        onCreateCircuit: noop,
        onCreateFolder: noop,
        onRenameNode: noop,
        onDuplicateNode: noop,
        onDeleteNode: noop,
        onOpenCadModal: noop,
        onImportFiles: noop,
        onExportPrj: noop,
        onRenameProject: noop,
        onResetWorkspace: noop,
      })
    );

    expect(html).toContain('data-testid="project-explorer-sort"');
    expect(html).toContain(`data-testid="circuit-timestamps-${nodeId}"`);
    expect(html).toContain('Created At:');
    expect(html).toContain('Last Modified:');
    expect(html).toContain(formatCircuitTimestamp(olderCreated));
    expect(html).toContain(formatCircuitTimestamp(newerUpdated));
  });
});

