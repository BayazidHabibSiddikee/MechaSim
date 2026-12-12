import { SYMBOL_MAP, findPortOnComponent, routeOrthogonalWire } from '../symbols/catalog';
import { CircuitComponent, CircuitConnection, Point } from '../types/circuit';
import { serializeBrowserStorageValue } from './browserStoragePolicy';

export const PART_SNAPSHOT_STORAGE_KEY = 'robosim.partSnapshots.v1';
export const PART_SNAPSHOT_ID_PREFIX = 'snapshot:';

export type SnapshotPropertyMap = Record<string, number | string | boolean>;

export interface SnapshotSubcircuitPayload {
  components: CircuitComponent[];
  connections: CircuitConnection[];
}

export interface PartSnapshotTemplate {
  id: string;
  name: string;
  baseType: string;
  category: string;
  properties: SnapshotPropertyMap;
  specSummary: string;
  notes?: string;
  thumbnailSvg?: string;
  subcircuit?: SnapshotSubcircuitPayload;
  createdAt: string;
}

const MAX_SNAPSHOT_SVG_BYTES = 100_000;

export function normalizeSnapshotThumbnailSvg(
  rawSvg: string | null | undefined
): string | undefined {
  if (typeof rawSvg !== 'string') return undefined;
  const trimmed = rawSvg.trim();
  if (!trimmed || trimmed.length > MAX_SNAPSHOT_SVG_BYTES) return undefined;
  if (!/^<svg\b[\s\S]*<\/svg>$/i.test(trimmed)) return undefined;

  // Strip potentially unsafe script elements or inline event attributes
  let sanitized = trimmed
    .replace(/<script\b[\s\S]*?<\/script>/gi, '')
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '');

  const openTagMatch = sanitized.match(/^<svg\b([^>]*)>/i);
  if (!openTagMatch) return undefined;
  const attrs = openTagMatch[1] ?? '';
  if (!/\bxmlns\s*=/i.test(attrs)) {
    sanitized = sanitized.replace(/^<svg\b/i, '<svg xmlns="http://www.w3.org/2000/svg"');
  }
  return sanitized;
}

