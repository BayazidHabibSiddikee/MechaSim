import { CircuitComponent, CircuitConnection, Point, PortSide } from '../types/circuit';
import { findPortOnComponent, routeOrthogonalWire } from '../symbols/catalog';
import { getComponentWorldBounds } from './marqueeSelection';
import { buildManualOrthogonalPath, snapCoord } from './wireRouter';

export type AutoLayoutOrientation = 'auto' | 'horizontal' | 'vertical';

export interface AutoLayoutOptions {
  gridSize?: number;
  snapToGrid?: boolean;
  orientation?: AutoLayoutOrientation;
  channelGap?: number;
  crossGap?: number;
}

export interface LayoutMetrics {
  wireCrossings: number;
  overlappingWirePairs: number;
  wireOverlapLength: number;
  componentOverlaps: number;
  totalWireLength: number;
  totalBends: number;
}

export interface AutoLayoutResult {
  components: CircuitComponent[];
  connections: CircuitConnection[];
  positions: Record<string, Point>;
  movedCount: number;
  orientation: 'horizontal' | 'vertical';
  crossingsBefore: number;
  crossingsAfter: number;
  overlappingWirePairsBefore: number;
  overlappingWirePairsAfter: number;
  componentOverlapsAfter: number;
  historyLabel: string;
}

const SOURCE_ROLE_TYPES = new Set([
  'dc_supply',
  'battery',
  'ac_source',
  'vcc',
  'pump',
  'gear_pump',
  'variable_pump',
  'compressor',
  'air_supply',
  'hydraulic_power_unit',
  'function_generator',
  'clock_generator',
  'plc_cpu',
  'plc_cpu_16',
  'mcu_arduino',
  'mcu_esp32',
  'mcu_stm32',
  'switch_push',
  'switch_push_nc',
  'switch_toggle',
  'estop_nc',
]);

const SINK_ROLE_TYPES = new Set([
  'ground',
  'tank',
  'hydraulic_tank',
  'exhaust',
  'cylinder_single',
  'cylinder_double',
  'hydraulic_motor',
  'pneumatic_motor',
  'dc_motor',
  'stepper_motor',
  'led',
  'lamp',
  'buzzer',
  'oscilloscope',
  'logic_analyzer',
]);

interface OrthoSeg {
  connId: string;
  connIdx: number;
  a: Point;
  b: Point;
  isHoriz: boolean;
  isVert: boolean;
}

function sharesEndpointPort(c1: CircuitConnection, c2: CircuitConnection): boolean {
  const a1 = `${c1.from_component}::${c1.from_port}`;
  const b1 = `${c1.to_component}::${c1.to_port}`;
  const a2 = `${c2.from_component}::${c2.from_port}`;
  const b2 = `${c2.to_component}::${c2.to_port}`;
  return a1 === a2 || a1 === b2 || b1 === a2 || b1 === b2;
}

function boxesOverlap(
  a: { minX: number; minY: number; maxX: number; maxY: number },
  b: { minX: number; minY: number; maxX: number; maxY: number },
  pad = 0
): boolean {
  return (
    a.maxX + pad > b.minX &&
    a.minX - pad < b.maxX &&
    a.maxY + pad > b.minY &&
    a.minY - pad < b.maxY
  );
}

/**
 * Computes objective schematic routing & placement quality metrics:
 * - Orthogonal unrelated wire crossings
 * - Collinear overlapping wire segments between unrelated connections
 * - Overlapping component bounding boxes
 * - Total Manhattan wire length & bend count
 */
