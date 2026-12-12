import * as THREE from 'three';
import {
  BREADBOARD_ALL_ROWS,
  BREADBOARD_COLS,
  BreadboardRow,
  PlacedBreadboardPart,
  getHardwarePartSpec,
} from '../../data/hardwareComponentsCatalog';

export const BREADBOARD_ROW_Z_OFFSETS: ReadonlyArray<number> = [
  -3.2, -2.5, -1.8, -1.1, -0.4, 0.4, 1.1, 1.8, 2.5, 3.2,
];

export const BREADBOARD_SURFACE_Y = 0.062;

export function breadboardCoordToWorldXZ(
  row: BreadboardRow,
  col: number
): { x: number; z: number } {
  const rowIdx = Math.max(0, BREADBOARD_ALL_ROWS.indexOf(row));
  const clampedCol = Math.max(1, Math.min(BREADBOARD_COLS, Math.round(col)));
  return {
    x: -6.96 + (clampedCol - 1) * 0.48,
    z: BREADBOARD_ROW_Z_OFFSETS[rowIdx] ?? 0,
  };
}

export function worldXZToBreadboardCoord(
  worldX: number,
  worldZ: number
): { row: BreadboardRow; col: number } {
  const rawCol = Math.round((worldX + 6.96) / 0.48) + 1;
  const col = Math.max(1, Math.min(BREADBOARD_COLS, rawCol));

  let bestIdx = 0;
  let bestDist = Infinity;
  for (let i = 0; i < BREADBOARD_ROW_Z_OFFSETS.length; i += 1) {
    const dist = Math.abs(worldZ - BREADBOARD_ROW_Z_OFFSETS[i]);
    if (dist < bestDist) {
      bestDist = dist;
      bestIdx = i;
    }
  }
  return {
    row: BREADBOARD_ALL_ROWS[bestIdx] ?? 'C',
    col,
  };
}

function createPinLegMesh(
  worldX: number,
  worldZ: number,
  leadMat: THREE.Material,
  height = 0.24
): THREE.Group {
  const pinGroup = new THREE.Group();
  const leg = new THREE.Mesh(
    new THREE.CylinderGeometry(0.022, 0.018, height, 8),
    leadMat
  );
  leg.position.set(worldX, BREADBOARD_SURFACE_Y + height * 0.5 - 0.02, worldZ);
  leg.castShadow = true;

  const collar = new THREE.Mesh(
    new THREE.BoxGeometry(0.08, 0.045, 0.08),
    new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.7, metalness: 0.1 })
  );
  collar.position.set(worldX, BREADBOARD_SURFACE_Y + 0.03, worldZ);

  pinGroup.add(leg, collar);
  return pinGroup;
}

/**
 * Builds a multi-part procedural 3D hardware component seated directly onto the
 * breadboard coordinate grid (`A–J`, `1–30`), using the shared `leadMat` for pins/leads
 * so 3D Material Studio finish updates reflect instantaneously.
 */