export function buildSnapshotThumbnailDataUri(svgMarkup: string | null | undefined): string | null {
  const normalized = normalizeSnapshotThumbnailSvg(svgMarkup);
  if (!normalized) return null;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(normalized)}`;
}

export function encodeSnapshotSymbolId(snapshotId: string): string {
  return `${PART_SNAPSHOT_ID_PREFIX}${snapshotId}`;
}

export function decodeSnapshotSymbolId(symbolId: string | null | undefined): string | null {
  if (!symbolId || !symbolId.startsWith(PART_SNAPSHOT_ID_PREFIX)) return null;
  const raw = symbolId.slice(PART_SNAPSHOT_ID_PREFIX.length).trim();
  return raw.length > 0 ? raw : null;
}

export function cloneSnapshotProperties(
  props: Record<string, unknown> | null | undefined
): SnapshotPropertyMap {
  const out: SnapshotPropertyMap = {};
  if (!props || typeof props !== 'object') return out;
  for (const [key, val] of Object.entries(props)) {
    if (typeof val === 'number') {
      if (Number.isFinite(val)) out[key] = val;
    } else if (typeof val === 'string' || typeof val === 'boolean') {
      out[key] = val;
    }
  }
  return out;
}

function formatSpecEntry(key: string, val: number | string | boolean): string | null {
  if (typeof val === 'boolean') {
    if (key === 'actuated' || key === 'running') return null;
    return val ? key.replace(/_/g, ' ') : null;
  }
  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (!trimmed) return null;
    if (key === 'uploaded_firmware') return 'Custom FW';
    if (key === 'firmware_filename') return trimmed;
    if (key === 'program') return trimmed.length > 18 ? `${trimmed.slice(0, 15)}...` : trimmed;
    if (key === 'custom_tags') return trimmed;
    if (key === 'mcu_board' || key === 'center_type' || key === 'valve_type' || key === 'fault_mode') {
      return trimmed;
    }
    return trimmed.length > 20 ? `${trimmed.slice(0, 17)}...` : trimmed;
  }
  // Numeric formatting with physical units
  switch (key) {
    case 'resistance':
      return val >= 1000 ? `${(val / 1000).toFixed(val % 1000 === 0 ? 0 : 1)} kΩ` : `${val} Ω`;
    case 'capacitance':
      return `${val} µF`;
    case 'inductance':
      return `${val} mH`;
    case 'voltage':
    case 'vcc':
    case 'set_voltage':
    case 'zener_v':
      return `${val} V`;
    case 'current_limit':
    case 'max_current':
      return `${val} A`;
    case 'freq':
    case 'freq_hz':
      return `${val} Hz`;
    case 'duty':
    case 'duty_pct':
      return `${val}% duty`;
    case 'pressure':
    case 'relief_pressure':
    case 'cracking_pressure':
      return `${val} bar`;
    case 'flow':
    case 'max_flow':
      return `${val} L/min`;
    case 'bore':
      return `Bore ${val} mm`;
    case 'stroke':
      return `Stroke ${val} mm`;
    case 'delay_s':
    case 'timer_delay':
    case 'off_delay_s':
      return `Delay ${val} s`;
    case 'preset_count':
      return `Count ${val}`;
    case 'kv':
    case 'orifice':
      return `${key}=${val}`;
    case 'mass':
      return `${val} kg`;
    default:
      return `${key.replace(/_/g, ' ')} ${val}`;
  }
}

const PRIORITY_SPEC_KEYS = [
  'resistance',
  'capacitance',
  'inductance',
  'voltage',
  'current_limit',
  'freq',
  'freq_hz',
  'duty',
  'pressure',
  'relief_pressure',
  'cracking_pressure',
  'flow',
  'bore',
  'stroke',
  'delay_s',
  'timer_delay',
  'preset_count',
  'mass',
  'firmware_filename',
  'mcu_board',
  'center_type',
  'custom_tags',
];

export function buildPartSnapshotSpecSummary(
  baseType: string,
  properties: SnapshotPropertyMap
): string {
  const def = SYMBOL_MAP[baseType];
  const defaults = def?.defaults ?? {};
  const changedEntries: string[] = [];
  const fallbackEntries: string[] = [];
  const seenKeys = new Set<string>();

  const considerKey = (key: string) => {
    if (seenKeys.has(key) || !(key in properties)) return;
    seenKeys.add(key);
    const val = properties[key];
    const formatted = formatSpecEntry(key, val);
    if (!formatted) return;
    if (defaults[key] !== val) {
      changedEntries.push(formatted);
    } else {
      fallbackEntries.push(formatted);
    }
  };

  for (const key of PRIORITY_SPEC_KEYS) considerKey(key);
  for (const key of Object.keys(properties)) considerKey(key);

  const chosen = (changedEntries.length > 0 ? changedEntries : fallbackEntries).slice(0, 3);
  if (chosen.length > 0) return chosen.join(' · ');
  return def?.shortName ?? baseType;
}

export function makeUniqueSnapshotId(existingIds: Iterable<string> = []): string {
  const used = new Set(existingIds);
  let candidate = '';
  do {
    candidate = `snap_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
  } while (used.has(candidate));
  return candidate;
}

export function createPartSnapshotFromComponent(
  component: CircuitComponent,
  customName?: string,
  customNotes?: string,
  existingIds: Iterable<string> = [],
  thumbnailSvg?: string
): PartSnapshotTemplate {
  const def = SYMBOL_MAP[component.type];
  const clonedProps = cloneSnapshotProperties(component.properties);
  const rawName = (customName ?? '').trim();
  const resolvedName =
    rawName || `${component.name?.trim() || def?.shortName || component.type} Template`;
  const trimmedNotes = (customNotes ?? '').trim();
  const normalizedThumb = normalizeSnapshotThumbnailSvg(thumbnailSvg);

  return {
    id: makeUniqueSnapshotId(existingIds),
    name: resolvedName,
    baseType: component.type,
    category: def?.category ?? 'Custom',
    properties: clonedProps,
    specSummary: buildPartSnapshotSpecSummary(component.type, clonedProps),
    ...(trimmedNotes ? { notes: trimmedNotes } : {}),
    ...(normalizedThumb ? { thumbnailSvg: normalizedThumb } : {}),
    createdAt: new Date().toISOString(),
  };
}

