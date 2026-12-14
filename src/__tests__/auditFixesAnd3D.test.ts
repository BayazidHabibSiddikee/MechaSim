import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import {
  ComponentRig3D,
  ConnectionTube3D,
  buildConnectionTube3D,
  computeCylinderGeometryParams,
  schematicToWorldXZ,
  resolveWorldPortAnchor,
  updateRigOledCameraFrame,
} from '../components/digitalTwin/componentBuilders';
import {
  buildHoseControlPoints3D,
  computeWorldPortEndpoint,
  getComponentPortMap3D,
} from '../components/digitalTwin/portMapping';
import { detectDigitalTwinCollisions } from '../components/digitalTwin/collisionDetection';
import { findPortOnComponent } from '../symbols/catalog';
import {
  ISO_VG_46_HYDRAULIC_OIL,
  computeManifoldCapacitanceLPerBar,
  computePipePressureDropBar,
  computePipeVolumeL,
  valveKvFromNominal,
} from '../engine/solver/fluidProperties';
import {
  buildHydraulicTopology,
  createFluidSolverContext,
} from '../engine/solver/networkSolver';
import {
  pipeFlowLpm,
  pumpDeliveryFlowLpm,
  solveHydraulicSystem,
} from '../engine/solver/hydraulicSolver';
import { FluidSimEngine } from '../engine/simulation';
import { advanceAccumulator } from '../hooks/useSimulationLifecycle';
import {
  buildTelemetryCsvFilename,
  formatDisplacementStepCsv,
  formatTelemetryCsv,
} from '../utils/telemetryCsv';
import { TelemetryGraph } from '../components/TelemetryGraph';
import { soundFX } from '../utils/sound';
import { CircuitComponent, CircuitConnection, ComponentSimState } from '../types/circuit';
import { CIRCUIT_PRESETS } from '../presets/circuits';

function makeComp(
  id: string,
  type: string,
  properties: Record<string, number | string | boolean> = {},
  rotation = 0
): CircuitComponent {
  return {
    id,
    type,
    name: id,
    x: 0,
    y: 0,
    width: 100,
    height: 60,
    rotation,
    properties,
  };
}

function makeConn(
  id: string,
  from_component: string,
  from_port: string,
  to_component: string,
  to_port: string,
  extra?: Partial<CircuitConnection>
): CircuitConnection {
  return {
    id,
    from_component,
    from_port,
    to_component,
    to_port,
    points: [],
    ...extra,
  };
}

/** Headless Three.js rig helper (no WebGL/DOM canvas required) */
function makeMockRig(
  compId: string,
  pos: [number, number, number],
  size: [number, number, number],
  opts?: {
    rotationDeg?: number;
    portAnchors?: Record<string, { pos: [number, number, number]; dir?: [number, number, number] }>;
    pistonRod?: THREE.Group;
  }
): ComponentRig3D {
  const root = new THREE.Group();
  root.position.set(pos[0], pos[1], pos[2]);
  root.rotation.y = -THREE.MathUtils.degToRad(opts?.rotationDeg ?? 0);

  const body = new THREE.Mesh(
    new THREE.BoxGeometry(size[0], size[1], size[2]),
    new THREE.MeshBasicMaterial()
  );
  body.position.set(0, size[1] / 2, 0);
  root.add(body);

  if (opts?.pistonRod) {
    root.add(opts.pistonRod);
  }

  const selectionRing = new THREE.Mesh(new THREE.RingGeometry(0.4, 0.45, 8), new THREE.MeshBasicMaterial());
  selectionRing.userData.isHelperOverlay = true;
  const collisionRing = new THREE.Mesh(new THREE.RingGeometry(0.45, 0.5, 8), new THREE.MeshBasicMaterial());
  collisionRing.userData.isHelperOverlay = true;
  const collisionBox = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial());
  collisionBox.userData.isHelperOverlay = true;
  root.add(selectionRing, collisionRing, collisionBox);

  const portAnchors: ComponentRig3D['portAnchors'] = {};
  if (opts?.portAnchors) {
    for (const [label, spec] of Object.entries(opts.portAnchors)) {
      const d = spec.dir ?? [0, 1, 0];
      portAnchors[label] = {
        pos: new THREE.Vector3(spec.pos[0], spec.pos[1], spec.pos[2]),
        dir: new THREE.Vector3(d[0], d[1], d[2]).normalize(),
      };
    }
  }

  return {
    compId,
    compType: 'cylinder_double',
    root,
    basePos: new THREE.Vector3(pos[0], pos[1], pos[2]),
    explodeLift: 0.5,
    portAnchor: new THREE.Vector3(0, size[1], 0),
    portAnchors,
    selectionRing,
    collisionRing,
    collisionBox,
    pistonRod: opts?.pistonRod,
    ownedMaterials: [],
  };
}

