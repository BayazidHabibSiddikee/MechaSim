import { CadAssemblyNode, CadMeshGeometryData, CadSourceApp } from './types';

export interface StepParseOutput {
  software: string;
  detectedSourceApp: CadSourceApp;
  schema: string;
  author?: string;
  assemblyTree: CadAssemblyNode[];
  meshes: CadMeshGeometryData[];
  notes: string[];
}

interface Vec3 {
  x: number;
  y: number;
  z: number;
}

function splitTopLevelArgs(argStr: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let inQuote = false;
  let cur = '';
  for (let i = 0; i < argStr.length; i++) {
    const ch = argStr[i];
    if (ch === "'") {
      inQuote = !inQuote;
      cur += ch;
    } else if (!inQuote && ch === '(') {
      depth++;
      cur += ch;
    } else if (!inQuote && ch === ')') {
      depth--;
      cur += ch;
    } else if (!inQuote && depth === 0 && ch === ',') {
      parts.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  if (cur.trim().length > 0) parts.push(cur.trim());
  return parts;
}

function unquote(s: string): string {
  const t = s.trim();
  if (t.startsWith("'") && t.endsWith("'")) return t.slice(1, -1).replace(/''/g, "'");
  return t;
}

function extractRefIds(s: string): number[] {
  const ids: number[] = [];
  const re = /#(\d+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(s)) !== null) {
    ids.push(Number(m[1]));
  }
  return ids;
}

function parseTuple3(s: string): Vec3 | null {
  const inner = s.trim().replace(/^\(/, '').replace(/\)$/, '');
  const nums = inner.split(',').map((n) => Number(n.trim()));
  if (nums.length >= 3 && nums.slice(0, 3).every((n) => Number.isFinite(n))) {
    return { x: nums[0], y: nums[1], z: nums[2] };
  }
  return null;
}

function triangulateLoop(pts: Vec3[], outPositions: number[], outEdges: number[]) {
  if (pts.length < 3) return;
  // Emit crisp CAD edge wireframe segments around the loop
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    outEdges.push(a.x, a.y, a.z, b.x, b.y, b.z);
  }
  // Fan triangulation for planar polygons (standard for STEP POLY_LOOP & planar faces)
  const p0 = pts[0];
  for (let i = 1; i + 1 < pts.length; i++) {
    const p1 = pts[i];
    const p2 = pts[i + 1];
    outPositions.push(p0.x, p0.y, p0.z, p1.x, p1.y, p1.z, p2.x, p2.y, p2.z);
  }
}

/**
 * Parses ISO 10303-21 STEP (.step / .stp) files exported from FreeCAD, Fusion 360, or SolidWorks.
 * Extracts header metadata, PRODUCT / MANIFOLD_SOLID_BREP hierarchy, CARTESIAN_POINT coordinates,
 * EDGE_CURVE wireframe topology, and triangulated POLY_LOOP / EDGE_LOOP faces.
 */