export function evaluateLayoutMetrics(
  components: CircuitComponent[],
  connections: CircuitConnection[]
): LayoutMetrics {
  const segments: OrthoSeg[] = [];
  let totalWireLength = 0;
  let totalBends = 0;

  connections.forEach((conn, connIdx) => {
    if (conn.points.length < 2) return;
    totalBends += Math.max(0, conn.points.length - 2);
    for (let i = 0; i < conn.points.length - 1; i++) {
      const a = conn.points[i];
      const b = conn.points[i + 1];
      totalWireLength += Math.abs(b.x - a.x) + Math.abs(b.y - a.y);
      const isHoriz = Math.abs(a.y - b.y) < 0.75 && Math.abs(a.x - b.x) > 1;
      const isVert = Math.abs(a.x - b.x) < 0.75 && Math.abs(a.y - b.y) > 1;
      segments.push({ connId: conn.id, connIdx, a, b, isHoriz, isVert });
    }
  });

  let wireCrossings = 0;
  const overlappingPairKeys = new Set<string>();
  let wireOverlapLength = 0;

  for (let i = 0; i < segments.length; i++) {
    const s1 = segments[i];
    for (let j = i + 1; j < segments.length; j++) {
      const s2 = segments[j];
      if (s1.connId === s2.connId) continue;
      const c1 = connections[s1.connIdx];
      const c2 = connections[s2.connIdx];
      if (sharesEndpointPort(c1, c2)) continue;

      if (s1.isHoriz && s2.isVert) {
        const hx1 = Math.min(s1.a.x, s1.b.x);
        const hx2 = Math.max(s1.a.x, s1.b.x);
        const hy = s1.a.y;
        const vx = s2.a.x;
        const vy1 = Math.min(s2.a.y, s2.b.y);
        const vy2 = Math.max(s2.a.y, s2.b.y);
        if (vx > hx1 + 2 && vx < hx2 - 2 && hy > vy1 + 2 && hy < vy2 - 2) {
          wireCrossings += 1;
        }
      } else if (s1.isVert && s2.isHoriz) {
        const vx = s1.a.x;
        const vy1 = Math.min(s1.a.y, s1.b.y);
        const vy2 = Math.max(s1.a.y, s1.b.y);
        const hx1 = Math.min(s2.a.x, s2.b.x);
        const hx2 = Math.max(s2.a.x, s2.b.x);
        const hy = s2.a.y;
        if (vx > hx1 + 2 && vx < hx2 - 2 && hy > vy1 + 2 && hy < vy2 - 2) {
          wireCrossings += 1;
        }
      } else if (s1.isHoriz && s2.isHoriz && Math.abs(s1.a.y - s2.a.y) <= 2) {
        const x1 = Math.max(Math.min(s1.a.x, s1.b.x), Math.min(s2.a.x, s2.b.x));
        const x2 = Math.min(Math.max(s1.a.x, s1.b.x), Math.max(s2.a.x, s2.b.x));
        if (x2 - x1 > 4) {
          wireOverlapLength += x2 - x1;
          const pairKey = s1.connId < s2.connId ? `${s1.connId}|${s2.connId}` : `${s2.connId}|${s1.connId}`;
          overlappingPairKeys.add(pairKey);
        }
      } else if (s1.isVert && s2.isVert && Math.abs(s1.a.x - s2.a.x) <= 2) {
        const y1 = Math.max(Math.min(s1.a.y, s1.b.y), Math.min(s2.a.y, s2.b.y));
        const y2 = Math.min(Math.max(s1.a.y, s1.b.y), Math.max(s2.a.y, s2.b.y));
        if (y2 - y1 > 4) {
          wireOverlapLength += y2 - y1;
          const pairKey = s1.connId < s2.connId ? `${s1.connId}|${s2.connId}` : `${s2.connId}|${s1.connId}`;
          overlappingPairKeys.add(pairKey);
        }
      }
    }
  }

  const physicalComps = components.filter(
    (c) => c.type !== 'sticky_note' && c.type !== 'text_label'
  );
  const bounds = physicalComps.map((c) => getComponentWorldBounds(c));
  let componentOverlaps = 0;
  for (let i = 0; i < bounds.length; i++) {
    for (let j = i + 1; j < bounds.length; j++) {
      if (boxesOverlap(bounds[i], bounds[j], 4)) {
        componentOverlaps += 1;
      }
    }
  }

  return {
    wireCrossings,
    overlappingWirePairs: overlappingPairKeys.size,
    wireOverlapLength: Math.round(wireOverlapLength),
    componentOverlaps,
    totalWireLength: Math.round(totalWireLength),
    totalBends,
  };
}

function metricCost(m: LayoutMetrics): number {
  return (
    m.wireCrossings * 5000 +
    m.componentOverlaps * 3500 +
    m.overlappingWirePairs * 1500 +
    m.wireOverlapLength * 4 +
    m.totalBends * 35 +
    m.totalWireLength * 0.25
  );
}

/**
 * Rebuilds connections affected by auto-layout, clearing stale manual waypoints on
 * edges wholly inside `selectedSet` so newly arranged paths remain crisp and orthogonal.
 */
function rebuildAutoLayoutConnections(
  components: CircuitComponent[],
  connections: CircuitConnection[],
  selectedSet: Set<string>,
  gridSize: number
): CircuitConnection[] {
  const compMap = new Map(components.map((c) => [c.id, c]));
  return connections.map((conn) => {
    const touchesSelection =
      selectedSet.has(conn.from_component) || selectedSet.has(conn.to_component);
    if (!touchesSelection) return conn;

    const fc = compMap.get(conn.from_component);
    const tc = compMap.get(conn.to_component);
    if (!fc || !tc) return conn;
    const fp = findPortOnComponent(fc, conn.from_port);
    const tp = findPortOnComponent(tc, conn.to_port);
    if (!fp || !tp) return conn;

    const internalEdge =
      selectedSet.has(conn.from_component) && selectedSet.has(conn.to_component);
    const nextWaypoints = internalEdge ? undefined : conn.waypoints;
    const hasCustomRouting =
      Boolean(nextWaypoints && nextWaypoints.length > 0) ||
      Boolean(conn.from_junction) ||
      Boolean(conn.to_junction);

    const startPos = conn.from_junction ?? fp.pos;
    const endPos = conn.to_junction ?? tp.pos;
    const startSide = conn.from_junction ? undefined : fp.side;
    const endSide = conn.to_junction ? undefined : tp.side;

    const nextConn: CircuitConnection = {
      ...conn,
      from_port: fp.label,
      to_port: tp.label,
      points: hasCustomRouting
        ? buildManualOrthogonalPath(startPos, nextWaypoints ?? [], endPos, startSide, endSide)
        : routeOrthogonalWire(fp.pos, tp.pos, fp.side, tp.side, components, gridSize),
    };
    if (internalEdge && conn.waypoints) {
      delete nextConn.waypoints;
    }
    return nextConn;
  });
}

