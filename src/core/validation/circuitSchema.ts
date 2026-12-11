import { CircuitComponent, CircuitConnection, CircuitData, Point, SimMode } from '../../types/circuit';
import { SYMBOL_MAP, findPortOnComponent } from '../../symbols/catalog';

export interface CircuitSchemaValidationResult {
  valid: boolean;
  data?: CircuitData;
  errors: string[];
}

const VALID_ROTATIONS = new Set([0, 90, 180, 270]);

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function isFiniteNumber(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

function normalizeSchemaHexColor(v: unknown): string | null | undefined {
  if (v === undefined) return undefined;
  if (typeof v !== 'string') return null;
  const trimmed = v.trim();
  const shortMatch = /^#([0-9a-fA-F]{3})$/.exec(trimmed);
  if (shortMatch) {
    const [r, g, b] = shortMatch[1].split('');
    return `#${r}${r}${g}${g}${b}${b}`.toLowerCase();
  }
  const fullMatch = /^#([0-9a-fA-F]{6})$/.exec(trimmed);
  if (fullMatch) {
    return `#${fullMatch[1].toLowerCase()}`;
  }
  return null;
}

/**
 * Strictly validates an untrusted JSON payload against the FluidSim Studio CircuitData schema.
 * Rejects unknown component types, invalid dimensions/rotations, duplicate IDs,
 * broken connection targets, and nonexistent port references.
 */
export function validateCircuitData(raw: unknown): CircuitSchemaValidationResult {
  const errors: string[] = [];

  if (!isPlainObject(raw)) {
    return { valid: false, errors: ['Circuit root must be a JSON object'] };
  }

  if (!Array.isArray(raw.components)) {
    errors.push('Missing or invalid "components" array');
  }
  if (!Array.isArray(raw.connections)) {
    errors.push('Missing or invalid "connections" array');
  }
  if (errors.length > 0) {
    return { valid: false, errors };
  }

  const rawComponents = raw.components as unknown[];
  const rawConnections = raw.connections as unknown[];

  const mode: SimMode | undefined =
    raw.mode === 'hydraulic' ||
    raw.mode === 'pneumatic' ||
    raw.mode === 'electrical' ||
    raw.mode === 'master'
      ? raw.mode
      : raw.mode === undefined
        ? undefined
        : (errors.push(`Invalid mode "${String(raw.mode)}" (expected "hydraulic", "pneumatic", "electrical", or "master")`), undefined);

  const name =
    typeof raw.name === 'string' && raw.name.trim().length > 0
      ? raw.name.trim()
      : undefined;

  const components: CircuitComponent[] = [];
  const compMap = new Map<string, CircuitComponent>();

  rawComponents.forEach((item, index) => {
    const prefix = `components[${index}]`;
    if (!isPlainObject(item)) {
      errors.push(`${prefix} must be an object`);
      return;
    }

    const id = item.id;
    if (typeof id !== 'string' || id.trim().length === 0) {
      errors.push(`${prefix}.id must be a non-empty string`);
      return;
    }
    if (compMap.has(id)) {
      errors.push(`${prefix}.id "${id}" is duplicated`);
      return;
    }

    const type = item.type;
    if (typeof type !== 'string' || !SYMBOL_MAP[type]) {
      errors.push(`${prefix}.type "${String(type)}" is not a known symbol`);
      return;
    }

    const compName =
      typeof item.name === 'string' && item.name.trim().length > 0
        ? item.name
        : SYMBOL_MAP[type].shortName;

    if (!isFiniteNumber(item.x) || !isFiniteNumber(item.y)) {
      errors.push(`${prefix} ("${id}") must have finite numeric x and y coordinates`);
      return;
    }

    if (!isFiniteNumber(item.width) || item.width <= 0 || !isFiniteNumber(item.height) || item.height <= 0) {
      errors.push(`${prefix} ("${id}") must have positive finite width and height`);
      return;
    }

    const rotation = item.rotation === undefined ? 0 : item.rotation;
    if (!isFiniteNumber(rotation) || !VALID_ROTATIONS.has(rotation)) {
      errors.push(`${prefix} ("${id}") rotation must be 0, 90, 180, or 270`);
      return;
    }

    const rawProps = item.properties === undefined ? {} : item.properties;
    if (!isPlainObject(rawProps)) {
      errors.push(`${prefix} ("${id}").properties must be an object`);
      return;
    }

    const properties: Record<string, number | string | boolean> = {};
    for (const [k, v] of Object.entries(rawProps)) {
      if (typeof v === 'number') {
        if (!Number.isFinite(v)) {
          errors.push(`${prefix} ("${id}").properties.${k} must be finite`);
          continue;
        }
        properties[k] = v;
      } else if (typeof v === 'string' || typeof v === 'boolean') {
        properties[k] = v;
      } else {
        errors.push(`${prefix} ("${id}").properties.${k} has unsupported value type`);
      }
    }

    let groupId: string | undefined;
    if (item.groupId !== undefined) {
      if (typeof item.groupId !== 'string' || item.groupId.trim().length === 0) {
        errors.push(`${prefix} ("${id}").groupId must be a non-empty string when provided`);
        return;
      }
      groupId = item.groupId.trim();
    }

    let groupName: string | undefined;
    if (item.groupName !== undefined) {
      if (typeof item.groupName !== 'string' || item.groupName.trim().length === 0) {
        errors.push(`${prefix} ("${id}").groupName must be a non-empty string when provided`);
        return;
      }
      groupName = item.groupName.trim();
    }

    let tag: string | undefined;
    if (item.tag !== undefined) {
      if (typeof item.tag !== 'string') {
        errors.push(`${prefix} ("${id}").tag must be a string when provided`);
        return;
      }
      tag = item.tag;
    }

    let notes: string | undefined;
    if (item.notes !== undefined) {
      if (typeof item.notes !== 'string') {
        errors.push(`${prefix} ("${id}").notes must be a string when provided`);
        return;
      }
      notes = item.notes;
    }

    const comp: CircuitComponent = {
      id,
      type,
      name: compName,
      x: item.x,
      y: item.y,
      width: item.width,
      height: item.height,
      rotation,
      properties,
      ...(tag !== undefined ? { tag } : {}),
      ...(notes !== undefined ? { notes } : {}),
      ...(groupId !== undefined ? { groupId } : {}),
      ...(groupName !== undefined ? { groupName } : {}),
    };

    components.push(comp);
    compMap.set(id, comp);
  });

  const connections: CircuitConnection[] = [];
  const connIds = new Set<string>();

  rawConnections.forEach((item, index) => {
    const prefix = `connections[${index}]`;
    if (!isPlainObject(item)) {
      errors.push(`${prefix} must be an object`);
      return;
    }

    const id = typeof item.id === 'string' && item.id.trim().length > 0 ? item.id : `conn_${index + 1}`;
    if (connIds.has(id)) {
      errors.push(`${prefix}.id "${id}" is duplicated`);
      return;
    }

    const fromCompId = item.from_component;
    const toCompId = item.to_component;
    const fromPort = item.from_port;
    const toPort = item.to_port;

    if (typeof fromCompId !== 'string' || !compMap.has(fromCompId)) {
      errors.push(`${prefix}.from_component "${String(fromCompId)}" does not exist`);
      return;
    }
    if (typeof toCompId !== 'string' || !compMap.has(toCompId)) {
      errors.push(`${prefix}.to_component "${String(toCompId)}" does not exist`);
      return;
    }
    if (typeof fromPort !== 'string' || !fromPort.trim()) {
      errors.push(`${prefix}.from_port must be a non-empty string`);
      return;
    }
    if (typeof toPort !== 'string' || !toPort.trim()) {
      errors.push(`${prefix}.to_port must be a non-empty string`);
      return;
    }

    const fc = compMap.get(fromCompId)!;
    const tc = compMap.get(toCompId)!;
    const resolvedFrom = findPortOnComponent(fc, fromPort);
    const resolvedTo = findPortOnComponent(tc, toPort);

    if (!resolvedFrom) {
      errors.push(`${prefix}.from_port "${fromPort}" is invalid for component "${fc.id}" (${fc.type})`);
      return;
    }
    if (!resolvedTo) {
      errors.push(`${prefix}.to_port "${toPort}" is invalid for component "${tc.id}" (${tc.type})`);
      return;
    }

    const points: Point[] = [];
    if (item.points !== undefined) {
      if (!Array.isArray(item.points)) {
        errors.push(`${prefix}.points must be an array`);
        return;
      }
      for (const pt of item.points) {
        if (!isPlainObject(pt) || !isFiniteNumber(pt.x) || !isFiniteNumber(pt.y)) {
          errors.push(`${prefix}.points contains an invalid coordinate`);
          return;
        }
        points.push({ x: pt.x, y: pt.y });
      }
    }

    const parseOptionalPoint = (val: unknown, fieldName: string): Point | undefined => {
      if (val === undefined) return undefined;
      if (!isPlainObject(val) || !isFiniteNumber(val.x) || !isFiniteNumber(val.y)) {
        errors.push(`${prefix}.${fieldName} must be an object with finite numeric x and y`);
        return undefined;
      }
      return { x: val.x, y: val.y };
    };

    let waypoints: Point[] | undefined;
    if (item.waypoints !== undefined) {
      if (!Array.isArray(item.waypoints)) {
        errors.push(`${prefix}.waypoints must be an array`);
        return;
      }
      waypoints = [];
      for (const wp of item.waypoints) {
        if (!isPlainObject(wp) || !isFiniteNumber(wp.x) || !isFiniteNumber(wp.y)) {
          errors.push(`${prefix}.waypoints contains an invalid coordinate`);
          return;
        }
        waypoints.push({ x: wp.x, y: wp.y });
      }
    }

    const from_junction = parseOptionalPoint(item.from_junction, 'from_junction');
    const to_junction = parseOptionalPoint(item.to_junction, 'to_junction');
    const parsedColor = normalizeSchemaHexColor(item.color);
    if (parsedColor === null) {
      errors.push(`${prefix}.color must be a valid hex color string (e.g. "#ef4444")`);
      return;
    }

    connIds.add(id);
    const parsedConn: CircuitConnection = {
      id,
      from_component: fromCompId,
      from_port: resolvedFrom.label,
      to_component: toCompId,
      to_port: resolvedTo.label,
      points,
    };
    if (waypoints && waypoints.length > 0) parsedConn.waypoints = waypoints;
    if (from_junction) parsedConn.from_junction = from_junction;
    if (to_junction) parsedConn.to_junction = to_junction;
    if (parsedColor) parsedConn.color = parsedColor;
    if (item.zIndex !== undefined) {
      if (!isFiniteNumber(item.zIndex)) {
        errors.push(`${prefix}.zIndex must be a finite number`);
        return;
      }
      parsedConn.zIndex = Math.round(item.zIndex);
    }
    connections.push(parsedConn);
  });

  if (errors.length > 0) {
    return { valid: false, errors };
  }

  return {
    valid: true,
    data: { name, mode, components, connections },
    errors: [],
  };
}