export function parseStepText(text: string): StepParseOutput {
  const notes: string[] = [];
  const normalized = text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\r?\n/g, ' ');

  // 1. Parse HEADER metadata
  let schema = 'AP214';
  let software = 'STEP ISO 10303-21';
  let author: string | undefined;
  let detectedSourceApp: CadSourceApp = 'exchange';

  const schemaMatch = normalized.match(/FILE_SCHEMA\s*\(\s*\(\s*'([^']+)'/i);
  if (schemaMatch) schema = schemaMatch[1];

  const fnMatch = normalized.match(/FILE_NAME\s*\(([^;]+)\)/i);
  if (fnMatch) {
    const args = splitTopLevelArgs(fnMatch[1]);
    if (args[2]) author = unquote(args[2].replace(/^\(|\)$/g, ''));
    const origSys = args.slice(4).join(' ');
    if (/freecad|opencascade/i.test(origSys)) {
      detectedSourceApp = 'freecad';
      software = 'FreeCAD (STEP Export)';
    } else if (/fusion|autodesk/i.test(origSys)) {
      detectedSourceApp = 'fusion360';
      software = 'Autodesk Fusion 360 (STEP Export)';
    } else if (/solidworks/i.test(origSys)) {
      detectedSourceApp = 'solidworks';
      software = 'SOLIDWORKS (STEP Export)';
    } else if (args[5]) {
      software = unquote(args[5]) || software;
    }
  }

  // 2. Parse DATA entities (#id = TYPE(args);)
  const dataIdx = normalized.indexOf('DATA;');
  const dataBody = dataIdx >= 0 ? normalized.slice(dataIdx + 5) : normalized;
  const statements = dataBody.split(';');

  const points = new Map<number, Vec3>();
  const vertices = new Map<number, number>(); // vertexId -> pointId
  const edgeCurves = new Map<number, [number, number]>(); // edgeId -> [v1, v2]
  const orientedEdges = new Map<number, { edgeId: number; sameSense: boolean }>();
  const polyLoops = new Map<number, number[]>(); // loopId -> pointIds[]
  const edgeLoops = new Map<number, number[]>(); // loopId -> orientedEdgeIds[]
  const products: string[] = [];
  const solidNames: string[] = [];

  const entityRe = /^\s*#(\d+)\s*=\s*([A-Z0-9_]+)\s*\(([\s\S]*)\)\s*$/i;

  for (const stmt of statements) {
    const m = stmt.match(entityRe);
    if (!m) continue;
    const id = Number(m[1]);
    const type = m[2].toUpperCase();
    const args = splitTopLevelArgs(m[3]);

    if (type === 'CARTESIAN_POINT' && args.length >= 2) {
      const pt = parseTuple3(args[1]);
      if (pt) points.set(id, pt);
    } else if (type === 'VERTEX_POINT' && args.length >= 2) {
      const refs = extractRefIds(args[1]);
      if (refs.length > 0) vertices.set(id, refs[0]);
    } else if (type === 'EDGE_CURVE' && args.length >= 3) {
      const v1 = extractRefIds(args[1])[0];
      const v2 = extractRefIds(args[2])[0];
      if (v1 !== undefined && v2 !== undefined) edgeCurves.set(id, [v1, v2]);
    } else if (type === 'ORIENTED_EDGE' && args.length >= 5) {
      const eRef = extractRefIds(args[3])[0];
      const sense = args[4].trim().toUpperCase() !== '.F.';
      if (eRef !== undefined) orientedEdges.set(id, { edgeId: eRef, sameSense: sense });
    } else if (type === 'POLY_LOOP' && args.length >= 2) {
      const refs = extractRefIds(args[1]);
      if (refs.length >= 3) polyLoops.set(id, refs);
    } else if (type === 'EDGE_LOOP' && args.length >= 2) {
      const refs = extractRefIds(args[1]);
      if (refs.length >= 2) edgeLoops.set(id, refs);
    } else if (type === 'PRODUCT' && args.length >= 2) {
      const pName = unquote(args[1]) || unquote(args[0]);
      if (pName) products.push(pName);
    } else if ((type === 'MANIFOLD_SOLID_BREP' || type === 'CLOSED_SHELL') && args.length >= 1) {
      const sName = unquote(args[0]);
      if (sName) solidNames.push(sName);
    }
  }

  // 3. Build mesh triangles + wireframe edges from POLY_LOOP, EDGE_LOOP, and EDGE_CURVE
  const positions: number[] = [];
  const edgePositions: number[] = [];

  for (const ptIds of polyLoops.values()) {
    const loopPts: Vec3[] = [];
    for (const pid of ptIds) {
      const p = points.get(pid);
      if (p) loopPts.push(p);
    }
    triangulateLoop(loopPts, positions, edgePositions);
  }

  for (const oeIds of edgeLoops.values()) {
    const loopPts: Vec3[] = [];
    for (const oeId of oeIds) {
      const oe = orientedEdges.get(oeId);
      if (!oe) continue;
      const ec = edgeCurves.get(oe.edgeId);
      if (!ec) continue;
      const startVert = oe.sameSense ? ec[0] : ec[1];
      const ptId = vertices.get(startVert);
      const pt = ptId !== undefined ? points.get(ptId) : undefined;
      if (pt) loopPts.push(pt);
    }
    if (loopPts.length >= 3) {
      triangulateLoop(loopPts, positions, edgePositions);
    }
  }

  // Add remaining edge curves into wireframe if no edge_loops emitted them
  if (edgePositions.length === 0 && edgeCurves.size > 0) {
    for (const [v1, v2] of edgeCurves.values()) {
      const p1Id = vertices.get(v1);
      const p2Id = vertices.get(v2);
      const p1 = p1Id !== undefined ? points.get(p1Id) : undefined;
      const p2 = p2Id !== undefined ? points.get(p2Id) : undefined;
      if (p1 && p2) {
        edgePositions.push(p1.x, p1.y, p1.z, p2.x, p2.y, p2.z);
      }
    }
  }

  // If the STEP file only had curved B-Rep faces without planar loops, synthesize a bounding solid from real CARTESIAN_POINT cloud
  if (positions.length === 0 && points.size >= 4) {
    let minX = Infinity, minY = Infinity, minZ = Infinity;
    let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
    for (const p of points.values()) {
      minX = Math.min(minX, p.x);
      minY = Math.min(minY, p.y);
      minZ = Math.min(minZ, p.z);
      maxX = Math.max(maxX, p.x);
      maxY = Math.max(maxY, p.y);
      maxZ = Math.max(maxZ, p.z);
    }
    if (maxX > minX || maxY > minY || maxZ > minZ) {
      const box = buildBoxTriangles(minX, minY, minZ, maxX, maxY, maxZ);
      positions.push(...box.positions);
      if (edgePositions.length === 0) edgePositions.push(...box.edges);
      notes.push(
        `Synthesized bounding envelope from ${points.size} STEP CARTESIAN_POINT entities (curved NURBS faces present).`
      );
    }
  }

  const partLabels = solidNames.length > 0 ? solidNames : products.length > 0 ? products : ['STEP Solid Body'];
  const assemblyTree: CadAssemblyNode[] = partLabels.map((label, idx) => ({
    id: `step_part_${idx + 1}`,
    name: label,
    type: solidNames.length > 0 ? 'ManifoldSolidBRep' : 'Product',
  }));

  notes.push(
    `Parsed ${points.size} vertices, ${edgeCurves.size} B-Rep edges, ${polyLoops.size + edgeLoops.size} face loops (${schema}).`
  );

  return {
    software,
    detectedSourceApp,
    schema,
    author,
    assemblyTree,
    meshes: [
      {
        name: partLabels[0] || 'STEP Assembly',
        positions,
        edgePositions,
        colorHex: '#94A3B8',
      },
    ],
    notes,
  };
}