function getEdgeDirectionBias(
  conn: CircuitConnection,
  fromComp: CircuitComponent,
  toComp: CircuitComponent,
  mode: 'horizontal' | 'vertical'
): number {
  const fp = findPortOnComponent(fromComp, conn.from_port);
  const tp = findPortOnComponent(toComp, conn.to_port);

  let score = 0; // >0 means fromComp -> toComp; <0 means toComp -> fromComp

  if (mode === 'horizontal') {
    if (fp?.side === 'right') score += 2;
    if (fp?.side === 'left') score -= 2;
    if (tp?.side === 'left') score += 2;
    if (tp?.side === 'right') score -= 2;
  } else {
    if (fp?.side === 'bottom') score += 2;
    if (fp?.side === 'top') score -= 2;
    if (tp?.side === 'top') score += 2;
    if (tp?.side === 'bottom') score -= 2;
  }

  if (SOURCE_ROLE_TYPES.has(fromComp.type) && !SOURCE_ROLE_TYPES.has(toComp.type)) score += 1.5;
  if (SOURCE_ROLE_TYPES.has(toComp.type) && !SOURCE_ROLE_TYPES.has(fromComp.type)) score -= 1.5;
  if (SINK_ROLE_TYPES.has(toComp.type) && !SINK_ROLE_TYPES.has(fromComp.type)) score += 1.5;
  if (SINK_ROLE_TYPES.has(fromComp.type) && !SINK_ROLE_TYPES.has(toComp.type)) score -= 1.5;

  if (score === 0) {
    const delta = mode === 'horizontal' ? toComp.x - fromComp.x : toComp.y - fromComp.y;
    score = delta >= 0 ? 0.5 : -0.5;
  }

  return score;
}

function computeLayersForOrientation(
  targets: CircuitComponent[],
  internalConns: CircuitConnection[],
  mode: 'horizontal' | 'vertical'
): string[][] {
  const compMap = new Map(targets.map((c) => [c.id, c]));
  const adj = new Map<string, Set<string>>();
  const inDeg = new Map<string, number>();

  for (const c of targets) {
    adj.set(c.id, new Set());
    inDeg.set(c.id, 0);
  }

  const addDirectedEdge = (u: string, v: string) => {
    if (u === v) return;
    const set = adj.get(u)!;
    if (!set.has(v)) {
      set.add(v);
      inDeg.set(v, (inDeg.get(v) ?? 0) + 1);
    }
  };

  for (const conn of internalConns) {
    const fc = compMap.get(conn.from_component);
    const tc = compMap.get(conn.to_component);
    if (!fc || !tc) continue;
    const bias = getEdgeDirectionBias(conn, fc, tc, mode);
    if (bias >= 0) {
      addDirectedEdge(fc.id, tc.id);
    } else {
      addDirectedEdge(tc.id, fc.id);
    }
  }

  // Deterministic topological ordering breaking cycles by source role then original position
  const sortOrder = [...targets].sort((a, b) => {
    const aSrc = SOURCE_ROLE_TYPES.has(a.type) ? -1 : SINK_ROLE_TYPES.has(a.type) ? 1 : 0;
    const bSrc = SOURCE_ROLE_TYPES.has(b.type) ? -1 : SINK_ROLE_TYPES.has(b.type) ? 1 : 0;
    if (aSrc !== bSrc) return aSrc - bSrc;
    const primA = mode === 'horizontal' ? a.x : a.y;
    const primB = mode === 'horizontal' ? b.x : b.y;
    if (primA !== primB) return primA - primB;
    return a.id.localeCompare(b.id);
  });

  const remaining = new Set(targets.map((c) => c.id));
  const topoOrder: string[] = [];
  const tempInDeg = new Map(inDeg);

  while (remaining.size > 0) {
    let pick: string | null = null;
    for (const c of sortOrder) {
      if (remaining.has(c.id) && (tempInDeg.get(c.id) ?? 0) === 0) {
        pick = c.id;
        break;
      }
    }
    if (!pick) {
      // Cycle break: pick node with smallest inDeg among remaining
      let bestDeg = Infinity;
      for (const c of sortOrder) {
        if (!remaining.has(c.id)) continue;
        const d = tempInDeg.get(c.id) ?? 0;
        if (d < bestDeg) {
          bestDeg = d;
          pick = c.id;
        }
      }
    }
    if (!pick) break;
    remaining.delete(pick);
    topoOrder.push(pick);
    for (const next of adj.get(pick) ?? []) {
      if (remaining.has(next)) {
        tempInDeg.set(next, Math.max(0, (tempInDeg.get(next) ?? 0) - 1));
      }
    }
  }

  // Longest-path rank on forward DAG edges only
  const topoPos = new Map(topoOrder.map((id, idx) => [id, idx]));
  const rank = new Map<string, number>();
  for (const id of topoOrder) {
    rank.set(id, 0);
  }

  for (const u of topoOrder) {
    const uRank = rank.get(u) ?? 0;
    const uPos = topoPos.get(u) ?? 0;
    for (const v of adj.get(u) ?? []) {
      const vPos = topoPos.get(v) ?? 0;
      if (vPos > uPos) {
        rank.set(v, Math.max(rank.get(v) ?? 0, uRank + 1));
      }
    }
  }

  // Group into layers
  let maxRank = 0;
  for (const r of rank.values()) {
    if (r > maxRank) maxRank = r;
  }

  // If disconnected nodes all piled into layer 0 while > 3 nodes exist, distribute cleanly
  const layerBuckets: string[][] = Array.from({ length: maxRank + 1 }, () => []);
  for (const id of topoOrder) {
    layerBuckets[rank.get(id) ?? 0].push(id);
  }

  if (layerBuckets.length === 1 && targets.length >= 4) {
    const cols = Math.ceil(Math.sqrt(targets.length));
    const gridLayers: string[][] = [];
    for (let i = 0; i < topoOrder.length; i += cols) {
      gridLayers.push(topoOrder.slice(i, i + cols));
    }
    return gridLayers;
  }

  return layerBuckets.filter((b) => b.length > 0);
}

