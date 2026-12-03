import type { CircuitComponent, CircuitConnection } from '../types/circuit';
import type { ImportedCadModel } from '../core/cad/types';
import { SYMBOL_MAP, findPortOnComponent } from '../symbols/catalog';

export type ExportTargetKind =
  | 'circuit_file'
  | '3d_assembly'
  | 'cad_model'
  | 'project_bundle'
  | 'ecad_export';

export interface DisconnectedComponentIssue {
  id: string;
  kind:
    | 'unwired_component'
    | 'disconnected_cluster'
    | 'broken_connection'
    | 'disconnected_3d_mesh';
  severity: 'warning' | 'error';
  title: string;
  detail: string;
  componentId?: string;
  componentName?: string;
  cadId?: string;
}

export interface PreExportValidationReport {
  hasIssues: boolean;
  targetKind: ExportTargetKind;
  targetLabel: string;
  disconnectedCount: number;
  unwiredCount: number;
  clusterCount: number;
  brokenConnectionCount: number;
  disjoint3dPartCount: number;
  summary: string;
  issues: DisconnectedComponentIssue[];
}

interface Aabb3D {
  minX: number;
  minY: number;
  minZ: number;
  maxX: number;
  maxY: number;
  maxZ: number;
}

interface ShellBox extends Aabb3D {
  label: string;
}

function aabbsTouchOrOverlap(a: Aabb3D, b: Aabb3D, eps: number): boolean {
  return (
    a.minX <= b.maxX + eps &&
    a.maxX + eps >= b.minX &&
    a.minY <= b.maxY + eps &&
    a.maxY + eps >= b.minY &&
    a.minZ <= b.maxZ + eps &&
    a.maxZ + eps >= b.minZ
  );
}

function mergeShellClusterBoxes(boxes: ShellBox[], eps: number): ShellBox[][] {
  if (boxes.length <= 1) return boxes.length === 1 ? [boxes] : [];

  const n = boxes.length;
  const parent = Array.from({ length: n }, (_, i) => i);
  const find = (i: number): number => {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]];
      i = parent[i];
    }
    return i;
  };
  const unite = (a: number, b: number) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent[rb] = ra;
  };

  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      if (aabbsTouchOrOverlap(boxes[i], boxes[j], eps)) {
        unite(i, j);
      }
    }
  }

  const groups = new Map<number, ShellBox[]>();
  for (let i = 0; i < n; i++) {
    const root = find(i);
    let list = groups.get(root);
    if (!list) {
      list = [];
      groups.set(root, list);
    }
    list.push(boxes[i]);
  }
  return Array.from(groups.values());
}

/**
 * Analyzes an imported CAD model's triangle meshes to detect disjoint floating 3D geometry
 * islands separated by physical air gaps. Touching/mating parts (e.g. stacked manifold bosses)
 * are merged within a small bounding-box contact tolerance so valid assemblies do not trigger
 * false positives.
 */
