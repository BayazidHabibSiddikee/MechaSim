import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { SYMBOL_LIST } from '../symbols/catalog';
import {
  COMPONENT_PORT_MAP_BUILDERS,
  computeWorldPortEndpoint,
  getComponentPortMap3D,
  resolveLocalPortSpec,
} from '../components/digitalTwin/portMapping';
import {
  ComponentRig3D,
  buildComponentAssembly3D,
  buildConnectionTube3D,
  buildConnectionTubeFromWorldAnchors,
  resolveWorldPortAnchor,
  updateConnectionTube3D,
  updateCylinderParametricMeshes,
} from '../components/digitalTwin/componentBuilders';
import {
  CAMERA_PRESETS,
  CAMERA_PRESET_ORDER,
  WorldPortAnchorTracker,
  applyCameraPresetToControls,
  computeAssemblyStructureKey,
} from '../components/digitalTwin/DigitalTwinView';
import { TwinMaterialLibrary } from '../components/digitalTwin/materials';
import { CircuitComponent, CircuitConnection } from '../types/circuit';

function makeComp(
  id: string,
  type: string,
  overrides?: Partial<CircuitComponent>
): CircuitComponent {
  return {
    id,
    type,
    name: id,
    x: 0,
    y: 0,
    width: 100,
    height: 60,
    rotation: 0,
    properties: {},
    ...overrides,
  };
}

function makeConn(
  id: string,
  from_component: string,
  from_port: string,
  to_component: string,
  to_port: string
): CircuitConnection {
  return { id, from_component, from_port, to_component, to_port, points: [] };
}

/** Headless TwinMaterialLibrary stub (no HTMLCanvas / WebGL context required) */
function createHeadlessMaterials(): TwinMaterialLibrary {
  const std = () => new THREE.MeshStandardMaterial();
  const phys = new THREE.MeshPhysicalMaterial();
  const line = new THREE.LineBasicMaterial();
  const dummyTex = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
  return {
    anodizedAluminum: std(),
    castIron: std(),
    darkSteel: std(),
    hardChrome: std(),
    hydraulicBlue: std(),
    safetyAmber: std(),
    brassFitting: std(),
    pneumaticCollet: std(),
    terminalRed: std(),
    terminalBlack: std(),
    sinteredBronze: std(),
    matteRubber: std(),
    polycarbonateGlass: phys,
    hydraulicOil: std(),
    dinRailBody: std(),
    selectionAccent: std(),
    collisionAccent: std(),
    collisionWireMat: line,
    collisionMarkerMat: std(),
    workbenchTop: std(),
    gaugeDialTex: dummyTex as unknown as THREE.CanvasTexture,
    workbenchTex: dummyTex as unknown as THREE.CanvasTexture,
    dispose: () => {},
  };
}

