import * as THREE from 'three';

export type CylinderMaterialId =
  | 'anodized_aluminum'
  | 'polished_steel'
  | 'hard_anodized_black'
  | 'powder_coated_blue'
  | 'brushed_brass'
  | 'carbon_composite';

export interface CylinderMaterialOption {
  id: CylinderMaterialId;
  label: string;
  swatchClass: string;
  finishNote: string;
}

export const DEFAULT_CYLINDER_MATERIAL_ID: CylinderMaterialId = 'anodized_aluminum';

export const CYLINDER_MATERIAL_OPTIONS: ReadonlyArray<CylinderMaterialOption> = [
  {
    id: 'anodized_aluminum',
    label: 'Anodized Aluminum',
    swatchClass: 'bg-[#aab8c9]',
    finishNote: 'Satin alloy barrel · clearcoated',
  },
  {
    id: 'polished_steel',
    label: 'Polished Steel (316L)',
    swatchClass: 'bg-[#d9e2ec]',
    finishNote: 'Mirror stainless · high clearcoat',
  },
  {
    id: 'hard_anodized_black',
    label: 'Hard Anodized Black',
    swatchClass: 'bg-[#2a313d]',
    finishNote: 'Type-III dark oxide · low glare',
  },
  {
    id: 'powder_coated_blue',
    label: 'Powder-Coated Blue',
    swatchClass: 'bg-[#1d5fa8]',
    finishNote: 'Industrial enamel · glossy coat',
  },
  {
    id: 'brushed_brass',
    label: 'Machined Naval Brass',
    swatchClass: 'bg-[#d4a64a]',
    finishNote: 'Corrosion-resistant alloy',
  },
  {
    id: 'carbon_composite',
    label: 'Carbon Fiber Composite',
    swatchClass: 'bg-[#20242c]',
    finishNote: 'High-gloss resin · subtle sheen',
  },
];

export interface CylinderPhysicalMaterialSet {
  id: CylinderMaterialId;
  barrel: THREE.MeshPhysicalMaterial;
  endCap: THREE.MeshPhysicalMaterial;
  saddle: THREE.MeshPhysicalMaterial;
}

const VALID_CYLINDER_MATERIAL_IDS = new Set<string>(
  CYLINDER_MATERIAL_OPTIONS.map((o) => o.id)
);

export function resolveCylinderMaterialId(raw: unknown): CylinderMaterialId {
  if (typeof raw === 'string' && VALID_CYLINDER_MATERIAL_IDS.has(raw)) {
    return raw as CylinderMaterialId;
  }
  return DEFAULT_CYLINDER_MATERIAL_ID;
}

/**
 * Constructs physically-based Three.js `MeshPhysicalMaterial` instances (clearcoat, reflectivity,
 * metalness, roughness, optional sheen) for a cylinder's barrel, end caps, and mounting saddle.
 */
