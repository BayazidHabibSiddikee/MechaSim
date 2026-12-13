import * as THREE from 'three';
import { CircuitComponent, CircuitConnection } from '../../types/circuit';
import {
  CYLINDER_TYPES,
  DIGITAL_TYPES,
  DIRECTIONAL_VALVE_TYPES,
  DRAIN_TYPES,
  ELECTRICAL_TYPES,
  GAUGE_TYPES,
  MCU_TYPES,
  MOTOR_TYPES,
  PRESSURE_SOURCE_TYPES,
  SYMBOL_LIST,
} from '../../symbols/catalog';
import {
  getExpandedFluidGlyphInfo,
  getExpandedSmdPackageInfo,
} from '../../symbols/expandedCatalog';
import {
  ComponentHeatStress,
  compute3DThermalAppearance,
} from '../../utils/heatMap';
import { MCU_BOARD_SPECS, isMcuBoardType } from '../../engine/mcuEngine';
import {
  CylinderMaterialId,
  TwinMaterialLibrary,
  resolveCylinderMaterialId,
  resolveCylinderMaterialSet,
} from './materials';
import {
  CYLINDER_RADIAL_SCALE,
  CYLINDER_STROKE_SCALE,
  ComponentPortMap3D,
  CylinderParametricDims,
  CylinderPropertiesInput,
  InternalPortSpec3D,
  PortAnchor3D,
  buildHoseControlPoints3D,
  computeAccumulatorGeometryParams,
  computeCylinderGeometryParams,
  computeDinModuleGeometryParams,
  computeDirectionalValveGeometryParams,
  computeInlineBlockGeometryParams,
  computeMotorGeometryParams,
  computePumpGeometryParams,
  computeTankGeometryParams,
  computeWorldPortEndpoint,
  getComponentPortMap3D,
  resolveLocalPortSpec,
} from './portMapping';

export type {
  ComponentPortMap3D,
  CylinderParametricDims,
  CylinderPropertiesInput,
  InternalPortSpec3D,
  PortAnchor3D,
};
export {
  CYLINDER_RADIAL_SCALE,
  CYLINDER_STROKE_SCALE,
  computeCylinderGeometryParams,
  computeWorldPortEndpoint,
  getComponentPortMap3D,
};

export interface TelescopicSleeveRig {
  mesh: THREE.Mesh;
  restX: number;
  travel: number;
}

export interface CylinderRodExtensionState {
  /** Normalized extension ratio in [0, 1] */
  extensionFraction: number;
  /** Physical piston rod travel in 3D scene meters (`strokeTravel * extensionFraction`) */
  extensionMeters: number;
  /** Physical piston rod travel in millimeters (`strokeMm * extensionFraction`) */
  extensionMm: number;
  /** Local-space X position of the sliding `pistonRod` group (`pistonRestX + extensionMeters`) */
  rodGroupX: number;
  /** Local-space X position of the outermost clevis front face */
  clevisTipX: number;
  /** Total local-space assembly length from rear cap face to extended clevis tip */
  overallLength: number;
  /** Per-stage local-space X positions for intermediate telescopic sleeves (empty for single-stage) */
  sleevePositions: number[];
}

export interface CylinderAssemblyParts3D {
  group: THREE.Group;
  dims: CylinderParametricDims;
  materialId: CylinderMaterialId;
  pistonRod: THREE.Group;
  telescopicSleeves: TelescopicSleeveRig[];
  selectionRadius: number;
}

export interface ComponentRig3D {
  compId: string;
  compType: string;
  root: THREE.Group;
  basePos: THREE.Vector3;
  explodeLift: number;
  /** Fallback local port anchor if a port label is not in portAnchors */
  portAnchor: THREE.Vector3;
  /** Exact per-port local 3D anchors & outward exit normals keyed by port label and `${side}:${label}` */
  portAnchors: Record<string, PortAnchor3D>;
  /** Full internal port map specification for this component */
  portMap?: ComponentPortMap3D;
  /** Parametric cylinder dimensions when comp is a cylinder */
  cylinderDims?: CylinderParametricDims;
  /** Active Three.js physical material preset ID when comp is a cylinder */
  cylinderMaterialId?: CylinderMaterialId;
  /** Parametric pump/motor/valve scale factor */
  parametricScale?: number;
  selectionRing: THREE.Mesh;
  /** Red ground collision halo ring & bounding-box wireframe shown on overlap/bounds violation */
  collisionRing: THREE.Mesh;
  collisionBox: THREE.LineSegments;
  // Live-animated sub-assemblies driven by SimulationSnapshot
  pistonRod?: THREE.Group;
  pistonRestX?: number;
  pistonTravel?: number;
  telescopicSleeves?: TelescopicSleeveRig[];
  rotor?: THREE.Group;
  needle?: THREE.Object3D;
  spool?: THREE.Object3D;
  spoolTravel?: number;
  oilMesh?: THREE.Mesh;
  oilMaxH?: number;
  oilBaseY?: number;
  lever?: THREE.Object3D;
  estopCap?: THREE.Object3D;
  statusLedMat?: THREE.MeshStandardMaterial;
  lampColorHex?: number;
  lcdCanvas?: HTMLCanvasElement;
  lcdTexture?: THREE.CanvasTexture;
  lcdTextKey?: string;
  potDial?: THREE.Object3D;
  solenoidMatA?: THREE.MeshStandardMaterial;
  solenoidMatB?: THREE.MeshStandardMaterial;
  plcInputLedMats?: Record<string, THREE.MeshStandardMaterial>;
  plcOutputLedMats?: Record<string, THREE.MeshStandardMaterial>;
  thermalSlots?: Array<{
    mesh: THREE.Mesh;
    baseMat: THREE.Material;
    heatMat: THREE.MeshStandardMaterial | THREE.MeshPhysicalMaterial | null;
  }>;
  thermalHalo?: THREE.Mesh;
  thermalHaloMat?: THREE.MeshBasicMaterial;
  thermalTopY?: number;
  thermalBadgeSprite?: THREE.Sprite;
  thermalBadgeCanvas?: HTMLCanvasElement;
  thermalBadgeCtx?: CanvasRenderingContext2D;
  thermalBadgeTex?: THREE.CanvasTexture;
  thermalBadgeKey?: string;
  ownedMaterials: THREE.Material[];
  ownedTextures?: THREE.Texture[];
}

function makeSilkscreenTexture(
  rig: ComponentRig3D,
  w: number,
  h: number,
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void
): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  draw(ctx, w, h);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  rig.ownedTextures = rig.ownedTextures ?? [];
  rig.ownedTextures.push(tex);
  return tex;
}

export function resolveIndicatorColorHex(colorProp: unknown, fallbackHex = 0xf59e0b): number {
  if (typeof colorProp !== 'string' || !colorProp.trim()) return fallbackHex;
  const normalized = colorProp.trim().toLowerCase();
  const named: Record<string, number> = {
    emerald: 0x10b981,
    green: 0x22c55e,
    amber: 0xf59e0b,
    yellow: 0xeab308,
    rose: 0xf43f5e,
    red: 0xef4444,
    sky: 0x0ea5e9,
    blue: 0x3b82f6,
    violet: 0x8b5cf6,
    purple: 0x8b5cf6,
    white: 0xf8fafc,
  };
  if (named[normalized] !== undefined) return named[normalized];
  if (normalized.startsWith('#')) {
    const parsed = Number.parseInt(normalized.slice(1), 16);
    if (Number.isFinite(parsed)) return parsed;
  }
  return fallbackHex;
}

export function updateRigLcdReadout(
  rig: ComponentRig3D,
  title: string,
  primaryLine: string,
  accentCss = '#38bdf8'
): void {
  if (!rig.lcdCanvas || !rig.lcdTexture) return;
  const key = `${title}|${primaryLine}|${accentCss}`;
  if (rig.lcdTextKey === key) return;
  rig.lcdTextKey = key;

  const ctx = rig.lcdCanvas.getContext('2d');
  if (!ctx) return;
  const w = rig.lcdCanvas.width;
  const h = rig.lcdCanvas.height;
  ctx.fillStyle = '#09111a';
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = '#1e293b';
  ctx.lineWidth = 4;
  ctx.strokeRect(2, 2, w - 4, h - 4);
  ctx.fillStyle = '#94a3b8';
  ctx.font = 'bold 20px monospace';
  ctx.textAlign = 'center';
  ctx.fillText(title.slice(0, 14), w / 2, 28);
  ctx.fillStyle = accentCss;
  ctx.font = 'bold 34px monospace';
  ctx.fillText(primaryLine.slice(0, 12), w / 2, 72);
  rig.lcdTexture.needsUpdate = true;
}

export function updateRigMultiLineDisplay(
  rig: ComponentRig3D,
  lines: string[],
  options: { powered: boolean; mode: 'lcd' | 'oled'; backlightColor?: string }
): void {
  if (!rig.lcdCanvas || !rig.lcdTexture) return;
  const normalized = lines.map((l) => l.slice(0, 21));
  const key = `${options.mode}|${options.powered ? 1 : 0}|${options.backlightColor ?? 'green'}|${normalized.join('\n')}`;
  if (rig.lcdTextKey === key) return;
  rig.lcdTextKey = key;

  const ctx = rig.lcdCanvas.getContext('2d');
  if (!ctx) return;
  const w = rig.lcdCanvas.width;
  const h = rig.lcdCanvas.height;

  if (options.mode === 'lcd') {
    const blue = options.backlightColor === 'blue';
    ctx.fillStyle = options.powered ? (blue ? '#1d4ed8' : '#84cc16') : '#334155';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 6;
    ctx.strokeRect(3, 3, w - 6, h - 6);
    ctx.fillStyle = options.powered ? (blue ? '#eff6ff' : '#0f172a') : '#64748b';
    ctx.font = 'bold 24px monospace';
    ctx.textAlign = 'left';
    if (options.powered) {
      ctx.fillText((normalized[0] ?? '').slice(0, 16), 14, 42);
      ctx.fillText((normalized[1] ?? '').slice(0, 16), 14, 78);
    } else {
      ctx.textAlign = 'center';
      ctx.fillText('LCD OFF', w / 2, 58);
    }
  } else {
    ctx.fillStyle = '#09111a';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = options.powered ? '#38bdf8' : '#1e293b';
    ctx.lineWidth = 4;
    ctx.strokeRect(2, 2, w - 4, h - 4);
    if (options.powered) {
      ctx.textAlign = 'left';
      const rows = normalized.slice(0, 4);
      rows.forEach((ln, idx) => {
        ctx.fillStyle = idx === 0 ? '#38bdf8' : '#e0f2fe';
        ctx.font = idx === 0 ? 'bold 18px monospace' : '16px monospace';
        ctx.fillText(ln.slice(0, 21), 10, 22 + idx * 21);
      });
    } else {
      ctx.fillStyle = '#475569';
      ctx.font = 'bold 20px monospace';
      ctx.textAlign = 'center';
      ctx.fillText('OLED OFF', w / 2, h / 2 + 6);
    }
  }
  rig.lcdTexture.needsUpdate = true;
}

/** Draws the current webcam-derived 1-bit frame on an OLED digital-twin screen. */
export function updateRigOledCameraFrame(
  rig: ComponentRig3D,
  frameCanvas: HTMLCanvasElement | null,
  frameSeq: number,
  powered: boolean
): void {
  if (!rig.lcdCanvas || !rig.lcdTexture) return;
  const key = `oled-camera|${powered ? 1 : 0}|${frameSeq}|${frameCanvas ? 1 : 0}`;
  if (rig.lcdTextKey === key) return;
  rig.lcdTextKey = key;

  const ctx = rig.lcdCanvas.getContext('2d');
  if (!ctx) return;
  const { width, height } = rig.lcdCanvas;
  ctx.fillStyle = '#060d18';
  ctx.fillRect(0, 0, width, height);

  if (powered && frameCanvas) {
    const scale = Math.min(width / frameCanvas.width, height / frameCanvas.height);
    const drawW = frameCanvas.width * scale;
    const drawH = frameCanvas.height * scale;
    ctx.drawImage(frameCanvas, (width - drawW) / 2, (height - drawH) / 2, drawW, drawH);
  } else if (powered) {
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 3;
    ctx.strokeRect(10, 10, width - 20, height - 20);
    ctx.fillStyle = '#bae6fd';
    ctx.font = 'bold 20px monospace';
    ctx.textAlign = 'center';
    ctx.fillText('CAMERA WAIT', width / 2, height / 2 + 7);
  } else {
    ctx.fillStyle = '#475569';
    ctx.font = 'bold 20px monospace';
    ctx.textAlign = 'center';
    ctx.fillText('OLED OFF', width / 2, height / 2 + 7);
  }

  rig.lcdTexture.needsUpdate = true;
}

export interface ConnectionTube3D {
  connId: string;
  fromCompId: string;
  toCompId: string;
  fromPortLabel: string;
  toPortLabel: string;
  domain: 'fluid' | 'electrical' | 'digital';
  radius: number;
  curve: THREE.CatmullRomCurve3;
  mesh: THREE.Mesh;
  material: THREE.MeshStandardMaterial;
}

/** Input context passed to every dynamic component geometry mapper */
export interface GeometryMapperContext {
  comp: CircuitComponent;
  mats: TwinMaterialLibrary;
  rig: ComponentRig3D;
  ownedMaterials: THREE.Material[];
}

/** Layout metadata returned by a dynamic component geometry mapper */
export interface GeometryMapperResult {
  explodeLift: number;
  selectionRadius: number;
  parametricScale?: number;
}

/** Function mapping a CircuitComponent's physical properties into grounded 3D meshes on `ctx.rig.root` */
export type ComponentGeometryMapper = (ctx: GeometryMapperContext) => GeometryMapperResult;

export const WORLD_SCALE = 0.015; // Maps 2D schematic pixels (~600x450) into ~9m x 6.7m optical bench
const _UP = new THREE.Vector3(0, 1, 0);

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

/**
 * Inverse transform converting 3D optical bench (X, Z) back into 2D schematic top-left (x, y).
 * Optionally snaps to the 2D schematic grid (`snapPx > 0`, e.g. 20px = 0.3m).
 */
export function worldXZToSchematicXY(
  worldX: number,
  worldZ: number,
  compWidth: number,
  compHeight: number,
  centerX: number,
  centerY: number,
  snapPx = 0
): { x: number; y: number } {
  let nextX = worldX / WORLD_SCALE + centerX - compWidth / 2;
  let nextY = worldZ / WORLD_SCALE + centerY - compHeight / 2;
  if (snapPx > 0) {
    nextX = Math.round(nextX / snapPx) * snapPx;
    nextY = Math.round(nextY / snapPx) * snapPx;
  } else {
    nextX = Math.round(nextX);
    nextY = Math.round(nextY);
  }
  return { x: nextX, y: nextY };
}

/**
 * Resolves a port's true world-space 3D endpoint and outward normal direction by applying
 * the component's complete world transform (translation, full 3D orientation, scale, and explode lift).
 */
export function resolveWorldPortAnchor(
  rig: ComponentRig3D,
  portRef: string
): { pos: THREE.Vector3; dir: THREE.Vector3 } {
  rig.root.updateMatrixWorld(true);

  const normalized = portRef.includes(':') ? portRef.split(':').pop() ?? portRef : portRef;
  let local: PortAnchor3D | undefined = rig.portAnchors[portRef] ?? rig.portAnchors[normalized];

  if (!local && rig.portMap) {
    const spec = resolveLocalPortSpec(rig.portMap, portRef);
    if (spec) {
      local = { pos: spec.tipPos, dir: spec.outwardDir };
    }
  }

  const resolvedLocal = local ?? {
    pos: rig.portAnchor,
    dir: _UP,
  };

  return computeWorldPortEndpoint(resolvedLocal.pos, resolvedLocal.dir, rig.root.matrixWorld);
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
  mesh.userData.isHelperOverlay = true;
  return mesh;
}

function createCollisionRing(radius: number, mats: TwinMaterialLibrary): THREE.Mesh {
  const geo = new THREE.RingGeometry(radius + 0.02, radius + 0.11, 36);
  const mesh = new THREE.Mesh(geo, mats.collisionAccent);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = 0.022;
  mesh.visible = false;
  mesh.userData.isHelperOverlay = true;
  return mesh;
}

function createCollisionWireBox(root: THREE.Group, mats: TwinMaterialLibrary): THREE.LineSegments {
  const localBox = new THREE.Box3();
  const childBox = new THREE.Box3();
  root.updateMatrixWorld(true);
  const invRoot = root.matrixWorld.clone().invert();

  root.traverse((obj) => {
    if (!(obj as THREE.Mesh).isMesh) return;
    if (obj.userData?.isHelperOverlay) return;
    const mesh = obj as THREE.Mesh;
    if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
    if (!mesh.geometry.boundingBox) return;
    childBox.copy(mesh.geometry.boundingBox).applyMatrix4(mesh.matrixWorld).applyMatrix4(invRoot);
    localBox.union(childBox);
  });

  const size = new THREE.Vector3(0.8, 0.6, 0.6);
  const center = new THREE.Vector3(0, 0.3, 0);
  if (!localBox.isEmpty()) {
    localBox.getSize(size);
    localBox.getCenter(center);
  }
  const boxGeo = new THREE.BoxGeometry(size.x + 0.06, size.y + 0.06, size.z + 0.06);
  const edges = new THREE.EdgesGeometry(boxGeo);
  boxGeo.dispose();

  const wire = new THREE.LineSegments(edges, mats.collisionWireMat);
  wire.position.copy(center);
  wire.visible = false;
  wire.userData.isHelperOverlay = true;
  return wire;
}

/**
 * Builds the physical 3D port fitting hardware (hex nut + barrel, pneumatic push-to-connect
 * collet, bolted flange, or polarity-coded electrical binding post) seated directly at
 * `spec.mountPos` and extending along `spec.outwardDir` to `spec.tipPos`.
 */
function createPortFittingGroup(spec: InternalPortSpec3D, mats: TwinMaterialLibrary): THREE.Group {
  const g = new THREE.Group();
  const mid = spec.mountPos.clone().add(spec.tipPos).multiplyScalar(0.5);
  g.position.copy(mid);
  g.quaternion.setFromUnitVectors(_UP, spec.outwardDir);
  g.userData.portLabel = spec.label;
  g.userData.portKey = spec.key;
  g.userData.partRole = 'portFitting';

  const r = spec.fittingRadius;
  const h = spec.fittingLength;

  if (spec.fittingKind === 'pneumatic_push') {
    const hexBase = new THREE.Mesh(
      new THREE.CylinderGeometry(r * 1.15, r * 1.15, h * 0.45, 6),
      mats.hardChrome
    );
    hexBase.position.y = -h * 0.275;
    const body = new THREE.Mesh(
      new THREE.CylinderGeometry(r * 0.92, r * 0.92, h * 0.4, 12),
      mats.darkSteel
    );
    body.position.y = h * 0.1;
    const collet = new THREE.Mesh(
      new THREE.CylinderGeometry(r * 0.85, r * 0.78, h * 0.22, 12),
      mats.pneumaticCollet
    );
    collet.position.y = h * 0.39;
    g.add(hexBase, body, collet);
  } else if (spec.fittingKind === 'flange') {
    const collar = new THREE.Mesh(
      new THREE.CylinderGeometry(r * 1.38, r * 1.38, h * 0.28, 12),
      mats.darkSteel
    );
    collar.position.y = -h * 0.36;
    const neck = new THREE.Mesh(
      new THREE.CylinderGeometry(r, r, h * 0.78, 14),
      mats.brassFitting
    );
    neck.position.y = h * 0.11;
    g.add(collar, neck);
  } else if (
    spec.fittingKind === 'terminal_pos' ||
    spec.fittingKind === 'terminal_neg' ||
    spec.fittingKind === 'terminal_signal'
  ) {
    const postMat =
      spec.fittingKind === 'terminal_pos'
        ? mats.terminalRed
        : spec.fittingKind === 'terminal_neg'
          ? mats.terminalBlack
          : mats.brassFitting;
    const insulator = new THREE.Mesh(
      new THREE.CylinderGeometry(r * 1.15, r * 1.25, h * 0.58, 12),
      postMat
    );
    insulator.position.y = -h * 0.21;
    const stud = new THREE.Mesh(
      new THREE.CylinderGeometry(r * 0.65, r * 0.65, h * 0.45, 10),
      mats.brassFitting
    );
    stud.position.y = h * 0.275;
    g.add(insulator, stud);
  } else {
    const hexNut = new THREE.Mesh(
      new THREE.CylinderGeometry(r * 1.22, r * 1.22, h * 0.4, 6),
      mats.brassFitting
    );
    hexNut.position.y = -h * 0.3;
    const barrel = new THREE.Mesh(
      new THREE.CylinderGeometry(r * 0.92, r * 0.92, h * 0.68, 12),
      mats.brassFitting
    );
    barrel.position.y = h * 0.16;
    g.add(hexNut, barrel);
  }

  return g;
}

// ============================================================================
// Parametric Cylinder Calculations, Builder & In-Place Dynamic Updater
// ============================================================================

function isCylinderParametricDims(
  input: CircuitComponent | CylinderPropertiesInput | CylinderParametricDims
): input is CylinderParametricDims {
  return 'barrelLength' in input && 'strokeTravel' in input && 'pistonRestX' in input;
}

/**
 * Dynamically computes the 3D cylinder barrel length directly from a `CircuitComponent`'s
 * `bore`, `rodDiameter` (`rod_diameter`), and `stroke` (plus `stages` for telescopic cylinders),
 * combining the effective axial stroke travel with the bore- and rod-proportional piston/cushion
 * dead length.
 */
