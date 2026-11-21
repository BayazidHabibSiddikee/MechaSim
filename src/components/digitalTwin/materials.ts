import * as THREE from 'three';

export interface TwinMaterialLibrary {
  anodizedAluminum: THREE.MeshStandardMaterial;
  castIron: THREE.MeshStandardMaterial;
  darkSteel: THREE.MeshStandardMaterial;
  hardChrome: THREE.MeshStandardMaterial;
  hydraulicBlue: THREE.MeshStandardMaterial;
  safetyAmber: THREE.MeshStandardMaterial;
  brassFitting: THREE.MeshStandardMaterial;
  matteRubber: THREE.MeshStandardMaterial;
  polycarbonateGlass: THREE.MeshPhysicalMaterial;
  hydraulicOil: THREE.MeshStandardMaterial;
  dinRailBody: THREE.MeshStandardMaterial;
  selectionAccent: THREE.MeshStandardMaterial;
  workbenchTop: THREE.MeshStandardMaterial;
  gaugeDialTex: THREE.CanvasTexture;
  workbenchTex: THREE.CanvasTexture;
  dispose: () => void;
}

function createGaugeDialTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  const cx = size / 2;
  const cy = size / 2;

  ctx.fillStyle = '#f3f6fa';
  ctx.fillRect(0, 0, size, size);

  // Subtle concentric dial shading
  const grad = ctx.createRadialGradient(cx, cy, 10, cx, cy, size * 0.48);
  grad.addColorStop(0, '#ffffff');
  grad.addColorStop(0.85, '#e6edf5');
  grad.addColorStop(1, '#c8d3e0');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(cx, cy, size * 0.48, 0, Math.PI * 2);
  ctx.fill();

  // Outer graduation ticks (-135° to +135°)
  const startAng = Math.PI * 0.75;
  const sweep = Math.PI * 1.5;
  for (let i = 0; i <= 20; i++) {
    const frac = i / 20;
    const ang = startAng + frac * sweep;
    const major = i % 4 === 0;
    const rOuter = size * 0.43;
    const rInner = major ? size * 0.34 : size * 0.38;
    ctx.strokeStyle = frac > 0.8 ? '#dc2626' : '#1e293b';
    ctx.lineWidth = major ? 4 : 2;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(ang) * rInner, cy + Math.sin(ang) * rInner);
    ctx.lineTo(cx + Math.cos(ang) * rOuter, cy + Math.sin(ang) * rOuter);
    ctx.stroke();
  }

  // Unit label
  ctx.fillStyle = '#334155';
  ctx.font = 'bold 26px ui-monospace, monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('BAR', cx, cy + 54);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}

function createWorkbenchTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#1b2029';
  ctx.fillRect(0, 0, size, size);

  // Subtle brushed aluminum / T-slot hydraulic trainer table lines
  ctx.strokeStyle = '#232a36';
  ctx.lineWidth = 2;
  const minor = size / 8;
  for (let i = 0; i <= 8; i++) {
    const p = i * minor;
    ctx.beginPath();
    ctx.moveTo(p, 0);
    ctx.lineTo(p, size);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(0, p);
    ctx.lineTo(size, p);
    ctx.stroke();
  }

  // Major T-slot grooves
  ctx.strokeStyle = '#2c3647';
  ctx.lineWidth = 4;
  ctx.strokeRect(2, 2, size - 4, size - 4);

  // Subtle mounting holes at grid intersections
  ctx.fillStyle = '#12161d';
  for (let gx = 1; gx < 8; gx += 2) {
    for (let gy = 1; gy < 8; gy += 2) {
      ctx.beginPath();
      ctx.arc(gx * minor, gy * minor, 4, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(6, 4);
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}

export function createTwinMaterialLibrary(
  maxAnisotropy: number,
  isSoftwareGl: boolean
): TwinMaterialLibrary {
  const gaugeDialTex = createGaugeDialTexture(maxAnisotropy);
  const workbenchTex = createWorkbenchTexture(maxAnisotropy);

  const anodizedAluminum = new THREE.MeshStandardMaterial({
    color: 0xa4b1c2,
    metalness: 0.85,
    roughness: 0.28,
  });

  const castIron = new THREE.MeshStandardMaterial({
    color: 0x353e4d,
    metalness: 0.72,
    roughness: 0.62,
  });

  const darkSteel = new THREE.MeshStandardMaterial({
    color: 0x222833,
    metalness: 0.78,
    roughness: 0.44,
  });

  const hardChrome = new THREE.MeshStandardMaterial({
    color: 0xeaf0f7,
    metalness: 0.96,
    roughness: 0.08,
  });

  const hydraulicBlue = new THREE.MeshStandardMaterial({
    color: 0x1e60ad,
    metalness: 0.35,
    roughness: 0.38,
  });

  const safetyAmber = new THREE.MeshStandardMaterial({
    color: 0xd97706,
    metalness: 0.25,
    roughness: 0.42,
  });

  const brassFitting = new THREE.MeshStandardMaterial({
    color: 0xc99c42,
    metalness: 0.9,
    roughness: 0.24,
  });

  const matteRubber = new THREE.MeshStandardMaterial({
    color: 0x1a1e26,
    metalness: 0.08,
    roughness: 0.86,
  });

  const polycarbonateGlass = new THREE.MeshPhysicalMaterial({
    color: 0xdbeafe,
    metalness: 0.05,
    roughness: 0.12,
    transmission: isSoftwareGl ? 0 : 0.65,
    transparent: true,
    opacity: isSoftwareGl ? 0.34 : 0.48,
    depthWrite: false,
    ior: 1.5,
  });

  const hydraulicOil = new THREE.MeshStandardMaterial({
    color: 0xf59e0b,
    emissive: 0x78350f,
    emissiveIntensity: 0.28,
    metalness: 0.1,
    roughness: 0.22,
  });

  const dinRailBody = new THREE.MeshStandardMaterial({
    color: 0x2d3544,
    metalness: 0.15,
    roughness: 0.68,
  });

  const selectionAccent = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    emissive: 0x0284c7,
    emissiveIntensity: 0.75,
    metalness: 0.2,
    roughness: 0.3,
  });

  const workbenchTop = new THREE.MeshStandardMaterial({
    map: workbenchTex,
    metalness: 0.42,
    roughness: 0.64,
    polygonOffset: true,
    polygonOffsetFactor: 1,
    polygonOffsetUnits: 1,
  });

  const allMaterials = [
    anodizedAluminum,
    castIron,
    darkSteel,
    hardChrome,
    hydraulicBlue,
    safetyAmber,
    brassFitting,
    matteRubber,
    polycarbonateGlass,
    hydraulicOil,
    dinRailBody,
    selectionAccent,
    workbenchTop,
  ];

  return {
    anodizedAluminum,
    castIron,
    darkSteel,
    hardChrome,
    hydraulicBlue,
    safetyAmber,
    brassFitting,
    matteRubber,
    polycarbonateGlass,
    hydraulicOil,
    dinRailBody,
    selectionAccent,
    workbenchTop,
    gaugeDialTex,
    workbenchTex,
    dispose: () => {
      allMaterials.forEach((m) => m.dispose());
      gaugeDialTex.dispose();
      workbenchTex.dispose();
    },
  };
}
