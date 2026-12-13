import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  AlertTriangle,
  Box,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Compass,
  Crosshair,
  FileBox,
  Flame,
  Grid3x3,
  Layers,
  Move,
  Orbit,
  Palette,
  Plus,
  RotateCcw,
  RotateCw,
  Search,
  ShieldAlert,
  Trash2,
  X,
} from 'lucide-react';
import {
  CircuitComponent,
  CircuitConnection,
  SimMode,
  SimulationSnapshot,
  ToolId,
} from '../../types/circuit';
import {
  DIGITAL_TYPES,
  ELECTRICAL_TYPES,
  findPortOnComponent,
  isActuatable,
} from '../../symbols/catalog';
import { ImportedCadModel } from '../../core/cad/types';
import { soundFX } from '../../utils/sound';
import {
  ComponentHeatStress,
  ConnectionHeatStress,
  HeatMapConfig,
  HeatMapFocus,
  HeatSeverity,
  collectTopStressComponents,
  countComponentsBySeverity,
  evaluateComponentHeatStress,
  evaluateConnectionHeatStress,
} from '../../utils/heatMap';
import { HeatMapLegendOverlay } from '../HeatMapLegendOverlay';
import {
  BREADBOARD_MATERIAL_OPTIONS,
  BreadboardMaterialId,
  CYLINDER_MATERIAL_OPTIONS,
  CylinderMaterialId,
  LEAD_FINISH_OPTIONS,
  LeadFinishId,
  TwinMaterialLibrary,
  WORKBENCH_MATERIAL_OPTIONS,
  WorkbenchMaterialId,
  applyBreadboardSurfaceMaterial,
  applyLeadFinishMaterial,
  applyWorkbenchSurfaceMaterial,
  createTwinMaterialLibrary,
  resolveCylinderMaterialId,
} from './materials';
import {
  BREADBOARD_ALL_ROWS,
  HARDWARE_COMPONENTS_CATALOG,
  HARDWARE_COMPONENT_CATEGORIES,
  HardwareComponentCategory,
  PlacedBreadboardPart,
  createBreadboardPlacement,
  filterHardwareParts,
  findNextAvailableBreadboardSlot,
  getHardwarePartSpec,
} from '../../data/hardwareComponentsCatalog';
import {
  BREADBOARD_SURFACE_Y,
  buildBreadboardPartMesh3D,
  disposeBreadboardPartGroup,
  worldXZToBreadboardCoord,
} from './breadboard3dBuilder';
import {
  ComponentRig3D,
  ConnectionTube3D,
  PortAnchor3D,
  WORLD_SCALE,
  applyCylinderMaterial3D,
  applyPistonRodExtension,
  applyRigThermalVisuals,
  buildComponentAssembly3D,
  buildConnectionTubeFromWorldAnchors,
  computeWorldPortEndpoint,
  resolveIndicatorColorHex,
  resolveWorldPortAnchor,
  schematicToWorldXZ,
  updateConnectionTubeFromWorldAnchors,
  updateRigLcdReadout,
  updateRigMultiLineDisplay,
  updateRigOledCameraFrame,
  worldXZToSchematicXY,
} from './componentBuilders';
import {
  ImportedCadRig3D,
  buildImportedCadAssembly3D,
} from './cadMeshBuilder';
import {
  CollisionIssue3D,
  detectDigitalTwinCollisions,
} from './collisionDetection';
import { AssetBrowserModal } from './3dAssetBrowserModal';
import { cameraStreamBus } from '../../engine/cameraStreamBus';

export interface DigitalTwinViewProps {
  components: CircuitComponent[];
  connections: CircuitConnection[];
  cadModels?: ImportedCadModel[];
  selectedCompId: string | null;
  selectedCadId?: string | null;
  activeTool?: ToolId;
  simSnapshot: SimulationSnapshot | null;
  simRunning: boolean;
  simMode?: SimMode;
  heatMapEnabled?: boolean;
  heatMapFocus?: HeatMapFocus;
  heatMapConfig?: HeatMapConfig;
  onToggleHeatMap?: () => void;
  onChangeHeatMapFocus?: (focus: HeatMapFocus) => void;
  onSelectComp: (id: string | null) => void;
  onSelectCad?: (id: string | null) => void;
  onToggleActuation: (id: string) => void;
  onStatus?: (message: string) => void;
  onOpenCadImport?: () => void;
  onMoveCompLive?: (id: string, x: number, y: number) => void;
  onCommitMove?: (id: string, oldX: number, oldY: number, newX: number, newY: number) => void;
  onRotateComp?: (id: string) => void;
  onUpdateCadTransform?: (cadId: string, transform: ImportedCadModel['transform']) => void;
  onUpdateComponentProperties?: (compId: string, patch: Record<string, any>) => void;
  spiceProbeMode?: boolean;
  onSpiceProbeComp?: (compId: string) => void;
  onSpiceProbeConn?: (connId: string) => void;
}

export interface DigitalTwinClickOutcome {
  actuateCompId: string | null;
  selectCompId: string | null | undefined;
  selectCadId: string | null | undefined;
}

export function resolveDigitalTwinClickAction(params: {
  activeTool: ToolId;
  picked: { compId: string | null; cadId: string | null };
  components: CircuitComponent[];
}): DigitalTwinClickOutcome {
  const { activeTool, picked, components } = params;
  if (activeTool === 'toggle') {
    if (picked.compId) {
      const comp = components.find((c) => c.id === picked.compId);
      if (comp && isActuatable(comp.type)) {
        return { actuateCompId: comp.id, selectCompId: undefined, selectCadId: undefined };
      }
    }
    return { actuateCompId: null, selectCompId: undefined, selectCadId: undefined };
  }
  if (activeTool === 'select' && picked.compId) {
    const comp = components.find((c) => c.id === picked.compId);
    if (comp && isActuatable(comp.type)) {
      return { actuateCompId: comp.id, selectCompId: comp.id, selectCadId: null };
    }
  }
  if (picked.cadId) {
    return { actuateCompId: null, selectCompId: null, selectCadId: picked.cadId };
  }
  return { actuateCompId: null, selectCompId: picked.compId, selectCadId: null };
}

/**
 * Live tracked world-space 3D coordinate & outward exit normal for a single component port.
 */
export interface TrackedWorldPortAnchor {
  compId: string;
  portLabel: string;
  portKey: string;
  /** Exact 3D world-space coordinate of the port fitting tip */
  worldPos: THREE.Vector3;
  /** Exact 3D world-space unit outward exit vector of the port fitting */
  worldDir: THREE.Vector3;
}

/**
 * World-space port-anchor mapping system for the 3D Digital Twin scene.
 *
 * Tracks the exact 3D world-space coordinates and outward normals of every port on every
 * component rig, caches each rig's 4x4 `matrixWorld` to detect any movement, rotation, or
 * elevation change, and serves exact world-space endpoints to the 3D hose renderer so hoses
 * remain strictly connected to their true physical ports at all times.
 */
export class WorldPortAnchorTracker {
  private readonly anchorsByKey = new Map<string, TrackedWorldPortAnchor>();
  private readonly compAnchors = new Map<string, TrackedWorldPortAnchor[]>();
  private readonly rigMatrixCache = new Map<string, Float32Array>();

  public clear(): void {
    this.anchorsByKey.clear();
    this.compAnchors.clear();
    this.rigMatrixCache.clear();
  }

  public removeComponent(compId: string): void {
    const existing = this.compAnchors.get(compId);
    if (existing) {
      for (const entry of existing) {
        this.anchorsByKey.delete(`${compId}::${entry.portLabel}`);
        this.anchorsByKey.delete(`${compId}::${entry.portKey}`);
      }
      this.compAnchors.delete(compId);
    }
    this.rigMatrixCache.delete(compId);
  }

  /**
   * Synchronizes all port world coordinates for a single component rig if its `matrixWorld`
   * has changed since the previous sync (or when `force === true`).
   * Returns `true` when the component moved, rotated, or was newly registered.
   */
  public syncRig(rig: ComponentRig3D, force = false): boolean {
    rig.root.updateMatrixWorld(true);
    const elems = rig.root.matrixWorld.elements;
    let cached = this.rigMatrixCache.get(rig.compId);

    if (!force && cached) {
      let identical = true;
      for (let i = 0; i < 16; i++) {
        if (Math.abs(cached[i] - elems[i]) > 1e-6) {
          identical = false;
          break;
        }
      }
      if (identical) return false;
    }

    if (!cached) {
      cached = new Float32Array(16);
      this.rigMatrixCache.set(rig.compId, cached);
    }
    cached.set(elems);

    // Refresh tracked world anchors for every port on this rig
    const prev = this.compAnchors.get(rig.compId);
    if (prev) {
      for (const entry of prev) {
        this.anchorsByKey.delete(`${rig.compId}::${entry.portLabel}`);
        this.anchorsByKey.delete(`${rig.compId}::${entry.portKey}`);
      }
    }

    const entries: TrackedWorldPortAnchor[] = [];
    if (rig.portMap && rig.portMap.portList.length > 0) {
      for (const spec of rig.portMap.portList) {
        const world = computeWorldPortEndpoint(spec.tipPos, spec.outwardDir, rig.root.matrixWorld);
        const entry: TrackedWorldPortAnchor = {
          compId: rig.compId,
          portLabel: spec.label,
          portKey: spec.key,
          worldPos: world.pos,
          worldDir: world.dir,
        };
        entries.push(entry);
        this.anchorsByKey.set(`${rig.compId}::${spec.label}`, entry);
        this.anchorsByKey.set(`${rig.compId}::${spec.key}`, entry);
      }
    } else {
      const seenLabels = new Set<string>();
      for (const [k, local] of Object.entries(rig.portAnchors)) {
        const label = k.includes(':') ? k.split(':').pop() ?? k : k;
        if (seenLabels.has(label)) continue;
        seenLabels.add(label);
        const world = computeWorldPortEndpoint(local.pos, local.dir, rig.root.matrixWorld);
        const entry: TrackedWorldPortAnchor = {
          compId: rig.compId,
          portLabel: label,
          portKey: k,
          worldPos: world.pos,
          worldDir: world.dir,
        };
        entries.push(entry);
        this.anchorsByKey.set(`${rig.compId}::${label}`, entry);
        this.anchorsByKey.set(`${rig.compId}::${k}`, entry);
      }
    }

    this.compAnchors.set(rig.compId, entries);
    return true;
  }

  /**
   * Synchronizes all component rigs in the scene and returns the set of component IDs whose
   * world-space port coordinates changed (due to translation, rotation, or explode lift).
   */
  public syncAllRigs(rigs: ComponentRig3D[], force = false): Set<string> {
    const dirtyCompIds = new Set<string>();
    for (const rig of rigs) {
      if (this.syncRig(rig, force)) {
        dirtyCompIds.add(rig.compId);
      }
    }
    return dirtyCompIds;
  }

  /**
   * Looks up the tracked 3D world-space `{ pos, dir }` for a specific component port.
   * Accepts port label (`'A'`), canonical key (`'bottom:A'`), or unambiguous side (`'bottom'`).
   */
  public getWorldPortAnchor(
    compId: string,
    portRef: string,
    fallbackRig?: ComponentRig3D
  ): PortAnchor3D | null {
    const direct = this.anchorsByKey.get(`${compId}::${portRef}`);
    if (direct) {
      return { pos: direct.worldPos.clone(), dir: direct.worldDir.clone() };
    }

    if (portRef.includes(':')) {
      const suffix = portRef.split(':').pop();
      if (suffix) {
        const bySuffix = this.anchorsByKey.get(`${compId}::${suffix}`);
        if (bySuffix) {
          return { pos: bySuffix.worldPos.clone(), dir: bySuffix.worldDir.clone() };
        }
      }
    }

    // Unambiguous side lookup (e.g. legacy `'top'` on a single-top-port component)
    const compList = this.compAnchors.get(compId);
    if (compList) {
      const bySide = compList.filter((e) => e.portKey.startsWith(`${portRef}:`));
      if (bySide.length === 1) {
        return { pos: bySide[0].worldPos.clone(), dir: bySide[0].worldDir.clone() };
      }
    }

    if (fallbackRig) {
      return resolveWorldPortAnchor(fallbackRig, portRef);
    }
    return null;
  }

  /** Returns all live tracked world-space port anchors belonging to a component. */
  public getComponentPortAnchors(compId: string): TrackedWorldPortAnchor[] {
    return (this.compAnchors.get(compId) ?? []).map((e) => ({
      ...e,
      worldPos: e.worldPos.clone(),
      worldDir: e.worldDir.clone(),
    }));
  }

  /** Total number of distinct tracked ports across all components in the scene. */
  public getTrackedPortCount(): number {
    let count = 0;
    for (const list of this.compAnchors.values()) {
      count += list.length;
    }
    return count;
  }

  /**
   * Re-routes every hose/cable connected to any component in `dirtyCompIds` (or all tubes when
   * `dirtyCompIds` is omitted) using the exact live world-space coordinates stored in this map.
   * Returns the number of tubes whose 3D geometry was updated.
   */
  public syncTubes(
    tubes: ConnectionTube3D[],
    rigMap: Map<string, ComponentRig3D>,
    dirtyCompIds?: Set<string>
  ): number {
    let updated = 0;
    for (const tube of tubes) {
      if (
        dirtyCompIds &&
        !dirtyCompIds.has(tube.fromCompId) &&
        !dirtyCompIds.has(tube.toCompId)
      ) {
        continue;
      }
      const fromAnchor = this.getWorldPortAnchor(
        tube.fromCompId,
        tube.fromPortLabel,
        rigMap.get(tube.fromCompId)
      );
      const toAnchor = this.getWorldPortAnchor(
        tube.toCompId,
        tube.toPortLabel,
        rigMap.get(tube.toCompId)
      );
      if (fromAnchor && toAnchor) {
        updateConnectionTubeFromWorldAnchors(tube, fromAnchor, toAnchor);
        updated++;
      }
    }
    return updated;
  }
}

/**
 * Computes a structural fingerprint capturing circuit topology and mesh-sizing properties
 * (excluding component `x`, `y`, and `rotation`). When only component positions or rotations
 * change, `DigitalTwinView` updates rig transforms and tracked world port anchors in-place
 * without tearing down and rebuilding 3D GPU meshes.
 */
export function computeAssemblyStructureKey(
  components: CircuitComponent[],
  connections: CircuitConnection[]
): string {
  const compSig = components
    .map((c) => {
      const p = c.properties;
      return [
        c.id,
        c.type,
        c.width,
        c.height,
        p.bore ?? '',
        p.rodDiameter ?? p.rod_diameter ?? '',
        p.stroke ?? '',
        p.stages ?? '',
        p.rated_flow_lpm ?? '',
        p.flow_rate ?? '',
        p.pressure ?? '',
        p.pressure_max ?? '',
        p.displacement ?? '',
        p.volume ?? '',
        p.flow_max ?? '',
        p.power_kw ?? '',
        p.actuation ?? '',
        p.center_type ?? '',
        p.led_style ?? '',
        p.color ?? '',
      ].join(',');
    })
    .join(';');

  const connSig = connections
    .map((conn) => `${conn.id}:${conn.from_component}:${conn.from_port}->${conn.to_component}:${conn.to_port}`)
    .join(';');

  return `${compSig}||${connSig}`;
}

/**
 * Computes a structural fingerprint for imported CAD models excluding `transform`
 * so position, rotation, and scale edits update existing 3D CAD rigs in-place without
 * rebuilding GPU geometries.
 */
export function computeCadStructureKey(cadModels: ImportedCadModel[]): string {
  return cadModels
    .map((m) =>
      [
        m.id,
        m.visible ? '1' : '0',
        m.unitSystem,
        m.materialFinish,
        m.wireframeOverlay ? '1' : '0',
        m.meshes.length,
        m.meshes.reduce((acc, p) => acc + p.positions.length + (p.edgePositions?.length ?? 0), 0),
      ].join(',')
    )
    .join(';');
}