export function createCylinderPhysicalMaterialSet(
  id: CylinderMaterialId
): CylinderPhysicalMaterialSet {
  switch (id) {
    case 'polished_steel':
      return {
        id,
        barrel: new THREE.MeshPhysicalMaterial({
          color: 0xd9e2ec,
          metalness: 0.96,
          roughness: 0.11,
          clearcoat: 0.65,
          clearcoatRoughness: 0.08,
          reflectivity: 1.0,
        }),
        endCap: new THREE.MeshPhysicalMaterial({
          color: 0x9aa8b8,
          metalness: 0.92,
          roughness: 0.18,
          clearcoat: 0.4,
          clearcoatRoughness: 0.14,
          reflectivity: 0.95,
        }),
        saddle: new THREE.MeshPhysicalMaterial({
          color: 0x5c6878,
          metalness: 0.88,
          roughness: 0.28,
          clearcoat: 0.2,
          clearcoatRoughness: 0.25,
          reflectivity: 0.85,
        }),
      };

    case 'hard_anodized_black':
      return {
        id,
        barrel: new THREE.MeshPhysicalMaterial({
          color: 0x252b36,
          metalness: 0.82,
          roughness: 0.32,
          clearcoat: 0.28,
          clearcoatRoughness: 0.32,
          reflectivity: 0.75,
        }),
        endCap: new THREE.MeshPhysicalMaterial({
          color: 0x181c24,
          metalness: 0.78,
          roughness: 0.38,
          clearcoat: 0.22,
          clearcoatRoughness: 0.36,
          reflectivity: 0.68,
        }),
        saddle: new THREE.MeshPhysicalMaterial({
          color: 0x1f242e,
          metalness: 0.75,
          roughness: 0.48,
          clearcoat: 0.12,
          clearcoatRoughness: 0.45,
          reflectivity: 0.6,
        }),
      };

    case 'powder_coated_blue':
      return {
        id,
        barrel: new THREE.MeshPhysicalMaterial({
          color: 0x1d5fa8,
          metalness: 0.18,
          roughness: 0.32,
          clearcoat: 0.82,
          clearcoatRoughness: 0.16,
          reflectivity: 0.85,
        }),
        endCap: new THREE.MeshPhysicalMaterial({
          color: 0x154378,
          metalness: 0.22,
          roughness: 0.38,
          clearcoat: 0.7,
          clearcoatRoughness: 0.2,
          reflectivity: 0.78,
        }),
        saddle: new THREE.MeshPhysicalMaterial({
          color: 0x263142,
          metalness: 0.55,
          roughness: 0.5,
          clearcoat: 0.3,
          clearcoatRoughness: 0.35,
          reflectivity: 0.65,
        }),
      };

    case 'brushed_brass':
      return {
        id,
        barrel: new THREE.MeshPhysicalMaterial({
          color: 0xd4a64a,
          metalness: 0.93,
          roughness: 0.22,
          clearcoat: 0.38,
          clearcoatRoughness: 0.18,
          reflectivity: 0.92,
        }),
        endCap: new THREE.MeshPhysicalMaterial({
          color: 0x8f6b29,
          metalness: 0.88,
          roughness: 0.3,
          clearcoat: 0.28,
          clearcoatRoughness: 0.25,
          reflectivity: 0.85,
        }),
        saddle: new THREE.MeshPhysicalMaterial({
          color: 0x453b2c,
          metalness: 0.76,
          roughness: 0.48,
          clearcoat: 0.15,
          clearcoatRoughness: 0.4,
          reflectivity: 0.7,
        }),
      };

    case 'carbon_composite':
      return {
        id,
        barrel: new THREE.MeshPhysicalMaterial({
          color: 0x20242c,
          metalness: 0.24,
          roughness: 0.24,
          clearcoat: 0.95,
          clearcoatRoughness: 0.1,
          sheen: 0.35,
          sheenRoughness: 0.35,
          sheenColor: new THREE.Color(0x64748b),
          reflectivity: 0.9,
        }),
        endCap: new THREE.MeshPhysicalMaterial({
          color: 0x3b4554,
          metalness: 0.84,
          roughness: 0.26,
          clearcoat: 0.4,
          clearcoatRoughness: 0.22,
          reflectivity: 0.82,
        }),
        saddle: new THREE.MeshPhysicalMaterial({
          color: 0x1a1e26,
          metalness: 0.4,
          roughness: 0.45,
          clearcoat: 0.35,
          clearcoatRoughness: 0.3,
          reflectivity: 0.72,
        }),
      };

    case 'anodized_aluminum':
    default:
      return {
        id: 'anodized_aluminum',
        barrel: new THREE.MeshPhysicalMaterial({
          color: 0xaab8c9,
          metalness: 0.88,
          roughness: 0.26,
          clearcoat: 0.35,
          clearcoatRoughness: 0.28,
          reflectivity: 0.85,
        }),
        endCap: new THREE.MeshPhysicalMaterial({
          color: 0x1e60ad,
          metalness: 0.42,
          roughness: 0.34,
          clearcoat: 0.45,
          clearcoatRoughness: 0.24,
          reflectivity: 0.72,
        }),
        saddle: new THREE.MeshPhysicalMaterial({
          color: 0x353e4d,
          metalness: 0.72,
          roughness: 0.56,
          clearcoat: 0.08,
          clearcoatRoughness: 0.5,
          reflectivity: 0.55,
        }),
      };
  }
}

export function createCylinderMaterialRecord(): Record<
  CylinderMaterialId,
  CylinderPhysicalMaterialSet
> {
  return {
    anodized_aluminum: createCylinderPhysicalMaterialSet('anodized_aluminum'),
    polished_steel: createCylinderPhysicalMaterialSet('polished_steel'),
    hard_anodized_black: createCylinderPhysicalMaterialSet('hard_anodized_black'),
    powder_coated_blue: createCylinderPhysicalMaterialSet('powder_coated_blue'),
    brushed_brass: createCylinderPhysicalMaterialSet('brushed_brass'),
    carbon_composite: createCylinderPhysicalMaterialSet('carbon_composite'),
  };
}