/**
 * Parses IGES (.iges / .igs) ASCII CAD exchange files (Type 110 Line, Type 100 Arc, Type 106 Copious Data).
 */
export function parseIgesText(text: string): StepParseOutput {
  const lines = text.split(/\r?\n/);
  const paramData = new Map<number, string>();
  const dirTypes = new Map<number, number>();
  let software = 'IGES 5.3 CAD Exchange';

  for (const line of lines) {
    if (line.length < 73) continue;
    const sec = line[72];
    if (sec === 'G') {
      if (/freecad/i.test(line)) software = 'FreeCAD (IGES Export)';
      else if (/solidworks/i.test(line)) software = 'SOLIDWORKS (IGES Export)';
      else if (/fusion|autodesk/i.test(line)) software = 'Autodesk Fusion 360 (IGES Export)';
    } else if (sec === 'D') {
      const seq = Number(line.slice(73, 80).trim());
      if (seq % 2 === 1) {
        const entityType = Number(line.slice(0, 8).trim());
        dirTypes.set(seq, entityType);
      }
    } else if (sec === 'P') {
      const dirPtr = Number(line.slice(64, 72).trim());
      const chunk = line.slice(0, 64).trim();
      paramData.set(dirPtr, (paramData.get(dirPtr) ?? '') + chunk);
    }
  }

  const edgePositions: number[] = [];
  const positions: number[] = [];
  let entityCount = 0;

  for (const [dirSeq, raw] of paramData.entries()) {
    const etype = dirTypes.get(dirSeq);
    const cleaned = raw.replace(/;.*$/, '');
    const nums = cleaned.split(',').map((s) => Number(s.trim().replace(/D/gi, 'E')));
    if (etype === 110 && nums.length >= 7) {
      // Type 110: 3D Line (x1, y1, z1, x2, y2, z2)
      if (nums.slice(1, 7).every(Number.isFinite)) {
        edgePositions.push(nums[1], nums[2], nums[3], nums[4], nums[5], nums[6]);
        entityCount++;
      }
    } else if (etype === 100 && nums.length >= 7) {
      // Type 100: Circular Arc (zt, x1, y1, x2, y2, x3, y3)
      const zt = nums[1];
      const cx = nums[2];
      const cy = nums[3];
      const sx = nums[4];
      const sy = nums[5];
      const ex = nums[6];
      const ey = nums[7];
      const r = Math.hypot(sx - cx, sy - cy);
      if (Number.isFinite(r) && r > 0) {
        const a0 = Math.atan2(sy - cy, sx - cx);
        let a1 = Math.atan2(ey - cy, ex - cx);
        if (a1 <= a0) a1 += Math.PI * 2;
        const segs = 16;
        for (let i = 0; i < segs; i++) {
          const t0 = a0 + ((a1 - a0) * i) / segs;
          const t1 = a0 + ((a1 - a0) * (i + 1)) / segs;
          edgePositions.push(
            cx + Math.cos(t0) * r,
            cy + Math.sin(t0) * r,
            zt,
            cx + Math.cos(t1) * r,
            cy + Math.sin(t1) * r,
            zt
          );
        }
        entityCount++;
      }
    }
  }

  return {
    software,
    detectedSourceApp: /freecad/i.test(software)
      ? 'freecad'
      : /solidworks/i.test(software)
        ? 'solidworks'
        : /fusion/i.test(software)
          ? 'fusion360'
          : 'exchange',
    schema: 'IGES 5.3',
    assemblyTree: [{ id: 'iges_root', name: 'IGES Entity Group', type: 'IGESModel' }],
    meshes: [{ name: 'IGES Geometry', positions, edgePositions, colorHex: '#38BDF8' }],
    notes: [`Parsed ${entityCount} IGES geometric entities (${edgePositions.length / 6} edge segments).`],
  };
}

