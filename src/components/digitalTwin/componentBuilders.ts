import * as THREE from 'three';
import { CircuitComponent, CircuitConnection } from '../../types/circuit';
import {
  CYLINDER_TYPES,
  DIGITAL_TYPES,
  DIRECTIONAL_VALVE_TYPES,
  DRAIN_TYPES,
  ELECTRICAL_TYPES,
  GAUGE_TYPES,
  MOTOR_TYPES,
  PRESSURE_SOURCE_TYPES,
} from '../../symbols/catalog';
import { TwinMaterialLibrary } from './materials';

export interface ComponentRig3D {
  compId: string;
  compType: string;
  root: THREE.Group;
  basePos: THREE.Vector3;
  explodeLift: number;
  portAnchor: THREE.Vector3;
  selectionRing: THREE.Mesh;
  // Live-animated sub-assemblies driven by SimulationSnapshot
  pistonRod?: THREE.Group;
  pistonTravel?: number;
  rotor?: THREE.Group;
  needle?: THREE.Object3D;
  spool?: THREE.Object3D;
  oilMesh?: THREE.Mesh;
  oilMaxH?: number;
  oilBaseY?: number;
  lever?: THREE.Object3D;
  statusLedMat?: THREE.MeshStandardMaterial;
  solenoidMatA?: THREE.MeshStandardMaterial;
  solenoidMatB?: THREE.MeshStandardMaterial;
  ownedMaterials: THREE.Material[];
}

export interface ConnectionTube3D {
  connId: string;
  domain: 'fluid' | 'electrical' | 'digital';
  mesh: THREE.Mesh;
  material: THREE.MeshStandardMaterial;
}

const WORLD_SCALE = 0.015; // Maps 2D schematic pixels (~600x450) into ~9m x 6.7m optical bench

/** Maps 2D schematic center coordinates into grounded 3D test-bench coordinates (X, 0, Z). */
export function schematicToWorldXZ(
  comp: CircuitComponent,
  centerX: number,
  centerY: number
): THREE.Vector3 {
  const cx = comp.x + comp.width / 2 - centerX;
  const cy = comp.y + comp.height / 2 - centerY;
  return new THREE.Vector3(cx * WORLD_SCALE, 0, cy * WORLD_SCALE);
}

function enableShadows(group: THREE.Object3D, cast = true, receive = true) {
  group.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh) {
      obj.castShadow = cast;
      obj.receiveShadow = receive;
    }
  });
}

function tagPickable(group: THREE.Object3D, compId: string) {
  group.userData.compId = compId;
  group.traverse((obj) => {
    obj.userData.compId = compId;
  });
}

function createSelectionRing(radius: number, mats: TwinMaterialLibrary): THREE.Mesh {
  const geo = new THREE.RingGeometry(radius, radius + 0.06, 36);
  const mesh = new THREE.Mesh(geo, mats.selectionAccent);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = 0.015;
  mesh.visible = false;
  return mesh;
}

/**
 * Builds a grounded (bottom-center pivot y=0), multi-part industrial 3D assembly
 * corresponding to a 2D circuit component.
 */
