import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { Box, ChevronDown, ChevronUp, Compass, FileBox, Layers, RotateCcw } from 'lucide-react';
import {
  CircuitComponent,
  CircuitConnection,
  SimulationSnapshot,
} from '../types/circuit';
import {
  DIGITAL_TYPES,
  ELECTRICAL_TYPES,
  isActuatable,
} from '../symbols/catalog';
import { ImportedCadModel } from '../core/cad/types';
import { createTwinMaterialLibrary, TwinMaterialLibrary } from './digitalTwin/materials';
import {
  ComponentRig3D,
  ConnectionTube3D,
  buildComponentAssembly3D,
  buildConnectionTube3D,
} from './digitalTwin/componentBuilders';
import {
  ImportedCadRig3D,
  buildImportedCadAssembly3D,
} from './digitalTwin/cadMeshBuilder';

interface DigitalTwinViewProps {
  components: CircuitComponent[];
  connections: CircuitConnection[];
  cadModels: ImportedCadModel[];
  selectedCompId: string | null;
  selectedCadId: string | null;
  simSnapshot: SimulationSnapshot | null;
  simRunning: boolean;
  onSelectComp: (id: string | null) => void;
  onSelectCad: (id: string | null) => void;
  onToggleActuation: (id: string) => void;
  onOpenCadImport: () => void;
}

type CameraPresetId = 'iso' | 'front' | 'top';

const CAMERA_PRESETS: Record<CameraPresetId, { pos: [number, number, number]; target: [number, number, number] }> = {
  iso: { pos: [6.8, 5.4, 7.2], target: [0, 0.45, 0] },
  front: { pos: [0, 2.8, 9.2], target: [0, 0.45, 0] },
  top: { pos: [0, 10.5, 0.01], target: [0, 0, 0] },
};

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