export function calculateCylinderBarrelLength(
  input: CircuitComponent | CylinderPropertiesInput
): number {
  return computeCylinderGeometryParams(input).barrelLength;
}

/**
 * Dynamically computes the 3D piston rod extension kinematics (travel in meters & mm, rod group X,
 * clevis tip X, total extended assembly length, and multi-stage telescopic sleeve positions) for a
 * given normalized extension fraction `[0, 1]` directly from the cylinder's `bore`, `rodDiameter`,
 * and `stroke`.
 */
export function calculatePistonRodExtension(
  input: CircuitComponent | CylinderPropertiesInput | CylinderParametricDims,
  extensionFraction: number
): CylinderRodExtensionState {
  const dims = isCylinderParametricDims(input) ? input : computeCylinderGeometryParams(input);
  const clampedExt = THREE.MathUtils.clamp(
    Number.isFinite(extensionFraction) ? extensionFraction : 0,
    0,
    1
  );

  const extensionMeters = dims.strokeTravel * clampedExt;
  const extensionMm = dims.strokeMm * clampedExt;
  const rodGroupX = dims.pistonRestX + extensionMeters;
  const clevisTipX = rodGroupX + dims.visibleStub + dims.clevisLength * 0.98;
  const rearFaceX = dims.rearCapX - dims.capThickness / 2;
  const overallLength = clevisTipX - rearFaceX;

  const sleevePositions: number[] = [];
  if (dims.stages > 1) {
    const innerStages = dims.stages - 1;
    const sleeveLen = Math.max(
      dims.barrelLength * 0.72,
      dims.strokeTravel / dims.stages + dims.capThickness
    );
    for (let s = 1; s <= innerStages; s++) {
      const frac = s / dims.stages;
      const restX = dims.pistonRestX + dims.glandLength * (0.4 + s * 0.25) - sleeveLen / 2;
      sleevePositions.push(restX + dims.strokeTravel * frac * clampedExt);
    }
  }

  return {
    extensionFraction: clampedExt,
    extensionMeters,
    extensionMm,
    rodGroupX,
    clevisTipX,
    overallLength,
    sleevePositions,
  };
}

/**
 * Applies a dynamically calculated piston rod extension (from the rig's parametric `bore`,
 * `rodDiameter`, and `stroke`) to `rig.pistonRod` and any `rig.telescopicSleeves`.
 * When `dt` is provided (`> 0`), smoothly damps toward the target extension; otherwise snaps
 * immediately to the exact target coordinate.
 */
export function applyPistonRodExtension(
  rig: ComponentRig3D,
  extensionFraction: number,
  dt?: number
): CylinderRodExtensionState | null {
  if (!rig.pistonRod || !rig.cylinderDims) return null;
  const extState = calculatePistonRodExtension(rig.cylinderDims, extensionFraction);

  if (dt !== undefined && dt > 0) {
    rig.pistonRod.position.x = THREE.MathUtils.damp(
      rig.pistonRod.position.x,
      extState.rodGroupX,
      14,
      dt
    );
    if (rig.telescopicSleeves && rig.telescopicSleeves.length > 0) {
      for (let i = 0; i < rig.telescopicSleeves.length; i++) {
        const sleeve = rig.telescopicSleeves[i];
        const targetSleeveX =
          extState.sleevePositions[i] ??
          sleeve.restX + extState.extensionFraction * sleeve.travel;
        sleeve.mesh.position.x = THREE.MathUtils.damp(
          sleeve.mesh.position.x,
          targetSleeveX,
          14,
          dt
        );
      }
    }
  } else {
    rig.pistonRod.position.x = extState.rodGroupX;
    if (rig.telescopicSleeves && rig.telescopicSleeves.length > 0) {
      for (let i = 0; i < rig.telescopicSleeves.length; i++) {
        const sleeve = rig.telescopicSleeves[i];
        sleeve.mesh.position.x =
          extState.sleevePositions[i] ??
          sleeve.restX + extState.extensionFraction * sleeve.travel;
      }
    }
  }

  return extState;
}

/**
 * Applies a Three.js `MeshPhysicalMaterial` finish preset (`polished_steel`, `anodized_aluminum`,
 * `hard_anodized_black`, `powder_coated_blue`, `brushed_brass`, `carbon_composite`) to an
 * existing cylinder rig's barrel, end caps, and mounting saddle in-place with zero mesh teardown.
 */
export function applyCylinderMaterial3D(
  rig: ComponentRig3D,
  materialId: unknown,
  mats: TwinMaterialLibrary
): CylinderMaterialId {
  const matSet = resolveCylinderMaterialSet(mats, materialId);
  rig.root.traverse((obj) => {
    if (!(obj as THREE.Mesh).isMesh) return;
    const mesh = obj as THREE.Mesh;
    const role = mesh.userData.partRole;
    if (role === 'barrel') {
      mesh.material = matSet.barrel;
    } else if (role === 'frontCap' || role === 'rearCap') {
      mesh.material = matSet.endCap;
    } else if (role === 'saddle') {
      mesh.material = matSet.saddle;
    }
  });
  rig.cylinderMaterialId = matSet.id;
  // Clear cached thermal material clones so next Heat Map pass captures the new base finish
  if (rig.thermalSlots) {
    rig.thermalSlots = undefined;
  }
  return matSet.id;
}

/**
 * Pure parametric cylinder mesh builder accepting physical properties (`bore`, `rodDiameter` /
 * `rod_diameter`, `stroke`, optional `stages`, optional `material`) directly. Every Three.js mesh
 * dimension — saddle, barrel, end caps, tie-rods, rod gland wiper collar, optional cushioning
 * screws, optional telescopic sleeves, chrome piston rod shaft, clevis eye, and clevis pin — is
 * computed dynamically from those physical properties, and barrel/caps/saddle use Three.js
 * `MeshPhysicalMaterial` properties matching the selected finish.
 */
export function buildCylinderMeshes3D(
  input: CircuitComponent | CylinderPropertiesInput,
  mats: TwinMaterialLibrary,
  compTypeOverride?: string
): CylinderAssemblyParts3D {
  const compType =
    compTypeOverride ??
    ('type' in input && typeof input.type === 'string' ? input.type : 'cylinder_double');
  const dims = computeCylinderGeometryParams(
    'properties' in input ? input : { ...input, type: compType }
  );
  const rawMaterial = 'properties' in input ? input.properties.material : input.material;
  const cylMatSet = resolveCylinderMaterialSet(mats, rawMaterial);

  const group = new THREE.Group();
  group.userData.partRole = 'cylinderBodyGroup';

  // 1. Parametric mounting base saddle (grounded flush at y = 0)
  const saddle = new THREE.Mesh(
    new THREE.BoxGeometry(dims.saddleLength, dims.saddleHeight, dims.saddleWidth),
    cylMatSet.saddle
  );
  saddle.position.set(0, dims.saddleHeight / 2, 0);
  saddle.userData.partRole = 'saddle';
  group.add(saddle);

  // 2. Parametric cylinder barrel (Three.js MeshPhysicalMaterial + radius/length driven by bore & stroke)
  const barrel = new THREE.Mesh(
    new THREE.CylinderGeometry(dims.boreRadius, dims.boreRadius, dims.barrelLength, 24),
    cylMatSet.barrel
  );
  barrel.rotation.z = Math.PI / 2;
  barrel.position.set(0, dims.centerY, 0);
  barrel.userData.partRole = 'barrel';
  group.add(barrel);

  // 3. Machined front & rear square end-caps scaled to bore
  const capGeo = new THREE.BoxGeometry(dims.capThickness, dims.capSize, dims.capSize);
  const rearCap = new THREE.Mesh(capGeo, cylMatSet.endCap);
  rearCap.position.set(dims.rearCapX, dims.centerY, 0);
  rearCap.userData.partRole = 'rearCap';

  const frontCap = new THREE.Mesh(capGeo.clone(), cylMatSet.endCap);
  frontCap.position.set(dims.frontCapX, dims.centerY, 0);
  frontCap.userData.partRole = 'frontCap';
  group.add(rearCap, frontCap);

  // 4. Four stainless tie-rods connecting the end caps
  const tieLen = dims.barrelLength + dims.capThickness * 1.4;
  const offsets: Array<[number, number]> = [
    [dims.tieRodOffset, dims.tieRodOffset],
    [dims.tieRodOffset, -dims.tieRodOffset],
    [-dims.tieRodOffset, dims.tieRodOffset],
    [-dims.tieRodOffset, -dims.tieRodOffset],
  ];
  for (const [oy, oz] of offsets) {
    const tie = new THREE.Mesh(
      new THREE.CylinderGeometry(dims.tieRodRadius, dims.tieRodRadius, tieLen, 10),
      mats.darkSteel
    );
    tie.rotation.z = Math.PI / 2;
    tie.position.set(0, dims.centerY + oy, oz);
    tie.userData.partRole = 'tieRod';
    group.add(tie);
  }

  // 5. Machined front rod gland & wiper seal collar scaled to rodDiameter
  const gland = new THREE.Mesh(
    new THREE.CylinderGeometry(dims.glandRadius, dims.glandRadius * 1.06, dims.glandLength, 20),
    mats.darkSteel
  );
  gland.rotation.z = Math.PI / 2;
  gland.position.set(dims.pistonRestX + dims.glandLength / 2, dims.centerY, 0);
  gland.userData.partRole = 'gland';
  group.add(gland);

  // 6. Optional cushioned-cylinder adjustable needle screws on rear & front caps
  if (compType === 'cylinder_cushioned') {
    const screwR = dims.boreRadius * 0.11;
    const screwH = dims.capThickness * 0.45;
    for (const capX of [dims.rearCapX, dims.frontCapX]) {
      const screw = new THREE.Mesh(
        new THREE.CylinderGeometry(screwR, screwR, screwH, 8),
        mats.safetyAmber
      );
      screw.rotation.x = Math.PI / 2;
      screw.position.set(capX, dims.centerY + dims.capSize * 0.24, dims.capSize / 2 + screwH / 2);
      screw.userData.partRole = 'cushionScrew';
      group.add(screw);
    }
  }

  const initialExtState = calculatePistonRodExtension(dims, dims.initialExtension);

  // 7. Optional intermediate sliding sleeves for multi-stage telescopic cylinders
  const telescopicSleeves: TelescopicSleeveRig[] = [];
  if (compType === 'cylinder_telescopic' && dims.stages > 1) {
    const innerStages = dims.stages - 1;
    const sleeveLen = Math.max(dims.barrelLength * 0.72, dims.strokeTravel / dims.stages + dims.capThickness);
    for (let s = 1; s <= innerStages; s++) {
      const frac = s / dims.stages;
      const sleeveR = THREE.MathUtils.lerp(dims.boreRadius * 0.84, dims.rodRadius * 1.15, frac);
      const sleeve = new THREE.Mesh(
        new THREE.CylinderGeometry(sleeveR, sleeveR, sleeveLen, 20),
        mats.hardChrome
      );
      sleeve.rotation.z = Math.PI / 2;
      const restX = dims.pistonRestX + dims.glandLength * (0.4 + s * 0.25) - sleeveLen / 2;
      const initX = initialExtState.sleevePositions[s - 1] ?? restX;
      sleeve.position.set(initX, dims.centerY, 0);
      sleeve.userData.partRole = 'telescopicSleeve';
      group.add(sleeve);
      telescopicSleeves.push({
        mesh: sleeve,
        restX,
        travel: dims.strokeTravel * frac,
      });
    }
  }

  // 8. Parametric sliding hard-chrome piston rod + clevis eye + pin
  const pistonRod = new THREE.Group();
  pistonRod.position.set(initialExtState.rodGroupX, dims.centerY, 0);
  pistonRod.userData.partRole = 'pistonRodGroup';

  const shaft = new THREE.Mesh(
    new THREE.CylinderGeometry(dims.rodRadius, dims.rodRadius, dims.rodShaftLength, 20),
    mats.hardChrome
  );
  shaft.rotation.z = Math.PI / 2;
  shaft.position.set(dims.visibleStub - dims.rodShaftLength / 2, 0, 0);
  shaft.userData.partRole = 'rodShaft';
  pistonRod.add(shaft);

  const clevisX = dims.visibleStub + dims.clevisLength * 0.48;
  const clevis = new THREE.Mesh(
    new THREE.BoxGeometry(dims.clevisLength, dims.clevisHeight, dims.clevisWidth),
    mats.safetyAmber
  );
  clevis.position.set(clevisX, 0, 0);
  clevis.userData.partRole = 'clevis';
  pistonRod.add(clevis);

  const pin = new THREE.Mesh(
    new THREE.CylinderGeometry(dims.pinRadius, dims.pinRadius, dims.clevisWidth * 1.24, 12),
    mats.darkSteel
  );
  pin.rotation.x = Math.PI / 2;
  pin.position.set(clevisX + dims.clevisLength * 0.1, 0, 0);
  pin.userData.partRole = 'clevisPin';
  pistonRod.add(pin);

  group.add(pistonRod);

  const selectionRadius = dims.saddleLength * 0.52 + dims.capSize * 0.22;
  return {
    group,
    dims,
    materialId: cylMatSet.id,
    pistonRod,
    telescopicSleeves,
    selectionRadius,
  };
}

/**
 * Dynamically recalculates and replaces all Three.js meshes, port fittings, port anchors,
 * and bounding overlays on an existing cylinder `ComponentRig3D` from updated physical
 * properties (`bore`, `rodDiameter` / `rod_diameter`, `stroke`, `stages`) while disposing prior geometries.
 */
export function updateCylinderParametricMeshes(
  rig: ComponentRig3D,
  props: CylinderPropertiesInput,
  mats: TwinMaterialLibrary
): CylinderParametricDims {
  // Preserve current normalized stroke extension across parametric mesh rebuilds
  let preservedExt = 0;
  if (
    rig.pistonRod &&
    rig.pistonRestX !== undefined &&
    rig.pistonTravel &&
    rig.pistonTravel > 1e-6
  ) {
    preservedExt = THREE.MathUtils.clamp(
      (rig.pistonRod.position.x - rig.pistonRestX) / rig.pistonTravel,
      0,
      1
    );
  }

  const toRemove = [...rig.root.children];
  for (const child of toRemove) {
    rig.root.remove(child);
    child.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh || (obj as THREE.LineSegments).isLineSegments) {
        (obj as THREE.Mesh).geometry.dispose();
      }
    });
  }

  const rodVal = props.rodDiameter ?? props.rod_diameter;
  const resolvedMat = resolveCylinderMaterialId(props.material ?? rig.cylinderMaterialId);
  const syntheticComp: CircuitComponent = {
    id: rig.compId,
    type: rig.compType,
    name: rig.compId,
    x: 0,
    y: 0,
    width: 120,
    height: 60,
    rotation: 0,
    properties: {
      ...(props.bore !== undefined ? { bore: props.bore } : {}),
      ...(rodVal !== undefined ? { rodDiameter: rodVal, rod_diameter: rodVal } : {}),
      ...(props.stroke !== undefined ? { stroke: props.stroke } : {}),
      ...(props.stages !== undefined ? { stages: props.stages } : {}),
      material: resolvedMat,
    },
  };

  const cylParts = buildCylinderMeshes3D(syntheticComp, mats, rig.compType);
  rig.root.add(cylParts.group);

  const portMap = getComponentPortMap3D(syntheticComp);
  const portAnchors: Record<string, PortAnchor3D> = {};
  for (const spec of portMap.portList) {
    const anchor: PortAnchor3D = {
      pos: spec.tipPos.clone(),
      dir: spec.outwardDir.clone(),
    };
    portAnchors[spec.label] = anchor;
    portAnchors[spec.key] = anchor;
    rig.root.add(createPortFittingGroup(spec, mats));
  }

  rig.cylinderDims = cylParts.dims;
  rig.cylinderMaterialId = cylParts.materialId;
  rig.pistonRod = cylParts.pistonRod;
  rig.pistonRestX = cylParts.dims.pistonRestX;
  rig.pistonTravel = cylParts.dims.strokeTravel;
  rig.telescopicSleeves = cylParts.telescopicSleeves;
  rig.portMap = portMap;
  rig.portAnchors = portAnchors;
  rig.portAnchor.copy(portMap.fallbackAnchor.pos);

  if (preservedExt > 0) {
    applyPistonRodExtension(rig, preservedExt);
  }

  rig.selectionRing = createSelectionRing(cylParts.selectionRadius, mats);
  rig.collisionRing = createCollisionRing(cylParts.selectionRadius, mats);
  rig.collisionBox = createCollisionWireBox(rig.root, mats);
  rig.root.add(rig.selectionRing, rig.collisionRing, rig.collisionBox);

  enableShadows(rig.root, true, true);
  rig.selectionRing.castShadow = false;
  rig.selectionRing.receiveShadow = false;
  rig.collisionRing.castShadow = false;
  rig.collisionRing.receiveShadow = false;
  rig.collisionBox.castShadow = false;
  rig.collisionBox.receiveShadow = false;
  tagPickable(rig.root, rig.compId);
  rig.root.updateMatrixWorld(true);

  return cylParts.dims;
}

// ============================================================================
// Dynamic Component Geometry Mappers & Extensible Registry
// ============================================================================

const mapCylinderGeometry: ComponentGeometryMapper = ({ comp, mats, rig }) => {
  const cylParts = buildCylinderMeshes3D(comp, mats, comp.type);
  rig.root.add(cylParts.group);
  rig.cylinderDims = cylParts.dims;
  rig.cylinderMaterialId = cylParts.materialId;
  rig.pistonRod = cylParts.pistonRod;
  rig.pistonRestX = cylParts.dims.pistonRestX;
  rig.pistonTravel = cylParts.dims.strokeTravel;
  rig.telescopicSleeves = cylParts.telescopicSleeves;
  return {
    explodeLift: Math.max(0.75, cylParts.dims.centerY + cylParts.dims.capSize * 0.9),
    selectionRadius: cylParts.selectionRadius,
  };
};

const mapDirectionalValveGeometry: ComponentGeometryMapper = ({ comp, mats, rig, ownedMaterials }) => {
  const dims = computeDirectionalValveGeometryParams(comp);
  const { root } = rig;

  const subplate = new THREE.Mesh(
    new THREE.BoxGeometry(dims.subplateW, dims.subplateH, dims.subplateD),
    mats.anodizedAluminum
  );
  subplate.position.set(0, dims.subplateH / 2, 0);
  subplate.userData.partRole = 'subplate';
  root.add(subplate);

  const body = new THREE.Mesh(new THREE.BoxGeometry(dims.bodyW, dims.bodyH, dims.bodyD), mats.castIron);
  body.position.set(0, dims.subplateH + dims.bodyH / 2, 0);
  body.userData.partRole = 'valveBody';
  root.add(body);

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

  const coilOffset = dims.bodyW / 2 + dims.coilW / 2 + 0.01;
  const coilY = dims.subplateH + dims.bodyH / 2;
  const ledW = dims.coilW * 0.46;
  const ledH = dims.bodyH * 0.19;
  const ledD = dims.bodyD * 0.28;

  const coilA = new THREE.Mesh(
    new THREE.BoxGeometry(dims.coilW, dims.bodyH * 0.8, dims.bodyD * 0.68),
    mats.darkSteel
  );
  coilA.position.set(-coilOffset, coilY, 0);
  const ledA = new THREE.Mesh(new THREE.BoxGeometry(ledW, ledH, ledD), solMatA);
  ledA.position.set(-coilOffset, coilY + dims.bodyH * 0.45, 0);
  root.add(coilA, ledA);

  if (dims.is3Pos) {
    const coilB = new THREE.Mesh(
      new THREE.BoxGeometry(dims.coilW, dims.bodyH * 0.8, dims.bodyD * 0.68),
      mats.darkSteel
    );
    coilB.position.set(coilOffset, coilY, 0);
    const ledB = new THREE.Mesh(new THREE.BoxGeometry(ledW, ledH, ledD), solMatB);
    ledB.position.set(coilOffset, coilY + dims.bodyH * 0.45, 0);
    root.add(coilB, ledB);
  } else {
    const springCap = new THREE.Mesh(
      new THREE.CylinderGeometry(dims.bodyH * 0.32, dims.bodyH * 0.32, dims.springCapL, 16),
      mats.anodizedAluminum
    );
    springCap.rotation.z = Math.PI / 2;
    springCap.position.set(dims.bodyW / 2 + dims.springCapL / 2, coilY, 0);
    root.add(springCap);
  }

  const actuation = String(comp.properties.actuation ?? 'solenoid');
  if (actuation === 'lever' || actuation === 'manual') {
    const leverH = 0.34 * dims.sizeScale;
    const leverPivot = new THREE.Group();
    leverPivot.position.set(dims.bodyW * 0.32, dims.subplateH + dims.bodyH, dims.bodyD * 0.18);
    const stick = new THREE.Mesh(
      new THREE.CylinderGeometry(0.025 * dims.sizeScale, 0.03 * dims.sizeScale, leverH, 10),
      mats.hardChrome
    );
    stick.position.set(0, leverH / 2, 0);
    const knob = new THREE.Mesh(new THREE.SphereGeometry(0.065 * dims.sizeScale, 14, 12), mats.safetyAmber);
    knob.position.set(0, leverH + 0.02 * dims.sizeScale, 0);
    leverPivot.add(stick, knob);
    root.add(leverPivot);
  }

  const spool = new THREE.Mesh(
    new THREE.BoxGeometry(dims.spoolW, dims.spoolH, dims.spoolD),
    mats.safetyAmber
  );
  spool.position.set(0, coilY, dims.bodyD / 2 + dims.spoolD * 0.4);
  spool.userData.partRole = 'spool';
  root.add(spool);

  rig.spool = spool;
  rig.spoolTravel = dims.spoolTravel;
  rig.solenoidMatA = solMatA;
  rig.solenoidMatB = solMatB;

  return {
    explodeLift: 0.65,
    selectionRadius: Math.max(0.82, dims.subplateW * 0.68),
    parametricScale: dims.sizeScale,
  };
};