export function parsePartSnapshotsJson(raw: unknown): PartSnapshotTemplate[] {
  if (!Array.isArray(raw)) return [];
  const out: PartSnapshotTemplate[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const id = typeof rec.id === 'string' ? rec.id.trim() : '';
    const name = typeof rec.name === 'string' ? rec.name.trim() : '';
    const baseType = typeof rec.baseType === 'string' ? rec.baseType.trim() : '';
    if (!id || !name || !baseType || seen.has(id)) continue;
    const def = SYMBOL_MAP[baseType];
    if (!def) continue;
    seen.add(id);
    const props = cloneSnapshotProperties(rec.properties as Record<string, unknown>);
    const notes = typeof rec.notes === 'string' && rec.notes.trim() ? rec.notes.trim() : undefined;
    const thumbnailSvg = normalizeSnapshotThumbnailSvg(
      typeof rec.thumbnailSvg === 'string' ? rec.thumbnailSvg : undefined
    );
    const specSummary =
      typeof rec.specSummary === 'string' && rec.specSummary.trim()
        ? rec.specSummary.trim()
        : buildPartSnapshotSpecSummary(baseType, props);
    const subRaw = rec.subcircuit as Record<string, unknown> | undefined;
    const subcircuit: SnapshotSubcircuitPayload | undefined =
      subRaw &&
      typeof subRaw === 'object' &&
      Array.isArray(subRaw.components) &&
      subRaw.components.length > 0 &&
      Array.isArray(subRaw.connections)
        ? {
            components: (subRaw.components as CircuitComponent[]).map((c) => ({
              ...c,
              properties: { ...(c.properties ?? {}) },
            })),
            connections: (subRaw.connections as CircuitConnection[]).map((conn) => ({
              ...conn,
              points: Array.isArray(conn.points)
                ? conn.points.map((p) => ({ x: Number(p.x) || 0, y: Number(p.y) || 0 }))
                : [],
            })),
          }
        : undefined;
    out.push({
      id,
      name,
      baseType,
      category: typeof rec.category === 'string' && rec.category.trim() ? rec.category.trim() : def.category,
      properties: props,
      specSummary,
      ...(notes ? { notes } : {}),
      ...(thumbnailSvg ? { thumbnailSvg } : {}),
      ...(subcircuit ? { subcircuit } : {}),
      createdAt:
        typeof rec.createdAt === 'string' && rec.createdAt.trim()
          ? rec.createdAt
          : new Date().toISOString(),
    });
  }
  return out;
}

export function loadPartSnapshotsFromStorage(): PartSnapshotTemplate[] {
  if (typeof window === 'undefined' || typeof window.localStorage === 'undefined') {
    return [];
  }
  try {
    const raw = window.localStorage.getItem(PART_SNAPSHOT_STORAGE_KEY);
    if (!raw) return [];
    return parsePartSnapshotsJson(JSON.parse(raw));
  } catch {
    return [];
  }
}

export function savePartSnapshotsToStorage(snapshots: PartSnapshotTemplate[]): void {
  if (typeof window === 'undefined' || typeof window.localStorage === 'undefined') {
    return;
  }
  try {
    window.localStorage.setItem(
      PART_SNAPSHOT_STORAGE_KEY,
      serializeBrowserStorageValue(snapshots)
    );
  } catch {
    // Ignore quota / privacy mode errors cleanly
  }
}

export function upsertPartSnapshot(
  snapshots: PartSnapshotTemplate[],
  next: PartSnapshotTemplate
): PartSnapshotTemplate[] {
  const existingIdx = snapshots.findIndex((s) => s.id === next.id);
  if (existingIdx >= 0) {
    return snapshots.map((s, idx) => (idx === existingIdx ? next : s));
  }
  return [next, ...snapshots];
}

export function removePartSnapshot(
  snapshots: PartSnapshotTemplate[],
  snapshotId: string
): PartSnapshotTemplate[] {
  return snapshots.filter((s) => s.id !== snapshotId);
}

export function buildPlacedNameForSnapshot(
  snapshotName: string,
  existingComponents: Pick<CircuitComponent, 'name'>[]
): string {
  const base = snapshotName.trim() || 'Part Template';
  const existingNames = new Set(existingComponents.map((c) => c.name));
  if (!existingNames.has(base)) return base;
  let idx = 2;
  while (existingNames.has(`${base} ${idx}`)) {
    idx++;
  }
  return `${base} ${idx}`;
}

/**
 * Instantiates an imported or saved subcircuit (components + connections) at `targetPt`
 * without colliding with existing component IDs, names, or coordinates.
 */