export function buildBreadboardPartMesh3D(
  placed: PlacedBreadboardPart,
  leadMat: THREE.Material
): THREE.Group {
  const root = new THREE.Group();
  root.userData = {
    breadboardInstanceId: placed.instanceId,
    partId: placed.partId,
  };

  const spec = getHardwarePartSpec(placed.partId);
  const pins = placed.pinMappings;
  if (!spec || pins.length === 0) {
    return root;
  }

  const worldPins = pins.map((pm) => ({
    ...pm,
    ...breadboardCoordToWorldXZ(pm.row, pm.col),
  }));

  const xs = worldPins.map((p) => p.x);
  const zs = worldPins.map((p) => p.z);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minZ = Math.min(...zs);
  const maxZ = Math.max(...zs);
  const cx = (minX + maxX) * 0.5;
  const cz = (minZ + maxZ) * 0.5;
  const spanX = Math.max(0.46, maxX - minX + 0.36);

  const accentHex = new THREE.Color(spec.accentColor).getHex();

  // Render metallic leads & seating collars at every pin coordinate
  for (const wp of worldPins) {
    root.add(createPinLegMesh(wp.x, wp.z, leadMat, spec.straddlesTrench ? 0.2 : 0.25));
  }

  // ── 1. Stepper Driver Carrier (A4988) ────────────────────────────────────
  if (spec.id === 'hw_stepper_a4988') {
    const pcbMat = new THREE.MeshStandardMaterial({
      color: 0xb91c1c,
      roughness: 0.36,
      metalness: 0.14,
    });
    const pcb = new THREE.Mesh(new THREE.BoxGeometry(spanX + 0.12, 0.08, 1.05), pcbMat);
    pcb.position.set(cx, BREADBOARD_SURFACE_Y + 0.22, cz);
    pcb.castShadow = true;

    const heatsinkMat = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      metalness: 0.85,
      roughness: 0.26,
    });
    const hsBase = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.08, 0.65), heatsinkMat);
    hsBase.position.set(cx - 0.18, BREADBOARD_SURFACE_Y + 0.3, cz);
    root.add(pcb, hsBase);

    for (let f = -2; f <= 2; f += 1) {
      const fin = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.24, 0.05), heatsinkMat);
      fin.position.set(cx - 0.18, BREADBOARD_SURFACE_Y + 0.44, cz + f * 0.13);
      fin.castShadow = true;
      root.add(fin);
    }

    const potRing = new THREE.Mesh(
      new THREE.CylinderGeometry(0.11, 0.11, 0.09, 14),
      new THREE.MeshStandardMaterial({ color: 0xe2e8f0, metalness: 0.88, roughness: 0.24 })
    );
    potRing.position.set(cx + spanX * 0.32, BREADBOARD_SURFACE_Y + 0.3, cz + 0.22);
    root.add(potRing);
    return root;
  }

  // ── 2. Straddling DIP Integrated Circuits ────────────────────────────────
  if (spec.straddlesTrench || spec.packageType === 'dip') {
    const epoxyMat = new THREE.MeshStandardMaterial({
      color: 0x161a22,
      roughness: 0.42,
      metalness: 0.18,
    });
    const icWidth = Math.max(0.9, spanX + 0.14);
    const icBody = new THREE.Mesh(new THREE.BoxGeometry(icWidth, 0.22, 0.68), epoxyMat);
    icBody.position.set(cx, BREADBOARD_SURFACE_Y + 0.22, 0);
    icBody.castShadow = true;

    const icBevel = new THREE.Mesh(
      new THREE.BoxGeometry(icWidth - 0.08, 0.05, 0.56),
      new THREE.MeshStandardMaterial({ color: 0x202633, roughness: 0.55, metalness: 0.1 })
    );
    icBevel.position.set(cx, BREADBOARD_SURFACE_Y + 0.34, 0);

    const notch = new THREE.Mesh(
      new THREE.CylinderGeometry(0.08, 0.08, 0.06, 12),
      new THREE.MeshStandardMaterial({ color: 0x0b0e14, roughness: 0.85 })
    );
    notch.position.set(cx - icWidth * 0.42, BREADBOARD_SURFACE_Y + 0.34, 0);

    const stripe = new THREE.Mesh(
      new THREE.BoxGeometry(icWidth * 0.55, 0.015, 0.08),
      new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.5, metalness: 0.2 })
    );
    stripe.position.set(cx + 0.05, BREADBOARD_SURFACE_Y + 0.37, 0);

    root.add(icBody, icBevel, notch, stripe);
    return root;
  }

  // ── 3. Ultrasonic HC-SR04 Rangefinder ────────────────────────────────────
  if (spec.id === 'hw_hcsr04') {
    const pcb = new THREE.Mesh(
      new THREE.BoxGeometry(spanX + 0.42, 0.72, 0.09),
      new THREE.MeshStandardMaterial({ color: 0x0284c7, roughness: 0.36, metalness: 0.16 })
    );
    pcb.position.set(cx, BREADBOARD_SURFACE_Y + 0.56, cz);
    pcb.castShadow = true;

    const barrelMat = new THREE.MeshStandardMaterial({
      color: 0xd1d9e4,
      metalness: 0.9,
      roughness: 0.22,
    });
    const meshCoreMat = new THREE.MeshStandardMaterial({
      color: 0x0f172a,
      metalness: 0.35,
      roughness: 0.8,
    });

    for (const side of [-0.52, 0.52]) {
      const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.34, 20), barrelMat);
      barrel.rotation.x = Math.PI / 2;
      barrel.position.set(cx + side, BREADBOARD_SURFACE_Y + 0.58, cz + 0.19);
      barrel.castShadow = true;

      const core = new THREE.Mesh(new THREE.CylinderGeometry(0.21, 0.21, 0.06, 16), meshCoreMat);
      core.rotation.x = Math.PI / 2;
      core.position.set(cx + side, BREADBOARD_SURFACE_Y + 0.58, cz + 0.35);
      root.add(barrel, core);
    }

    const crystal = new THREE.Mesh(
      new THREE.BoxGeometry(0.28, 0.12, 0.08),
      barrelMat
    );
    crystal.position.set(cx, BREADBOARD_SURFACE_Y + 0.72, cz + 0.07);
    root.add(pcb, crystal);
    return root;
  }

  // ── 4. DHT22 Temperature & Humidity ──────────────────────────────────────
  if (spec.id === 'hw_dht22') {
    const housingMat = new THREE.MeshStandardMaterial({
      color: 0xf1f5f9,
      roughness: 0.48,
      metalness: 0.05,
    });
    const body = new THREE.Mesh(new THREE.BoxGeometry(spanX - 0.04, 0.85, 0.34), housingMat);
    body.position.set(cx, BREADBOARD_SURFACE_Y + 0.64, cz);
    body.castShadow = true;

    const grilleMat = new THREE.MeshStandardMaterial({
      color: 0x334155,
      roughness: 0.8,
      metalness: 0.1,
    });
    for (let gy = 0; gy < 3; gy += 1) {
      const slot = new THREE.Mesh(new THREE.BoxGeometry(spanX * 0.65, 0.08, 0.36), grilleMat);
      slot.position.set(cx, BREADBOARD_SURFACE_Y + 0.46 + gy * 0.16, cz);
      root.add(slot);
    }

    const tab = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.16, 0.1), housingMat);
    tab.position.set(cx, BREADBOARD_SURFACE_Y + 1.12, cz - 0.06);
    root.add(body, tab);
    return root;
  }

  // ── 5. PIR Motion HC-SR501 ───────────────────────────────────────────────
  if (spec.id === 'hw_pir_motion') {
    const pcb = new THREE.Mesh(
      new THREE.BoxGeometry(1.1, 0.1, 1.1),
      new THREE.MeshStandardMaterial({ color: 0x15803d, roughness: 0.38, metalness: 0.15 })
    );
    pcb.position.set(cx, BREADBOARD_SURFACE_Y + 0.25, cz);
    pcb.castShadow = true;

    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(0.45, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.5),
      new THREE.MeshStandardMaterial({
        color: 0xf8fafc,
        roughness: 0.35,
        metalness: 0.04,
      })
    );
    dome.position.set(cx, BREADBOARD_SURFACE_Y + 0.3, cz);
    dome.castShadow = true;

    const collar = new THREE.Mesh(
      new THREE.CylinderGeometry(0.48, 0.48, 0.06, 16),
      new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.5 })
    );
    collar.position.set(cx, BREADBOARD_SURFACE_Y + 0.31, cz);
    root.add(pcb, collar, dome);
    return root;
  }

  // ── 6. 5mm Indicator LED ─────────────────────────────────────────────────
  if (spec.id === 'hw_led_5mm') {
    const ledMat = new THREE.MeshPhysicalMaterial({
      color: 0xef4444,
      emissive: 0x991b1b,
      emissiveIntensity: 0.45,
      roughness: 0.16,
      metalness: 0.05,
      clearcoat: 0.85,
      transparent: true,
      opacity: 0.9,
    });
    const rim = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 0.07, 18), ledMat);
    rim.position.set(cx, BREADBOARD_SURFACE_Y + 0.28, cz);
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.145, 0.145, 0.28, 18), ledMat);
    shaft.position.set(cx, BREADBOARD_SURFACE_Y + 0.44, cz);
    const dome = new THREE.Mesh(new THREE.SphereGeometry(0.145, 16, 12), ledMat);
    dome.position.set(cx, BREADBOARD_SURFACE_Y + 0.58, cz);
    dome.castShadow = true;
    root.add(rim, shaft, dome);
    return root;
  }

  // ── 7. Micro Servo SG90 ──────────────────────────────────────────────────
  if (spec.id === 'hw_servo_sg90') {
    const casingMat = new THREE.MeshPhysicalMaterial({
      color: 0x0284c7,
      roughness: 0.28,
      metalness: 0.08,
      clearcoat: 0.5,
      transparent: true,
      opacity: 0.9,
    });
    const body = new THREE.Mesh(new THREE.BoxGeometry(1.12, 0.86, 0.54), casingMat);
    body.position.set(cx, BREADBOARD_SURFACE_Y + 0.64, cz);
    body.castShadow = true;

    const flange = new THREE.Mesh(new THREE.BoxGeometry(1.48, 0.08, 0.54), casingMat);
    flange.position.set(cx, BREADBOARD_SURFACE_Y + 0.82, cz);

    const turret = new THREE.Mesh(
      new THREE.CylinderGeometry(0.24, 0.24, 0.18, 16),
      casingMat
    );
    turret.position.set(cx + 0.26, BREADBOARD_SURFACE_Y + 1.15, cz);

    const horn = new THREE.Mesh(
      new THREE.BoxGeometry(0.68, 0.07, 0.16),
      new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.45 })
    );
    horn.position.set(cx + 0.4, BREADBOARD_SURFACE_Y + 1.26, cz);
    horn.castShadow = true;
    root.add(body, flange, turret, horn);
    return root;
  }

  // ── 8. Piezo Buzzer ──────────────────────────────────────────────────────
  if (spec.id === 'hw_buzzer') {
    const shell = new THREE.Mesh(
      new THREE.CylinderGeometry(0.32, 0.32, 0.38, 22),
      new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.48, metalness: 0.14 })
    );
    shell.position.set(cx, BREADBOARD_SURFACE_Y + 0.4, cz);
    shell.castShadow = true;

    const ring = new THREE.Mesh(
      new THREE.CylinderGeometry(0.22, 0.22, 0.04, 18),
      new THREE.MeshStandardMaterial({ color: 0xd4a64a, metalness: 0.88, roughness: 0.25 })
    );
    ring.position.set(cx, BREADBOARD_SURFACE_Y + 0.58, cz);

    const bore = new THREE.Mesh(
      new THREE.CylinderGeometry(0.08, 0.08, 0.05, 14),
      new THREE.MeshStandardMaterial({ color: 0x05070a, roughness: 0.9 })
    );
    bore.position.set(cx, BREADBOARD_SURFACE_Y + 0.59, cz);
    root.add(shell, ring, bore);
    return root;
  }

  // ── 9. Rotary Potentiometer ──────────────────────────────────────────────
  if (spec.id === 'hw_potentiometer') {
    const base = new THREE.Mesh(
      new THREE.BoxGeometry(0.76, 0.28, 0.62),
      new THREE.MeshStandardMaterial({ color: 0x0369a1, roughness: 0.42, metalness: 0.12 })
    );
    base.position.set(cx, BREADBOARD_SURFACE_Y + 0.36, cz);
    base.castShadow = true;

    const nut = new THREE.Mesh(
      new THREE.CylinderGeometry(0.18, 0.18, 0.08, 6),
      new THREE.MeshStandardMaterial({ color: 0xcbd5e1, metalness: 0.9, roughness: 0.22 })
    );
    nut.position.set(cx, BREADBOARD_SURFACE_Y + 0.53, cz);

    const shaft = new THREE.Mesh(
      new THREE.CylinderGeometry(0.13, 0.13, 0.42, 18),
      new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.55, metalness: 0.35 })
    );
    shaft.position.set(cx, BREADBOARD_SURFACE_Y + 0.74, cz);
    shaft.castShadow = true;

    const dialMark = new THREE.Mesh(
      new THREE.BoxGeometry(0.04, 0.05, 0.16),
      new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.4 })
    );
    dialMark.position.set(cx, BREADBOARD_SURFACE_Y + 0.96, cz + 0.04);
    root.add(base, nut, shaft, dialMark);
    return root;
  }

  // ── 10. 0.96" OLED Display ───────────────────────────────────────────────
  if (spec.id === 'hw_oled_ssd1306') {
    const pcb = new THREE.Mesh(
      new THREE.BoxGeometry(spanX + 0.18, 0.08, 1.15),
      new THREE.MeshStandardMaterial({ color: 0x0f766e, roughness: 0.35, metalness: 0.16 })
    );
    pcb.position.set(cx, BREADBOARD_SURFACE_Y + 0.26, cz);
    pcb.castShadow = true;

    const glass = new THREE.Mesh(
      new THREE.BoxGeometry(spanX + 0.04, 0.06, 0.86),
      new THREE.MeshPhysicalMaterial({
        color: 0x090d16,
        roughness: 0.08,
        metalness: 0.15,
        clearcoat: 0.9,
      })
    );
    glass.position.set(cx, BREADBOARD_SURFACE_Y + 0.33, cz + 0.05);

    const glowBar = new THREE.Mesh(
      new THREE.BoxGeometry(spanX * 0.72, 0.02, 0.12),
      new THREE.MeshStandardMaterial({
        color: 0x38bdf8,
        emissive: 0x0284c7,
        emissiveIntensity: 0.9,
      })
    );
    glowBar.position.set(cx, BREADBOARD_SURFACE_Y + 0.365, cz - 0.18);
    root.add(pcb, glass, glowBar);
    return root;
  }

  // ── 11. 5V Relay Module ──────────────────────────────────────────────────
  if (spec.id === 'hw_relay_5v') {
    const pcb = new THREE.Mesh(
      new THREE.BoxGeometry(spanX + 0.32, 0.09, 1.05),
      new THREE.MeshStandardMaterial({ color: 0x991b1b, roughness: 0.38, metalness: 0.14 })
    );
    pcb.position.set(cx, BREADBOARD_SURFACE_Y + 0.24, cz);
    pcb.castShadow = true;

    const coilCube = new THREE.Mesh(
      new THREE.BoxGeometry(0.76, 0.62, 0.62),
      new THREE.MeshStandardMaterial({ color: 0x0284c7, roughness: 0.32, metalness: 0.08 })
    );
    coilCube.position.set(cx - 0.24, BREADBOARD_SURFACE_Y + 0.58, cz);
    coilCube.castShadow = true;

    const termBlock = new THREE.Mesh(
      new THREE.BoxGeometry(0.42, 0.34, 0.68),
      new THREE.MeshStandardMaterial({ color: 0x16a34a, roughness: 0.55 })
    );
    termBlock.position.set(cx + 0.46, BREADBOARD_SURFACE_Y + 0.44, cz);
    root.add(pcb, coilCube, termBlock);
    return root;
  }

  // ── 12. DC Hobby Motor ───────────────────────────────────────────────────
  if (spec.id === 'hw_dc_motor') {
    const can = new THREE.Mesh(
      new THREE.CylinderGeometry(0.32, 0.32, 0.95, 20),
      new THREE.MeshStandardMaterial({ color: 0xcbd5e1, metalness: 0.88, roughness: 0.24 })
    );
    can.rotation.z = Math.PI / 2;
    can.position.set(cx, BREADBOARD_SURFACE_Y + 0.52, cz);
    can.castShadow = true;

    const endbell = new THREE.Mesh(
      new THREE.CylinderGeometry(0.31, 0.31, 0.18, 20),
      new THREE.MeshStandardMaterial({ color: 0xd97706, roughness: 0.45 })
    );
    endbell.rotation.z = Math.PI / 2;
    endbell.position.set(cx - 0.52, BREADBOARD_SURFACE_Y + 0.52, cz);

    const shaft = new THREE.Mesh(
      new THREE.CylinderGeometry(0.045, 0.045, 0.42, 12),
      new THREE.MeshStandardMaterial({ color: 0xf1f5f9, metalness: 0.95, roughness: 0.12 })
    );
    shaft.rotation.z = Math.PI / 2;
    shaft.position.set(cx + 0.66, BREADBOARD_SURFACE_Y + 0.52, cz);
    root.add(can, endbell, shaft);
    return root;
  }

  // ── 13. Power Modules & Regulators (MB102, LM7805, LM2596, 9V Battery, Cap)
  if (spec.id === 'hw_mb102') {
    const pcb = new THREE.Mesh(
      new THREE.BoxGeometry(spanX + 0.35, 0.1, 1.3),
      new THREE.MeshStandardMaterial({ color: 0x166534, roughness: 0.38, metalness: 0.15 })
    );
    pcb.position.set(cx, BREADBOARD_SURFACE_Y + 0.24, cz);
    pcb.castShadow = true;

    const jack = new THREE.Mesh(
      new THREE.BoxGeometry(0.42, 0.34, 0.38),
      new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.6 })
    );
    jack.position.set(cx - spanX * 0.32, BREADBOARD_SURFACE_Y + 0.44, cz);

    const reg = new THREE.Mesh(
      new THREE.BoxGeometry(0.28, 0.12, 0.24),
      new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.45 })
    );
    reg.position.set(cx + 0.16, BREADBOARD_SURFACE_Y + 0.35, cz);
    root.add(pcb, jack, reg);
    return root;
  }

  if (spec.id === 'hw_lm7805' || spec.id === 'hw_ams1117') {
    const body = new THREE.Mesh(
      new THREE.BoxGeometry(0.46, 0.44, 0.22),
      new THREE.MeshStandardMaterial({ color: 0x181c24, roughness: 0.45, metalness: 0.12 })
    );
    body.position.set(cx, BREADBOARD_SURFACE_Y + 0.44, cz);
    body.castShadow = true;

    const tab = new THREE.Mesh(
      new THREE.BoxGeometry(0.46, 0.32, 0.06),
      new THREE.MeshStandardMaterial({ color: 0xd1d5db, metalness: 0.9, roughness: 0.24 })
    );
    tab.position.set(cx, BREADBOARD_SURFACE_Y + 0.78, cz - 0.08);

    const hole = new THREE.Mesh(
      new THREE.CylinderGeometry(0.08, 0.08, 0.08, 12),
      new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.85 })
    );
    hole.rotation.x = Math.PI / 2;
    hole.position.set(cx, BREADBOARD_SURFACE_Y + 0.8, cz - 0.08);
    root.add(body, tab, hole);
    return root;
  }

  if (spec.id === 'hw_9v_battery') {
    const casing = new THREE.Mesh(
      new THREE.BoxGeometry(0.86, 0.96, 0.56),
      new THREE.MeshStandardMaterial({ color: 0x1f2937, roughness: 0.42, metalness: 0.25 })
    );
    casing.position.set(cx, BREADBOARD_SURFACE_Y + 0.68, cz);
    casing.castShadow = true;

    const band = new THREE.Mesh(
      new THREE.BoxGeometry(0.88, 0.28, 0.58),
      new THREE.MeshStandardMaterial({ color: 0xd97706, roughness: 0.36, metalness: 0.35 })
    );
    band.position.set(cx, BREADBOARD_SURFACE_Y + 0.96, cz);

    const cap = new THREE.Mesh(
      new THREE.BoxGeometry(0.76, 0.1, 0.46),
      new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.65 })
    );
    cap.position.set(cx, BREADBOARD_SURFACE_Y + 1.18, cz);
    root.add(casing, band, cap);
    return root;
  }

  if (spec.id === 'hw_cap_100uf') {
    const can = new THREE.Mesh(
      new THREE.CylinderGeometry(0.18, 0.18, 0.52, 18),
      new THREE.MeshStandardMaterial({ color: 0x065f46, roughness: 0.34, metalness: 0.25 })
    );
    can.position.set(cx, BREADBOARD_SURFACE_Y + 0.46, cz);
    can.castShadow = true;

    const topCap = new THREE.Mesh(
      new THREE.CylinderGeometry(0.175, 0.175, 0.04, 18),
      new THREE.MeshStandardMaterial({ color: 0xe2e8f0, metalness: 0.88, roughness: 0.2 })
    );
    topCap.position.set(cx, BREADBOARD_SURFACE_Y + 0.72, cz);

    const stripe = new THREE.Mesh(
      new THREE.BoxGeometry(0.06, 0.46, 0.08),
      new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.4 })
    );
    stripe.position.set(cx + 0.15, BREADBOARD_SURFACE_Y + 0.46, cz);
    root.add(can, topCap, stripe);
    return root;
  }

  // ── 14. Generic Breakout Module / Three-Pin / Two-Pin Fallback ───────────
  const boardColor = spec.packageType === 'module' ? accentHex : 0x1e293b;
  const board = new THREE.Mesh(
    new THREE.BoxGeometry(spanX + 0.12, 0.12, 0.62),
    new THREE.MeshStandardMaterial({ color: boardColor, roughness: 0.4, metalness: 0.18 })
  );
  board.position.set(cx, BREADBOARD_SURFACE_Y + 0.28, cz);
  board.castShadow = true;

  const chip = new THREE.Mesh(
    new THREE.BoxGeometry(Math.min(0.45, spanX * 0.45), 0.08, 0.34),
    new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.45, metalness: 0.2 })
  );
  chip.position.set(cx, BREADBOARD_SURFACE_Y + 0.38, cz);

  const indicator = new THREE.Mesh(
    new THREE.BoxGeometry(0.12, 0.06, 0.12),
    new THREE.MeshStandardMaterial({
      color: accentHex,
      emissive: accentHex,
      emissiveIntensity: 0.35,
    })
  );
  indicator.position.set(cx + spanX * 0.28, BREADBOARD_SURFACE_Y + 0.36, cz + 0.16);
  root.add(board, chip, indicator);
  return root;
}

/**
 * Cleanly disposes geometries and non-shared materials of a 3D breadboard part subtree.
 */
export function disposeBreadboardPartGroup(
  obj: THREE.Object3D,
  sharedMaterials: ReadonlyArray<THREE.Material> = []
): void {
  const shared = new Set(sharedMaterials);
  obj.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (mesh.isMesh) {
      mesh.geometry.dispose();
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const m of mats) {
        if (m && !shared.has(m)) {
          m.dispose();
        }
      }
    }
  });
}