const mapPressureSourceGeometry: ComponentGeometryMapper = ({ comp, mats, rig }) => {
  const dims = computePumpGeometryParams(comp);
  const { root } = rig;

  const skid = new THREE.Mesh(
    new THREE.BoxGeometry(dims.skidW, dims.skidH, dims.skidD),
    dims.isPowerUnit ? mats.castIron : mats.darkSteel
  );
  skid.position.set(0, dims.skidH / 2, 0);
  skid.userData.partRole = 'skid';
  root.add(skid);

  if (dims.isPowerUnit) {
    const breather = new THREE.Mesh(
      new THREE.CylinderGeometry(0.075 * dims.scale, 0.075 * dims.scale, 0.1 * dims.scale, 14),
      mats.safetyAmber
    );
    breather.position.set(-dims.skidW * 0.36, dims.skidH + 0.05 * dims.scale, -dims.skidD * 0.3);
    root.add(breather);
  }

  const motorShell = new THREE.Mesh(
    new THREE.CylinderGeometry(dims.motorR, dims.motorR, dims.motorL, 24),
    mats.hydraulicBlue
  );
  motorShell.rotation.z = Math.PI / 2;
  motorShell.position.set(-0.24 * dims.scale, dims.motorY, 0);
  motorShell.userData.partRole = 'motorShell';
  root.add(motorShell);

  const finGeo = new THREE.CylinderGeometry(dims.motorR * 1.1, dims.motorR * 1.1, 0.03 * dims.scale, 24);
  for (let i = -2; i <= 2; i++) {
    const fin = new THREE.Mesh(finGeo, mats.hydraulicBlue);
    fin.rotation.z = Math.PI / 2;
    fin.position.set((-0.24 + i * 0.12) * dims.scale, dims.motorY, 0);
    root.add(fin);
  }

  const bell = new THREE.Mesh(
    new THREE.CylinderGeometry(0.18 * dims.scale, 0.24 * dims.scale, 0.22 * dims.scale, 18),
    mats.anodizedAluminum
  );
  bell.rotation.z = Math.PI / 2;
  bell.position.set(0.21 * dims.scale, dims.motorY, 0);
  root.add(bell);

  const head = new THREE.Mesh(
    new THREE.BoxGeometry(dims.headW, dims.headSize, dims.headSize),
    mats.castIron
  );
  head.position.set(dims.headX, dims.motorY, 0);
  head.userData.partRole = 'pumpHead';
  root.add(head);

  const rotor = new THREE.Group();
  rotor.position.set(-0.62 * dims.scale, dims.motorY, 0);
  const hub = new THREE.Mesh(
    new THREE.CylinderGeometry(dims.rotorHubR, dims.rotorHubR, dims.rotorHubR, 14),
    mats.hardChrome
  );
  hub.rotation.z = Math.PI / 2;
  rotor.add(hub);
  for (let b = 0; b < 4; b++) {
    const blade = new THREE.Mesh(
      new THREE.BoxGeometry(0.03 * dims.scale, dims.motorR * 1.45, dims.rotorBladeW),
      mats.safetyAmber
    );
    blade.rotation.x = (b * Math.PI) / 4;
    rotor.add(blade);
  }
  root.add(rotor);
  rig.rotor = rotor;

  return {
    explodeLift: 0.55,
    selectionRadius: 0.88 * dims.scale,
    parametricScale: dims.scale,
  };
};

const mapMotorGeometry: ComponentGeometryMapper = ({ comp, mats, rig }) => {
  const dims = computeMotorGeometryParams(comp);
  const { root } = rig;

  const base = new THREE.Mesh(
    new THREE.BoxGeometry(0.9 * dims.scale, dims.baseH, 0.7 * dims.scale),
    mats.castIron
  );
  base.position.set(0, dims.baseH / 2, 0);
  root.add(base);

  const casing = new THREE.Mesh(
    new THREE.CylinderGeometry(dims.casingR, dims.casingR, dims.casingL, 24),
    mats.hydraulicBlue
  );
  casing.rotation.z = Math.PI / 2;
  casing.position.set(dims.casingX, dims.casingY, 0);
  casing.userData.partRole = 'motorCasing';
  root.add(casing);

  const rotor = new THREE.Group();
  rotor.position.set(0.36 * dims.scale, dims.casingY, 0);
  const shaft = new THREE.Mesh(
    new THREE.CylinderGeometry(dims.shaftR, dims.shaftR, dims.shaftL, 16),
    mats.hardChrome
  );
  shaft.rotation.z = Math.PI / 2;
  rotor.add(shaft);

  const wheel = new THREE.Mesh(
    new THREE.CylinderGeometry(dims.wheelR, dims.wheelR, dims.wheelT, 24),
    mats.anodizedAluminum
  );
  wheel.rotation.z = Math.PI / 2;
  wheel.position.set(dims.shaftL * 0.42, 0, 0);
  rotor.add(wheel);

  const stripe = new THREE.Mesh(
    new THREE.BoxGeometry(dims.wheelT * 1.25, dims.wheelR * 1.72, 0.06 * dims.scale),
    mats.safetyAmber
  );
  stripe.position.set(dims.shaftL * 0.44, 0, 0);
  rotor.add(stripe);

  root.add(rotor);
  rig.rotor = rotor;

  return {
    explodeLift: 0.85,
    selectionRadius: 0.78 * dims.scale,
    parametricScale: dims.scale,
  };
};

const mapSilencerGeometry: ComponentGeometryMapper = ({ mats, rig }) => {
  const { root } = rig;
  const hexBase = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.2, 0.24, 6), mats.brassFitting);
  hexBase.position.set(0, 0.12, 0);
  const porousCone = new THREE.Mesh(
    new THREE.CylinderGeometry(0.1, 0.15, 0.36, 18),
    mats.sinteredBronze
  );
  porousCone.position.set(0, 0.42, 0);
  const topCap = new THREE.Mesh(
    new THREE.SphereGeometry(0.1, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2),
    mats.sinteredBronze
  );
  topCap.position.set(0, 0.6, 0);
  root.add(hexBase, porousCone, topCap);

  return {
    explodeLift: 0.4,
    selectionRadius: 0.45,
  };
};

const mapDrainTankGeometry: ComponentGeometryMapper = ({ comp, mats, rig }) => {
  const dims = computeTankGeometryParams(comp);
  const { root } = rig;

  const footGeo = new THREE.BoxGeometry(dims.footW, dims.footH, dims.tankD + 0.04 * dims.scale);
  const fL = new THREE.Mesh(footGeo, mats.darkSteel);
  fL.position.set(-dims.tankW * 0.41, dims.footH / 2, 0);
  const fR = new THREE.Mesh(footGeo.clone(), mats.darkSteel);
  fR.position.set(dims.tankW * 0.41, dims.footH / 2, 0);
  root.add(fL, fR);

  const tankBack = new THREE.Mesh(
    new THREE.BoxGeometry(dims.tankW, dims.tankH, dims.tankD - 0.06 * dims.scale),
    mats.castIron
  );
  tankBack.position.set(0, dims.footH + dims.tankH / 2, -0.04 * dims.scale);
  tankBack.userData.partRole = 'tankBody';
  root.add(tankBack);

  const lidCenterY = dims.lidY - dims.lidH / 2;
  const lid = new THREE.Mesh(
    new THREE.BoxGeometry(dims.tankW + 0.06 * dims.scale, dims.lidH, dims.tankD + 0.1 * dims.scale),
    mats.anodizedAluminum
  );
  lid.position.set(0, lidCenterY, 0);
  const breather = new THREE.Mesh(
    new THREE.CylinderGeometry(dims.breatherR, dims.breatherR, dims.breatherH, 16),
    mats.safetyAmber
  );
  breather.position.set(-dims.tankW * 0.3, dims.lidY + dims.breatherH / 2, 0);
  root.add(lid, breather);

  const glass = new THREE.Mesh(
    new THREE.BoxGeometry(dims.tankW * 0.78, dims.tankH * 0.76, 0.04 * dims.scale),
    mats.polycarbonateGlass
  );
  glass.position.set(0, dims.footH + dims.tankH / 2, dims.tankD / 2);
  glass.renderOrder = 2;
  root.add(glass);

  const oilMaxH = dims.tankH * 0.7;
  const oilBaseY = dims.footH + dims.tankH * 0.14;
  const oilMesh = new THREE.Mesh(
    new THREE.BoxGeometry(dims.tankW * 0.72, oilMaxH, 0.08 * dims.scale),
    mats.hydraulicOil
  );
  oilMesh.position.set(0, oilBaseY + oilMaxH / 2, dims.tankD / 2 - 0.05 * dims.scale);
  root.add(oilMesh);
  rig.oilMesh = oilMesh;
  rig.oilMaxH = oilMaxH;
  rig.oilBaseY = oilBaseY;

  return {
    explodeLift: 0.25,
    selectionRadius: 0.85 * dims.scale,
    parametricScale: dims.scale,
  };
};

const mapAccumulatorGeometry: ComponentGeometryMapper = ({ comp, mats, rig }) => {
  const dims = computeAccumulatorGeometryParams(comp);
  const { root } = rig;

  const base = new THREE.Mesh(
    new THREE.CylinderGeometry(dims.shellR * 1.15, dims.shellR * 1.28, dims.baseH, 20),
    mats.darkSteel
  );
  base.position.set(0, dims.baseH / 2, 0);
  const neck = new THREE.Mesh(
    new THREE.CylinderGeometry(dims.neckR, dims.neckR, dims.neckH, 14),
    mats.brassFitting
  );
  neck.position.set(0, dims.neckY, 0);
  root.add(base, neck);

  const shellBaseY = dims.baseH + dims.neckH;
  const shell = new THREE.Mesh(
    new THREE.CylinderGeometry(dims.shellR, dims.shellR, dims.shellH, 24),
    mats.polycarbonateGlass
  );
  shell.position.set(0, shellBaseY + dims.shellH / 2, 0);
  shell.renderOrder = 2;
  shell.userData.partRole = 'accumulatorShell';

  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(dims.shellR, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2),
    mats.hydraulicBlue
  );
  dome.position.set(0, shellBaseY + dims.shellH, 0);

  const gasValve = new THREE.Mesh(
    new THREE.CylinderGeometry(dims.gasValveR, dims.gasValveR, dims.gasValveH, 12),
    mats.brassFitting
  );
  gasValve.position.set(0, shellBaseY + dims.shellH + dims.shellR + dims.gasValveH / 2, 0);
  root.add(shell, dome, gasValve);

  const oilMaxH = dims.shellH * 0.92;
  const oilBaseY = shellBaseY + 0.01;
  const oilMesh = new THREE.Mesh(
    new THREE.CylinderGeometry(dims.shellR * 0.82, dims.shellR * 0.82, oilMaxH, 20),
    mats.hydraulicOil
  );
  oilMesh.position.set(0, oilBaseY + oilMaxH / 2, 0);
  oilMesh.scale.y = 0.02;
  root.add(oilMesh);
  rig.oilMesh = oilMesh;
  rig.oilMaxH = oilMaxH;
  rig.oilBaseY = oilBaseY;

  return {
    explodeLift: 0.7,
    selectionRadius: 0.65 * dims.scale,
    parametricScale: dims.scale,
  };
};

const mapGaugeGeometry: ComponentGeometryMapper = ({ mats, rig, ownedMaterials }) => {
  const { root } = rig;

  const stemBase = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.16, 0.32), mats.brassFitting);
  stemBase.position.set(0, 0.08, 0);
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.28, 12), mats.brassFitting);
  stem.position.set(0, 0.28, 0);
  root.add(stemBase, stem);

  const bezel = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.16, 28), mats.hardChrome);
  bezel.rotation.x = Math.PI / 2;
  bezel.position.set(0, 0.68, 0);
  root.add(bezel);

  const dialMat = new THREE.MeshStandardMaterial({
    map: mats.gaugeDialTex,
    roughness: 0.4,
    metalness: 0.05,
  });
  ownedMaterials.push(dialMat);
  const dialFace = new THREE.Mesh(new THREE.CircleGeometry(0.28, 28), dialMat);
  dialFace.position.set(0, 0.68, 0.084);
  root.add(dialFace);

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

  return {
    explodeLift: 0.9,
    selectionRadius: 0.55,
  };
};