export function inspectCadModelConnectivity(model: ImportedCadModel): {
  disjointPartCount: number;
  partLabels: string[];
  meshCount: number;
} {
  const shellBoxes: ShellBox[] = [];
  let meshCount = 0;

  let globalMinX = Infinity;
  let globalMinY = Infinity;
  let globalMinZ = Infinity;
  let globalMaxX = -Infinity;
  let globalMaxY = -Infinity;
  let globalMaxZ = -Infinity;

  for (let mIdx = 0; mIdx < model.meshes.length; mIdx++) {
    const part = model.meshes[mIdx];
    const pos = part.positions;
    if (!pos || pos.length < 9) continue;
    meshCount += 1;

    const triCount = Math.floor(pos.length / 9);
    const parent = Array.from({ length: triCount }, (_, i) => i);
    const find = (i: number): number => {
      while (parent[i] !== i) {
        parent[i] = parent[parent[i]];
        i = parent[i];
      }
      return i;
    };
    const unite = (a: number, b: number) => {
      const ra = find(a);
      const rb = find(b);
      if (ra !== rb) parent[rb] = ra;
    };

    const vertexOwner = new Map<string, number>();
    const triBounds: Aabb3D[] = new Array(triCount);

    for (let t = 0; t < triCount; t++) {
      const base = t * 9;
      let tMinX = Infinity;
      let tMinY = Infinity;
      let tMinZ = Infinity;
      let tMaxX = -Infinity;
      let tMaxY = -Infinity;
      let tMaxZ = -Infinity;

      for (let v = 0; v < 3; v++) {
        const x = pos[base + v * 3];
        const y = pos[base + v * 3 + 1];
        const z = pos[base + v * 3 + 2];
        if (x < tMinX) tMinX = x;
        if (y < tMinY) tMinY = y;
        if (z < tMinZ) tMinZ = z;
        if (x > tMaxX) tMaxX = x;
        if (y > tMaxY) tMaxY = y;
        if (z > tMaxZ) tMaxZ = z;

        const key = `${Math.round(x * 1000)},${Math.round(y * 1000)},${Math.round(z * 1000)}`;
        const prev = vertexOwner.get(key);
        if (prev === undefined) {
          vertexOwner.set(key, t);
        } else {
          unite(prev, t);
        }
      }

      triBounds[t] = {
        minX: tMinX,
        minY: tMinY,
        minZ: tMinZ,
        maxX: tMaxX,
        maxY: tMaxY,
        maxZ: tMaxZ,
      };

      if (tMinX < globalMinX) globalMinX = tMinX;
      if (tMinY < globalMinY) globalMinY = tMinY;
      if (tMinZ < globalMinZ) globalMinZ = tMinZ;
      if (tMaxX > globalMaxX) globalMaxX = tMaxX;
      if (tMaxY > globalMaxY) globalMaxY = tMaxY;
      if (tMaxZ > globalMaxZ) globalMaxZ = tMaxZ;
    }

    const shellBounds = new Map<number, Aabb3D>();
    for (let t = 0; t < triCount; t++) {
      const root = find(t);
      const tb = triBounds[t];
      const existing = shellBounds.get(root);
      if (!existing) {
        shellBounds.set(root, { ...tb });
      } else {
        if (tb.minX < existing.minX) existing.minX = tb.minX;
        if (tb.minY < existing.minY) existing.minY = tb.minY;
        if (tb.minZ < existing.minZ) existing.minZ = tb.minZ;
        if (tb.maxX > existing.maxX) existing.maxX = tb.maxX;
        if (tb.maxY > existing.maxY) existing.maxY = tb.maxY;
        if (tb.maxZ > existing.maxZ) existing.maxZ = tb.maxZ;
      }
    }

    let shellIdx = 0;
    const baseLabel = part.name || `Mesh_${mIdx + 1}`;
    for (const box of shellBounds.values()) {
      shellIdx += 1;
      shellBoxes.push({
        ...box,
        label: shellBounds.size > 1 ? `${baseLabel} (Shell #${shellIdx})` : baseLabel,
      });
    }
  }

  if (shellBoxes.length <= 1) {
    return {
      disjointPartCount: shellBoxes.length,
      partLabels: shellBoxes.map((b) => b.label),
      meshCount,
    };
  }

  const maxDim = Math.max(
    globalMaxX - globalMinX,
    globalMaxY - globalMinY,
    globalMaxZ - globalMinZ,
    1
  );
  const contactEps = Math.max(0.5, maxDim * 0.005);
  const clusters = mergeShellClusterBoxes(shellBoxes, contactEps);

  return {
    disjointPartCount: clusters.length,
    partLabels: clusters.map((grp, i) => grp[0]?.label || `Part #${i + 1}`),
    meshCount,
  };
}

function normalizeTag(value: unknown): string {
  return String(value ?? '').trim().toUpperCase();
}

function formatComponentLabel(comp: CircuitComponent): string {
  const symName = SYMBOL_MAP[comp.type]?.name;
  if (comp.name && comp.name.trim()) return comp.name.trim();
  return symName || comp.type;
}

