import * as THREE from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { STLExporter } from 'three/addons/exporters/STLExporter.js';
import { OBJExporter } from 'three/addons/exporters/OBJExporter.js';
import { CircuitComponent, CircuitConnection } from '../types/circuit';
import { ImportedCadModel } from '../core/cad/types';
import {
  DIGITAL_TYPES,
  ELECTRICAL_TYPES,
  findPortOnComponent,
} from '../symbols/catalog';
import {
  ComponentRig3D,
  ConnectionTube3D,
  buildComponentAssembly3D,
  buildConnectionTube3D,
} from '../components/digitalTwin/componentBuilders';
import {
  ImportedCadRig3D,
  buildImportedCadAssembly3D,
} from '../components/digitalTwin/cadMeshBuilder';
import {
  TwinMaterialLibrary,
  createCylinderMaterialRecord,
  createTwinMaterialLibrary,
} from '../components/digitalTwin/materials';
import {
  sanitizeDownloadFilename,
  triggerBinaryDownload,
  triggerTextDownload,
} from './download';

export type Model3DExportFormat = 'glb' | 'gltf' | 'stl' | 'obj';

export interface Exported3DModelArtifact {
  format: Model3DExportFormat;
  filename: string;
  mimeType: string;
  data: ArrayBuffer | string;
  byteLength: number;
  meshCount: number;
}

export function sanitize3DModelFilename(
  baseName: string,
  format: Model3DExportFormat
): string {
  return sanitizeDownloadFilename(baseName, format, 'mechasim_3d_assembly');
}

function hasCanvas2dExportSupport(): boolean {
  if (typeof document === 'undefined') return false;
  try {
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    return Boolean(ctx && typeof canvas.toBlob === 'function');
  } catch {
    return false;
  }
}

function createExportSafeMaterialLibrary(): TwinMaterialLibrary {
  if (hasCanvas2dExportSupport()) {
    return createTwinMaterialLibrary(1, true);
  }

  const std = (color: number, metalness = 0.5, roughness = 0.4) =>
    new THREE.MeshStandardMaterial({ color, metalness, roughness });
  const phys = new THREE.MeshPhysicalMaterial({
    color: 0xdbeafe,
    metalness: 0.05,
    roughness: 0.12,
    transparent: true,
    opacity: 0.45,
  });
  const line = new THREE.LineBasicMaterial({ color: 0xef4444 });
  const dummyTex = new THREE.DataTexture(new Uint8Array([240, 244, 248, 255]), 1, 1);
  const cylinderMaterials = createCylinderMaterialRecord();

  const lib: TwinMaterialLibrary = {
    anodizedAluminum: std(0xa4b1c2, 0.85, 0.28),
    castIron: std(0x353e4d, 0.72, 0.62),
    darkSteel: std(0x222833, 0.78, 0.44),
    hardChrome: std(0xeaf0f7, 0.96, 0.08),
    hydraulicBlue: std(0x1e60ad, 0.35, 0.38),
    safetyAmber: std(0xd97706, 0.25, 0.42),
    brassFitting: std(0xc99c42, 0.9, 0.24),
    pneumaticCollet: std(0x0284c7, 0.18, 0.36),
    terminalRed: std(0xdc2626, 0.25, 0.34),
    terminalBlack: std(0x181c24, 0.22, 0.42),
    sinteredBronze: std(0xb07d44, 0.65, 0.72),
    matteRubber: std(0x1a1e26, 0.08, 0.86),
    polycarbonateGlass: phys,
    hydraulicOil: std(0xf59e0b, 0.1, 0.22),
    dinRailBody: std(0x2d3544, 0.15, 0.68),
    selectionAccent: std(0x38bdf8, 0.2, 0.3),
    collisionAccent: std(0xef4444, 0.15, 0.3),
    collisionWireMat: line,
    collisionMarkerMat: std(0xff2e2e, 0.1, 0.25),
    workbenchTop: std(0x1b2029, 0.42, 0.64),
    cylinderMaterials,
    gaugeDialTex: dummyTex as unknown as THREE.CanvasTexture,
    workbenchTex: dummyTex as unknown as THREE.CanvasTexture,
    dispose: () => {
      Object.values(lib).forEach((val) => {
        if (val && typeof (val as THREE.Material).dispose === 'function') {
          (val as THREE.Material).dispose();
        }
      });
      Object.values(cylinderMaterials).forEach((set) => {
        set.barrel.dispose();
        set.endCap.dispose();
        set.saddle.dispose();
      });
      dummyTex.dispose();
    },
  };
  return lib;
}