const mapDinModuleGeometry: ComponentGeometryMapper = ({ comp, mats, rig, ownedMaterials }) => {
  const dims = computeDinModuleGeometryParams(comp);
  const { root } = rig;

  // 35mm DIN top-hat mounting rail profile + slotted wire-duct collar rail
  const railBase = new THREE.Mesh(
    new THREE.BoxGeometry(dims.railW + 0.12, 0.035, dims.housingD * 0.76),
    mats.anodizedAluminum
  );
  railBase.position.set(0, 0.0175, 0);
  const railLipFront = new THREE.Mesh(
    new THREE.BoxGeometry(dims.railW + 0.12, 0.045, 0.05),
    mats.hardChrome
  );
  railLipFront.position.set(0, 0.055, dims.housingD * 0.34);
  const railLipBack = railLipFront.clone();
  railLipBack.position.z = -dims.housingD * 0.34;
  root.add(railBase, railLipFront, railLipBack);

  // Subtle slotted gray wire-duct channel lip in front of DIN rail modules
  const ductTray = new THREE.Mesh(
    new THREE.BoxGeometry(dims.railW + 0.06, 0.06, 0.11),
    mats.castIron
  );
  ductTray.position.set(0, 0.03, dims.housingD * 0.56);
  root.add(ductTray);

  if (dims.isGroundLug) {
    const housing = new THREE.Mesh(
      new THREE.BoxGeometry(dims.housingW, dims.housingH, dims.housingD),
      mats.castIron
    );
    housing.position.set(0, 0.08 + dims.housingH / 2, 0);
    const busStrip = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.03, 0.14), mats.brassFitting);
    busStrip.position.set(0, dims.topY + 0.015, 0);
    root.add(housing, busStrip);
    return { explodeLift: 0.55, selectionRadius: Math.max(0.55, dims.railW * 0.65) };
  }

  // +24V / 0V IEC DIN-Rail Distribution Bus Bars
  if (comp.type === 'rail_24v' || comp.type === 'rail_0v') {
    const is24 = comp.type === 'rail_24v';
    const busHousingMat = is24 ? mats.terminalRed : mats.hydraulicBlue;
    const body = new THREE.Mesh(
      new THREE.BoxGeometry(dims.housingW, dims.housingH, dims.housingD),
      busHousingMat
    );
    body.position.set(0, 0.08 + dims.housingH / 2, 0);
    const copperBus = new THREE.Mesh(
      new THREE.BoxGeometry(dims.housingW * 0.92, 0.035, 0.09),
      mats.brassFitting
    );
    copperBus.position.set(0, dims.topY + 0.015, 0);
    root.add(body, copperBus);
    return { explodeLift: 0.55, selectionRadius: Math.max(0.85, dims.railW * 0.55) };
  }

  // Compact Industrial PLC (8I/8O & 16I/16O) Chassis with live individual I/Q LEDs
  if (comp.type === 'plc_8i8o' || comp.type === 'plc_16i16o') {
    const is16 = comp.type === 'plc_16i16o';
    const ioCount = is16 ? 16 : 8;
    const chassis = new THREE.Mesh(
      new THREE.BoxGeometry(dims.housingW, dims.housingH, dims.housingD),
      mats.dinRailBody
    );
    chassis.position.set(0, 0.08 + dims.housingH / 2, 0);
    const facePlate = new THREE.Mesh(
      new THREE.BoxGeometry(dims.housingW * 0.94, dims.housingH * 0.72, 0.04),
      mats.darkSteel
    );
    facePlate.position.set(0, 0.08 + dims.housingH * 0.52, dims.housingD / 2 + 0.01);
    const ventStrip = new THREE.Mesh(
      new THREE.BoxGeometry(dims.housingW * 0.9, 0.04, dims.housingD * 0.2),
      mats.anodizedAluminum
    );
    ventStrip.position.set(0, dims.topY + 0.015, 0);
    root.add(chassis, facePlate, ventStrip);

    // Master RUN LED
    const runLedMat = new THREE.MeshStandardMaterial({
      color: 0x10b981,
      emissive: 0x059669,
      emissiveIntensity: 0.9,
      roughness: 0.2,
    });
    ownedMaterials.push(runLedMat);
    rig.statusLedMat = runLedMat;
    const runLed = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, 0.03, 12), runLedMat);
    runLed.rotation.x = Math.PI / 2;
    runLed.position.set(-dims.housingW * 0.44, 0.08 + dims.housingH * 0.55, dims.housingD / 2 + 0.032);
    root.add(runLed);

    // Individual I0.0..I1.7 (top row) and Q0.0..Q1.7 (bottom row) status LEDs
    const inMats: Record<string, THREE.MeshStandardMaterial> = {};
    const outMats: Record<string, THREE.MeshStandardMaterial> = {};
    const ledSize = is16 ? 0.05 : 0.065;
    for (let i = 0; i < ioCount; i++) {
      const lx = -dims.housingW * 0.36 + i * ((dims.housingW * 0.76) / (ioCount - 1));
      const inMat = new THREE.MeshStandardMaterial({
        color: 0x334155,
        emissive: 0x000000,
        emissiveIntensity: 0,
        roughness: 0.25,
      });
      const outMat = new THREE.MeshStandardMaterial({
        color: 0x334155,
        emissive: 0x000000,
        emissiveIntensity: 0,
        roughness: 0.25,
      });
      ownedMaterials.push(inMat, outMat);
      const byte = Math.floor(i / 8);
      const bit = i % 8;
      inMats[`I${byte}.${bit}`] = inMat;
      outMats[`Q${byte}.${bit}`] = outMat;

      const ledIn = new THREE.Mesh(new THREE.BoxGeometry(ledSize, ledSize, 0.035), inMat);
      ledIn.position.set(lx, 0.08 + dims.housingH * 0.7, dims.housingD / 2 + 0.032);
      const ledOut = new THREE.Mesh(new THREE.BoxGeometry(ledSize, ledSize, 0.035), outMat);
      ledOut.position.set(lx, 0.08 + dims.housingH * 0.36, dims.housingD / 2 + 0.032);
      root.add(ledIn, ledOut);
    }
    rig.plcInputLedMats = inMats;
    rig.plcOutputLedMats = outMats;
    return { explodeLift: 0.65, selectionRadius: Math.max(1.15, dims.railW * 0.58) };
  }

  // 2-Channel Opto-Isolated Relay Driver Shield (PCB + Dual Songle SRD-05VDC + Phoenix Screw Terminals)
  if (comp.type === 'relay_module') {
    const pcbMat = new THREE.MeshStandardMaterial({
      color: 0x0d4f4f,
      roughness: 0.44,
      metalness: 0.18,
    });
    ownedMaterials.push(pcbMat);
    const pcb = new THREE.Mesh(
      new THREE.BoxGeometry(dims.housingW, 0.085, dims.housingD),
      pcbMat
    );
    pcb.position.set(0, 0.08 + 0.0425, 0);

    // Four corner brass mounting standoffs
    const cornerPts: Array<[number, number]> = [
      [-dims.housingW * 0.44, -dims.housingD * 0.42],
      [dims.housingW * 0.44, -dims.housingD * 0.42],
      [-dims.housingW * 0.44, dims.housingD * 0.42],
      [dims.housingW * 0.44, dims.housingD * 0.42],
    ];
    for (const [cx, cz] of cornerPts) {
      const hole = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.095, 12), mats.brassFitting);
      hole.position.set(cx, 0.08 + 0.0475, cz);
      root.add(hole);
    }

    // Left-side 4-pin gold header block (VCC, IN1, IN2, GND)
    const pinBlock = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.07, 0.42), mats.matteRubber);
    pinBlock.position.set(-dims.housingW * 0.42, 0.08 + 0.12, 0);
    root.add(pinBlock);
    for (let i = 0; i < 4; i++) {
      const pin = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.024, 0.024), mats.brassFitting);
      pin.position.set(-dims.housingW * 0.46, 0.08 + 0.12, -0.135 + i * 0.09);
      root.add(pin);
    }

    // Right-side Blue Phoenix screw terminal block with brass clamp screws
    const phoenixMat = new THREE.MeshStandardMaterial({
      color: 0x0284c7,
      roughness: 0.38,
      metalness: 0.12,
    });
    ownedMaterials.push(phoenixMat);
    const termBlock = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.19, dims.housingD * 0.78), phoenixMat);
    termBlock.position.set(dims.housingW * 0.37, 0.08 + 0.18, 0);
    root.add(termBlock);
    for (let i = 0; i < 6; i++) {
      const scr = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.04, 12), mats.hardChrome);
      scr.position.set(dims.housingW * 0.37, 0.08 + 0.28, -dims.housingD * 0.3 + i * (dims.housingD * 0.12));
      root.add(scr);
    }

    // Dual Songle SRD-05VDC blue relay cubes with crisp silkscreen labels
    const songleTex = makeSilkscreenTexture(rig, 256, 128, (ctx, w, h) => {
      ctx.fillStyle = '#0369a1';
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 4;
      ctx.strokeRect(4, 4, w - 8, h - 8);
      ctx.fillStyle = '#f8fafc';
      ctx.font = 'bold 30px monospace';
      ctx.textAlign = 'center';
      ctx.fillText('SONGLE', w / 2, 46);
      ctx.font = 'bold 20px monospace';
      ctx.fillStyle = '#bae6fd';
      ctx.fillText('SRD-05VDC-SL-C', w / 2, 82);
      ctx.fillText('10A 250VAC', w / 2, 110);
    });
    const songleTopMat = new THREE.MeshStandardMaterial({
      color: 0x0284c7,
      ...(songleTex ? { map: songleTex } : {}),
      roughness: 0.32,
      metalness: 0.08,
    });
    ownedMaterials.push(songleTopMat);

    const k1Cube = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.26, 0.32), mats.hydraulicBlue);
    k1Cube.position.set(0.02, 0.08 + 0.215, -0.22);
    const k1Top = new THREE.Mesh(new THREE.PlaneGeometry(0.4, 0.3), songleTopMat);
    k1Top.rotation.x = -Math.PI / 2;
    k1Top.position.set(0.02, 0.08 + 0.347, -0.22);

    const k2Cube = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.26, 0.32), mats.hydraulicBlue);
    k2Cube.position.set(0.02, 0.08 + 0.215, 0.22);
    const k2Top = k1Top.clone();
    k2Top.position.set(0.02, 0.08 + 0.347, 0.22);

    // Dual black PC817 DIP-4 optocoupler ICs
    const opto1 = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.085, 0.13), mats.matteRubber);
    opto1.position.set(-0.27, 0.08 + 0.125, -0.2);
    const opto2 = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.085, 0.13), mats.matteRubber);
    opto2.position.set(-0.27, 0.08 + 0.125, 0.2);

    const k1LedMat = new THREE.MeshStandardMaterial({
      color: 0x334155,
      emissive: 0x000000,
      emissiveIntensity: 0,
      roughness: 0.2,
    });
    const k2LedMat = new THREE.MeshStandardMaterial({
      color: 0x334155,
      emissive: 0x000000,
      emissiveIntensity: 0,
      roughness: 0.2,
    });
    ownedMaterials.push(k1LedMat, k2LedMat);
    const k1Led = new THREE.Mesh(new THREE.SphereGeometry(0.042, 12, 10), k1LedMat);
    k1Led.position.set(-0.18, 0.08 + 0.12, -0.22);
    const k2Led = new THREE.Mesh(new THREE.SphereGeometry(0.042, 12, 10), k2LedMat);
    k2Led.position.set(-0.18, 0.08 + 0.12, 0.22);

    rig.plcOutputLedMats = { K1: k1LedMat, K2: k2LedMat };
    rig.statusLedMat = k1LedMat;
    root.add(pcb, k1Cube, k1Top, k2Cube, k2Top, opto1, opto2, k1Led, k2Led);
    return { explodeLift: 0.6, selectionRadius: Math.max(0.85, dims.railW * 0.56) };
  }

  // Embedded Microcontroller Development Boards & Bare AVR ICs
  if (isMcuBoardType(comp.type)) {
    const spec = MCU_BOARD_SPECS[comp.type];
    const pcbW = dims.housingW;
    const pcbD = dims.housingD;
    const isEspCam = comp.type === 'esp32_cam';
    const isEspBoard =
      comp.type === 'esp32_devkit' ||
      comp.type === 'esp32_s3' ||
      comp.type === 'esp32_c3' ||
      comp.type === 'esp32_c6' ||
      comp.type === 'esp32_s2' ||
      comp.type === 'esp8266_nodemcu' ||
      comp.type === 'esp8266_d1_mini' ||
      comp.type === 'arduino_nano_esp32';
    const isNucleoBoard =
      comp.type === 'stm32_nucleo' ||
      comp.type === 'stm32_nucleo_g431' ||
      comp.type === 'stm32_nucleo_h7';
    const isStm32Pill =
      comp.type === 'stm32_bluepill' ||
      comp.type === 'stm32_blackpill' ||
      comp.type === 'stm32_discovery';
    const isCompactAvr =
      comp.type === 'arduino_nano' ||
      comp.type === 'arduino_pro_mini' ||
      comp.type === 'arduino_micro';
    const isBareDip = comp.type === 'atmega8' || comp.type === 'atmega32';

    // High-resolution procedural top PCB / IC silkscreen & copper trace texture
    const pcbTex = makeSilkscreenTexture(rig, 512, 320, (ctx, w, h) => {
      if (isEspCam) {
        ctx.fillStyle = '#0f172a';
        ctx.fillRect(0, 0, w, h);
        ctx.strokeStyle = '#1e293b';
        ctx.lineWidth = 2.5;
        ctx.strokeRect(10, 10, w - 20, h - 20);
        ctx.fillStyle = '#5eead4';
        ctx.font = 'bold 16px monospace';
        ctx.fillText('ESP32-CAM · AI-THINKER', 28, h - 42);
        ctx.fillStyle = '#94a3b8';
        ctx.font = 'bold 11px monospace';
        ctx.fillText('OV2640 2MP · Wi-Fi + BLE · GPIO4 FLASH', 28, 56);
        const topPins = ['5V', 'GND', 'IO12', 'IO13', 'IO15', 'IO14', 'IO2', 'IO4'];
        const botPins = ['3V3', 'IO16', 'IO0', 'GND', 'RST', 'IO3', 'IO1'];
        topPins.forEach((lbl, idx) => {
          const px = 64 + idx * 54;
          ctx.fillStyle = '#f59e0b';
          ctx.beginPath();
          ctx.arc(px, 20, 6, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#e2e8f0';
          ctx.font = 'bold 10px monospace';
          ctx.textAlign = 'center';
          ctx.fillText(lbl, px, 38);
        });
        botPins.forEach((lbl, idx) => {
          const px = 78 + idx * 58;
          ctx.fillStyle = '#f59e0b';
          ctx.beginPath();
          ctx.arc(px, h - 20, 6, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#e2e8f0';
          ctx.font = 'bold 10px monospace';
          ctx.textAlign = 'center';
          ctx.fillText(lbl, px, h - 32);
        });
      } else if (isEspBoard) {
        ctx.fillStyle = comp.type === 'esp8266_d1_mini' ? '#0f4c81' : comp.type === 'esp32_s3' ? '#18181b' : '#111827';
        ctx.fillRect(0, 0, w, h);
        ctx.strokeStyle = '#1f2937';
        ctx.lineWidth = 3;
        for (let i = 0; i < 8; i++) {
          ctx.beginPath();
          ctx.moveTo(80 + i * 42, 42);
          ctx.lineTo(140 + i * 32, h / 2);
          ctx.stroke();
        }
        ctx.fillStyle = '#e2e8f0';
        ctx.font = 'bold 14px monospace';
        const label =
          comp.type === 'esp32_s3'
            ? 'ESP32-S3 DEVKITC-1'
            : comp.type === 'esp32_c3'
              ? 'ESP32-C3 SUPERMINI'
              : comp.type === 'esp32_c6'
                ? 'ESP32-C6 DEVKIT'
                : comp.type === 'esp32_s2'
                  ? 'ESP32-S2 SAOLA'
                  : comp.type === 'arduino_nano_esp32'
                    ? 'ARDUINO NANO ESP32-S3'
                    : comp.type === 'esp8266_d1_mini'
                      ? 'WEMOS D1 MINI ESP8266'
                      : comp.type === 'esp8266_nodemcu'
                        ? 'NODEMCU ESP8266'
                        : 'ESP32 DEVKIT V1';
        ctx.fillText(label, 26, h - 42);
        ctx.font = 'bold 11px monospace';
        ctx.fillStyle = '#94a3b8';
        ctx.fillText(comp.type === 'esp8266_nodemcu' ? 'RST  FLASH' : 'EN   BOOT', 22, 54);
        const topPins =
          comp.type === 'esp8266_nodemcu'
            ? ['A0', 'RSV', 'RSV', 'SD3', 'SD2', 'SD1', 'CMD', 'SD0', 'CLK', 'GND', '3V3', 'EN', 'RST', 'GND', 'VIN']
            : ['3V3', 'EN', 'VP', 'VN', 'D34', 'D35', 'D32', 'D33', 'D25', 'D26', 'D27', 'D14', 'D12', 'GND', 'D13'];
        const botPins =
          comp.type === 'esp8266_nodemcu'
            ? ['D0', 'D1', 'D2', 'D3', 'D4', '3V3', 'GND', 'D5', 'D6', 'D7', 'D8', 'RX', 'TX', 'GND', '3V3']
            : ['VIN', 'GND', 'D15', 'D2', 'D4', 'RX2', 'TX2', 'D5', 'D18', 'D19', 'D21', 'RX0', 'TX0', 'D22', 'D23'];
        topPins.forEach((lbl, idx) => {
          const px = 42 + idx * 30;
          ctx.fillStyle = '#d97706';
          ctx.beginPath();
          ctx.arc(px, 20, 6, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#cbd5e1';
          ctx.font = 'bold 9px monospace';
          ctx.textAlign = 'center';
          ctx.fillText(lbl, px, 38);
        });
        botPins.forEach((lbl, idx) => {
          const px = 42 + idx * 30;
          ctx.fillStyle = '#d97706';
          ctx.beginPath();
          ctx.arc(px, h - 20, 6, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#cbd5e1';
          ctx.font = 'bold 9px monospace';
          ctx.textAlign = 'center';
          ctx.fillText(lbl, px, h - 32);
        });
      } else if (isNucleoBoard) {
        ctx.fillStyle = '#f8fafc';
        ctx.fillRect(0, 0, w, h);
        ctx.fillStyle = '#0284c7';
        ctx.fillRect(10, 12, 108, 22);
        ctx.fillStyle = '#ffffff';
        ctx.font = 'bold 12px monospace';
        ctx.fillText('ST-LINK/V2-1', 16, 27);
        ctx.strokeStyle = '#94a3b8';
        ctx.setLineDash([8, 6]);
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(126, 6);
        ctx.lineTo(126, h - 6);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = '#0f172a';
        ctx.font = 'bold 16px monospace';
        ctx.fillText(
          comp.type === 'stm32_nucleo_h7'
            ? 'NUCLEO-H743ZI'
            : comp.type === 'stm32_nucleo_g431'
              ? 'NUCLEO-G431RB'
              : 'NUCLEO-F446RE',
          150,
          34
        );
        ctx.font = 'bold 11px monospace';
        ctx.fillStyle = '#1d4ed8';
        ctx.fillText('B1 USER', 138, 72);
        ctx.fillStyle = '#334155';
        ctx.fillText('B2 RESET', 138, h - 54);
        ctx.fillStyle = '#475569';
        ctx.fillText('CN7 MORPHO', 260, 22);
        ctx.fillText('CN10 MORPHO', 260, h - 14);
      } else if (isStm32Pill) {
        ctx.fillStyle =
          comp.type === 'stm32_blackpill'
            ? '#111827'
            : comp.type === 'stm32_discovery'
              ? '#047857'
              : '#0f4c81';
        ctx.fillRect(0, 0, w, h);
        ctx.fillStyle = '#e0f2fe';
        ctx.font = 'bold 16px monospace';
        ctx.fillText(
          comp.type === 'stm32_blackpill'
            ? 'STM32F411CEU6'
            : comp.type === 'stm32_discovery'
              ? 'STM32F407VG DISCOVERY'
              : 'STM32F103C8T6',
          32,
          54
        );
        ctx.font = 'bold 12px monospace';
        ctx.fillStyle = '#facc15';
        ctx.fillText('BOOT0 / BOOT1', 110, 32);
        ctx.fillStyle = '#bae6fd';
        ctx.fillText(
          comp.type === 'stm32_blackpill'
            ? 'BLACK PILL · 100MHz'
            : comp.type === 'stm32_discovery'
              ? 'ARM CORTEX-M4 · 168MHz'
              : 'BLUE PILL · 72MHz',
          32,
          h - 38
        );
      } else if (comp.type === 'rpi_pico') {
        ctx.fillStyle = '#007a3d';
        ctx.fillRect(0, 0, w, h);
        ctx.fillStyle = '#ffffff';
        ctx.font = 'bold 17px monospace';
        ctx.fillText('Raspberry Pi Pico', 150, 56);
        ctx.font = 'bold 12px monospace';
        ctx.fillStyle = '#d1fae5';
        ctx.fillText('BOOTSEL', 84, 48);
        ctx.fillText('RP2040 · 133MHz', 150, h - 44);
        for (let i = 0; i < 20; i++) {
          const px = 30 + i * 23;
          ctx.fillStyle = '#fbbf24';
          ctx.fillRect(px - 4, 4, 8, 14);
          ctx.fillRect(px - 4, h - 18, 8, 14);
        }
      } else if (isCompactAvr) {
        ctx.fillStyle = '#1d4ed8';
        ctx.fillRect(0, 0, w, h);
        ctx.fillStyle = '#ffffff';
        ctx.font = 'bold 18px monospace';
        ctx.fillText(
          comp.type === 'arduino_pro_mini'
            ? 'ARDUINO PRO MINI'
            : comp.type === 'arduino_micro'
              ? 'ARDUINO MICRO'
              : 'ARDUINO NANO V3',
          148,
          56
        );
        ctx.font = 'bold 12px monospace';
        ctx.fillStyle = '#dbeafe';
        ctx.fillText(
          comp.type === 'arduino_micro' ? 'ATmega32U4 · 5V · 16MHz' : 'ATmega328P · 5V · 16MHz',
          148,
          h - 42
        );
        ctx.fillText('RESET', 96, h - 62);
      } else if (isBareDip) {
        ctx.fillStyle = '#18181b';
        ctx.fillRect(0, 0, w, h);
        ctx.strokeStyle = '#3f3f46';
        ctx.lineWidth = 4;
        ctx.strokeRect(12, 12, w - 24, h - 24);
        ctx.fillStyle = '#e4e4e7';
        ctx.font = 'bold 26px monospace';
        ctx.textAlign = 'center';
        ctx.fillText(comp.type === 'atmega32' ? 'ATMEGA32A-PU' : 'ATMEGA8A-PU', w / 2, h / 2 - 6);
        ctx.font = 'bold 15px monospace';
        ctx.fillStyle = '#f59e0b';
        ctx.fillText(
          comp.type === 'atmega32'
            ? 'MICROCHIP AVR · DIP-40 · 32KB · 16MHz'
            : 'MICROCHIP AVR · DIP-28 · 8KB · 16MHz',
          w / 2,
          h / 2 + 28
        );
      } else {
        // Arduino Uno R3 / Mega 2560 Iconic Teal Silkscreen
        ctx.fillStyle = comp.type === 'arduino_mega' ? '#007b83' : '#008184';
        ctx.fillRect(0, 0, w, h);
        ctx.strokeStyle = '#00a3a8';
        ctx.lineWidth = 2.5;
        for (let i = 0; i < 6; i++) {
          ctx.beginPath();
          ctx.moveTo(150 + i * 38, 42);
          ctx.lineTo(190 + i * 30, 118);
          ctx.stroke();
        }
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(128, 60, 92, 32);
        ctx.fillStyle = '#008184';
        ctx.font = 'bold 20px monospace';
        ctx.textAlign = 'center';
        ctx.fillText(
          comp.type === 'arduino_mega'
            ? 'MEGA'
            : comp.type === 'arduino_uno_r4'
              ? 'UNO R4'
              : comp.type === 'arduino_leonardo'
                ? 'LEO'
                : comp.type === 'arduino_due'
                  ? 'DUE'
                  : 'UNO',
          174,
          83
        );
        ctx.fillStyle = '#ffffff';
        ctx.textAlign = 'left';
        ctx.font = 'bold 13px monospace';
        ctx.fillText(
          comp.type === 'arduino_mega'
            ? 'ARDUINO 2560'
            : comp.type === 'arduino_uno_r4'
              ? 'RA4M1 32-BIT'
              : comp.type === 'arduino_leonardo'
                ? 'LEONARDO 32U4'
                : comp.type === 'arduino_due'
                  ? 'DUE SAM3X8E'
                  : 'ARDUINO R3',
          230,
          80
        );
        ctx.font = 'bold 11px monospace';
        ctx.fillStyle = '#e0f2fe';
        ctx.fillText('DIGITAL (PWM~)', 195, 42);
        ctx.fillText('POWER', 175, h - 32);
        ctx.fillText('ANALOG IN', 325, h - 32);
        ctx.fillText('RESET', 82, 46);
      }
      if (!isBareDip) {
        // Corner gold mounting pads
        for (const [mx, my] of [
          [20, 20],
          [w - 22, 20],
          [20, h - 20],
          [w - 22, h - 20],
        ]) {
          ctx.fillStyle = '#f59e0b';
          ctx.beginPath();
          ctx.arc(mx, my, 8, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#0f172a';
          ctx.beginPath();
          ctx.arc(mx, my, 4.5, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    });

    const pcbHex =
      isEspCam || isEspBoard || comp.type === 'stm32_blackpill'
        ? 0x111827
        : isNucleoBoard
          ? 0xf8fafc
          : comp.type === 'stm32_bluepill' || comp.type === 'esp8266_d1_mini'
            ? 0x0f4c81
            : comp.type === 'stm32_discovery'
              ? 0x047857
              : comp.type === 'rpi_pico'
                ? 0x007a3d
                : isCompactAvr
                  ? 0x1d4ed8
                  : isBareDip
                    ? 0x18181b
                    : 0x008184;
    const pcbMat = new THREE.MeshStandardMaterial({
      color: pcbHex,
      ...(pcbTex ? { map: pcbTex } : {}),
      roughness: isNucleoBoard ? 0.34 : 0.42,
      metalness: 0.14,
    });
    ownedMaterials.push(pcbMat);

    const pcb = new THREE.Mesh(
      new THREE.BoxGeometry(pcbW, isBareDip ? 0.14 : 0.072, pcbD),
      pcbMat
    );
    pcb.position.set(0, 0.08 + (isBareDip ? 0.07 : 0.036), 0);
    root.add(pcb);

    if (isEspCam) {
      // ESP32-CAM AI-Thinker: Dual 8-pin headers + MicroSD metal cage + OV2640 Camera Lens + GPIO4 Flash LED + ESP32-S RF Shield
      const hLen = pcbW * 0.74;
      for (const hz of [-pcbD * 0.4, pcbD * 0.4]) {
        const strip = new THREE.Mesh(new THREE.BoxGeometry(hLen, 0.055, 0.09), mats.matteRubber);
        strip.position.set(0.02, 0.08 + 0.095, hz);
        root.add(strip);
        for (let i = 0; i < 8; i++) {
          const px = 0.02 - hLen * 0.45 + i * ((hLen * 0.9) / 7);
          const pin = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.085, 0.022), mats.brassFitting);
          pin.position.set(px, 0.08 + 0.14, hz);
          root.add(pin);
        }
      }
      // Left Brushed Metal MicroSD Card Cage
      const sdCage = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.08, 0.46), mats.hardChrome);
      sdCage.position.set(-pcbW * 0.32, 0.08 + 0.115, 0);
      // Centered OV2640 Camera Sensor Module & Multi-Stage Optical Glass Lens Barrel
      const camBase = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.12, 0.42), mats.matteRubber);
      camBase.position.set(-0.02, 0.08 + 0.135, 0);
      const lensBarrel = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.17, 0.18, 24), mats.matteRubber);
      lensBarrel.position.set(-0.02, 0.08 + 0.24, 0);
      const lensRing = new THREE.Mesh(new THREE.CylinderGeometry(0.135, 0.135, 0.03, 24), mats.anodizedAluminum);
      lensRing.position.set(-0.02, 0.08 + 0.33, 0);
      const glassMat = new THREE.MeshStandardMaterial({
        color: 0x0c4a6e,
        emissive: 0x0284c7,
        emissiveIntensity: 0.35,
        roughness: 0.08,
        metalness: 0.85,
      });
      ownedMaterials.push(glassMat);
      const lensGlass = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.02, 24), glassMat);
      lensGlass.position.set(-0.02, 0.08 + 0.34, 0);
      // High-Intensity GPIO4 Flash LED Dome
      const flashMat = new THREE.MeshStandardMaterial({
        color: 0xfef08a,
        emissive: 0xfacc15,
        emissiveIntensity: 0.65,
        roughness: 0.2,
      });
      ownedMaterials.push(flashMat);
      const flashHousing = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.04, 0.14), mats.anodizedAluminum);
      flashHousing.position.set(-0.28, 0.08 + 0.095, -0.22);
      const flashDome = new THREE.Mesh(new THREE.SphereGeometry(0.055, 14, 12), flashMat);
      flashDome.position.set(-0.28, 0.08 + 0.125, -0.22);
      // Right ESP32-S RF Shield Can + Meander Trace Antenna
      const rfTex = makeSilkscreenTexture(rig, 256, 256, (ctx, w, h) => {
        ctx.fillStyle = '#cbd5e1';
        ctx.fillRect(0, 0, w, h);
        ctx.strokeStyle = '#64748b';
        ctx.lineWidth = 6;
        ctx.strokeRect(10, 10, w - 20, h - 20);
        ctx.fillStyle = '#0f172a';
        ctx.font = 'bold 28px monospace';
        ctx.textAlign = 'center';
        ctx.fillText('ESP32-S', w / 2, 96);
        ctx.font = 'bold 20px monospace';
        ctx.fillStyle = '#0f766e';
        ctx.fillText('OV2640 CAM', w / 2, 142);
        ctx.fillStyle = '#334155';
        ctx.fillText('Wi-Fi + BLE', w / 2, 182);
      });
      const shieldMat = new THREE.MeshStandardMaterial({
        color: 0xd1d5db,
        ...(rfTex ? { map: rfTex } : {}),
        roughness: 0.26,
        metalness: 0.82,
      });
      ownedMaterials.push(shieldMat);
      const shield = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.11, 0.46), shieldMat);
      shield.position.set(pcbW * 0.28, 0.08 + 0.13, 0);
      root.add(sdCage, camBase, lensBarrel, lensRing, lensGlass, flashHousing, flashDome, shield);
    } else if (isEspBoard) {
      // Dual 15-pin male black insulator strips + gold pins
      const hLen = pcbW * 0.78;
      for (const hz of [-pcbD * 0.4, pcbD * 0.4]) {
        const strip = new THREE.Mesh(new THREE.BoxGeometry(hLen, 0.055, 0.09), mats.matteRubber);
        strip.position.set(0.05, 0.08 + 0.095, hz);
        root.add(strip);
        for (let i = 0; i < 15; i++) {
          const px = 0.05 - hLen * 0.46 + i * ((hLen * 0.92) / 14);
          const pin = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.085, 0.02), mats.brassFitting);
          pin.position.set(px, 0.08 + 0.14, hz);
          root.add(pin);
        }
      }

      // USB Port(s): Dual USB-C on ESP32-S3, Micro-USB on ESP32 / ESP8266
      if (comp.type === 'esp32_s3') {
        for (const uz of [-0.22, 0.22]) {
          const usbc = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.075, 0.2), mats.hardChrome);
          usbc.position.set(-pcbW * 0.45, 0.08 + 0.11, uz);
          const cav = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.04, 0.13), mats.matteRubber);
          cav.position.set(-pcbW * 0.54, 0.08 + 0.11, uz);
          root.add(usbc, cav);
        }
      } else {
        const usb = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.08, 0.24), mats.hardChrome);
        usb.position.set(-pcbW * 0.45, 0.08 + 0.11, 0);
        const usbCavity = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.045, 0.17), mats.matteRubber);
        usbCavity.position.set(-pcbW * 0.54, 0.08 + 0.11, 0);
        root.add(usb, usbCavity);
      }
      // CP2102 QFN-28 IC + AMS1117-3.3 Regulator with copper tab
      const cp2102 = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.04, 0.16), mats.matteRubber);
      cp2102.position.set(-pcbW * 0.25, 0.08 + 0.092, 0);
      const reg = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.048, 0.17), mats.matteRubber);
      reg.position.set(-pcbW * 0.24, 0.08 + 0.095, -0.22);
      const regTab = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.02, 0.06), mats.hardChrome);
      regTab.position.set(-pcbW * 0.24, 0.08 + 0.082, -0.31);

      // EN/RST & BOOT/FLASH Tactile Switches
      for (const tz of [-0.22, 0.22]) {
        const swBase = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.04, 0.09), mats.hardChrome);
        swBase.position.set(-pcbW * 0.37, 0.08 + 0.09, tz);
        const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.036, 12), mats.matteRubber);
        cap.position.set(-pcbW * 0.37, 0.08 + 0.12, tz);
        root.add(swBase, cap);
      }

      // Dark Daughterboard + Brushed Tin RF Shield Can
      const subPcb = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.032, 0.64), mats.matteRubber);
      subPcb.position.set(0.24, 0.08 + 0.086, 0);
      const rfTitle =
        comp.type === 'esp32_s3' || comp.type === 'arduino_nano_esp32'
          ? 'ESP32-S3-WROOM'
          : comp.type === 'esp32_c3'
            ? 'ESP32-C3-MINI'
            : comp.type === 'esp32_c6'
              ? 'ESP32-C6-WROOM'
              : comp.type === 'esp32_s2'
                ? 'ESP32-S2-SOLO'
                : comp.type === 'esp8266_nodemcu' || comp.type === 'esp8266_d1_mini'
                  ? 'ESP-12E MOD'
                  : 'ESP-WROOM-32';
      const rfTex = makeSilkscreenTexture(rig, 256, 256, (ctx, w, h) => {
        ctx.fillStyle = '#cbd5e1';
        ctx.fillRect(0, 0, w, h);
        ctx.strokeStyle = '#64748b';
        ctx.lineWidth = 6;
        ctx.strokeRect(10, 10, w - 20, h - 20);
        ctx.fillStyle = '#0f172a';
        ctx.font = 'bold 24px monospace';
        ctx.textAlign = 'center';
        ctx.fillText(rfTitle, w / 2, 92);
        ctx.font = 'bold 18px monospace';
        ctx.fillStyle = '#334155';
        ctx.fillText(
          comp.type === 'esp8266_nodemcu' || comp.type === 'esp8266_d1_mini'
            ? '802.11 b/g/n'
            : 'Wi-Fi + BLE 5.0',
          w / 2,
          138
        );
        ctx.fillText('FCC ID: 2AC7Z', w / 2, 178);
      });
      const shieldMat = new THREE.MeshStandardMaterial({
        color: 0xd1d5db,
        ...(rfTex ? { map: rfTex } : {}),
        roughness: 0.26,
        metalness: 0.82,
      });
      ownedMaterials.push(shieldMat);
      const shield = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.11, 0.56), shieldMat);
      shield.position.set(0.11, 0.08 + 0.145, 0);

      // Gold PCB Meander Wi-Fi Trace Antenna
      const antBars = [
        [0.45, 0, 0.035, 0.44],
        [0.52, -0.2, 0.15, 0.035],
        [0.59, -0.08, 0.035, 0.24],
        [0.52, 0.04, 0.14, 0.035],
        [0.59, 0.16, 0.035, 0.24],
      ];
      for (const [ax, az, aw, ad] of antBars) {
        const bar = new THREE.Mesh(new THREE.BoxGeometry(aw, 0.015, ad), mats.brassFitting);
        bar.position.set(ax, 0.08 + 0.105, az);
        root.add(bar);
      }
      root.add(cp2102, reg, regTab, subPcb, shield);
    } else if (isNucleoBoard) {
      // ST-LINK V2-1 Mini-USB + Programmer IC + CN2 Jumpers
      const usb = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.11, 0.24), mats.hardChrome);
      usb.position.set(-pcbW * 0.45, 0.08 + 0.125, 0);
      const stChip = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.048, 0.18), mats.matteRubber);
      stChip.position.set(-pcbW * 0.33, 0.08 + 0.096, 0.02);
      for (const jz of [-0.26, -0.21]) {
        const jmp = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.09, 0.04), mats.matteRubber);
        jmp.position.set(-pcbW * 0.34, 0.08 + 0.115, jz);
        root.add(jmp);
      }

      const morphoLen = pcbW * 0.62;
      for (const hz of [-pcbD * 0.42, pcbD * 0.42]) {
        const mStrip = new THREE.Mesh(new THREE.BoxGeometry(morphoLen, 0.055, 0.11), mats.matteRubber);
        mStrip.position.set(0.14, 0.08 + 0.095, hz);
        root.add(mStrip);
        for (let i = 0; i < 12; i++) {
          const px = 0.14 - morphoLen * 0.45 + i * ((morphoLen * 0.9) / 11);
          for (const rowOff of [-0.025, 0.025]) {
            const pin = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.085, 0.018), mats.brassFitting);
            pin.position.set(px, 0.08 + 0.14, hz + rowOff);
            root.add(pin);
          }
        }
      }
      for (const hz of [-pcbD * 0.29, pcbD * 0.29]) {
        const aStrip = new THREE.Mesh(new THREE.BoxGeometry(morphoLen * 0.78, 0.11, 0.08), mats.matteRubber);
        aStrip.position.set(0.15, 0.08 + 0.125, hz);
        root.add(aStrip);
      }

      const armTex = makeSilkscreenTexture(rig, 192, 192, (ctx, w, h) => {
        ctx.fillStyle = '#0f172a';
        ctx.fillRect(0, 0, w, h);
        ctx.fillStyle = '#e2e8f0';
        ctx.font = 'bold 26px monospace';
        ctx.textAlign = 'center';
        ctx.fillText('STM32', w / 2, 72);
        ctx.font = 'bold 20px monospace';
        ctx.fillStyle = '#94a3b8';
        ctx.fillText('F446RET6', w / 2, 108);
        ctx.fillText('ARM M4', w / 2, 142);
      });
      const lqfpMat = new THREE.MeshStandardMaterial({
        color: 0x0f172a,
        ...(armTex ? { map: armTex } : {}),
        roughness: 0.38,
        metalness: 0.12,
      });
      ownedMaterials.push(lqfpMat);
      const lqfpGroup = new THREE.Group();
      lqfpGroup.position.set(0.14, 0.08 + 0.105, 0);
      lqfpGroup.rotation.y = Math.PI / 4;
      const lqfpBody = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.06, 0.4), lqfpMat);
      lqfpGroup.add(lqfpBody);
      for (let i = 0; i < 10; i++) {
        const off = -0.16 + i * (0.32 / 9);
        const leadNS = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.022, 0.48), mats.hardChrome);
        leadNS.position.set(off, -0.02, 0);
        const leadEW = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.022, 0.016), mats.hardChrome);
        leadEW.position.set(0, -0.02, off);
        lqfpGroup.add(leadNS, leadEW);
      }

      const xtal = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.052, 0.075), mats.hardChrome);
      xtal.position.set(-0.14, 0.08 + 0.098, 0.16);
      const rtcXtal = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.11, 10), mats.hardChrome);
      rtcXtal.rotation.z = Math.PI / 2;
      rtcXtal.position.set(-0.14, 0.08 + 0.092, -0.14);

      const b1Base = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.04, 0.14), mats.hardChrome);
      b1Base.position.set(-0.17, 0.08 + 0.09, -0.24);
      const b1Cap = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.052, 0.065, 16), mats.hydraulicBlue);
      b1Cap.position.set(-0.17, 0.08 + 0.135, -0.24);
      const b2Base = b1Base.clone();
      b2Base.position.z = 0.24;
      const b2Cap = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.052, 0.065, 16), mats.matteRubber);
      b2Cap.position.set(-0.17, 0.08 + 0.135, 0.24);

      root.add(usb, stChip, lqfpGroup, xtal, rtcXtal, b1Base, b1Cap, b2Base, b2Cap);
    } else if (isStm32Pill) {
      const hLen = pcbW * 0.8;
      for (const hz of [-pcbD * 0.41, pcbD * 0.41]) {
        const strip = new THREE.Mesh(new THREE.BoxGeometry(hLen, 0.055, 0.085), mats.matteRubber);
        strip.position.set(0.04, 0.08 + 0.095, hz);
        root.add(strip);
        for (let i = 0; i < 16; i++) {
          const px = 0.04 - hLen * 0.47 + i * ((hLen * 0.94) / 15);
          const pin = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.085, 0.018), mats.brassFitting);
          pin.position.set(px, 0.08 + 0.14, hz);
          root.add(pin);
        }
      }
      const usb = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.08, 0.24), mats.hardChrome);
      usb.position.set(-pcbW * 0.45, 0.08 + 0.11, 0);
      for (const jz of [-0.22, 0.22]) {
        const boot = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.09, 0.08), mats.safetyAmber);
        boot.position.set(-0.24, 0.08 + 0.115, jz);
        root.add(boot);
      }
      const qfpGroup = new THREE.Group();
      qfpGroup.position.set(0.12, 0.08 + 0.102, 0);
      qfpGroup.rotation.y = Math.PI / 4;
      const qfpBody = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.055, 0.34), mats.matteRubber);
      qfpGroup.add(qfpBody);
      for (let i = 0; i < 8; i++) {
        const off = -0.13 + i * (0.26 / 7);
        const leadNS = new THREE.Mesh(new THREE.BoxGeometry(0.015, 0.02, 0.41), mats.hardChrome);
        leadNS.position.set(off, -0.018, 0);
        const leadEW = new THREE.Mesh(new THREE.BoxGeometry(0.41, 0.02, 0.015), mats.hardChrome);
        leadEW.position.set(0, -0.018, off);
        qfpGroup.add(leadNS, leadEW);
      }
      const xtal = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.048, 0.07), mats.hardChrome);
      xtal.position.set(-0.2, 0.08 + 0.095, 0);
      root.add(usb, qfpGroup, xtal);
    } else if (comp.type === 'rpi_pico') {
      // Gold castellated pads + Micro-USB + White BOOTSEL + RP2040 QFN-56 + Flash + SWD
      for (let i = 0; i < 16; i++) {
        const px = -pcbW * 0.42 + i * ((pcbW * 0.84) / 15);
        for (const hz of [-pcbD * 0.46, pcbD * 0.46]) {
          const pad = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.076, 0.06), mats.brassFitting);
          pad.position.set(px, 0.08 + 0.038, hz);
          root.add(pad);
        }
      }
      const usb = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.08, 0.24), mats.hardChrome);
      usb.position.set(-pcbW * 0.45, 0.08 + 0.11, 0);
      const bootselBase = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.045, 0.12), mats.hardChrome);
      bootselBase.position.set(-pcbW * 0.24, 0.08 + 0.092, -0.18);
      const bootselCap = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.042, 0.05, 14), mats.anodizedAluminum);
      bootselCap.position.set(-pcbW * 0.24, 0.08 + 0.125, -0.18);
      const flash = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.04, 0.12), mats.matteRubber);
      flash.position.set(-pcbW * 0.24, 0.08 + 0.09, 0.18);
      const rp2040 = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.048, 0.32), mats.matteRubber);
      rp2040.position.set(0.08, 0.08 + 0.095, 0);
      for (let i = 0; i < 3; i++) {
        const swdPin = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.08, 0.022), mats.brassFitting);
        swdPin.position.set(pcbW * 0.43, 0.08 + 0.112, -0.08 + i * 0.08);
        root.add(swdPin);
      }
      root.add(usb, bootselBase, bootselCap, flash, rp2040);
    } else if (isCompactAvr) {
      const hLen = pcbW * 0.8;
      for (const hz of [-pcbD * 0.41, pcbD * 0.41]) {
        const strip = new THREE.Mesh(new THREE.BoxGeometry(hLen, 0.055, 0.085), mats.matteRubber);
        strip.position.set(0.04, 0.08 + 0.095, hz);
        root.add(strip);
        for (let i = 0; i < 15; i++) {
          const px = 0.04 - hLen * 0.46 + i * ((hLen * 0.92) / 14);
          const pin = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.085, 0.02), mats.brassFitting);
          pin.position.set(px, 0.08 + 0.14, hz);
          root.add(pin);
        }
      }
      const usb = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.1, 0.26), mats.hardChrome);
      usb.position.set(-pcbW * 0.44, 0.08 + 0.12, 0);
      const resetBase = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.045, 0.12), mats.hardChrome);
      resetBase.position.set(-0.2, 0.08 + 0.092, 0);
      const resetCap = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.05, 14), mats.anodizedAluminum);
      resetCap.position.set(-0.2, 0.08 + 0.128, 0);
      const tqfpGroup = new THREE.Group();
      tqfpGroup.position.set(0.14, 0.08 + 0.1, 0);
      tqfpGroup.rotation.y = Math.PI / 4;
      const tqfpBody = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.052, 0.3), mats.matteRubber);
      tqfpGroup.add(tqfpBody);
      for (let i = 0; i < 7; i++) {
        const off = -0.11 + i * (0.22 / 6);
        const leadNS = new THREE.Mesh(new THREE.BoxGeometry(0.015, 0.02, 0.37), mats.hardChrome);
        leadNS.position.set(off, -0.016, 0);
        const leadEW = new THREE.Mesh(new THREE.BoxGeometry(0.37, 0.02, 0.015), mats.hardChrome);
        leadEW.position.set(0, -0.016, off);
        tqfpGroup.add(leadNS, leadEW);
      }
      for (let r = 0; r < 2; r++) {
        for (let c = 0; c < 3; c++) {
          const icspPin = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.075, 0.022), mats.brassFitting);
          icspPin.position.set(pcbW * 0.41 + r * 0.055, 0.08 + 0.112, -0.055 + c * 0.055);
          root.add(icspPin);
        }
      }
      root.add(usb, resetBase, resetCap, tqfpGroup);
    } else if (isBareDip) {
      // Bare DIP-28 (ATmega8) or DIP-40 (ATmega32) IC Package with Silver Lead Array
      const pinPairs = comp.type === 'atmega32' ? 20 : 14;
      for (let i = 0; i < pinPairs; i++) {
        const lx = -pcbW * 0.43 + i * ((pcbW * 0.86) / (pinPairs - 1));
        for (const pz of [-pcbD * 0.54, pcbD * 0.54]) {
          const leg = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.11, 0.065), mats.hardChrome);
          leg.position.set(lx, 0.08 + 0.055, pz);
          root.add(leg);
        }
      }
      const notch = new THREE.Mesh(
        new THREE.CylinderGeometry(0.11, 0.11, 0.04, 16),
        mats.dinRailBody
      );
      notch.position.set(-pcbW * 0.49, 0.08 + 0.132, 0);
      root.add(notch);
    } else {
      // Arduino Uno R3 / Arduino Mega 2560
      const topH1 = new THREE.Mesh(new THREE.BoxGeometry(pcbW * 0.34, 0.125, 0.095), mats.matteRubber);
      topH1.position.set(-0.08, 0.08 + 0.132, -pcbD * 0.4);
      const topH2 = new THREE.Mesh(new THREE.BoxGeometry(pcbW * 0.3, 0.125, 0.095), mats.matteRubber);
      topH2.position.set(0.46, 0.08 + 0.132, -pcbD * 0.4);
      const botH1 = new THREE.Mesh(new THREE.BoxGeometry(pcbW * 0.32, 0.125, 0.095), mats.matteRubber);
      botH1.position.set(-0.02, 0.08 + 0.132, pcbD * 0.4);
      const botH2 = new THREE.Mesh(new THREE.BoxGeometry(pcbW * 0.28, 0.125, 0.095), mats.matteRubber);
      botH2.position.set(0.48, 0.08 + 0.132, pcbD * 0.4);
      root.add(topH1, topH2, botH1, botH2);

      const usb = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.17, 0.34), mats.hardChrome);
      usb.position.set(-pcbW * 0.42, 0.08 + 0.155, -pcbD * 0.22);
      const usbPort = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.11, 0.24), mats.matteRubber);
      usbPort.position.set(-pcbW * 0.56, 0.08 + 0.155, -pcbD * 0.22);

      const barrel = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.16, 0.24), mats.matteRubber);
      barrel.position.set(-pcbW * 0.41, 0.08 + 0.15, pcbD * 0.26);
      const barrelPin = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.08, 10), mats.brassFitting);
      barrelPin.rotation.z = Math.PI / 2;
      barrelPin.position.set(-pcbW * 0.54, 0.08 + 0.15, pcbD * 0.26);

      for (const cz of [0.16, 0.34]) {
        const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.068, 0.16, 16), mats.hardChrome);
        cap.position.set(-pcbW * 0.24, 0.08 + 0.15, cz);
        const capTop = new THREE.Mesh(new THREE.CylinderGeometry(0.066, 0.066, 0.012, 16), mats.matteRubber);
        capTop.position.set(-pcbW * 0.24, 0.08 + 0.232, cz);
        root.add(cap, capTop);
      }
      const reg = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.055, 0.16), mats.matteRubber);
      reg.position.set(-pcbW * 0.35, 0.08 + 0.1, 0.05);
      const u2 = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.042, 0.14), mats.matteRubber);
      u2.position.set(-pcbW * 0.2, 0.08 + 0.092, -0.2);

      if (comp.type !== 'mcu_arduino') {
        const megaQfp = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.06, 0.42), mats.matteRubber);
        megaQfp.position.set(0.14, 0.08 + 0.102, 0.02);
        for (let i = 0; i < 12; i++) {
          const off = -0.17 + i * (0.34 / 11);
          const leadNS = new THREE.Mesh(new THREE.BoxGeometry(0.015, 0.02, 0.5), mats.hardChrome);
          leadNS.position.set(0.14 + off, 0.08 + 0.086, 0.02);
          const leadEW = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.02, 0.015), mats.hardChrome);
          leadEW.position.set(0.14, 0.08 + 0.086, 0.02 + off);
          root.add(leadNS, leadEW);
        }
        const expHeader = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.125, pcbD * 0.7), mats.matteRubber);
        expHeader.position.set(pcbW * 0.42, 0.08 + 0.132, 0);
        root.add(megaQfp, expHeader);
      } else {
        const socket = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.045, 0.3), mats.matteRubber);
        socket.position.set(0.16, 0.08 + 0.092, 0.06);
        const dipTex = makeSilkscreenTexture(rig, 256, 96, (ctx, w, h) => {
          ctx.fillStyle = '#18181b';
          ctx.fillRect(0, 0, w, h);
          ctx.fillStyle = '#e4e4e7';
          ctx.font = 'bold 23px monospace';
          ctx.textAlign = 'center';
          ctx.fillText('ATMEGA328P-PU', w / 2, 46);
          ctx.font = '16px monospace';
          ctx.fillStyle = '#a1a1aa';
          ctx.fillText('AVR 16MHz · 32KB', w / 2, 74);
        });
        const dipMat = new THREE.MeshStandardMaterial({
          color: 0x18181b,
          ...(dipTex ? { map: dipTex } : {}),
          roughness: 0.42,
          metalness: 0.1,
        });
        ownedMaterials.push(dipMat);
        const dip = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.085, 0.25), dipMat);
        dip.position.set(0.16, 0.08 + 0.145, 0.06);
        for (let i = 0; i < 14; i++) {
          const lx = 0.16 - 0.34 + i * (0.68 / 13);
          const legN = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.075, 0.04), mats.hardChrome);
          legN.position.set(lx, 0.08 + 0.115, -0.085);
          const legS = legN.clone();
          legS.position.z = 0.205;
          root.add(legN, legS);
        }
        root.add(socket, dip);
      }

      const xtal = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.048, 0.18, 12), mats.hardChrome);
      xtal.rotation.z = Math.PI / 2;
      xtal.position.set(-0.08, 0.08 + 0.105, -0.12);
      const resetBase = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.04, 0.11), mats.hardChrome);
      resetBase.position.set(-pcbW * 0.25, 0.08 + 0.09, -pcbD * 0.36);
      const resetCap = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, 0.048, 12), mats.brassFitting);
      resetCap.position.set(-pcbW * 0.25, 0.08 + 0.125, -pcbD * 0.36);
      for (let r = 0; r < 2; r++) {
        for (let c = 0; c < 3; c++) {
          const icspPin = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.075, 0.022), mats.brassFitting);
          icspPin.position.set(pcbW * 0.36 + r * 0.055, 0.08 + 0.112, -0.05 + c * 0.055);
          root.add(icspPin);
        }
      }
      root.add(usb, usbPort, barrel, barrelPin, reg, u2, xtal, resetBase, resetCap);
    }

    // Power LED + Individual per-pin GPIO input/output LEDs
    const pwrLedMat = new THREE.MeshStandardMaterial({
      color: 0x10b981,
      emissive: 0x059669,
      emissiveIntensity: 0.9,
      roughness: 0.2,
    });
    ownedMaterials.push(pwrLedMat);
    rig.statusLedMat = pwrLedMat;
    const pwrLed = new THREE.Mesh(new THREE.SphereGeometry(0.034, 10, 8), pwrLedMat);
    pwrLed.position.set(pcbW * 0.36, 0.08 + 0.092, -0.14);
    root.add(pwrLed);

    const inMats: Record<string, THREE.MeshStandardMaterial> = {};
    const outMats: Record<string, THREE.MeshStandardMaterial> = {};
    spec.inputPins.forEach((pin, idx) => {
      const m = new THREE.MeshStandardMaterial({
        color: 0x334155,
        emissive: 0x000000,
        emissiveIntensity: 0,
        roughness: 0.25,
      });
      ownedMaterials.push(m);
      inMats[pin] = m;
      const led = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.03, 0.048), m);
      const px = (-0.28 + idx * (0.58 / 3)) * pcbW;
      led.position.set(px, 0.08 + 0.09, -pcbD * 0.22);
      root.add(led);
    });
    spec.outputPins.forEach((pin, idx) => {
      const m = new THREE.MeshStandardMaterial({
        color: 0x334155,
        emissive: 0x000000,
        emissiveIntensity: 0,
        roughness: 0.25,
      });
      ownedMaterials.push(m);
      outMats[pin] = m;
      const isBoardLed = pin === spec.ledPin;
      const led = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.034, 0.048), m);
      if (isBoardLed) {
        led.position.set(pcbW * 0.36, 0.08 + 0.092, 0.14);
      } else {
        const px = (-0.28 + idx * (0.58 / 3)) * pcbW;
        led.position.set(px, 0.08 + 0.09, pcbD * 0.22);
      }
      root.add(led);
    });

    rig.plcInputLedMats = inMats;
    rig.plcOutputLedMats = outMats;
    return { explodeLift: 0.65, selectionRadius: Math.max(1.05, dims.railW * 0.56) };
  }

  // Clear-Housing Ice-Cube Relay (DIN socket, wound copper bobbin, pivoting armature, polycarbonate cover)
  if (comp.type === 'relay') {
    const socket = new THREE.Mesh(
      new THREE.BoxGeometry(dims.housingW, 0.17, dims.housingD),
      mats.dinRailBody
    );
    socket.position.set(0, 0.08 + 0.085, 0);

    // Brass screw clamp terminals along socket shoulders
    for (const tz of [-0.26, 0.26]) {
      const clampL = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.038, 0.04, 12), mats.brassFitting);
      clampL.position.set(-dims.housingW * 0.38, 0.08 + 0.18, tz);
      const clampR = clampL.clone();
      clampR.position.x = dims.housingW * 0.38;
      root.add(clampL, clampR);
    }

    // Wound copper coil bobbin + iron core
    const copperMat = new THREE.MeshStandardMaterial({
      color: 0xb45309,
      roughness: 0.32,
      metalness: 0.85,
    });
    ownedMaterials.push(copperMat);
    const coil = new THREE.Mesh(new THREE.CylinderGeometry(0.125, 0.125, 0.26, 18), copperMat);
    coil.position.set(-0.08, 0.08 + 0.31, 0);
    const bobbinTop = new THREE.Mesh(new THREE.CylinderGeometry(0.145, 0.145, 0.025, 18), mats.matteRubber);
    bobbinTop.position.set(-0.08, 0.08 + 0.44, 0);
    const bobbinBot = bobbinTop.clone();
    bobbinBot.position.y = 0.08 + 0.18;
    const ironYoke = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.28, 0.16), mats.castIron);
    ironYoke.position.set(0.09, 0.08 + 0.31, 0);

    // Pivoting silver armature blade attached to rig.lever
    const armaturePivot = new THREE.Group();
    armaturePivot.position.set(0.12, 0.08 + 0.2, 0);
    const armBlade = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.23, 0.14), mats.hardChrome);
    armBlade.position.set(0.03, 0.115, 0);
    const contactBtn = new THREE.Mesh(new THREE.SphereGeometry(0.028, 10, 8), mats.brassFitting);
    contactBtn.position.set(0.055, 0.21, 0);
    armaturePivot.add(armBlade, contactBtn);
    rig.lever = armaturePivot;

    const clearCase = new THREE.Mesh(
      new THREE.BoxGeometry(dims.housingW * 0.88, dims.housingH * 0.72, dims.housingD * 0.86),
      mats.polycarbonateGlass
    );
    clearCase.position.set(0, 0.08 + 0.17 + (dims.housingH * 0.72) / 2, 0);
    clearCase.renderOrder = 2;

    const ledMat = new THREE.MeshStandardMaterial({
      color: 0x475569,
      emissive: 0x000000,
      emissiveIntensity: 0,
      roughness: 0.2,
    });
    ownedMaterials.push(ledMat);
    rig.statusLedMat = ledMat;
    const led = new THREE.Mesh(new THREE.SphereGeometry(0.048, 12, 10), ledMat);
    led.position.set(0.18, 0.08 + dims.housingH * 0.78, dims.housingD * 0.34);
    root.add(socket, coil, bobbinTop, bobbinBot, ironYoke, armaturePivot, clearCase, led);
    return { explodeLift: 0.6, selectionRadius: Math.max(0.55, dims.railW * 0.68) };
  }

  // Red Mushroom E-Stop Safety Box
  if (comp.type === 'estop_nc') {
    const box = new THREE.Mesh(
      new THREE.BoxGeometry(dims.housingW, dims.housingH * 0.75, dims.housingD),
      mats.safetyAmber
    );
    box.position.set(0, 0.08 + (dims.housingH * 0.75) / 2, 0);
    const collar = new THREE.Mesh(
      new THREE.CylinderGeometry(0.18, 0.2, 0.06, 20),
      mats.darkSteel
    );
    collar.position.set(0, 0.08 + dims.housingH * 0.75 + 0.03, 0);

    const capGroup = new THREE.Group();
    capGroup.position.set(0, 0.08 + dims.housingH * 0.75 + 0.14, 0);
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.12, 14), mats.hardChrome);
    stem.position.set(0, -0.05, 0);
    const mushroom = new THREE.Mesh(
      new THREE.SphereGeometry(0.22, 22, 14, 0, Math.PI * 2, 0, Math.PI * 0.58),
      mats.terminalRed
    );
    mushroom.position.set(0, 0.02, 0);
    capGroup.add(stem, mushroom);
    rig.estopCap = capGroup;
    root.add(box, collar, capGroup);
    return { explodeLift: 0.6, selectionRadius: Math.max(0.55, dims.railW * 0.68) };
  }

  // Magnetic Reed / Limit Switch Sensor Block
  if (comp.type === 'limit_switch_no' || comp.type === 'limit_switch_nc') {
    const sensorBody = new THREE.Mesh(
      new THREE.BoxGeometry(dims.housingW * 0.78, dims.housingH * 0.62, dims.housingD * 0.66),
      mats.darkSteel
    );
    sensorBody.position.set(0, 0.08 + (dims.housingH * 0.62) / 2, 0);
    const sensingFace = new THREE.Mesh(
      new THREE.CylinderGeometry(0.1, 0.1, 0.06, 16),
      mats.hydraulicBlue
    );
    sensingFace.rotation.x = Math.PI / 2;
    sensingFace.position.set(0, 0.08 + dims.housingH * 0.34, dims.housingD * 0.36);

    const ledMat = new THREE.MeshStandardMaterial({
      color: 0x475569,
      emissive: 0x000000,
      emissiveIntensity: 0,
      roughness: 0.2,
    });
    ownedMaterials.push(ledMat);
    rig.statusLedMat = ledMat;
    const led = new THREE.Mesh(new THREE.SphereGeometry(0.065, 14, 10), ledMat);
    led.position.set(dims.housingW * 0.22, 0.08 + dims.housingH * 0.62 + 0.03, 0);
    root.add(sensorBody, sensingFace, led);
    return { explodeLift: 0.6, selectionRadius: Math.max(0.55, dims.railW * 0.65) };
  }

  // 3-Wire Industrial Proximity, Photoelectric, Laser & Proteus Electronic Sensors
  if (
    comp.type === 'inductive_sensor' ||
    comp.type === 'capacitive_sensor' ||
    comp.type === 'optical_sensor' ||
    comp.type === 'laser_sensor' ||
    comp.type === 'ir_sensor' ||
    comp.type === 'ultrasonic_sensor' ||
    comp.type === 'pir_sensor' ||
    comp.type === 'ldr_sensor' ||
    comp.type === 'temp_sensor' ||
    comp.type === 'hall_sensor'
  ) {
    const isBarrel = comp.type === 'inductive_sensor' || comp.type === 'capacitive_sensor';
    const baseY = 0.08 + dims.housingH * 0.34;
    if (isBarrel) {
      const barrel = new THREE.Mesh(
        new THREE.CylinderGeometry(0.11, 0.11, dims.housingW * 0.8, 18),
        mats.hardChrome
      );
      barrel.rotation.z = Math.PI / 2;
      barrel.position.set(0, baseY, 0);
      const faceMat = comp.type === 'inductive_sensor' ? mats.hydraulicBlue : mats.safetyAmber;
      const cap = new THREE.Mesh(
        new THREE.CylinderGeometry(0.105, 0.105, 0.08, 18),
        faceMat
      );
      cap.rotation.z = Math.PI / 2;
      cap.position.set(dims.housingW * 0.42, baseY, 0);
      root.add(barrel, cap);
    } else if (comp.type === 'ultrasonic_sensor') {
      const pcb = new THREE.Mesh(
        new THREE.BoxGeometry(dims.housingW * 0.78, dims.housingH * 0.56, dims.housingD * 0.28),
        mats.hydraulicBlue
      );
      pcb.position.set(0, 0.08 + (dims.housingH * 0.56) / 2, 0);
      const canL = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.16, 16), mats.hardChrome);
      canL.rotation.x = Math.PI / 2;
      canL.position.set(-dims.housingW * 0.19, baseY, dims.housingD * 0.18);
      const canR = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.16, 16), mats.hardChrome);
      canR.rotation.x = Math.PI / 2;
      canR.position.set(dims.housingW * 0.19, baseY, dims.housingD * 0.18);
      root.add(pcb, canL, canR);
    } else if (comp.type === 'pir_sensor') {
      const pcb = new THREE.Mesh(
        new THREE.BoxGeometry(dims.housingW * 0.72, dims.housingH * 0.52, dims.housingD * 0.35),
        mats.darkSteel
      );
      pcb.position.set(0, 0.08 + (dims.housingH * 0.52) / 2, 0);
      const dome = new THREE.Mesh(new THREE.SphereGeometry(0.18, 14, 10), mats.hardChrome);
      dome.position.set(0, baseY + 0.05, dims.housingD * 0.15);
      root.add(pcb, dome);
    } else if (comp.type === 'ir_sensor' || comp.type === 'ldr_sensor' || comp.type === 'temp_sensor' || comp.type === 'hall_sensor') {
      const pcb = new THREE.Mesh(
        new THREE.BoxGeometry(dims.housingW * 0.7, dims.housingH * 0.54, dims.housingD * 0.32),
        comp.type === 'hall_sensor' ? mats.terminalRed : mats.darkSteel
      );
      pcb.position.set(0, 0.08 + (dims.housingH * 0.54) / 2, 0);
      const probe = new THREE.Mesh(
        new THREE.CylinderGeometry(0.065, 0.065, 0.16, 12),
        comp.type === 'ldr_sensor'
          ? mats.safetyAmber
          : comp.type === 'temp_sensor'
            ? mats.terminalRed
            : mats.hydraulicBlue
      );
      probe.rotation.z = Math.PI / 2;
      probe.position.set(dims.housingW * 0.36, baseY, 0);
      root.add(pcb, probe);
    } else {
      const blockBody = new THREE.Mesh(
        new THREE.BoxGeometry(dims.housingW * 0.72, dims.housingH * 0.68, dims.housingD * 0.68),
        comp.type === 'laser_sensor' ? mats.castIron : mats.darkSteel
      );
      blockBody.position.set(0, 0.08 + (dims.housingH * 0.68) / 2, 0);
      const lens = new THREE.Mesh(
        new THREE.CylinderGeometry(0.09, 0.09, 0.05, 16),
        comp.type === 'laser_sensor' ? mats.terminalRed : mats.hydraulicBlue
      );
      lens.rotation.z = Math.PI / 2;
      lens.position.set(dims.housingW * 0.38, baseY, 0);
      root.add(blockBody, lens);
      if (comp.type === 'laser_sensor') {
        const beamMat = new THREE.MeshStandardMaterial({
          color: 0xef4444,
          emissive: 0xdc2626,
          emissiveIntensity: 1.2,
          roughness: 0.2,
        });
        ownedMaterials.push(beamMat);
        const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.45, 8), beamMat);
        beam.rotation.z = Math.PI / 2;
        beam.position.set(dims.housingW * 0.38 + 0.24, baseY, 0);
        root.add(beam);
      }
    }

    const ledMat = new THREE.MeshStandardMaterial({
      color: 0x475569,
      emissive: 0x000000,
      emissiveIntensity: 0,
      roughness: 0.2,
    });
    ownedMaterials.push(ledMat);
    rig.statusLedMat = ledMat;
    const led = new THREE.Mesh(new THREE.SphereGeometry(0.06, 14, 10), ledMat);
    led.position.set(-dims.housingW * 0.22, 0.08 + dims.housingH * 0.68 + 0.02, 0);
    root.add(led);
    return { explodeLift: 0.6, selectionRadius: Math.max(0.55, dims.railW * 0.65) };
  }

  // Bench Instruments & Level-5 Digital Readout Power Units (Voltmeter, Ammeter, Multimeter, Wattmeter, VFD, Buck, AC/3Ph/I Sources)
  if (
    comp.type === 'voltmeter' ||
    comp.type === 'ammeter' ||
    comp.type === 'multimeter' ||
    comp.type === 'wattmeter' ||
    comp.type === 'vfd_drive' ||
    comp.type === 'buck_converter' ||
    comp.type === 'ac_source' ||
    comp.type === 'three_phase_source' ||
    comp.type === 'current_source'
  ) {
    const isInstrument =
      comp.type === 'voltmeter' ||
      comp.type === 'ammeter' ||
      comp.type === 'multimeter' ||
      comp.type === 'wattmeter';
    const chassis = new THREE.Mesh(
      new THREE.BoxGeometry(dims.housingW, dims.housingH, dims.housingD),
      isInstrument ? mats.castIron : mats.dinRailBody
    );
    chassis.position.set(0, 0.08 + dims.housingH / 2, 0);
    root.add(chassis);

    // Brushed aluminum heatsink fins for drives / converters / power sources
    if (!isInstrument) {
      for (let i = -2; i <= 2; i++) {
        const fin = new THREE.Mesh(
          new THREE.BoxGeometry(0.05, dims.housingH * 0.62, dims.housingD * 0.84),
          mats.anodizedAluminum
        );
        fin.position.set(i * (dims.housingW * 0.16), 0.08 + dims.housingH * 0.52, -dims.housingD * 0.06);
        root.add(fin);
      }
    }

    // Dynamic OLED Readout Face on front panel
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 96;
    const lcdTex = new THREE.CanvasTexture(canvas);
    lcdTex.colorSpace = THREE.SRGBColorSpace;
    rig.lcdCanvas = canvas;
    rig.lcdTexture = lcdTex;
    const lcdMat = new THREE.MeshStandardMaterial({
      map: lcdTex,
      emissive: new THREE.Color(0x0f172a),
      emissiveMap: lcdTex,
      emissiveIntensity: 0.75,
      roughness: 0.25,
      metalness: 0.1,
    });
    ownedMaterials.push(lcdMat);
    const screen = new THREE.Mesh(
      new THREE.PlaneGeometry(dims.housingW * 0.78, dims.housingH * 0.44),
      lcdMat
    );
    screen.position.set(0, 0.08 + dims.housingH * (comp.type === 'vfd_drive' ? 0.68 : 0.6), dims.housingD / 2 + 0.012);
    root.add(screen);

    if (comp.type === 'vfd_drive') {
      // Industrial VFD Keypad (RUN green, STOP red) + Rotary Frequency Potentiometer Dial
      const runMat = new THREE.MeshStandardMaterial({ color: 0x16a34a, roughness: 0.35 });
      const stopMat = new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.35 });
      ownedMaterials.push(runMat, stopMat);
      const runBtn = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.075, 0.03), runMat);
      runBtn.position.set(-dims.housingW * 0.24, 0.08 + dims.housingH * 0.25, dims.housingD / 2 + 0.015);
      const stopBtn = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.075, 0.03), stopMat);
      stopBtn.position.set(-dims.housingW * 0.06, 0.08 + dims.housingH * 0.25, dims.housingD / 2 + 0.015);

      const dialPivot = new THREE.Group();
      dialPivot.position.set(dims.housingW * 0.22, 0.08 + dims.housingH * 0.25, dims.housingD / 2 + 0.03);
      const knob = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.09, 0.07, 16), mats.darkSteel);
      knob.rotation.x = Math.PI / 2;
      const ptr = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.07, 0.08), mats.safetyAmber);
      ptr.position.set(0, 0.03, 0.01);
      dialPivot.add(knob, ptr);
      rig.potDial = dialPivot;
      root.add(runBtn, stopBtn, dialPivot);
    }

    const ledMat = new THREE.MeshStandardMaterial({
      color: 0x475569,
      emissive: 0x000000,
      emissiveIntensity: 0,
      roughness: 0.2,
    });
    ownedMaterials.push(ledMat);
    rig.statusLedMat = ledMat;
    const led = new THREE.Mesh(new THREE.SphereGeometry(0.045, 12, 10), ledMat);
    led.position.set(-dims.housingW * 0.34, dims.topY + 0.025, dims.housingD * 0.24);
    root.add(led);

    const shortLabel = comp.type.replace(/_/g, ' ').toUpperCase().slice(0, 12);
    updateRigLcdReadout(rig, shortLabel, '--', isInstrument ? '#38bdf8' : '#22c55e');

    return {
      explodeLift: 0.6,
      selectionRadius: Math.max(0.7, dims.railW * 0.62),
    };
  }

  // Dedicated 16x2 Character LCD and 128x64 I2C OLED Display Panels with Dynamic Canvas Screen
  if (comp.type === 'lcd_16x2' || comp.type === 'oled_ssd1306') {
    const isOled = comp.type === 'oled_ssd1306';
    const pcbMat = new THREE.MeshStandardMaterial({
      color: isOled ? 0x1d4ed8 : 0x14532d,
      roughness: 0.45,
      metalness: 0.15,
    });
    ownedMaterials.push(pcbMat);

    const pcb = new THREE.Mesh(
      new THREE.BoxGeometry(dims.housingW * 1.12, dims.housingH * 0.88, dims.housingD * 0.55),
      pcbMat
    );
    pcb.position.set(0, 0.08 + dims.housingH * 0.48, 0);
    const bezel = new THREE.Mesh(
      new THREE.BoxGeometry(dims.housingW * 0.98, dims.housingH * 0.68, dims.housingD * 0.35),
      mats.darkSteel
    );
    bezel.position.set(0, 0.08 + dims.housingH * 0.49, dims.housingD * 0.25);
    root.add(pcb, bezel);

    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 96;
    const lcdTex = new THREE.CanvasTexture(canvas);
    lcdTex.colorSpace = THREE.SRGBColorSpace;
    rig.lcdCanvas = canvas;
    rig.lcdTexture = lcdTex;
    const lcdMat = new THREE.MeshStandardMaterial({
      map: lcdTex,
      emissive: new THREE.Color(isOled ? 0x0f172a : 0x1e293b),
      emissiveMap: lcdTex,
      emissiveIntensity: 0.85,
      roughness: 0.25,
      metalness: 0.08,
    });
    ownedMaterials.push(lcdMat);
    const screen = new THREE.Mesh(
      new THREE.PlaneGeometry(dims.housingW * 0.88, dims.housingH * 0.54),
      lcdMat
    );
    screen.position.set(0, 0.08 + dims.housingH * 0.49, dims.housingD * 0.43);
    root.add(screen);

    const ledMat = new THREE.MeshStandardMaterial({
      color: 0x475569,
      emissive: 0x000000,
      emissiveIntensity: 0,
      roughness: 0.2,
    });
    ownedMaterials.push(ledMat);
    rig.statusLedMat = ledMat;
    const led = new THREE.Mesh(new THREE.SphereGeometry(0.04, 12, 10), ledMat);
    led.position.set(-dims.housingW * 0.44, 0.08 + dims.housingH * 0.82, dims.housingD * 0.28);
    root.add(led);

    updateRigMultiLineDisplay(
      rig,
      isOled
        ? [String(comp.properties.title ?? 'OLED 128x64'), String(comp.properties.message ?? 'I2C: 0x3C Ready')]
        : [String(comp.properties.line1 ?? 'MechaSim'), String(comp.properties.line2 ?? 'Ready 5.0V')],
      {
        powered: comp.properties.auto_power !== false,
        mode: isOled ? 'oled' : 'lcd',
        backlightColor: String(comp.properties.backlight_color ?? 'green'),
      }
    );

    return {
      explodeLift: 0.6,
      selectionRadius: Math.max(0.7, dims.railW * 0.65),
    };
  }

  // Dedicated Fotek SSR-25DA Solid State Relay with 5-fin Aluminum Heatsink & Ivory Faceplate
  if (comp.type === 'ssr_module') {
    const heatsinkBase = new THREE.Mesh(
      new THREE.BoxGeometry(dims.housingW, 0.14, dims.housingD),
      mats.anodizedAluminum
    );
    heatsinkBase.position.set(0, 0.08 + 0.07, 0);
    root.add(heatsinkBase);
    for (let i = -2; i <= 2; i++) {
      const fin = new THREE.Mesh(
        new THREE.BoxGeometry(0.05, 0.12, dims.housingD * 0.94),
        mats.hardChrome
      );
      fin.position.set(i * (dims.housingW * 0.18), 0.08 + 0.14, 0);
      root.add(fin);
    }

    const ssrTex = makeSilkscreenTexture(rig, 256, 256, (ctx, w, h) => {
      ctx.fillStyle = '#e2e8f0';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#1e293b';
      ctx.fillRect(14, 16, w - 28, 42);
      ctx.fillStyle = '#f8fafc';
      ctx.font = 'bold 24px monospace';
      ctx.textAlign = 'center';
      ctx.fillText('FOTEK SSR-25DA', w / 2, 44);
      ctx.fillStyle = '#0f172a';
      ctx.font = 'bold 20px monospace';
      ctx.fillText('24–380V AC', w / 2, 108);
      ctx.fillStyle = '#b45309';
      ctx.fillText('INPUT 3–32V DC', w / 2, 198);
    });
    const ivoryMat = new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      ...(ssrTex ? { map: ssrTex } : {}),
      roughness: 0.34,
      metalness: 0.08,
    });
    ownedMaterials.push(ivoryMat);
    const body = new THREE.Mesh(
      new THREE.BoxGeometry(dims.housingW * 0.86, dims.housingH * 0.62, dims.housingD * 0.84),
      ivoryMat
    );
    body.position.set(0, 0.08 + 0.18 + (dims.housingH * 0.62) / 2, 0);
    root.add(body);

    const screwPositions: Array<[number, number]> = [
      [-dims.housingW * 0.28, -dims.housingD * 0.28],
      [dims.housingW * 0.28, -dims.housingD * 0.28],
      [-dims.housingW * 0.28, dims.housingD * 0.28],
      [dims.housingW * 0.28, dims.housingD * 0.28],
    ];
    for (const [sx, sz] of screwPositions) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.04, 14), mats.brassFitting);
      post.position.set(sx, 0.08 + 0.18 + dims.housingH * 0.62 + 0.02, sz);
      root.add(post);
    }

    const ssrLedMat = new THREE.MeshStandardMaterial({
      color: 0x475569,
      emissive: 0x000000,
      emissiveIntensity: 0,
      roughness: 0.2,
    });
    ownedMaterials.push(ssrLedMat);
    rig.statusLedMat = ssrLedMat;
    const led = new THREE.Mesh(new THREE.SphereGeometry(0.048, 12, 10), ssrLedMat);
    led.position.set(0, 0.08 + 0.18 + dims.housingH * 0.62 + 0.02, dims.housingD * 0.18);
    root.add(led);

    return { explodeLift: 0.6, selectionRadius: Math.max(0.65, dims.railW * 0.66) };
  }

  // Passives, Rectifiers & MCB Circuit Breaker
  if (
    comp.type === 'resistor' ||
    comp.type === 'potentiometer' ||
    comp.type === 'capacitor' ||
    comp.type === 'inductor' ||
    comp.type === 'ideal_diode' ||
    comp.type === 'diode' ||
    comp.type === 'schottky_diode' ||
    comp.type === 'zener_diode' ||
    comp.type === 'bridge_rectifier' ||
    comp.type === 'transformer' ||
    comp.type === 'circuit_breaker'
  ) {
    const housing = new THREE.Mesh(
      new THREE.BoxGeometry(dims.housingW, dims.housingH * 0.56, dims.housingD),
      mats.dinRailBody
    );
    housing.position.set(0, 0.08 + (dims.housingH * 0.56) / 2, 0);
    root.add(housing);

    const ledMat = new THREE.MeshStandardMaterial({
      color: 0x475569,
      emissive: 0x000000,
      emissiveIntensity: 0,
      roughness: 0.2,
    });
    ownedMaterials.push(ledMat);
    rig.statusLedMat = ledMat;

    const topSurfaceY = 0.08 + dims.housingH * 0.56;
    if (comp.type === 'capacitor') {
      const can = new THREE.Mesh(
        new THREE.CylinderGeometry(0.18, 0.18, 0.36, 20),
        mats.hydraulicBlue
      );
      can.position.set(0, topSurfaceY + 0.18, 0);
      const capTop = new THREE.Mesh(
        new THREE.CylinderGeometry(0.16, 0.16, 0.03, 20),
        mats.anodizedAluminum
      );
      capTop.position.set(0, topSurfaceY + 0.365, 0);
      root.add(can, capTop);
    } else if (comp.type === 'inductor') {
      const coil = new THREE.Mesh(
        new THREE.TorusGeometry(0.16, 0.065, 12, 24),
        mats.brassFitting
      );
      coil.rotation.y = Math.PI / 2;
      coil.position.set(0, topSurfaceY + 0.17, 0);
      root.add(coil);
    } else if (comp.type === 'resistor' || comp.type === 'potentiometer') {
      const ceramic = new THREE.Mesh(
        new THREE.BoxGeometry(dims.housingW * 0.72, 0.16, 0.2),
        mats.anodizedAluminum
      );
      ceramic.position.set(0, topSurfaceY + 0.08, 0);
      root.add(ceramic);
      if (comp.type === 'potentiometer') {
        const dialPivot = new THREE.Group();
        dialPivot.position.set(0, topSurfaceY + 0.16, 0);
        const knob = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.13, 0.14, 18), mats.darkSteel);
        knob.position.y = 0.07;
        const ptr = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.04, 0.12), mats.safetyAmber);
        ptr.position.set(0, 0.14, 0.05);
        dialPivot.add(knob, ptr);
        root.add(dialPivot);
        rig.potDial = dialPivot;
      }
    } else if (comp.type === 'circuit_breaker') {
      const leverPivot = new THREE.Group();
      leverPivot.position.set(0, topSurfaceY + 0.04, 0.08);
      const toggle = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.18, 0.09), mats.safetyAmber);
      toggle.position.set(0, 0.08, 0.04);
      leverPivot.add(toggle);
      root.add(leverPivot);
      rig.lever = leverPivot;
    } else if (comp.type === 'transformer') {
      // Laminated E-I iron core & isolated primary / secondary copper bobbins
      const coreFrame = new THREE.Mesh(
        new THREE.BoxGeometry(dims.housingW * 0.62, 0.32, dims.housingD * 0.42),
        mats.castIron
      );
      coreFrame.position.set(0, topSurfaceY + 0.16, 0);
      const priCoil = new THREE.Mesh(
        new THREE.BoxGeometry(dims.housingW * 0.24, 0.24, dims.housingD * 0.62),
        mats.brassFitting
      );
      priCoil.position.set(-dims.housingW * 0.17, topSurfaceY + 0.16, 0);
      const secCoil = new THREE.Mesh(
        new THREE.BoxGeometry(dims.housingW * 0.24, 0.24, dims.housingD * 0.62),
        mats.brassFitting
      );
      secCoil.position.set(dims.housingW * 0.17, topSurfaceY + 0.16, 0);
      root.add(coreFrame, priCoil, secCoil);
    } else if (
      comp.type === 'ideal_diode' ||
      comp.type === 'diode' ||
      comp.type === 'schottky_diode' ||
      comp.type === 'zener_diode'
    ) {
      const barrel = new THREE.Mesh(
        new THREE.CylinderGeometry(0.11, 0.11, dims.housingW * 0.56, 16),
        comp.type === 'ideal_diode' ? mats.hydraulicBlue : mats.darkSteel
      );
      barrel.rotation.z = Math.PI / 2;
      barrel.position.set(0, topSurfaceY + 0.12, 0);
      const band = new THREE.Mesh(
        new THREE.CylinderGeometry(0.114, 0.114, 0.07, 16),
        comp.type === 'zener_diode' ? mats.safetyAmber : mats.hardChrome
      );
      band.rotation.z = Math.PI / 2;
      band.position.set(dims.housingW * 0.14, topSurfaceY + 0.12, 0);
      root.add(barrel, band);
    } else {
      // bridge_rectifier
      const finBlock = new THREE.Mesh(
        new THREE.BoxGeometry(dims.housingW * 0.76, 0.22, dims.housingD * 0.64),
        mats.castIron
      );
      finBlock.position.set(0, topSurfaceY + 0.11, 0);
      root.add(finBlock);
    }

    const statusLed = new THREE.Mesh(new THREE.BoxGeometry(dims.housingW * 0.36, 0.05, 0.06), ledMat);
    statusLed.position.set(0, 0.08 + dims.housingH * 0.44, dims.housingD / 2 + 0.015);
    root.add(statusLed);

    return {
      explodeLift: 0.6,
      selectionRadius: Math.max(0.6, dims.railW * 0.66),
    };
  }

  // Modern 8-16 Pin SMD IC mounted on a 3D Solderless Breadboard & Breakout Carrier
  if (comp.type.startsWith('modern_smd_ic_')) {
    const pkg = getExpandedSmdPackageInfo(comp.type);
    const pinCount = pkg?.pinCount ?? 8;
    const pinsPerSide = Math.max(4, Math.ceil(pinCount / 2));
    const carrierD = Math.max(dims.housingD * 0.78, (pinsPerSide - 1) * 0.125 + 0.22);
    const carrierW = Math.max(dims.housingW * 0.92, 0.86);
    const bbW = carrierW * 1.24;
    const bbD = carrierD * 1.28;

    const bbMat = new THREE.MeshStandardMaterial({
      color: 0xf8fafc,
      roughness: 0.42,
      metalness: 0.05,
    });
    const pcbMat = new THREE.MeshStandardMaterial({
      color: 0x0f766e,
      roughness: 0.35,
      metalness: 0.18,
    });
    const epoxyMat = new THREE.MeshStandardMaterial({
      color: 0x18181b,
      roughness: 0.28,
      metalness: 0.12,
    });
    ownedMaterials.push(bbMat, pcbMat, epoxyMat);

    // 3D Solderless Breadboard Base
    const breadboard = new THREE.Mesh(
      new THREE.BoxGeometry(bbW, 0.11, bbD),
      bbMat
    );
    breadboard.position.set(0, 0.08 + 0.055, 0);
    root.add(breadboard);

    // Red & Blue Power Rail Stripes on Breadboard
    const redRail = new THREE.Mesh(
      new THREE.BoxGeometry(bbW * 0.96, 0.012, 0.025),
      mats.terminalRed
    );
    redRail.position.set(0, 0.08 + 0.112, -bbD * 0.43);
    const blueRail = new THREE.Mesh(
      new THREE.BoxGeometry(bbW * 0.96, 0.012, 0.025),
      mats.hydraulicBlue
    );
    blueRail.position.set(0, 0.08 + 0.112, bbD * 0.43);
    root.add(redRail, blueRail);

    // Modern Teal SMD Breakout Carrier PCB
    const carrierPcb = new THREE.Mesh(
      new THREE.BoxGeometry(carrierW, 0.05, carrierD),
      pcbMat
    );
    carrierPcb.position.set(0, 0.08 + 0.135, 0);
    root.add(carrierPcb);

    // Compact Surface-Mount IC Epoxy Body (SOIC-8 / MSOP-10 / QFN-12 / SOIC-14 / QFN-16)
    const chipW = carrierW * 0.42;
    const chipD = carrierD * 0.76;
    const smdChip = new THREE.Mesh(
      new THREE.BoxGeometry(chipW, 0.055, chipD),
      epoxyMat
    );
    smdChip.position.set(0, 0.08 + 0.185, 0);
    root.add(smdChip);

    // Pin-1 Orientation Dot on IC Package
    const pin1Dot = new THREE.Mesh(
      new THREE.CylinderGeometry(0.022, 0.022, 0.012, 12),
      mats.safetyAmber
    );
    pin1Dot.position.set(-chipW * 0.34, 0.08 + 0.214, -chipD * 0.36);
    root.add(pin1Dot);

    // Exact 8-16 Silver Gull-Wing SMD Leads along left (-X) and right (+X) chip edges
    const leadStep = pinsPerSide > 1 ? (chipD * 0.82) / (pinsPerSide - 1) : 0;
    const leadStartZ = -chipD * 0.41;
    for (let i = 0; i < pinsPerSide; i++) {
      const lz = leadStartZ + i * leadStep;
      const leadL = new THREE.Mesh(
        new THREE.BoxGeometry(0.085, 0.022, 0.024),
        mats.hardChrome
      );
      leadL.position.set(-chipW * 0.5 - 0.03, 0.08 + 0.172, lz);
      const leadR = new THREE.Mesh(
        new THREE.BoxGeometry(0.085, 0.022, 0.024),
        mats.hardChrome
      );
      leadR.position.set(chipW * 0.5 + 0.03, 0.08 + 0.172, lz);
      root.add(leadL, leadR);
    }

    // Status LED on SMD Carrier
    const smdLedMat = new THREE.MeshStandardMaterial({
      color: 0x10b981,
      emissive: 0x10b981,
      emissiveIntensity: 0.35,
      roughness: 0.2,
    });
    ownedMaterials.push(smdLedMat);
    rig.statusLedMat = smdLedMat;
    const statusLed = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.03, 0.05), smdLedMat);
    statusLed.position.set(0, 0.08 + 0.17, chipD * 0.46);
    root.add(statusLed);

    return {
      explodeLift: 0.55,
      selectionRadius: Math.max(0.7, Math.max(bbW, bbD) * 0.58),
    };
  }

  // Standard DIN-Rail Electrical / Switch / Lamp / LED / Buzzer / Solenoid / Logic Modules
  const housing = new THREE.Mesh(
    new THREE.BoxGeometry(dims.housingW, dims.housingH, dims.housingD),
    mats.dinRailBody
  );
  housing.position.set(0, 0.08 + dims.housingH / 2, 0);
  root.add(housing);

  const hasStatusLed = comp.type !== 'switch_push_nc' && comp.type !== 'relay_contact_nc';
  const ledMat = hasStatusLed
    ? new THREE.MeshStandardMaterial({
        color: 0x475569,
        emissive: 0x000000,
        emissiveIntensity: 0,
        roughness: 0.2,
        metalness: 0.1,
      })
    : undefined;
  if (ledMat) {
    ownedMaterials.push(ledMat);
    rig.statusLedMat = ledMat;
  }

  if (comp.type === 'lamp' || comp.type === 'led_indicator') {
    rig.lampColorHex = resolveIndicatorColorHex(
      comp.properties.color,
      comp.type === 'led_indicator' ? 0x10b981 : 0xf59e0b
    );
    const ledStyle = String(comp.properties.led_style ?? '5mm');
    const styleScale =
      comp.type !== 'led_indicator'
        ? 1.0
        : ledStyle === '3mm'
          ? 0.72
          : ledStyle === '10mm'
            ? 1.32
            : ledStyle === 'panel_22mm'
              ? 1.45
              : 1.0;
    const bezel = new THREE.Mesh(
      new THREE.CylinderGeometry(0.21 * styleScale, 0.23 * styleScale, ledStyle === 'panel_22mm' ? 0.1 : 0.08, 22),
      mats.hardChrome
    );
    bezel.position.set(0, dims.topY + 0.04, 0);
    const dome = new THREE.Mesh(
      new THREE.SphereGeometry((comp.type === 'led_indicator' ? 0.15 : 0.18) * styleScale, 22, 16),
      ledMat
    );
    dome.position.set(0, dims.topY + 0.09 * styleScale + 0.02, 0);
    root.add(bezel, dome);
  } else if (comp.type === 'buzzer') {
    const horn = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.16, 0.12, 20), mats.darkSteel);
    horn.position.set(0, dims.topY + 0.06, 0);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.025, 10, 20), ledMat);
    ring.rotation.x = Math.PI / 2;
    ring.position.set(0, dims.topY + 0.12, 0);
    root.add(horn, ring);
  } else if (comp.type === 'speaker_8ohm') {
    const magnet = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.12, 18), mats.castIron);
    magnet.position.set(0, dims.topY + 0.04, 0);
    const cone = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.15, 0.12, 22, 1, true), mats.darkSteel);
    cone.position.set(0, dims.topY + 0.14, 0);
    const dustCap = new THREE.Mesh(new THREE.SphereGeometry(0.08, 16, 10), ledMat);
    dustCap.position.set(0, dims.topY + 0.12, 0);
    root.add(magnet, cone, dustCap);
  } else if (ledMat) {
    const ledBar = new THREE.Mesh(new THREE.BoxGeometry(dims.housingW * 0.48, 0.09, 0.08), ledMat);
    ledBar.position.set(0, 0.08 + dims.housingH * 0.72, dims.housingD / 2 + 0.015);
    root.add(ledBar);
  }

  if (
    comp.type === 'switch_toggle' ||
    comp.type === 'switch_push' ||
    comp.type === 'switch_push_nc'
  ) {
    const collar = new THREE.Mesh(
      new THREE.CylinderGeometry(0.09, 0.11, 0.06, 16),
      mats.hardChrome
    );
    collar.rotation.x = Math.PI / 2;
    collar.position.set(0, 0.34, dims.housingD / 2 + 0.02);
    const leverPivot = new THREE.Group();
    leverPivot.position.set(0, 0.34, dims.housingD / 2 + 0.03);
    const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.04, 0.26, 12), mats.hardChrome);
    stick.rotation.x = Math.PI / 2;
    stick.position.set(0, 0, 0.12);
    const tip = new THREE.Mesh(new THREE.SphereGeometry(0.065, 14, 12), mats.safetyAmber);
    tip.position.set(0, 0, 0.25);
    leverPivot.add(stick, tip);
    root.add(collar, leverPivot);
    rig.lever = leverPivot;
  }

  return {
    explodeLift: 0.6,
    selectionRadius: Math.max(0.55, dims.railW * 0.68),
  };
};

