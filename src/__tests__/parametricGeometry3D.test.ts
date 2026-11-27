import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { SYMBOL_LIST } from '../symbols/catalog';
import {
  COMPONENT_GEOMETRY_MAPPERS,
  CYLINDER_RADIAL_SCALE,
  CYLINDER_STROKE_SCALE,
  applyCylinderMaterial3D,
  applyPistonRodExtension,
  buildComponentAssembly3D,
  buildCylinderMeshes3D,
  calculateCylinderBarrelLength,
  calculatePistonRodExtension,
  computeCylinderGeometryParams,
  registerComponentGeometryMapper,
  resolveComponentGeometryMapper,
  updateCylinderParametricMeshes,
} from '../components/digitalTwin/componentBuilders';
import {
  CYLINDER_MATERIAL_OPTIONS,
  TwinMaterialLibrary,
} from '../components/digitalTwin/materials';
import { CircuitComponent } from '../types/circuit';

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

function findMeshByRole(root: THREE.Object3D, role: string): THREE.Mesh | null {
  let found: THREE.Mesh | null = null;
  root.traverse((obj) => {
    if (!found && (obj as THREE.Mesh).isMesh && obj.userData.partRole === role) {
      found = obj as THREE.Mesh;
    }
  });
  return found;
}

function findAllByRole(root: THREE.Object3D, role: string): THREE.Mesh[] {
  const list: THREE.Mesh[] = [];
  root.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh && obj.userData.partRole === role) {
      list.push(obj as THREE.Mesh);
    }
  });
  return list;
}

function makeComp(
  id: string,
  type: string,
  properties: Record<string, number | string | boolean>
): CircuitComponent {
  return {
    id,
    type,
    name: id,
    x: 0,
    y: 0,
    width: 120,
    height: 60,
    rotation: 0,
    properties,
  };
}

