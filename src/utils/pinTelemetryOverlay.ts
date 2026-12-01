import {
  CircuitComponent,
  CircuitConnection,
  ComponentSimState,
  PortSide,
  SimulationSnapshot,
  WorldPort,
} from '../types/circuit';
import { MCU_TYPES, getComponentPorts } from '../symbols/catalog';

export type PinTelemetryKind = 'voltage' | 'pressure' | 'logic';

export interface PinTelemetryBadge {
  key: string;
  compId: string;
  portLabel: string;
  kind: PinTelemetryKind;
  numericValue: number;
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
  anchor: 'start' | 'middle' | 'end';
  strokeColor: string;
  textColor: string;
  bgColor: string;
  active: boolean;
}

const SIDE_ORDER: PortSide[] = ['top', 'right', 'bottom', 'left'];

export function getPortWorldSide(side: PortSide, rotationDeg = 0): PortSide {
  const idx = SIDE_ORDER.indexOf(side);
  if (idx < 0) return side;
  const rotSteps = ((Math.round(rotationDeg / 90) % 4) + 4) % 4;
  return SIDE_ORDER[(idx + rotSteps) % 4];
}

export function formatPinVoltage(volts: number): string {
  if (!Number.isFinite(volts) || Math.abs(volts) < 0.05) return '0.0V';
  const abs = Math.abs(volts);
  if (abs >= 100) return `${volts.toFixed(0)}V`;
  if (abs >= 10) return `${volts.toFixed(1)}V`;
  return `${volts.toFixed(2)}V`;
}

export function formatPinPressure(bar: number): string {
  if (!Number.isFinite(bar) || Math.abs(bar) < 0.05) return '0.0 bar';
  const clamped = Math.max(0, bar);
  if (clamped >= 100) return `${clamped.toFixed(0)} bar`;
  return `${clamped.toFixed(1)} bar`;
}

function getColorsForReading(
  kind: PinTelemetryKind,
  value: number
): { strokeColor: string; textColor: string; bgColor: string; active: boolean } {
  if (kind === 'pressure') {
    const active = value > 0.5;
    if (value >= 120) {
      return { strokeColor: '#7C3AED', textColor: '#DDD6FE', bgColor: '#0F172A', active };
    }
    if (active) {
      return { strokeColor: '#0284C7', textColor: '#7DD3FC', bgColor: '#0F172A', active };
    }
    return { strokeColor: '#475569', textColor: '#CBD5E1', bgColor: '#0F172A', active: false };
  }

  if (kind === 'logic') {
    const high = value >= 0.5;
    return high
      ? { strokeColor: '#10B981', textColor: '#6EE7B7', bgColor: '#0F172A', active: true }
      : { strokeColor: '#475569', textColor: '#CBD5E1', bgColor: '#0F172A', active: false };
  }

  // Voltage
  const abs = Math.abs(value);
  if (value <= -0.05) {
    return { strokeColor: '#EF4444', textColor: '#FCA5A5', bgColor: '#0F172A', active: true };
  }
  if (abs >= 10) {
    return { strokeColor: '#F59E0B', textColor: '#FDE68A', bgColor: '#0F172A', active: true };
  }
  if (abs >= 0.05) {
    return { strokeColor: '#10B981', textColor: '#6EE7B7', bgColor: '#0F172A', active: true };
  }
  return { strokeColor: '#475569', textColor: '#CBD5E1', bgColor: '#0F172A', active: false };
}

function resolvePortReading(
  compId: string,
  port: WorldPort,
  simState: ComponentSimState | undefined,
  connectionsByEndpoint: Map<string, CircuitConnection[]>,
  simSnapshot: SimulationSnapshot
): { kind: PinTelemetryKind; numericValue: number; text: string } | null {
  const pressureMap = simState?.portPressures;
  if (pressureMap && Object.prototype.hasOwnProperty.call(pressureMap, port.label)) {
    const p = pressureMap[port.label];
    if (Number.isFinite(p)) {
      return {
        kind: 'pressure',
        numericValue: p,
        text: formatPinPressure(p),
      };
    }
  }

  const voltageMap = simState?.portVoltages;
  if (voltageMap && Object.prototype.hasOwnProperty.call(voltageMap, port.label)) {
    const v = voltageMap[port.label];
    if (Number.isFinite(v)) {
      return {
        kind: 'voltage',
        numericValue: v,
        text: formatPinVoltage(v),
      };
    }
  }

  // Fallback: read connected wire state if the component state didn't populate that specific port key
  const epKey = `${compId}::${port.label}`;
  const attached = connectionsByEndpoint.get(epKey);
  if (attached && attached.length > 0) {
    for (const conn of attached) {
      const cState = simSnapshot.connectionStates[conn.id];
      if (!cState) continue;
      if (cState.domain === 'fluid' && typeof cState.pressureBar === 'number' && Number.isFinite(cState.pressureBar)) {
        return {
          kind: 'pressure',
          numericValue: cState.pressureBar,
          text: formatPinPressure(cState.pressureBar),
        };
      }
      if (
        (cState.domain === 'electrical' || cState.domain === 'digital') &&
        typeof cState.voltage === 'number' &&
        Number.isFinite(cState.voltage)
      ) {
        return {
          kind: 'voltage',
          numericValue: cState.voltage,
          text: formatPinVoltage(cState.voltage),
        };
      }
    }
  }

  const logicMap = simState?.portLogic;
  if (logicMap && Object.prototype.hasOwnProperty.call(logicMap, port.label)) {
    const high = Boolean(logicMap[port.label]);
    return {
      kind: 'logic',
      numericValue: high ? 1 : 0,
      text: high ? 'HIGH' : 'LOW',
    };
  }

  return null;
}