/** Computes the 2D schematic bounding center for grounding components onto the 3D optical bench. */
export function computeSchematicCenter(components: CircuitComponent[]): { centerX: number; centerY: number } {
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

export type CameraPresetId = 'front' | 'top' | 'iso' | 'side';

export interface CameraPresetSpec {
  id: CameraPresetId;
  label: string;
  description: string;
  /** Azimuthal angle around +Y from +Z toward +X (degrees, matching Three.js OrbitControls) */
  azimuthDeg: number;
  /** Polar angle down from +Y axis (degrees, matching Three.js OrbitControls) */
  polarDeg: number;
  /** Radial orbit distance from target (meters) */
  distance: number;
  pos: [number, number, number];
  target: [number, number, number];
}

export const CAMERA_PRESET_ORDER: ReadonlyArray<CameraPresetId> = ['front', 'top', 'iso', 'side'];

/**
 * Computes exact Cartesian camera position and look-at target from spherical OrbitControls
 * coordinates (`azimuthDeg` around +Y from +Z toward +X, `polarDeg` down from +Y, `distance`).
 */
export function computeCameraPresetPose(
  azimuthDeg: number,
  polarDeg: number,
  distance: number,
  target: [number, number, number]
): { pos: [number, number, number]; target: [number, number, number] } {
  const phi = THREE.MathUtils.degToRad(polarDeg);
  const theta = THREE.MathUtils.degToRad(azimuthDeg);
  const offset = new THREE.Vector3().setFromSphericalCoords(distance, phi, theta);
  return {
    pos: [target[0] + offset.x, target[1] + offset.y, target[2] + offset.z],
    target: [...target] as [number, number, number],
  };
}

function createCameraPreset(
  id: CameraPresetId,
  label: string,
  description: string,
  azimuthDeg: number,
  polarDeg: number,
  distance: number,
  target: [number, number, number]
): CameraPresetSpec {
  const pose = computeCameraPresetPose(azimuthDeg, polarDeg, distance, target);
  return {
    id,
    label,
    description,
    azimuthDeg,
    polarDeg,
    distance,
    pos: pose.pos,
    target: pose.target,
  };
}

export const CAMERA_PRESETS: Record<CameraPresetId, CameraPresetSpec> = {
  front: createCameraPreset(
    'front',
    'Front',
    'Front elevation view (0° azimuth)',
    0,
    82,
    9.4,
    [0, 0.55, 0]
  ),
  top: createCameraPreset(
    'top',
    'Top',
    'Top plan view (overhead layout)',
    0,
    0.5,
    11.2,
    [0, 0, 0]
  ),
  iso: createCameraPreset(
    'iso',
    'Isometric',
    'Isometric 3D CAD view (45° azimuth · 35° elevation)',
    45,
    54.7356,
    10.6,
    [0, 0.45, 0]
  ),
  side: createCameraPreset(
    'side',
    'Side',
    'Side elevation profile (90° azimuth)',
    90,
    82,
    9.6,
    [0, 0.55, 0]
  ),
};

/**
 * Applies a camera preset pose directly to a Three.js camera and OrbitControls-compatible target.
 */
export function applyCameraPresetToControls(
  camera: THREE.Camera,
  controls: { target: THREE.Vector3; update: () => void },
  presetId: CameraPresetId
): CameraPresetSpec {
  const spec = CAMERA_PRESETS[presetId];
  camera.position.set(...spec.pos);
  controls.target.set(...spec.target);
  controls.update();
  return spec;
}

// Reusable math objects (zero GC allocations inside render loop)
const _ndc = new THREE.Vector2();
const _targetCamPos = new THREE.Vector3();
const _targetLook = new THREE.Vector3();
const _colorLow = new THREE.Color(0x263040);
const _colorMid = new THREE.Color(0x0ea5e9);
const _colorHigh = new THREE.Color(0xf97316);
const _tmpColor = new THREE.Color();

function detectSoftwareWebGL(): boolean {
  try {
    const probe = document.createElement('canvas');
    const gl = probe.getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) ?? '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

function disposeObjectSubtree(group: THREE.Object3D, ownedMaterials: THREE.Material[]) {
  group.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh || (obj as THREE.LineSegments).isLineSegments) {
      (obj as THREE.Mesh).geometry.dispose();
    }
  });
  for (const m of ownedMaterials) {
    m.dispose();
  }
}

interface CollisionSummaryItem {
  id: string;
  kind: CollisionIssue3D['kind'];
  message: string;
  primaryCompId?: string;
}

