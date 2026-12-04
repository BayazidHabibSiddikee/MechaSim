import { CircuitComponent, Point } from '../types/circuit';
import { getComponentWorldBounds } from './marqueeSelection';
import { snapCoord } from './wireRouter';

export type CanonicalAlignmentAxis =
  | 'left'
  | 'center-x'
  | 'right'
  | 'top'
  | 'center-y'
  | 'bottom';

/**
 * Supported alignment targets for multi-selected circuit components:
 * - Horizontal axis alignment (same Y line): `'horizontal'` (alias of `'center-y'`), `'top'`, `'center-y'`, `'bottom'`
 * - Vertical axis alignment (same X line): `'vertical'` (alias of `'center-x'`), `'left'`, `'center-x'`, `'right'`
 */
export type AlignmentAxis = CanonicalAlignmentAxis | 'horizontal' | 'vertical';

export interface AlignComponentsOptions {
  gridSize?: number;
  snapToGrid?: boolean;
}

export interface AlignComponentsResult {
  components: CircuitComponent[];
  positions: Record<string, Point>;
  movedCount: number;
  targetAxisValue: number | null;
  normalizedAxis: CanonicalAlignmentAxis;
  historyLabel: string;
}

export function normalizeAlignmentAxis(axis: AlignmentAxis): CanonicalAlignmentAxis {
  if (axis === 'horizontal') return 'center-y';
  if (axis === 'vertical') return 'center-x';
  return axis;
}

function getAlignmentLabelSuffix(axis: CanonicalAlignmentAxis): string {
  switch (axis) {
    case 'left':
      return 'left';
    case 'center-x':
      return 'vertically';
    case 'right':
      return 'right';
    case 'top':
      return 'top';
    case 'center-y':
      return 'horizontally';
    case 'bottom':
      return 'bottom';
  }
}

/**
 * Aligns multiple selected circuit components along a common horizontal or vertical axis.
 * Accounts for component rotation via world-space bounding boxes so 90°/270° rotated
 * symbols align accurately by their visible edges and centers.
 */
export function alignSelectedComponents(
  components: CircuitComponent[],
  selectedIds: string[],
  axis: AlignmentAxis,
  options?: AlignComponentsOptions
): AlignComponentsResult {
  const normalizedAxis = normalizeAlignmentAxis(axis);
  const selectedSet = new Set(selectedIds);
  const targets = components.filter((c) => selectedSet.has(c.id));

  if (targets.length < 2) {
    return {
      components,
      positions: {},
      movedCount: 0,
      targetAxisValue: null,
      normalizedAxis,
      historyLabel: `Align components ${getAlignmentLabelSuffix(normalizedAxis)}`,
    };
  }

  const boundsById = new Map(targets.map((c) => [c.id, getComponentWorldBounds(c)]));

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;

  for (const b of boundsById.values()) {
    if (b.minX < minX) minX = b.minX;
    if (b.maxX > maxX) maxX = b.maxX;
    if (b.minY < minY) minY = b.minY;
    if (b.maxY > maxY) maxY = b.maxY;
  }

  let rawTarget: number;
  switch (normalizedAxis) {
    case 'left':
      rawTarget = minX;
      break;
    case 'center-x':
      rawTarget = (minX + maxX) / 2;
      break;
    case 'right':
      rawTarget = maxX;
      break;
    case 'top':
      rawTarget = minY;
      break;
    case 'center-y':
      rawTarget = (minY + maxY) / 2;
      break;
    case 'bottom':
      rawTarget = maxY;
      break;
  }

  const gridSize = options?.gridSize ?? 20;
  const targetAxisValue =
    options?.snapToGrid && gridSize > 0
      ? snapCoord(rawTarget, gridSize, true)
      : Math.round(rawTarget);

  const positions: Record<string, Point> = {};
  let movedCount = 0;

  const nextComponents = components.map((comp) => {
    const b = boundsById.get(comp.id);
    if (!b) return comp;

    let nextX = comp.x;
    let nextY = comp.y;

    switch (normalizedAxis) {
      case 'left':
        nextX = Math.round(comp.x + (targetAxisValue - b.minX));
        break;
      case 'center-x': {
        const cx = (b.minX + b.maxX) / 2;
        nextX = Math.round(comp.x + (targetAxisValue - cx));
        break;
      }
      case 'right':
        nextX = Math.round(comp.x + (targetAxisValue - b.maxX));
        break;
      case 'top':
        nextY = Math.round(comp.y + (targetAxisValue - b.minY));
        break;
      case 'center-y': {
        const cy = (b.minY + b.maxY) / 2;
        nextY = Math.round(comp.y + (targetAxisValue - cy));
        break;
      }
      case 'bottom':
        nextY = Math.round(comp.y + (targetAxisValue - b.maxY));
        break;
    }

    positions[comp.id] = { x: nextX, y: nextY };
    if (nextX === comp.x && nextY === comp.y) {
      return comp;
    }

    movedCount += 1;
    return {
      ...comp,
      x: nextX,
      y: nextY,
    };
  });

  return {
    components: movedCount > 0 ? nextComponents : components,
    positions,
    movedCount,
    targetAxisValue,
    normalizedAxis,
    historyLabel: `Align ${targets.length} components ${getAlignmentLabelSuffix(normalizedAxis)}`,
  };
}