function linkLogicalCouplings(
  wiredComponents: CircuitComponent[],
  adjacency: Map<string, Set<string>>
): void {
  const addEdge = (a: string, b: string) => {
    if (a === b) return;
    adjacency.get(a)?.add(b);
    adjacency.get(b)?.add(a);
  };

  // 1. Solenoid coils <-> Directional valves (solenoid_a / solenoid_b)
  const solenoidsByTag = new Map<string, string[]>();
  for (const c of wiredComponents) {
    if (c.type === 'solenoid') {
      const tag = normalizeTag(c.properties.tag ?? 'Y1');
      if (tag) {
        const list = solenoidsByTag.get(tag) ?? [];
        list.push(c.id);
        solenoidsByTag.set(tag, list);
      }
    }
  }
  for (const c of wiredComponents) {
    const tagA = normalizeTag(c.properties.solenoid_a);
    const tagB = normalizeTag(c.properties.solenoid_b);
    for (const tag of [tagA, tagB]) {
      if (!tag) continue;
      for (const solId of solenoidsByTag.get(tag) ?? []) {
        addEdge(c.id, solId);
      }
    }
  }

  // 2. Relay coils <-> Relay contacts (properties.tag)
  const relayCoilsByTag = new Map<string, string[]>();
  for (const c of wiredComponents) {
    if (c.type === 'relay' || c.type === 'relay_module') {
      const tag = normalizeTag(c.properties.tag);
      if (tag) {
        const list = relayCoilsByTag.get(tag) ?? [];
        list.push(c.id);
        relayCoilsByTag.set(tag, list);
      }
    }
  }
  for (const c of wiredComponents) {
    if (c.type === 'relay_contact_no' || c.type === 'relay_contact_nc') {
      const tag = normalizeTag(c.properties.tag);
      if (!tag) continue;
      for (const coilId of relayCoilsByTag.get(tag) ?? []) {
        addEdge(c.id, coilId);
      }
    }
  }

  // 3. Cylinders <-> Magnetic reed / limit switches (cylinder_tag)
  const cylinders = wiredComponents.filter((c) => c.type.includes('cylinder'));
  for (const sw of wiredComponents) {
    if (
      sw.type === 'reed_switch' ||
      sw.type === 'limit_switch_no' ||
      sw.type === 'limit_switch_nc' ||
      sw.type.includes('sensor')
    ) {
      const targetTag = normalizeTag(sw.properties.cylinder_tag);
      if (targetTag) {
        for (const cyl of cylinders) {
          if (
            normalizeTag(cyl.properties.tag) === targetTag ||
            normalizeTag(cyl.name) === targetTag
          ) {
            addEdge(sw.id, cyl.id);
          }
        }
      } else if (cylinders.length === 1 && sw.type === 'reed_switch') {
        addEdge(sw.id, cylinders[0].id);
      }
    }
  }
}

/**
 * Runs a fast, deterministic pre-export validation check to detect disconnected components
 * (unwired schematic parts, separate disconnected sub-circuits, broken wires/pipes, or
 * floating disconnected 3D CAD geometry) before generating any download artifact.
 */