describe('Audit Fixes — Parametric 3D Geometry, Port Anchors & Spatial Collision Detection', () => {
  it('routes the default pneumatic circuit without false minimum-bend-radius warnings', () => {
    const preset = CIRCUIT_PRESETS.find((item) => item.id === 'pneu_direct_double_acting');
    expect(preset).toBeDefined();
    if (!preset) return;

    const { components, connections } = preset.data;
    const minX = Math.min(...components.map((comp) => comp.x));
    const maxX = Math.max(...components.map((comp) => comp.x + comp.width));
    const minY = Math.min(...components.map((comp) => comp.y));
    const maxY = Math.max(...components.map((comp) => comp.y + comp.height));
    const centerX = (minX + maxX) / 2;
    const centerY = (minY + maxY) / 2;
    const componentById = new Map(components.map((comp) => [comp.id, comp]));
    const anchors = new Map<string, ReturnType<typeof computeWorldPortEndpoint>>();

    for (const comp of components) {
      const rotation = new THREE.Quaternion().setFromEuler(
        new THREE.Euler(0, -THREE.MathUtils.degToRad(comp.rotation ?? 0), 0)
      );
      const worldMatrix = new THREE.Matrix4().compose(
        schematicToWorldXZ(comp, centerX, centerY),
        rotation,
        new THREE.Vector3(1, 1, 1)
      );
      const portMap = getComponentPortMap3D(comp);
      for (const port of portMap.portList) {
        anchors.set(
          `${comp.id}:${port.label}`,
          computeWorldPortEndpoint(port.tipPos, port.outwardDir, worldMatrix)
        );
      }
    }

    const tubes: ConnectionTube3D[] = connections.map((connection) => {
      const from = componentById.get(connection.from_component)!;
      const to = componentById.get(connection.to_component)!;
      const fromLabel = findPortOnComponent(from, connection.from_port)?.label ?? connection.from_port;
      const toLabel = findPortOnComponent(to, connection.to_port)?.label ?? connection.to_port;
      const start = anchors.get(`${from.id}:${fromLabel}`)!;
      const end = anchors.get(`${to.id}:${toLabel}`)!;
      const controlPoints = buildHoseControlPoints3D(start.pos, start.dir, end.pos, end.dir);
      const curve = new THREE.CatmullRomCurve3(controlPoints);
      const material = new THREE.MeshStandardMaterial();
      return {
        connId: connection.id,
        fromCompId: from.id,
        toCompId: to.id,
        fromPortLabel: fromLabel,
        toPortLabel: toLabel,
        domain: 'fluid',
        radius: 0.04,
        curve,
        mesh: new THREE.Mesh(new THREE.TubeGeometry(curve, 28, 0.04, 8, false), material),
        material,
      };
    });

    const report = detectDigitalTwinCollisions([], tubes, new Map());
    expect(report.issues.filter((issue) => issue.kind === 'hose-bend')).toEqual([]);
    expect(report.invalidConnIds.size).toBe(0);
  });

  it('scales 3D cylinder barrel, rod, caps, and travel parametrically from bore, rod_diameter, and stroke', () => {
    const cyl50 = computeCylinderGeometryParams(
      makeComp('c50', 'cylinder_double', { bore: 50, rod_diameter: 20, stroke: 200 })
    );
    const cyl80 = computeCylinderGeometryParams(
      makeComp('c80', 'cylinder_double', { bore: 80, rod_diameter: 36, stroke: 400 })
    );

    // Changing 50mm -> 80mm bore must visibly & proportionally enlarge barrel radius and end caps
    expect(cyl80.boreRadius).toBeGreaterThan(cyl50.boreRadius * 1.5);
    expect(cyl80.capSize).toBeGreaterThan(cyl50.capSize * 1.5);
    // Changing 20mm -> 36mm rod must enlarge rod radius
    expect(cyl80.rodRadius).toBeGreaterThan(cyl50.rodRadius * 1.7);
    // Changing 200mm -> 400mm stroke must double stroke travel and lengthen barrel
    expect(cyl80.strokeTravel).toBeCloseTo(cyl50.strokeTravel * 2, 3);
    expect(cyl80.barrelLength).toBeGreaterThan(cyl50.barrelLength * 1.5);
  });

  it('applies component world rotation to per-port 3D anchors and routes hoses between exact connected ports', () => {
    // Cylinder at origin with distinct port A (rear X = -0.8) and port B (front X = +0.8), rotated 90° clockwise
    const cylRig = makeMockRig('cyl1', [0, 0, 0], [1.6, 0.6, 0.5], {
      rotationDeg: 90,
      portAnchors: {
        A: { pos: [-0.8, 0.7, 0], dir: [0, 1, 0] },
        B: { pos: [0.8, 0.7, 0], dir: [0, 1, 0] },
      },
    });
    const valveRig = makeMockRig('val1', [3, 0, 0], [1.0, 0.5, 0.6], {
      rotationDeg: 0,
      portAnchors: {
        A: { pos: [-0.25, 0.6, -0.15], dir: [0, 1, 0] },
        B: { pos: [0.25, 0.6, -0.15], dir: [0, 1, 0] },
      },
    });

    // At rotation = +90° (root.rotation.y = -PI/2): local (-0.8, 0.7, 0) maps to world (0, 0.7, -0.8)
    // and local (+0.8, 0.7, 0) maps to world (0, 0.7, +0.8)
    const worldA = resolveWorldPortAnchor(cylRig, 'A');
    const worldB = resolveWorldPortAnchor(cylRig, 'B');
    expect(worldA.pos.x).toBeCloseTo(0, 4);
    expect(worldA.pos.z).toBeCloseTo(-0.8, 4);
    expect(worldB.pos.x).toBeCloseTo(0, 4);
    expect(worldB.pos.z).toBeCloseTo(0.8, 4);

    // Hose A->A and Hose B->B start and end at distinct rotated world port positions
    const tubeA = buildConnectionTube3D(
      makeConn('cA', 'val1', 'A', 'cyl1', 'A'),
      valveRig,
      cylRig,
      false,
      false,
      'A',
      'A'
    );
    const tubeB = buildConnectionTube3D(
      makeConn('cB', 'val1', 'B', 'cyl1', 'B'),
      valveRig,
      cylRig,
      false,
      false,
      'B',
      'B'
    );

    const endA = tubeA.curve.getPoint(1);
    const endB = tubeB.curve.getPoint(1);
    expect(endA.distanceTo(worldA.pos)).toBeLessThan(1e-3);
    expect(endB.distanceTo(worldB.pos)).toBeLessThan(1e-3);
    expect(endA.distanceTo(endB)).toBeCloseTo(1.6, 2);
  });

  it('detects component overlaps, live piston-rod collisions, hose-obstacle/floor/bend errors, and bench overhangs', () => {
    const names = new Map([
      ['a', 'Pump A'],
      ['b', 'Valve B'],
      ['obs', 'Obstacle C'],
      ['far', 'Overhang Tank'],
    ]);

    // 1. Clean separated assembly -> 0 collisions
    const rigClean1 = makeMockRig('a', [-2.5, 0, 0], [1.0, 0.6, 0.6]);
    const rigClean2 = makeMockRig('b', [2.5, 0, 0], [1.0, 0.6, 0.6]);
    const cleanCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-2.5, 0.65, 0),
      new THREE.Vector3(-1.0, 1.3, 0),
      new THREE.Vector3(1.0, 1.3, 0),
      new THREE.Vector3(2.5, 0.65, 0),
    ]);
    const cleanTube: ConnectionTube3D = {
      connId: 'w_clean',
      fromCompId: 'a',
      toCompId: 'b',
      fromPortLabel: 'P',
      toPortLabel: 'P',
      domain: 'fluid',
      radius: 0.04,
      curve: cleanCurve,
      mesh: new THREE.Mesh(),
      material: new THREE.MeshStandardMaterial(),
    };
    const cleanReport = detectDigitalTwinCollisions([rigClean1, rigClean2], [cleanTube], names);
    expect(cleanReport.issues).toHaveLength(0);

    // 2. Overlapping components + live extending piston rod collision + bench overhang
    const rodGroup = new THREE.Group();
    const rodMesh = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.15, 0.15), new THREE.MeshBasicMaterial());
    rodMesh.position.set(1.3, 0.35, 0); // Extended rod strikes `b` at x=1.5
    rodGroup.add(rodMesh);
    const rigCyl = makeMockRig('a', [0, 0, 0], [1.0, 0.6, 0.6], { pistonRod: rodGroup });
    const rigHit = makeMockRig('b', [1.7, 0, 0], [1.0, 0.6, 0.6]);
    const rigOutOfBounds = makeMockRig('far', [7.8, 0, 0], [1.0, 0.6, 0.6]);

    // 3. Invalid hose passing through floor and obstacle + kinked short hose
    const obstacleRig = makeMockRig('obs', [0, 0, 2.5], [1.2, 1.0, 1.2]);
    const badHoseCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-2.5, 0.5, 2.5),
      new THREE.Vector3(0, 0.4, 2.5), // hits obs
      new THREE.Vector3(1.2, -0.05, 2.5), // penetrates workbench surface y=0
      new THREE.Vector3(2.5, 0.5, 2.5),
    ]);
    const badTube: ConnectionTube3D = {
      connId: 'w_bad',
      fromCompId: 'a',
      toCompId: 'b',
      fromPortLabel: 'A',
      toPortLabel: 'B',
      domain: 'fluid',
      radius: 0.04,
      curve: badHoseCurve,
      mesh: new THREE.Mesh(),
      material: new THREE.MeshStandardMaterial(),
    };
    const kinkTube: ConnectionTube3D = {
      connId: 'w_kink',
      fromCompId: 'a',
      toCompId: 'b',
      fromPortLabel: 'P',
      toPortLabel: 'T',
      domain: 'fluid',
      radius: 0.04,
      curve: new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, 0.5, -2),
        new THREE.Vector3(0.04, 0.55, -2),
        new THREE.Vector3(0.08, 0.5, -2),
      ]),
      mesh: new THREE.Mesh(),
      material: new THREE.MeshStandardMaterial(),
    };

    const report = detectDigitalTwinCollisions(
      [rigCyl, rigHit, rigOutOfBounds, obstacleRig],
      [badTube, kinkTube],
      names
    );
    expect(report.collidingCompIds.has('a')).toBe(true);
    expect(report.collidingCompIds.has('b')).toBe(true);
    expect(report.collidingCompIds.has('far')).toBe(true);
    expect(report.collidingCompIds.has('obs')).toBe(true);
    expect(report.invalidConnIds.has('w_bad')).toBe(true);
    expect(report.invalidConnIds.has('w_kink')).toBe(true);
    expect(report.issues.some((i) => i.kind === 'component-overlap')).toBe(true);
    expect(report.issues.some((i) => i.kind === 'bench-bounds')).toBe(true);
    expect(report.issues.some((i) => i.kind === 'hose-obstacle')).toBe(true);
    expect(report.issues.some((i) => i.kind === 'hose-floor')).toBe(true);
    expect(report.issues.some((i) => i.kind === 'hose-bend')).toBe(true);
  });
});