function isTextureDrawable(tex: THREE.Texture | null | undefined, allowCanvas: boolean): boolean {
  if (!tex || !tex.image || !allowCanvas) return false;
  const img = tex.image as { width?: number; height?: number; data?: unknown };
  if (typeof img.width === 'number' && typeof img.height === 'number') {
    if (img.width <= 0 || img.height <= 0) return false;
  }
  if (img.data !== undefined) {
    // Only allow RGBA DataTexture if canvas 2D ImageData works
    return typeof ImageData !== 'undefined';
  }
  return (
    (typeof HTMLCanvasElement !== 'undefined' && img instanceof HTMLCanvasElement) ||
    (typeof HTMLImageElement !== 'undefined' && img instanceof HTMLImageElement) ||
    (typeof OffscreenCanvas !== 'undefined' && img instanceof OffscreenCanvas) ||
    (typeof ImageBitmap !== 'undefined' && img instanceof ImageBitmap)
  );
}

function sanitizeMaterialForExport(
  sourceMat: THREE.Material,
  allowCanvas: boolean,
  ownedMaterials: THREE.Material[]
): THREE.Material {
  const std = sourceMat as THREE.MeshStandardMaterial & {
    map?: THREE.Texture | null;
    roughnessMap?: THREE.Texture | null;
    metalnessMap?: THREE.Texture | null;
    normalMap?: THREE.Texture | null;
    emissiveMap?: THREE.Texture | null;
    alphaMap?: THREE.Texture | null;
  };
  const needsSanitize =
    (std.map && !isTextureDrawable(std.map, allowCanvas)) ||
    (std.roughnessMap && !isTextureDrawable(std.roughnessMap, allowCanvas)) ||
    (std.metalnessMap && !isTextureDrawable(std.metalnessMap, allowCanvas)) ||
    (std.normalMap && !isTextureDrawable(std.normalMap, allowCanvas)) ||
    (std.emissiveMap && !isTextureDrawable(std.emissiveMap, allowCanvas)) ||
    (std.alphaMap && !isTextureDrawable(std.alphaMap, allowCanvas));

  if (!needsSanitize) {
    return sourceMat;
  }

  const cloned = sourceMat.clone() as THREE.MeshStandardMaterial & {
    map?: THREE.Texture | null;
    roughnessMap?: THREE.Texture | null;
    metalnessMap?: THREE.Texture | null;
    normalMap?: THREE.Texture | null;
    emissiveMap?: THREE.Texture | null;
    alphaMap?: THREE.Texture | null;
  };
  if (cloned.map && !isTextureDrawable(cloned.map, allowCanvas)) cloned.map = null;
  if (cloned.roughnessMap && !isTextureDrawable(cloned.roughnessMap, allowCanvas)) cloned.roughnessMap = null;
  if (cloned.metalnessMap && !isTextureDrawable(cloned.metalnessMap, allowCanvas)) cloned.metalnessMap = null;
  if (cloned.normalMap && !isTextureDrawable(cloned.normalMap, allowCanvas)) cloned.normalMap = null;
  if (cloned.emissiveMap && !isTextureDrawable(cloned.emissiveMap, allowCanvas)) cloned.emissiveMap = null;
  if (cloned.alphaMap && !isTextureDrawable(cloned.alphaMap, allowCanvas)) cloned.alphaMap = null;
  cloned.needsUpdate = true;
  ownedMaterials.push(cloned);
  return cloned;
}

function isObjectAndAncestorsVisible(obj: THREE.Object3D): boolean {
  let cur: THREE.Object3D | null = obj;
  while (cur) {
    if (!cur.visible) return false;
    if (cur.userData?.isHelperOverlay || cur.userData?.isGizmo) return false;
    cur = cur.parent;
  }
  return true;
}