/**
 * Computes relative normalized port offset along the cross axis (0..1) so multi-pin
 * hubs (MCUs, PLCs, logic gates, valves) automatically sort connected neighbors in pin order!
 */
function getPortCrossRatio(
  comp: CircuitComponent,
  portLabel: string,
  mode: 'horizontal' | 'vertical'
): number {
  const port = findPortOnComponent(comp, portLabel);
  if (!port) return 0.5;
  const b = getComponentWorldBounds(comp);
  if (mode === 'horizontal') {
    const h = Math.max(1, b.maxY - b.minY);
    return (port.pos.y - b.minY) / h;
  }
  const w = Math.max(1, b.maxX - b.minX);
  return (port.pos.x - b.minX) / w;
}

function orderLayersByBarycenter(
  initialLayers: string[][],
  allComponents: CircuitComponent[],
  connections: CircuitConnection[],
  selectedSet: Set<string>,
  mode: 'horizontal' | 'vertical'
): string[][] {
  const layers = initialLayers.map((l) => [...l]);
  const compMap = new Map(allComponents.map((c) => [c.id, c]));

  // Pre-build neighbor port references for each selected component
  interface NeighborLink {
    neighborId: string;
    neighborIsAnchor: boolean;
    selfPortCross: number;
    neighborPortCross: number;
  }
  const linksByComp = new Map<string, NeighborLink[]>();
  for (const id of selectedSet) {
    linksByComp.set(id, []);
  }

  for (const conn of connections) {
    const fromSel = selectedSet.has(conn.from_component);
    const toSel = selectedSet.has(conn.to_component);
    if (!fromSel && !toSel) continue;
    const fc = compMap.get(conn.from_component);
    const tc = compMap.get(conn.to_component);
    if (!fc || !tc) continue;

    const fCross = getPortCrossRatio(fc, conn.from_port, mode);
    const tCross = getPortCrossRatio(tc, conn.to_port, mode);

    if (fromSel) {
      linksByComp.get(fc.id)!.push({
        neighborId: tc.id,
        neighborIsAnchor: !toSel,
        selfPortCross: fCross,
        neighborPortCross: tCross,
      });
    }
    if (toSel) {
      linksByComp.get(tc.id)!.push({
        neighborId: fc.id,
        neighborIsAnchor: !fromSel,
        selfPortCross: tCross,
        neighborPortCross: fCross,
      });
    }
  }

  // Initial sort by original cross-axis coordinate
  layers.forEach((layer) => {
    layer.sort((a, b) => {
      const ca = compMap.get(a)!;
      const cb = compMap.get(b)!;
      const crossA = mode === 'horizontal' ? ca.y : ca.x;
      const crossB = mode === 'horizontal' ? cb.y : cb.x;
      return crossA - crossB || a.localeCompare(b);
    });
  });

  const buildOrderMap = () => {
    const map = new Map<string, number>();
    for (const layer of layers) {
      layer.forEach((id, idx) => {
        map.set(id, idx);
      });
    }
    return map;
  };

  // 4 forward/backward barycenter sweeps
  for (let pass = 0; pass < 4; pass++) {
    const layerIndices =
      pass % 2 === 0
        ? Array.from({ length: layers.length }, (_, i) => i)
        : Array.from({ length: layers.length }, (_, i) => layers.length - 1 - i);

    for (const li of layerIndices) {
      const orderMap = buildOrderMap();
      const layer = layers[li];
      if (layer.length <= 1) continue;

      const scores = new Map<string, number>();
      layer.forEach((id, curIdx) => {
        const links = linksByComp.get(id) ?? [];
        if (links.length === 0) {
          scores.set(id, curIdx);
          return;
        }
        let sum = 0;
        let weightSum = 0;
        for (const link of links) {
          if (link.neighborIsAnchor) {
            const anchor = compMap.get(link.neighborId);
            if (anchor) {
              const anchorCross = mode === 'horizontal' ? anchor.y : anchor.x;
              sum += (anchorCross / 120 + link.neighborPortCross) * 0.6;
              weightSum += 0.6;
            }
          } else {
            const nIdx = orderMap.get(link.neighborId) ?? curIdx;
            // Pin offset breaks ties when multiple children connect to different ports on same hub!
            sum += nIdx + (link.neighborPortCross - 0.5) * 0.45 - (link.selfPortCross - 0.5) * 0.15;
            weightSum += 1;
          }
        }
        scores.set(id, weightSum > 0 ? sum / weightSum : curIdx);
      });

      layer.sort((a, b) => {
        const diff = (scores.get(a) ?? 0) - (scores.get(b) ?? 0);
        if (Math.abs(diff) > 1e-4) return diff;
        return a.localeCompare(b);
      });
    }
  }

  return layers;
}

