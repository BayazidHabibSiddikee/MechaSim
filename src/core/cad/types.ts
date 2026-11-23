export type CadSourceApp = 'freecad' | 'fusion360' | 'solidworks' | 'exchange';

export type CadFormat =
  | 'fcstd'
  | 'f3d'
  | 'f3z'
  | 'sldprt'
  | 'sldasm'
  | 'slddrw'
  | 'step'
  | 'iges'
  | 'stl'
  | 'obj'
  | 'gltf'
  | 'glb'
  | '3mf'
  | 'dxf';

export type CadUnitSystem = 'auto' | 'mm' | 'cm' | 'm' | 'in';

export type CadMaterialFinish =
  | 'cad_original'
  | 'machined_steel'
  | 'anodized_aluminum'
  | 'cast_iron'
  | 'hydraulic_blue'
  | 'brass';

export type CadKinematicLink = 'static' | 'cylinder_rod' | 'motor_rotor' | 'valve_spool';

export type CadGeometryFidelity =
  | 'exact_mesh'
  | 'step_brep_tessellated'
  | 'wireframe_2d'
  | 'parametric_envelope';

export interface CadAssemblyNode {
  id: string;
  name: string;
  type: string;
  children?: CadAssemblyNode[];
  dimensionsMm?: [number, number, number];
}

export interface CadBoundingBox {
  min: [number, number, number];
  max: [number, number, number];
  size: [number, number, number];
}

export interface CadMeshGeometryData {
  name: string;
  /** Flat XYZ triangle vertex positions (length = 9 * triangleCount) */
  positions: number[];
  /** Optional flat XYZ vertex normals */
  normals?: number[];
  /** Optional flat XYZ line segment pairs for CAD wireframe/B-Rep edges */
  edgePositions?: number[];
  colorHex?: string;
}

export interface CadTransform {
  x: number;
  y: number;
  z: number;
  rx: number; // degrees
  ry: number; // degrees
  rz: number; // degrees
  scale: number;
}

export interface CadMetadata {
  software: string;
  version?: string;
  author?: string;
  schema?: string;
  originalUnits?: string;
  partCount: number;
  triangleCount: number;
  edgeCount: number;
  boundingBox: CadBoundingBox;
  archiveEntries?: string[];
  notes: string[];
  previewDataUrl?: string;
}

export interface ImportedCadModel {
  id: string;
  name: string;
  fileName: string;
  sourceApp: CadSourceApp;
  format: CadFormat;
  fidelity: CadGeometryFidelity;
  fileSize: number;
  importedAt: string;
  metadata: CadMetadata;
  assemblyTree: CadAssemblyNode[];
  meshes: CadMeshGeometryData[];
  transform: CadTransform;
  unitSystem: CadUnitSystem;
  materialFinish: CadMaterialFinish;
  wireframeOverlay: boolean;
  visible: boolean;
  linkedComponentId: string | null;
  kinematicLink: CadKinematicLink;
}

export const SUPPORTED_CAD_EXTENSIONS = [
  '.fcstd',
  '.f3d',
  '.f3z',
  '.sldprt',
  '.sldasm',
  '.slddrw',
  '.step',
  '.stp',
  '.iges',
  '.igs',
  '.stl',
  '.obj',
  '.gltf',
  '.glb',
  '.3mf',
  '.dxf',
] as const;

export const CAD_ACCEPT_STRING = SUPPORTED_CAD_EXTENSIONS.join(',');

export function detectCadFormat(fileName: string): { format: CadFormat; sourceApp: CadSourceApp } | null {
  const lower = fileName.toLowerCase();
  if (lower.endsWith('.fcstd')) return { format: 'fcstd', sourceApp: 'freecad' };
  if (lower.endsWith('.f3d')) return { format: 'f3d', sourceApp: 'fusion360' };
  if (lower.endsWith('.f3z')) return { format: 'f3z', sourceApp: 'fusion360' };
  if (lower.endsWith('.sldprt')) return { format: 'sldprt', sourceApp: 'solidworks' };
  if (lower.endsWith('.sldasm')) return { format: 'sldasm', sourceApp: 'solidworks' };
  if (lower.endsWith('.slddrw')) return { format: 'slddrw', sourceApp: 'solidworks' };
  if (lower.endsWith('.step') || lower.endsWith('.stp')) return { format: 'step', sourceApp: 'exchange' };
  if (lower.endsWith('.iges') || lower.endsWith('.igs')) return { format: 'iges', sourceApp: 'exchange' };
  if (lower.endsWith('.stl')) return { format: 'stl', sourceApp: 'exchange' };
  if (lower.endsWith('.obj')) return { format: 'obj', sourceApp: 'exchange' };
  if (lower.endsWith('.glb')) return { format: 'glb', sourceApp: 'exchange' };
  if (lower.endsWith('.gltf')) return { format: 'gltf', sourceApp: 'exchange' };
  if (lower.endsWith('.3mf')) return { format: '3mf', sourceApp: 'exchange' };
  if (lower.endsWith('.dxf')) return { format: 'dxf', sourceApp: 'exchange' };
  return null;
}

export function isCadFileName(fileName: string): boolean {
  return detectCadFormat(fileName) !== null;
}

export function computeMeshesBoundingBox(meshes: CadMeshGeometryData[]): CadBoundingBox {
  let minX = Infinity;
  let minY = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let maxZ = -Infinity;

  const visit = (arr?: number[]) => {
    if (!arr) return;
    for (let i = 0; i + 2 < arr.length; i += 3) {
      const x = arr[i];
      const y = arr[i + 1];
      const z = arr[i + 2];
      if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) continue;
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (z < minZ) minZ = z;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
      if (z > maxZ) maxZ = z;
    }
  };

  for (const m of meshes) {
    visit(m.positions);
    visit(m.edgePositions);
  }

  if (!Number.isFinite(minX)) {
    return { min: [0, 0, 0], max: [0, 0, 0], size: [0, 0, 0] };
  }

  return {
    min: [minX, minY, minZ],
    max: [maxX, maxY, maxZ],
    size: [maxX - minX, maxY - minY, maxZ - minZ],
  };
}