function computeAssemblySchematicCenter(components: CircuitComponent[]): {
  centerX: number;
  centerY: number;
} {
  if (components.length === 0) return { centerX: 0, centerY: 0 };
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const c of components) {
    minX = Math.min(minX, c.x);
    maxX = Math.max(maxX, c.x + c.width);
    minY = Math.min(minY, c.y);
    maxY = Math.max(maxY, c.y + c.height);
  }
  return {
    centerX: (minX + maxX) / 2,
    centerY: (minY + maxY) / 2,
  };
}

/**
 * Extracts a clean, helper-free `THREE.Group` with world transforms baked onto cloned meshes,
 * excluding selection halos, collision bounding boxes, transform gizmos, and sprites.
 */
export function buildExportableGroupFromObject3D(
  roots: THREE.Object3D | THREE.Object3D[],
  groupName = 'MechaSim_Assembly'
): {
  group: THREE.Group;
  meshCount: number;
  dispose: () => void;
} {
  const rootList = Array.isArray(roots) ? roots : [roots];
  const exportGroup = new THREE.Group();
  exportGroup.name = groupName;

  const ownedGeometries: THREE.BufferGeometry[] = [];
  const ownedMaterials: THREE.Material[] = [];
  const allowCanvas = hasCanvas2dExportSupport();
  const pos = new THREE.Vector3();
  const quat = new THREE.Quaternion();
  const scale = new THREE.Vector3();
  let meshCount = 0;
  const fallbackLineMeshes: THREE.LineSegments[] = [];

  for (const root of rootList) {
    root.updateMatrixWorld(true);
    root.traverse((obj) => {
      if ((obj as THREE.Sprite).isSprite) return;
      if (!isObjectAndAncestorsVisible(obj)) return;

      const mesh = obj as THREE.Mesh;
      if (mesh.isMesh && mesh.geometry) {
        const posAttr = mesh.geometry.getAttribute('position');
        if (!posAttr || posAttr.count === 0) return;

        const geo = mesh.geometry.clone();
        if (!geo.getAttribute('normal')) {
          geo.computeVertexNormals();
        }
        ownedGeometries.push(geo);

        const nextMat = Array.isArray(mesh.material)
          ? mesh.material.map((m) => sanitizeMaterialForExport(m, allowCanvas, ownedMaterials))
          : sanitizeMaterialForExport(mesh.material, allowCanvas, ownedMaterials);

        const clonedMesh = new THREE.Mesh(geo, nextMat);
        mesh.matrixWorld.decompose(pos, quat, scale);
        clonedMesh.position.copy(pos);
        clonedMesh.quaternion.copy(quat);
        clonedMesh.scale.copy(scale);
        clonedMesh.name =
          mesh.name ||
          (typeof mesh.userData?.compId === 'string'
            ? `${mesh.userData.compId}_${meshCount + 1}`
            : typeof mesh.userData?.cadId === 'string'
              ? `${mesh.userData.cadId}_${meshCount + 1}`
              : `Part_${meshCount + 1}`);
        exportGroup.add(clonedMesh);
        meshCount += 1;
        return;
      }

      const lineSegs = obj as THREE.LineSegments;
      if (lineSegs.isLineSegments && lineSegs.geometry) {
        const posAttr = lineSegs.geometry.getAttribute('position');
        if (posAttr && posAttr.count >= 2) {
          fallbackLineMeshes.push(lineSegs);
        }
      }
    });
  }

  // If the scene only contains wireframe CAD curves (e.g. DXF/IGES with zero triangles), preserve lines
  if (meshCount === 0 && fallbackLineMeshes.length > 0) {
    for (const segs of fallbackLineMeshes) {
      const geo = segs.geometry.clone();
      ownedGeometries.push(geo);
      const clonedLine = new THREE.LineSegments(geo, segs.material);
      segs.matrixWorld.decompose(pos, quat, scale);
      clonedLine.position.copy(pos);
      clonedLine.quaternion.copy(quat);
      clonedLine.scale.copy(scale);
      clonedLine.name = segs.name || `Wireframe_${exportGroup.children.length + 1}`;
      exportGroup.add(clonedLine);
    }
  }

  return {
    group: exportGroup,
    meshCount,
    dispose: () => {
      ownedGeometries.forEach((g) => g.dispose());
      ownedMaterials.forEach((m) => m.dispose());
    },
  };
}

