import * as THREE from 'three';
import { ComponentRig3D, ConnectionTube3D } from './componentBuilders';

export type CollisionSeverity = 'component-overlap' | 'bench-bounds' | 'hose-obstacle' | 'hose-floor' | 'hose-bend' | 'hose-pinch';

export interface CollisionIssue3D {
  id: string;
  kind: CollisionSeverity;
  message: string;
  compIds: string[];
  connIds: string[];
  /** Approximate world-space position of the interference for 3D visual markers */
  markerPos: THREE.Vector3;
}

export interface CollisionReport3D {
  collidingCompIds: Set<string>;
  invalidConnIds: Set<string>;
  issues: CollisionIssue3D[];
}

export interface BenchBounds3D {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  surfaceY: number;
}

export const DEFAULT_BENCH_BOUNDS: BenchBounds3D = {
  minX: -7.55,
  maxX: 7.55,
  minZ: -5.05,
  maxZ: 5.05,
  surfaceY: 0,
};

/** Small tolerance (meters) so flush-adjacent mounts aren't falsely flagged as colliding */
const BOX_TOLERANCE = 0.025;
/** Minimum allowed hydraulic hose bend radius in meters (at 0.015 world scale) */
const MIN_HOSE_BEND_RADIUS = 0.14;
/** Number of curve samples evaluated along each 3D hose/cable */
const HOSE_SAMPLES = 18;

/**
 * Computes a tight world-space bounding box for a 3D component rig, excluding visual-only
 * helper overlays (selection ring, collision wireframe/halo) so collision bounds reflect
 * physical hardware geometry including live cylinder piston-rod extension.
 */
export function computeComponentPhysicalBox(rig: ComponentRig3D): THREE.Box3 {
  rig.root.updateMatrixWorld(true);
  const box = new THREE.Box3();
  const meshBox = new THREE.Box3();

  rig.root.traverse((obj) => {
    if (!(obj as THREE.Mesh).isMesh) return;
    if (obj.userData?.isHelperOverlay) return;
    const mesh = obj as THREE.Mesh;
    if (!mesh.geometry.boundingBox) {
      mesh.geometry.computeBoundingBox();
    }
    if (!mesh.geometry.boundingBox) return;
    meshBox.copy(mesh.geometry.boundingBox).applyMatrix4(mesh.matrixWorld);
    box.union(meshBox);
  });

  return box;
}

/**
 * Pure 3D spatial collision detector for the Digital Twin assembly:
 * 1. Pairwise component-component AABB overlap detection (including extended piston rods)
 * 2. Optical test-bench footprint overhang detection
 * 3. Hose/cable obstacle penetration against non-endpoint components
 * 4. Hose/cable workbench/floor penetration (y < surfaceY + radius * 0.5)
 * 5. Hydraulic hose minimum bend radius / kink violation detection
 * 6. Hose-to-hose physical pinch / crossing interference detection
 */
