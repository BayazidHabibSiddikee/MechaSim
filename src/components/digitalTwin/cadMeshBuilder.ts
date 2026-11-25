import * as THREE from 'three';
import { CadMaterialFinish, CadUnitSystem, ImportedCadModel } from '../../core/cad/types';
import { TwinMaterialLibrary } from './materials';

export interface ImportedCadRig3D {
  cadId: string;
  root: THREE.Group;
  contentPivot: THREE.Group;
  selectionRing: THREE.Mesh;
  basePos: THREE.Vector3;
  baseScale: number;
  ownedMaterials: THREE.Material[];
}

function resolveMaterialForFinish(
  finish: CadMaterialFinish,
  colorHex: string | undefined,
  mats: TwinMaterialLibrary,
  owned: THREE.Material[]
): THREE.Material {
  switch (finish) {
    case 'machined_steel':
      return mats.darkSteel;
    case 'anodized_aluminum':
      return mats.anodizedAluminum;
    case 'cast_iron':
      return mats.castIron;
    case 'hydraulic_blue':
      return mats.hydraulicBlue;
    case 'brass':
      return mats.brassFitting;
    case 'cad_original':
    default: {
      const mat = new THREE.MeshStandardMaterial({
        color: colorHex ? new THREE.Color(colorHex) : new THREE.Color(0x94a3b8),
        metalness: 0.55,
        roughness: 0.34,
      });
      owned.push(mat);
      return mat;
    }
  }
}

function computeUnitScaleFactor(model: ImportedCadModel): number {
  const [sx, sy, sz] = model.metadata.boundingBox.size;
  const maxDim = Math.max(sx, sy, sz, 0.0001);

  const unitMode: CadUnitSystem = model.unitSystem;
  if (unitMode === 'mm') return 0.012; // ~100 mm -> 1.2 scene units on optical bench
  if (unitMode === 'cm') return 0.12;
  if (unitMode === 'in') return 0.3048;
  if (unitMode === 'm') return 1.0;

  // 'auto': normalize imported CAD part into a clean 1.45-unit workbench footprint
  return 1.45 / maxDim;
}

/**
 * Converts an ImportedCadModel (FreeCAD / Fusion 360 / SolidWorks / STEP / STL / OBJ / GLB / 3MF / DXF)
 * into a grounded (bottom-center pivot y=0), PBR-lit, clickable Three.js assembly ready for
 * static bench mounting or live kinematic coupling to a hydraulic/pneumatic component.
 */
export function buildImportedCadAssembly3D(
  model: ImportedCadModel,
  mats: TwinMaterialLibrary
): ImportedCadRig3D {
  const root = new THREE.Group();
  const contentPivot = new THREE.Group();
  const ownedMaterials: THREE.Material[] = [];

  const unitScale = computeUnitScaleFactor(model);
  const [minX, minY, minZ] = model.metadata.boundingBox.min;
  const [maxX, maxY, maxZ] = model.metadata.boundingBox.max;
  const cx = (minX + maxX) / 2;
  const cz = (minZ + maxZ) / 2;

  const edgeMat = new THREE.LineBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.78,
  });
  ownedMaterials.push(edgeMat);

  for (const part of model.meshes) {
    if (part.positions.length >= 9) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(part.positions, 3));
      if (part.normals && part.normals.length === part.positions.length) {
        geo.setAttribute('normal', new THREE.Float32BufferAttribute(part.normals, 3));
      } else {
        geo.computeVertexNormals();
      }
      // Center on XZ and ground bottom flush on y=0 in local coordinates
      geo.translate(-cx, -minY, -cz);
      geo.scale(unitScale, unitScale, unitScale);

      const mat = resolveMaterialForFinish(model.materialFinish, part.colorHex, mats, ownedMaterials);
      const mesh = new THREE.Mesh(geo, mat);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.name = part.name;
      contentPivot.add(mesh);

      if (model.wireframeOverlay) {
        const edgesGeo = new THREE.EdgesGeometry(geo, 22);
        const edgeLines = new THREE.LineSegments(edgesGeo, edgeMat);
        contentPivot.add(edgeLines);
      }
    }

    // Explicit B-Rep / DXF / IGES edge curves
    if (part.edgePositions && part.edgePositions.length >= 6 && (model.wireframeOverlay || part.positions.length === 0)) {
      const lineGeo = new THREE.BufferGeometry();
      lineGeo.setAttribute('position', new THREE.Float32BufferAttribute(part.edgePositions, 3));
      lineGeo.translate(-cx, -minY, -cz);
      lineGeo.scale(unitScale, unitScale, unitScale);
      const segs = new THREE.LineSegments(lineGeo, edgeMat);
      contentPivot.add(segs);
    }
  }

  // Apply user transform (scale, rotation, workbench position)
  const t = model.transform;
  contentPivot.scale.setScalar(Math.max(0.05, t.scale));
  contentPivot.rotation.set(
    THREE.MathUtils.degToRad(t.rx),
    THREE.MathUtils.degToRad(t.ry),
    THREE.MathUtils.degToRad(t.rz)
  );
  root.add(contentPivot);

  const basePos = new THREE.Vector3(t.x, t.y, t.z);
  root.position.copy(basePos);

  // Ground selection ring scaled to model footprint
  const footprintX = Math.max(0.4, (maxX - minX) * unitScale * t.scale);
  const footprintZ = Math.max(0.4, (maxZ - minZ) * unitScale * t.scale);
  const ringRadius = Math.max(0.55, Math.hypot(footprintX, footprintZ) * 0.56);
  const ringGeo = new THREE.RingGeometry(ringRadius, ringRadius + 0.06, 36);
  const selectionRing = new THREE.Mesh(ringGeo, mats.selectionAccent);
  selectionRing.rotation.x = -Math.PI / 2;
  selectionRing.position.y = 0.018;
  selectionRing.visible = false;
  root.add(selectionRing);

  // Tag all descendants for 3D raycast picking, keeping selectionRing non-pickable
  root.userData.cadId = model.id;
  root.traverse((obj) => {
    obj.userData.cadId = model.id;
  });
  selectionRing.userData.isHelperOverlay = true;

  root.visible = model.visible;

  return {
    cadId: model.id,
    root,
    contentPivot,
    selectionRing,
    basePos,
    baseScale: Math.max(0.05, t.scale),
    ownedMaterials,
  };
}