/**
 * Computes non-interactive world-space telemetry badges placed directly beside
 * component pins while simulation is running.
 */
export function collectPinTelemetryBadges(
  components: CircuitComponent[],
  connections: CircuitConnection[],
  simSnapshot: SimulationSnapshot | null,
  options: {
    showPinLabels?: boolean;
    hoveredPortKey?: string | null;
  } = {}
): PinTelemetryBadge[] {
  if (!simSnapshot) return [];

  const showPinLabels = options.showPinLabels ?? true;
  const hoveredPortKey = options.hoveredPortKey ?? null;

  const connectionsByEndpoint = new Map<string, CircuitConnection[]>();
  const wiredEndpoints = new Set<string>();
  for (const conn of connections) {
    const kFrom = `${conn.from_component}::${conn.from_port}`;
    const kTo = `${conn.to_component}::${conn.to_port}`;
    wiredEndpoints.add(kFrom);
    wiredEndpoints.add(kTo);
    const listFrom = connectionsByEndpoint.get(kFrom) ?? [];
    listFrom.push(conn);
    connectionsByEndpoint.set(kFrom, listFrom);
    const listTo = connectionsByEndpoint.get(kTo) ?? [];
    listTo.push(conn);
    connectionsByEndpoint.set(kTo, listTo);
  }

  const badges: PinTelemetryBadge[] = [];

  for (const comp of components) {
    const simState = simSnapshot.componentStates[comp.id];
    const ports = getComponentPorts(comp);
    if (ports.length === 0) continue;

    const isHighDensity = MCU_TYPES.has(comp.type) || comp.type === 'plc_8i8o' || ports.length > 10;

    for (const port of ports) {
      const reading = resolvePortReading(
        comp.id,
        port,
        simState,
        connectionsByEndpoint,
        simSnapshot
      );
      if (!reading) continue;

      const epKey = `${comp.id}::${port.label}`;
      const isWired = wiredEndpoints.has(epKey);
      const isHovered = hoveredPortKey === `${comp.id}::${port.key}`;

      // Keep dense MCU/PLC boards legible: show wired pins, active/non-zero pins, or hovered pin
      if (isHighDensity && !isWired && !isHovered && Math.abs(reading.numericValue) < 0.05) {
        continue;
      }

      const worldSide = getPortWorldSide(port.side, comp.rotation || 0);
      const isDenseTopBotPin =
        isHighDensity && (worldSide === 'top' || worldSide === 'bottom');

      const pillWidth = Math.max(30, Math.round(reading.text.length * 5.2 + 9));
      const pillHeight = 14;

      let x = port.pos.x;
      let y = port.pos.y;
      let anchor: 'start' | 'middle' | 'end' = 'middle';

      if (worldSide === 'left') {
        x = port.pos.x - 10;
        y = showPinLabels ? port.pos.y + 8 : port.pos.y;
        anchor = 'end';
      } else if (worldSide === 'right') {
        x = port.pos.x + 10;
        y = showPinLabels ? port.pos.y + 8 : port.pos.y;
        anchor = 'start';
      } else if (worldSide === 'top') {
        x = port.pos.x;
        y = showPinLabels && !MCU_TYPES.has(comp.type)
          ? port.pos.y - (isDenseTopBotPin ? 21 : 17)
          : port.pos.y - 14;
        anchor = 'middle';
      } else {
        x = port.pos.x;
        y = showPinLabels && !MCU_TYPES.has(comp.type)
          ? port.pos.y + (isDenseTopBotPin ? 24 : 21)
          : port.pos.y + 15;
        anchor = 'middle';
      }

      const colors = getColorsForReading(reading.kind, reading.numericValue);

      badges.push({
        key: `${comp.id}::${port.key}`,
        compId: comp.id,
        portLabel: port.label,
        kind: reading.kind,
        numericValue: reading.numericValue,
        text: reading.text,
        x,
        y,
        width: pillWidth,
        height: pillHeight,
        anchor,
        strokeColor: colors.strokeColor,
        textColor: colors.textColor,
        bgColor: colors.bgColor,
        active: colors.active,
      });
    }
  }

  return badges;
}