export function buildHeadlessDigitalTwinExportGroup(params: {
  components: CircuitComponent[];
  connections: CircuitConnection[];
  cadModels?: ImportedCadModel[];
  groupName?: string;
}): {
  group: THREE.Group;
  meshCount: number;
  dispose: () => void;
} {
  const { components, connections, cadModels = [], groupName = 'MechaSim_DigitalTwin' } = params;
  const mats = createExportSafeMaterialLibrary();
  const tempRoot = new THREE.Group();
  const rigs: ComponentRig3D[] = [];
  const tubes: ConnectionTube3D[] = [];
  const cadRigs: ImportedCadRig3D[] = [];
  const rigMap = new Map<string, ComponentRig3D>();
  const compMap = new Map(components.map((c) => [c.id, c]));

  const { centerX, centerY } = computeAssemblySchematicCenter(components);
  for (const comp of components) {
    const rig = buildComponentAssembly3D(comp, centerX, centerY, mats);
    tempRoot.add(rig.root);
    rigs.push(rig);
    rigMap.set(comp.id, rig);
  }

  for (const conn of connections) {
    const fromRig = rigMap.get(conn.from_component);
    const toRig = rigMap.get(conn.to_component);
    const fc = compMap.get(conn.from_component);
    const tc = compMap.get(conn.to_component);
    if (!fromRig || !toRig || !fc || !tc) continue;
    const fp = findPortOnComponent(fc, conn.from_port);
    const tp = findPortOnComponent(tc, conn.to_port);
    const isDig = DIGITAL_TYPES.has(fc.type) || DIGITAL_TYPES.has(tc.type);
    const isElec = ELECTRICAL_TYPES.has(fc.type) || ELECTRICAL_TYPES.has(tc.type);
    const tube = buildConnectionTube3D(
      conn,
      fromRig,
      toRig,
      isElec,
      isDig,
      fp?.label ?? conn.from_port,
      tp?.label ?? conn.to_port
    );
    tempRoot.add(tube.mesh);
    tubes.push(tube);
  }

  for (const model of cadModels) {
    if (!model.visible) continue;
    const cr = buildImportedCadAssembly3D(model, mats);
    tempRoot.add(cr.root);
    cadRigs.push(cr);
  }

  const clean = buildExportableGroupFromObject3D(tempRoot, groupName);

  // Clean up temporary source rigs now that clean export clones exist
  for (const r of rigs) {
    r.root.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh || (obj as THREE.LineSegments).isLineSegments) {
        (obj as THREE.Mesh).geometry.dispose();
      }
    });
    r.ownedMaterials.forEach((m) => m.dispose());
    r.lcdTexture?.dispose();
    r.ownedTextures?.forEach((t) => t.dispose());
  }
  for (const t of tubes) {
    t.mesh.geometry.dispose();
    t.material.dispose();
  }
  for (const cr of cadRigs) {
    cr.root.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh || (obj as THREE.LineSegments).isLineSegments) {
        (obj as THREE.Mesh).geometry.dispose();
      }
    });
    cr.ownedMaterials.forEach((m) => m.dispose());
  }
  mats.dispose();

  return clean;
}

export function buildExportGroupFromCadModel(model: ImportedCadModel): {
  group: THREE.Group;
  meshCount: number;
  dispose: () => void;
} {
  const mats = createExportSafeMaterialLibrary();
  const rig = buildImportedCadAssembly3D(
    { ...model, visible: true },
    mats
  );
  const clean = buildExportableGroupFromObject3D(rig.root, model.name || 'CAD_Model');

  rig.root.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh || (obj as THREE.LineSegments).isLineSegments) {
      (obj as THREE.Mesh).geometry.dispose();
    }
  });
  rig.ownedMaterials.forEach((m) => m.dispose());
  mats.dispose();

  return clean;
}