describe('Parametric 3D Three.js Mesh Builders (componentBuilders.ts)', () => {
  it('accepts direct { bore, rod_diameter, stroke } inputs and scales every cylinder Three.js mesh dynamically', () => {
    const mats = createHeadlessMaterials();

    const small = buildCylinderMeshes3D({ bore: 40, rod_diameter: 16, stroke: 150 }, mats);
    const large = buildCylinderMeshes3D({ bore: 100, rod_diameter: 45, stroke: 450 }, mats);

    const smallBarrel = findMeshByRole(small.group, 'barrel')!.geometry as THREE.CylinderGeometry;
    const largeBarrel = findMeshByRole(large.group, 'barrel')!.geometry as THREE.CylinderGeometry;
    const smallRod = findMeshByRole(small.group, 'rodShaft')!.geometry as THREE.CylinderGeometry;
    const largeRod = findMeshByRole(large.group, 'rodShaft')!.geometry as THREE.CylinderGeometry;
    const smallCap = findMeshByRole(small.group, 'frontCap')!.geometry as THREE.BoxGeometry;
    const largeCap = findMeshByRole(large.group, 'frontCap')!.geometry as THREE.BoxGeometry;
    const smallGland = findMeshByRole(small.group, 'gland')!.geometry as THREE.CylinderGeometry;
    const largeGland = findMeshByRole(large.group, 'gland')!.geometry as THREE.CylinderGeometry;
    const smallSaddle = findMeshByRole(small.group, 'saddle')!.geometry as THREE.BoxGeometry;
    const largeSaddle = findMeshByRole(large.group, 'saddle')!.geometry as THREE.BoxGeometry;
    const smallClevis = findMeshByRole(small.group, 'clevis')!.geometry as THREE.BoxGeometry;
    const largeClevis = findMeshByRole(large.group, 'clevis')!.geometry as THREE.BoxGeometry;

    // Barrel radius tracks bore; barrel length tracks stroke
    expect(largeBarrel.parameters.radiusTop).toBeGreaterThan(smallBarrel.parameters.radiusTop * 2.2);
    expect(largeBarrel.parameters.height).toBeGreaterThan(smallBarrel.parameters.height * 2.0);

    // Piston rod shaft radius tracks rod_diameter; shaft length tracks stroke
    expect(largeRod.parameters.radiusTop).toBeGreaterThan(smallRod.parameters.radiusTop * 2.5);
    expect(largeRod.parameters.height).toBeGreaterThan(smallRod.parameters.height * 2.4);

    // End caps, rod gland, mounting saddle, and clevis scale with bore/rod/stroke (zero hardcoded sizes)
    expect(largeCap.parameters.height).toBeGreaterThan(smallCap.parameters.height * 2.2);
    expect(largeGland.parameters.radiusTop).toBeGreaterThan(smallGland.parameters.radiusTop * 2.2);
    expect(largeSaddle.parameters.width).toBeGreaterThan(smallSaddle.parameters.width * 2.0);
    expect(largeSaddle.parameters.height).toBeGreaterThan(smallSaddle.parameters.height * 2.0);
    expect(largeClevis.parameters.height).toBeGreaterThan(smallClevis.parameters.height * 2.5);

    // Direct property input matches computeCylinderGeometryParams identically
    const directDims = computeCylinderGeometryParams({ bore: 100, rod_diameter: 45, stroke: 450 });
    expect(largeBarrel.parameters.radiusTop).toBeCloseTo(directDims.boreRadius, 5);
    expect(largeRod.parameters.radiusTop).toBeCloseTo(directDims.rodRadius, 5);
    expect(largeBarrel.parameters.height).toBeCloseTo(directDims.barrelLength, 5);
  });

  it('builds specialized cylinder variants (cushioned screws, multi-stage telescopic sleeves, heavy plunger ram)', () => {
    const mats = createHeadlessMaterials();

    const cushioned = buildCylinderMeshes3D(
      { bore: 63, rod_diameter: 25, stroke: 250, type: 'cylinder_cushioned' },
      mats,
      'cylinder_cushioned'
    );
    expect(findAllByRole(cushioned.group, 'cushionScrew')).toHaveLength(2);

    const telescopic = buildCylinderMeshes3D(
      { bore: 80, rod_diameter: 28, stroke: 600, stages: 4, type: 'cylinder_telescopic' },
      mats,
      'cylinder_telescopic'
    );
    expect(telescopic.telescopicSleeves).toHaveLength(3);
    expect(findAllByRole(telescopic.group, 'telescopicSleeve')).toHaveLength(3);
    // Retracted telescopic barrel must be significantly more compact than a single-stage 600mm stroke barrel
    const singleStage600 = computeCylinderGeometryParams({ bore: 80, stroke: 600 });
    expect(telescopic.dims.barrelLength).toBeLessThan(singleStage600.barrelLength * 0.65);

    const plunger = computeCylinderGeometryParams({ bore: 60, type: 'plunger_cylinder' });
    const stdCyl = computeCylinderGeometryParams({ bore: 60, type: 'cylinder_double' });
    expect(plunger.rodRadius).toBeGreaterThan(stdCyl.rodRadius * 1.5);
  });

  it('dynamically updates an existing cylinder rig in-place via updateCylinderParametricMeshes', () => {
    const mats = createHeadlessMaterials();
    const initialComp = makeComp('cyl_live', 'cylinder_double', {
      bore: 50,
      rod_diameter: 20,
      stroke: 200,
    });
    const rig = buildComponentAssembly3D(initialComp, 0, 0, mats);

    const beforeBarrel = findMeshByRole(rig.root, 'barrel')!.geometry as THREE.CylinderGeometry;
    const beforeRadius = beforeBarrel.parameters.radiusTop;
    const beforeTravel = rig.pistonTravel!;
    const beforePortSep = rig.portAnchors.A.pos.distanceTo(rig.portAnchors.B.pos);

    const updatedDims = updateCylinderParametricMeshes(
      rig,
      { bore: 90, rod_diameter: 36, stroke: 400 },
      mats
    );

    const afterBarrel = findMeshByRole(rig.root, 'barrel')!.geometry as THREE.CylinderGeometry;
    const afterRod = findMeshByRole(rig.root, 'rodShaft')!.geometry as THREE.CylinderGeometry;
    const afterPortSep = rig.portAnchors.A.pos.distanceTo(rig.portAnchors.B.pos);

    expect(afterBarrel.parameters.radiusTop).toBeCloseTo(updatedDims.boreRadius, 5);
    expect(afterBarrel.parameters.radiusTop).toBeGreaterThan(beforeRadius * 1.7);
    expect(afterRod.parameters.radiusTop).toBeCloseTo(updatedDims.rodRadius, 5);
    expect(rig.pistonTravel).toBeCloseTo(beforeTravel * 2, 3);
    expect(afterPortSep).toBeGreaterThan(beforePortSep * 1.6);
  });

  it('scales directional valves, pumps, motors, tanks, accumulators, and inline valves parametrically', () => {
    const mats = createHeadlessMaterials();

    const smallValve = buildComponentAssembly3D(
      makeComp('v_sm', 'valve_4_2', { rated_flow_lpm: 20 }),
      0,
      0,
      mats
    );
    const bigValve = buildComponentAssembly3D(
      makeComp('v_lg', 'valve_4_2', { rated_flow_lpm: 120 }),
      0,
      0,
      mats
    );
    expect(bigValve.spoolTravel!).toBeGreaterThan(smallValve.spoolTravel! * 1.25);
    const vSmBox = findMeshByRole(smallValve.root, 'valveBody')!.geometry as THREE.BoxGeometry;
    const vLgBox = findMeshByRole(bigValve.root, 'valveBody')!.geometry as THREE.BoxGeometry;
    expect(vLgBox.parameters.width).toBeGreaterThan(vSmBox.parameters.width * 1.25);

    const smallPump = buildComponentAssembly3D(
      makeComp('p_sm', 'gear_pump', { flow_rate: 10, pressure_max: 80 }),
      0,
      0,
      mats
    );
    const bigPump = buildComponentAssembly3D(
      makeComp('p_lg', 'piston_pump', { flow_rate: 80, pressure_max: 350 }),
      0,
      0,
      mats
    );
    const pSmHead = findMeshByRole(smallPump.root, 'pumpHead')!.geometry as THREE.BoxGeometry;
    const pLgHead = findMeshByRole(bigPump.root, 'pumpHead')!.geometry as THREE.BoxGeometry;
    expect(pLgHead.parameters.height).toBeGreaterThan(pSmHead.parameters.height * 1.4);

    const smallTank = buildComponentAssembly3D(makeComp('t_sm', 'tank', { volume: 20 }), 0, 0, mats);
    const bigTank = buildComponentAssembly3D(makeComp('t_lg', 'tank', { volume: 150 }), 0, 0, mats);
    const tSmBody = findMeshByRole(smallTank.root, 'tankBody')!.geometry as THREE.BoxGeometry;
    const tLgBody = findMeshByRole(bigTank.root, 'tankBody')!.geometry as THREE.BoxGeometry;
    expect(tLgBody.parameters.width).toBeGreaterThan(tSmBody.parameters.width * 1.35);

    const smallAcc = buildComponentAssembly3D(
      makeComp('a_sm', 'accumulator', { volume: 0.5 }),
      0,
      0,
      mats
    );
    const bigAcc = buildComponentAssembly3D(
      makeComp('a_lg', 'accumulator', { volume: 10 }),
      0,
      0,
      mats
    );
    const aSmShell = findMeshByRole(smallAcc.root, 'accumulatorShell')!
      .geometry as THREE.CylinderGeometry;
    const aLgShell = findMeshByRole(bigAcc.root, 'accumulatorShell')!
      .geometry as THREE.CylinderGeometry;
    expect(aLgShell.parameters.radiusTop).toBeGreaterThan(aSmShell.parameters.radiusTop * 1.3);

    const smallRelief = buildComponentAssembly3D(
      makeComp('r_sm', 'relief_valve', { flow_max: 15 }),
      0,
      0,
      mats
    );
    const bigRelief = buildComponentAssembly3D(
      makeComp('r_lg', 'relief_valve', { flow_max: 140 }),
      0,
      0,
      mats
    );
    const rSmBlock = findMeshByRole(smallRelief.root, 'inlineBlock')!.geometry as THREE.BoxGeometry;
    const rLgBlock = findMeshByRole(bigRelief.root, 'inlineBlock')!.geometry as THREE.BoxGeometry;
    expect(rLgBlock.parameters.width).toBeGreaterThan(rSmBlock.parameters.width * 1.3);
  });

  it('consumes camelCase { bore, rodDiameter, stroke } on CircuitComponent and routes all 65 types via the dynamic geometry mapping registry', () => {
    const mats = createHeadlessMaterials();

    // 1. Every catalog component type must be mapped in COMPONENT_GEOMETRY_MAPPERS
    expect(SYMBOL_LIST.length).toBeGreaterThanOrEqual(65);
    for (const def of SYMBOL_LIST) {
      expect(
        COMPONENT_GEOMETRY_MAPPERS[def.id],
        `Missing dynamic geometry mapper for "${def.id}"`
      ).toBeDefined();
      expect(resolveComponentGeometryMapper(def.id)).toBe(COMPONENT_GEOMETRY_MAPPERS[def.id]);
    }

    // 2. CircuitComponent with camelCase `rodDiameter` matches snake_case `rod_diameter` identically
    const camelComp = makeComp('cyl_camel', 'cylinder_double', {
      bore: 80,
      rodDiameter: 38,
      stroke: 350,
    });
    const snakeComp = makeComp('cyl_snake', 'cylinder_double', {
      bore: 80,
      rod_diameter: 38,
      stroke: 350,
    });
    const camelRig = buildComponentAssembly3D(camelComp, 0, 0, mats);
    const snakeRig = buildComponentAssembly3D(snakeComp, 0, 0, mats);

    const camelRod = findMeshByRole(camelRig.root, 'rodShaft')!.geometry as THREE.CylinderGeometry;
    const snakeRod = findMeshByRole(snakeRig.root, 'rodShaft')!.geometry as THREE.CylinderGeometry;
    const camelBarrel = findMeshByRole(camelRig.root, 'barrel')!.geometry as THREE.CylinderGeometry;
    const snakeBarrel = findMeshByRole(snakeRig.root, 'barrel')!.geometry as THREE.CylinderGeometry;

    expect(camelRig.cylinderDims!.rodDiameterMm).toBe(38);
    expect(camelRod.parameters.radiusTop).toBeCloseTo(snakeRod.parameters.radiusTop, 6);
    expect(camelBarrel.parameters.radiusTop).toBeCloseTo(snakeBarrel.parameters.radiusTop, 6);
    expect(camelBarrel.parameters.height).toBeCloseTo(snakeBarrel.parameters.height, 6);
    expect(camelRig.pistonTravel).toBeCloseTo(snakeRig.pistonTravel!, 6);

    // 3. Dynamic runtime registration of custom component geometry mappers
    const customType = 'custom_test_actuator';
    registerComponentGeometryMapper(customType, ({ comp, rig }) => {
      const r = Number(comp.properties.bore ?? 40) * 0.01;
      const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 0.5, 12), mats.anodizedAluminum);
      m.position.set(0, 0.25, 0);
      m.userData.partRole = 'customBody';
      rig.root.add(m);
      return { explodeLift: 0.9, selectionRadius: r + 0.3 };
    });

    const customRig = buildComponentAssembly3D(
      makeComp('custom1', customType, { bore: 75 }),
      0,
      0,
      mats
    );
    const customMesh = findMeshByRole(customRig.root, 'customBody')!.geometry as THREE.CylinderGeometry;
    expect(customMesh.parameters.radiusTop).toBeCloseTo(0.75, 5);
    expect(customRig.explodeLift).toBe(0.9);
    delete COMPONENT_GEOMETRY_MAPPERS[customType];
  });

  it('dynamically calculates cylinder barrel length and piston rod extension continuously across the full ISO bore, rodDiameter, and stroke range', () => {
    const mats = createHeadlessMaterials();

    // 1. Verify continuous scaling (no flat clamping floors at low strokes or ceilings at large bores)
    const microComp = makeComp('c_micro', 'cylinder_double', { bore: 20, rodDiameter: 8, stroke: 30 });
    const smallComp = makeComp('c_small', 'cylinder_double', { bore: 20, rodDiameter: 8, stroke: 60 });
    const heavyComp = makeComp('c_heavy', 'cylinder_double', { bore: 200, rodDiameter: 90, stroke: 1000 });
    const heavierRodComp = makeComp('c_rod', 'cylinder_double', { bore: 80, rodDiameter: 50, stroke: 250 });
    const lighterRodComp = makeComp('c_rod_lt', 'cylinder_double', { bore: 80, rodDiameter: 20, stroke: 250 });

    const microLen = calculateCylinderBarrelLength(microComp);
    const smallLen = calculateCylinderBarrelLength(smallComp);
    const heavyLen = calculateCylinderBarrelLength(heavyComp);

    // 60mm stroke must be strictly longer than 30mm stroke by exact 30mm * CYLINDER_STROKE_SCALE
    expect(smallLen - microLen).toBeCloseTo(30 * CYLINDER_STROKE_SCALE, 6);
    // Heavy 200mm bore / 1000mm stroke must scale continuously without 0.5m bore or 2.2m stroke ceiling
    const heavyDims = computeCylinderGeometryParams(heavyComp);
    expect(heavyDims.boreRadius).toBeCloseTo((200 / 2) * CYLINDER_RADIAL_SCALE, 6);
    expect(heavyDims.strokeTravel).toBeCloseTo(1000 * CYLINDER_STROKE_SCALE, 6);
    expect(heavyLen).toBeCloseTo(heavyDims.strokeTravel + heavyDims.deadLength, 6);
    // Heavier rod diameter increases piston/rod-hub dead length and therefore barrel length
    expect(calculateCylinderBarrelLength(heavierRodComp)).toBeGreaterThan(
      calculateCylinderBarrelLength(lighterRodComp)
    );

    // 2. Verify calculatePistonRodExtension kinematics at 0%, 50%, and 100% extension
    const stdComp = makeComp('c_std', 'cylinder_double', {
      bore: 63,
      rodDiameter: 28,
      stroke: 300,
    });
    const stdDims = computeCylinderGeometryParams(stdComp);
    const ext0 = calculatePistonRodExtension(stdComp, 0);
    const ext50 = calculatePistonRodExtension(stdComp, 0.5);
    const ext100 = calculatePistonRodExtension(stdComp, 1);

    expect(ext0.extensionMeters).toBeCloseTo(0, 6);
    expect(ext0.rodGroupX).toBeCloseTo(stdDims.pistonRestX, 6);
    expect(ext50.extensionMm).toBeCloseTo(150, 5);
    expect(ext50.extensionMeters).toBeCloseTo(150 * CYLINDER_STROKE_SCALE, 6);
    expect(ext100.extensionMm).toBeCloseTo(300, 5);
    expect(ext100.rodGroupX - ext0.rodGroupX).toBeCloseTo(300 * CYLINDER_STROKE_SCALE, 6);
    expect(ext100.overallLength - ext0.overallLength).toBeCloseTo(300 * CYLINDER_STROKE_SCALE, 6);

    // 3. Verify applyPistonRodExtension updates live rig meshes (including telescopic sleeves) & preserves extension across rebuilds
    const teleComp = makeComp('c_tele', 'cylinder_telescopic', {
      bore: 80,
      rodDiameter: 28,
      stroke: 600,
      stages: 4,
      extension: 0.25,
    });
    const teleRig = buildComponentAssembly3D(teleComp, 0, 0, mats);
    const initExt = calculatePistonRodExtension(teleRig.cylinderDims!, 0.25);
    expect(teleRig.pistonRod!.position.x).toBeCloseTo(initExt.rodGroupX, 5);
    expect(teleRig.telescopicSleeves![0].mesh.position.x).toBeCloseTo(initExt.sleevePositions[0], 5);

    // Snap to 80% extension via applyPistonRodExtension
    const applied = applyPistonRodExtension(teleRig, 0.8);
    expect(applied).not.toBeNull();
    expect(teleRig.pistonRod!.position.x).toBeCloseTo(applied!.rodGroupX, 5);
    expect(teleRig.telescopicSleeves![2].mesh.position.x).toBeCloseTo(applied!.sleevePositions[2], 5);

    // Smoothly damp toward 100% extension
    const beforeDampX = teleRig.pistonRod!.position.x;
    applyPistonRodExtension(teleRig, 1.0, 0.05);
    const target100 = calculatePistonRodExtension(teleRig.cylinderDims!, 1.0).rodGroupX;
    expect(teleRig.pistonRod!.position.x).toBeGreaterThan(beforeDampX);
    expect(teleRig.pistonRod!.position.x).toBeLessThan(target100);

    // Parametric in-place update preserves current stroke extension ratio on a double-acting cylinder
    const liveRig = buildComponentAssembly3D(stdComp, 0, 0, mats);
    applyPistonRodExtension(liveRig, 0.6);
    const resizedDims = updateCylinderParametricMeshes(
      liveRig,
      { bore: 100, rodDiameter: 45, stroke: 500 },
      mats
    );
    const expectedResizedExt = calculatePistonRodExtension(resizedDims, 0.6);
    expect(liveRig.pistonRod!.position.x).toBeCloseTo(expectedResizedExt.rodGroupX, 5);
  });

  it('applies Three.js MeshPhysicalMaterial presets to cylinder meshes and switches materials in-place without rebuilding geometry', () => {
    const mats = createHeadlessMaterials();
    const cylComp = makeComp('cyl_mat', 'cylinder_double', {
      bore: 63,
      rodDiameter: 28,
      stroke: 250,
      material: 'anodized_aluminum',
    });

    const rig = buildComponentAssembly3D(cylComp, 0, 0, mats);
    const barrelMesh = findMeshByRole(rig.root, 'barrel')!;
    const frontCapMesh = findMeshByRole(rig.root, 'frontCap')!;
    const saddleMesh = findMeshByRole(rig.root, 'saddle')!;

    // Default anodized aluminum uses MeshPhysicalMaterial
    expect(rig.cylinderMaterialId).toBe('anodized_aluminum');
    expect(barrelMesh.material).toBeInstanceOf(THREE.MeshPhysicalMaterial);
    expect(frontCapMesh.material).toBeInstanceOf(THREE.MeshPhysicalMaterial);
    expect(saddleMesh.material).toBeInstanceOf(THREE.MeshPhysicalMaterial);
    const aluMat = barrelMesh.material as THREE.MeshPhysicalMaterial;
    const origBarrelGeoUuid = barrelMesh.geometry.uuid;

    // Switch to polished_steel in-place -> same geometry instance, mirror-smooth high-clearcoat MeshPhysicalMaterial
    const appliedId = applyCylinderMaterial3D(rig, 'polished_steel', mats);
    expect(appliedId).toBe('polished_steel');
    expect(rig.cylinderMaterialId).toBe('polished_steel');
    expect(barrelMesh.geometry.uuid).toBe(origBarrelGeoUuid);

    const steelMat = barrelMesh.material as THREE.MeshPhysicalMaterial;
    expect(steelMat).toBeInstanceOf(THREE.MeshPhysicalMaterial);
    expect(steelMat.metalness).toBeGreaterThan(aluMat.metalness);
    expect(steelMat.roughness).toBeLessThan(aluMat.roughness);
    expect(steelMat.clearcoat).toBeGreaterThan(aluMat.clearcoat);

    // Every dropdown preset resolves cleanly to a distinct MeshPhysicalMaterial set
    for (const opt of CYLINDER_MATERIAL_OPTIONS) {
      expect(applyCylinderMaterial3D(rig, opt.id, mats)).toBe(opt.id);
      const m = barrelMesh.material as THREE.MeshPhysicalMaterial;
      expect(m).toBeInstanceOf(THREE.MeshPhysicalMaterial);
      expect(m.clearcoat).toBeGreaterThan(0);
    }

    // Carbon composite includes physical sheen and high clearcoat
    applyCylinderMaterial3D(rig, 'carbon_composite', mats);
    const carbonMat = barrelMesh.material as THREE.MeshPhysicalMaterial;
    expect(carbonMat.clearcoat).toBeGreaterThan(0.9);
    expect(carbonMat.sheen).toBeGreaterThan(0.2);

    // Unknown material safely falls back to anodized_aluminum
    expect(applyCylinderMaterial3D(rig, 'nonexistent_finish', mats)).toBe('anodized_aluminum');
  });

  it('builds and updates cylinder_single, cylinder_telescopic, and cylinder_cushioned via buildComponentAssembly3D and updateCylinderParametricMeshes', () => {
    const mats = createHeadlessMaterials();

    // 1. Single-acting cylinder (ports A & T, no telescopic sleeves or cushion screws)
    const singleRig = buildComponentAssembly3D(
      makeComp('cs1', 'cylinder_single', { bore: 50, rod_diameter: 20, stroke: 200 }),
      0,
      0,
      mats
    );
    expect(singleRig.portMap!.portList.map((p) => p.label)).toEqual(['A', 'T']);
    expect(singleRig.telescopicSleeves).toHaveLength(0);
    expect(findAllByRole(singleRig.root, 'cushionScrew')).toHaveLength(0);

    const beforeSingleSpan = singleRig.portAnchors.A.pos.distanceTo(singleRig.portAnchors.T.pos);
    const nextSingle = updateCylinderParametricMeshes(
      singleRig,
      { bore: 80, rod_diameter: 32, stroke: 350 },
      mats
    );
    const singleBarrel = findMeshByRole(singleRig.root, 'barrel')!.geometry as THREE.CylinderGeometry;
    const singleRod = findMeshByRole(singleRig.root, 'rodShaft')!.geometry as THREE.CylinderGeometry;
    expect(singleBarrel.parameters.radiusTop).toBeCloseTo(nextSingle.boreRadius, 5);
    expect(singleRod.parameters.radiusTop).toBeCloseTo(nextSingle.rodRadius, 5);
    expect(singleRig.portAnchors.T.pos.x).toBeCloseTo(nextSingle.frontCapX, 5);
    expect(singleRig.portAnchors.A.pos.distanceTo(singleRig.portAnchors.T.pos)).toBeGreaterThan(
      beforeSingleSpan * 1.5
    );

    // 2. Multi-stage telescopic cylinder: dynamic stage count change & extension preservation
    const teleRig = buildComponentAssembly3D(
      makeComp('ct1', 'cylinder_telescopic', { bore: 80, rod_diameter: 28, stroke: 400, stages: 3 }),
      0,
      0,
      mats
    );
    expect(teleRig.telescopicSleeves).toHaveLength(2);
    expect(findAllByRole(teleRig.root, 'telescopicSleeve')).toHaveLength(2);
    const s0Geo = teleRig.telescopicSleeves![0].mesh.geometry as THREE.CylinderGeometry;
    const s1Geo = teleRig.telescopicSleeves![1].mesh.geometry as THREE.CylinderGeometry;
    expect(s0Geo.parameters.radiusTop).toBeGreaterThan(s1Geo.parameters.radiusTop);
    expect(s1Geo.parameters.radiusTop).toBeGreaterThan(teleRig.cylinderDims!.rodRadius);

    applyPistonRodExtension(teleRig, 0.5);
    const nextTele = updateCylinderParametricMeshes(
      teleRig,
      { bore: 120, rod_diameter: 40, stroke: 800, stages: 5 },
      mats
    );
    expect(teleRig.telescopicSleeves).toHaveLength(4);
    expect(findAllByRole(teleRig.root, 'telescopicSleeve')).toHaveLength(4);
    const expectedTeleExt = calculatePistonRodExtension(nextTele, 0.5);
    expect(teleRig.pistonRod!.position.x).toBeCloseTo(expectedTeleExt.rodGroupX, 5);
    expect(teleRig.telescopicSleeves![3].mesh.position.x).toBeCloseTo(
      expectedTeleExt.sleevePositions[3],
      5
    );

    // 3. Cushioned cylinder: cushionScrew scaling & cap span updates
    const cushRig = buildComponentAssembly3D(
      makeComp('cc1', 'cylinder_cushioned', { bore: 63, rod_diameter: 25, stroke: 250 }),
      0,
      0,
      mats
    );
    const initScrews = findAllByRole(cushRig.root, 'cushionScrew');
    expect(initScrews).toHaveLength(2);
    const initSpan = Math.abs(initScrews[0].position.x - initScrews[1].position.x);

    const nextCush = updateCylinderParametricMeshes(
      cushRig,
      { bore: 100, rod_diameter: 45, stroke: 500 },
      mats
    );
    const updatedScrews = findAllByRole(cushRig.root, 'cushionScrew');
    expect(updatedScrews).toHaveLength(2);
    const updatedScrewGeo = updatedScrews[0].geometry as THREE.CylinderGeometry;
    expect(updatedScrewGeo.parameters.radiusTop).toBeCloseTo(nextCush.boreRadius * 0.11, 5);
    const updatedSpan = Math.abs(updatedScrews[0].position.x - updatedScrews[1].position.x);
    expect(updatedSpan).toBeCloseTo(nextCush.frontCapX - nextCush.rearCapX, 5);
    expect(updatedSpan).toBeGreaterThan(initSpan * 1.5);
  });

  it('enforces parametric clamping invariants on bore, rod_diameter vs bore, stroke, stages, and extension', () => {
    // Bore bounds [10, 400] mm
    expect(computeCylinderGeometryParams({ bore: 2, stroke: 200 }).boreMm).toBe(10);
    expect(computeCylinderGeometryParams({ bore: -25, stroke: 200 }).boreMm).toBe(10);
    expect(computeCylinderGeometryParams({ bore: 999, stroke: 200 }).boreMm).toBe(400);

    // rod_diameter upper bound <= 0.88 * bore
    const overRod = computeCylinderGeometryParams({ bore: 50, rod_diameter: 60, stroke: 200 });
    expect(overRod.rodDiameterMm).toBeCloseTo(44, 5);
    expect(overRod.rodRadius).toBeCloseTo(overRod.boreRadius * 0.88, 6);

    const equalRod = computeCylinderGeometryParams({ bore: 50, rod_diameter: 50, stroke: 200 });
    expect(equalRod.rodDiameterMm).toBeCloseTo(44, 5);

    // rod_diameter lower bound >= max(4, 0.16 * bore)
    expect(computeCylinderGeometryParams({ bore: 100, rod_diameter: 2, stroke: 200 }).rodDiameterMm).toBeCloseTo(
      16,
      5
    );
    expect(computeCylinderGeometryParams({ bore: 10, rod_diameter: 1, stroke: 200 }).rodDiameterMm).toBe(4);

    // Non-positive or NaN rod_diameter falls back to default (0.4 * bore standard, 0.72 * bore plunger)
    expect(computeCylinderGeometryParams({ bore: 50, rod_diameter: 0 }).rodDiameterMm).toBe(20);
    expect(computeCylinderGeometryParams({ bore: 50, rod_diameter: -10 }).rodDiameterMm).toBe(20);
    expect(computeCylinderGeometryParams({ bore: 50, rod_diameter: Number.NaN }).rodDiameterMm).toBe(20);
    expect(
      computeCylinderGeometryParams({ bore: 50, rod_diameter: Number.NaN, type: 'plunger_cylinder' })
        .rodDiameterMm
    ).toBe(36);

    // Stroke bounds [20, 2000] mm
    expect(computeCylinderGeometryParams({ bore: 50, stroke: 5 }).strokeMm).toBe(20);
    expect(computeCylinderGeometryParams({ bore: 50, stroke: -50 }).strokeMm).toBe(20);
    expect(computeCylinderGeometryParams({ bore: 50, stroke: 5000 }).strokeMm).toBe(2000);

    // Telescopic stages bounds [2, 5]; non-telescopic locked to 1
    expect(
      computeCylinderGeometryParams({ bore: 80, stroke: 400, stages: 1, type: 'cylinder_telescopic' }).stages
    ).toBe(2);
    expect(
      computeCylinderGeometryParams({ bore: 80, stroke: 400, stages: 9, type: 'cylinder_telescopic' }).stages
    ).toBe(5);
    expect(
      computeCylinderGeometryParams({ bore: 80, stroke: 400, stages: 4, type: 'cylinder_double' }).stages
    ).toBe(1);

    // Extension fraction bounds [0, 1] with NaN guard
    expect(calculatePistonRodExtension({ bore: 50, stroke: 200 }, -0.5).extensionFraction).toBe(0);
    expect(calculatePistonRodExtension({ bore: 50, stroke: 200 }, 2.5).extensionFraction).toBe(1);
    expect(calculatePistonRodExtension({ bore: 50, stroke: 200 }, Number.NaN).extensionFraction).toBe(0);
  });
});