const mapInlineManifoldGeometry: ComponentGeometryMapper = ({ comp, mats, rig, ownedMaterials }) => {
  const dims = computeInlineBlockGeometryParams(comp);
  const { root } = rig;

  const block = new THREE.Mesh(
    new THREE.BoxGeometry(dims.blockW, dims.blockH, dims.blockD),
    mats.anodizedAluminum
  );
  block.position.set(0, dims.centerY, 0);
  block.userData.partRole = 'inlineBlock';

  const bonnet = new THREE.Mesh(
    new THREE.CylinderGeometry(dims.bonnetTopR, dims.bonnetBotR, dims.bonnetH, 18),
    mats.castIron
  );
  bonnet.position.set(0, dims.blockH + dims.bonnetH / 2, 0);

  const knob = new THREE.Mesh(
    new THREE.CylinderGeometry(dims.knobR, dims.knobR, dims.knobH, 16),
    mats.safetyAmber
  );
  knob.position.set(0, dims.blockH + dims.bonnetH + dims.knobH / 2, 0);
  root.add(block, bonnet, knob);

  // Tailored 3D industrial superstructure for expanded Hydraulic & Pneumatic catalog components
  const expFluid = getExpandedFluidGlyphInfo(comp.type);
  if (expFluid) {
    if (expFluid.glyph === 'hyd_pump' || expFluid.glyph === 'hyd_motor') {
      const pumpHousing = new THREE.Mesh(
        new THREE.CylinderGeometry(0.24 * dims.scale, 0.26 * dims.scale, 0.36 * dims.scale, 20),
        mats.hydraulicBlue
      );
      pumpHousing.rotation.z = Math.PI / 2;
      pumpHousing.position.set(0, dims.blockH + 0.22 * dims.scale, 0);
      const shaft = new THREE.Mesh(
        new THREE.CylinderGeometry(0.06 * dims.scale, 0.06 * dims.scale, 0.22 * dims.scale, 14),
        mats.hardChrome
      );
      shaft.rotation.z = Math.PI / 2;
      shaft.position.set(0.26 * dims.scale, dims.blockH + 0.22 * dims.scale, 0);
      root.add(pumpHousing, shaft);
    } else if (expFluid.glyph === 'hyd_cylinder' || expFluid.glyph === 'pneu_cylinder') {
      const barrel = new THREE.Mesh(
        new THREE.CylinderGeometry(0.16 * dims.scale, 0.16 * dims.scale, dims.blockW * 0.95, 18),
        expFluid.domain === 'pneumatic' ? mats.anodizedAluminum : mats.hydraulicBlue
      );
      barrel.rotation.z = Math.PI / 2;
      barrel.position.set(-0.08 * dims.scale, dims.blockH + 0.18 * dims.scale, 0);
      const rod = new THREE.Mesh(
        new THREE.CylinderGeometry(0.065 * dims.scale, 0.065 * dims.scale, dims.blockW * 0.72, 14),
        mats.hardChrome
      );
      rod.rotation.z = Math.PI / 2;
      rod.position.set(dims.blockW * 0.48, dims.blockH + 0.18 * dims.scale, 0);
      root.add(barrel, rod);
    } else if (expFluid.glyph === 'hyd_accumulator') {
      const bottle = new THREE.Mesh(
        new THREE.CylinderGeometry(0.22 * dims.scale, 0.22 * dims.scale, 0.65 * dims.scale, 20),
        mats.terminalRed
      );
      bottle.position.set(0, dims.blockH + 0.36 * dims.scale, 0);
      root.add(bottle);
    } else if (expFluid.glyph === 'pneu_source_prep') {
      const bowl = new THREE.Mesh(
        new THREE.CylinderGeometry(0.17 * dims.scale, 0.15 * dims.scale, 0.42 * dims.scale, 18),
        mats.polycarbonateGlass
      );
      bowl.position.set(0, dims.blockH + 0.24 * dims.scale, 0);
      root.add(bowl);
    } else if (expFluid.glyph === 'pneu_gripper_rotary' || expFluid.glyph === 'pneu_vacuum') {
      const jawL = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.24, 0.12), mats.pneumaticCollet);
      jawL.position.set(-0.14 * dims.scale, dims.blockH + 0.24 * dims.scale, 0);
      const jawR = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.24, 0.12), mats.pneumaticCollet);
      jawR.position.set(0.14 * dims.scale, dims.blockH + 0.24 * dims.scale, 0);
      root.add(jawL, jawR);
    }
  }

  const ledMat = new THREE.MeshStandardMaterial({
    color: 0x334155,
    emissive: 0x000000,
    emissiveIntensity: 0,
    roughness: 0.3,
  });
  ownedMaterials.push(ledMat);
  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(dims.bonnetTopR * 1.06, 0.025 * dims.scale, 10, 20),
    ledMat
  );
  ring.rotation.x = Math.PI / 2;
  ring.position.set(0, dims.blockH + 0.02 * dims.scale, 0);
  root.add(ring);
  rig.statusLedMat = ledMat;

  return {
    explodeLift: 0.7,
    selectionRadius: Math.max(0.68, dims.blockW * 0.75),
    parametricScale: dims.scale,
  };
};