/**
 * Parses AutoCAD / FreeCAD / SolidWorks DXF files (LINE, CIRCLE, LWPOLYLINE, 3DFACE).
 */
export function parseDxfText(text: string): StepParseOutput {
  const lines = text.split(/\r?\n/).map((l) => l.trim());
  const positions: number[] = [];
  const edgePositions: number[] = [];
  let entityCount = 0;

  let i = 0;
  while (i + 1 < lines.length) {
    const code = lines[i];
    const val = lines[i + 1];
    if (code === '0' && (val === 'LINE' || val === 'CIRCLE' || val === '3DFACE' || val === 'LWPOLYLINE')) {
      const entityType = val;
      const fields: Array<[number, string]> = [];
      i += 2;
      while (i + 1 < lines.length && lines[i] !== '0') {
        fields.push([Number(lines[i]), lines[i + 1]]);
        i += 2;
      }
      const getNum = (c: number, def = 0) => {
        const hit = fields.find(([fc]) => fc === c);
        const n = hit ? Number(hit[1]) : def;
        return Number.isFinite(n) ? n : def;
      };

      if (entityType === 'LINE') {
        edgePositions.push(
          getNum(10),
          getNum(20),
          getNum(30),
          getNum(11),
          getNum(21),
          getNum(31)
        );
        entityCount++;
      } else if (entityType === 'CIRCLE') {
        const cx = getNum(10);
        const cy = getNum(20);
        const cz = getNum(30);
        const r = getNum(40, 10);
        const segs = 24;
        for (let s = 0; s < segs; s++) {
          const a0 = (s / segs) * Math.PI * 2;
          const a1 = ((s + 1) / segs) * Math.PI * 2;
          edgePositions.push(
            cx + Math.cos(a0) * r,
            cy + Math.sin(a0) * r,
            cz,
            cx + Math.cos(a1) * r,
            cy + Math.sin(a1) * r,
            cz
          );
        }
        entityCount++;
      } else if (entityType === '3DFACE') {
        const pts: Vec3[] = [
          { x: getNum(10), y: getNum(20), z: getNum(30) },
          { x: getNum(11), y: getNum(21), z: getNum(31) },
          { x: getNum(12), y: getNum(22), z: getNum(32) },
          { x: getNum(13, getNum(12)), y: getNum(23, getNum(22)), z: getNum(33, getNum(32)) },
        ];
        triangulateLoop(pts, positions, edgePositions);
        entityCount++;
      } else if (entityType === 'LWPOLYLINE') {
        const xs = fields.filter(([c]) => c === 10).map(([, v]) => Number(v));
        const ys = fields.filter(([c]) => c === 20).map(([, v]) => Number(v));
        const closed = (getNum(70) & 1) === 1;
        const count = Math.min(xs.length, ys.length);
        for (let k = 0; k + 1 < count; k++) {
          edgePositions.push(xs[k], ys[k], 0, xs[k + 1], ys[k + 1], 0);
        }
        if (closed && count >= 3) {
          edgePositions.push(xs[count - 1], ys[count - 1], 0, xs[0], ys[0], 0);
        }
        entityCount++;
      }
      continue;
    }
    i += 2;
  }

  return {
    software: 'DXF Drawing Exchange',
    detectedSourceApp: 'exchange',
    schema: 'AutoCAD DXF',
    assemblyTree: [{ id: 'dxf_root', name: 'DXF Entities', type: 'DXFDrawing' }],
    meshes: [{ name: 'DXF Geometry', positions, edgePositions, colorHex: '#38BDF8' }],
    notes: [`Parsed ${entityCount} DXF entities (${positions.length / 9} faces, ${edgePositions.length / 6} edges).`],
  };
}