export interface TwinMaterialLibrary {
  anodizedAluminum: THREE.MeshStandardMaterial;
  castIron: THREE.MeshStandardMaterial;
  darkSteel: THREE.MeshStandardMaterial;
  hardChrome: THREE.MeshStandardMaterial;
  hydraulicBlue: THREE.MeshStandardMaterial;
  safetyAmber: THREE.MeshStandardMaterial;
  brassFitting: THREE.MeshStandardMaterial;
  pneumaticCollet: THREE.MeshStandardMaterial;
  terminalRed: THREE.MeshStandardMaterial;
  terminalBlack: THREE.MeshStandardMaterial;
  sinteredBronze: THREE.MeshStandardMaterial;
  matteRubber: THREE.MeshStandardMaterial;
  polycarbonateGlass: THREE.MeshPhysicalMaterial;
  hydraulicOil: THREE.MeshStandardMaterial;
  dinRailBody: THREE.MeshStandardMaterial;
  selectionAccent: THREE.MeshStandardMaterial;
  collisionAccent: THREE.MeshStandardMaterial;
  collisionWireMat: THREE.LineBasicMaterial;
  collisionMarkerMat: THREE.MeshStandardMaterial;
  workbenchTop: THREE.MeshStandardMaterial;
  cylinderMaterials?: Record<CylinderMaterialId, CylinderPhysicalMaterialSet>;
  gaugeDialTex: THREE.CanvasTexture;
  workbenchTex: THREE.CanvasTexture;
  dispose: () => void;
}

/**
 * Resolves the `CylinderPhysicalMaterialSet` for a cylinder material ID from `mats`, lazily
 * populating `mats.cylinderMaterials` if a headless test stub omitted it.
 */