export function validateCircuitConnectivityForExport(input: {
  components: CircuitComponent[];
  connections: CircuitConnection[];
  cadModels?: ImportedCadModel[];
  targetKind: ExportTargetKind;
  targetLabel: string;
}): PreExportValidationReport {
  const { components, connections, cadModels = [], targetKind, targetLabel } = input;
  const issues: DisconnectedComponentIssue[] = [];

  let unwiredCount = 0;
  let clusterCount = 0;
  let brokenConnectionCount = 0;
  let disjoint3dPartCount = 0;

  // Check circuit connectivity unless exporting a standalone CAD asset only
  if (targetKind !== 'cad_model') {
    const compMap = new Map<string, CircuitComponent>();
    for (const c of components) compMap.set(c.id, c);

    // Non-port schematic annotations (e.g. text_box) have 0 ports and should not trigger warnings
    const connectableComponents = components.filter(
      (c) => (SYMBOL_MAP[c.type]?.ports?.length ?? 0) > 0
    );
    const connectableSet = new Set(connectableComponents.map((c) => c.id));

    const physicalAdjacency = new Map<string, Set<string>>();
    const physicalDegree = new Map<string, number>();
    for (const c of connectableComponents) {
      physicalAdjacency.set(c.id, new Set());
      physicalDegree.set(c.id, 0);
    }

    for (const conn of connections) {
      const compA = compMap.get(conn.from_component);
      const compB = compMap.get(conn.to_component);
      if (!compA || !compB) {
        brokenConnectionCount += 1;
        issues.push({
          id: `broken_${conn.id}`,
          kind: 'broken_connection',
          severity: 'error',
          title: `Broken connection (${conn.id})`,
          detail: `Wire/pipe "${conn.id}" references a missing component (${!compA ? conn.from_component : conn.to_component}).`,
        });
        continue;
      }
      const portA = findPortOnComponent(compA, conn.from_port);
      const portB = findPortOnComponent(compB, conn.to_port);
      if (!portA || !portB) {
        brokenConnectionCount += 1;
        issues.push({
          id: `broken_port_${conn.id}`,
          kind: 'broken_connection',
          severity: 'error',
          title: `Disconnected port on ${formatComponentLabel(!portA ? compA : compB)}`,
          detail: `Connection "${conn.id}" targets an invalid port (${!portA ? conn.from_port : conn.to_port}).`,
          componentId: !portA ? compA.id : compB.id,
          componentName: formatComponentLabel(!portA ? compA : compB),
        });
        continue;
      }

      if (connectableSet.has(compA.id) && connectableSet.has(compB.id)) {
        physicalAdjacency.get(compA.id)!.add(compB.id);
        physicalAdjacency.get(compB.id)!.add(compA.id);
        physicalDegree.set(compA.id, (physicalDegree.get(compA.id) ?? 0) + 1);
        physicalDegree.set(compB.id, (physicalDegree.get(compB.id) ?? 0) + 1);
      }
    }

    const wiredComponents: CircuitComponent[] = [];
    for (const comp of connectableComponents) {
      const deg = physicalDegree.get(comp.id) ?? 0;
      if (deg === 0) {
        unwiredCount += 1;
        const name = formatComponentLabel(comp);
        issues.push({
          id: `unwired_${comp.id}`,
          kind: 'unwired_component',
          severity: 'warning',
          title: `${name} is not connected`,
          detail: `Component "${name}" (${SYMBOL_MAP[comp.type]?.name ?? comp.type}) has no wires or pipes attached.`,
          componentId: comp.id,
          componentName: name,
        });
      } else {
        wiredComponents.push(comp);
      }
    }

    // Check if the wired components themselves are split into 2+ isolated sub-circuits
    if (wiredComponents.length >= 2) {
      const coupledAdjacency = new Map<string, Set<string>>();
      for (const comp of wiredComponents) {
        coupledAdjacency.set(comp.id, new Set(physicalAdjacency.get(comp.id) ?? []));
      }
      linkLogicalCouplings(wiredComponents, coupledAdjacency);

      const visited = new Set<string>();
      const clusters: CircuitComponent[][] = [];

      for (const comp of wiredComponents) {
        if (visited.has(comp.id)) continue;
        const queue = [comp.id];
        visited.add(comp.id);
        const cluster: CircuitComponent[] = [];
        while (queue.length > 0) {
          const curId = queue.shift()!;
          const curComp = compMap.get(curId);
          if (curComp) cluster.push(curComp);
          for (const nbr of coupledAdjacency.get(curId) ?? []) {
            if (!visited.has(nbr)) {
              visited.add(nbr);
              queue.push(nbr);
            }
          }
        }
        clusters.push(cluster);
      }

      clusterCount = clusters.length;
      if (clusters.length > 1) {
        const groupSummary = clusters
          .slice(0, 4)
          .map((grp, idx) => {
            const names = grp.slice(0, 3).map(formatComponentLabel).join(', ');
            const suffix = grp.length > 3 ? ` +${grp.length - 3} more` : '';
            return `Group ${idx + 1}: ${names}${suffix}`;
          })
          .join(' · ');

        issues.push({
          id: 'disconnected_clusters',
          kind: 'disconnected_cluster',
          severity: 'warning',
          title: `${clusters.length} disconnected circuit groups detected`,
          detail: `Components are split into ${clusters.length} separate unconnected sub-circuits (${groupSummary}).`,
          componentId: clusters[1]?.[0]?.id,
          componentName: clusters[1]?.[0] ? formatComponentLabel(clusters[1][0]) : undefined,
        });
      }
    } else {
      clusterCount = wiredComponents.length;
    }
  }

  // Check 3D CAD geometry connectivity for 3D exports
  if (targetKind === '3d_assembly' || targetKind === 'cad_model') {
    const modelsToInspect =
      targetKind === 'cad_model' ? cadModels : cadModels.filter((m) => m.visible);

    for (const model of modelsToInspect) {
      const cadStats = inspectCadModelConnectivity(model);
      if (cadStats.disjointPartCount > 1) {
        disjoint3dPartCount += cadStats.disjointPartCount;
        issues.push({
          id: `cad_disjoint_${model.id}`,
          kind: 'disconnected_3d_mesh',
          severity: 'warning',
          title: `CAD model "${model.name}" has ${cadStats.disjointPartCount} floating 3D parts`,
          detail: `3D geometry contains ${cadStats.disjointPartCount} disconnected mesh shells (${cadStats.partLabels.slice(0, 3).join(', ')}).`,
          cadId: model.id,
        });
      }
    }

    // If exporting CAD-only assembly (no circuit components) with multiple visible CAD parts floating apart
    if (
      targetKind === '3d_assembly' &&
      components.length === 0 &&
      modelsToInspect.length > 1
    ) {
      const cadWorldBoxes: ShellBox[] = [];
      let maxModelDim = 1;
      for (const m of modelsToInspect) {
        const [minX, minY, minZ] = m.metadata.boundingBox.min;
        const [maxX, maxY, maxZ] = m.metadata.boundingBox.max;
        const [sx, sy, sz] = m.metadata.boundingBox.size;
        const unitScale =
          m.unitSystem === 'mm'
            ? 0.012
            : m.unitSystem === 'cm'
              ? 0.12
              : m.unitSystem === 'in'
                ? 0.3048
                : m.unitSystem === 'm'
                  ? 1.0
                  : 1.45 / Math.max(sx, sy, sz, 0.0001);
        const s = unitScale * Math.max(0.05, m.transform.scale);
        const w = (maxX - minX) * s;
        const h = (maxY - minY) * s;
        const d = (maxZ - minZ) * s;
        maxModelDim = Math.max(maxModelDim, w, h, d);
        cadWorldBoxes.push({
          label: m.name,
          minX: m.transform.x - w / 2,
          maxX: m.transform.x + w / 2,
          minY: m.transform.y,
          maxY: m.transform.y + h,
          minZ: m.transform.z - d / 2,
          maxZ: m.transform.z + d / 2,
        });
      }
      const mergedCad = mergeShellClusterBoxes(cadWorldBoxes, Math.max(0.08, maxModelDim * 0.04));
      if (mergedCad.length > 1) {
        disjoint3dPartCount += mergedCad.length;
        issues.push({
          id: 'cad_assembly_disjoint',
          kind: 'disconnected_3d_mesh',
          severity: 'warning',
          title: `${mergedCad.length} disconnected 3D CAD models in scene`,
          detail: `Visible CAD parts are separated in 3D space without mating contact (${modelsToInspect.map((m) => m.name).slice(0, 3).join(', ')}).`,
          cadId: modelsToInspect[1]?.id,
        });
      }
    }
  }

  const disconnectedCount =
    unwiredCount +
    (clusterCount > 1 ? clusterCount : 0) +
    brokenConnectionCount +
    disjoint3dPartCount;

  const hasIssues = issues.length > 0;
  let summary = `${targetLabel} passed connectivity validation with zero disconnected components.`;
  if (hasIssues) {
    const parts: string[] = [];
    if (unwiredCount > 0) {
      parts.push(`${unwiredCount} unwired component${unwiredCount === 1 ? '' : 's'}`);
    }
    if (clusterCount > 1) {
      parts.push(`${clusterCount} disconnected sub-circuits`);
    }
    if (brokenConnectionCount > 0) {
      parts.push(`${brokenConnectionCount} broken connection${brokenConnectionCount === 1 ? '' : 's'}`);
    }
    if (disjoint3dPartCount > 1) {
      parts.push(`${disjoint3dPartCount} floating 3D mesh parts`);
    }
    summary = `Detected ${parts.join(', ')} before generating ${targetLabel}.`;
  }

  return {
    hasIssues,
    targetKind,
    targetLabel,
    disconnectedCount,
    unwiredCount,
    clusterCount,
    brokenConnectionCount,
    disjoint3dPartCount,
    summary,
    issues,
  };
}