export async function serializeObject3DToFormat(
  root: THREE.Object3D,
  baseName: string,
  format: Model3DExportFormat
): Promise<Exported3DModelArtifact> {
  const filename = sanitize3DModelFilename(baseName, format);
  let meshCount = 0;
  root.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh) meshCount += 1;
  });

  if (format === 'glb') {
    const exporter = new GLTFExporter();
    const res = await exporter.parseAsync(root, {
      binary: true,
      onlyVisible: true,
    });
    if (!(res instanceof ArrayBuffer)) {
      throw new Error('GLTFExporter did not produce binary GLB ArrayBuffer output.');
    }
    return {
      format,
      filename,
      mimeType: 'model/gltf-binary',
      data: res,
      byteLength: res.byteLength,
      meshCount,
    };
  }

  if (format === 'gltf') {
    const exporter = new GLTFExporter();
    const res = await exporter.parseAsync(root, {
      binary: false,
      onlyVisible: true,
    });
    const text =
      typeof res === 'string' ? res : JSON.stringify(res, null, 2);
    return {
      format,
      filename,
      mimeType: 'model/gltf+json',
      data: text,
      byteLength: new TextEncoder().encode(text).byteLength,
      meshCount,
    };
  }

  if (format === 'stl') {
    const exporter = new STLExporter();
    const view = exporter.parse(root, { binary: true });
    const bytes = new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
    const buffer = bytes.slice().buffer;
    return {
      format,
      filename,
      mimeType: 'model/stl',
      data: buffer,
      byteLength: buffer.byteLength,
      meshCount,
    };
  }

  const exporter = new OBJExporter();
  const objText = exporter.parse(root);
  return {
    format: 'obj',
    filename,
    mimeType: 'text/plain;charset=utf-8',
    data: objText,
    byteLength: new TextEncoder().encode(objText).byteLength,
    meshCount,
  };
}

export async function exportLiveSceneTo3DModel(
  roots: THREE.Object3D | THREE.Object3D[],
  baseName: string,
  format: Model3DExportFormat
): Promise<Exported3DModelArtifact> {
  const built = buildExportableGroupFromObject3D(roots, baseName || 'MechaSim_3D');
  try {
    if (built.group.children.length === 0) {
      throw new Error('No 3D meshes are currently in the scene to export.');
    }
    return await serializeObject3DToFormat(built.group, baseName, format);
  } finally {
    built.dispose();
  }
}

export async function exportCircuitAssemblyTo3DModel(
  params: {
    components: CircuitComponent[];
    connections: CircuitConnection[];
    cadModels?: ImportedCadModel[];
    circuitName: string;
  },
  format: Model3DExportFormat
): Promise<Exported3DModelArtifact> {
  const built = buildHeadlessDigitalTwinExportGroup({
    components: params.components,
    connections: params.connections,
    cadModels: params.cadModels,
    groupName: params.circuitName || 'MechaSim_Assembly',
  });
  try {
    if (built.group.children.length === 0) {
      throw new Error('Add components or import a CAD model before exporting a 3D model.');
    }
    return await serializeObject3DToFormat(built.group, params.circuitName, format);
  } finally {
    built.dispose();
  }
}

export async function exportCadModelTo3DModel(
  model: ImportedCadModel,
  format: Model3DExportFormat
): Promise<Exported3DModelArtifact> {
  const built = buildExportGroupFromCadModel(model);
  try {
    if (built.group.children.length === 0) {
      throw new Error(`CAD model "${model.name}" contains no exportable 3D geometry.`);
    }
    const baseName = model.name.replace(/\.[^.]+$/, '') || 'cad_model';
    return await serializeObject3DToFormat(built.group, baseName, format);
  } finally {
    built.dispose();
  }
}

export function downloadExported3DModel(artifact: Exported3DModelArtifact): boolean {
  if (typeof artifact.data === 'string') {
    return triggerTextDownload(artifact.data, artifact.filename, artifact.mimeType);
  }
  return triggerBinaryDownload(artifact.data, artifact.filename, artifact.mimeType);
}