function buildCoordsFromLayers(
  layers: string[][],
  allComponents: CircuitComponent[],
  connections: CircuitConnection[],
  selectedSet: Set<string>,
  mode: 'horizontal' | 'vertical',
  gridSize: number,
  snapEnabled: boolean,
  channelGap: number,
  crossGap: number
): Record<string, Point> {
  const compMap = new Map(allComponents.map((c) => [c.id, c]));
  const targets = allComponents.filter((c) => selectedSet.has(c.id));
  const anchors = allComponents.filter(
    (c) => !selectedSet.has(c.id) && c.type !== 'sticky_note' && c.type !== 'text_label'
  );

  // Original center of targets so layout remains in user's working area
  let origMinX = Infinity;
  let origMinY = Infinity;
  let origMaxX = -Infinity;
  let origMaxY = -Infinity;
  for (const c of targets) {
    const b = getComponentWorldBounds(c);
    origMinX = Math.min(origMinX, b.minX);
    origMinY = Math.min(origMinY, b.minY);
    origMaxX = Math.max(origMaxX, b.maxX);
    origMaxY = Math.max(origMaxY, b.maxY);
  }
  const origCx = (origMinX + origMaxX) / 2;
  const origCy = (origMinY + origMaxY) / 2;

  const boundsById = new Map(targets.map((c) => [c.id, getComponentWorldBounds(c)]));

  // Assign relative coordinates centered around (0,0) first
  const relPos = new Map<string, Point>();
  let primCursor = 0;

  for (const layer of layers) {
    let maxPrimSpan = 0;
    let totalCrossSpan = 0;

    for (let i = 0; i < layer.length; i++) {
      const b = boundsById.get(layer[i])!;
      const w = b.maxX - b.minX;
      const h = b.maxY - b.minY;
      maxPrimSpan = Math.max(maxPrimSpan, mode === 'horizontal' ? w : h);
      totalCrossSpan += mode === 'horizontal' ? h : w;
      if (i > 0) totalCrossSpan += crossGap;
    }

    let crossCursor = -totalCrossSpan / 2;
    for (const id of layer) {
      const c = compMap.get(id)!;
      const b = boundsById.get(id)!;
      const w = b.maxX - b.minX;
      const h = b.maxY - b.minY;
      const offsetX = b.minX - c.x;
      const offsetY = b.minY - c.y;

      if (mode === 'horizontal') {
        const targetMinX = primCursor + (maxPrimSpan - w) / 2;
        const targetMinY = crossCursor;
        relPos.set(id, {
          x: snapCoord(targetMinX - offsetX, gridSize, snapEnabled),
          y: snapCoord(targetMinY - offsetY, gridSize, snapEnabled),
        });
        crossCursor += h + crossGap;
      } else {
        const targetMinX = crossCursor;
        const targetMinY = primCursor + (maxPrimSpan - h) / 2;
        relPos.set(id, {
          x: snapCoord(targetMinX - offsetX, gridSize, snapEnabled),
          y: snapCoord(targetMinY - offsetY, gridSize, snapEnabled),
        });
        crossCursor += w + crossGap;
      }
    }

    primCursor += maxPrimSpan + channelGap;
  }

  // Translate layout center to match original selection center
  let newMinX = Infinity;
  let newMinY = Infinity;
  let newMaxX = -Infinity;
  let newMaxY = -Infinity;
  for (const c of targets) {
    const p = relPos.get(c.id)!;
    const shifted = { ...c, x: p.x, y: p.y };
    const b = getComponentWorldBounds(shifted);
    newMinX = Math.min(newMinX, b.minX);
    newMinY = Math.min(newMinY, b.minY);
    newMaxX = Math.max(newMaxX, b.maxX);
    newMaxY = Math.max(newMaxY, b.maxY);
  }
  const shiftX = snapCoord(origCx - (newMinX + newMaxX) / 2, gridSize, snapEnabled);
  const shiftY = snapCoord(origCy - (newMinY + newMaxY) / 2, gridSize, snapEnabled);

  const positions: Record<string, Point> = {};
  for (const c of targets) {
    const p = relPos.get(c.id)!;
    positions[c.id] = {
      x: snapCoord(p.x + shiftX, gridSize, snapEnabled),
      y: snapCoord(p.y + shiftY, gridSize, snapEnabled),
    };
  }

  // Port-alignment pass: nudge nodes slightly along cross axis to align connected ports in straight lines
  // when safe (zero collisions with siblings/anchors).
  const isFreeSpot = (compId: string, candidatePos: Point): boolean => {
    const c = compMap.get(compId)!;
    const candBounds = getComponentWorldBounds({ ...c, x: candidatePos.x, y: candidatePos.y });

    for (const anchor of anchors) {
      if (boxesOverlap(candBounds, getComponentWorldBounds(anchor), 24)) {
        return false;
      }
    }
    for (const other of targets) {
      if (other.id === compId) continue;
      if (other.type === 'sticky_note' || other.type === 'text_label') continue;
      const op = positions[other.id];
      const ob = getComponentWorldBounds({ ...other, x: op.x, y: op.y });
      if (boxesOverlap(candBounds, ob, 24)) {
        return false;
      }
    }
    return true;
  };

  for (let li = 1; li < layers.length; li++) {
    for (const id of layers[li]) {
      const comp = compMap.get(id)!;
      const curComp = { ...comp, ...positions[id] };
      const portDeltas: number[] = [];

      for (const conn of connections) {
        let selfPortLabel: string | null = null;
        let peerComp: CircuitComponent | null = null;
        let peerPortLabel: string | null = null;

        if (conn.to_component === id) {
          selfPortLabel = conn.to_port;
          const fc = compMap.get(conn.from_component);
          if (fc) {
            peerComp = selectedSet.has(fc.id) ? { ...fc, ...positions[fc.id] } : fc;
            peerPortLabel = conn.from_port;
          }
        } else if (conn.from_component === id) {
          selfPortLabel = conn.from_port;
          const tc = compMap.get(conn.to_component);
          if (tc) {
            peerComp = selectedSet.has(tc.id) ? { ...tc, ...positions[tc.id] } : tc;
            peerPortLabel = conn.to_port;
          }
        }
        if (!selfPortLabel || !peerComp || !peerPortLabel) continue;
        const sp = findPortOnComponent(curComp, selfPortLabel);
        const pp = findPortOnComponent(peerComp, peerPortLabel);
        if (!sp || !pp) continue;

        portDeltas.push(mode === 'horizontal' ? pp.pos.y - sp.pos.y : pp.pos.x - sp.pos.x);
      }

      if (portDeltas.length > 0) {
        const avgDelta = portDeltas.reduce((a, b) => a + b, 0) / portDeltas.length;
        if (Math.abs(avgDelta) <= crossGap + 40) {
          const candidate: Point =
            mode === 'horizontal'
              ? {
                  x: positions[id].x,
                  y: snapCoord(positions[id].y + avgDelta, gridSize, snapEnabled),
                }
              : {
                  x: snapCoord(positions[id].x + avgDelta, gridSize, snapEnabled),
                  y: positions[id].y,
                };
          if (isFreeSpot(id, candidate)) {
            positions[id] = candidate;
          }
        }
      }
    }
  }

  // Final anchor collision sweep: ensure no target overlaps any unselected anchor component
  const step = Math.max(20, gridSize);
  for (const c of targets) {
    if (c.type === 'sticky_note' || c.type === 'text_label') continue;
    if (isFreeSpot(c.id, positions[c.id])) continue;

    const base = positions[c.id];
    let resolved: Point | null = null;
    for (let ring = 1; ring <= 14 && !resolved; ring++) {
      const d = ring * step;
      const candidates: Point[] = [
        { x: base.x, y: base.y + d },
        { x: base.x, y: base.y - d },
        { x: base.x + d, y: base.y },
        { x: base.x - d, y: base.y },
        { x: base.x + d, y: base.y + d },
        { x: base.x - d, y: base.y - d },
      ];
      for (const cand of candidates) {
        if (isFreeSpot(c.id, cand)) {
          resolved = cand;
          break;
        }
      }
    }
    if (resolved) {
      positions[c.id] = resolved;
    }
  }

  return positions;
}