export function buildComponentAssembly3D(
  comp: CircuitComponent,
  centerX: number,
  centerY: number,
  mats: TwinMaterialLibrary
): ComponentRig3D {
  const root = new THREE.Group();
  const basePos = schematicToWorldXZ(comp, centerX, centerY);
  root.position.copy(basePos);
  root.rotation.y = -THREE.MathUtils.degToRad(comp.rotation || 0);

  const ownedMaterials: THREE.Material[] = [];
  const rig: ComponentRig3D = {
    compId: comp.id,
    compType: comp.type,
    root,
    basePos: basePos.clone(),
    explodeLift: 0.4,
    portAnchor: new THREE.Vector3(0, 0.35, 0),
    selectionRing: createSelectionRing(0.75, mats),
    ownedMaterials,
  };

  if (CYLINDER_TYPES.has(comp.type)) {
    rig.explodeLift = 1.05;
    rig.portAnchor.set(0, 0.42, 0.24);
    rig.selectionRing = createSelectionRing(1.05, mats);

    // 1. Mounting base saddle
    const saddle = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.14, 0.62), mats.castIron);
    saddle.position.set(0, 0.07, 0);
    root.add(saddle);

    // 2. Anodized cylinder barrel
    const barrel = new THREE.Mesh(
      new THREE.CylinderGeometry(0.24, 0.24, 1.32, 24),
      mats.anodizedAluminum
    );
    barrel.rotation.z = Math.PI / 2;
    barrel.position.set(-0.08, 0.42, 0);
    root.add(barrel);

    // 3. Machined front & rear square end-caps
    const capGeo = new THREE.BoxGeometry(0.14, 0.56, 0.56);
    const rearCap = new THREE.Mesh(capGeo, mats.hydraulicBlue);
    rearCap.position.set(-0.74, 0.42, 0);
    const frontCap = new THREE.Mesh(capGeo, mats.hydraulicBlue);
    frontCap.position.set(0.58, 0.42, 0);
    root.add(rearCap, frontCap);

    // 4. Four stainless tie-rods connecting the end caps
    const rodGeo = new THREE.CylinderGeometry(0.025, 0.025, 1.46, 10);
    const offsets: Array<[number, number]> = [
      [0.21, 0.21],
      [0.21, -0.21],
      [-0.21, 0.21],
      [-0.21, -0.21],
    ];
    for (const [oy, oz] of offsets) {
      const tie = new THREE.Mesh(rodGeo, mats.darkSteel);
      tie.rotation.z = Math.PI / 2;
      tie.position.set(-0.08, 0.42 + oy, oz);
      root.add(tie);
    }

    // 5. Brass hydraulic port fittings A & B
    const fitGeo = new THREE.CylinderGeometry(0.055, 0.055, 0.14, 12);
    const portA = new THREE.Mesh(fitGeo, mats.brassFitting);
    portA.position.set(-0.74, 0.75, 0);
    const portB = new THREE.Mesh(fitGeo, mats.brassFitting);
    portB.position.set(0.58, 0.75, 0);
    root.add(portA, portB);

    // 6. Sliding hard-chrome piston rod + clevis eye
    const pistonRod = new THREE.Group();
    pistonRod.position.set(0.58, 0.42, 0);

    const shaft = new THREE.Mesh(
      new THREE.CylinderGeometry(0.095, 0.095, 1.05, 20),
      mats.hardChrome
    );
    shaft.rotation.z = Math.PI / 2;
    shaft.position.set(0.28, 0, 0);
    pistonRod.add(shaft);

    const clevis = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.24, 0.22), mats.safetyAmber);
    clevis.position.set(0.84, 0, 0);
    pistonRod.add(clevis);

    const pin = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.28, 12), mats.darkSteel);
    pin.rotation.x = Math.PI / 2;
    pin.position.set(0.86, 0, 0);
    pistonRod.add(pin);

    root.add(pistonRod);
    rig.pistonRod = pistonRod;
    rig.pistonTravel = 0.72;
  } else if (DIRECTIONAL_VALVE_TYPES.has(comp.type)) {
    rig.explodeLift = 0.65;
    rig.portAnchor.set(0, 0.46, 0);
    rig.selectionRing = createSelectionRing(0.82, mats);

    // 1. Machined manifold subplate
    const subplate = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.16, 0.72), mats.anodizedAluminum);
    subplate.position.set(0, 0.08, 0);
    root.add(subplate);

    // 2. Cast-iron directional valve block
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.42, 0.56), mats.castIron);
    body.position.set(0, 0.37, 0);
    root.add(body);

    // 3. Top brass port bosses
    const portGeo = new THREE.CylinderGeometry(0.055, 0.055, 0.12, 12);
    for (const px of [-0.22, 0.22]) {
      const p = new THREE.Mesh(portGeo, mats.brassFitting);
      p.position.set(px, 0.63, 0);
      root.add(p);
    }

    // 4. Dual industrial solenoid coil housings + live indicator LEDs
    const solMatA = new THREE.MeshStandardMaterial({
      color: 0x334155,
      emissive: 0x000000,
      emissiveIntensity: 0,
      metalness: 0.3,
      roughness: 0.45,
    });
    const solMatB = new THREE.MeshStandardMaterial({
      color: 0x334155,
      emissive: 0x000000,
      emissiveIntensity: 0,
      metalness: 0.3,
      roughness: 0.45,
    });
    ownedMaterials.push(solMatA, solMatB);

    const coilA = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.34, 0.38), mats.darkSteel);
    coilA.position.set(-0.58, 0.37, 0);
    const ledA = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.08, 0.16), solMatA);
    ledA.position.set(-0.58, 0.57, 0);
    root.add(coilA, ledA);

    const coilB = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.34, 0.38), mats.darkSteel);
    coilB.position.set(0.58, 0.37, 0);
    const ledB = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.08, 0.16), solMatB);
    ledB.position.set(0.58, 0.57, 0);
    root.add(coilB, ledB);

    // 5. Visible sliding chrome spool indicator bar across front face
    const spool = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.12, 0.08), mats.safetyAmber);
    spool.position.set(0, 0.37, 0.31);
    root.add(spool);

    rig.spool = spool;
    rig.solenoidMatA = solMatA;
    rig.solenoidMatB = solMatB;
  } else if (PRESSURE_SOURCE_TYPES.has(comp.type)) {
    rig.explodeLift = 0.55;
    rig.portAnchor.set(0.28, 0.52, 0);
    rig.selectionRing = createSelectionRing(0.88, mats);

    // 1. Heavy steel skid base
    const skid = new THREE.Mesh(new THREE.BoxGeometry(1.32, 0.12, 0.78), mats.darkSteel);
    skid.position.set(0, 0.06, 0);
    root.add(skid);

    // 2. Electric motor housing (blue enamel) + cooling fins
    const motorShell = new THREE.Mesh(
      new THREE.CylinderGeometry(0.32, 0.32, 0.68, 24),
      mats.hydraulicBlue
    );
    motorShell.rotation.z = Math.PI / 2;
    motorShell.position.set(-0.24, 0.44, 0);
    root.add(motorShell);

    const finGeo = new THREE.CylinderGeometry(0.35, 0.35, 0.03, 24);
    for (let i = -2; i <= 2; i++) {
      const fin = new THREE.Mesh(finGeo, mats.hydraulicBlue);
      fin.rotation.z = Math.PI / 2;
      fin.position.set(-0.24 + i * 0.12, 0.44, 0);
      root.add(fin);
    }

    // 3. Bell housing + gear pump head
    const bell = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.24, 0.22, 18), mats.anodizedAluminum);
    bell.rotation.z = Math.PI / 2;
    bell.position.set(0.21, 0.44, 0);
    root.add(bell);

    const head = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.42, 0.42), mats.castIron);
    head.position.set(0.46, 0.44, 0);
    root.add(head);

    // 4. Brass discharge flange
    const flange = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.18, 12), mats.brassFitting);
    flange.position.set(0.46, 0.72, 0);
    root.add(flange);

    // 5. Spinning rear cooling fan rotor
    const rotor = new THREE.Group();
    rotor.position.set(-0.62, 0.44, 0);
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.08, 14), mats.hardChrome);
    hub.rotation.z = Math.PI / 2;
    rotor.add(hub);
    for (let b = 0; b < 4; b++) {
      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.46, 0.08), mats.safetyAmber);
      blade.rotation.x = (b * Math.PI) / 4;
      rotor.add(blade);
    }
    root.add(rotor);
    rig.rotor = rotor;
  } else if (MOTOR_TYPES.has(comp.type)) {
    rig.explodeLift = 0.85;
    rig.portAnchor.set(0, 0.56, 0);
    rig.selectionRing = createSelectionRing(0.78, mats);

    const base = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.12, 0.7), mats.castIron);
    base.position.set(0, 0.06, 0);
    root.add(base);

    const casing = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.34, 0.56, 24), mats.hydraulicBlue);
    casing.rotation.z = Math.PI / 2;
    casing.position.set(-0.08, 0.46, 0);
    root.add(casing);

    const p1 = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.14, 12), mats.brassFitting);
    p1.position.set(-0.18, 0.84, 0);
    const p2 = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.14, 12), mats.brassFitting);
    p2.position.set(0.04, 0.84, 0);
    root.add(p1, p2);

    // Rotating output shaft + slotted indicator flywheel
    const rotor = new THREE.Group();
    rotor.position.set(0.36, 0.46, 0);
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.34, 16), mats.hardChrome);
    shaft.rotation.z = Math.PI / 2;
    rotor.add(shaft);

    const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.08, 24), mats.anodizedAluminum);
    wheel.rotation.z = Math.PI / 2;
    wheel.position.set(0.14, 0, 0);
    rotor.add(wheel);

    const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.48, 0.06), mats.safetyAmber);
    stripe.position.set(0.15, 0, 0);
    rotor.add(stripe);

    root.add(rotor);
    rig.rotor = rotor;
  } else if (DRAIN_TYPES.has(comp.type)) {
    rig.explodeLift = 0.25;
    rig.portAnchor.set(0, 0.78, 0);
    rig.selectionRing = createSelectionRing(0.85, mats);

    // 1. Tank feet
    const footGeo = new THREE.BoxGeometry(0.16, 0.08, 0.76);
    const fL = new THREE.Mesh(footGeo, mats.darkSteel);
    fL.position.set(-0.46, 0.04, 0);
    const fR = new THREE.Mesh(footGeo, mats.darkSteel);
    fR.position.set(0.46, 0.04, 0);
    root.add(fL, fR);

    // 2. Structural tank chassis (back/bottom/sides)
    const tankBack = new THREE.Mesh(new THREE.BoxGeometry(1.12, 0.68, 0.68), mats.castIron);
    tankBack.position.set(0, 0.42, -0.06);
    root.add(tankBack);

    // 3. Top cover plate + filler breather cap + return fitting
    const lid = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.08, 0.84), mats.anodizedAluminum);
    lid.position.set(0, 0.78, 0);
    const breather = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.14, 16), mats.safetyAmber);
    breather.position.set(-0.34, 0.88, 0);
    const retPort = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.065, 0.14, 12), mats.brassFitting);
    retPort.position.set(0.26, 0.88, 0);
    root.add(lid, breather, retPort);

    // 4. Translucent front sight window + live amber hydraulic oil column
    const glass = new THREE.Mesh(new THREE.BoxGeometry(0.88, 0.52, 0.04), mats.polycarbonateGlass);
    glass.position.set(0, 0.42, 0.36);
    glass.renderOrder = 2;
    root.add(glass);

    const oilMaxH = 0.48;
    const oilMesh = new THREE.Mesh(new THREE.BoxGeometry(0.82, oilMaxH, 0.08), mats.hydraulicOil);
    oilMesh.position.set(0, 0.18 + oilMaxH / 2, 0.31);
    root.add(oilMesh);
    rig.oilMesh = oilMesh;
    rig.oilMaxH = oilMaxH;
    rig.oilBaseY = 0.18;
  } else if (comp.type === 'accumulator') {
    rig.explodeLift = 0.7;
    rig.portAnchor.set(0, 0.25, 0);
    rig.selectionRing = createSelectionRing(0.65, mats);

    // Forged mounting base + brass port
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.36, 0.14, 20), mats.darkSteel);
    base.position.set(0, 0.07, 0);
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.14, 14), mats.brassFitting);
    neck.position.set(0, 0.2, 0);
    root.add(base, neck);

    // Cutaway translucent pressure shell + top dome cap
    const shell = new THREE.Mesh(
      new THREE.CylinderGeometry(0.28, 0.28, 0.84, 24),
      mats.polycarbonateGlass
    );
    shell.position.set(0, 0.68, 0);
    shell.renderOrder = 2;
    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(0.28, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2),
      mats.hydraulicBlue
    );
    dome.position.set(0, 1.1, 0);
    const gasValve = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.12, 12), mats.brassFitting);
    gasValve.position.set(0, 1.4, 0);
    root.add(shell, dome, gasValve);

    // Live compressed oil column inside accumulator
    const oilMaxH = 0.78;
    const oilMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.23, 0.23, oilMaxH, 20),
      mats.hydraulicOil
    );
    oilMesh.position.set(0, 0.28 + oilMaxH / 2, 0);
    oilMesh.scale.y = 0.02;
    root.add(oilMesh);
    rig.oilMesh = oilMesh;
    rig.oilMaxH = oilMaxH;
    rig.oilBaseY = 0.28;
  } else if (GAUGE_TYPES.has(comp.type)) {
    rig.explodeLift = 0.9;
    rig.portAnchor.set(0, 0.2, 0);
    rig.selectionRing = createSelectionRing(0.55, mats);

    // Brass base block + vertical stem
    const stemBase = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.16, 0.32), mats.brassFitting);
    stemBase.position.set(0, 0.08, 0);
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.28, 12), mats.brassFitting);
    stem.position.set(0, 0.28, 0);
    root.add(stemBase, stem);

    // Chrome gauge bezel casing
    const bezel = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.16, 28), mats.hardChrome);
    bezel.rotation.x = Math.PI / 2;
    bezel.position.set(0, 0.68, 0);
    root.add(bezel);

    // Procedural dial face (SRGBColorSpace)
    const dialMat = new THREE.MeshStandardMaterial({
      map: mats.gaugeDialTex,
      roughness: 0.4,
      metalness: 0.05,
    });
    ownedMaterials.push(dialMat);
    const dialFace = new THREE.Mesh(new THREE.CircleGeometry(0.28, 28), dialMat);
    dialFace.position.set(0, 0.68, 0.084);
    root.add(dialFace);

    // Live rotating needle pivot
    const needlePivot = new THREE.Group();
    needlePivot.position.set(0, 0.68, 0.095);
    const needleMat = new THREE.MeshStandardMaterial({
      color: 0xdc2626,
      emissive: 0x7f1d1d,
      emissiveIntensity: 0.3,
      roughness: 0.3,
    });
    ownedMaterials.push(needleMat);
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.22, 0.015), needleMat);
    blade.position.set(0, 0.085, 0);
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.025, 14), mats.darkSteel);
    cap.rotation.x = Math.PI / 2;
    needlePivot.add(blade, cap);
    needlePivot.rotation.z = THREE.MathUtils.degToRad(135);
    root.add(needlePivot);
    rig.needle = needlePivot;
  } else if (ELECTRICAL_TYPES.has(comp.type) || DIGITAL_TYPES.has(comp.type)) {
    rig.explodeLift = 0.6;
    rig.portAnchor.set(0, 0.38, 0);
    rig.selectionRing = createSelectionRing(0.65, mats);

    // DIN-rail mounting base + industrial enclosure
    const rail = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.08, 0.44), mats.anodizedAluminum);
    rail.position.set(0, 0.04, 0);
    const housing = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.56, 0.54), mats.dinRailBody);
    housing.position.set(0, 0.36, 0);
    root.add(rail, housing);

    // Brass screw terminals on top
    for (const tx of [-0.2, 0.2]) {
      const term = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.08, 12), mats.brassFitting);
      term.position.set(tx, 0.66, 0);
      root.add(term);
    }

    // Status LED / pilot lamp dome
    const ledMat = new THREE.MeshStandardMaterial({
      color: 0x475569,
      emissive: 0x000000,
      emissiveIntensity: 0,
      roughness: 0.22,
      metalness: 0.1,
    });
    ownedMaterials.push(ledMat);
    rig.statusLedMat = ledMat;

    if (comp.type === 'lamp') {
      const dome = new THREE.Mesh(new THREE.SphereGeometry(0.18, 20, 14), ledMat);
      dome.position.set(0, 0.72, 0);
      root.add(dome);
    } else {
      const ledBar = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.09, 0.08), ledMat);
      ledBar.position.set(0, 0.48, 0.28);
      root.add(ledBar);
    }

    // Physical pivoting toggle lever for switches
    if (
      comp.type === 'switch_toggle' ||
      comp.type === 'switch_push' ||
      comp.type === 'switch_push_nc'
    ) {
      const leverPivot = new THREE.Group();
      leverPivot.position.set(0, 0.34, 0.27);
      const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.04, 0.26, 12), mats.hardChrome);
      stick.rotation.x = Math.PI / 2;
      stick.position.set(0, 0, 0.12);
      const tip = new THREE.Mesh(new THREE.SphereGeometry(0.06, 14, 12), mats.safetyAmber);
      tip.position.set(0, 0, 0.25);
      leverPivot.add(stick, tip);
      root.add(leverPivot);
      rig.lever = leverPivot;
    }
  } else {
    // Relief, pressure reducer, throttle, check, filter, cooler, flow meter, etc.
    rig.explodeLift = 0.7;
    rig.portAnchor.set(0, 0.34, 0);
    rig.selectionRing = createSelectionRing(0.68, mats);

    const block = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.46, 0.52), mats.anodizedAluminum);
    block.position.set(0, 0.23, 0);
    const bonnet = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.19, 0.26, 18), mats.castIron);
    bonnet.position.set(0, 0.58, 0);
    const knob = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.1, 16), mats.safetyAmber);
    knob.position.set(0, 0.75, 0);
    root.add(block, bonnet, knob);

    const pL = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.14, 12), mats.brassFitting);
    pL.rotation.z = Math.PI / 2;
    pL.position.set(-0.42, 0.24, 0);
    const pR = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.14, 12), mats.brassFitting);
    pR.rotation.z = Math.PI / 2;
    pR.position.set(0.42, 0.24, 0);
    root.add(pL, pR);

    const ledMat = new THREE.MeshStandardMaterial({
      color: 0x334155,
      emissive: 0x000000,
      emissiveIntensity: 0,
      roughness: 0.3,
    });
    ownedMaterials.push(ledMat);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.025, 10, 20), ledMat);
    ring.rotation.x = Math.PI / 2;
    ring.position.set(0, 0.48, 0);
    root.add(ring);
    rig.statusLedMat = ledMat;
  }

  root.add(rig.selectionRing);
  enableShadows(root, true, true);
  rig.selectionRing.castShadow = false;
  rig.selectionRing.receiveShadow = false;
  tagPickable(root, comp.id);

  return rig;
}