export const DigitalTwinView: React.FC<DigitalTwinViewProps> = ({
  components,
  connections,
  cadModels,
  selectedCompId,
  selectedCadId,
  simSnapshot,
  simRunning,
  onSelectComp,
  onSelectCad,
  onToggleActuation,
  onOpenCadImport,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [dockOpen, setDockOpen] = useState(true);
  const [explodeFactor, setExplodeFactor] = useState(0);
  const [activePreset, setActivePreset] = useState<CameraPresetId>('iso');

  // Mutable refs so React prop updates never recreate the WebGL context
  const componentsRef = useRef(components);
  const connectionsRef = useRef(connections);
  const cadModelsRef = useRef(cadModels);
  const selectedCompIdRef = useRef(selectedCompId);
  const selectedCadIdRef = useRef(selectedCadId);
  const simSnapshotRef = useRef(simSnapshot);
  const simRunningRef = useRef(simRunning);
  const explodeRef = useRef(explodeFactor);
  const callbacksRef = useRef({ onSelectComp, onSelectCad, onToggleActuation });

  componentsRef.current = components;
  connectionsRef.current = connections;
  cadModelsRef.current = cadModels;
  selectedCompIdRef.current = selectedCompId;
  selectedCadIdRef.current = selectedCadId;
  simSnapshotRef.current = simSnapshot;
  simRunningRef.current = simRunning;
  explodeRef.current = explodeFactor;
  callbacksRef.current = { onSelectComp, onSelectCad, onToggleActuation };

  // Imperative scene hooks exposed by the WebGL mount effect
  const rebuildAssemblyRef = useRef<(() => void) | null>(null);
  const rebuildCadRef = useRef<(() => void) | null>(null);
  const requestRenderRef = useRef<(() => void) | null>(null);
  const cameraGoalRef = useRef<{
    active: boolean;
    pos: [number, number, number];
    target: [number, number, number];
  }>({ active: false, pos: CAMERA_PRESETS.iso.pos, target: CAMERA_PRESETS.iso.target });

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
    camera.position.set(...CAMERA_PRESETS.iso.pos);

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
    });
    renderer.setSize(width, height);
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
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

    // Dynamic assembly & imported CAD containers
    const assemblyGroup = new THREE.Group();
    scene.add(assemblyGroup);
    const cadGroup = new THREE.Group();
    scene.add(cadGroup);

    let rigs: ComponentRig3D[] = [];
    let tubes: ConnectionTube3D[] = [];
    let cadRigs: ImportedCadRig3D[] = [];
    const rigMap = new Map<string, ComponentRig3D>();
    let currentExplode = explodeRef.current;

    const clearCadModels = () => {
      for (const cr of cadRigs) {
        cadGroup.remove(cr.root);
        disposeObjectSubtree(cr.root, cr.ownedMaterials);
      }
      cadRigs = [];
    };

    const rebuildCadModels = () => {
      clearCadModels();
      for (const model of cadModelsRef.current) {
        if (!model.visible) continue;
        const rig = buildImportedCadAssembly3D(model, mats);
        cadGroup.add(rig.root);
        cadRigs.push(rig);
      }
    };

    const clearAssembly = () => {
      for (const r of rigs) {
        assemblyGroup.remove(r.root);
        disposeObjectSubtree(r.root, r.ownedMaterials);
      }
      for (const t of tubes) {
        assemblyGroup.remove(t.mesh);
        t.mesh.geometry.dispose();
        t.material.dispose();
      }
      rigs = [];
      tubes = [];
      rigMap.clear();
    };

    const rebuildAssembly = () => {
      clearAssembly();
      const comps = componentsRef.current;
      const conns = connectionsRef.current;
      if (comps.length === 0) return;

      let minX = Infinity;
      let maxX = -Infinity;
      let minY = Infinity;
      let maxY = -Infinity;
      for (const c of comps) {
        minX = Math.min(minX, c.x);
        maxX = Math.max(maxX, c.x + c.width);
        minY = Math.min(minY, c.y);
        maxY = Math.max(maxY, c.y + c.height);
      }
      const centerX = (minX + maxX) / 2;
      const centerY = (minY + maxY) / 2;

      const compMap = new Map(comps.map((c) => [c.id, c]));

      for (const c of comps) {
        const rig = buildComponentAssembly3D(c, centerX, centerY, mats);
        assemblyGroup.add(rig.root);
        rigs.push(rig);
        rigMap.set(c.id, rig);
      }

      for (const conn of conns) {
        const fromRig = rigMap.get(conn.from_component);
        const toRig = rigMap.get(conn.to_component);
        const fc = compMap.get(conn.from_component);
        const tc = compMap.get(conn.to_component);
        if (!fromRig || !toRig || !fc || !tc) continue;
        const isDig = DIGITAL_TYPES.has(fc.type) || DIGITAL_TYPES.has(tc.type);
        const isElec = ELECTRICAL_TYPES.has(fc.type) || ELECTRICAL_TYPES.has(tc.type);
        const tube = buildConnectionTube3D(conn, fromRig, toRig, isElec, isDig);
        assemblyGroup.add(tube.mesh);
        tubes.push(tube);
      }
    };

    rebuildAssembly();
    rebuildCadModels();
    rebuildAssemblyRef.current = rebuildAssembly;
    rebuildCadRef.current = rebuildCadModels;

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
    });

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    // Raycasting for 3D selection & double-click actuation
    const raycaster = new THREE.Raycaster();
    let pointerDownPos = { x: 0, y: 0 };

    const pickTarget = (event: MouseEvent): { compId: string | null; cadId: string | null } => {
      const rect = renderer.domElement.getBoundingClientRect();
      _ndc.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
      _ndc.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(_ndc, camera);
      const hits = raycaster.intersectObjects([...assemblyGroup.children, ...cadGroup.children], true);
      for (const h of hits) {
        if (typeof h.object.userData?.cadId === 'string') {
          return { compId: null, cadId: h.object.userData.cadId };
        }
        if (typeof h.object.userData?.compId === 'string') {
          return { compId: h.object.userData.compId, cadId: null };
        }
      }
      return { compId: null, cadId: null };
    };

    const onPointerDown = (e: PointerEvent) => {
      pointerDownPos = { x: e.clientX, y: e.clientY };
    };

    const onClick = (e: MouseEvent) => {
      const dx = e.clientX - pointerDownPos.x;
      const dy = e.clientY - pointerDownPos.y;
      if (Math.hypot(dx, dy) > 5) return; // Ignore orbit drags
      const picked = pickTarget(e);
      if (picked.cadId) {
        callbacksRef.current.onSelectComp(null);
        callbacksRef.current.onSelectCad(picked.cadId);
      } else {
        callbacksRef.current.onSelectCad(null);
        callbacksRef.current.onSelectComp(picked.compId);
      }
      requestRender();
    };

    const onDblClick = (e: MouseEvent) => {
      const picked = pickTarget(e);
      if (!picked.compId) return;
      const comp = componentsRef.current.find((c) => c.id === picked.compId);
      if (comp && isActuatable(comp.type)) {
        callbacksRef.current.onToggleActuation(picked.compId);
        requestRender();
      }
    };

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('click', onClick);
    renderer.domElement.addEventListener('dblclick', onDblClick);

    // Update all 3D mechanical assemblies & hoses from SimulationSnapshot
    const updateSceneKinematics = (dt: number): boolean => {
      let animating = false;
      const snap = simSnapshotRef.current;
      const selectedId = selectedCompIdRef.current;

      // Smooth exploded-view separation
      const targetExplode = explodeRef.current;
      if (Math.abs(currentExplode - targetExplode) > 0.001) {
        currentExplode = THREE.MathUtils.damp(currentExplode, targetExplode, 8, dt);
        animating = true;
      } else {
        currentExplode = targetExplode;
      }

      // Smooth camera preset transition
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
      }

      const compMap = new Map(componentsRef.current.map((c) => [c.id, c]));

      for (const rig of rigs) {
        const comp = compMap.get(rig.compId);
        const st = snap?.componentStates[rig.compId];

        rig.selectionRing.visible = rig.compId === selectedId;
        rig.root.position.y = currentExplode * rig.explodeLift;

        // 1. Cylinder piston rod translation
        if (rig.pistonRod && rig.pistonTravel) {
          const ext = st?.position ?? 0;
          const targetX = 0.58 + ext * rig.pistonTravel;
          rig.pistonRod.position.x = THREE.MathUtils.damp(rig.pistonRod.position.x, targetX, 14, dt);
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
          const targetX = vpos * 0.22;
          rig.spool.position.x = THREE.MathUtils.damp(rig.spool.position.x, targetX, 16, dt);
          if (rig.solenoidMatA) {
            const aOn = vpos === 1;
            rig.solenoidMatA.color.setHex(aOn ? 0xf59e0b : 0x334155);
            rig.solenoidMatA.emissive.setHex(aOn ? 0xd97706 : 0x000000);
            rig.solenoidMatA.emissiveIntensity = aOn ? 1.1 : 0;
          }
          if (rig.solenoidMatB) {
            const bOn = vpos === -1;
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

        // 6. Toggle / pushbutton switch physical lever
        if (rig.lever) {
          const on = Boolean(comp?.properties.actuated);
          const targetRotX = on ? -0.45 : 0.45;
          rig.lever.rotation.x = THREE.MathUtils.damp(rig.lever.rotation.x, targetRotX, 14, dt);
        }

        // 7. Electrical / relief / digital status LEDs
        if (rig.statusLedMat) {
          const active = Boolean(st?.energized || st?.open || st?.logicOut);
          const fault = Boolean(st?.shortCircuit || st?.blown || st?.cavitation);
          if (fault) {
            rig.statusLedMat.color.setHex(0xf43f5e);
            rig.statusLedMat.emissive.setHex(0xe11d48);
            rig.statusLedMat.emissiveIntensity = 1.4;
          } else if (active) {
            const hex = rig.compType === 'lamp' ? 0x22c55e : 0xf59e0b;
            rig.statusLedMat.color.setHex(hex);
            rig.statusLedMat.emissive.setHex(hex);
            rig.statusLedMat.emissiveIntensity = 1.25;
          } else {
            rig.statusLedMat.color.setHex(0x475569);
            rig.statusLedMat.emissive.setHex(0x000000);
            rig.statusLedMat.emissiveIntensity = 0;
          }
        }
      }

      // 8. Live pressure / voltage color gradient along 3D hoses & cables
      for (const tube of tubes) {
        const cs = snap?.connectionStates[tube.connId];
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

      // 9. Imported CAD Models: selection highlight + live kinematic coupling to circuit components
      const cadMap = new Map(cadModelsRef.current.map((m) => [m.id, m]));
      const activeCadId = selectedCadIdRef.current;
      for (const cr of cadRigs) {
        const model = cadMap.get(cr.cadId);
        if (!model) continue;
        cr.selectionRing.visible = cr.cadId === activeCadId;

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
    const resizeObserver = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = Math.max(1, Math.floor(entry.contentRect.width));
        const h = Math.max(1, Math.floor(entry.contentRect.height));
        camera.aspect = w / h;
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
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('click', onClick);
      renderer.domElement.removeEventListener('dblclick', onDblClick);
      clearAssembly();
      clearCadModels();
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
      rebuildAssemblyRef.current = null;
      rebuildCadRef.current = null;
      requestRenderRef.current = null;
    };
  }, []);

  // Rebuild 3D geometry when circuit topology changes
  useEffect(() => {
    rebuildAssemblyRef.current?.();
    requestRenderRef.current?.();
  }, [components, connections]);

  // Rebuild imported CAD meshes when models or transforms/materials change
  useEffect(() => {
    rebuildCadRef.current?.();
    requestRenderRef.current?.();
  }, [cadModels]);

  // Trigger render on simulation tick, selection, or explode slider change
  useEffect(() => {
    requestRenderRef.current?.();
  }, [simSnapshot, simRunning, selectedCompId, selectedCadId, explodeFactor]);

  const applyCameraPreset = (preset: CameraPresetId) => {
    setActivePreset(preset);
    cameraGoalRef.current = {
      active: true,
      pos: CAMERA_PRESETS[preset].pos,
      target: CAMERA_PRESETS[preset].target,
    };
    requestRenderRef.current?.();
  };

  return (
    <div className="relative flex-1 min-h-0 bg-[#11151C] overflow-hidden select-none">
      {/* Isolated WebGL mount container */}
      <div ref={mountRef} className="w-full h-full cursor-grab active:cursor-grabbing" />

      {/* Minimal Top-Left Scene Spec Badge */}
      <div className="pointer-events-none absolute top-3 left-3 flex items-center gap-2 px-2.5 py-1.5 rounded-md bg-[#1B1F26]/95 border border-[#2E3542] text-[11px] text-slate-300">
        <Box className="w-3.5 h-3.5 text-sky-400" />
        <span className="font-semibold text-slate-100">3D Digital Twin</span>
        <span className="text-slate-500">·</span>
        <span className="text-slate-400">Drag to Orbit · Click to Inspect · Double-Click Valves to Actuate</span>
      </div>

      {/* Collapsible Bottom Control Dock (Zero Viewport Occlusion, Solid Surface) */}
      <div className="absolute bottom-3 left-1/2 -translate-x-1/2 flex flex-col items-center z-20 max-w-[94%]">
        <button
          type="button"
          onClick={() => setDockOpen((o) => !o)}
          className="flex items-center gap-1 px-2.5 py-0.5 text-[10px] font-medium text-slate-300 bg-[#1B1F26] border border-b-0 border-[#313948] rounded-t-md hover:text-white cursor-pointer"
        >
          {dockOpen ? <ChevronDown className="w-3 h-3" /> : <ChevronUp className="w-3 h-3" />}
          <span>{dockOpen ? 'Hide Controls' : 'Show 3D Controls'}</span>
        </button>

        {dockOpen && (
          <div className="flex flex-wrap items-center gap-3 px-3.5 py-2 bg-[#1B1F26] border border-[#313948] rounded-lg shadow-2xl text-xs">
            {/* Camera Presets */}
            <div className="flex items-center gap-1">
              <Compass className="w-3.5 h-3.5 text-sky-400 mr-1" />
              {(['iso', 'front', 'top'] as CameraPresetId[]).map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => applyCameraPreset(preset)}
                  className={`px-2 py-1 rounded text-[11px] font-medium capitalize transition-colors cursor-pointer ${
                    activePreset === preset
                      ? 'bg-sky-600/25 text-sky-300 border border-sky-500/50'
                      : 'text-slate-400 hover:text-slate-100 hover:bg-[#262D3A] border border-transparent'
                  }`}
                >
                  {preset}
                </button>
              ))}
              <button
                type="button"
                title="Reset Camera"
                onClick={() => applyCameraPreset('iso')}
                className="p-1 text-slate-400 hover:text-slate-100 hover:bg-[#262D3A] rounded cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="h-4 w-px bg-[#2E3542]" />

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
                className="w-24 accent-sky-500 cursor-pointer"
              />
              <span className="font-mono tabular-nums text-slate-400 w-8">
                {Math.round(explodeFactor * 100)}%
              </span>
            </label>

            <div className="h-4 w-px bg-[#2E3542]" />

            {/* Quick CAD Import trigger right in the 3D dock */}
            <button
              type="button"
              onClick={onOpenCadImport}
              className="flex items-center gap-1.5 px-2.5 py-1 rounded text-[11px] font-medium bg-sky-600/20 hover:bg-sky-600/30 border border-sky-500/50 text-sky-200 transition-colors cursor-pointer"
            >
              <FileBox className="w-3.5 h-3.5" />
              <span>Import CAD ({cadModels.length})</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