function optimizeLayersWithLocalSearch(
  initialLayers: string[][],
  allComponents: CircuitComponent[],
  connections: CircuitConnection[],
  selectedSet: Set<string>,
  mode: 'horizontal' | 'vertical',
  gridSize: number,
  snapEnabled: boolean,
  channelGap: number,
  crossGap: number
): {
  components: CircuitComponent[];
  connections: CircuitConnection[];
  positions: Record<string, Point>;
  metrics: LayoutMetrics;
} {
  let bestLayers = initialLayers.map((l) => [...l]);

  const evaluateLayers = (layersCandidate: string[][]) => {
    const pos = buildCoordsFromLayers(
      layersCandidate,
      allComponents,
      connections,
      selectedSet,
      mode,
      gridSize,
      snapEnabled,
      channelGap,
      crossGap
    );
    const comps = allComponents.map((c) => (pos[c.id] ? { ...c, ...pos[c.id] } : c));
    const conns = rebuildAutoLayoutConnections(comps, connections, selectedSet, gridSize);
    const metrics = evaluateLayoutMetrics(comps, conns);
    return { components: comps, connections: conns, positions: pos, metrics, cost: metricCost(metrics) };
  };

  let best = evaluateLayers(bestLayers);

  // Adjacent-pair transposition sweep within each layer to eliminate residual crossings/overlaps
  if (best.metrics.wireCrossings > 0 || best.metrics.overlappingWirePairs > 0) {
    let improved = true;
    let maxIterations = 3;
    while (improved && maxIterations > 0) {
      improved = false;
      maxIterations -= 1;

      for (let li = 0; li < bestLayers.length; li++) {
        const layer = bestLayers[li];
        if (layer.length < 2) continue;
        for (let idx = 0; idx < layer.length - 1; idx++) {
          const trialLayers = bestLayers.map((l) => [...l]);
          const tmp = trialLayers[li][idx];
          trialLayers[li][idx] = trialLayers[li][idx + 1];
          trialLayers[li][idx + 1] = tmp;

          const trial = evaluateLayers(trialLayers);
          if (trial.cost + 1e-3 < best.cost) {
            bestLayers = trialLayers;
            best = trial;
            improved = true;
          }
        }
      }
    }
  }

  // If parallel wire segments still overlap along shared horizontal/vertical tracks,
  // attempt small staggered cross-axis nudges to separate overlapping wires cleanly.
  if (best.metrics.overlappingWirePairs > 0) {
    const step = Math.max(20, gridSize);
    const targets = allComponents.filter((c) => selectedSet.has(c.id));
    for (const target of targets) {
      const curPos = best.positions[target.id];
      const nudges: Point[] =
        mode === 'horizontal'
          ? [
              { x: curPos.x, y: curPos.y - step },
              { x: curPos.x, y: curPos.y + step },
              { x: curPos.x, y: curPos.y - step * 2 },
              { x: curPos.x, y: curPos.y + step * 2 },
            ]
          : [
              { x: curPos.x - step, y: curPos.y },
              { x: curPos.x + step, y: curPos.y },
              { x: curPos.x - step * 2, y: curPos.y },
              { x: curPos.x + step * 2, y: curPos.y },
            ];

      for (const cand of nudges) {
        const trialComps = best.components.map((c) =>
          c.id === target.id ? { ...c, x: cand.x, y: cand.y } : c
        );
        const trialConns = rebuildAutoLayoutConnections(
          trialComps,
          connections,
          selectedSet,
          gridSize
        );
        const trialMetrics = evaluateLayoutMetrics(trialComps, trialConns);
        if (metricCost(trialMetrics) + 1e-3 < best.cost) {
          best = {
            components: trialComps,
            connections: trialConns,
            positions: { ...best.positions, [target.id]: cand },
            metrics: trialMetrics,
            cost: metricCost(trialMetrics),
          };
          break;
        }
      }
    }
  }

  return {
    components: best.components,
    connections: best.connections,
    positions: best.positions,
    metrics: best.metrics,
  };
}