/**
 * Dynamic geometry mapping registry assigning every catalog component type to its
 * specialized parametric Three.js geometry builder.
 */
export const COMPONENT_GEOMETRY_MAPPERS: Record<string, ComponentGeometryMapper> = (() => {
  const registry: Record<string, ComponentGeometryMapper> = {};
  for (const def of SYMBOL_LIST) {
    const id = def.id;
    if (CYLINDER_TYPES.has(id)) {
      registry[id] = mapCylinderGeometry;
    } else if (DIRECTIONAL_VALVE_TYPES.has(id)) {
      registry[id] = mapDirectionalValveGeometry;
    } else if (PRESSURE_SOURCE_TYPES.has(id)) {
      registry[id] = mapPressureSourceGeometry;
    } else if (MOTOR_TYPES.has(id)) {
      registry[id] = mapMotorGeometry;
    } else if (id === 'silencer') {
      registry[id] = mapSilencerGeometry;
    } else if (DRAIN_TYPES.has(id)) {
      registry[id] = mapDrainTankGeometry;
    } else if (id === 'accumulator') {
      registry[id] = mapAccumulatorGeometry;
    } else if (GAUGE_TYPES.has(id)) {
      registry[id] = mapGaugeGeometry;
    } else if (ELECTRICAL_TYPES.has(id) || DIGITAL_TYPES.has(id)) {
      registry[id] = mapDinModuleGeometry;
    } else {
      registry[id] = mapInlineManifoldGeometry;
    }
  }
  return registry;
})();