describe('3D Internal Port Mapping & Orientation-Accurate Hose Endpoints', () => {
  it('explicitly maps every single catalog component type and every declared internal port without overlap', () => {
    expect(SYMBOL_LIST.length).toBeGreaterThanOrEqual(65);

    for (const def of SYMBOL_LIST) {
      // Every catalog symbol must have an explicit dedicated entry in the port mapping registry
      expect(
        COMPONENT_PORT_MAP_BUILDERS[def.id],
        `Missing explicit 3D port map builder for component type "${def.id}"`
      ).toBeDefined();

      const comp = makeComp(`c_${def.id}`, def.id, {
        properties: { ...def.defaults },
      });
      const portMap = getComponentPortMap3D(comp);

      expect(portMap.portList.length).toBe(def.ports.length);

      for (const pd of def.ports) {
        const key = `${pd.side}:${pd.label}`;
        const spec = portMap.ports[pd.label];
        expect(spec, `Missing port "${pd.label}" on "${def.id}"`).toBeDefined();
        expect(portMap.portsByKey[key]).toBe(spec);
        expect(resolveLocalPortSpec(portMap, pd.label)).toBe(spec);
        expect(resolveLocalPortSpec(portMap, key)).toBe(spec);

        // Unit outward normal & exact tip = mount + dir * length geometry invariant
        expect(spec.outwardDir.length()).toBeCloseTo(1, 5);
        expect(spec.fittingLength).toBeGreaterThan(0.05);
        expect(spec.fittingRadius).toBeGreaterThan(0.02);

        const expectedTip = spec.mountPos
          .clone()
          .addScaledVector(spec.outwardDir, spec.fittingLength);
        expect(spec.tipPos.distanceTo(expectedTip)).toBeLessThan(1e-5);
      }

      // Verify distinct physical port locations (no two ports stacked on top of each other)
      for (let i = 0; i < portMap.portList.length; i++) {
        for (let j = i + 1; j < portMap.portList.length; j++) {
          const d = portMap.portList[i].tipPos.distanceTo(portMap.portList[j].tipPos);
          expect(
            d,
            `Overlapping 3D ports "${portMap.portList[i].label}" and "${portMap.portList[j].label}" on "${def.id}"`
          ).toBeGreaterThan(0.08);
        }
      }
    }
  });

  it('renders physical 3D port fitting meshes in exact geometric coincidence with internal port specs across all 109 catalog symbols', () => {
    expect(SYMBOL_LIST.length).toBeGreaterThanOrEqual(109);
    const mats = createHeadlessMaterials();
    const hadDoc = 'document' in globalThis;
    const prevDoc = (globalThis as Record<string, unknown>).document;
    if (typeof prevDoc === 'undefined') {
      // Minimal Canvas2D stub for OLED readout creation in componentBuilders.ts (9 DIN/source symbols)
      (globalThis as Record<string, unknown>).document = {
        createElement: (tag: string) => {
          if (tag !== 'canvas') return {};
          return {
            width: 256,
            height: 96,
            getContext: () => ({
              fillStyle: '',
              strokeStyle: '',
              lineWidth: 1,
              font: '',
              textAlign: 'center',
              fillRect: () => {},
              strokeRect: () => {},
              fillText: () => {},
              beginPath: () => {},
              moveTo: () => {},
              lineTo: () => {},
              arc: () => {},
              fill: () => {},
              stroke: () => {},
              setLineDash: () => {},
            }),
          };
        },
      };
    }

    try {
      for (const def of SYMBOL_LIST) {
        const comp = makeComp(`all_${def.id}`, def.id, {
          properties: { ...def.defaults, bore: 63, stroke: 250, volume: 2 },
        });
        const rig = buildComponentAssembly3D(comp, 0, 0, mats);
        expect(rig.portMap, `Missing portMap on "${def.id}"`).toBeDefined();
        expect(rig.portMap!.portList.length).toBe(def.ports.length);

        for (const spec of rig.portMap!.portList) {
          let fittingNode: THREE.Object3D | null = null;
          rig.root.traverse((child) => {
            if (
              child.userData.partRole === 'portFitting' &&
              child.userData.portKey === spec.key
            ) {
              fittingNode = child;
            }
          });
          expect(
            fittingNode,
            `Missing 3D fitting mesh for port "${spec.key}" on "${def.id}"`
          ).not.toBeNull();
          const node = fittingNode as unknown as THREE.Object3D;
          expect(node.userData.portLabel).toBe(spec.label);
          const expectedMid = spec.mountPos.clone().add(spec.tipPos).multiplyScalar(0.5);
          expect(node.position.distanceTo(expectedMid)).toBeLessThan(1e-5);
          const actualDir = new THREE.Vector3(0, 1, 0).applyQuaternion(node.quaternion);
          expect(actualDir.distanceTo(spec.outwardDir)).toBeLessThan(1e-5);
          expect(
            resolveWorldPortAnchor(rig, spec.key).pos.distanceTo(
              resolveWorldPortAnchor(rig, spec.label).pos
            )
          ).toBeLessThan(1e-5);
        }
      }
    } finally {
      if (!hadDoc) {
        delete (globalThis as Record<string, unknown>).document;
      } else {
        (globalThis as Record<string, unknown>).document = prevDoc;
      }
    }
  });

  it('falls back safely to rig.portAnchor and +Y normal in resolveWorldPortAnchor for unknown or ambiguous port references', () => {
    const mats = createHeadlessMaterials();
    const cylRig = buildComponentAssembly3D(
      makeComp('c_fb', 'cylinder_double', {
        x: 220,
        y: 180,
        width: 120,
        height: 60,
        rotation: 90,
        properties: { bore: 63, stroke: 250 },
      }),
      100,
      100,
      mats
    );
    cylRig.root.position.y = cylRig.explodeLift;
    cylRig.root.updateMatrixWorld(true);

    // Two bottom ports (A, B) -> side-only lookup 'bottom' is ambiguous
    expect(resolveLocalPortSpec(cylRig.portMap!, 'NONEXISTENT')).toBeNull();
    expect(resolveLocalPortSpec(cylRig.portMap!, '')).toBeNull();
    expect(resolveLocalPortSpec(cylRig.portMap!, 'bottom')).toBeNull();

    const expected = computeWorldPortEndpoint(
      cylRig.portAnchor,
      new THREE.Vector3(0, 1, 0),
      cylRig.root.matrixWorld
    );
    const portA = resolveWorldPortAnchor(cylRig, 'A');
    const portB = resolveWorldPortAnchor(cylRig, 'B');

    for (const ref of ['NONEXISTENT', '', 'bottom']) {
      const fb = resolveWorldPortAnchor(cylRig, ref);
      expect(fb.pos.distanceTo(expected.pos)).toBeLessThan(1e-5);
      expect(fb.dir.distanceTo(expected.dir)).toBeLessThan(1e-5);
      expect(fb.pos.distanceTo(portA.pos)).toBeGreaterThan(0.1);
      expect(fb.pos.distanceTo(portB.pos)).toBeGreaterThan(0.1);
    }

    // Unambiguous single-side lookup resolves cleanly
    const tankRig = buildComponentAssembly3D(makeComp('t_unamb', 'tank', { properties: { volume: 40 } }), 0, 0, mats);
    expect(resolveLocalPortSpec(tankRig.portMap!, 'top')?.label).toBe('T');
  });

  it('accurately transforms internal port positions and exit normals across arbitrary 3D positions and rotations', () => {
    const mats = createHeadlessMaterials();
    const angles = [0, 45, 90, 180, 270];

    for (const deg of angles) {
      const comp = makeComp('val', 'valve_4_2', {
        x: 200,
        y: 120,
        width: 104,
        height: 56,
        rotation: deg,
      });
      const rig = buildComponentAssembly3D(comp, 100, 100, mats);
      const specP = rig.portMap!.ports.P;
      const specA = rig.portMap!.ports.A;

      const worldP = resolveWorldPortAnchor(rig, 'P');
      const worldA = resolveWorldPortAnchor(rig, 'top:A');

      // Analytical clockwise rotation in XZ plane: (x, z) -> (x cos θ - z sin θ, x sin θ + z cos θ)
      const rad = THREE.MathUtils.degToRad(deg);
      const cos = Math.cos(rad);
      const sin = Math.sin(rad);

      const expectedPx = rig.basePos.x + specP.tipPos.x * cos - specP.tipPos.z * sin;
      const expectedPz = rig.basePos.z + specP.tipPos.x * sin + specP.tipPos.z * cos;
      const expectedPDirX = specP.outwardDir.x * cos - specP.outwardDir.z * sin;
      const expectedPDirZ = specP.outwardDir.x * sin + specP.outwardDir.z * cos;

      expect(worldP.pos.x).toBeCloseTo(expectedPx, 5);
      expect(worldP.pos.y).toBeCloseTo(specP.tipPos.y, 5);
      expect(worldP.pos.z).toBeCloseTo(expectedPz, 5);
      expect(worldP.dir.x).toBeCloseTo(expectedPDirX, 5);
      expect(worldP.dir.y).toBeCloseTo(specP.outwardDir.y, 5);
      expect(worldP.dir.z).toBeCloseTo(expectedPDirZ, 5);

      const expectedAx = rig.basePos.x + specA.tipPos.x * cos - specA.tipPos.z * sin;
      const expectedAz = rig.basePos.z + specA.tipPos.x * sin + specA.tipPos.z * cos;
      expect(worldA.pos.x).toBeCloseTo(expectedAx, 5);
      expect(worldA.pos.y).toBeCloseTo(specA.tipPos.y, 5);
      expect(worldA.pos.z).toBeCloseTo(expectedAz, 5);
    }

    // Verify full 3D parent-hierarchy transform with arbitrary quaternion + translation
    const parent = new THREE.Group();
    parent.position.set(1.5, 0.75, -2.0);
    parent.rotation.set(0.25, -Math.PI / 3, 0.15);
    const child = new THREE.Group();
    child.position.set(0.4, 0.2, -0.3);
    parent.add(child);
    parent.updateMatrixWorld(true);

    const localPos = new THREE.Vector3(0.3, 0.5, 0.2);
    const localDir = new THREE.Vector3(0, 0, 1);
    const res = computeWorldPortEndpoint(localPos, localDir, child.matrixWorld);

    const manualPos = localPos.clone().applyMatrix4(child.matrixWorld);
    const q = new THREE.Quaternion();
    child.getWorldQuaternion(q);
    const manualDir = localDir.clone().applyQuaternion(q).normalize();

    expect(res.pos.distanceTo(manualPos)).toBeLessThan(1e-6);
    expect(res.dir.distanceTo(manualDir)).toBeLessThan(1e-6);
  });

  it('connects hose endpoints to exact rotated port tips and tracks live position, rotation, and explode-lift updates', () => {
    const mats = createHeadlessMaterials();
    const valveComp = makeComp('v1', 'valve_4_2', { x: 100, y: 200, width: 104, height: 56, rotation: 90 });
    const cylComp = makeComp('c1', 'cylinder_double', {
      x: 340,
      y: 120,
      width: 120,
      height: 60,
      rotation: 180,
      properties: { bore: 80, rod_diameter: 32, stroke: 300 },
    });

    const valveRig = buildComponentAssembly3D(valveComp, 220, 160, mats);
    const cylRig = buildComponentAssembly3D(cylComp, 220, 160, mats);

    const tubeA = buildConnectionTube3D(
      makeConn('hA', 'v1', 'A', 'c1', 'A'),
      valveRig,
      cylRig,
      false,
      false,
      'A',
      'A'
    );
    const tubeB = buildConnectionTube3D(
      makeConn('hB', 'v1', 'B', 'c1', 'B'),
      valveRig,
      cylRig,
      false,
      false,
      'B',
      'B'
    );

    const startA = resolveWorldPortAnchor(valveRig, 'A');
    const endA = resolveWorldPortAnchor(cylRig, 'A');
    const startB = resolveWorldPortAnchor(valveRig, 'B');
    const endB = resolveWorldPortAnchor(cylRig, 'B');

    expect(tubeA.curve.getPoint(0).distanceTo(startA.pos)).toBeLessThan(1e-4);
    expect(tubeA.curve.getPoint(1).distanceTo(endA.pos)).toBeLessThan(1e-4);
    expect(tubeB.curve.getPoint(0).distanceTo(startB.pos)).toBeLessThan(1e-4);
    expect(tubeB.curve.getPoint(1).distanceTo(endB.pos)).toBeLessThan(1e-4);

    // Simulate Exploded View lift + live orientation rotation and verify updateConnectionTube3D stays locked
    valveRig.root.position.y = valveRig.explodeLift;
    valveRig.root.rotation.y = -THREE.MathUtils.degToRad(270);
    cylRig.root.position.y = cylRig.explodeLift;
    cylRig.root.position.x += 0.65;

    updateConnectionTube3D(tubeA, valveRig, cylRig);
    updateConnectionTube3D(tubeB, valveRig, cylRig);

    const nextStartA = resolveWorldPortAnchor(valveRig, 'A');
    const nextEndA = resolveWorldPortAnchor(cylRig, 'A');
    const nextStartB = resolveWorldPortAnchor(valveRig, 'B');
    const nextEndB = resolveWorldPortAnchor(cylRig, 'B');

    expect(tubeA.curve.getPoint(0).distanceTo(nextStartA.pos)).toBeLessThan(1e-4);
    expect(tubeA.curve.getPoint(1).distanceTo(nextEndA.pos)).toBeLessThan(1e-4);
    expect(tubeB.curve.getPoint(0).distanceTo(nextStartB.pos)).toBeLessThan(1e-4);
    expect(tubeB.curve.getPoint(1).distanceTo(nextEndB.pos)).toBeLessThan(1e-4);
    // Verify elevation actually shifted to match the exploded lift
    expect(tubeA.curve.getPoint(0).y).toBeGreaterThan(startA.pos.y + 0.5);
    expect(tubeA.curve.getPoint(1).y).toBeGreaterThan(endA.pos.y + 0.9);
  });
});