describe('Audit Fixes — Calibrated Lumped-Parameter Hydraulic Physics', () => {
  it('eliminates phantom pressure bleed on sealed pressurized manifolds unless explicit internal_leakage is set', () => {
    const pump = makeComp('p1', 'gear_pump', { running: true, pressure_max: 120, flow_rate: 30 });
    const valve = makeComp('v1', 'valve_2_2', { actuated: true, valve_pos: 1 });
    const gauge = makeComp('g1', 'pressure_gauge');
    const components = [pump, valve, gauge];
    const connections = [makeConn('c1', 'p1', 'P', 'v1', 'P'), makeConn('c2', 'v1', 'A', 'g1', 'P')];
    const compMap = new Map(components.map((c) => [c.id, c]));
    const ctx = createFluidSolverContext();
    const states: Record<string, ComponentSimState> = {
      p1: { portPressures: {} },
      v1: { portPressures: {}, valvePos: 1, actuated: true },
      g1: { portPressures: {} },
    };

    // Charge gauge line to ~120 bar
    for (let i = 0; i < 60; i++) {
      solveHydraulicSystem(ctx, components, connections, compMap, states, 0.02, 'hydraulic');
    }
    const trappedP = states.g1.reading ?? 0;
    expect(trappedP).toBeGreaterThan(115);

    // Close valve -> sealed manifold with 0 configured leakage must hold exact trapped pressure!
    valve.properties.actuated = false;
    valve.properties.valve_pos = 0;
    states.v1.actuated = false;
    states.v1.valvePos = 0;
    for (let i = 0; i < 100; i++) {
      solveHydraulicSystem(ctx, components, connections, compMap, states, 0.02, 'hydraulic');
    }
    expect(states.g1.reading ?? 0).toBeCloseTo(trappedP, 1);

    // Now configure explicit internal_leakage = 1.0 L/min @ 100 bar -> pressure decays predictably
    gauge.properties.internal_leakage = 1.0;
    for (let i = 0; i < 50; i++) {
      solveHydraulicSystem(ctx, components, connections, compMap, states, 0.02, 'hydraulic');
    }
    expect(states.g1.reading ?? 0).toBeLessThan(trappedP - 5);
  });

  it('derives manifold volume/capacitance from real pipe dimensions and matches analytical Hagen-Poiseuille pressure drop', () => {
    // 1. Exact cylindrical pipe volume check: L = 2m, d = 10mm -> V = pi/4 * 0.01^2 * 2 * 1000 = 0.15708 L
    expect(computePipeVolumeL(2, 10)).toBeCloseTo(0.15708, 4);

    // Longer / wider hose produces substantially larger manifold capacitance than short / narrow hose
    const capSmall = computeManifoldCapacitanceLPerBar(0.3, 'hydraulic', 0.05);
    const capLarge = computeManifoldCapacitanceLPerBar(2.5, 'hydraulic', 2.25);
    expect(capLarge).toBeGreaterThan(capSmall * 3);

    // 2. Exact analytical Hagen-Poiseuille laminar verification:
    // Q = 6 L/min = 1e-4 m^3/s, d = 10mm = 0.01m, L = 10m, mu = 0.04002 Pa*s
    // dP_exact = (128 * mu * L * Q) / (pi * d^4) in Pa -> / 1e5 in bar
    const qLpm = 6;
    const dM = 0.01;
    const L = 10;
    const expectedDpBar =
      ((128 * ISO_VG_46_HYDRAULIC_OIL.dynamicViscosityPaS * L * (qLpm / 60000)) /
        (Math.PI * Math.pow(dM, 4))) /
      1e5;
    const computed = computePipePressureDropBar(qLpm, L, 10, 'hydraulic');
    expect(computed.regime).toBe('laminar');
    expect(computed.pressureDropBar).toBeCloseTo(expectedDpBar, 4);

    // Inverse pipeFlowLpm recovers exact Q from dP
    expect(pipeFlowLpm(expectedDpBar, L, 10, 'hydraulic')).toBeCloseTo(qLpm, 2);

    // 3. Explicit resistive pipe geometry in full network solver creates measurable line loss
    const pump = makeComp('p1', 'gear_pump', { running: true, pressure_max: 160, flow_rate: 25 });
    const tank = makeComp('t1', 'tank', { volume: 50 });
    const longNarrowHose = makeConn('hose1', 'p1', 'P', 't1', 'T', {
      length_m: 12,
      diameter_mm: 6,
    });
    const comps = [pump, tank];
    const compMap = new Map(comps.map((c) => [c.id, c]));
    const topo = buildHydraulicTopology(comps, [longNarrowHose], compMap, {}, 'hydraulic');
    expect(topo.branches.some((b) => b.kind === 'pipe')).toBe(true);

    const ctx = createFluidSolverContext();
    const states: Record<string, ComponentSimState> = {
      p1: { portPressures: {} },
      t1: { portPressures: {}, tankVolumeL: 39, level: 0.78 },
    };
    let connStates: Record<string, { pressureDropBar?: number }> = {};
    for (let i = 0; i < 60; i++) {
      connStates = solveHydraulicSystem(ctx, comps, [longNarrowHose], compMap, states, 0.02, 'hydraulic');
    }
    // Pumping 25 L/min through 12m of 6mm ID hose generates substantial Darcy-Weisbach backpressure
    expect(states.p1.pressureA ?? 0).toBeGreaterThan(20);
    expect(connStates.hose1.pressureDropBar ?? 0).toBeGreaterThan(20);

    // 4. Calibrated CETOP valve Kv & pump volumetric efficiency
    expect(valveKvFromNominal(40, 5)).toBeCloseTo(17.8885, 3);
    expect(pumpDeliveryFlowLpm(100, 200, 40, false, 0.96)).toBeCloseTo(40 * (1 - 0.04 * 0.5), 3);
  });
});