/**
 * Builds smooth 3D arched hydraulic hoses / electrical cables (`TubeGeometry`) between
 * connected component assemblies so live pressure/energization colors flow across the 3D bench.
 */
export function buildConnectionTube3D(
  conn: CircuitConnection,
  fromRig: ComponentRig3D,
  toRig: ComponentRig3D,
  isElectrical: boolean,
  isDigital: boolean
): ConnectionTube3D {
  const start = fromRig.basePos.clone().add(fromRig.portAnchor);
  const end = toRig.basePos.clone().add(toRig.portAnchor);
  const dist = start.distanceTo(end);
  const archHeight = Math.min(1.15, 0.22 + dist * 0.16);

  const mid1 = start.clone().lerp(end, 0.28);
  mid1.y = Math.max(start.y, end.y) + archHeight;
  const mid2 = start.clone().lerp(end, 0.72);
  mid2.y = Math.max(start.y, end.y) + archHeight;

  const curve = new THREE.CatmullRomCurve3([start, mid1, mid2, end]);
  const radius = isElectrical || isDigital ? 0.022 : 0.04;
  const geo = new THREE.TubeGeometry(curve, 20, radius, 8, false);

  const domain = isDigital ? 'digital' : isElectrical ? 'electrical' : 'fluid';
  const baseColor =
    domain === 'electrical' ? 0x64748b : domain === 'digital' ? 0x6d28d9 : 0x263040;
  const mat = new THREE.MeshStandardMaterial({
    color: baseColor,
    emissive: 0x000000,
    emissiveIntensity: 0,
    metalness: domain === 'fluid' ? 0.22 : 0.45,
    roughness: domain === 'fluid' ? 0.62 : 0.42,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = true;
  mesh.receiveShadow = false;

  return {
    connId: conn.id,
    domain,
    mesh,
    material: mat,
  };
}
