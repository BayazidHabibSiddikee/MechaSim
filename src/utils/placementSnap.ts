import { CircuitComponent, Point, WorldPort } from '../types/circuit';
import { getComponentPorts } from '../symbols/catalog';
import { snapCoord } from './wireRouter';

export type PlacementGuideKind = 'port' | 'center' | 'edge';

export interface PlacementAlignmentGuide {
  id: string;
  orientation: 'vertical' | 'horizontal';
  coord: number;
  start: number;
  end: number;
  kind: PlacementGuideKind;
  targetCompId: string;
  /** Exact aligned port coordinates when kind === 'port' */
  fromPortPos?: Point;
  toPortPos?: Point;
}

export interface PlacementWorldBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  cx: number;
  cy: number;
  visualW: number;
  visualH: number;
}

export interface PlacementSnapInput {
  /** Raw unsnapped world-space cursor position */
  cursor: Point;
  /** Resolved symbol catalog type id */
  symbolType: string;
  width: number;
  height: number;
  gridSize: number;
  snapToGrid: boolean;
  rotation?: number;
  components?: CircuitComponent[];
  properties?: Record<string, number | string | boolean>;
}

export interface PlacementSnapResult {
  /** Exact snapped top-left x coordinate (matches placeSymbol) */
  x: number;
  /** Exact snapped top-left y coordinate (matches placeSymbol) */
  y: number;
  /** Normalized placement rotation in degrees (0 | 90 | 180 | 270) */
  rotation: number;
  /** Exact center point to pass into placeSymbol for 1:1 ghost-to-drop parity */
  dropCenter: Point;
  /** Snapped top-left grid intersection anchor */
  anchorGridPoint: Point;
  /** Nearest grid intersection to the ghost visual center */
  centerGridPoint: Point;
  /** Visual world-space bounding box accounting for rotation */
  bounds: PlacementWorldBounds;
  /** World-space positions of the ghost symbol's ports */
  ghostPorts: WorldPort[];
  /** Neighbor edge, center, and port alignment guides */
  alignmentGuides: PlacementAlignmentGuide[];
  /** True when the snapped ghost body overlaps an existing component */
  overlapsExisting: boolean;
  overlappingCompIds: string[];
  /** True when snapToGrid is active and the anchor sits on a grid intersection */
  isGridSnapped: boolean;
}

export function normalizePlacementRotation(deg = 0): number {
  const normalized = ((Math.round(deg / 90) * 90) % 360 + 360) % 360;
  return normalized;
}

export function computeComponentWorldBounds(
  x: number,
  y: number,
  width: number,
  height: number,
  rotation = 0
): PlacementWorldBounds {
  const rot = normalizePlacementRotation(rotation);
  const cx = x + width / 2;
  const cy = y + height / 2;
  const swapped = rot === 90 || rot === 270;
  const visualW = swapped ? height : width;
  const visualH = swapped ? width : height;
  return {
    minX: cx - visualW / 2,
    minY: cy - visualH / 2,
    maxX: cx + visualW / 2,
    maxY: cy + visualH / 2,
    cx,
    cy,
    visualW,
    visualH,
  };
}

const GUIDE_PRIORITY: Record<PlacementGuideKind, number> = {
  port: 3,
  center: 2,
  edge: 1,
};