describe('Audit Fixes — Per-Network & Per-Branch Electrical Current Isolation', () => {
  it('reports one series current when a ground marker shares the supply return net', () => {
    const engine = new FluidSimEngine();
    const snap = engine.step(
      [
        makeComp('source', 'dc_supply', { voltage: 24, running: true }),
        makeComp('load', 'lamp', { resistance: 48 }),
        makeComp('ground', 'ground'),
      ],
      [
        makeConn('positive', 'source', '+', 'load', 'A'),
        makeConn('load_return', 'load', 'K', 'ground', 'G'),
        makeConn('source_return', 'source', '-', 'ground', 'G'),
      ]
    );

    // A one-port ground symbol marks the reference net; it is not an extra current sink.
    expect(snap.componentStates.source.currentA).toBeCloseTo(0.5, 2);
    for (const id of ['positive', 'load_return', 'source_return']) {
      expect(snap.connectionStates[id].currentA, id).toBeCloseTo(0.5, 2);
    }
    expect(snap.connectionStates.positive.currentDirection).toBe(1);
    expect(snap.connectionStates.load_return.currentDirection).toBe(1);
    expect(snap.connectionStates.source_return.currentDirection).toBe(-1);
  });

  it('uses a ground marker as the return when the source has no return terminal', () => {
    const engine = new FluidSimEngine();
    const snap = engine.step(
      [
        makeComp('rail', 'rail_24v', { voltage: 24, running: true }),
        makeComp('load', 'lamp', { resistance: 48 }),
        makeComp('ground', 'ground'),
      ],
      [
        makeConn('positive', 'rail', 'T1', 'load', 'A'),
        makeConn('return', 'load', 'K', 'ground', 'G'),
      ]
    );

    expect(snap.connectionStates.positive.currentA).toBeCloseTo(0.5, 2);
    expect(snap.connectionStates.return.currentA).toBeCloseTo(0.5, 2);
  });

  it('isolates supply current and per-wire flow across two independent electrical circuits', () => {
    const engine = new FluidSimEngine();
    // Circuit 1: 24V DC supply -> 48Ω lamp -> 24V return (exact 0.500 A)
    const dc24 = makeComp('dc24', 'dc_supply', { voltage: 24, running: true });
    const lamp1 = makeComp('lamp1', 'lamp', { resistance: 48 });

    // Circuit 2: 12V Battery -> 6Ω lamp -> 12V return (exact 2.000 A)
    const bat12 = makeComp('bat12', 'battery', { voltage: 12, running: true });
    const lamp2 = makeComp('lamp2', 'lamp', { resistance: 6 });

    // Open branch off 24V supply (switch open -> energized wire but 0 A, flowing = false)
    const openSw = makeComp('sw_open', 'switch_toggle', { actuated: false });

    const snap = engine.step(
      [dc24, lamp1, bat12, lamp2, openSw],
      [
        makeConn('w_24_pos', 'dc24', '+', 'lamp1', 'A'),
        makeConn('w_24_neg', 'lamp1', 'K', 'dc24', '-'),
        makeConn('w_24_open', 'dc24', '+', 'sw_open', '1'),
        makeConn('w_12_pos', 'bat12', '+', 'lamp2', 'A'),
        makeConn('w_12_neg', 'lamp2', 'K', 'bat12', '-'),
      ]
    );

    // Each power supply reports ONLY its own circuit current (never 2.5A!)
    expect(snap.componentStates.dc24.currentA).toBeCloseTo(0.5, 2);
    expect(snap.componentStates.bat12.currentA).toBeCloseTo(2.0, 2);

    // Per-wire current and flowing status are branch-specific
    expect(snap.connectionStates.w_24_pos.currentA).toBeCloseTo(0.5, 2);
    expect(snap.connectionStates.w_24_pos.flowing).toBe(true);
    expect(snap.connectionStates.w_12_pos.currentA).toBeCloseTo(2.0, 2);
    expect(snap.connectionStates.w_12_pos.flowing).toBe(true);

    // Energized stub wire leading to an OPEN switch must NOT report flowing current!
    expect(snap.connectionStates.w_24_open.energized).toBe(true);
    expect(snap.connectionStates.w_24_open.currentA).toBeCloseTo(0, 3);
    expect(snap.connectionStates.w_24_open.flowing).toBe(false);
  });
});