/** Pure helper to generate a 12-triangle axis-aligned box + 12 edge lines. */
export function buildBoxTriangles(
  x0: number,
  y0: number,
  z0: number,
  x1: number,
  y1: number,
  z1: number
): { positions: number[]; edges: number[] } {
  const c: Vec3[] = [
    { x: x0, y: y0, z: z0 },
    { x: x1, y: y0, z: z0 },
    { x: x1, y: y1, z: z0 },
    { x: x0, y: y1, z: z0 },
    { x: x0, y: y0, z: z1 },
    { x: x1, y: y0, z: z1 },
    { x: x1, y: y1, z: z1 },
    { x: x0, y: y1, z: z1 },
  ];
  const faces: Array<[number, number, number, number]> = [
    [0, 3, 2, 1], // -Z
    [4, 5, 6, 7], // +Z
    [0, 1, 5, 4], // -Y
    [3, 7, 6, 2], // +Y
    [0, 4, 7, 3], // -X
    [1, 2, 6, 5], // +X
  ];
  const positions: number[] = [];
  for (const [a, b, d, e] of faces) {
    positions.push(
      c[a].x, c[a].y, c[a].z,
      c[b].x, c[b].y, c[b].z,
      c[d].x, c[d].y, c[d].z,
      c[a].x, c[a].y, c[a].z,
      c[d].x, c[d].y, c[d].z,
      c[e].x, c[e].y, c[e].z
    );
  }
  const edgePairs: Array<[number, number]> = [
    [0, 1], [1, 2], [2, 3], [3, 0],
    [4, 5], [5, 6], [6, 7], [7, 4],
    [0, 4], [1, 5], [2, 6], [3, 7],
  ];
  const edges: number[] = [];
  for (const [a, b] of edgePairs) {
    edges.push(c[a].x, c[a].y, c[a].z, c[b].x, c[b].y, c[b].z);
  }
  return { positions, edges };
}