describe('WorldPortAnchorTracker (src/components/digitalTwin/DigitalTwinView.tsx)', () => {
  it('tracks live 3D world-space port coordinates, detects dirty matrices, and updates only affected hoses on move/rotate/explode', () => {
    const mats = createHeadlessMaterials();
    const tracker = new WorldPortAnchorTracker();

    const pumpComp = makeComp('p1', 'gear_pump', { x: 80, y: 260, width: 72, height: 72, rotation: 0 });
    const tankComp = makeComp('t1', 'tank', { x: 80, y: 380, width: 72, height: 48, rotation: 0 });
    const valveComp = makeComp('v1', 'valve_4_2', { x: 240, y: 220, width: 104, height: 56, rotation: 0 });
    const cylComp = makeComp('c1', 'cylinder_double', {
      x: 420,
      y: 140,
      width: 120,
      height: 60,
      rotation: 0,
      properties: { bore: 63, rodDiameter: 28, stroke: 250 },
    });

    const pumpRig = buildComponentAssembly3D(pumpComp, 200, 220, mats);
    const tankRig = buildComponentAssembly3D(tankComp, 200, 220, mats);
    const valveRig = buildComponentAssembly3D(valveComp, 200, 220, mats);
    const cylRig = buildComponentAssembly3D(cylComp, 200, 220, mats);

    const rigs: ComponentRig3D[] = [pumpRig, tankRig, valveRig, cylRig];
    const rigMap = new Map<string, ComponentRig3D>(rigs.map((r) => [r.compId, r]));

    // Initial forced sync populates every port across all 4 rigs
    const initialDirty = tracker.syncAllRigs(rigs, true);
    expect(initialDirty.size).toBe(4);
    const expectedTotalPorts = rigs.reduce((acc, r) => acc + (r.portMap?.portList.length ?? 0), 0);
    expect(tracker.getTrackedPortCount()).toBe(expectedTotalPorts);

    // Idle frame: no rig moved or rotated -> zero dirty components
    const idleDirty = tracker.syncAllRigs(rigs, false);
    expect(idleDirty.size).toBe(0);

    // Verify lookup by label, canonical side:label key, and unambiguous side
    const tankByLabel = tracker.getWorldPortAnchor('t1', 'T');
    const tankByKey = tracker.getWorldPortAnchor('t1', 'top:T');
    const tankBySide = tracker.getWorldPortAnchor('t1', 'top');
    expect(tankByLabel).not.toBeNull();
    expect(tankByKey).not.toBeNull();
    expect(tankBySide).not.toBeNull();
    expect(tankByLabel!.pos.distanceTo(tankByKey!.pos)).toBeLessThan(1e-6);
    expect(tankByLabel!.pos.distanceTo(tankBySide!.pos)).toBeLessThan(1e-6);

    // Build 3 hoses directly from tracked world anchors:
    // hSuction: t1:T -> p1:T (unrelated to valve/cylinder)
    // hWorkA: v1:A -> c1:A
    // hWorkB: v1:B -> c1:B
    const hSuction = buildConnectionTubeFromWorldAnchors(
      makeConn('hSuction', 't1', 'T', 'p1', 'T'),
      tracker.getWorldPortAnchor('t1', 'T')!,
      tracker.getWorldPortAnchor('p1', 'T')!,
      false,
      false,
      'T',
      'T'
    );
    const hWorkA = buildConnectionTubeFromWorldAnchors(
      makeConn('hWorkA', 'v1', 'A', 'c1', 'A'),
      tracker.getWorldPortAnchor('v1', 'A')!,
      tracker.getWorldPortAnchor('c1', 'A')!,
      false,
      false,
      'A',
      'A'
    );
    const hWorkB = buildConnectionTubeFromWorldAnchors(
      makeConn('hWorkB', 'v1', 'B', 'c1', 'B'),
      tracker.getWorldPortAnchor('v1', 'B')!,
      tracker.getWorldPortAnchor('c1', 'B')!,
      false,
      false,
      'B',
      'B'
    );
    const tubes = [hSuction, hWorkA, hWorkB];

    // Confirm initial hose endpoints coincide with tracked world coordinates
    expect(hWorkA.curve.getPoint(0).distanceTo(tracker.getWorldPortAnchor('v1', 'A')!.pos)).toBeLessThan(1e-4);
    expect(hWorkA.curve.getPoint(1).distanceTo(tracker.getWorldPortAnchor('c1', 'A')!.pos)).toBeLessThan(1e-4);

    // Move and rotate ONLY the valve across multiple orientations (45°, 135°, 270°)
    for (const deg of [45, 135, 270]) {
      valveRig.root.position.set(1.25, 0, -0.75);
      valveRig.root.rotation.y = -THREE.MathUtils.degToRad(deg);

      const dirty = tracker.syncAllRigs(rigs, false);
      expect(dirty.size).toBe(1);
      expect(dirty.has('v1')).toBe(true);

      // Only the 2 hoses connected to v1 should be re-routed; hSuction must stay untouched
      const updatedCount = tracker.syncTubes(tubes, rigMap, dirty);
      expect(updatedCount).toBe(2);

      const trackedA = tracker.getWorldPortAnchor('v1', 'A')!;
      const trackedB = tracker.getWorldPortAnchor('v1', 'B')!;
      const analyticalA = resolveWorldPortAnchor(valveRig, 'A');
      const analyticalB = resolveWorldPortAnchor(valveRig, 'B');

      expect(trackedA.pos.distanceTo(analyticalA.pos)).toBeLessThan(1e-6);
      expect(trackedA.dir.distanceTo(analyticalA.dir)).toBeLessThan(1e-6);
      expect(trackedB.pos.distanceTo(analyticalB.pos)).toBeLessThan(1e-6);
      expect(trackedB.dir.distanceTo(analyticalB.dir)).toBeLessThan(1e-6);

      expect(hWorkA.curve.getPoint(0).distanceTo(trackedA.pos)).toBeLessThan(1e-4);
      expect(hWorkB.curve.getPoint(0).distanceTo(trackedB.pos)).toBeLessThan(1e-4);
      expect(hWorkA.curve.getPoint(1).distanceTo(tracker.getWorldPortAnchor('c1', 'A')!.pos)).toBeLessThan(1e-4);
    }

    // Apply Exploded View vertical elevation to the cylinder and verify automatic world tracking
    const prevCylAY = tracker.getWorldPortAnchor('c1', 'A')!.pos.y;
    cylRig.root.position.y = cylRig.explodeLift;
    const explodeDirty = tracker.syncAllRigs(rigs, false);
    expect(explodeDirty.size).toBe(1);
    expect(explodeDirty.has('c1')).toBe(true);
    expect(tracker.syncTubes(tubes, rigMap, explodeDirty)).toBe(2);

    const liftedCylA = tracker.getWorldPortAnchor('c1', 'A')!;
    expect(liftedCylA.pos.y).toBeCloseTo(prevCylAY + cylRig.explodeLift, 5);
    expect(hWorkA.curve.getPoint(1).distanceTo(liftedCylA.pos)).toBeLessThan(1e-4);

    // Removing a component purges all its tracked world anchors cleanly
    const countBeforeRemove = tracker.getTrackedPortCount();
    tracker.removeComponent('t1');
    expect(tracker.getWorldPortAnchor('t1', 'T')).toBeNull();
    expect(tracker.getComponentPortAnchors('t1')).toHaveLength(0);
    expect(tracker.getTrackedPortCount()).toBe(countBeforeRemove - (tankRig.portMap?.portList.length ?? 0));
  });

  it('keeps port anchors and connected tubes coincident after updateCylinderParametricMeshes, rotation, and explode lift', () => {
    const mats = createHeadlessMaterials();
    const tracker = new WorldPortAnchorTracker();

    const valveRig = buildComponentAssembly3D(
      makeComp('v_para', 'valve_4_3', { x: 100, y: 200, width: 120, height: 56, rotation: 0 }),
      200,
      180,
      mats
    );
    const cylRig = buildComponentAssembly3D(
      makeComp('c_para', 'cylinder_double', {
        x: 340,
        y: 160,
        width: 120,
        height: 60,
        rotation: 90,
        properties: { bore: 50, rod_diameter: 20, stroke: 200 },
      }),
      200,
      180,
      mats
    );

    const rigMap = new Map<string, ComponentRig3D>([
      ['v_para', valveRig],
      ['c_para', cylRig],
    ]);
    tracker.syncAllRigs([valveRig, cylRig], true);

    const tubeA = buildConnectionTubeFromWorldAnchors(
      makeConn('tA', 'v_para', 'A', 'c_para', 'A'),
      tracker.getWorldPortAnchor('v_para', 'A')!,
      tracker.getWorldPortAnchor('c_para', 'A')!,
      false,
      false,
      'A',
      'A'
    );
    const tubeB = buildConnectionTubeFromWorldAnchors(
      makeConn('tB', 'v_para', 'B', 'c_para', 'B'),
      tracker.getWorldPortAnchor('v_para', 'B')!,
      tracker.getWorldPortAnchor('c_para', 'B')!,
      false,
      false,
      'B',
      'B'
    );
    const initEndAY = tubeA.curve.getPoint(1).y;

    const newDims = updateCylinderParametricMeshes(
      cylRig,
      { bore: 100, rod_diameter: 40, stroke: 500 },
      mats
    );
    cylRig.root.rotation.y = -THREE.MathUtils.degToRad(225);
    cylRig.root.position.y = cylRig.explodeLift;

    const dirty = tracker.syncAllRigs([valveRig, cylRig], false);
    expect(dirty.has('c_para')).toBe(true);
    expect(tracker.syncTubes([tubeA, tubeB], rigMap, dirty)).toBe(2);

    const worldA = resolveWorldPortAnchor(cylRig, 'A');
    const worldB = resolveWorldPortAnchor(cylRig, 'B');
    expect(tubeA.curve.getPoint(1).distanceTo(worldA.pos)).toBeLessThan(1e-4);
    expect(tubeB.curve.getPoint(1).distanceTo(worldB.pos)).toBeLessThan(1e-4);
    expect(worldA.pos.y).toBeCloseTo(cylRig.portAnchors.A.pos.y + cylRig.explodeLift, 5);
    expect(tubeA.curve.getPoint(1).y).toBeGreaterThan(initEndAY + cylRig.explodeLift);
    expect(worldA.pos.distanceTo(worldB.pos)).toBeCloseTo(newDims.frontCapX - newDims.rearCapX, 4);
  });

  it('keeps computeAssemblyStructureKey stable across moves/rotations and invalidates on parametric or topology edits', () => {
    const baseComps = [
      makeComp('v1', 'valve_4_2', { x: 100, y: 120, rotation: 0 }),
      makeComp('c1', 'cylinder_double', {
        x: 320,
        y: 120,
        rotation: 0,
        properties: { bore: 50, rodDiameter: 25, stroke: 200 },
      }),
    ];
    const baseConns = [makeConn('conn1', 'v1', 'A', 'c1', 'A')];

    const keyBase = computeAssemblyStructureKey(baseComps, baseConns);

    // Translating & rotating components must NOT trigger a GPU mesh rebuild
    const movedRotatedComps = [
      { ...baseComps[0], x: 450, y: 310, rotation: 90 },
      { ...baseComps[1], x: 640, y: 200, rotation: 180 },
    ];
    expect(computeAssemblyStructureKey(movedRotatedComps, baseConns)).toBe(keyBase);

    // Changing bore/rodDiameter/stroke MUST invalidate the structure key so 3D meshes rebuild parametrically
    const resizedComps = [
      baseComps[0],
      { ...baseComps[1], properties: { bore: 80, rodDiameter: 32, stroke: 300 } },
    ];
    expect(computeAssemblyStructureKey(resizedComps, baseConns)).not.toBe(keyBase);

    // Re-wiring a port MUST invalidate the structure key
    const rewiredConns = [makeConn('conn1', 'v1', 'B', 'c1', 'B')];
    expect(computeAssemblyStructureKey(baseComps, rewiredConns)).not.toBe(keyBase);
  });

  it('defines Front, Top, Isometric, and Side camera presets with exact OrbitControls spherical angles', () => {
    expect(CAMERA_PRESET_ORDER).toEqual(['front', 'top', 'iso', 'side']);

    const camera = new THREE.PerspectiveCamera(42, 16 / 9, 0.1, 100);
    let updateCalls = 0;
    const mockControls = {
      target: new THREE.Vector3(),
      update: () => {
        updateCalls++;
        camera.lookAt(mockControls.target);
      },
    };

    const spherical = new THREE.Spherical();
    for (const presetId of CAMERA_PRESET_ORDER) {
      const spec = applyCameraPresetToControls(camera, mockControls, presetId);
      const offset = camera.position.clone().sub(mockControls.target);
      spherical.setFromVector3(offset);

      expect(spherical.radius).toBeCloseTo(spec.distance, 4);
      expect(THREE.MathUtils.radToDeg(spherical.phi)).toBeCloseTo(spec.polarDeg, 3);
      expect(THREE.MathUtils.radToDeg(spherical.theta)).toBeCloseTo(spec.azimuthDeg, 3);
    }

    expect(updateCalls).toBe(4);
    expect(CAMERA_PRESETS.front.label).toBe('Front');
    expect(CAMERA_PRESETS.top.label).toBe('Top');
    expect(CAMERA_PRESETS.iso.label).toBe('Isometric');
    expect(CAMERA_PRESETS.side.label).toBe('Side');
    // Side view sits along +X (azimuth 90°); Front view sits along +Z (azimuth 0°); Top sits overhead (polar < 1°)
    expect(CAMERA_PRESETS.side.pos[0]).toBeGreaterThan(8);
    expect(Math.abs(CAMERA_PRESETS.side.pos[2])).toBeLessThan(1e-4);
    expect(CAMERA_PRESETS.front.pos[2]).toBeGreaterThan(8);
    expect(Math.abs(CAMERA_PRESETS.front.pos[0])).toBeLessThan(1e-4);
    expect(CAMERA_PRESETS.top.pos[1]).toBeGreaterThan(10);
  });
});