export function instantiateSubcircuitAtPoint(
  subcircuit: SnapshotSubcircuitPayload,
  targetPt: Point,
  existingComponents: CircuitComponent[],
  existingConnections: CircuitConnection[],
  gridSize = 20,
  snapToGrid = true
): {
  components: CircuitComponent[];
  connections: CircuitConnection[];
  addedCompIds: string[];
  addedConnIds: string[];
} {
  if (subcircuit.components.length === 0) {
    return {
      components: existingComponents,
      connections: existingConnections,
      addedCompIds: [],
      addedConnIds: [],
    };
  }

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const c of subcircuit.components) {
    minX = Math.min(minX, c.x);
    minY = Math.min(minY, c.y);
    maxX = Math.max(maxX, c.x + (c.width || 80));
    maxY = Math.max(maxY, c.y + (c.height || 60));
  }
  const centerX = (minX + maxX) / 2;
  const centerY = (minY + maxY) / 2;
  const rawDx = targetPt.x - centerX;
  const rawDy = targetPt.y - centerY;
  const dx = snapToGrid ? Math.round(rawDx / gridSize) * gridSize : Math.round(rawDx);
  const dy = snapToGrid ? Math.round(rawDy / gridSize) * gridSize : Math.round(rawDy);

  const usedCompIds = new Set(existingComponents.map((c) => c.id));
  const usedNames = new Set(existingComponents.map((c) => c.name));
  const idMap = new Map<string, string>();
  const addedComponents: CircuitComponent[] = [];
  const addedCompIds: string[] = [];

  for (const src of subcircuit.components) {
    let suffix = 1;
    let nextId = `${src.id}_sub_${suffix}`;
    while (usedCompIds.has(nextId)) {
      suffix += 1;
      nextId = `${src.id}_sub_${suffix}`;
    }
    usedCompIds.add(nextId);
    idMap.set(src.id, nextId);

    const baseName = (src.name || src.type).trim();
    let finalName = baseName;
    let nameIdx = 2;
    while (usedNames.has(finalName)) {
      finalName = `${baseName}_${nameIdx}`;
      nameIdx += 1;
    }
    usedNames.add(finalName);

    const placedComp: CircuitComponent = {
      ...src,
      id: nextId,
      name: finalName,
      x: snapToGrid
        ? Math.round((src.x + dx) / gridSize) * gridSize
        : Math.round(src.x + dx),
      y: snapToGrid
        ? Math.round((src.y + dy) / gridSize) * gridSize
        : Math.round(src.y + dy),
      properties: { ...(src.properties ?? {}) },
    };
    addedComponents.push(placedComp);
    addedCompIds.push(nextId);
  }

  const allComponents = [...existingComponents, ...addedComponents];
  const compById = new Map(allComponents.map((c) => [c.id, c]));
  const usedConnIds = new Set(existingConnections.map((c) => c.id));
  const addedConnections: CircuitConnection[] = [];
  const addedConnIds: string[] = [];

  for (const conn of subcircuit.connections) {
    const newFrom = idMap.get(conn.from_component);
    const newTo = idMap.get(conn.to_component);
    if (!newFrom || !newTo) continue;
    const fc = compById.get(newFrom);
    const tc = compById.get(newTo);
    if (!fc || !tc) continue;
    const fp = findPortOnComponent(fc, conn.from_port);
    const tp = findPortOnComponent(tc, conn.to_port);
    if (!fp || !tp) continue;

    let cSuffix = 1;
    let nextConnId = `${conn.id}_sub_${cSuffix}`;
    while (usedConnIds.has(nextConnId)) {
      cSuffix += 1;
      nextConnId = `${conn.id}_sub_${cSuffix}`;
    }
    usedConnIds.add(nextConnId);

    const points = routeOrthogonalWire(
      fp.pos,
      tp.pos,
      fp.side,
      tp.side,
      allComponents,
      gridSize
    );

    addedConnections.push({
      id: nextConnId,
      from_component: newFrom,
      from_port: fp.label,
      to_component: newTo,
      to_port: tp.label,
      points,
    });
    addedConnIds.push(nextConnId);
  }

  return {
    components: allComponents,
    connections: [...existingConnections, ...addedConnections],
    addedCompIds,
    addedConnIds,
  };
}