export function detectDigitalTwinCollisions(
  rigs: ComponentRig3D[],
  tubes: ConnectionTube3D[],
  compNames: Map<string, string>,
  bench: BenchBounds3D = DEFAULT_BENCH_BOUNDS
): CollisionReport3D {
  const collidingCompIds = new Set<string>();
  const invalidConnIds = new Set<string>();
  const issues: CollisionIssue3D[] = [];

  const boxes = new Map<string, THREE.Box3>();
  const shrunkBoxes = new Map<string, THREE.Box3>();

  for (const rig of rigs) {
    const rawBox = computeComponentPhysicalBox(rig);
    boxes.set(rig.compId, rawBox);

    const shrunk = rawBox.clone();
    const size = new THREE.Vector3();
    shrunk.getSize(size);
    const ex = Math.min(BOX_TOLERANCE, size.x * 0.15);
    const ey = Math.min(BOX_TOLERANCE, size.y * 0.15);
    const ez = Math.min(BOX_TOLERANCE, size.z * 0.15);
    shrunk.min.x += ex;
    shrunk.max.x -= ex;
    shrunk.min.y += ey;
    shrunk.max.y -= ey;
    shrunk.min.z += ez;
    shrunk.max.z -= ez;
    shrunkBoxes.set(rig.compId, shrunk);
  }

  const labelOf = (id: string) => compNames.get(id) ?? id;

  // 1. Pairwise component-component overlap
  for (let i = 0; i < rigs.length; i++) {
    const a = rigs[i];
    const boxA = shrunkBoxes.get(a.compId);
    if (!boxA || boxA.isEmpty()) continue;

    for (let j = i + 1; j < rigs.length; j++) {
      const b = rigs[j];
      const boxB = shrunkBoxes.get(b.compId);
      if (!boxB || boxB.isEmpty()) continue;

      if (boxA.intersectsBox(boxB)) {
        const inter = boxA.clone().intersect(boxB);
        const center = new THREE.Vector3();
        inter.getCenter(center);

        collidingCompIds.add(a.compId);
        collidingCompIds.add(b.compId);
        issues.push({
          id: `overlap:${a.compId}:${b.compId}`,
          kind: 'component-overlap',
          message: `Physical overlap between ${labelOf(a.compId)} and ${labelOf(b.compId)}`,
          compIds: [a.compId, b.compId],
          connIds: [],
          markerPos: center,
        });
      }
    }
  }

  // 2. Workbench footprint boundary check
  for (const rig of rigs) {
    const box = boxes.get(rig.compId);
    if (!box || box.isEmpty()) continue;
    if (
      box.min.x < bench.minX ||
      box.max.x > bench.maxX ||
      box.min.z < bench.minZ ||
      box.max.z > bench.maxZ
    ) {
      const center = new THREE.Vector3();
      box.getCenter(center);
      collidingCompIds.add(rig.compId);
      issues.push({
        id: `bounds:${rig.compId}`,
        kind: 'bench-bounds',
        message: `${labelOf(rig.compId)} extends beyond the hydraulic test-bench boundary`,
        compIds: [rig.compId],
        connIds: [],
        markerPos: center,
      });
    }
  }

  // Pre-sample curves for obstacle, floor, bend-radius, and hose-to-hose checks
  const tubeSamples = new Map<string, THREE.Vector3[]>();
  const sphere = new THREE.Sphere();
  const segA = new THREE.Vector3();
  const segB = new THREE.Vector3();

  for (const tube of tubes) {
    // Physical checks need samples spaced by distance along the hose, not by the spline's
    // parameter t. Equal-t samples bunch up around low-curvature spans and can make the
    // finite-difference bend-radius estimate report false kinks.
    const pts = tube.curve.getSpacedPoints(HOSE_SAMPLES);
    tubeSamples.set(tube.connId, pts);

    let floorViolationPos: THREE.Vector3 | null = null;
    let obstacleHit: { compId: string; pos: THREE.Vector3 } | null = null;
    let sharpBendPos: THREE.Vector3 | null = null;

    // 3 & 4. Check interior points against workbench floor and third-party components
    for (let k = 2; k <= HOSE_SAMPLES - 2; k++) {
      const pt = pts[k];

      if (!floorViolationPos && pt.y < bench.surfaceY + tube.radius * 0.5) {
        floorViolationPos = pt.clone();
      }

      if (!obstacleHit) {
        sphere.set(pt, tube.radius * 0.9);
        for (const rig of rigs) {
          if (rig.compId === tube.fromCompId || rig.compId === tube.toCompId) continue;
          const obstacleBox = shrunkBoxes.get(rig.compId);
          if (obstacleBox && !obstacleBox.isEmpty() && obstacleBox.intersectsSphere(sphere)) {
            obstacleHit = { compId: rig.compId, pos: pt.clone() };
            break;
          }
        }
      }
    }

    // 5. Minimum bend radius check for hydraulic/pneumatic hoses (kinking guard)
    if (tube.domain === 'fluid') {
      const chordLen = pts[0].distanceTo(pts[pts.length - 1]);
      if (chordLen < 0.22) {
        sharpBendPos = pts[Math.floor(pts.length / 2)].clone();
      } else {
        for (let k = 2; k <= HOSE_SAMPLES - 2; k++) {
          segA.subVectors(pts[k], pts[k - 1]);
          segB.subVectors(pts[k + 1], pts[k]);
          const lenA = segA.length();
          const lenB = segB.length();
          if (lenA < 1e-4 || lenB < 1e-4) continue;
          const cosTheta = THREE.MathUtils.clamp(segA.dot(segB) / (lenA * lenB), -1, 1);
          const turnAngle = Math.acos(cosTheta);
          if (turnAngle > 0.05) {
            const avgLen = 0.5 * (lenA + lenB);
            const approxRadius = avgLen / turnAngle;
            if (approxRadius < MIN_HOSE_BEND_RADIUS) {
              sharpBendPos = pts[k].clone();
              break;
            }
          }
        }
      }
    }

    if (obstacleHit) {
      invalidConnIds.add(tube.connId);
      collidingCompIds.add(obstacleHit.compId);
      issues.push({
        id: `hose-obs:${tube.connId}:${obstacleHit.compId}`,
        kind: 'hose-obstacle',
        message: `Hose (${labelOf(tube.fromCompId)} → ${labelOf(tube.toCompId)}) collides with ${labelOf(obstacleHit.compId)}`,
        compIds: [obstacleHit.compId],
        connIds: [tube.connId],
        markerPos: obstacleHit.pos,
      });
    }

    if (floorViolationPos) {
      invalidConnIds.add(tube.connId);
      issues.push({
        id: `hose-floor:${tube.connId}`,
        kind: 'hose-floor',
        message: `Hose (${labelOf(tube.fromCompId)} → ${labelOf(tube.toCompId)}) penetrates workbench surface`,
        compIds: [],
        connIds: [tube.connId],
        markerPos: floorViolationPos,
      });
    }

    if (sharpBendPos) {
      invalidConnIds.add(tube.connId);
      issues.push({
        id: `hose-bend:${tube.connId}`,
        kind: 'hose-bend',
        message: `Hose (${labelOf(tube.fromCompId)} → ${labelOf(tube.toCompId)}) violates minimum bend radius`,
        compIds: [],
        connIds: [tube.connId],
        markerPos: sharpBendPos,
      });
    }
  }

  // 6. Hose-to-hose physical pinch detection (between disjoint fluid hose pairs)
  for (let i = 0; i < tubes.length; i++) {
    const tA = tubes[i];
    if (tA.domain !== 'fluid') continue;
    const ptsA = tubeSamples.get(tA.connId);
    if (!ptsA) continue;

    for (let j = i + 1; j < tubes.length; j++) {
      const tB = tubes[j];
      if (tB.domain !== 'fluid') continue;
      // Skip hoses sharing an endpoint manifold port
      if (
        tA.fromCompId === tB.fromCompId ||
        tA.fromCompId === tB.toCompId ||
        tA.toCompId === tB.fromCompId ||
        tA.toCompId === tB.toCompId
      ) {
        continue;
      }
      const ptsB = tubeSamples.get(tB.connId);
      if (!ptsB) continue;

      const minClearance = (tA.radius + tB.radius) * 0.85;
      const minClearSq = minClearance * minClearance;
      let hitPos: THREE.Vector3 | null = null;

      for (let a = 3; a <= HOSE_SAMPLES - 3 && !hitPos; a++) {
        for (let b = 3; b <= HOSE_SAMPLES - 3; b++) {
          if (ptsA[a].distanceToSquared(ptsB[b]) < minClearSq) {
            hitPos = ptsA[a].clone().add(ptsB[b]).multiplyScalar(0.5);
            break;
          }
        }
      }

      if (hitPos) {
        invalidConnIds.add(tA.connId);
        invalidConnIds.add(tB.connId);
        issues.push({
          id: `hose-pinch:${tA.connId}:${tB.connId}`,
          kind: 'hose-pinch',
          message: `Hose pinch between (${labelOf(tA.fromCompId)}→${labelOf(tA.toCompId)}) and (${labelOf(tB.fromCompId)}→${labelOf(tB.toCompId)})`,
          compIds: [],
          connIds: [tA.connId, tB.connId],
          markerPos: hitPos,
        });
      }
    }
  }

  return { collidingCompIds, invalidConnIds, issues };
}