/** Resolves the dynamic geometry mapper for any component type (with safe inline-manifold fallback). */
export function resolveComponentGeometryMapper(compType: string): ComponentGeometryMapper {
  return COMPONENT_GEOMETRY_MAPPERS[compType] ?? mapInlineManifoldGeometry;
}

/** Registers or overrides a dynamic 3D geometry mapper for a component type at runtime. */
export function registerComponentGeometryMapper(
  compType: string,
  mapper: ComponentGeometryMapper
): void {
  COMPONENT_GEOMETRY_MAPPERS[compType] = mapper;
}

// ============================================================================
// Main Assembly & Hose Builders
// ============================================================================

/**
 * Builds a grounded (bottom-center pivot y=0), multi-part parametric industrial 3D assembly
 * through the dynamic geometry mapping registry, with exact per-port 3D fittings & anchor
 * transforms corresponding to a 2D circuit component.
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
  // 2D schematic clockwise degrees map directly to clockwise top-down rotation around +Y in Three.js XZ
  root.rotation.y = -THREE.MathUtils.degToRad(comp.rotation || 0);

  const ownedMaterials: THREE.Material[] = [];
  const portMap = getComponentPortMap3D(comp);
  const portAnchors: Record<string, PortAnchor3D> = {};
  for (const spec of portMap.portList) {
    const anchor: PortAnchor3D = {
      pos: spec.tipPos.clone(),
      dir: spec.outwardDir.clone(),
    };
    portAnchors[spec.label] = anchor;
    portAnchors[spec.key] = anchor;
  }

  const placeholderRing = createSelectionRing(0.75, mats);
  const placeholderCollRing = createCollisionRing(0.75, mats);
  const placeholderWire = new THREE.LineSegments(new THREE.BufferGeometry(), mats.collisionWireMat);
  placeholderWire.userData.isHelperOverlay = true;

  const rig: ComponentRig3D = {
    compId: comp.id,
    compType: comp.type,
    root,
    basePos: basePos.clone(),
    explodeLift: 0.4,
    portAnchor: portMap.fallbackAnchor.pos.clone(),
    portAnchors,
    portMap,
    selectionRing: placeholderRing,
    collisionRing: placeholderCollRing,
    collisionBox: placeholderWire,
    ownedMaterials,
    ownedTextures: [],
  };

  // Dispatch through the dynamic geometry mapping system
  const mapper = resolveComponentGeometryMapper(comp.type);
  const mapped = mapper({ comp, mats, rig, ownedMaterials });
  rig.explodeLift = mapped.explodeLift;
  if (mapped.parametricScale !== undefined) {
    rig.parametricScale = mapped.parametricScale;
  }

  // Render every physical port fitting directly from the single-source-of-truth port map
  for (const spec of portMap.portList) {
    root.add(createPortFittingGroup(spec, mats));
  }

  // Replace placeholder overlays with exact-fit selection & collision overlays
  placeholderRing.geometry.dispose();
  placeholderCollRing.geometry.dispose();
  placeholderWire.geometry.dispose();

  rig.selectionRing = createSelectionRing(mapped.selectionRadius, mats);
  rig.collisionRing = createCollisionRing(mapped.selectionRadius, mats);
  rig.collisionBox = createCollisionWireBox(root, mats);

  // Estimate local top height from collision wireframe bounds for floating 3D heat badges
  rig.collisionBox.geometry.computeBoundingBox();
  const cBox = rig.collisionBox.geometry.boundingBox;
  const localTopY = cBox
    ? rig.collisionBox.position.y + cBox.max.y
    : 0.7;
  rig.thermalTopY = Math.max(0.58, localTopY + 0.28);

  // Ground thermal aura disc under each component (shown when Heat Map detects thermal/fault stress)
  const haloRadius = Math.max(0.42, mapped.selectionRadius + 0.08);
  const haloGeo = new THREE.CircleGeometry(haloRadius, 32);
  const haloMat = new THREE.MeshBasicMaterial({
    color: 0x22c55e,
    transparent: true,
    opacity: 0.35,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  ownedMaterials.push(haloMat);
  const thermalHalo = new THREE.Mesh(haloGeo, haloMat);
  thermalHalo.rotation.x = -Math.PI / 2;
  thermalHalo.position.y = 0.012;
  thermalHalo.visible = false;
  thermalHalo.userData.isHelperOverlay = true;
  rig.thermalHalo = thermalHalo;
  rig.thermalHaloMat = haloMat;

  root.add(rig.selectionRing, rig.collisionRing, rig.collisionBox, thermalHalo);
  enableShadows(root, true, true);
  rig.selectionRing.castShadow = false;
  rig.selectionRing.receiveShadow = false;
  rig.collisionRing.castShadow = false;
  rig.collisionRing.receiveShadow = false;
  rig.collisionBox.castShadow = false;
  rig.collisionBox.receiveShadow = false;
  thermalHalo.castShadow = false;
  thermalHalo.receiveShadow = false;
  tagPickable(root, comp.id);

  return rig;
}

const _heatTintColor = new THREE.Color();
const _heatBaseColor = new THREE.Color();

function collectThermalSlots(rig: ComponentRig3D): NonNullable<ComponentRig3D['thermalSlots']> {
  const excludedMats = new Set<THREE.Material>();
  if (rig.statusLedMat) excludedMats.add(rig.statusLedMat);
  if (rig.solenoidMatA) excludedMats.add(rig.solenoidMatA);
  if (rig.solenoidMatB) excludedMats.add(rig.solenoidMatB);
  if (rig.plcInputLedMats) {
    Object.values(rig.plcInputLedMats).forEach((m) => excludedMats.add(m));
  }
  if (rig.plcOutputLedMats) {
    Object.values(rig.plcOutputLedMats).forEach((m) => excludedMats.add(m));
  }

  const slots: NonNullable<ComponentRig3D['thermalSlots']> = [];
  rig.root.traverse((obj) => {
    if (!(obj as THREE.Mesh).isMesh) return;
    if (obj.userData?.isHelperOverlay || obj.userData?.skipHeatTint) return;
    const mesh = obj as THREE.Mesh;
    if (Array.isArray(mesh.material)) return;
    const mat = mesh.material;
    if (!mat || excludedMats.has(mat)) return;
    const isStd =
      (mat as THREE.MeshStandardMaterial).isMeshStandardMaterial ||
      (mat as THREE.MeshPhysicalMaterial).isMeshPhysicalMaterial;
    if (!isStd) return;
    const stdMat = mat as THREE.MeshStandardMaterial;
    if (stdMat.map) return; // Keep LCD screens and silkscreens crisp
    if (stdMat.transparent && stdMat.opacity < 0.9) return; // Keep glass faces clear
    slots.push({ mesh, baseMat: mat, heatMat: null });
  });
  return slots;
}

function updateThermalBadgeSprite(
  rig: ComponentRig3D,
  compName: string,
  heat: ComponentHeatStress | undefined,
  badgeText: string | null,
  highlighted: boolean
): void {
  if (typeof document === 'undefined') return;
  const shouldShow = Boolean(
    heat &&
      heat.domain !== 'none' &&
      (badgeText || heat.severity === 'elevated' || heat.severity === 'critical' || highlighted)
  );

  if (!shouldShow || !heat) {
    if (rig.thermalBadgeSprite) rig.thermalBadgeSprite.visible = false;
    return;
  }

  const metricLine = badgeText ?? `${Math.round(heat.score * 100)}% STRESS`;
  const glyph =
    heat.severity === 'critical'
      ? '✖'
      : heat.severity === 'elevated'
        ? '▲'
        : heat.severity === 'moderate'
          ? '◆'
          : '●';
  const nextKey = `${compName}|${heat.severity}|${heat.color}|${metricLine}|${highlighted ? 1 : 0}`;

  if (!rig.thermalBadgeSprite) {
    const canvas = document.createElement('canvas');
    canvas.width = 320;
    canvas.height = 96;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    const mat = new THREE.SpriteMaterial({
      map: tex,
      transparent: true,
      depthTest: false,
      depthWrite: false,
    });
    const sprite = new THREE.Sprite(mat);
    sprite.scale.set(1.25, 0.375, 1);
    sprite.position.set(0, rig.thermalTopY ?? 0.85, 0);
    sprite.renderOrder = 10;
    sprite.userData.isHelperOverlay = true;
    sprite.userData.compId = rig.compId;
    rig.root.add(sprite);

    rig.thermalBadgeCanvas = canvas;
    rig.thermalBadgeCtx = ctx;
    rig.thermalBadgeTex = tex;
    rig.thermalBadgeSprite = sprite;
    rig.ownedMaterials.push(mat);
    rig.ownedTextures = rig.ownedTextures ?? [];
    rig.ownedTextures.push(tex);
  }

  if (rig.thermalBadgeKey !== nextKey && rig.thermalBadgeCtx && rig.thermalBadgeTex) {
    rig.thermalBadgeKey = nextKey;
    const ctx = rig.thermalBadgeCtx;
    const w = 320;
    const h = 96;
    ctx.clearRect(0, 0, w, h);

    // Solid dark slate pill with colored severity border
    ctx.fillStyle = '#0f172a';
    ctx.beginPath();
    ctx.roundRect(6, 6, w - 12, h - 12, 16);
    ctx.fill();

    ctx.lineWidth = highlighted ? 5 : 3.5;
    ctx.strokeStyle = highlighted ? '#ffffff' : heat.color;
    ctx.stroke();

    ctx.fillStyle = heat.color;
    ctx.font = 'bold 26px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const title = `${glyph} ${compName.slice(0, 14)}`;
    ctx.fillText(title, w / 2, 33);

    ctx.fillStyle = '#f8fafc';
    ctx.font = '600 22px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillText(metricLine.slice(0, 20), w / 2, 66);

    rig.thermalBadgeTex.needsUpdate = true;
  }

  rig.thermalBadgeSprite.visible = true;
}

/**
 * Applies live Heat Map thermal material tinting, emissive glow, ground aura rings,
 * and floating heat/suffering badges onto a 3D Digital Twin component rig.
 */