describe('Audit Fixes & Phase 3/4 — Timing Robustness, CSV Export & Procedural Audio', () => {
  it('preserves exact 4x simulation speed even under heavy 3D GPU load (15 FPS)', () => {
    let acc = 0;
    let totalSteps = 0;
    const frameDt = 1 / 15; // 15 FPS under heavy WebGL load
    for (let f = 0; f < 15; f++) {
      const res = advanceAccumulator(acc, frameDt, 4, 0.02);
      acc = res.nextAccumulatorSec;
      totalSteps += res.steps;
    }
    // 1.0s at 4x speed = 4.0s sim time = exactly 200 steps at dt = 0.02s
    expect(totalSteps).toBe(200);
  });

  it('formats single-acting and double-acting telemetry CSV and safe filenames accurately', () => {
    const csvSingle = formatTelemetryCsv('Gear Pump "A"', [
      { t: 0.0, pressure: 0, flow: 0 },
      { t: 0.1, pressure: 120.5, flow: 29.4 },
    ]);
    expect(csvSingle).toContain('component,time_s,pressure_bar,flow_lpm');
    expect(csvSingle).toContain('"Gear Pump ""A""",0.100,120.500,29.400');

    const csvDouble = formatTelemetryCsv(
      'Double Cyl',
      [{ t: 0.2, pressure: 110.2, pressureB: 14.8, flow: 18.5 }],
      true
    );
    expect(csvDouble).toContain('component,time_s,pressure_a_bar,pressure_b_bar,flow_lpm');
    expect(csvDouble).toContain('Double Cyl,0.200,110.200,14.800,18.500');

    expect(buildTelemetryCsvFilename('4/2 Main Valve #1')).toBe('mechasim-telemetry-4-2-main-valve-1.csv');

    const csvElectrical = formatTelemetryCsv(
      'Main Voltmeter',
      [{ t: 0.5, pressure: 0, flow: 0, voltage: 24.05, currentA: 0.48, measuredValue: 24.05, measuredUnit: 'V' }],
      false,
      { isElectricalOrMeter: true }
    );
    expect(csvElectrical).toContain('component,time_s,voltage_v,current_a,measured_value,measured_unit');
    expect(csvElectrical).toContain('Main Voltmeter,0.500,24.0500,0.4800,24.0500,V');

    const csvDisp = formatDisplacementStepCsv(
      [{ t: 0.4, cyl_c1: 85, sol_s1: 1 }],
      [
        { key: 'cyl_c1', label: 'Cyl A Stroke' },
        { key: 'sol_s1', label: 'Coil Y1' },
      ]
    );
    expect(csvDisp).toContain('time_s,Cyl A Stroke,Coil Y1');
    expect(csvDisp).toContain('0.400,85,1');
  });

  it('renders Export Telemetry to CSV button in TelemetryGraph (disabled when empty, enabled with data)', () => {
    const pump = makeComp('p1', 'pump', { displacement: 10 });
    const emptyHtml = renderToStaticMarkup(
      React.createElement(TelemetryGraph, {
        open: true,
        onToggleOpen: () => {},
        selectedComponent: pump,
        components: [pump],
        onSelectComponent: () => {},
        series: [],
        displacementSeries: [],
        simRunning: false,
        onClearSeries: () => {},
      })
    );
    expect(emptyHtml).toContain('data-testid="telemetry-export-csv-btn"');
    expect(emptyHtml).toContain('Export Telemetry to CSV');
    expect(emptyHtml).toContain('disabled=""');

    const activeHtml = renderToStaticMarkup(
      React.createElement(TelemetryGraph, {
        open: true,
        onToggleOpen: () => {},
        selectedComponent: pump,
        components: [pump],
        onSelectComponent: () => {},
        series: [{ t: 0.1, pressure: 115.4, flow: 24.2 }],
        displacementSeries: [],
        simRunning: true,
        onClearSeries: () => {},
      })
    );
    expect(activeHtml).toContain('data-testid="telemetry-export-csv-btn"');
    expect(activeHtml).toContain('Export Telemetry to CSV');
    expect(activeHtml).not.toContain('disabled=""');
  });

  it('keeps procedural soundFX and working music completely safe in headless Node/Vitest environments', () => {
    expect(() => {
      soundFX.enabled = true;
      soundFX.musicEnabled = true;
      soundFX.place('hydraulic');
      soundFX.wire('electrical');
      soundFX.collisionWarning();
      soundFX.updateWorkingAudio(null, [], false);
      soundFX.stopWorkingAudio();
    }).not.toThrow();
  });
});