export const DigitalTwinView: React.FC<DigitalTwinViewProps> = ({
  components,
  connections,
  cadModels = [],
  selectedCompId,
  selectedCadId = null,
  activeTool = 'select',
  simSnapshot,
  simRunning,
  simMode = 'master',
  heatMapEnabled,
  heatMapFocus,
  heatMapConfig,
  onToggleHeatMap,
  onChangeHeatMapFocus,
  onSelectComp,
  onSelectCad,
  onToggleActuation,
  onStatus,
  onOpenCadImport,
  onMoveCompLive,
  onCommitMove,
  onRotateComp,
  onUpdateCadTransform,
  onUpdateComponentProperties,
  spiceProbeMode = false,
  onSpiceProbeComp,
  onSpiceProbeConn,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  // Keep the 3D objects unobstructed on entry; show the floating controls on demand.
  const [dockOpen, setDockOpen] = useState(false);
  const [explodeFactor, setExplodeFactor] = useState(0);
  const [activePreset, setActivePreset] = useState<CameraPresetId | null>('iso');
  const [collisionEnabled, setCollisionEnabled] = useState(true);
  const [collisionIssues, setCollisionIssues] = useState<CollisionSummaryItem[]>([]);
  const [issuesDrawerOpen, setIssuesDrawerOpen] = useState(false);
  const [edit3dMode, setEdit3dMode] = useState<'inspect' | 'move'>('move');
  const [snap3d, setSnap3d] = useState(true);
  const [internalHeatEnabled, setInternalHeatEnabled] = useState(false);
  const [internalHeatFocus, setInternalHeatFocus] = useState<HeatMapFocus>('all');
  const [heatTierFilter, setHeatTierFilter] = useState<HeatSeverity | null>(null);
  const [hoveredHeatCompId, setHoveredHeatCompId] = useState<string | null>(null);
  const [heatLegendCollapsed, setHeatLegendCollapsed] = useState(false);
  const [assetBrowserOpen, setAssetBrowserOpen] = useState(false);
  const [breadboardMode, setBreadboardMode] = useState(false);
  const [showBreadboardLabels, setShowBreadboardLabels] = useState(true);
  const [targetRow, setTargetRow] = useState('E');
  const [targetCol, setTargetCol] = useState(15);
  const [breadboardSubTab, setBreadboardSubTab] = useState<'parts' | 'coords'>('parts');
  const [bbLibCategory, setBbLibCategory] = useState<'All' | HardwareComponentCategory>('All');
  const [bbLibSearch, setBbLibSearch] = useState('');
  const [placedBreadboardParts, setPlacedBreadboardParts] = useState<PlacedBreadboardPart[]>([]);
  const [draggingBbPartId, setDraggingBbPartId] = useState<string | null>(null);
  const [materialsPanelOpen, setMaterialsPanelOpen] = useState(false);
  const [breadboardMatId, setBreadboardMatId] = useState<BreadboardMaterialId>('classic_ivory');
  const [workbenchMatId, setWorkbenchMatId] = useState<WorkbenchMaterialId>('anodized_tslot');
  const [leadFinishId, setLeadFinishId] = useState<LeadFinishId>('tinned_silver');

  const isHeatEnabled = heatMapEnabled ?? internalHeatEnabled;
  const resolvedHeatFocus = heatMapFocus ?? internalHeatFocus;

  const handleToggleHeatMap = () => {
    if (onToggleHeatMap) onToggleHeatMap();
    else setInternalHeatEnabled((v) => !v);
  };

  const handleChangeHeatFocus = (focus: HeatMapFocus) => {
    if (onChangeHeatMapFocus) onChangeHeatMapFocus(focus);
    else setInternalHeatFocus(focus);
  };

  const heatAnalysis = useMemo(() => {
    const compMap: Record<string, ComponentHeatStress> = {};
    const connMap: Record<string, ConnectionHeatStress> = {};
    if (isHeatEnabled) {
      for (const comp of components) {
        compMap[comp.id] = evaluateComponentHeatStress(
          comp,
          simSnapshot?.componentStates[comp.id],
          simMode,
          resolvedHeatFocus,
          heatMapConfig
        );
      }
      for (const conn of connections) {
        connMap[conn.id] = evaluateConnectionHeatStress(
          conn,
          simSnapshot?.connectionStates[conn.id],
          simMode,
          resolvedHeatFocus,
          heatMapConfig
        );
      }
    }
    const severityCounts = countComponentsBySeverity(components, compMap);
    const topComponents = isHeatEnabled
      ? collectTopStressComponents(
          components,
          simSnapshot,
          simMode,
          resolvedHeatFocus,
          3,
          heatTierFilter,
          heatMapConfig
        )
      : [];
    return { compMap, connMap, severityCounts, topComponents };
  }, [
    isHeatEnabled,
    components,
    connections,
    simSnapshot,
    simMode,
    resolvedHeatFocus,
    heatMapConfig,
    heatTierFilter,
  ]);

  // Mutable refs so React prop updates never recreate the WebGL context
  const componentsRef = useRef(components);
  const connectionsRef = useRef(connections);
  const cadModelsRef = useRef(cadModels);
  const selectedCompIdRef = useRef(selectedCompId);
  const selectedCadIdRef = useRef(selectedCadId);
  const activeToolRef = useRef(activeTool);
  const simSnapshotRef = useRef(simSnapshot);
  const simRunningRef = useRef(simRunning);
  const explodeRef = useRef(explodeFactor);
  const collisionEnabledRef = useRef(collisionEnabled);
  const edit3dModeRef = useRef(edit3dMode);
  const snap3dRef = useRef(snap3d);
  const heatEnabledRef = useRef(isHeatEnabled);
  const heatAnalysisRef = useRef(heatAnalysis);
  const heatTierFilterRef = useRef(heatTierFilter);
  const hoveredHeatCompIdRef = useRef(hoveredHeatCompId);
  const breadboardModeRef = useRef(breadboardMode);
  const showBreadboardLabelsRef = useRef(showBreadboardLabels);
  const placedBreadboardPartsRef = useRef(placedBreadboardParts);
  const breadboardMatRef = useRef(breadboardMatId);
  const workbenchMatRef = useRef(workbenchMatId);
  const leadFinishRef = useRef(leadFinishId);
  const spiceProbeModeRef = useRef(spiceProbeMode);
  const benchCenterRef = useRef<{ centerX: number; centerY: number } | null>(null);
  const callbacksRef = useRef({
    onSelectComp,
    onSelectCad,
    onToggleActuation,
    onStatus,
    onMoveCompLive,
    onCommitMove,
    onRotateComp,
    onUpdateCadTransform,
    onSpiceProbeComp,
    onSpiceProbeConn,
  });

  componentsRef.current = components;
  connectionsRef.current = connections;
  cadModelsRef.current = cadModels;
  selectedCompIdRef.current = selectedCompId;
  selectedCadIdRef.current = selectedCadId;
  activeToolRef.current = activeTool;
  simSnapshotRef.current = simSnapshot;
  simRunningRef.current = simRunning;
  explodeRef.current = explodeFactor;
  collisionEnabledRef.current = collisionEnabled;
  edit3dModeRef.current = edit3dMode;
  snap3dRef.current = snap3d;
  heatEnabledRef.current = isHeatEnabled;
  heatAnalysisRef.current = heatAnalysis;
  heatTierFilterRef.current = heatTierFilter;
  hoveredHeatCompIdRef.current = hoveredHeatCompId;
  breadboardModeRef.current = breadboardMode;
  showBreadboardLabelsRef.current = showBreadboardLabels;
  placedBreadboardPartsRef.current = placedBreadboardParts;
  breadboardMatRef.current = breadboardMatId;
  workbenchMatRef.current = workbenchMatId;
  leadFinishRef.current = leadFinishId;
  spiceProbeModeRef.current = spiceProbeMode;
  callbacksRef.current = {
    onSelectComp,
    onSelectCad,
    onToggleActuation,
    onStatus,
    onMoveCompLive,
    onCommitMove,
    onRotateComp,
    onUpdateCadTransform,
    onSpiceProbeComp,
    onSpiceProbeConn,
  };

  // Imperative scene hooks exposed by the WebGL mount effect
  const syncAssemblyRef = useRef<(() => void) | null>(null);
  const syncCadRef = useRef<(() => void) | null>(null);
  const syncGizmoRef = useRef<(() => void) | null>(null);
  const syncBreadboardPartsRef = useRef<(() => void) | null>(null);
  const syncMaterialsRef = useRef<(() => void) | null>(null);
  const raycastBreadboardDropRef = useRef<
    ((clientX: number, clientY: number) => { row: (typeof BREADBOARD_ALL_ROWS)[number]; col: number } | null) | null
  >(null);
  const recenterBenchRef = useRef<(() => void) | null>(null);
  const requestRenderRef = useRef<(() => void) | null>(null);
  const evaluateCollisionsRef = useRef<(() => void) | null>(null);
  const activeDragRef = useRef<
    | { kind: 'comp'; compId: string; oldX: number; oldY: number }
    | { kind: 'cad'; cadId: string }
    | null
  >(null);
  const cameraGoalRef = useRef<{
    active: boolean;
    pos: [number, number, number];
    target: [number, number, number];
  }>({ active: false, pos: CAMERA_PRESETS.iso.pos, target: CAMERA_PRESETS.iso.target });
  const cameraDistanceScaleRef = useRef(1);

  // Stable single WebGLRenderer lifecycle
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareWebGL();
    const width = Math.max(1, container.clientWidth);
    const height = Math.max(1, container.clientHeight);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x11151c);
    scene.fog = new THREE.FogExp2(0x11151c, 0.032);

    const camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 120);
    const initialCameraScale = Math.max(1, Math.min(2.5, 1.3 / (width / height)));
    cameraDistanceScaleRef.current = initialCameraScale;
    const [initialTargetX, initialTargetY, initialTargetZ] = CAMERA_PRESETS.iso.target;
    camera.position.set(
      initialTargetX + (CAMERA_PRESETS.iso.pos[0] - initialTargetX) * initialCameraScale,
      initialTargetY + (CAMERA_PRESETS.iso.pos[1] - initialTargetY) * initialCameraScale,
      initialTargetZ + (CAMERA_PRESETS.iso.pos[2] - initialTargetZ) * initialCameraScale,
    );

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
    });
    renderer.setSize(width, height);
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.domElement.dataset.testid = 'digital-twin-canvas';
    renderer.domElement.dataset.cameraDistanceScale = String(initialCameraScale);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.1;
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(renderer.domElement);

    // Procedural Studio IBL Environment (RoomEnvironment via PMREMGenerator)
    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    const envTarget = pmremGenerator.fromScene(roomEnv, 0.04);
    scene.environment = envTarget.texture;
    roomEnv.dispose();
    pmremGenerator.dispose();

    // Shared PBR material library
    const maxAniso = renderer.capabilities.getMaxAnisotropy();
    const mats: TwinMaterialLibrary = createTwinMaterialLibrary(maxAniso, isSoftwareGl);

    // Balanced 3-point warm/cool industrial studio lighting rig
    const hemiLight = new THREE.HemisphereLight(0xbcd4f5, 0x1c2029, 0.65);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfff4e6, 1.85);
    keyLight.position.set(7.5, 11.5, 6.5);
    keyLight.castShadow = !isSoftwareGl;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.near = 1;
    keyLight.shadow.camera.far = 32;
    const d = 9.5;
    keyLight.shadow.camera.left = -d;
    keyLight.shadow.camera.right = d;
    keyLight.shadow.camera.top = d;
    keyLight.shadow.camera.bottom = -d;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.02;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x7dd3fc, 0.65);
    rimLight.position.set(-8, 6, -7);
    scene.add(rimLight);

    // Grounded Optical Hydraulic Test-Bench Platform (y = 0 top surface)
    const benchGroup = new THREE.Group();
    const benchTop = new THREE.Mesh(new THREE.BoxGeometry(15.5, 0.24, 10.5), mats.workbenchTop);
    benchTop.position.set(0, -0.12, 0);
    benchTop.receiveShadow = true;
    benchGroup.add(benchTop);

    const benchTrim = new THREE.Mesh(new THREE.BoxGeometry(15.72, 0.14, 10.72), mats.darkSteel);
    benchTrim.position.set(0, -0.26, 0);
    benchGroup.add(benchTrim);

    // Floor backdrop plane below test bench
    const floorMat = new THREE.MeshStandardMaterial({
      color: 0x0d1016,
      roughness: 0.9,
      metalness: 0.1,
    });
    const floorPlane = new THREE.Mesh(new THREE.PlaneGeometry(80, 80), floorMat);
    floorPlane.rotation.x = -Math.PI / 2;
    floorPlane.position.y = -0.35;
    benchGroup.add(floorPlane);
    scene.add(benchGroup);

    // Hardware Breadboard Surface Overlay (Pluggable 30-Col x 10-Row A–J Matrix + Red/Blue Power Rails)
    const breadboardSurfaceGroup = new THREE.Group();
    const bbSlabMat = new THREE.MeshStandardMaterial({
      color: 0xf8fafc,
      roughness: 0.45,
      metalness: 0.05,
    });
    const bbHoleMat = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      roughness: 0.8,
      metalness: 0.2,
    });
    const bbRailRedMat = new THREE.MeshStandardMaterial({
      color: 0xdc2626,
      metalness: 0.25,
      roughness: 0.34,
    });
    const bbRailBlueMat = new THREE.MeshStandardMaterial({
      color: 0x1e60ad,
      metalness: 0.35,
      roughness: 0.38,
    });
    const bbLeadMat = new THREE.MeshStandardMaterial({
      color: 0xdce3ec,
      metalness: 0.94,
      roughness: 0.18,
    });
    const bbSlab = new THREE.Mesh(new THREE.BoxGeometry(14.8, 0.06, 9.6), bbSlabMat);
    bbSlab.position.set(0, 0.03, 0);
    bbSlab.receiveShadow = true;
    breadboardSurfaceGroup.add(bbSlab);

    // Center DIP Channel Trench
    const trench = new THREE.Mesh(new THREE.BoxGeometry(14.8, 0.035, 0.45), bbHoleMat);
    trench.position.set(0, 0.048, 0);
    breadboardSurfaceGroup.add(trench);

    // Top & Bottom Power Rail Stripes (Red +VCC / Blue GND)
    const railRedTop = new THREE.Mesh(new THREE.BoxGeometry(14.2, 0.015, 0.08), bbRailRedMat);
    railRedTop.position.set(0, 0.062, -4.35);
    const railBlueTop = new THREE.Mesh(new THREE.BoxGeometry(14.2, 0.015, 0.08), bbRailBlueMat);
    railBlueTop.position.set(0, 0.062, -4.05);
    const railRedBot = new THREE.Mesh(new THREE.BoxGeometry(14.2, 0.015, 0.08), bbRailRedMat);
    railRedBot.position.set(0, 0.062, 4.05);
    const railBlueBot = new THREE.Mesh(new THREE.BoxGeometry(14.2, 0.015, 0.08), bbRailBlueMat);
    railBlueBot.position.set(0, 0.062, 4.35);
    breadboardSurfaceGroup.add(railRedTop, railBlueTop, railRedBot, railBlueBot);

    // Pluggable Coordinate Tie-Point Socket Grid (30 Columns x 10 Rows A–E and F–J)
    const holeGeo = new THREE.BoxGeometry(0.11, 0.016, 0.11);
    const rowZOffsets = [-3.2, -2.5, -1.8, -1.1, -0.4, 0.4, 1.1, 1.8, 2.5, 3.2];
    for (let col = 1; col <= 30; col++) {
      const colX = -6.96 + (col - 1) * 0.48;
      for (let r = 0; r < rowZOffsets.length; r++) {
        const hole = new THREE.Mesh(holeGeo, bbHoleMat);
        hole.position.set(colX, 0.062, rowZOffsets[r]);
        breadboardSurfaceGroup.add(hole);
      }
    }

    // 3D Row (A–E, F–J) and Column (1–30) Silkscreen Coordinate Labels Group
    const breadboardLabelsGroup = new THREE.Group();
    if (typeof document !== 'undefined') {
      const makeCoordLabelMesh = (text: string, w: number, h: number) => {
        const canvas = document.createElement('canvas');
        canvas.width = 64;
        canvas.height = 64;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.clearRect(0, 0, 64, 64);
          ctx.fillStyle = '#0f172a';
          ctx.font = 'bold 36px monospace';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(text, 32, 32);
        }
        const tex = new THREE.CanvasTexture(canvas);
        const mat = new THREE.MeshBasicMaterial({
          map: tex,
          transparent: true,
          depthWrite: false,
        });
        const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
        mesh.rotation.x = -Math.PI / 2;
        return mesh;
      };

      const rowNames = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J'];
      for (let r = 0; r < rowNames.length; r++) {
        const lblLeft = makeCoordLabelMesh(rowNames[r], 0.28, 0.28);
        lblLeft.position.set(-7.3, 0.064, rowZOffsets[r]);
        const lblRight = makeCoordLabelMesh(rowNames[r], 0.28, 0.28);
        lblRight.position.set(7.3, 0.064, rowZOffsets[r]);
        breadboardLabelsGroup.add(lblLeft, lblRight);
      }

      for (let col = 1; col <= 30; col++) {
        const colX = -6.96 + (col - 1) * 0.48;
        const colTop = makeCoordLabelMesh(String(col), 0.26, 0.26);
        colTop.position.set(colX, 0.064, -3.65);
        const colBot = makeCoordLabelMesh(String(col), 0.26, 0.26);
        colBot.position.set(colX, 0.064, 3.65);
        breadboardLabelsGroup.add(colTop, colBot);
      }
    }
    breadboardLabelsGroup.visible = showBreadboardLabelsRef.current;
    breadboardSurfaceGroup.add(breadboardLabelsGroup);
    const breadboardPartsGroup = new THREE.Group();
    breadboardSurfaceGroup.add(breadboardPartsGroup);
    breadboardSurfaceGroup.visible = breadboardModeRef.current;
    scene.add(breadboardSurfaceGroup);

    const clearBreadboardParts3D = () => {
      while (breadboardPartsGroup.children.length > 0) {
        const child = breadboardPartsGroup.children[0];
        breadboardPartsGroup.remove(child);
        disposeBreadboardPartGroup(child, [bbLeadMat]);
      }
    };

    const syncBreadboardParts3D = () => {
      clearBreadboardParts3D();
      for (const item of placedBreadboardPartsRef.current) {
        breadboardPartsGroup.add(buildBreadboardPartMesh3D(item, bbLeadMat));
      }
    };

    const syncMaterials3D = () => {
      applyBreadboardSurfaceMaterial(
        bbSlabMat,
        bbHoleMat,
        bbRailRedMat,
        bbRailBlueMat,
        breadboardMatRef.current
      );
      applyWorkbenchSurfaceMaterial(
        mats.workbenchTop,
        mats.workbenchTex,
        workbenchMatRef.current
      );
      applyLeadFinishMaterial(bbLeadMat, leadFinishRef.current);
    };

    syncBreadboardPartsRef.current = syncBreadboardParts3D;
    syncMaterialsRef.current = syncMaterials3D;
    syncMaterials3D();
    syncBreadboardParts3D();

    // Dynamic assembly container, imported CAD container & 3D collision interference markers
    const assemblyGroup = new THREE.Group();
    scene.add(assemblyGroup);

    const cadGroup = new THREE.Group();
    scene.add(cadGroup);

    const collisionMarkerGeo = new THREE.SphereGeometry(0.085, 14, 12);
    const collisionMarkersGroup = new THREE.Group();
    scene.add(collisionMarkersGroup);

    // World-space port-anchor mapping system tracking every component port's live 3D coordinates
    const portAnchorTracker = new WorldPortAnchorTracker();

    let rigs: ComponentRig3D[] = [];
    let tubes: ConnectionTube3D[] = [];
    let cadRigs: ImportedCadRig3D[] = [];
    const rigMap = new Map<string, ComponentRig3D>();
    let lastStructureKey = '';
    let lastCadStructureKey = '';
    let collidingCompIds = new Set<string>();
    let invalidConnIds = new Set<string>();
    let lastIssueSignature = '';
    let lastCollisionEvalMs = 0;
    let currentExplode = explodeRef.current;

    const clearCadModels = () => {
      for (const cr of cadRigs) {
        cadGroup.remove(cr.root);
        disposeObjectSubtree(cr.root, cr.ownedMaterials);
      }
      cadRigs = [];
      lastCadStructureKey = '';
    };

    const rebuildCadModels = () => {
      clearCadModels();
      for (const model of cadModelsRef.current) {
        if (!model.visible) continue;
        const rig = buildImportedCadAssembly3D(model, mats);
        cadGroup.add(rig.root);
        cadRigs.push(rig);
      }
      lastCadStructureKey = computeCadStructureKey(cadModelsRef.current);
      syncGizmoRef.current?.();
    };

    const syncCadModels = () => {
      const models = cadModelsRef.current;
      const nextKey = computeCadStructureKey(models);
      if (nextKey !== lastCadStructureKey) {
        if (activeDragRef.current?.kind === 'cad') return;
        rebuildCadModels();
        return;
      }

      const draggingCadId =
        activeDragRef.current?.kind === 'cad' ? activeDragRef.current.cadId : null;
      const cadMap = new Map(models.map((m) => [m.id, m]));
      for (const cr of cadRigs) {
        if (draggingCadId === cr.cadId) continue;
        const model = cadMap.get(cr.cadId);
        if (!model) continue;
        const t = model.transform;
        cr.basePos.set(t.x, t.y, t.z);
        cr.root.position.set(t.x, t.y + currentExplode * 0.65, t.z);
        const safeScale = Math.max(0.05, t.scale);
        cr.contentPivot.scale.setScalar(safeScale);
        cr.contentPivot.rotation.set(
          THREE.MathUtils.degToRad(t.rx),
          THREE.MathUtils.degToRad(t.ry),
          THREE.MathUtils.degToRad(t.rz)
        );
        if (cr.baseScale > 0) {
          cr.selectionRing.scale.setScalar(safeScale / cr.baseScale);
        }
      }
      syncGizmoRef.current?.();
    };

    const clearCollisionMarkers = () => {
      while (collisionMarkersGroup.children.length > 0) {
        collisionMarkersGroup.remove(collisionMarkersGroup.children[0]);
      }
    };

    const evaluateCollisions = (playAudioCue = false) => {
      clearCollisionMarkers();
      if (!collisionEnabledRef.current || rigs.length === 0) {
        collidingCompIds = new Set();
        invalidConnIds = new Set();
        if (lastIssueSignature !== '') {
          lastIssueSignature = '';
          setCollisionIssues([]);
        }
        return;
      }

      const compNames = new Map(componentsRef.current.map((c) => [c.id, c.name]));
      const report = detectDigitalTwinCollisions(rigs, tubes, compNames);
      collidingCompIds = report.collidingCompIds;
      invalidConnIds = report.invalidConnIds;

      for (const issue of report.issues) {
        const marker = new THREE.Mesh(collisionMarkerGeo, mats.collisionMarkerMat);
        marker.position.copy(issue.markerPos);
        marker.renderOrder = 4;
        marker.userData.isHelperOverlay = true;
        collisionMarkersGroup.add(marker);
      }

      const signature = report.issues.map((iss) => iss.id).join('|');
      if (signature !== lastIssueSignature) {
        const prevCount = lastIssueSignature ? lastIssueSignature.split('|').length : 0;
        lastIssueSignature = signature;
        setCollisionIssues(
          report.issues.map((iss) => ({
            id: iss.id,
            kind: iss.kind,
            message: iss.message,
            primaryCompId: iss.compIds[0],
          }))
        );
        if (playAudioCue && report.issues.length > prevCount) {
          soundFX.collisionWarning();
        }
      }
    };

    const clearAssembly = () => {
      clearCollisionMarkers();
      portAnchorTracker.clear();
      for (const r of rigs) {
        assemblyGroup.remove(r.root);
        disposeObjectSubtree(r.root, r.ownedMaterials);
        r.lcdTexture?.dispose();
        r.ownedTextures?.forEach((t) => t.dispose());
      }
      for (const t of tubes) {
        assemblyGroup.remove(t.mesh);
        t.mesh.geometry.dispose();
        t.material.dispose();
      }
      rigs = [];
      tubes = [];
      rigMap.clear();
      lastStructureKey = '';
    };

    const getStableBenchCenter = (comps: CircuitComponent[], forceRecenter = false) => {
      if (forceRecenter || !benchCenterRef.current) {
        benchCenterRef.current = computeSchematicCenter(comps);
      }
      return benchCenterRef.current;
    };

    const rebuildAssembly = (forceRecenter = false) => {
      const prevIds = new Set(rigs.map((r) => r.compId));
      clearAssembly();
      const comps = componentsRef.current;
      const conns = connectionsRef.current;
      if (comps.length === 0) {
        benchCenterRef.current = null;
        evaluateCollisions(false);
        return;
      }

      const sharesAnyId = comps.some((c) => prevIds.has(c.id));
      const { centerX, centerY } = getStableBenchCenter(comps, forceRecenter || !sharesAnyId);
      const compMap = new Map(comps.map((c) => [c.id, c]));

      for (const c of comps) {
        const rig = buildComponentAssembly3D(c, centerX, centerY, mats);
        rig.root.position.y = currentExplode * rig.explodeLift;
        if (isActuatable(c.type)) {
          // Invisible, forgiving body target: tiny mesh details made 3D valve clicks unreliable.
          const hitTargetMaterial = new THREE.MeshBasicMaterial({
            transparent: true,
            opacity: 0,
            colorWrite: false,
            depthWrite: false,
          });
          rig.ownedMaterials.push(hitTargetMaterial);
          const hitTarget = new THREE.Mesh(
            new THREE.BoxGeometry(
              Math.max(0.5, c.width * WORLD_SCALE * 0.78),
              0.5,
              Math.max(0.48, c.height * WORLD_SCALE * 0.78)
            ),
            hitTargetMaterial
          );
          hitTarget.position.y = 0.28;
          hitTarget.userData.compId = c.id;
          hitTarget.userData.isActuationHitTarget = true;
          rig.root.add(hitTarget);
        }
        assemblyGroup.add(rig.root);
        rigs.push(rig);
        rigMap.set(c.id, rig);
      }

      // Populate exact 3D world-space port-anchor map for all rigs before routing any hose
      portAnchorTracker.syncAllRigs(rigs, true);

      for (const conn of conns) {
        const fromRig = rigMap.get(conn.from_component);
        const toRig = rigMap.get(conn.to_component);
        const fc = compMap.get(conn.from_component);
        const tc = compMap.get(conn.to_component);
        if (!fromRig || !toRig || !fc || !tc) continue;
        const fp = findPortOnComponent(fc, conn.from_port);
        const tp = findPortOnComponent(tc, conn.to_port);
        const fromLabel = fp?.label ?? conn.from_port;
        const toLabel = tp?.label ?? conn.to_port;
        const startAnchor = portAnchorTracker.getWorldPortAnchor(conn.from_component, fromLabel, fromRig);
        const endAnchor = portAnchorTracker.getWorldPortAnchor(conn.to_component, toLabel, toRig);
        if (!startAnchor || !endAnchor) continue;

        const isDig = DIGITAL_TYPES.has(fc.type) || DIGITAL_TYPES.has(tc.type);
        const isElec = ELECTRICAL_TYPES.has(fc.type) || ELECTRICAL_TYPES.has(tc.type);
        const tube = buildConnectionTubeFromWorldAnchors(
          conn,
          startAnchor,
          endAnchor,
          isElec,
          isDig,
          fromLabel,
          toLabel
        );
        assemblyGroup.add(tube.mesh);
        tubes.push(tube);
      }

      lastStructureKey = computeAssemblyStructureKey(comps, conns);
      evaluateCollisions(true);
      syncGizmoRef.current?.();
    };

    /**
     * Synchronizes component changes into the 3D scene:
     * - If only component positions (`x`, `y`) or rotations changed, updates rig transforms
     *   in-place, refreshes the `WorldPortAnchorTracker`, and re-routes affected hoses without
     *   rebuilding GPU meshes.
     * - If topology or parametric sizing changed, performs a full rebuild.
     */
    const syncAssembly = () => {
      const comps = componentsRef.current;
      const conns = connectionsRef.current;
      const nextStructureKey = computeAssemblyStructureKey(comps, conns);

      if (nextStructureKey !== lastStructureKey || rigs.length !== comps.length) {
        rebuildAssembly();
        return;
      }

      const { centerX, centerY } = getStableBenchCenter(comps, false);
      const draggingCompId =
        activeDragRef.current?.kind === 'comp' ? activeDragRef.current.compId : null;

      for (const comp of comps) {
        const rig = rigMap.get(comp.id);
        if (!rig) continue;
        if (draggingCompId === comp.id) continue;
        const nextBase = schematicToWorldXZ(comp, centerX, centerY);
        rig.basePos.copy(nextBase);
        rig.root.position.set(nextBase.x, currentExplode * rig.explodeLift, nextBase.z);
        rig.root.rotation.y = -THREE.MathUtils.degToRad(comp.rotation || 0);

        // Apply cylinder physical material preset changes in-place (zero mesh rebuild)
        if (rig.cylinderDims) {
          const nextMatId = resolveCylinderMaterialId(comp.properties.material);
          if (nextMatId !== rig.cylinderMaterialId) {
            applyCylinderMaterial3D(rig, nextMatId, mats);
          }
        }

        // Sync indicator lamp / LED colors immediately from Right Panel
        if (rig.compType === 'lamp' || rig.compType === 'led_indicator') {
          rig.lampColorHex = resolveIndicatorColorHex(
            comp.properties.color,
            rig.compType === 'led_indicator' ? 0x10b981 : 0xf59e0b
          );
        }

        // Sync potentiometer dial angle immediately from Right Panel
        if (rig.potDial) {
          const pct = Math.max(0, Math.min(100, Number(comp.properties.wiper_pct ?? 50)));
          rig.potDial.rotation.y = THREE.MathUtils.degToRad(135 - (pct / 100) * 270);
        }
      }

      const dirtyCompIds = portAnchorTracker.syncAllRigs(rigs, false);
      if (dirtyCompIds.size > 0) {
        portAnchorTracker.syncTubes(tubes, rigMap, dirtyCompIds);
        evaluateCollisions(true);
      }
      syncGizmoRef.current?.();
    };

    syncAssembly();
    syncCadModels();
    syncAssemblyRef.current = syncAssembly;
    syncCadRef.current = syncCadModels;
    evaluateCollisionsRef.current = () => evaluateCollisions(false);

    // OrbitControls (disable damping on software WebGL per skill directives)
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.06;
    controls.minDistance = 2.4;
    controls.maxDistance = 26;
    controls.maxPolarAngle = Math.PI * 0.485;
    controls.target.set(...CAMERA_PRESETS.iso.target);
    controls.update();

    controls.addEventListener('start', () => {
      cameraGoalRef.current.active = false;
      setActivePreset(null);
    });

    // TransformControls gizmo for moving 3D components across the optical bench & positioning CAD models
    const transformControls = new TransformControls(camera, renderer.domElement);
    transformControls.setMode('translate');
    transformControls.setSize(0.85);
    const boundedTransform = transformControls as unknown as {
      minX: number;
      maxX: number;
      minY: number;
      maxY: number;
      minZ: number;
      maxZ: number;
    };
    boundedTransform.minX = -7.3;
    boundedTransform.maxX = 7.3;
    boundedTransform.minY = 0;
    boundedTransform.maxY = 4.5;
    boundedTransform.minZ = -4.8;
    boundedTransform.maxZ = 4.8;

    const gizmoHelper = transformControls.getHelper();
    gizmoHelper.visible = false;
    gizmoHelper.traverse((obj) => {
      obj.userData.isGizmo = true;
      obj.userData.isHelperOverlay = true;
    });
    scene.add(gizmoHelper);

    let justDraggedUntilMs = 0;

    const applyMovedRigCoords = (
      rig: ComponentRig3D,
      pushLive: boolean,
      commitFinal: boolean,
      alignToSchematicSnap = false
    ) => {
      rig.root.position.x = THREE.MathUtils.clamp(rig.root.position.x, -7.3, 7.3);
      rig.root.position.z = THREE.MathUtils.clamp(rig.root.position.z, -4.8, 4.8);
      rig.root.position.y = currentExplode * rig.explodeLift;

      const comp = componentsRef.current.find((c) => c.id === rig.compId);
      const bc = benchCenterRef.current;
      if (comp && bc) {
        const snapPx = snap3dRef.current ? 20 : 0;
        const { x: nextX, y: nextY } = worldXZToSchematicXY(
          rig.root.position.x,
          rig.root.position.z,
          comp.width,
          comp.height,
          bc.centerX,
          bc.centerY,
          snapPx
        );
        if (alignToSchematicSnap || (commitFinal && snap3dRef.current)) {
          const snappedWorld = schematicToWorldXZ({ ...comp, x: nextX, y: nextY }, bc.centerX, bc.centerY);
          rig.root.position.x = THREE.MathUtils.clamp(snappedWorld.x, -7.3, 7.3);
          rig.root.position.z = THREE.MathUtils.clamp(snappedWorld.z, -4.8, 4.8);
        }
        rig.basePos.set(rig.root.position.x, 0, rig.root.position.z);

        portAnchorTracker.syncRig(rig, false);
        portAnchorTracker.syncTubes(tubes, rigMap, new Set([rig.compId]));

        const nowMs = performance.now();
        if (collisionEnabledRef.current && (commitFinal || nowMs - lastCollisionEvalMs > 120)) {
          lastCollisionEvalMs = nowMs;
          evaluateCollisions(commitFinal);
        }

        if (commitFinal && activeDragRef.current?.kind === 'comp') {
          const { oldX, oldY } = activeDragRef.current;
          callbacksRef.current.onCommitMove?.(rig.compId, oldX, oldY, nextX, nextY);
        } else if (pushLive && (nextX !== comp.x || nextY !== comp.y)) {
          callbacksRef.current.onMoveCompLive?.(rig.compId, nextX, nextY);
        }
      } else {
        rig.basePos.set(rig.root.position.x, 0, rig.root.position.z);
        portAnchorTracker.syncRig(rig, false);
        portAnchorTracker.syncTubes(tubes, rigMap, new Set([rig.compId]));
      }
    };

    const applyMovedCadCoords = (cr: ImportedCadRig3D, pushLive: boolean, commitFinal: boolean) => {
      cr.root.position.x = THREE.MathUtils.clamp(cr.root.position.x, -7.3, 7.3);
      cr.root.position.y = Math.max(0, Math.min(4.5, cr.root.position.y));
      cr.root.position.z = THREE.MathUtils.clamp(cr.root.position.z, -4.8, 4.8);
      const nextBaseY = Math.max(0, cr.root.position.y - currentExplode * 0.65);
      cr.basePos.set(cr.root.position.x, nextBaseY, cr.root.position.z);

      if (pushLive || commitFinal) {
        const model = cadModelsRef.current.find((m) => m.id === cr.cadId);
        if (model) {
          const nextX = Number(cr.basePos.x.toFixed(3));
          const nextY = Number(cr.basePos.y.toFixed(3));
          const nextZ = Number(cr.basePos.z.toFixed(3));
          if (
            commitFinal ||
            Math.abs(nextX - model.transform.x) >= 0.001 ||
            Math.abs(nextY - model.transform.y) >= 0.001 ||
            Math.abs(nextZ - model.transform.z) >= 0.001
          ) {
            callbacksRef.current.onUpdateCadTransform?.(cr.cadId, {
              ...model.transform,
              x: nextX,
              y: nextY,
              z: nextZ,
            });
          }
        }
      }
    };

    const syncGizmoAttachment = () => {
      if (edit3dModeRef.current !== 'move' || activeToolRef.current === 'toggle') {
        transformControls.detach();
        gizmoHelper.visible = false;
        return;
      }
      const snapStep = snap3dRef.current ? WORLD_SCALE * 20 : null;
      transformControls.setTranslationSnap(snapStep);

      const selCompId = selectedCompIdRef.current;
      const selCadId = selectedCadIdRef.current;

      if (selCompId) {
        const rig = rigMap.get(selCompId);
        if (rig) {
          transformControls.showX = true;
          transformControls.showZ = true;
          transformControls.showXZ = true;
          transformControls.showY = false;
          transformControls.showXY = false;
          transformControls.showYZ = false;
          if (transformControls.object !== rig.root) {
            transformControls.attach(rig.root);
          }
          gizmoHelper.visible = true;
          return;
        }
      }

      if (selCadId) {
        const cr = cadRigs.find((r) => r.cadId === selCadId);
        if (cr) {
          transformControls.showX = true;
          transformControls.showY = true;
          transformControls.showZ = true;
          transformControls.showXY = true;
          transformControls.showYZ = true;
          transformControls.showXZ = true;
          if (transformControls.object !== cr.root) {
            transformControls.attach(cr.root);
          }
          gizmoHelper.visible = true;
          return;
        }
      }

      transformControls.detach();
      gizmoHelper.visible = false;
    };

    syncGizmoRef.current = syncGizmoAttachment;
    recenterBenchRef.current = () => {
      benchCenterRef.current = computeSchematicCenter(componentsRef.current);
      syncAssembly();
      requestRender();
    };

    transformControls.addEventListener('change', () => requestRender());
    transformControls.addEventListener('dragging-changed', (ev) => {
      const dragging = Boolean((ev as { value?: boolean }).value);
      controls.enabled = !dragging;
      renderer.domElement.style.cursor = dragging ? 'grabbing' : 'grab';
      const obj = transformControls.object;

      if (dragging && obj) {
        if (typeof obj.userData?.compId === 'string') {
          const comp = componentsRef.current.find((c) => c.id === obj.userData.compId);
          if (comp) {
            activeDragRef.current = {
              kind: 'comp',
              compId: comp.id,
              oldX: comp.x,
              oldY: comp.y,
            };
          }
        } else if (typeof obj.userData?.cadId === 'string') {
          activeDragRef.current = { kind: 'cad', cadId: obj.userData.cadId };
        }
      } else if (!dragging) {
        justDraggedUntilMs = performance.now() + 180;
        const dragState = activeDragRef.current;
        if (dragState?.kind === 'comp') {
          const rig = rigMap.get(dragState.compId);
          if (rig) applyMovedRigCoords(rig, false, true);
        } else if (dragState?.kind === 'cad') {
          const cr = cadRigs.find((r) => r.cadId === dragState.cadId);
          if (cr) applyMovedCadCoords(cr, false, true);
        }
        activeDragRef.current = null;
        requestRender();
      }
    });

    transformControls.addEventListener('objectChange', () => {
      const obj = transformControls.object;
      if (!obj) return;
      if (typeof obj.userData?.compId === 'string') {
        const rig = rigMap.get(obj.userData.compId);
        if (rig) applyMovedRigCoords(rig, true, false);
      } else if (typeof obj.userData?.cadId === 'string') {
        const cr = cadRigs.find((r) => r.cadId === obj.userData.cadId);
        if (cr) applyMovedCadCoords(cr, true, false);
      }
      requestRender();
    });

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    // Raycasting for 3D selection (circuit components + imported CAD), direct bench-plane drag and single-click actuation
    const raycaster = new THREE.Raycaster();
    raycaster.params.Line.threshold = 0.04;
    const dragPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    const bbDropPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -BREADBOARD_SURFACE_Y);
    const dragHitPoint = new THREE.Vector3();
    const dragOffset = new THREE.Vector3();

    raycastBreadboardDropRef.current = (clientX: number, clientY: number) => {
      const rect = renderer.domElement.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return null;
      const ndc = new THREE.Vector2(
        ((clientX - rect.left) / rect.width) * 2 - 1,
        -((clientY - rect.top) / rect.height) * 2 + 1
      );
      raycaster.setFromCamera(ndc, camera);
      const hit = new THREE.Vector3();
      if (!raycaster.ray.intersectPlane(bbDropPlane, hit)) return null;
      return worldXZToBreadboardCoord(hit.x, hit.z);
    };
    let pointerDownPos = { x: 0, y: 0 };
    let lastHoverCheckMs = 0;
    let activePointerId: number | null = null;
    let directDragSession: {
      kind: 'comp' | 'cad';
      id: string;
      moved: boolean;
    } | null = null;

    const updateNdc = (clientX: number, clientY: number) => {
      const rect = renderer.domElement.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      _ndc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      _ndc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    };

    const pickTarget = (
      event: MouseEvent
    ): { compId: string | null; cadId: string | null; connId: string | null } => {
      updateNdc(event.clientX, event.clientY);
      raycaster.setFromCamera(_ndc, camera);
      const hits = raycaster.intersectObjects([...cadGroup.children, ...assemblyGroup.children], true);
      for (const h of hits) {
        if (h.object.userData?.isHelperOverlay || h.object.userData?.isGizmo) continue;
        if (typeof h.object.userData?.connId === 'string') {
          if (activeToolRef.current === 'toggle') continue;
          return { compId: null, cadId: null, connId: h.object.userData.connId };
        }
        if (typeof h.object.userData?.cadId === 'string') {
          return { compId: null, cadId: h.object.userData.cadId, connId: null };
        }
        if (typeof h.object.userData?.compId === 'string') {
          return { compId: h.object.userData.compId, cadId: null, connId: null };
        }
      }
      return { compId: null, cadId: null, connId: null };
    };

    // Capture phase runs before OrbitControls._onPointerDown so dragging a 3D object never initiates camera orbit
    const onPointerDown = (e: PointerEvent) => {
      pointerDownPos = { x: e.clientX, y: e.clientY };
      if (e.button !== 0) return;
      if (spiceProbeModeRef.current && activeToolRef.current === 'select') return;
      if (activeToolRef.current === 'toggle') return;

      if (edit3dModeRef.current === 'move' && transformControls.object) {
        updateNdc(e.clientX, e.clientY);
        (
          transformControls as unknown as {
            pointerHover?: (p: { x: number; y: number; button: number }) => void;
          }
        ).pointerHover?.({ x: _ndc.x, y: _ndc.y, button: e.button });
      }

      const gizmoAxis = (transformControls as unknown as { axis?: string | null }).axis;
      if (gizmoAxis) {
        // Prevent OrbitControls from starting a camera rotation when dragging a gizmo handle
        controls.enabled = false;
        renderer.domElement.style.cursor = 'grabbing';
        return;
      }

      if (edit3dModeRef.current === 'move') {
        const picked = pickTarget(e);
        if (picked.compId) {
          const rig = rigMap.get(picked.compId);
          const comp = componentsRef.current.find((c) => c.id === picked.compId);
          if (rig && comp) {
            controls.enabled = false;
            if (selectedCompIdRef.current !== picked.compId) {
              callbacksRef.current.onSelectCad?.(null);
              callbacksRef.current.onSelectComp(picked.compId);
            }
            dragPlane.constant = -rig.root.position.y;
            updateNdc(e.clientX, e.clientY);
            raycaster.setFromCamera(_ndc, camera);
            if (raycaster.ray.intersectPlane(dragPlane, dragHitPoint)) {
              dragOffset.copy(rig.root.position).sub(dragHitPoint);
              activeDragRef.current = {
                kind: 'comp',
                compId: comp.id,
                oldX: comp.x,
                oldY: comp.y,
              };
              directDragSession = { kind: 'comp', id: comp.id, moved: false };
              activePointerId = e.pointerId;
              renderer.domElement.style.cursor = 'grabbing';
              try {
                renderer.domElement.setPointerCapture(e.pointerId);
              } catch {
                // Ignore if pointer capture is unavailable
              }
            } else {
              controls.enabled = true;
            }
          }
        } else if (picked.cadId) {
          const cr = cadRigs.find((r) => r.cadId === picked.cadId);
          if (cr) {
            controls.enabled = false;
            if (selectedCadIdRef.current !== picked.cadId) {
              callbacksRef.current.onSelectComp(null);
              callbacksRef.current.onSelectCad?.(picked.cadId);
            }
            dragPlane.constant = -cr.root.position.y;
            updateNdc(e.clientX, e.clientY);
            raycaster.setFromCamera(_ndc, camera);
            if (raycaster.ray.intersectPlane(dragPlane, dragHitPoint)) {
              dragOffset.copy(cr.root.position).sub(dragHitPoint);
              activeDragRef.current = { kind: 'cad', cadId: cr.cadId };
              directDragSession = { kind: 'cad', id: cr.cadId, moved: false };
              activePointerId = e.pointerId;
              renderer.domElement.style.cursor = 'grabbing';
              try {
                renderer.domElement.setPointerCapture(e.pointerId);
              } catch {
                // Ignore if pointer capture is unavailable
              }
            } else {
              controls.enabled = true;
            }
          }
        }
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      if (!directDragSession) {
        const tcDragging = Boolean((transformControls as unknown as { dragging?: boolean }).dragging);
        if (tcDragging) return;
        if (activeToolRef.current === 'toggle') {
          const nowMs = performance.now();
          if (nowMs - lastHoverCheckMs < 32) return;
          lastHoverCheckMs = nowMs;
          const hovered = pickTarget(e);
          const hoveredComp = hovered.compId
            ? componentsRef.current.find((c) => c.id === hovered.compId)
            : undefined;
          renderer.domElement.style.cursor =
            hoveredComp && isActuatable(hoveredComp.type) ? 'pointer' : 'grab';
          return;
        }
        if (edit3dModeRef.current !== 'move') {
          renderer.domElement.style.cursor = 'grab';
          return;
        }
        const nowMs = performance.now();
        if (nowMs - lastHoverCheckMs < 32) return;
        lastHoverCheckMs = nowMs;
        const gizmoAxis = (transformControls as unknown as { axis?: string | null }).axis;
        if (gizmoAxis) {
          renderer.domElement.style.cursor = 'move';
          return;
        }
        const hovered = pickTarget(e);
        renderer.domElement.style.cursor = hovered.compId || hovered.cadId ? 'move' : 'grab';
        return;
      }

      if (
        !directDragSession.moved &&
        Math.hypot(e.clientX - pointerDownPos.x, e.clientY - pointerDownPos.y) < 3
      ) {
        return;
      }

      updateNdc(e.clientX, e.clientY);
      raycaster.setFromCamera(_ndc, camera);
      if (!raycaster.ray.intersectPlane(dragPlane, dragHitPoint)) return;

      const rawX = dragHitPoint.x + dragOffset.x;
      const rawZ = dragHitPoint.z + dragOffset.z;
      const snapUnit = snap3dRef.current ? WORLD_SCALE * 20 : 0;

      directDragSession.moved = true;
      if (directDragSession.kind === 'comp') {
        const rig = rigMap.get(directDragSession.id);
        if (rig) {
          rig.root.position.x = rawX;
          rig.root.position.z = rawZ;
          applyMovedRigCoords(rig, true, false, snap3dRef.current);
        }
      } else {
        const cr = cadRigs.find((r) => r.cadId === directDragSession?.id);
        if (cr) {
          const targetX = snapUnit > 0 ? Math.round(rawX / snapUnit) * snapUnit : rawX;
          const targetZ = snapUnit > 0 ? Math.round(rawZ / snapUnit) * snapUnit : rawZ;
          cr.root.position.x = targetX;
          cr.root.position.z = targetZ;
          applyMovedCadCoords(cr, true, false);
        }
      }
      requestRender();
    };

    const finishDirectDrag = (e?: PointerEvent) => {
      if (!directDragSession) return;
      const session = directDragSession;
      directDragSession = null;
      controls.enabled = true;
      renderer.domElement.style.cursor = edit3dModeRef.current === 'move' ? 'move' : 'grab';
      const pointerIdToRelease = e?.pointerId ?? activePointerId;
      activePointerId = null;
      if (pointerIdToRelease !== null) {
        try {
          if (renderer.domElement.hasPointerCapture?.(pointerIdToRelease)) {
            renderer.domElement.releasePointerCapture(pointerIdToRelease);
          }
        } catch {
          // Ignore if pointer capture is unavailable
        }
      }
      if (session.moved) {
        justDraggedUntilMs = performance.now() + 180;
        if (session.kind === 'comp') {
          const rig = rigMap.get(session.id);
          if (rig) applyMovedRigCoords(rig, false, true);
        } else {
          const cr = cadRigs.find((r) => r.cadId === session.id);
          if (cr) applyMovedCadCoords(cr, false, true);
        }
      }
      activeDragRef.current = null;
      requestRender();
    };

    const onPointerUp = (e: PointerEvent) => finishDirectDrag(e);
    const onPointerCancel = (e: PointerEvent) => finishDirectDrag(e);

    const onClick = (e: MouseEvent) => {
      if (performance.now() < justDraggedUntilMs) return;
      const dx = e.clientX - pointerDownPos.x;
      const dy = e.clientY - pointerDownPos.y;
      if (Math.hypot(dx, dy) > 5) return; // Ignore orbit drags
      const picked = pickTarget(e);
      if (spiceProbeModeRef.current && activeToolRef.current === 'select') {
        if (picked.connId) {
          callbacksRef.current.onSpiceProbeConn?.(picked.connId);
          return;
        }
        if (picked.compId) {
          callbacksRef.current.onSpiceProbeComp?.(picked.compId);
          return;
        }
      }
      const outcome = resolveDigitalTwinClickAction({
        activeTool: activeToolRef.current,
        picked,
        components: componentsRef.current,
      });
      if (outcome.actuateCompId) {
        callbacksRef.current.onToggleActuation(outcome.actuateCompId);
      } else if (activeToolRef.current === 'toggle' && picked.compId) {
        const target = componentsRef.current.find((comp) => comp.id === picked.compId);
        if (target) {
          callbacksRef.current.onStatus?.(`${target.name} cannot be manually actuated`);
        }
      } else if (activeToolRef.current === 'toggle' && !picked.compId) {
        callbacksRef.current.onStatus?.('No component was hit. Click a valve, switch, or other actuatable body.');
      }
      if (outcome.selectCadId !== undefined) {
        callbacksRef.current.onSelectCad?.(outcome.selectCadId);
      }
      if (outcome.selectCompId !== undefined) {
        callbacksRef.current.onSelectComp(outcome.selectCompId);
      }
      requestRender();
    };

    renderer.domElement.addEventListener('pointerdown', onPointerDown, { capture: true });
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerCancel);
    renderer.domElement.addEventListener('click', onClick);

    // Update all 3D mechanical assemblies, tracked world port anchors & hoses from SimulationSnapshot
    const updateSceneKinematics = (dt: number): boolean => {
      let animating = false;
      const snap = simSnapshotRef.current;
      const isRunning = simRunningRef.current;
      const selectedId = selectedCompIdRef.current;

      // Smooth exploded-view separation
      const targetExplode = explodeRef.current;
      let explodeJustSettled = false;
      if (Math.abs(currentExplode - targetExplode) > 0.001) {
        currentExplode = THREE.MathUtils.damp(currentExplode, targetExplode, 8, dt);
        animating = true;
      } else if (currentExplode !== targetExplode) {
        currentExplode = targetExplode;
        explodeJustSettled = true;
      }

      // Smooth camera preset transition (keeps OrbitControls spherical angles & lookAt in sync)
      if (cameraGoalRef.current.active) {
        _targetCamPos.set(...cameraGoalRef.current.pos);
        _targetLook.set(...cameraGoalRef.current.target);
        camera.position.x = THREE.MathUtils.damp(camera.position.x, _targetCamPos.x, 7, dt);
        camera.position.y = THREE.MathUtils.damp(camera.position.y, _targetCamPos.y, 7, dt);
        camera.position.z = THREE.MathUtils.damp(camera.position.z, _targetCamPos.z, 7, dt);
        controls.target.x = THREE.MathUtils.damp(controls.target.x, _targetLook.x, 7, dt);
        controls.target.y = THREE.MathUtils.damp(controls.target.y, _targetLook.y, 7, dt);
        controls.target.z = THREE.MathUtils.damp(controls.target.z, _targetLook.z, 7, dt);

        if (
          camera.position.distanceTo(_targetCamPos) < 0.02 &&
          controls.target.distanceTo(_targetLook) < 0.02
        ) {
          camera.position.copy(_targetCamPos);
          controls.target.copy(_targetLook);
          cameraGoalRef.current.active = false;
        } else {
          animating = true;
        }
        controls.update();
      }

      const compMap = new Map(componentsRef.current.map((c) => [c.id, c]));
      const showCollisions = collisionEnabledRef.current;

      // Re-evaluate live kinematic collisions (e.g. extending piston rod hitting another assembly) at ~4 Hz
      if (showCollisions && simRunningRef.current) {
        const nowMs = performance.now();
        if (nowMs - lastCollisionEvalMs > 240) {
          lastCollisionEvalMs = nowMs;
          evaluateCollisions(true);
        }
      }

      for (const rig of rigs) {
        const comp = compMap.get(rig.compId);
        const st = snap?.componentStates[rig.compId];
        const isColliding = showCollisions && collidingCompIds.has(rig.compId);

        rig.selectionRing.visible =
          activeToolRef.current !== 'toggle' && rig.compId === selectedId && !isColliding;
        rig.collisionRing.visible = isColliding;
        rig.collisionBox.visible = isColliding;
        rig.root.position.y = currentExplode * rig.explodeLift;

        // 1. Parametric cylinder piston rod & multi-stage telescopic sleeve translation
        if (rig.pistonRod && rig.cylinderDims) {
          const fallbackExt = Number(comp?.properties.extension ?? comp?.properties.position ?? 0);
          const ext = st?.position ?? (Number.isFinite(fallbackExt) ? fallbackExt : 0);
          applyPistonRodExtension(rig, ext, dt);
        }

        // 2. Spinning pump cooling fan & hydraulic motor output flywheel
        if (rig.rotor) {
          if (rig.compType === 'motor' || rig.compType === 'motor_bi' || rig.compType === 'air_motor') {
            const rpm = st?.speed ?? 0;
            if (Math.abs(rpm) > 1 && simRunningRef.current) {
              rig.rotor.rotation.x += (rpm / 60) * Math.PI * 2 * dt * 0.25;
              animating = true;
            }
          } else {
            const running = comp?.properties.running !== false;
            if (running && simRunningRef.current) {
              rig.rotor.rotation.x += dt * 10;
              animating = true;
            }
          }
        }

        // 3. Pressure gauge live needle rotation (+135° at 0 bar -> -135° at max scale)
        if (rig.needle) {
          const rangeMax = Math.max(1, Number(comp?.properties.range_max ?? 250));
          const reading = Math.max(0, Math.min(rangeMax, st?.reading ?? 0));
          const frac = reading / rangeMax;
          const targetRad = THREE.MathUtils.degToRad(135 - frac * 270);
          rig.needle.rotation.z = THREE.MathUtils.damp(rig.needle.rotation.z, targetRad, 12, dt);
        }

        // 4. Directional valve spool shift + solenoid coil indicator LEDs
        if (rig.spool) {
          const vpos = st?.valvePos ?? Number(comp?.properties.valve_pos ?? (comp?.properties.actuated ? 1 : 0));
          const targetX = vpos * (rig.spoolTravel ?? 0.22);
          rig.spool.position.x = THREE.MathUtils.damp(rig.spool.position.x, targetX, 16, dt);
          if (rig.solenoidMatA) {
            const aOn = isRunning && vpos === 1;
            rig.solenoidMatA.color.setHex(aOn ? 0xf59e0b : 0x334155);
            rig.solenoidMatA.emissive.setHex(aOn ? 0xd97706 : 0x000000);
            rig.solenoidMatA.emissiveIntensity = aOn ? 1.1 : 0;
          }
          if (rig.solenoidMatB) {
            const bOn = isRunning && vpos === -1;
            rig.solenoidMatB.color.setHex(bOn ? 0x38bdf8 : 0x334155);
            rig.solenoidMatB.emissive.setHex(bOn ? 0x0284c7 : 0x000000);
            rig.solenoidMatB.emissiveIntensity = bOn ? 1.1 : 0;
          }
        }

        // 5. Reservoir & Adiabatic Accumulator live hydraulic oil level
        if (rig.oilMesh && rig.oilMaxH && rig.oilBaseY !== undefined) {
          const lvl = Math.max(0.02, Math.min(1, st?.level ?? (rig.compType === 'accumulator' ? 0.02 : 0.78)));
          rig.oilMesh.scale.y = THREE.MathUtils.damp(rig.oilMesh.scale.y, lvl, 10, dt);
          rig.oilMesh.position.y = rig.oilBaseY + (rig.oilMaxH * rig.oilMesh.scale.y) / 2;
        }

        // 6. Toggle / pushbutton / MCB circuit breaker / relay armature & VFD / pot dial & E-Stop
        if (rig.lever) {
          if (rig.compType === 'relay') {
            const targetRotZ = st?.energized ? 0.18 : -0.08;
            rig.lever.rotation.z = THREE.MathUtils.damp(rig.lever.rotation.z, targetRotZ, 18, dt);
          } else {
            const on =
              rig.compType === 'circuit_breaker'
                ? Boolean(comp?.properties.actuated !== false) && !st?.tripped
                : Boolean(comp?.properties.actuated);
            const targetRotX = on ? -0.45 : 0.45;
            rig.lever.rotation.x = THREE.MathUtils.damp(rig.lever.rotation.x, targetRotX, 14, dt);
          }
        }
        if (rig.potDial) {
          if (rig.compType === 'vfd_drive') {
            const hz = Math.max(1, Math.min(120, Number(comp?.properties.freq_hz ?? 50)));
            const targetZ = THREE.MathUtils.degToRad(135 - ((hz - 1) / 119) * 270);
            rig.potDial.rotation.z = THREE.MathUtils.damp(rig.potDial.rotation.z, targetZ, 12, dt);
          } else {
            const pct = Math.max(0, Math.min(100, Number(comp?.properties.wiper_pct ?? 50)));
            const targetY = THREE.MathUtils.degToRad(135 - (pct / 100) * 270);
            rig.potDial.rotation.y = THREE.MathUtils.damp(rig.potDial.rotation.y, targetY, 14, dt);
          }
        }
        if (rig.estopCap) {
          const engaged = Boolean(comp?.properties.actuated);
          const baseY = 0.08 + 0.56 * 0.75 + (engaged ? 0.07 : 0.14);
          rig.estopCap.position.y = THREE.MathUtils.damp(rig.estopCap.position.y, baseY, 16, dt);
        }

        // 7. Electrical / relief / digital / reed-sensor / PLC status LEDs & OLED faces
        if (rig.statusLedMat) {
          const active =
            !isRunning ||
            rig.compType === 'switch_push_nc' ||
            rig.compType === 'estop_nc' ||
            rig.compType === 'relay_contact_nc'
              ? false
              : rig.compType === 'limit_switch_nc'
                ? Boolean(st?.open)
                : Boolean(st?.energized || st?.open || st?.logicOut);
          const fault = isRunning && Boolean(st?.shortCircuit || st?.blown || st?.tripped || st?.cavitation);
          if (fault) {
            rig.statusLedMat.color.setHex(0xf43f5e);
            rig.statusLedMat.emissive.setHex(0xe11d48);
            rig.statusLedMat.emissiveIntensity = 1.4;
          } else if (active) {
            const hex =
              (rig.compType === 'lamp' || rig.compType === 'led_indicator') &&
              rig.lampColorHex !== undefined
                ? rig.lampColorHex
                : rig.compType === 'lamp' ||
                    rig.compType === 'led_indicator' ||
                    rig.compType === 'limit_switch_no' ||
                    rig.compType === 'limit_switch_nc' ||
                    rig.compType === 'inductive_sensor' ||
                    rig.compType === 'capacitive_sensor' ||
                    rig.compType === 'optical_sensor' ||
                    rig.compType === 'laser_sensor' ||
                    rig.compType === 'ir_sensor' ||
                    rig.compType === 'ultrasonic_sensor' ||
                    rig.compType === 'pir_sensor' ||
                    rig.compType === 'ldr_sensor' ||
                    rig.compType === 'temp_sensor' ||
                    rig.compType === 'hall_sensor' ||
                    rig.compType === 'plc_8i8o' ||
                    rig.compType === 'plc_16i16o' ||
                    rig.compType === 'circuit_breaker'
                  ? 0x22c55e
                  : 0xf59e0b;
            rig.statusLedMat.color.setHex(hex);
            rig.statusLedMat.emissive.setHex(hex);
            if (rig.compType === 'led_indicator') {
              const brightFrac = Math.max(0.25, Math.min(1, (st?.ledBrightnessPct ?? 100) / 100));
              rig.statusLedMat.emissiveIntensity = brightFrac * 1.9;
            } else {
              rig.statusLedMat.emissiveIntensity = rig.compType === 'lamp' ? 1.8 : 1.15;
            }
          } else {
            rig.statusLedMat.color.setHex(0x475569);
            rig.statusLedMat.emissive.setHex(0x000000);
            rig.statusLedMat.emissiveIntensity = 0;
          }
        }

        if (rig.lcdCanvas && comp) {
          if (rig.compType === 'voltmeter') {
            const v = st?.measuredValue ?? st?.voltage ?? 0;
            updateRigLcdReadout(rig, 'VOLTMETER', `${v.toFixed(1)} V`, '#38bdf8');
          } else if (rig.compType === 'ammeter') {
            const a = st?.measuredValue ?? st?.currentA ?? 0;
            updateRigLcdReadout(rig, 'AMMETER', `${a.toFixed(2)} A`, '#f59e0b');
          } else if (rig.compType === 'multimeter') {
            const mode = String(comp.properties.meter_mode ?? 'VOLTS');
            const val = st?.measuredValue ?? 0;
            const unit = st?.measuredUnit ?? (mode === 'AMPS' ? 'A' : mode === 'OHMS' ? 'Ω' : mode === 'POWER' ? 'W' : 'V');
            updateRigLcdReadout(rig, `DMM · ${mode}`, `${val.toFixed(1)} ${unit}`, '#38bdf8');
          } else if (rig.compType === 'wattmeter') {
            const w = st?.measuredValue ?? st?.powerW ?? 0;
            updateRigLcdReadout(rig, 'WATTMETER', `${w.toFixed(1)} W`, '#10b981');
          } else if (rig.compType === 'ac_source') {
            const v = st?.instantVoltage ?? Number(comp.properties.voltage ?? 230);
            const hz = Number(comp.properties.freq_hz ?? 50);
            updateRigLcdReadout(rig, `AC ${hz}Hz`, `${v.toFixed(0)} V`, '#f59e0b');
          } else if (rig.compType === 'three_phase_source') {
            const v = Number(comp.properties.voltage ?? 400);
            const hz = Number(comp.properties.freq_hz ?? 50);
            updateRigLcdReadout(rig, `3-PH ${hz}Hz`, `${v.toFixed(0)} V`, '#a855f7');
          } else if (rig.compType === 'current_source') {
            const ma = Number(comp.properties.current_a ?? 0.02) * 1000;
            updateRigLcdReadout(rig, 'DC LOOP', `${ma.toFixed(0)} mA`, '#10b981');
          } else if (rig.compType === 'vfd_drive') {
            if (String(comp.properties.inverter_mode ?? '') === 'spwm_full_bridge') {
              const pm = st?.pvInverterMetrics;
              const vOut = pm ? pm.vOutRms : Number(comp.properties.voltage ?? 230);
              const thd = pm ? pm.vOutThdPct : 0;
              updateRigLcdReadout(
                rig,
                `1Φ VSI ${pm ? `THD ${thd.toFixed(1)}%` : `${Number(comp.properties.fs_khz ?? 10)}kHz`}`,
                `${vOut.toFixed(1)} V`,
                pm?.targetVoltageOk ? '#22c55e' : '#f59e0b'
              );
            } else {
              const hz = Number(comp.properties.freq_hz ?? 50);
              const eff = Number(comp.properties.efficiency ?? 96);
              updateRigLcdReadout(rig, `VFD η${eff}%`, `${hz.toFixed(1)} Hz`, '#22c55e');
            }
          } else if (rig.compType === 'buck_converter') {
            const vo = st?.voltage ?? Number(comp.properties.v_out ?? 12);
            const eff = Number(comp.properties.efficiency ?? 92);
            updateRigLcdReadout(rig, `BUCK η${eff}%`, `${vo.toFixed(1)} V`, '#22c55e');
          } else if (rig.compType === 'lcd_16x2') {
            const powered = isRunning && Boolean(st?.energized);
            const lines = st?.displayLines ?? [
              String(comp.properties.line1 ?? 'MechaSim'),
              String(comp.properties.line2 ?? 'Ready 5.0V'),
            ];
            updateRigMultiLineDisplay(rig, lines, {
              powered,
              mode: 'lcd',
              backlightColor: String(comp.properties.backlight_color ?? 'green'),
            });
          } else if (rig.compType === 'oled_ssd1306') {
            const powered = isRunning && Boolean(st?.energized);
            if (Boolean(comp.properties.camera_view)) {
              const cameraState = cameraStreamBus.getState();
              updateRigOledCameraFrame(
                rig,
                cameraState.status === 'live' ? cameraStreamBus.getOledFrameCanvas() : null,
                cameraState.frameSeq,
                powered
              );
            } else {
              const lines = st?.displayLines ?? [
                String(comp.properties.title ?? 'OLED 128x64'),
                String(comp.properties.message ?? 'I2C: 0x3C Ready'),
              ];
              updateRigMultiLineDisplay(rig, lines, {
                powered,
                mode: 'oled',
              });
            }
          }
        }

        // 7b. Compact PLC 8I/8O individual per-pin I0.0..I0.7 & Q0.0..Q0.7 emissive LEDs
        if (rig.plcInputLedMats) {
          for (const [pin, mat] of Object.entries(rig.plcInputLedMats)) {
            const on = isRunning && Boolean(st?.plcInputs?.[pin]);
            mat.color.setHex(on ? 0x10b981 : 0x334155);
            mat.emissive.setHex(on ? 0x059669 : 0x000000);
            mat.emissiveIntensity = on ? 1.3 : 0;
          }
        }
        if (rig.plcOutputLedMats) {
          for (const [pin, mat] of Object.entries(rig.plcOutputLedMats)) {
            const on = isRunning && Boolean(st?.plcOutputs?.[pin]);
            mat.color.setHex(on ? 0xf59e0b : 0x334155);
            mat.emissive.setHex(on ? 0xd97706 : 0x000000);
            mat.emissiveIntensity = on ? 1.3 : 0;
          }
        }
        // 7c. 3D Heat Map PBR thermal tinting, emissive glow, ground halo, and floating badge
        const showHeat = heatEnabledRef.current;
        const compHeat = showHeat ? heatAnalysisRef.current.compMap[rig.compId] : undefined;
        const tierFilter = heatTierFilterRef.current;
        const hoveredHeatId = hoveredHeatCompIdRef.current;
        const isDimmedByTier = Boolean(
          showHeat &&
            tierFilter &&
            compHeat &&
            compHeat.severity !== tierFilter &&
            hoveredHeatId !== rig.compId
        );
        const isHeatHighlighted = Boolean(showHeat && hoveredHeatId === rig.compId);
        const pulsePhase = simRunningRef.current ? performance.now() * 0.005 : 0;
        applyRigThermalVisuals(
          rig,
          comp?.name ?? rig.compId,
          compHeat,
          showHeat,
          isDimmedByTier,
          isHeatHighlighted,
          pulsePhase
        );
      }

      // 7b. Sync tracked world-space port anchors on any rig whose world matrix changed & re-route connected hoses
      const movedCompIds = portAnchorTracker.syncAllRigs(rigs, false);
      if (movedCompIds.size > 0) {
        portAnchorTracker.syncTubes(tubes, rigMap, movedCompIds);
      }
      if (explodeJustSettled && showCollisions) {
        evaluateCollisions(false);
      }

      // 8. Live pressure / voltage or Heat Map thermal gradient along 3D hoses & cables
      for (const tube of tubes) {
        const isInvalidRoute = showCollisions && invalidConnIds.has(tube.connId);
        if (isInvalidRoute) {
          tube.material.color.setHex(0xef4444);
          tube.material.emissive.setHex(0xdc2626);
          tube.material.emissiveIntensity = 0.95;
          continue;
        }

        if (heatEnabledRef.current) {
          const connHeat = heatAnalysisRef.current.connMap[tube.connId];
          const tierFilter = heatTierFilterRef.current;
          if (connHeat && (!tierFilter || connHeat.severity === tierFilter)) {
            tube.material.color.set(connHeat.color);
            tube.material.emissive.set(connHeat.color);
            tube.material.emissiveIntensity =
              connHeat.severity === 'critical'
                ? 0.9
                : connHeat.severity === 'elevated'
                  ? 0.62
                  : connHeat.severity === 'moderate'
                    ? 0.35
                    : 0.14;
          } else {
            tube.material.color.setHex(0x1e293b);
            tube.material.emissive.setHex(0x000000);
            tube.material.emissiveIntensity = 0;
          }
          continue;
        }

        const cs = isRunning ? snap?.connectionStates[tube.connId] : undefined;
        if (!cs) {
          tube.material.color.setHex(tube.domain === 'fluid' ? 0x263040 : 0x64748b);
          tube.material.emissive.setHex(0x000000);
          tube.material.emissiveIntensity = 0;
          continue;
        }
        if (cs.domain === 'fluid') {
          const pNorm = Math.min(1, Math.max(0, cs.pressureBar / 140));
          if (pNorm < 0.02) {
            tube.material.color.copy(_colorLow);
            tube.material.emissive.setHex(0x000000);
            tube.material.emissiveIntensity = 0;
          } else {
            _tmpColor.copy(_colorMid).lerp(_colorHigh, Math.max(0, (pNorm - 0.45) / 0.55));
            tube.material.color.copy(_tmpColor);
            tube.material.emissive.copy(_tmpColor);
            tube.material.emissiveIntensity = 0.25 + pNorm * 0.45;
          }
        } else {
          if (cs.energized) {
            const hex = cs.domain === 'digital' ? 0xa855f7 : 0xf59e0b;
            tube.material.color.setHex(hex);
            tube.material.emissive.setHex(hex);
            tube.material.emissiveIntensity = 0.65;
          } else {
            tube.material.color.setHex(0x475569);
            tube.material.emissive.setHex(0x000000);
            tube.material.emissiveIntensity = 0;
          }
        }
      }

      // 11. Imported CAD Models: selection highlight + live kinematic coupling to circuit components
      if (cadRigs.length > 0) {
        const cadMap = new Map(cadModelsRef.current.map((m) => [m.id, m]));
        const activeCadId = selectedCadIdRef.current;
        const draggingCadId =
          activeDragRef.current?.kind === 'cad' ? activeDragRef.current.cadId : null;
        for (const cr of cadRigs) {
          const model = cadMap.get(cr.cadId);
          if (!model) continue;
          cr.selectionRing.visible = cr.cadId === activeCadId;
          if (draggingCadId === cr.cadId) continue;

          const linkedSt = model.linkedComponentId
            ? snap?.componentStates[model.linkedComponentId]
            : undefined;
          const linkedComp = model.linkedComponentId ? compMap.get(model.linkedComponentId) : undefined;

          let targetX = cr.basePos.x;
          const targetY = cr.basePos.y + currentExplode * 0.65;
          const targetZ = cr.basePos.z;

          if (model.kinematicLink === 'cylinder_rod' && linkedSt) {
            const ext = linkedSt.position ?? 0;
            targetX = cr.basePos.x + ext * 0.9;
          } else if (model.kinematicLink === 'valve_spool' && linkedSt) {
            const vpos = linkedSt.valvePos ?? Number(linkedComp?.properties.valve_pos ?? 0);
            targetX = cr.basePos.x + vpos * 0.28;
          } else if (model.kinematicLink === 'motor_rotor' && simRunningRef.current) {
            const rpm = linkedSt?.speed ?? (linkedComp?.properties.running !== false ? 300 : 0);
            if (Math.abs(rpm) > 1) {
              cr.contentPivot.rotation.y += (rpm / 60) * Math.PI * 2 * dt * 0.25;
              animating = true;
            }
          }

          cr.root.position.x = THREE.MathUtils.damp(cr.root.position.x, targetX, 14, dt);
          cr.root.position.y = THREE.MathUtils.damp(cr.root.position.y, targetY, 10, dt);
          cr.root.position.z = targetZ;
        }
      }

      collisionMarkersGroup.visible = showCollisions;
      breadboardSurfaceGroup.visible = breadboardModeRef.current;
      breadboardLabelsGroup.visible = showBreadboardLabelsRef.current;
      return animating || simRunningRef.current;
    };

    // Software-WebGL-safe coalesced render / pacing scheduler
    let disposed = false;
    let frameId = 0;
    let renderBusy = false;
    let renderDirty = false;
    let lastTickMs = performance.now();

    const afterDraw = (cb: () => void) => {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) return;
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    };

    const requestRender = () => {
      if (disposed) return;
      if (renderBusy) {
        renderDirty = true;
        return;
      }
      renderBusy = true;
      frameId = window.requestAnimationFrame(() => {
        if (disposed) return;
        renderDirty = false;
        const now = performance.now();
        const dt = Math.min(0.05, Math.max(0.001, (now - lastTickMs) / 1000));
        lastTickMs = now;

        const controlsChanged = controls.update();
        const needsMore = updateSceneKinematics(dt) || Boolean(controlsChanged);
        renderer.render(scene, camera);

        const done = () => {
          if (disposed) return;
          renderBusy = false;
          if (renderDirty || needsMore) {
            requestRender();
          }
        };
        if (isSoftwareGl) afterDraw(done);
        else done();
      });
    };

    requestRenderRef.current = requestRender;
    controls.addEventListener('change', requestRender);

    // ResizeObserver for responsive workspace split/collapse
    let previousAspect = camera.aspect;
    const resizeObserver = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = Math.max(1, Math.floor(entry.contentRect.width));
        const h = Math.max(1, Math.floor(entry.contentRect.height));
        const nextAspect = w / h;
        if (previousAspect > 0 && nextAspect > 0) {
          const distanceScale = Math.max(0.5, Math.min(2.5, previousAspect / nextAspect));
          if (Math.abs(distanceScale - 1) > 0.01) {
            const offset = camera.position.clone().sub(controls.target).multiplyScalar(distanceScale);
            camera.position.copy(controls.target).add(offset);
            if (cameraGoalRef.current.active) {
              const goal = cameraGoalRef.current;
              const [tx, ty, tz] = goal.target;
              cameraGoalRef.current.pos = [
                tx + (goal.pos[0] - tx) * distanceScale,
                ty + (goal.pos[1] - ty) * distanceScale,
                tz + (goal.pos[2] - tz) * distanceScale,
              ];
            }
            controls.update();
            cameraDistanceScaleRef.current *= distanceScale;
            renderer.domElement.dataset.cameraDistanceScale = String(cameraDistanceScaleRef.current);
          }
        }
        previousAspect = nextAspect;
        camera.aspect = nextAspect;
        camera.updateProjectionMatrix();
        renderer.setSize(w, h);
        requestRender();
      }
    });
    resizeObserver.observe(container);

    requestRender();

    return () => {
      disposed = true;
      window.cancelAnimationFrame(frameId);
      window.clearTimeout(frameId);
      resizeObserver.disconnect();
      controls.removeEventListener('change', requestRender);
      controls.dispose();
      transformControls.detach();
      scene.remove(gizmoHelper);
      transformControls.dispose();
      renderer.domElement.removeEventListener('pointerdown', onPointerDown, { capture: true });
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerCancel);
      renderer.domElement.removeEventListener('click', onClick);
      clearAssembly();
      clearCadModels();
      clearBreadboardParts3D();
      breadboardSurfaceGroup.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          const mesh = obj as THREE.Mesh;
          mesh.geometry.dispose();
          const objMats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
          for (const m of objMats) {
            if (m && m !== bbSlabMat && m !== bbHoleMat && m !== bbRailRedMat && m !== bbRailBlueMat && m !== bbLeadMat) {
              const mapTex = (m as THREE.MeshBasicMaterial).map;
              mapTex?.dispose();
              m.dispose();
            }
          }
        }
      });
      bbSlabMat.dispose();
      bbHoleMat.dispose();
      bbRailRedMat.dispose();
      bbRailBlueMat.dispose();
      bbLeadMat.dispose();
      collisionMarkerGeo.dispose();
      benchGroup.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          (obj as THREE.Mesh).geometry.dispose();
        }
      });
      floorMat.dispose();
      mats.dispose();
      envTarget.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
      syncAssemblyRef.current = null;
      syncCadRef.current = null;
      syncGizmoRef.current = null;
      syncBreadboardPartsRef.current = null;
      syncMaterialsRef.current = null;
      raycastBreadboardDropRef.current = null;
      recenterBenchRef.current = null;
      evaluateCollisionsRef.current = null;
      requestRenderRef.current = null;
    };
  }, []);

  // Synchronize 3D transforms & world port anchors in-place on move/rotate, or rebuild on topology/size change
  useEffect(() => {
    syncAssemblyRef.current?.();
    requestRenderRef.current?.();
  }, [components, connections]);

  // Synchronize imported CAD transforms in-place, or rebuild when geometry/material/visibility changes
  useEffect(() => {
    syncCadRef.current?.();
    requestRenderRef.current?.();
  }, [cadModels]);

  // Synchronize 3D breadboard parts when placements change
  useEffect(() => {
    syncBreadboardPartsRef.current?.();
    requestRenderRef.current?.();
  }, [placedBreadboardParts]);

  // Synchronize 3D breadboard, workbench, and lead materials live
  useEffect(() => {
    syncMaterialsRef.current?.();
    requestRenderRef.current?.();
  }, [breadboardMatId, workbenchMatId, leadFinishId]);

  // Attach/detach TransformControls gizmo & update snap settings on selection or mode changes
  useEffect(() => {
    syncGizmoRef.current?.();
    requestRenderRef.current?.();
  }, [selectedCompId, selectedCadId, edit3dMode, snap3d, activeTool]);

  // 3D Editor Keyboard Shortcuts: G/M toggles Move vs Orbit, R rotates selected 3D object 90°
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')
      ) {
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const key = e.key.toLowerCase();
      if (key === 'g' || key === 'm') {
        setEdit3dMode((cur) => (cur === 'move' ? 'inspect' : 'move'));
      } else if (key === 'r') {
        if (selectedCompIdRef.current) {
          callbacksRef.current.onRotateComp?.(selectedCompIdRef.current);
        } else if (selectedCadIdRef.current) {
          const model = cadModelsRef.current.find((m) => m.id === selectedCadIdRef.current);
          if (model) {
            callbacksRef.current.onUpdateCadTransform?.(model.id, {
              ...model.transform,
              ry: (model.transform.ry + 90) % 360,
            });
          }
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Re-run collision evaluation when collision check toggle changes
  useEffect(() => {
    evaluateCollisionsRef.current?.();
    requestRenderRef.current?.();
  }, [collisionEnabled]);

  // Trigger render on simulation tick, selection, explode slider, or 3D Heat Map change
  useEffect(() => {
    requestRenderRef.current?.();
  }, [
    simSnapshot,
    simRunning,
    selectedCompId,
    selectedCadId,
    explodeFactor,
    edit3dMode,
    activeTool,
    isHeatEnabled,
    heatAnalysis,
    heatTierFilter,
    hoveredHeatCompId,
  ]);

  const applyCameraPreset = (preset: CameraPresetId) => {
    setActivePreset(preset);
    const spec = CAMERA_PRESETS[preset];
    const [targetX, targetY, targetZ] = spec.target;
    const distanceScale = cameraDistanceScaleRef.current;
    cameraGoalRef.current = {
      active: true,
      pos: [
        targetX + (spec.pos[0] - targetX) * distanceScale,
        targetY + (spec.pos[1] - targetY) * distanceScale,
        targetZ + (spec.pos[2] - targetZ) * distanceScale,
      ],
      target: spec.target,
    };
    requestRenderRef.current?.();
  };

  const handleRotateSelected3D = () => {
    if (selectedCompId) {
      onRotateComp?.(selectedCompId);
    } else if (selectedCadId) {
      const model = cadModels.find((m) => m.id === selectedCadId);
      if (model) {
        onUpdateCadTransform?.(model.id, {
          ...model.transform,
          ry: (model.transform.ry + 90) % 360,
        });
      }
    }
  };

  const filteredBbParts = useMemo(
    () => filterHardwareParts(HARDWARE_COMPONENTS_CATALOG, bbLibCategory, bbLibSearch),
    [bbLibCategory, bbLibSearch]
  );

  const handlePlaceBbPart3D = (partId: string, row: (typeof BREADBOARD_ALL_ROWS)[number], col: number) => {
    const placed = createBreadboardPlacement(partId, row, col);
    if (!placed) return;
    setPlacedBreadboardParts((prev) => [...prev, placed]);
    setBreadboardMode(true);
    setTimeout(() => requestRenderRef.current?.(), 0);
  };

  const handleQuickPlaceBbPart3D = (partId: string) => {
    const slot = findNextAvailableBreadboardSlot(partId, placedBreadboardParts);
    handlePlaceBbPart3D(partId, slot.row, slot.col);
  };

  const cylinderComponents = useMemo(
    () =>
      components.filter(
        (c) =>
          c.type === 'double_acting_cyl' ||
          c.type === 'single_acting_cyl' ||
          c.type === 'telescopic_cyl' ||
          c.type === 'pneu_double_cyl' ||
          c.type === 'pneu_single_cyl'
      ),
    [components]
  );

  const selectedCylinder = useMemo(() => {
    if (selectedCompId) {
      const hit = cylinderComponents.find((c) => c.id === selectedCompId);
      if (hit) return hit;
    }
    return cylinderComponents[0] ?? null;
  }, [cylinderComponents, selectedCompId]);

  const activeCylinderMatId: CylinderMaterialId = resolveCylinderMaterialId(
    selectedCylinder?.properties.material_3d
  );

  const handleSelectCylinderMaterial3D = (matId: CylinderMaterialId) => {
    if (!onUpdateComponentProperties) return;
    const targets =
      selectedCompId && cylinderComponents.some((c) => c.id === selectedCompId)
        ? cylinderComponents.filter((c) => c.id === selectedCompId)
        : cylinderComponents;
    for (const cyl of targets) {
      onUpdateComponentProperties(cyl.id, { material_3d: matId });
    }
    requestRenderRef.current?.();
  };

  return (
    <div className="relative flex-1 min-w-0 min-h-0 w-full bg-[#11151C] overflow-hidden select-none">
      {/* Isolated WebGL mount container (accepts 3D breadboard part drops) */}
      <div
        ref={mountRef}
        className="w-full h-full cursor-grab"
        onDragOver={(e) => {
          if (
            draggingBbPartId ||
            e.dataTransfer.types.includes('application/x-3d-bb-part')
          ) {
            e.preventDefault();
            e.dataTransfer.dropEffect = 'copy';
          }
        }}
        onDrop={(e) => {
          const partId =
            e.dataTransfer.getData('application/x-3d-bb-part') || draggingBbPartId;
          if (!partId) return;
          e.preventDefault();
          const coord =
            raycastBreadboardDropRef.current?.(e.clientX, e.clientY) ??
            findNextAvailableBreadboardSlot(partId, placedBreadboardParts);
          handlePlaceBbPart3D(partId, coord.row, coord.col);
          setDraggingBbPartId(null);
        }}
      />

      {/* Minimal Top-Left Scene Spec Status */}
      <div className="pointer-events-none absolute top-3 left-3 flex items-center gap-2 px-2.5 py-1.5 rounded-md bg-[#1B1F26] border border-[#2E3542] text-[11px] text-slate-300">
        <Box className="w-3.5 h-3.5 text-sky-400 shrink-0" />
        <span className="font-semibold text-slate-100 whitespace-nowrap">3D Digital Twin</span>
        <span className="text-slate-500">·</span>
        {collisionEnabled ? (
          collisionIssues.length > 0 ? (
            <button
              type="button"
              onClick={() => {
                setDockOpen(true);
                setIssuesDrawerOpen((o) => !o);
              }}
              title="Click to inspect 3D collision & hose routing issues"
              className="pointer-events-auto flex items-center gap-1 font-medium text-rose-400 hover:text-rose-300 underline decoration-rose-400/50 underline-offset-2 cursor-pointer whitespace-nowrap"
            >
              <AlertTriangle className="w-3.5 h-3.5" />
              {collisionIssues.length} {collisionIssues.length === 1 ? 'Collision' : 'Collisions'}
            </button>
          ) : (
            <span className="flex items-center gap-1 font-medium text-emerald-400 whitespace-nowrap">
              <CheckCircle2 className="w-3.5 h-3.5" />
              Clearance OK
            </span>
          )
        ) : (
          <span className="text-slate-400 whitespace-nowrap">Collision Guard Off</span>
        )}
      </div>

      {/* Interactive 3D Heat Map Legend & Heated/Suffering Parts Overlay */}
      {isHeatEnabled && (
        <HeatMapLegendOverlay
          placement="3d"
          simMode={simMode}
          simTime={simSnapshot ? simSnapshot.time : null}
          heatMapFocus={resolvedHeatFocus}
          heatMapConfig={heatMapConfig}
          activeTierFilter={heatTierFilter}
          severityCounts={heatAnalysis.severityCounts}
          topComponents={heatAnalysis.topComponents}
          collapsed={heatLegendCollapsed}
          onToggleCollapse={() => setHeatLegendCollapsed((v) => !v)}
          onClose={handleToggleHeatMap}
          onChangeFocus={handleChangeHeatFocus}
          onToggleTierFilter={(sev) =>
            setHeatTierFilter((cur) => (cur === sev ? null : sev))
          }
          onSelectComponent={(compId) => onSelectComp(compId)}
          onHoverComponent={setHoveredHeatCompId}
        />
      )}

      {/* Collapsible Bottom Control Dock (Zero Viewport Occlusion, Solid Surface) */}
      <div className="absolute bottom-3 left-1/2 -translate-x-1/2 flex flex-col items-center z-20 max-w-[94%]">
        {/* Expandable 3D Materials Studio Drawer anchored above the bottom dock (solid surface, zero backdrop-blur) */}
        {dockOpen && materialsPanelOpen && (
          <div
            data-testid="digital-twin-materials-panel"
            className="mb-1.5 w-[min(620px,94vw)] bg-[#1B1F26] border border-[#313948] rounded-lg shadow-2xl p-3 text-xs text-slate-200 space-y-2.5"
          >
            <div className="flex items-center justify-between border-b border-[#2E3542] pb-1.5">
              <span className="font-semibold text-violet-300 flex items-center gap-1.5">
                <Palette className="w-3.5 h-3.5 text-violet-400" />
                3D Materials &amp; Surface Finishes
              </span>
              <button
                type="button"
                onClick={() => setMaterialsPanelOpen(false)}
                className="text-[11px] text-slate-400 hover:text-white cursor-pointer"
              >
                Close
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {/* Breadboard Substrate Material */}
              <div>
                <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 mb-1">
                  Breadboard Substrate
                </div>
                <div className="flex flex-wrap gap-1">
                  {BREADBOARD_MATERIAL_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      title={opt.finishNote}
                      data-testid={`mat-breadboard-${opt.id}`}
                      onClick={() => {
                        setBreadboardMatId(opt.id);
                        if (!breadboardMode) setBreadboardMode(true);
                      }}
                      className={`inline-flex items-center gap-1.5 px-2 py-1 rounded border text-[11px] transition-colors cursor-pointer ${
                        breadboardMatId === opt.id
                          ? 'bg-teal-600/25 border-teal-400 text-teal-100'
                          : 'bg-[#11151C] border-[#2E3542] text-slate-300 hover:border-slate-500'
                      }`}
                    >
                      <span className={`w-2.5 h-2.5 rounded-sm border border-white/30 ${opt.swatchClass}`} />
                      <span>{opt.label}</span>
                    </button>
                  ))}
                </div>
              </div>

              {/* Workbench Surface Finish */}
              <div>
                <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 mb-1">
                  Workbench Top Surface
                </div>
                <div className="flex flex-wrap gap-1">
                  {WORKBENCH_MATERIAL_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      title={opt.finishNote}
                      data-testid={`mat-workbench-${opt.id}`}
                      onClick={() => setWorkbenchMatId(opt.id)}
                      className={`inline-flex items-center gap-1.5 px-2 py-1 rounded border text-[11px] transition-colors cursor-pointer ${
                        workbenchMatId === opt.id
                          ? 'bg-sky-600/25 border-sky-400 text-sky-100'
                          : 'bg-[#11151C] border-[#2E3542] text-slate-300 hover:border-slate-500'
                      }`}
                    >
                      <span className={`w-2.5 h-2.5 rounded-sm border border-white/30 ${opt.swatchClass}`} />
                      <span>{opt.label}</span>
                    </button>
                  ))}
                </div>
              </div>

              {/* Metallic Pin & Header Finish */}
              <div>
                <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 mb-1">
                  Component Pin / Lead Plating
                </div>
                <div className="flex flex-wrap gap-1">
                  {LEAD_FINISH_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      title={opt.finishNote}
                      data-testid={`mat-lead-${opt.id}`}
                      onClick={() => setLeadFinishId(opt.id)}
                      className={`inline-flex items-center gap-1.5 px-2 py-1 rounded border text-[11px] transition-colors cursor-pointer ${
                        leadFinishId === opt.id
                          ? 'bg-amber-600/25 border-amber-400 text-amber-100'
                          : 'bg-[#11151C] border-[#2E3542] text-slate-300 hover:border-slate-500'
                      }`}
                    >
                      <span className={`w-2.5 h-2.5 rounded-sm border border-white/30 ${opt.swatchClass}`} />
                      <span>{opt.label}</span>
                    </button>
                  ))}
                </div>
              </div>

              {/* Actuator / Cylinder Housing Material */}
              <div>
                <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 mb-1">
                  Actuator Barrel Alloy
                  {cylinderComponents.length === 0 && (
                    <span className="ml-1 font-normal lowercase text-slate-500">(add cylinder)</span>
                  )}
                </div>
                <div className="flex flex-wrap gap-1">
                  {CYLINDER_MATERIAL_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      disabled={cylinderComponents.length === 0}
                      title={opt.finishNote}
                      onClick={() => handleSelectCylinderMaterial3D(opt.id)}
                      className={`inline-flex items-center gap-1.5 px-2 py-1 rounded border text-[11px] transition-colors ${
                        cylinderComponents.length === 0
                          ? 'opacity-45 cursor-not-allowed bg-[#11151C] border-[#2E3542] text-slate-500'
                          : activeCylinderMatId === opt.id
                            ? 'bg-violet-600/25 border-violet-400 text-violet-100 cursor-pointer'
                            : 'bg-[#11151C] border-[#2E3542] text-slate-300 hover:border-slate-500 cursor-pointer'
                      }`}
                    >
                      <span className={`w-2.5 h-2.5 rounded-sm border border-white/30 ${opt.swatchClass}`} />
                      <span>{opt.label}</span>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Expandable Collision Diagnostics Drawer anchored above the bottom dock */}
        {dockOpen && issuesDrawerOpen && collisionEnabled && collisionIssues.length > 0 && (
          <div className="mb-1.5 w-[min(560px,92vw)] max-h-40 overflow-y-auto bg-[#1B1F26] border border-rose-500/50 rounded-lg shadow-2xl p-2.5 text-xs">
            <div className="flex items-center justify-between mb-1.5 pb-1 border-b border-[#2E3542]">
              <span className="font-semibold text-rose-300 flex items-center gap-1.5">
                <ShieldAlert className="w-3.5 h-3.5 text-rose-400" />
                3D Assembly Interference &amp; Hose Routing Alerts
              </span>
              <button
                type="button"
                onClick={() => setIssuesDrawerOpen(false)}
                className="text-[11px] text-slate-400 hover:text-white cursor-pointer"
              >
                Close
              </button>
            </div>
            <div className="space-y-1">
              {collisionIssues.map((issue) => (
                <button
                  key={issue.id}
                  type="button"
                  onClick={() => {
                    if (issue.primaryCompId) onSelectComp(issue.primaryCompId);
                  }}
                  className="w-full text-left flex items-center gap-2 px-2 py-1 rounded bg-[#14171D] hover:bg-[#232933] text-[11px] text-slate-200 transition-colors cursor-pointer"
                >
                  <AlertTriangle className="w-3 h-3 text-rose-400 shrink-0" />
                  <span className="truncate">{issue.message}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        <button
          type="button"
          onClick={() => setDockOpen((o) => !o)}
          className="flex items-center gap-1 px-2.5 py-0.5 text-[10px] font-medium text-slate-300 bg-[#1B1F26] border border-b-0 border-[#313948] rounded-t-md hover:text-white cursor-pointer"
        >
          {dockOpen ? <ChevronDown className="w-3 h-3" /> : <ChevronUp className="w-3 h-3" />}
          <span>{dockOpen ? 'Hide Controls' : 'Show 3D Controls'}</span>
        </button>

        {dockOpen && (
          <div className="flex flex-wrap items-center gap-2.5 px-3.5 py-2 bg-[#1B1F26] border border-[#313948] rounded-lg shadow-2xl text-xs">
            {/* 3D Bench Editing Tools: Orbit vs Move 3D, Grid Snap, Rotate 90°, Recenter */}
            <div className="flex items-center gap-1" role="group" aria-label="3D Bench Edit Tools">
              <button
                type="button"
                title="Orbit Inspection Mode (G)"
                aria-pressed={edit3dMode === 'inspect'}
                onClick={() => setEdit3dMode('inspect')}
                className={`flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium border transition-colors cursor-pointer ${
                  edit3dMode === 'inspect'
                    ? 'bg-sky-600/25 text-sky-300 border-sky-500/50'
                    : 'text-slate-400 hover:text-slate-100 hover:bg-[#262D3A] border-transparent'
                }`}
              >
                <Orbit className="w-3.5 h-3.5" />
                <span>Orbit</span>
              </button>
              <button
                type="button"
                title="Move 3D Objects Across Bench (G / M) — drag gizmo arrows or click-drag selected object"
                aria-pressed={edit3dMode === 'move'}
                onClick={() => setEdit3dMode('move')}
                className={`flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium border transition-colors cursor-pointer ${
                  edit3dMode === 'move'
                    ? 'bg-emerald-600/25 text-emerald-300 border-emerald-500/50'
                    : 'text-slate-400 hover:text-slate-100 hover:bg-[#262D3A] border-transparent'
                }`}
              >
                <Move className="w-3.5 h-3.5" />
                <span>Move 3D</span>
              </button>
              <button
                type="button"
                title="Snap 3D moves to 0.30m (20px) schematic grid"
                aria-pressed={snap3d}
                onClick={() => setSnap3d((s) => !s)}
                className={`flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium border transition-colors cursor-pointer ${
                  snap3d
                    ? 'bg-sky-600/20 text-sky-200 border-sky-500/40'
                    : 'text-slate-400 hover:text-slate-100 hover:bg-[#262D3A] border-transparent'
                }`}
              >
                <Grid3x3 className="w-3.5 h-3.5" />
                <span>Snap</span>
              </button>
              <button
                type="button"
                disabled={!selectedCompId && !selectedCadId}
                title="Rotate selected component or CAD model 90° (R)"
                onClick={handleRotateSelected3D}
                className={`flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium border transition-colors ${
                  selectedCompId || selectedCadId
                    ? 'text-slate-200 hover:text-white hover:bg-[#262D3A] border-[#313948] cursor-pointer'
                    : 'text-slate-600 border-transparent cursor-not-allowed'
                }`}
              >
                <RotateCw className="w-3.5 h-3.5" />
                <span>Rotate</span>
              </button>
              <button
                type="button"
                title="Recenter assembly on optical bench"
                onClick={() => recenterBenchRef.current?.()}
                className="p-1 text-slate-400 hover:text-slate-100 hover:bg-[#262D3A] rounded cursor-pointer"
              >
                <Crosshair className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="hidden xl:block h-4 w-px bg-[#2E3542]" />

            {/* Camera Presets (Front · Top · Isometric · Side) */}
            <div className="flex items-center gap-1" role="group" aria-label="Camera Presets">
              <Compass className="w-3.5 h-3.5 text-sky-400 mr-1" />
              {CAMERA_PRESET_ORDER.map((presetId) => {
                const spec = CAMERA_PRESETS[presetId];
                const isActive = activePreset === presetId;
                return (
                  <button
                    key={presetId}
                    type="button"
                    title={spec.description}
                    aria-pressed={isActive}
                    onClick={() => applyCameraPreset(presetId)}
                    className={`px-2 py-1 rounded text-[11px] font-medium transition-colors cursor-pointer ${
                      isActive
                        ? 'bg-sky-600/25 text-sky-300 border border-sky-500/50'
                        : 'text-slate-400 hover:text-slate-100 hover:bg-[#262D3A] border border-transparent'
                    }`}
                  >
                    {spec.label}
                  </button>
                );
              })}
              <button
                type="button"
                title="Reset to Isometric View"
                onClick={() => applyCameraPreset('iso')}
                className="p-1 text-slate-400 hover:text-slate-100 hover:bg-[#262D3A] rounded cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="hidden xl:block h-4 w-px bg-[#2E3542]" />

            {/* Exploded View Slider */}
            <label className="flex items-center gap-2 text-[11px] text-slate-300">
              <Layers className="w-3.5 h-3.5 text-amber-400" />
              <span>Explode</span>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={explodeFactor}
                onChange={(e) => setExplodeFactor(Number(e.target.value))}
                className="w-20 accent-sky-500 cursor-pointer"
              />
              <span className="font-mono tabular-nums text-slate-400 w-8">
                {Math.round(explodeFactor * 100)}%
              </span>
            </label>

            <div className="hidden xl:block h-4 w-px bg-[#2E3542]" />

            {/* Collision Detection Toggle & Issue Inspector */}
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setCollisionEnabled((v) => !v)}
                aria-pressed={collisionEnabled}
                className={`flex items-center gap-1.5 px-2 py-1 rounded text-[11px] font-medium border transition-colors whitespace-nowrap cursor-pointer ${
                  collisionEnabled
                    ? collisionIssues.length > 0
                      ? 'bg-rose-600/20 text-rose-300 border-rose-500/50'
                      : 'bg-emerald-600/15 text-emerald-300 border-emerald-500/40'
                    : 'text-slate-400 hover:text-slate-100 hover:bg-[#262D3A] border-transparent'
                }`}
              >
                <ShieldAlert className="w-3.5 h-3.5" />
                <span>Collision Guard</span>
              </button>

              {collisionEnabled && collisionIssues.length > 0 && (
                <button
                  type="button"
                  onClick={() => setIssuesDrawerOpen((o) => !o)}
                  className="px-2 py-1 rounded text-[11px] font-mono font-medium bg-rose-600/25 hover:bg-rose-600/35 text-rose-200 border border-rose-500/50 whitespace-nowrap cursor-pointer"
                >
                  {collisionIssues.length} {collisionIssues.length === 1 ? 'Issue' : 'Issues'}
                </button>
              )}
            </div>

            {/* 3D Heat Map Toggle */}
            <div className="hidden xl:block h-4 w-px bg-[#2E3542]" />
            <button
              type="button"
              data-testid="toggle-3d-heatmap-btn"
              aria-pressed={isHeatEnabled}
              title="Toggle 3D Thermal & Stress Heat Map (H)"
              onClick={handleToggleHeatMap}
              className={`flex items-center gap-1.5 px-2 py-1 rounded text-[11px] font-medium border transition-colors whitespace-nowrap cursor-pointer ${
                isHeatEnabled
                  ? 'bg-amber-500/20 text-amber-200 border-amber-500/50'
                  : 'text-slate-400 hover:text-slate-100 hover:bg-[#262D3A] border-transparent'
              }`}
            >
              <Flame className="w-3.5 h-3.5 text-amber-400" />
              <span>Heat</span>
            </button>

            <div className="hidden xl:block h-4 w-px bg-[#2E3542]" />
            <button
              type="button"
              data-testid="toggle-3d-breadboard-btn"
              aria-pressed={breadboardMode}
              onClick={() => {
                setBreadboardMode((v) => !v);
                setTimeout(() => requestRenderRef.current?.(), 0);
              }}
              className={`flex items-center gap-1.5 px-2.5 py-1 rounded text-[11px] font-medium border transition-colors whitespace-nowrap cursor-pointer ${
                breadboardMode
                  ? 'bg-teal-600/25 border-teal-500/60 text-teal-200'
                  : 'text-slate-400 hover:text-slate-100 hover:bg-[#262D3A] border-transparent'
              }`}
            >
              <Grid3x3 className="w-3.5 h-3.5 text-teal-400" />
              <span>Breadboard</span>
              {placedBreadboardParts.length > 0 && (
                <span className="font-mono text-[10px]">({placedBreadboardParts.length})</span>
              )}
            </button>

            <div className="hidden xl:block h-4 w-px bg-[#2E3542]" />
            <button
              type="button"
              data-testid="toggle-3d-materials-btn"
              aria-pressed={materialsPanelOpen}
              onClick={() => setMaterialsPanelOpen((v) => !v)}
              className={`flex items-center gap-1.5 px-2.5 py-1 rounded text-[11px] font-medium border transition-colors whitespace-nowrap cursor-pointer ${
                materialsPanelOpen
                  ? 'bg-violet-600/25 border-violet-500/60 text-violet-200'
                  : 'text-slate-400 hover:text-slate-100 hover:bg-[#262D3A] border-transparent'
              }`}
            >
              <Palette className="w-3.5 h-3.5 text-violet-400" />
              <span>3D Materials</span>
            </button>

            <div className="hidden xl:block h-4 w-px bg-[#2E3542]" />
            <button
              type="button"
              onClick={() => setAssetBrowserOpen(true)}
              className="flex items-center gap-1.5 px-2.5 py-1 rounded text-[11px] font-medium bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/50 text-emerald-200 transition-colors whitespace-nowrap cursor-pointer"
            >
              <Box className="w-3.5 h-3.5" />
              <span>3D Asset Browser</span>
            </button>

            {onOpenCadImport && (
              <>
                <div className="hidden xl:block h-4 w-px bg-[#2E3542]" />
                <button
                  type="button"
                  onClick={onOpenCadImport}
                  className="flex items-center gap-1.5 px-2.5 py-1 rounded text-[11px] font-medium bg-sky-600/20 hover:bg-sky-600/30 border border-sky-500/50 text-sky-200 transition-colors whitespace-nowrap cursor-pointer"
                >
                  <FileBox className="w-3.5 h-3.5" />
                  <span>Import CAD ({cadModels.length})</span>
                </button>
              </>
            )}
          </div>
        )}
      </div>

      {/* 3D Breadboard Parts & Coordinate Placement Panel (solid surface, zero backdrop-blur) */}
      {breadboardMode && (
        <div
          data-testid="digital-twin-breadboard-panel"
          className="absolute top-12 left-3 z-20 w-72 max-h-[calc(100%-8rem)] flex flex-col bg-[#1B1F26] border border-teal-500/50 rounded-lg shadow-2xl p-3 text-xs text-slate-200 space-y-2.5 overflow-hidden"
        >
          <div className="flex items-center justify-between border-b border-[#2E3542] pb-1.5 shrink-0">
            <span className="font-semibold text-teal-300 flex items-center gap-1.5">
              <Grid3x3 className="w-3.5 h-3.5 text-teal-400" />
              3D Breadboard
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                aria-pressed={showBreadboardLabels}
                onClick={() => {
                  setShowBreadboardLabels((v) => !v);
                  setTimeout(() => requestRenderRef.current?.(), 0);
                }}
                className={`text-[10px] font-mono px-1.5 py-0.5 rounded border transition-colors cursor-pointer ${
                  showBreadboardLabels
                    ? 'bg-teal-600/30 text-teal-200 border-teal-500/60'
                    : 'bg-[#11151C] text-slate-400 border-[#2E3542] hover:text-slate-200'
                }`}
                title="Toggle 3D Row (A–J) and Column (1–30) Coordinate Labels"
              >
                {showBreadboardLabels ? 'Labels: ON' : 'Labels: OFF'}
              </button>
              <button
                type="button"
                aria-label="Close 3D Breadboard panel"
                onClick={() => setBreadboardMode(false)}
                className="p-0.5 text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-1 p-0.5 rounded bg-[#11151C] border border-[#2E3542] shrink-0">
            <button
              type="button"
              data-testid="bb-tab-parts"
              onClick={() => setBreadboardSubTab('parts')}
              className={`py-1 rounded text-[11px] font-medium transition-colors cursor-pointer ${
                breadboardSubTab === 'parts'
                  ? 'bg-teal-600/30 text-teal-200'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              3D Parts ({placedBreadboardParts.length})
            </button>
            <button
              type="button"
              data-testid="bb-tab-coords"
              onClick={() => setBreadboardSubTab('coords')}
              className={`py-1 rounded text-[11px] font-medium transition-colors cursor-pointer ${
                breadboardSubTab === 'coords'
                  ? 'bg-teal-600/30 text-teal-200'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Snap Coords
            </button>
          </div>

          {breadboardSubTab === 'parts' ? (
            <div className="flex-1 min-h-0 flex flex-col gap-2 overflow-hidden">
              <div className="relative shrink-0">
                <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={bbLibSearch}
                  onChange={(e) => setBbLibSearch(e.target.value)}
                  placeholder="Search 3D parts (555, HC-SR04, LED)..."
                  data-testid="bb-parts-search"
                  className="w-full bg-[#11151C] border border-[#2E3542] rounded pl-7 pr-2 py-1 text-[11px] text-slate-100 placeholder:text-slate-500"
                />
              </div>

              <div className="flex flex-wrap gap-1 shrink-0">
                {(['All', ...HARDWARE_COMPONENT_CATEGORIES] as const).map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setBbLibCategory(cat)}
                    className={`px-1.5 py-0.5 rounded text-[10px] font-medium border transition-colors cursor-pointer ${
                      bbLibCategory === cat
                        ? 'bg-teal-600/25 border-teal-500/60 text-teal-200'
                        : 'bg-[#11151C] border-[#2E3542] text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>

              <div className="text-[10px] text-slate-400 shrink-0">
                Drag any part onto the 3D breadboard or click <strong className="text-slate-200">+</strong> to place.
              </div>

              <div className="flex-1 min-h-[120px] max-h-52 overflow-y-auto space-y-1 pr-0.5">
                {filteredBbParts.map((part) => (
                  <div
                    key={part.id}
                    draggable
                    data-testid={`bb-3d-part-${part.id}`}
                    onDragStart={(e) => {
                      setDraggingBbPartId(part.id);
                      e.dataTransfer.setData('application/x-3d-bb-part', part.id);
                      e.dataTransfer.effectAllowed = 'copy';
                    }}
                    onDragEnd={() => setDraggingBbPartId(null)}
                    className="flex items-center justify-between gap-2 px-2 py-1.5 rounded bg-[#141820] border border-[#2A313E] hover:border-teal-500/50 cursor-grab active:cursor-grabbing"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span
                          className="w-2 h-2 rounded-full shrink-0"
                          style={{ backgroundColor: part.accentColor }}
                        />
                        <span className="font-medium text-slate-100 truncate">{part.name}</span>
                      </div>
                      <div className="text-[10px] font-mono text-slate-400 truncate">
                        {part.partNumber} · {part.pinCount}P
                      </div>
                    </div>
                    <button
                      type="button"
                      title={`Place ${part.name} in 3D`}
                      data-testid={`bb-quick-place-${part.id}`}
                      onClick={() => handleQuickPlaceBbPart3D(part.id)}
                      className="shrink-0 p-1 rounded bg-teal-600/20 hover:bg-teal-600/40 border border-teal-500/40 text-teal-200 cursor-pointer"
                    >
                      <Plus className="w-3 h-3" />
                    </button>
                  </div>
                ))}
              </div>

              {placedBreadboardParts.length > 0 && (
                <div className="pt-1.5 border-t border-[#2E3542] shrink-0 space-y-1">
                  <div className="flex items-center justify-between text-[10px] text-slate-400">
                    <span className="uppercase tracking-wider font-semibold">Seated on Board</span>
                    <button
                      type="button"
                      onClick={() => setPlacedBreadboardParts([])}
                      className="text-rose-400 hover:text-rose-300 cursor-pointer"
                    >
                      Clear All
                    </button>
                  </div>
                  <div className="max-h-24 overflow-y-auto space-y-1">
                    {placedBreadboardParts.map((placed) => {
                      const partSpec = getHardwarePartSpec(placed.partId);
                      const firstCoord = placed.pinMappings[0]?.coord ?? `${placed.row}${placed.col}`;
                      return (
                        <div
                          key={placed.instanceId}
                          className="flex items-center justify-between gap-2 px-2 py-1 rounded bg-[#11151C] border border-[#2E3542]"
                        >
                          <div className="min-w-0 flex items-center gap-1.5">
                            <span className="font-mono text-[10px] text-teal-300 shrink-0">
                              {firstCoord}
                            </span>
                            <span className="truncate text-[11px] text-slate-200">
                              {partSpec?.name ?? placed.label}
                            </span>
                          </div>
                          <button
                            type="button"
                            title="Remove from 3D breadboard"
                            onClick={() =>
                              setPlacedBreadboardParts((prev) =>
                                prev.filter((item) => item.instanceId !== placed.instanceId)
                              )
                            }
                            className="text-slate-500 hover:text-rose-400 cursor-pointer shrink-0"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-2.5">
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[10px] text-slate-400 mb-1">Row (A–E / F–J)</label>
                  <select
                    value={targetRow}
                    onChange={(e) => setTargetRow(e.target.value)}
                    className="w-full bg-[#11151C] border border-[#2E3542] rounded px-2 py-1 text-xs font-mono text-slate-100"
                  >
                    {['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J'].map((r) => (
                      <option key={r} value={r}>
                        Row {r}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[10px] text-slate-400 mb-1">Column (1–30)</label>
                  <input
                    type="number"
                    min={1}
                    max={30}
                    value={targetCol}
                    onChange={(e) =>
                      setTargetCol(Math.max(1, Math.min(30, Number(e.target.value) || 1)))
                    }
                    className="w-full bg-[#11151C] border border-[#2E3542] rounded px-2 py-1 text-xs font-mono text-slate-100"
                  />
                </div>
              </div>

              <button
                type="button"
                disabled={!selectedCompId && components.length === 0}
                onClick={() => {
                  const targetComp =
                    components.find((c) => c.id === selectedCompId) || components[0];
                  if (!targetComp) return;
                  const rows = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J'];
                  const rowIdx = Math.max(0, rows.indexOf(targetRow));
                  const rowZOffsets = [-3.2, -2.5, -1.8, -1.1, -0.4, 0.4, 1.1, 1.8, 2.5, 3.2];
                  const worldX = -6.96 + (targetCol - 1) * 0.48;
                  const worldZ = rowZOffsets[rowIdx] ?? 0;
                  const center = benchCenterRef.current ?? { centerX: 400, centerY: 300 };
                  const nextXY = worldXZToSchematicXY(
                    worldX,
                    worldZ,
                    targetComp.width,
                    targetComp.height,
                    center.centerX,
                    center.centerY
                  );
                  onMoveCompLive?.(targetComp.id, nextXY.x, nextXY.y);
                  onCommitMove?.(targetComp.id, targetComp.x, targetComp.y, nextXY.x, nextXY.y);
                  onUpdateComponentProperties?.(targetComp.id, {
                    breadboard_coord: `${targetRow}${targetCol}`,
                  });
                  requestRenderRef.current?.();
                }}
                className="w-full py-1.5 rounded bg-teal-600 hover:bg-teal-500 disabled:bg-slate-800 disabled:text-slate-500 text-white font-semibold transition-colors cursor-pointer"
              >
                Snap Component to {targetRow}{targetCol}
              </button>
            </div>
          )}
        </div>
      )}

      <AssetBrowserModal
        isOpen={assetBrowserOpen}
        onClose={() => setAssetBrowserOpen(false)}
        components={components}
        onUpdateComponentProperties={(compId, patch) => {
          onUpdateComponentProperties?.(compId, patch);
          requestRenderRef.current?.();
        }}
      />
    </div>
  );
};