export function applyRigThermalVisuals(
  rig: ComponentRig3D,
  compName: string,
  heat: ComponentHeatStress | undefined,
  enabled: boolean,
  dimmed: boolean,
  highlighted: boolean,
  pulsePhase = 0
): void {
  if (!enabled) {
    if (rig.thermalSlots) {
      for (const slot of rig.thermalSlots) {
        if (slot.mesh.material !== slot.baseMat) {
          slot.mesh.material = slot.baseMat;
        }
      }
    }
    if (rig.thermalHalo) rig.thermalHalo.visible = false;
    if (rig.thermalBadgeSprite) rig.thermalBadgeSprite.visible = false;
    return;
  }

  if (!rig.thermalSlots) {
    rig.thermalSlots = collectThermalSlots(rig);
  }

  const appearance = compute3DThermalAppearance(heat, pulsePhase);

  if (!appearance.active) {
    for (const slot of rig.thermalSlots) {
      if (slot.mesh.material !== slot.baseMat) {
        slot.mesh.material = slot.baseMat;
      }
    }
    if (rig.thermalHalo) rig.thermalHalo.visible = false;
    if (rig.thermalBadgeSprite) rig.thermalBadgeSprite.visible = false;
    return;
  }

  const effectiveTint = dimmed ? 0.12 : appearance.tintStrength;
  const effectiveEmissive = dimmed
    ? 0
    : highlighted
      ? appearance.emissiveIntensity + 0.35
      : appearance.emissiveIntensity;
  _heatTintColor.set(dimmed ? '#334155' : appearance.tintHex);

  for (const slot of rig.thermalSlots) {
    if (!slot.heatMat) {
      const cloned = slot.baseMat.clone() as THREE.MeshStandardMaterial | THREE.MeshPhysicalMaterial;
      rig.ownedMaterials.push(cloned);
      slot.heatMat = cloned;
    }
    const baseStd = slot.baseMat as THREE.MeshStandardMaterial;
    _heatBaseColor.copy(baseStd.color);
    slot.heatMat.color.copy(_heatBaseColor).lerp(_heatTintColor, effectiveTint);
    slot.heatMat.emissive.set(dimmed ? '#000000' : appearance.emissiveHex);
    slot.heatMat.emissiveIntensity = effectiveEmissive;
    if (slot.mesh.material !== slot.heatMat) {
      slot.mesh.material = slot.heatMat;
    }
  }

  if (rig.thermalHalo && rig.thermalHaloMat) {
    const showHalo = !dimmed && (appearance.haloVisible || highlighted);
    rig.thermalHalo.visible = showHalo;
    if (showHalo) {
      rig.thermalHaloMat.color.set(highlighted ? '#ffffff' : appearance.tintHex);
      rig.thermalHaloMat.opacity = highlighted ? 0.85 : appearance.haloOpacity;
      const scale =
        heat?.severity === 'critical' ? 1.0 + 0.08 * Math.sin(pulsePhase) : highlighted ? 1.12 : 1.0;
      rig.thermalHalo.scale.setScalar(scale);
    }
  }

  updateThermalBadgeSprite(
    rig,
    compName,
    dimmed ? undefined : heat,
    appearance.badgeText,
    highlighted
  );
}


/**
 * Builds a smooth 3D arched hydraulic hose or electrical cable (`TubeGeometry`) directly
 * from resolved world-space port anchors `{ pos, dir }` tracked in the 3D scene.
 */
export function buildConnectionTubeFromWorldAnchors(
  conn: CircuitConnection,
  startAnchor: PortAnchor3D,
  endAnchor: PortAnchor3D,
  isElectrical: boolean,
  isDigital: boolean,
  fromPortLabel?: string,
  toPortLabel?: string
): ConnectionTube3D {
  const fLabel = fromPortLabel ?? conn.from_port;
  const tLabel = toPortLabel ?? conn.to_port;

  const routeStyle: 'fluid' | 'electrical' = isElectrical || isDigital ? 'electrical' : 'fluid';
  const controlPts = buildHoseControlPoints3D(
    startAnchor.pos,
    startAnchor.dir,
    endAnchor.pos,
    endAnchor.dir,
    0.08,
    routeStyle
  );
  const curve = new THREE.CatmullRomCurve3(controlPts);
  const radius = isElectrical || isDigital ? 0.022 : 0.04;
  const geo = new THREE.TubeGeometry(curve, 28, radius, 8, false);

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
  mesh.userData.connId = conn.id;

  return {
    connId: conn.id,
    fromCompId: conn.from_component,
    toCompId: conn.to_component,
    fromPortLabel: fLabel,
    toPortLabel: tLabel,
    domain,
    radius,
    curve,
    mesh,
    material: mat,
  };
}

/**
 * Updates an existing 3D hose/cable curve and `TubeGeometry` in place from updated
 * world-space port anchors, properly disposing the prior GPU `BufferGeometry`.
 */
export function updateConnectionTubeFromWorldAnchors(
  tube: ConnectionTube3D,
  startAnchor: PortAnchor3D,
  endAnchor: PortAnchor3D
): void {
  const routeStyle: 'fluid' | 'electrical' =
    tube.domain === 'electrical' || tube.domain === 'digital' ? 'electrical' : 'fluid';
  const controlPts = buildHoseControlPoints3D(
    startAnchor.pos,
    startAnchor.dir,
    endAnchor.pos,
    endAnchor.dir,
    0.08,
    routeStyle
  );
  const nextCurve = new THREE.CatmullRomCurve3(controlPts);
  const nextGeo = new THREE.TubeGeometry(nextCurve, 28, tube.radius, 8, false);

  tube.mesh.geometry.dispose();
  tube.mesh.geometry = nextGeo;
  tube.curve = nextCurve;
}

/**
 * Builds smooth 3D arched hydraulic hoses / electrical cables (`TubeGeometry`) routed directly
 * between the exact rotated world-space 3D port fittings of `from_port` and `to_port`.
 */
export function buildConnectionTube3D(
  conn: CircuitConnection,
  fromRig: ComponentRig3D,
  toRig: ComponentRig3D,
  isElectrical: boolean,
  isDigital: boolean,
  fromPortLabel?: string,
  toPortLabel?: string
): ConnectionTube3D {
  const fLabel = fromPortLabel ?? conn.from_port;
  const tLabel = toPortLabel ?? conn.to_port;
  const startAnchor = resolveWorldPortAnchor(fromRig, fLabel);
  const endAnchor = resolveWorldPortAnchor(toRig, tLabel);

  return buildConnectionTubeFromWorldAnchors(
    conn,
    startAnchor,
    endAnchor,
    isElectrical,
    isDigital,
    fLabel,
    tLabel
  );
}

/**
 * Dynamically recomputes a 3D hose/cable curve and `TubeGeometry` in place whenever either
 * endpoint component changes its 3D position, orientation, or exploded-view elevation.
 * Properly disposes the previous GPU `BufferGeometry` to prevent memory leaks.
 */
export function updateConnectionTube3D(
  tube: ConnectionTube3D,
  fromRig: ComponentRig3D,
  toRig: ComponentRig3D
): void {
  const startAnchor = resolveWorldPortAnchor(fromRig, tube.fromPortLabel);
  const endAnchor = resolveWorldPortAnchor(toRig, tube.toPortLabel);
  updateConnectionTubeFromWorldAnchors(tube, startAnchor, endAnchor);
}