describe('ESP32-CAM OLED digital-twin view', () => {
  it('draws the latest monochrome camera frame on a powered 3D OLED', () => {
    const drawImage = vi.fn();
    const fillRect = vi.fn();
    const ctx = { drawImage, fillRect } as unknown as CanvasRenderingContext2D;
    const displayCanvas = { width: 256, height: 96, getContext: () => ctx } as unknown as HTMLCanvasElement;
    const frameCanvas = { width: 96, height: 48 } as HTMLCanvasElement;
    const rig = {
      lcdCanvas: displayCanvas,
      lcdTexture: new THREE.CanvasTexture(null as any),
      lcdTextKey: '',
    } as ComponentRig3D;
    const initialTextureVersion = rig.lcdTexture?.version ?? 0;

    updateRigOledCameraFrame(rig, frameCanvas, 7, true);

    expect(drawImage).toHaveBeenCalledWith(frameCanvas, 32, 0, 192, 96);
    expect(rig.lcdTexture?.version).toBe(initialTextureVersion + 1);
  });

  it('shows a waiting message when no camera frame is available', () => {
    const fillText = vi.fn();
    const ctx = { fillRect: vi.fn(), strokeRect: vi.fn(), fillText } as unknown as CanvasRenderingContext2D;
    const rig = {
      lcdCanvas: { width: 256, height: 96, getContext: () => ctx } as unknown as HTMLCanvasElement,
      lcdTexture: new THREE.CanvasTexture(null as any),
      lcdTextKey: '',
    } as ComponentRig3D;

    updateRigOledCameraFrame(rig, null, 0, true);

    expect(fillText).toHaveBeenCalledWith('CAMERA WAIT', 128, 55);
  });
});
