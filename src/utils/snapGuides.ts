import { CircuitComponent, Point } from '../types/circuit';
import { getComponentWorldBounds } from './marqueeSelection';
import { snapCoord } from './wireRouter';

export type SnapAlignKind = 'left' | 'center-x' | 'right' | 'top' | 'center-y' | 'bottom';

export interface WorldBox {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export interface AlignmentGuideLine {
  axis: 'vertical' | 'horizontal';
  /** World X coordinate for vertical guide lines, or world Y coordinate for horizontal guide lines */
  coord: number;
  /** Span start along the orthogonal axis (world Y for vertical line, world X for horizontal line) */
  spanStart: number;
  /** Span end along the orthogonal axis */
  spanEnd: number;
  kind: SnapAlignKind;
  matchedCompIds: string[];
}

export interface DragSnapOptions {
  gridSize?: number;
  snapToGrid?: boolean;
  threshold?: number;
  disableSnap?: boolean;
  maxSearchDistance?: number;
}

export interface ComponentDragSnapResult {
  dx: number;
  dy: number;
  snappedX: boolean;
  snappedY: boolean;
  guides: AlignmentGuideLine[];
}

export interface GhostSnapResult {
  center: Point;
  snappedX: boolean;
  snappedY: boolean;
  guides: AlignmentGuideLine[];
}

export function formatSnapGuideLabel(kind: SnapAlignKind): string {
  switch (kind) {
    case 'center-x':
      return 'Center X';
    case 'left':
      return 'Left';
    case 'right':
      return 'Right';
    case 'center-y':
      return 'Center Y';
    case 'top':
      return 'Top';
    case 'bottom':
      return 'Bottom';
  }
}

interface AxisCandidate {
  kind: SnapAlignKind;
  value: number;
  priorityBias: number;
}

function getXCandidates(box: WorldBox): AxisCandidate[] {
  return [
    { kind: 'center-x', value: (box.minX + box.maxX) / 2, priorityBias: 0 },
    { kind: 'left', value: box.minX, priorityBias: 0.4 },
    { kind: 'right', value: box.maxX, priorityBias: 0.4 },
  ];
}

function getYCandidates(box: WorldBox): AxisCandidate[] {
  return [
    { kind: 'center-y', value: (box.minY + box.maxY) / 2, priorityBias: 0 },
    { kind: 'top', value: box.minY, priorityBias: 0.4 },
    { kind: 'bottom', value: box.maxY, priorityBias: 0.4 },
  ];
}

/**
 * Finds the best magnetic alignment snaps and visual guide lines for a moving world bounding box
 * against nearby stationary components.
 */
export function computeBoxAlignmentSnap(
  movingBox: WorldBox,
  otherComponents: CircuitComponent[],
  options?: { threshold?: number; maxSearchDistance?: number }
): {
  snapDx: number;
  snapDy: number;
  snappedX: boolean;
  snappedY: boolean;
  guides: AlignmentGuideLine[];
} {
  const threshold = options?.threshold ?? 10;
  const maxDist = options?.maxSearchDistance ?? 2400;

  if (otherComponents.length === 0 || threshold <= 0) {
    return { snapDx: 0, snapDy: 0, snappedX: false, snappedY: false, guides: [] };
  }

  const movingCx = (movingBox.minX + movingBox.maxX) / 2;
  const movingCy = (movingBox.minY + movingBox.maxY) / 2;

  const peers = otherComponents
    .map((comp) => ({ comp, box: getComponentWorldBounds(comp) }))
    .filter(({ box }) => {
      const cx = (box.minX + box.maxX) / 2;
      const cy = (box.minY + box.maxY) / 2;
      return Math.abs(cx - movingCx) <= maxDist && Math.abs(cy - movingCy) <= maxDist;
    });

  if (peers.length === 0) {
    return { snapDx: 0, snapDy: 0, snappedX: false, snappedY: false, guides: [] };
  }

  const movingX = getXCandidates(movingBox);
  const movingY = getYCandidates(movingBox);

  let bestX: {
    delta: number;
    coord: number;
    kind: SnapAlignKind;
    score: number;
    distToMoving: number;
  } | null = null;

  let bestY: {
    delta: number;
    coord: number;
    kind: SnapAlignKind;
    score: number;
    distToMoving: number;
  } | null = null;

  for (const peer of peers) {
    const peerCx = (peer.box.minX + peer.box.maxX) / 2;
    const peerCy = (peer.box.minY + peer.box.maxY) / 2;
    const peerDist = Math.hypot(peerCx - movingCx, peerCy - movingCy);

    const peerX = getXCandidates(peer.box);
    for (const mc of movingX) {
      for (const pc of peerX) {
        if (mc.kind !== pc.kind) continue;
        const absDiff = Math.abs(pc.value - mc.value);
        if (absDiff <= threshold) {
          const score = absDiff + mc.priorityBias + peerDist * 0.0005;
          if (!bestX || score < bestX.score) {
            bestX = {
              delta: pc.value - mc.value,
              coord: pc.value,
              kind: mc.kind,
              score,
              distToMoving: peerDist,
            };
          }
        }
      }
    }

    const peerY = getYCandidates(peer.box);
    for (const mc of movingY) {
      for (const pc of peerY) {
        if (mc.kind !== pc.kind) continue;
        const absDiff = Math.abs(pc.value - mc.value);
        if (absDiff <= threshold) {
          const score = absDiff + mc.priorityBias + peerDist * 0.0005;
          if (!bestY || score < bestY.score) {
            bestY = {
              delta: pc.value - mc.value,
              coord: pc.value,
              kind: mc.kind,
              score,
              distToMoving: peerDist,
            };
          }
        }
      }
    }
  }

  const snapDx = bestX ? bestX.delta : 0;
  const snapDy = bestY ? bestY.delta : 0;
  const finalBox: WorldBox = {
    minX: movingBox.minX + snapDx,
    maxX: movingBox.maxX + snapDx,
    minY: movingBox.minY + snapDy,
    maxY: movingBox.maxY + snapDy,
  };

  const guides: AlignmentGuideLine[] = [];
  const margin = 14;

  if (bestX) {
    const matchedCompIds: string[] = [];
    let spanStart = finalBox.minY;
    let spanEnd = finalBox.maxY;

    for (const peer of peers) {
      const peerVal = getXCandidates(peer.box).find((c) => c.kind === bestX!.kind)?.value;
      if (peerVal !== undefined && Math.abs(peerVal - bestX.coord) <= 0.5) {
        matchedCompIds.push(peer.comp.id);
        spanStart = Math.min(spanStart, peer.box.minY);
        spanEnd = Math.max(spanEnd, peer.box.maxY);
      }
    }

    if (matchedCompIds.length > 0) {
      guides.push({
        axis: 'vertical',
        coord: bestX.coord,
        spanStart: spanStart - margin,
        spanEnd: spanEnd + margin,
        kind: bestX.kind,
        matchedCompIds,
      });
    }
  }

  if (bestY) {
    const matchedCompIds: string[] = [];
    let spanStart = finalBox.minX;
    let spanEnd = finalBox.maxX;

    for (const peer of peers) {
      const peerVal = getYCandidates(peer.box).find((c) => c.kind === bestY!.kind)?.value;
      if (peerVal !== undefined && Math.abs(peerVal - bestY.coord) <= 0.5) {
        matchedCompIds.push(peer.comp.id);
        spanStart = Math.min(spanStart, peer.box.minX);
        spanEnd = Math.max(spanEnd, peer.box.maxX);
      }
    }

    if (matchedCompIds.length > 0) {
      guides.push({
        axis: 'horizontal',
        coord: bestY.coord,
        spanStart: spanStart - margin,
        spanEnd: spanEnd + margin,
        kind: bestY.kind,
        matchedCompIds,
      });
    }
  }

  return {
    snapDx,
    snapDy,
    snappedX: Boolean(bestX),
    snappedY: Boolean(bestY),
    guides,
  };
}

/**
 * Computes snapped drag deltas (dx, dy) and live visual alignment guide lines for single or
 * multi-selected components being dragged across the CircuitCanvas.
 */
export function computeComponentDragSnap(
  components: CircuitComponent[],
  draggedIds: string[],
  origPositions: Record<string, Point>,
  rawDx: number,
  rawDy: number,
  options?: DragSnapOptions
): ComponentDragSnapResult {
  const gridSize = options?.gridSize ?? 20;
  const snapToGrid = options?.snapToGrid ?? true;
  const disableSnap = options?.disableSnap ?? false;

  if (draggedIds.length === 0) {
    return { dx: rawDx, dy: rawDy, snappedX: false, snappedY: false, guides: [] };
  }

  const draggedSet = new Set(draggedIds);
  const compMap = new Map(components.map((c) => [c.id, c]));

  let unionMinX = Infinity;
  let unionMinY = Infinity;
  let unionMaxX = -Infinity;
  let unionMaxY = -Infinity;

  for (const id of draggedIds) {
    const c = compMap.get(id);
    const orig = origPositions[id];
    if (!c || !orig) continue;
    const b = getComponentWorldBounds({ ...c, x: orig.x + rawDx, y: orig.y + rawDy });
    unionMinX = Math.min(unionMinX, b.minX);
    unionMinY = Math.min(unionMinY, b.minY);
    unionMaxX = Math.max(unionMaxX, b.maxX);
    unionMaxY = Math.max(unionMaxY, b.maxY);
  }

  if (!Number.isFinite(unionMinX)) {
    return { dx: rawDx, dy: rawDy, snappedX: false, snappedY: false, guides: [] };
  }

  if (disableSnap) {
    return {
      dx: Math.round(rawDx),
      dy: Math.round(rawDy),
      snappedX: false,
      snappedY: false,
      guides: [],
    };
  }

  const otherComponents = components.filter((c) => !draggedSet.has(c.id));
  const alignRes = computeBoxAlignmentSnap(
    { minX: unionMinX, minY: unionMinY, maxX: unionMaxX, maxY: unionMaxY },
    otherComponents,
    {
      threshold: options?.threshold ?? 10,
      maxSearchDistance: options?.maxSearchDistance,
    }
  );

  const leadOrig = origPositions[draggedIds[0]];
  const finalDx = alignRes.snappedX
    ? Math.round((rawDx + alignRes.snapDx) * 10) / 10
    : leadOrig
      ? snapCoord(leadOrig.x + rawDx, gridSize, snapToGrid) - leadOrig.x
      : snapCoord(rawDx, gridSize, snapToGrid);

  const finalDy = alignRes.snappedY
    ? Math.round((rawDy + alignRes.snapDy) * 10) / 10
    : leadOrig
      ? snapCoord(leadOrig.y + rawDy, gridSize, snapToGrid) - leadOrig.y
      : snapCoord(rawDy, gridSize, snapToGrid);

  // Re-evaluate guides at the final snapped position (e.g. if grid snap on one axis brought an edge into alignment)
  let postBoxMinX = Infinity;
  let postBoxMinY = Infinity;
  let postBoxMaxX = -Infinity;
  let postBoxMaxY = -Infinity;
  for (const id of draggedIds) {
    const c = compMap.get(id);
    const orig = origPositions[id];
    if (!c || !orig) continue;
    const b = getComponentWorldBounds({ ...c, x: orig.x + finalDx, y: orig.y + finalDy });
    postBoxMinX = Math.min(postBoxMinX, b.minX);
    postBoxMinY = Math.min(postBoxMinY, b.minY);
    postBoxMaxX = Math.max(postBoxMaxX, b.maxX);
    postBoxMaxY = Math.max(postBoxMaxY, b.maxY);
  }

  const exactRes = computeBoxAlignmentSnap(
    { minX: postBoxMinX, minY: postBoxMinY, maxX: postBoxMaxX, maxY: postBoxMaxY },
    otherComponents,
    {
      threshold: 0.6,
      maxSearchDistance: options?.maxSearchDistance,
    }
  );

  return {
    dx: finalDx,
    dy: finalDy,
    snappedX: alignRes.snappedX || exactRes.snappedX,
    snappedY: alignRes.snappedY || exactRes.snappedY,
    guides: exactRes.guides.length > 0 ? exactRes.guides : alignRes.guides,
  };
}

/**
 * Computes snapped center coordinate and alignment guide lines for ghost placement preview
 * when dragging a symbol or BOM part onto the CircuitCanvas.
 */
export function computeGhostPlacementSnap(
  rawCenter: Point,
  ghostWidth: number,
  ghostHeight: number,
  components: CircuitComponent[],
  options?: DragSnapOptions
): GhostSnapResult {
  const gridSize = options?.gridSize ?? 20;
  const snapToGrid = options?.snapToGrid ?? true;
  if (options?.disableSnap) {
    return { center: rawCenter, snappedX: false, snappedY: false, guides: [] };
  }

  const rawLeft = rawCenter.x - ghostWidth / 2;
  const rawTop = rawCenter.y - ghostHeight / 2;
  const alignRes = computeBoxAlignmentSnap(
    {
      minX: rawLeft,
      minY: rawTop,
      maxX: rawLeft + ghostWidth,
      maxY: rawTop + ghostHeight,
    },
    components,
    {
      threshold: options?.threshold ?? 10,
      maxSearchDistance: options?.maxSearchDistance,
    }
  );

  const snappedCenter: Point = {
    x: alignRes.snappedX
      ? rawCenter.x + alignRes.snapDx
      : snapCoord(rawCenter.x, gridSize, snapToGrid),
    y: alignRes.snappedY
      ? rawCenter.y + alignRes.snapDy
      : snapCoord(rawCenter.y, gridSize, snapToGrid),
  };

  const finalLeft = snappedCenter.x - ghostWidth / 2;
  const finalTop = snappedCenter.y - ghostHeight / 2;
  const exactRes = computeBoxAlignmentSnap(
    {
      minX: finalLeft,
      minY: finalTop,
      maxX: finalLeft + ghostWidth,
      maxY: finalTop + ghostHeight,
    },
    components,
    { threshold: 0.6, maxSearchDistance: options?.maxSearchDistance }
  );

  return {
    center: snappedCenter,
    snappedX: alignRes.snappedX || exactRes.snappedX,
    snappedY: alignRes.snappedY || exactRes.snappedY,
    guides: exactRes.guides.length > 0 ? exactRes.guides : alignRes.guides,
  };
}
