import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  ComponentRig3D,
  ConnectionTube3D,
  buildConnectionTube3D,
  computeCylinderGeometryParams,
  resolveWorldPortAnchor,
} from '../components/digitalTwin/componentBuilders';
import { detectDigitalTwinCollisions } from '../components/digitalTwin/collisionDetection';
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
import { buildTelemetryCsvFilename, formatTelemetryCsv } from '../utils/telemetryCsv';
import { soundFX } from '../utils/sound';
import { CircuitComponent, CircuitConnection, ComponentSimState } from '../types/circuit';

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

  it('holds trapped pressure with zero bleed on a double-acting cylinder behind a closed 4/3 center-closed valve under external load_force', () => {
    const pump = makeComp('p1', 'gear_pump', { running: true, pressure_max: 160, flow_rate: 30 });
    const tank = makeComp('t1', 'tank', { volume: 50 });
    const valve = makeComp('v1', 'valve_4_3', {
      valve_pos: 1,
      actuated: true,
      center_type: 'closed',
    });
    const cyl = makeComp('c1', 'cylinder_double', {
      bore: 50,
      rod_diameter: 20,
      stroke: 200,
      mass: 4,
      load_force: 2000,
      friction: 40,
      efficiency: 100,
    });
    const comps = [pump, tank, valve, cyl];
    const conns = [
      makeConn('c_pv', 'p1', 'P', 'v1', 'P'),
      makeConn('c_vt', 'v1', 'T', 't1', 'T'),
      makeConn('c_tp', 't1', 'T', 'p1', 'T'),
      makeConn('c_va', 'v1', 'A', 'c1', 'A'),
      makeConn('c_vb', 'v1', 'B', 'c1', 'B'),
    ];
    const compMap = new Map(comps.map((c) => [c.id, c]));
    const ctx = createFluidSolverContext();
    const states: Record<string, ComponentSimState> = {
      p1: { portPressures: {} },
      t1: { portPressures: {}, tankVolumeL: 39, level: 0.78 },
      v1: { portPressures: {}, valvePos: 1, actuated: true },
      c1: { portPressures: {}, position: 0, velocity: 0 },
    };

    for (let i = 0; i < 25; i++) {
      solveHydraulicSystem(ctx, comps, conns, compMap, states, 0.02, 'hydraulic');
    }
    expect(states.c1.position ?? 0).toBeGreaterThan(0.1);

    // Center valve -> chambers A & B sealed against 2000 N external load_force
    valve.properties.valve_pos = 0;
    valve.properties.actuated = false;
    states.v1.valvePos = 0;
    states.v1.actuated = false;
    for (let i = 0; i < 20; i++) {
      solveHydraulicSystem(ctx, comps, conns, compMap, states, 0.02, 'hydraulic');
    }
    const heldPos = states.c1.position ?? 0;
    const heldPA = states.c1.pressureA ?? 0;
    const heldPB = states.c1.pressureB ?? 0;
    expect(heldPA).toBeGreaterThan(8);

    // 100 steps (2.0 s) hold with zero phantom leakage
    for (let i = 0; i < 100; i++) {
      solveHydraulicSystem(ctx, comps, conns, compMap, states, 0.02, 'hydraulic');
    }
    expect(Math.abs((states.c1.position ?? 0) - heldPos)).toBeLessThan(1e-4);
    expect(states.c1.pressureA ?? 0).toBeCloseTo(heldPA, 1);
    expect(states.c1.pressureB ?? 0).toBeCloseTo(heldPB, 1);

    // Explicit internal_leakage = 2.0 lets 2000 N load force retract the piston; once fully bottomed at 0, pressure bleeds down
    cyl.properties.internal_leakage = 2.0;
    for (let i = 0; i < 100; i++) {
      solveHydraulicSystem(ctx, comps, conns, compMap, states, 0.02, 'hydraulic');
    }
    expect(states.c1.position ?? 0).toBeLessThan(heldPos - 0.005);

    cyl.properties.internal_leakage = 30.0;
    for (let i = 0; i < 350; i++) {
      solveHydraulicSystem(ctx, comps, conns, compMap, states, 0.02, 'hydraulic');
    }
    expect(states.c1.position ?? 0).toBe(0);
    expect(states.c1.pressureA ?? 0).toBeLessThan(heldPA - 5);
  });

  it('holds pre-charged accumulator pressure and fluid volume behind a closed check_valve and closed 2/2 valve with zero phantom leakage', () => {
    // 1. Check valve isolation
    const p1 = makeComp('p1', 'gear_pump', { running: true, pressure_max: 150, flow_rate: 30 });
    const cv1 = makeComp('cv1', 'check_valve', { cracking_pressure: 0.5 });
    const vVent = makeComp('v_vent', 'valve_2_2', { actuated: false, valve_pos: 0 });
    const t1 = makeComp('t1', 'tank', { volume: 50 });
    const acc1 = makeComp('acc1', 'accumulator', { volume: 2.0, pre_charge: 60 });
    const g1 = makeComp('g1', 'pressure_gauge');
    const comps1 = [p1, cv1, vVent, t1, acc1, g1];
    const conns1 = [
      makeConn('c1', 'p1', 'P', 'cv1', 'A'),
      makeConn('c2', 'p1', 'P', 'v_vent', 'P'),
      makeConn('c3', 'v_vent', 'A', 't1', 'T'),
      makeConn('c4', 't1', 'T', 'p1', 'T'),
      makeConn('c5', 'cv1', 'B', 'acc1', 'P'),
      makeConn('c6', 'cv1', 'B', 'g1', 'P'),
    ];
    const compMap1 = new Map(comps1.map((c) => [c.id, c]));
    const ctx1 = createFluidSolverContext();
    const states1: Record<string, ComponentSimState> = {
      p1: { portPressures: {} },
      cv1: { portPressures: {} },
      v_vent: { portPressures: {}, actuated: false, valvePos: 0 },
      t1: { portPressures: {}, tankVolumeL: 39, level: 0.78 },
      acc1: { portPressures: {} },
      g1: { portPressures: {} },
    };

    for (let i = 0; i < 160; i++) {
      solveHydraulicSystem(ctx1, comps1, conns1, compMap1, states1, 0.02, 'hydraulic');
    }
    expect(states1.acc1.pressureA ?? 0).toBeGreaterThan(120);
    expect(states1.acc1.tankVolumeL ?? 0).toBeGreaterThan(0.5);
    expect(states1.acc1.level ?? 0).toBeGreaterThan(0.25);

    // Stop pump and vent upstream to tank -> check valve blocks reverse flow
    p1.properties.running = false;
    vVent.properties.actuated = true;
    vVent.properties.valve_pos = 1;
    states1.v_vent.actuated = true;
    states1.v_vent.valvePos = 1;
    for (let i = 0; i < 10; i++) {
      solveHydraulicSystem(ctx1, comps1, conns1, compMap1, states1, 0.02, 'hydraulic');
    }
    expect(states1.p1.pressureA ?? 0).toBeLessThan(5);

    const trappedAccP = states1.acc1.pressureA ?? 0;
    const trappedVol = states1.acc1.tankVolumeL ?? 0;
    const trappedLevel = states1.acc1.level ?? 0;

    for (let i = 0; i < 100; i++) {
      solveHydraulicSystem(ctx1, comps1, conns1, compMap1, states1, 0.02, 'hydraulic');
    }
    expect(states1.acc1.pressureA ?? 0).toBeCloseTo(trappedAccP, 1);
    expect(states1.g1.reading ?? 0).toBeCloseTo(trappedAccP, 1);
    expect(states1.acc1.tankVolumeL ?? 0).toBeCloseTo(trappedVol, 3);
    expect(states1.acc1.level ?? 0).toBeCloseTo(trappedLevel, 3);

    // 2. Closed 2/2 valve isolation
    const p2 = makeComp('p2', 'gear_pump', { running: true, pressure_max: 140, flow_rate: 30 });
    const vIso = makeComp('v_iso', 'valve_2_2', { actuated: true, valve_pos: 1 });
    const acc2 = makeComp('acc2', 'accumulator', { volume: 1.5, pre_charge: 50 });
    const comps2 = [p2, vIso, acc2];
    const conns2 = [makeConn('k1', 'p2', 'P', 'v_iso', 'P'), makeConn('k2', 'v_iso', 'A', 'acc2', 'P')];
    const compMap2 = new Map(comps2.map((c) => [c.id, c]));
    const ctx2 = createFluidSolverContext();
    const states2: Record<string, ComponentSimState> = {
      p2: { portPressures: {} },
      v_iso: { portPressures: {}, actuated: true, valvePos: 1 },
      acc2: { portPressures: {} },
    };

    for (let i = 0; i < 140; i++) {
      solveHydraulicSystem(ctx2, comps2, conns2, compMap2, states2, 0.02, 'hydraulic');
    }
    expect(states2.acc2.pressureA ?? 0).toBeGreaterThan(110);

    vIso.properties.actuated = false;
    vIso.properties.valve_pos = 0;
    states2.v_iso.actuated = false;
    states2.v_iso.valvePos = 0;
    const trappedAcc2P = states2.acc2.pressureA ?? 0;
    const trappedVol2 = states2.acc2.tankVolumeL ?? 0;
    for (let i = 0; i < 100; i++) {
      solveHydraulicSystem(ctx2, comps2, conns2, compMap2, states2, 0.02, 'hydraulic');
    }
    expect(states2.acc2.pressureA ?? 0).toBeCloseTo(trappedAcc2P, 1);
    expect(states2.acc2.tankVolumeL ?? 0).toBeCloseTo(trappedVol2, 3);
  });

  it('holds pneumatic pressure in an isolated chamber with zero phantom decay', () => {
    const comp1 = makeComp('comp1', 'compressor', { running: true, pressure_max: 6, flow_rate: 500 });
    const v1 = makeComp('v1', 'valve_2_2', { actuated: true, valve_pos: 1 });
    const cyl1 = makeComp('cyl1', 'pneu_cylinder_double', { bore: 40, rod_diameter: 16, stroke: 150 });
    const g1 = makeComp('g1', 'pressure_gauge', { range_max: 16 });
    const comps = [comp1, v1, cyl1, g1];
    const conns = [
      makeConn('c1', 'comp1', 'P', 'v1', 'P'),
      makeConn('c2', 'v1', 'A', 'cyl1', 'A'),
      makeConn('c3', 'v1', 'A', 'g1', 'P'),
    ];
    const compMap = new Map(comps.map((c) => [c.id, c]));
    const ctx = createFluidSolverContext();
    const states: Record<string, ComponentSimState> = {
      comp1: { portPressures: {} },
      v1: { portPressures: {}, actuated: true, valvePos: 1 },
      cyl1: { portPressures: {}, position: 0, velocity: 0 },
      g1: { portPressures: {} },
    };

    for (let i = 0; i < 60; i++) {
      solveHydraulicSystem(ctx, comps, conns, compMap, states, 0.02, 'pneumatic');
    }
    expect(states.g1.reading ?? 0).toBeGreaterThan(5.0);

    v1.properties.actuated = false;
    v1.properties.valve_pos = 0;
    states.v1.actuated = false;
    states.v1.valvePos = 0;
    const trappedPneuP = states.g1.reading ?? 0;

    for (let i = 0; i < 100; i++) {
      solveHydraulicSystem(ctx, comps, conns, compMap, states, 0.02, 'pneumatic');
    }
    expect(states.g1.reading ?? 0).toBeCloseTo(trappedPneuP, 2);
    expect(states.cyl1.pressureA ?? 0).toBeCloseTo(trappedPneuP, 2);
  });

  it('treats internal_leakage 0, negative, and NaN as zero bleed while decaying on positive internal_leakage and fault_mode leak', () => {
    const setupChargedLine = () => {
      const pump = makeComp('p1', 'gear_pump', { running: true, pressure_max: 120, flow_rate: 30 });
      const valve = makeComp('v1', 'valve_2_2', { actuated: true, valve_pos: 1 });
      const gauge = makeComp('g1', 'pressure_gauge');
      const comps = [pump, valve, gauge];
      const conns = [makeConn('c1', 'p1', 'P', 'v1', 'P'), makeConn('c2', 'v1', 'A', 'g1', 'P')];
      const compMap = new Map(comps.map((c) => [c.id, c]));
      const ctx = createFluidSolverContext();
      const states: Record<string, ComponentSimState> = {
        p1: { portPressures: {} },
        v1: { portPressures: {}, valvePos: 1, actuated: true },
        g1: { portPressures: {} },
      };
      for (let i = 0; i < 60; i++) {
        solveHydraulicSystem(ctx, comps, conns, compMap, states, 0.02, 'hydraulic');
      }
      valve.properties.actuated = false;
      valve.properties.valve_pos = 0;
      states.v1.actuated = false;
      states.v1.valvePos = 0;
      return { comps, conns, compMap, ctx, states, gauge };
    };

    const run1 = setupChargedLine();
    const trapped1 = run1.states.g1.reading ?? 0;
    expect(trapped1).toBeGreaterThan(115);

    run1.gauge.properties.internal_leakage = 0;
    for (let i = 0; i < 50; i++) {
      solveHydraulicSystem(run1.ctx, run1.comps, run1.conns, run1.compMap, run1.states, 0.02, 'hydraulic');
    }
    expect(run1.states.g1.reading ?? 0).toBeCloseTo(trapped1, 1);

    run1.gauge.properties.internal_leakage = -5;
    for (let i = 0; i < 50; i++) {
      solveHydraulicSystem(run1.ctx, run1.comps, run1.conns, run1.compMap, run1.states, 0.02, 'hydraulic');
    }
    expect(run1.states.g1.reading ?? 0).toBeCloseTo(trapped1, 1);

    run1.gauge.properties.internal_leakage = Number.NaN;
    for (let i = 0; i < 50; i++) {
      solveHydraulicSystem(run1.ctx, run1.comps, run1.conns, run1.compMap, run1.states, 0.02, 'hydraulic');
    }
    expect(Number.isFinite(run1.states.g1.reading)).toBe(true);
    expect(run1.states.g1.reading ?? 0).toBeCloseTo(trapped1, 1);

    run1.gauge.properties.internal_leakage = 1.0;
    for (let i = 0; i < 50; i++) {
      solveHydraulicSystem(run1.ctx, run1.comps, run1.conns, run1.compMap, run1.states, 0.02, 'hydraulic');
    }
    expect(run1.states.g1.reading ?? 0).toBeLessThan(trapped1 - 5);
    expect(run1.states.g1.reading ?? 0).toBeGreaterThanOrEqual(0);

    // Separate run with fault_mode: 'leak' and internal_leakage: 0 -> rapid bleed
    const run2 = setupChargedLine();
    const trapped2 = run2.states.g1.reading ?? 0;
    run2.gauge.properties.internal_leakage = 0;
    run2.gauge.properties.fault_mode = 'leak';
    for (let i = 0; i < 25; i++) {
      solveHydraulicSystem(run2.ctx, run2.comps, run2.conns, run2.compMap, run2.states, 0.02, 'hydraulic');
    }
    expect(run2.states.g1.reading ?? 0).toBeLessThan(trapped2 - 20);
  });
});

describe('Audit Fixes — Per-Network & Per-Branch Electrical Current Isolation', () => {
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

    expect(buildTelemetryCsvFilename('4/2 Main Valve #1')).toBe('fluidsim-telemetry-4-2-main-valve-1.csv');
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