/**
 * Heuristically arranges `selectedIds` into a clean, grid-snapped, non-overlapping schematic
 * layout that minimizes wire crossings and overlapping wire segments while keeping all
 * unselected components fixed as obstacles and anchor references.
 */
export function autoLayoutSelectedComponents(
  components: CircuitComponent[],
  connections: CircuitConnection[],
  selectedIds: string[],
  options?: AutoLayoutOptions
): AutoLayoutResult {
  const selectedSet = new Set(selectedIds);
  const targets = components.filter((c) => selectedSet.has(c.id));
  const beforeMetrics = evaluateLayoutMetrics(components, connections);

  if (targets.length < 2) {
    return {
      components,
      connections,
      positions: {},
      movedCount: 0,
      orientation: 'horizontal',
      crossingsBefore: beforeMetrics.wireCrossings,
      crossingsAfter: beforeMetrics.wireCrossings,
      overlappingWirePairsBefore: beforeMetrics.overlappingWirePairs,
      overlappingWirePairsAfter: beforeMetrics.overlappingWirePairs,
      componentOverlapsAfter: beforeMetrics.componentOverlaps,
      historyLabel: 'Auto-layout components',
    };
  }

  const gridSize = options?.gridSize ?? 20;
  const snapEnabled = options?.snapToGrid ?? true;
  const channelGap = options?.channelGap ?? Math.max(80, gridSize * 4);
  const crossGap = options?.crossGap ?? Math.max(60, gridSize * 3);

  const internalConns = connections.filter(
    (conn) => selectedSet.has(conn.from_component) && selectedSet.has(conn.to_component)
  );

  // Determine orientation(s) to evaluate
  let horizPortBias = 0;
  let vertPortBias = 0;
  const compMap = new Map(components.map((c) => [c.id, c]));
  for (const conn of internalConns) {
    const fc = compMap.get(conn.from_component);
    const tc = compMap.get(conn.to_component);
    if (!fc || !tc) continue;
    const fp = findPortOnComponent(fc, conn.from_port);
    const tp = findPortOnComponent(tc, conn.to_port);
    if (fp?.side === 'left' || fp?.side === 'right') horizPortBias += 1;
    if (tp?.side === 'left' || tp?.side === 'right') horizPortBias += 1;
    if (fp?.side === 'top' || fp?.side === 'bottom') vertPortBias += 1;
    if (tp?.side === 'top' || tp?.side === 'bottom') vertPortBias += 1;
  }

  const preferredAxis: 'horizontal' | 'vertical' =
    vertPortBias > horizPortBias * 1.25 ? 'vertical' : 'horizontal';

  const candidateOrientations: Array<'horizontal' | 'vertical'> =
    options?.orientation && options.orientation !== 'auto'
      ? [options.orientation]
      : preferredAxis === 'vertical'
        ? ['vertical', 'horizontal']
        : ['horizontal', 'vertical'];

  let chosenOrientation: 'horizontal' | 'vertical' = candidateOrientations[0];
  let bestResult: ReturnType<typeof optimizeLayersWithLocalSearch> | null = null;
  let bestCost = Infinity;

  for (const mode of candidateOrientations) {
    const rawLayers = computeLayersForOrientation(targets, internalConns, mode);
    const orderedLayers = orderLayersByBarycenter(
      rawLayers,
      components,
      connections,
      selectedSet,
      mode
    );
    const candidate = optimizeLayersWithLocalSearch(
      orderedLayers,
      components,
      connections,
      selectedSet,
      mode,
      gridSize,
      snapEnabled,
      channelGap,
      crossGap
    );
    const modeBias = mode === preferredAxis ? 0 : 10;
    const cost = metricCost(candidate.metrics) + modeBias;
    if (cost < bestCost) {
      bestCost = cost;
      bestResult = candidate;
      chosenOrientation = mode;
    }
  }

  const winner = bestResult!;
  let movedCount = 0;
  for (const c of targets) {
    const nextPos = winner.positions[c.id];
    if (nextPos && (nextPos.x !== c.x || nextPos.y !== c.y)) {
      movedCount += 1;
    }
  }

  if (movedCount === 0) {
    return {
      components,
      connections,
      positions: winner.positions,
      movedCount: 0,
      orientation: chosenOrientation,
      crossingsBefore: beforeMetrics.wireCrossings,
      crossingsAfter: beforeMetrics.wireCrossings,
      overlappingWirePairsBefore: beforeMetrics.overlappingWirePairs,
      overlappingWirePairsAfter: beforeMetrics.overlappingWirePairs,
      componentOverlapsAfter: beforeMetrics.componentOverlaps,
      historyLabel: `Auto-layout ${targets.length} components`,
    };
  }

  return {
    components: winner.components,
    connections: winner.connections,
    positions: winner.positions,
    movedCount,
    orientation: chosenOrientation,
    crossingsBefore: beforeMetrics.wireCrossings,
    crossingsAfter: winner.metrics.wireCrossings,
    overlappingWirePairsBefore: beforeMetrics.overlappingWirePairs,
    overlappingWirePairsAfter: winner.metrics.overlappingWirePairs,
    componentOverlapsAfter: winner.metrics.componentOverlaps,
    historyLabel: `Auto-layout ${targets.length} components`,
  };
}