export function resolveCylinderMaterialSet(
  mats: TwinMaterialLibrary,
  materialId: unknown
): CylinderPhysicalMaterialSet {
  const id = resolveCylinderMaterialId(materialId);
  if (!mats.cylinderMaterials) {
    mats.cylinderMaterials = createCylinderMaterialRecord();
  }
  return mats.cylinderMaterials[id];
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

  const pneumaticCollet = new THREE.MeshStandardMaterial({
    color: 0x0284c7,
    metalness: 0.18,
    roughness: 0.36,
  });

  const terminalRed = new THREE.MeshStandardMaterial({
    color: 0xdc2626,
    metalness: 0.25,
    roughness: 0.34,
  });

  const terminalBlack = new THREE.MeshStandardMaterial({
    color: 0x181c24,
    metalness: 0.22,
    roughness: 0.42,
  });

  const sinteredBronze = new THREE.MeshStandardMaterial({
    color: 0xb07d44,
    metalness: 0.65,
    roughness: 0.72,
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

  const collisionAccent = new THREE.MeshStandardMaterial({
    color: 0xef4444,
    emissive: 0xdc2626,
    emissiveIntensity: 1.05,
    metalness: 0.15,
    roughness: 0.3,
    transparent: true,
    opacity: 0.85,
    depthWrite: false,
  });

  const collisionWireMat = new THREE.LineBasicMaterial({
    color: 0xef4444,
    transparent: true,
    opacity: 0.92,
  });

  const collisionMarkerMat = new THREE.MeshStandardMaterial({
    color: 0xff2e2e,
    emissive: 0xdc2626,
    emissiveIntensity: 1.25,
    metalness: 0.1,
    roughness: 0.25,
    transparent: true,
    opacity: 0.9,
  });

  const workbenchTop = new THREE.MeshStandardMaterial({
    map: workbenchTex,
    metalness: 0.42,
    roughness: 0.64,
    polygonOffset: true,
    polygonOffsetFactor: 1,
    polygonOffsetUnits: 1,
  });

  const cylinderMaterials = createCylinderMaterialRecord();

  const allMaterials: THREE.Material[] = [
    anodizedAluminum,
    castIron,
    darkSteel,
    hardChrome,
    hydraulicBlue,
    safetyAmber,
    brassFitting,
    pneumaticCollet,
    terminalRed,
    terminalBlack,
    sinteredBronze,
    matteRubber,
    polycarbonateGlass,
    hydraulicOil,
    dinRailBody,
    selectionAccent,
    collisionAccent,
    collisionWireMat,
    collisionMarkerMat,
    workbenchTop,
    ...Object.values(cylinderMaterials).flatMap((set) => [set.barrel, set.endCap, set.saddle]),
  ];

  return {
    anodizedAluminum,
    castIron,
    darkSteel,
    hardChrome,
    hydraulicBlue,
    safetyAmber,
    brassFitting,
    pneumaticCollet,
    terminalRed,
    terminalBlack,
    sinteredBronze,
    matteRubber,
    polycarbonateGlass,
    hydraulicOil,
    dinRailBody,
    selectionAccent,
    collisionAccent,
    collisionWireMat,
    collisionMarkerMat,
    workbenchTop,
    cylinderMaterials,
    gaugeDialTex,
    workbenchTex,
    dispose: () => {
      allMaterials.forEach((m) => m.dispose());
      gaugeDialTex.dispose();
      workbenchTex.dispose();
    },
  };
}

export type BreadboardMaterialId =
  | 'classic_ivory'
  | 'translucent_acrylic'
  | 'matte_esd_black'
  | 'fr4_green_pcb'
  | 'cobalt_blue_pcb';

export interface BreadboardMaterialOption {
  id: BreadboardMaterialId;
  label: string;
  swatchClass: string;
  finishNote: string;
}

export const BREADBOARD_MATERIAL_OPTIONS: ReadonlyArray<BreadboardMaterialOption> = [
  {
    id: 'classic_ivory',
    label: 'Classic ABS Ivory',
    swatchClass: 'bg-[#f1f5f9]',
    finishNote: 'Satin white ABS · crisp contrast',
  },
  {
    id: 'translucent_acrylic',
    label: 'Frosted Acrylic',
    swatchClass: 'bg-[#cbd5e1]',
    finishNote: 'Semi-translucent polycarbonate',
  },
  {
    id: 'matte_esd_black',
    label: 'ESD Matte Black',
    swatchClass: 'bg-[#1e2430]',
    finishNote: 'Static-dissipative carbon ABS',
  },
  {
    id: 'fr4_green_pcb',
    label: 'Solder-Mask Green',
    swatchClass: 'bg-[#14532d]',
    finishNote: 'FR-4 gloss epoxy soldermask',
  },
  {
    id: 'cobalt_blue_pcb',
    label: 'Cobalt Lab Blue',
    swatchClass: 'bg-[#1e3a8a]',
    finishNote: 'Anodized lab prototype carrier',
  },
];

export type WorkbenchMaterialId =
  | 'anodized_tslot'
  | 'brushed_steel'
  | 'esd_bench_mat'
  | 'oak_workshop';

export interface WorkbenchMaterialOption {
  id: WorkbenchMaterialId;
  label: string;
  swatchClass: string;
  finishNote: string;
}

export const WORKBENCH_MATERIAL_OPTIONS: ReadonlyArray<WorkbenchMaterialOption> = [
  {
    id: 'anodized_tslot',
    label: 'Anodized T-Slot',
    swatchClass: 'bg-[#1b2029]',
    finishNote: 'Dark extruded aluminum trainer bed',
  },
  {
    id: 'brushed_steel',
    label: 'Brushed Stainless',
    swatchClass: 'bg-[#94a3b8]',
    finishNote: 'Machined steel optical plate',
  },
  {
    id: 'esd_bench_mat',
    label: 'ESD Bench Mat',
    swatchClass: 'bg-[#0f4c5c]',
    finishNote: 'Anti-static rubberized lab mat',
  },
  {
    id: 'oak_workshop',
    label: 'Butcher-Block Oak',
    swatchClass: 'bg-[#8b5e34]',
    finishNote: 'Varnished hardwood workbench',
  },
];

export type LeadFinishId = 'tinned_silver' | 'gold_plated' | 'bare_copper';

export interface LeadFinishOption {
  id: LeadFinishId;
  label: string;
  swatchClass: string;
  finishNote: string;
}

export const LEAD_FINISH_OPTIONS: ReadonlyArray<LeadFinishOption> = [
  {
    id: 'tinned_silver',
    label: 'Tinned Silver',
    swatchClass: 'bg-[#cbd5e1]',
    finishNote: 'Standard Sn/Ag solder-plated leads',
  },
  {
    id: 'gold_plated',
    label: 'ENIG Gold Pins',
    swatchClass: 'bg-[#eab308]',
    finishNote: '24k flash-gold low-resistance headers',
  },
  {
    id: 'bare_copper',
    label: 'Drawn Copper',
    swatchClass: 'bg-[#c87543]',
    finishNote: 'Uncoated high-conductivity copper',
  },
];

export function applyBreadboardSurfaceMaterial(
  slabMat: THREE.MeshStandardMaterial,
  holeMat: THREE.MeshStandardMaterial,
  railRedMat: THREE.MeshStandardMaterial,
  railBlueMat: THREE.MeshStandardMaterial,
  id: BreadboardMaterialId
): void {
  switch (id) {
    case 'translucent_acrylic':
      slabMat.color.setHex(0xdbeafe);
      slabMat.roughness = 0.22;
      slabMat.metalness = 0.08;
      slabMat.transparent = true;
      slabMat.opacity = 0.82;
      holeMat.color.setHex(0x334155);
      railRedMat.color.setHex(0xef4444);
      railBlueMat.color.setHex(0x3b82f6);
      break;
    case 'matte_esd_black':
      slabMat.color.setHex(0x1f2530);
      slabMat.roughness = 0.72;
      slabMat.metalness = 0.14;
      slabMat.transparent = false;
      slabMat.opacity = 1;
      holeMat.color.setHex(0x0b0e14);
      railRedMat.color.setHex(0xf87171);
      railBlueMat.color.setHex(0x60a5fa);
      break;
    case 'fr4_green_pcb':
      slabMat.color.setHex(0x14532d);
      slabMat.roughness = 0.34;
      slabMat.metalness = 0.12;
      slabMat.transparent = false;
      slabMat.opacity = 1;
      holeMat.color.setHex(0xd4a64a);
      railRedMat.color.setHex(0xfbbf24);
      railBlueMat.color.setHex(0x94a3b8);
      break;
    case 'cobalt_blue_pcb':
      slabMat.color.setHex(0x1e3a8a);
      slabMat.roughness = 0.3;
      slabMat.metalness = 0.18;
      slabMat.transparent = false;
      slabMat.opacity = 1;
      holeMat.color.setHex(0xe2e8f0);
      railRedMat.color.setHex(0xf87171);
      railBlueMat.color.setHex(0x38bdf8);
      break;
    case 'classic_ivory':
    default:
      slabMat.color.setHex(0xf8fafc);
      slabMat.roughness = 0.45;
      slabMat.metalness = 0.05;
      slabMat.transparent = false;
      slabMat.opacity = 1;
      holeMat.color.setHex(0x1e293b);
      railRedMat.color.setHex(0xdc2626);
      railBlueMat.color.setHex(0x1e60ad);
      break;
  }
  slabMat.needsUpdate = true;
  holeMat.needsUpdate = true;
  railRedMat.needsUpdate = true;
  railBlueMat.needsUpdate = true;
}

export function applyWorkbenchSurfaceMaterial(
  workbenchTopMat: THREE.MeshStandardMaterial,
  baseWorkbenchTex: THREE.CanvasTexture,
  id: WorkbenchMaterialId
): void {
  workbenchTopMat.map = baseWorkbenchTex;
  switch (id) {
    case 'brushed_steel':
      workbenchTopMat.color.setHex(0xd1dae6);
      workbenchTopMat.metalness = 0.85;
      workbenchTopMat.roughness = 0.28;
      break;
    case 'esd_bench_mat':
      workbenchTopMat.color.setHex(0x4cb5ab);
      workbenchTopMat.metalness = 0.08;
      workbenchTopMat.roughness = 0.84;
      break;
    case 'oak_workshop':
      workbenchTopMat.color.setHex(0xc88d55);
      workbenchTopMat.metalness = 0.04;
      workbenchTopMat.roughness = 0.62;
      break;
    case 'anodized_tslot':
    default:
      workbenchTopMat.color.setHex(0xffffff);
      workbenchTopMat.metalness = 0.42;
      workbenchTopMat.roughness = 0.64;
      break;
  }
  workbenchTopMat.needsUpdate = true;
}

export function applyLeadFinishMaterial(
  leadMat: THREE.MeshStandardMaterial,
  id: LeadFinishId
): void {
  switch (id) {
    case 'gold_plated':
      leadMat.color.setHex(0xfacc15);
      leadMat.metalness = 0.96;
      leadMat.roughness = 0.14;
      break;
    case 'bare_copper':
      leadMat.color.setHex(0xd97745);
      leadMat.metalness = 0.92;
      leadMat.roughness = 0.22;
      break;
    case 'tinned_silver':
    default:
      leadMat.color.setHex(0xdce3ec);
      leadMat.metalness = 0.94;
      leadMat.roughness = 0.18;
      break;
  }
  leadMat.needsUpdate = true;
}