export function computePlacementSnap(input: PlacementSnapInput): PlacementSnapResult {
  const {
    cursor,
    symbolType,
    width,
    height,
    gridSize,
    snapToGrid,
    components = [],
    properties = {},
  } = input;

  const rotation = normalizePlacementRotation(input.rotation ?? 0);

  // Single-snap top-left origin directly from cursor - size/2 to avoid
  // double-snapping drift on components with half-grid dimensions (e.g. w=60, 70).
  const x = snapCoord(cursor.x - width / 2, gridSize, snapToGrid);
  const y = snapCoord(cursor.y - height / 2, gridSize, snapToGrid);
  const dropCenter: Point = { x: x + width / 2, y: y + height / 2 };

  const bounds = computeComponentWorldBounds(x, y, width, height, rotation);
  const safeGrid = Math.max(1, gridSize);
  const anchorGridPoint: Point = {
    x: snapToGrid ? x : snapCoord(x, safeGrid, true),
    y: snapToGrid ? y : snapCoord(y, safeGrid, true),
  };
  const centerGridPoint: Point = {
    x: snapCoord(bounds.cx, safeGrid, true),
    y: snapCoord(bounds.cy, safeGrid, true),
  };

  const virtualComp: CircuitComponent = {
    id: '__ghost_preview__',
    type: symbolType,
    name: '__ghost__',
    x,
    y,
    width,
    height,
    rotation,
    properties,
  };
  const ghostPorts = getComponentPorts(virtualComp);

  const overlappingCompIds: string[] = [];
  const rawVertical: (PlacementAlignmentGuide & { dist: number })[] = [];
  const rawHorizontal: (PlacementAlignmentGuide & { dist: number })[] = [];
  const ALIGN_TOL = 1.5;
  const OVERLAP_INSET = 2;

  for (const comp of components) {
    const cb = computeComponentWorldBounds(
      comp.x,
      comp.y,
      comp.width,
      comp.height,
      comp.rotation ?? 0
    );

    // Overlap test with small inset so adjacent edge-to-edge components don't warn
    const overlaps =
      bounds.minX + OVERLAP_INSET < cb.maxX &&
      bounds.maxX - OVERLAP_INSET > cb.minX &&
      bounds.minY + OVERLAP_INSET < cb.maxY &&
      bounds.maxY - OVERLAP_INSET > cb.minY;
    if (overlaps) {
      overlappingCompIds.push(comp.id);
    }

    const compDist = Math.hypot(bounds.cx - cb.cx, bounds.cy - cb.cy);

    // 1. Port-to-port alignment (highest priority for clean straight schematic wiring)
    if (ghostPorts.length > 0) {
      const compPorts = getComponentPorts(comp);
      for (const gp of ghostPorts) {
        for (const cp of compPorts) {
          if (Math.abs(gp.pos.x - cp.pos.x) <= ALIGN_TOL) {
            const coord = (gp.pos.x + cp.pos.x) / 2;
            rawVertical.push({
              id: `pv_${comp.id}_${gp.label}_${cp.label}`,
              orientation: 'vertical',
              coord,
              start: Math.min(gp.pos.y, cp.pos.y),
              end: Math.max(gp.pos.y, cp.pos.y),
              kind: 'port',
              targetCompId: comp.id,
              fromPortPos: gp.pos,
              toPortPos: cp.pos,
              dist: Math.abs(gp.pos.y - cp.pos.y),
            });
          }
          if (Math.abs(gp.pos.y - cp.pos.y) <= ALIGN_TOL) {
            const coord = (gp.pos.y + cp.pos.y) / 2;
            rawHorizontal.push({
              id: `ph_${comp.id}_${gp.label}_${cp.label}`,
              orientation: 'horizontal',
              coord,
              start: Math.min(gp.pos.x, cp.pos.x),
              end: Math.max(gp.pos.x, cp.pos.x),
              kind: 'port',
              targetCompId: comp.id,
              fromPortPos: gp.pos,
              toPortPos: cp.pos,
              dist: Math.abs(gp.pos.x - cp.pos.x),
            });
          }
        }
      }
    }

    // 2. Center alignment
    if (Math.abs(bounds.cx - cb.cx) <= ALIGN_TOL) {
      rawVertical.push({
        id: `cv_${comp.id}`,
        orientation: 'vertical',
        coord: cb.cx,
        start: Math.min(bounds.minY, cb.minY) - 10,
        end: Math.max(bounds.maxY, cb.maxY) + 10,
        kind: 'center',
        targetCompId: comp.id,
        dist: compDist,
      });
    }
    if (Math.abs(bounds.cy - cb.cy) <= ALIGN_TOL) {
      rawHorizontal.push({
        id: `ch_${comp.id}`,
        orientation: 'horizontal',
        coord: cb.cy,
        start: Math.min(bounds.minX, cb.minX) - 10,
        end: Math.max(bounds.maxX, cb.maxX) + 10,
        kind: 'center',
        targetCompId: comp.id,
        dist: compDist,
      });
    }

    // 3. Edge alignment (left/right and top/bottom)
    const xPairs: [number, number, string][] = [
      [bounds.minX, cb.minX, 'll'],
      [bounds.maxX, cb.maxX, 'rr'],
    ];
    for (const [gxEdge, cxEdge, tag] of xPairs) {
      if (Math.abs(gxEdge - cxEdge) <= ALIGN_TOL) {
        rawVertical.push({
          id: `ev_${comp.id}_${tag}`,
          orientation: 'vertical',
          coord: cxEdge,
          start: Math.min(bounds.minY, cb.minY) - 8,
          end: Math.max(bounds.maxY, cb.maxY) + 8,
          kind: 'edge',
          targetCompId: comp.id,
          dist: compDist,
        });
      }
    }

    const yPairs: [number, number, string][] = [
      [bounds.minY, cb.minY, 'tt'],
      [bounds.maxY, cb.maxY, 'bb'],
    ];
    for (const [gyEdge, cyEdge, tag] of yPairs) {
      if (Math.abs(gyEdge - cyEdge) <= ALIGN_TOL) {
        rawHorizontal.push({
          id: `eh_${comp.id}_${tag}`,
          orientation: 'horizontal',
          coord: cyEdge,
          start: Math.min(bounds.minX, cb.minX) - 8,
          end: Math.max(bounds.maxX, cb.maxX) + 8,
          kind: 'edge',
          targetCompId: comp.id,
          dist: compDist,
        });
      }
    }
  }

  const pickBestGuides = (
    list: (PlacementAlignmentGuide & { dist: number })[],
    maxCount: number
  ): PlacementAlignmentGuide[] => {
    const sorted = [...list].sort((a, b) => {
      const prioDiff = GUIDE_PRIORITY[b.kind] - GUIDE_PRIORITY[a.kind];
      if (prioDiff !== 0) return prioDiff;
      return a.dist - b.dist;
    });
    const kept: PlacementAlignmentGuide[] = [];
    const seenCoords: number[] = [];
    for (const item of sorted) {
      if (kept.length >= maxCount) break;
      if (seenCoords.some((c) => Math.abs(c - item.coord) <= 2)) continue;
      seenCoords.push(item.coord);
      const { dist: _dist, ...guide } = item;
      kept.push(guide);
    }
    return kept;
  };

  const alignmentGuides: PlacementAlignmentGuide[] = [
    ...pickBestGuides(rawVertical, 2),
    ...pickBestGuides(rawHorizontal, 2),
  ];

  return {
    x,
    y,
    rotation,
    dropCenter,
    anchorGridPoint,
    centerGridPoint,
    bounds,
    ghostPorts,
    alignmentGuides,
    overlapsExisting: overlappingCompIds.length > 0,
    overlappingCompIds,
    isGridSnapped: snapToGrid,
  };
}
