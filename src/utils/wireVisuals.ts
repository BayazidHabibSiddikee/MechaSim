import {
  CircuitComponent,
  CircuitConnection,
  Point,
  SimMode,
  SimulationSnapshot,
} from '../types/circuit';

export type ConnectionSimState = SimulationSnapshot['connectionStates'][string];

export const SIGNAL_TRACE_SEED_COLOR = '#C026D3';
export const SIGNAL_TRACE_PATH_COLOR = '#D946EF';
export const SIGNAL_TRACE_HALO_COLOR = '#E879F9';
export const SIGNAL_TRACE_PULSE_COLOR = '#F5D0FE';

export interface ContinuousSignalTraceResult {
  /** True when at least one wire is actively traced */
  active: boolean;
  /** Connection IDs directly clicked/selected by the user */
  seedConnIds: Set<string>;
  /** All connection IDs belonging to the continuous signal path */
  tracedConnIds: Set<string>;
  /** Directly connected net connection IDs (sharing a port or T-junction without crossing components) */
  directNetConnIds: Set<string>;
  /** Port keys (`${compId}::${portLabel}`) along the continuous signal path */
  tracedPortKeys: Set<string>;
  /** Component IDs touched by the continuous signal path */
  tracedCompIds: Set<string>;
  /** Primary highlight color for the traced path */
  traceColor: string;
  /** Bright animated tracer pulse color */
  tracePulseColor: string;
  /** Outer glowing halo color for the traced path */
  traceHaloColor: string;
}

export interface PortSignalNodeState {
  compId: string;
  portLabel: string;
  portKey: string;
  connectedConnIds: string[];
  domain: 'fluid' | 'electrical' | 'digital';
  flowRole: 'source' | 'sink' | 'junction';
  flowing: boolean;
  energized: boolean;
  traced: boolean;
  intensity: number;
  flowDurationSec: number;
  nodeFill: string;
  ringStroke: string;
  coreColor: string;
  signalLabel: string;
}

export type ConnectionVisualCategory =
  | 'idle'
  | 'fault'
  | 'fluid_pressurized'
  | 'fluid_drain_flow'
  | 'electrical_live'
  | 'electrical_heavy'
  | 'electrical_surge'
  | 'digital_high';

export interface WireFlowMarker {
  x: number;
  y: number;
  angle: number;
}

export interface ConnectionVisualProfile {
  category: ConnectionVisualCategory;
  /** Compact discrete state key used to detect visual transitions when state changes */
  stateKey: string;
  /** Normalized intensity [0..1] from pressure (fluid) or current/voltage (electrical/digital) */
  intensity: number;
  /** Normalized flow speed intensity [0..1] from flowLpm or currentA */
  flowRatio: number;
  /** Primary SVG stroke color interpolated by pressure or current intensity */
  baseStroke: string;
  /** Moving dash tracer color along the energized/flowing line */
  pulseStroke: string;
  /** Bright glowing electron/fluid charge packet color */
  electronPacketColor: string;
  /** Dash pattern for glowing charge carrier dots (sums to 24 or 48 to loop cleanly) */
  electronPacketDashArray: string;
  /** Soft halo stroke color behind active wires */
  haloStroke: string;
  /** Base opacity of the halo pulse (scales with intensity) */
  haloOpacity: number;
  /** Core stroke width in scene px (scales with selection & intensity) */
  strokeWidth: number;
  /** True when moving flow/current dashes should animate along the wire */
  shouldAnimateFlow: boolean;
  /** True when an energized pressure/voltage aura pulse should animate */
  shouldPulseAura: boolean;
  /** Animation cycle period in seconds for dash flow (shorter = faster flow) */
  flowDurationSec: number;
  /** Animation cycle period in seconds for halo breathing pulse (shorter = higher intensity) */
  pulseDurationSec: number;
  /** SVG stroke-dasharray string tuned to the domain */
  dashArray: string;
  /** Compact human-readable live telemetry string when simulated */
  telemetryText: string | null;
  /** Ultra-compact inline current/flow pill label shown on active flowing wires */
  currentBadgeText: string | null;
}

function clamp01(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return Math.max(0, Math.min(1, v));
}

function lerpChannel(a: number, b: number, t: number): number {
  return Math.round(a + (b - a) * clamp01(t));
}

export const WIRE_COLOR_PRESETS: ReadonlyArray<{ hex: string; label: string }> = [
  { hex: '#ef4444', label: 'Red (+24V / Supply)' },
  { hex: '#f59e0b', label: 'Amber (Signal / Pilot)' },
  { hex: '#eab308', label: 'Yellow (AC / Warning)' },
  { hex: '#10b981', label: 'Emerald (Digital / Logic)' },
  { hex: '#0ea5e9', label: 'Sky Blue (Fluid / Control)' },
  { hex: '#3b82f6', label: 'Cobalt (Return / Load)' },
  { hex: '#8b5cf6', label: 'Violet (Sensor / Bus)' },
  { hex: '#ec4899', label: 'Magenta (PWM / Clock)' },
  { hex: '#0f172a', label: 'Slate (0V / Ground)' },
  { hex: '#94a3b8', label: 'Neutral Gray (Exhaust / Shield)' },
];

/** Normalizes a #RGB or #RRGGBB hex string to lowercase #rrggbb, or returns null if invalid. */
export function normalizeHexColor(raw: string): string | null {
  const trimmed = raw.trim();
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

/** Smoothly linearly interpolates between two #RRGGBB hex colors. */
export function interpolateHexColor(hexA: string, hexB: string, t: number): string {
  const cleanA = hexA.replace('#', '');
  const cleanB = hexB.replace('#', '');
  if (cleanA.length !== 6 || cleanB.length !== 6) return hexA;
  const rA = parseInt(cleanA.slice(0, 2), 16);
  const gA = parseInt(cleanA.slice(2, 4), 16);
  const bA = parseInt(cleanA.slice(4, 6), 16);
  const rB = parseInt(cleanB.slice(0, 2), 16);
  const gB = parseInt(cleanB.slice(2, 4), 16);
  const bB = parseInt(cleanB.slice(4, 6), 16);
  const toHex = (n: number) => n.toString(16).padStart(2, '0');
  return `#${toHex(lerpChannel(rA, rB, t))}${toHex(lerpChannel(gA, gB, t))}${toHex(lerpChannel(bA, bB, t))}`;
}

/** Multi-stop gradient color interpolation across sorted stops `[t, hex]`. */
function sampleGradient(stops: ReadonlyArray<readonly [number, string]>, t: number): string {
  const clamped = clamp01(t);
  if (clamped <= stops[0][0]) return stops[0][1];
  for (let i = 1; i < stops.length; i++) {
    const [t1, c1] = stops[i];
    if (clamped <= t1) {
      const [t0, c0] = stops[i - 1];
      const localT = t1 === t0 ? 0 : (clamped - t0) / (t1 - t0);
      return interpolateHexColor(c0, c1, localT);
    }
  }
  return stops[stops.length - 1][1];
}

const FLUID_PRESSURE_STOPS: ReadonlyArray<readonly [number, string]> = [
  [0.0, '#38BDF8'], // Low pressurized pilot / bleed
  [0.38, '#0284C7'], // Nominal hydraulic/pneumatic supply
  [0.78, '#1D4ED8'], // High working load pressure
  [1.0, '#7C3AED'], // Peak / relief threshold pressure
];

const ELECTRICAL_CURRENT_STOPS: ReadonlyArray<readonly [number, string]> = [
  [0.0, '#EAB308'], // Voltage present / micro-current standby
  [0.35, '#F59E0B'], // Normal coil/lamp load current
  [0.72, '#EA580C'], // Heavy inductive load current
  [1.0, '#DC2626'], // High-current / near-fault surge
];

function formatCompactCurrentLabel(currentA: number): string {
  if (currentA <= 0.005) return '0 mA';
  if (currentA < 0.1) return `${Math.round(currentA * 1000)} mA`;
  return `${currentA.toFixed(2)} A`;
}

/**
 * Derives dynamic color, stroke thickness, pulse cycle speed, electron packet tracers,
 * and flow dash velocity from live fluid pressure/flow or electrical current/voltage telemetry.
 */
export function computeConnectionVisualProfile(
  connState: ConnectionSimState | undefined,
  options: { selected?: boolean; simMode?: SimMode; faultMessage?: string; customColor?: string } = {}
): ConnectionVisualProfile {
  const selected = Boolean(options.selected);
  const simMode = options.simMode ?? 'hydraulic';
  const activeFault = connState?.fault || options.faultMessage;
  const customColor = options.customColor ? normalizeHexColor(options.customColor) : null;

  const withCustomColor = (profile: ConnectionVisualProfile): ConnectionVisualProfile => {
    if (!customColor) return profile;
    return {
      ...profile,
      baseStroke: customColor,
      pulseStroke: interpolateHexColor(customColor, '#ffffff', 0.65),
      haloStroke: selected ? '#0284C7' : customColor,
      haloOpacity: selected ? Math.max(0.24, profile.haloOpacity) : profile.haloOpacity,
    };
  };

  if (activeFault) {
    const isMedium =
      connState?.faultType === 'medium_mismatch' ||
      activeFault.toLowerCase().includes('medium mismatch');
    return {
      category: 'fault',
      stateKey: 'fault',
      intensity: 1,
      flowRatio: 0,
      baseStroke: '#EF4444',
      pulseStroke: '#FECACA',
      electronPacketColor: '#FEE2E2',
      electronPacketDashArray: '2 22',
      haloStroke: '#DC2626',
      haloOpacity: selected ? 0.45 : 0.34,
      strokeWidth: selected ? 3.4 : 2.8,
      shouldAnimateFlow: false,
      shouldPulseAura: true,
      flowDurationSec: 0.8,
      pulseDurationSec: 0.9,
      dashArray: '7 5',
      telemetryText: isMedium ? 'FAULT: FLUID MISMATCH' : 'FAULT: PIPE/WIRE MISMATCH',
      currentBadgeText: 'FAULT',
    };
  }

  if (!connState) {
    return withCustomColor({
      category: 'idle',
      stateKey: 'idle',
      intensity: 0,
      flowRatio: 0,
      baseStroke: selected ? '#0284C7' : '#334155',
      pulseStroke: '#7DD3FC',
      electronPacketColor: '#FFFFFF',
      electronPacketDashArray: '2 22',
      haloStroke: '#0284C7',
      haloOpacity: selected ? 0.2 : 0,
      strokeWidth: selected ? 2.8 : 1.9,
      shouldAnimateFlow: false,
      shouldPulseAura: false,
      flowDurationSec: 1.0,
      pulseDurationSec: 2.0,
      dashArray: '8 5',
      telemetryText: null,
      currentBadgeText: null,
    });
  }

  // 1. Fluid Domain (Hydraulic / Pneumatic lines)
  if (connState.domain === 'fluid') {
    const pressureBar = Math.max(0, connState.pressureBar ?? 0);
    const flowLpm = Math.max(0, connState.flowLpm ?? 0);
    const refMaxPressure = simMode === 'pneumatic' ? 8 : 160;
    const refMaxFlow = simMode === 'pneumatic' ? 250 : 40;
    const pressureNorm = clamp01(pressureBar / refMaxPressure);
    const overpressure = pressureBar > refMaxPressure * 1.15;
    const flowRatio = clamp01(flowLpm / refMaxFlow);
    const isPressurized = connState.energized || pressureBar > 0.5;
    const isDrainFlow = !isPressurized && connState.flowing;

    if (isPressurized) {
      const baseStroke = selected
        ? '#0369A1'
        : overpressure
          ? '#DC2626'
          : sampleGradient(FLUID_PRESSURE_STOPS, pressureNorm);
      const pulseStroke = overpressure
        ? '#FED7AA'
        : interpolateHexColor('#BAE6FD', '#67E8F9', pressureNorm);
      const haloStroke = overpressure ? '#EF4444' : baseStroke;
      const intensity = Math.max(0.2, pressureNorm);
      const flowDurationSec = Number((1.15 - flowRatio * 0.85).toFixed(2)); // 1.15s -> 0.30s
      const pulseDurationSec = Number((2.0 - intensity * 1.15).toFixed(2)); // 2.0s -> 0.85s

      return withCustomColor({
        category: 'fluid_pressurized',
        stateKey: overpressure
          ? 'fluid_overpressure'
          : pressureNorm >= 0.72
            ? 'fluid_high'
            : 'fluid_pressurized',
        intensity,
        flowRatio,
        baseStroke,
        pulseStroke,
        electronPacketColor: '#F0F9FF',
        electronPacketDashArray: '2.5 21.5',
        haloStroke,
        haloOpacity: Number((0.16 + intensity * 0.24).toFixed(2)),
        strokeWidth: Number(((selected ? 3.1 : 2.5) + intensity * 0.85).toFixed(2)),
        shouldAnimateFlow: Boolean(connState.flowing),
        shouldPulseAura: true,
        flowDurationSec,
        pulseDurationSec,
        dashArray: '10 6',
        telemetryText: `${pressureBar.toFixed(1)} bar · ${flowLpm.toFixed(1)} L/min`,
        currentBadgeText: connState.flowing ? `${flowLpm.toFixed(1)} L/m` : `${pressureBar.toFixed(0)} bar`,
      });
    }

    if (isDrainFlow) {
      const flowDurationSec = Number((1.2 - flowRatio * 0.85).toFixed(2));
      return withCustomColor({
        category: 'fluid_drain_flow',
        stateKey: 'fluid_drain_flow',
        intensity: Math.max(0.18, flowRatio * 0.6),
        flowRatio,
        baseStroke: selected ? '#0284C7' : '#0D9488',
        pulseStroke: '#99F6E4',
        electronPacketColor: '#CCFBF1',
        electronPacketDashArray: '2.2 21.8',
        haloStroke: '#14B8A6',
        haloOpacity: Number((0.12 + flowRatio * 0.16).toFixed(2)),
        strokeWidth: selected ? 2.8 : 2.35,
        shouldAnimateFlow: true,
        shouldPulseAura: false,
        flowDurationSec,
        pulseDurationSec: 1.7,
        dashArray: '8 6',
        telemetryText: `${pressureBar.toFixed(1)} bar · ${flowLpm.toFixed(1)} L/min`,
        currentBadgeText: `${flowLpm.toFixed(1)} L/m`,
      });
    }

    return withCustomColor({
      category: 'idle',
      stateKey: 'idle',
      intensity: 0,
      flowRatio: 0,
      baseStroke: selected ? '#0284C7' : '#334155',
      pulseStroke: '#7DD3FC',
      electronPacketColor: '#E0F2FE',
      electronPacketDashArray: '2 22',
      haloStroke: '#0284C7',
      haloOpacity: selected ? 0.18 : 0,
      strokeWidth: selected ? 2.8 : 1.9,
      shouldAnimateFlow: false,
      shouldPulseAura: false,
      flowDurationSec: 1.0,
      pulseDurationSec: 2.0,
      dashArray: '10 6',
      telemetryText: `${pressureBar.toFixed(1)} bar · 0.0 L/min`,
      currentBadgeText: null,
    });
  }

  // 2. Digital Logic Domain (PLC inputs / logic gates)
  if (connState.domain === 'digital') {
    if (connState.energized) {
      return withCustomColor({
        category: 'digital_high',
        stateKey: 'digital_high',
        intensity: 0.72,
        flowRatio: 0.55,
        baseStroke: selected ? '#047857' : '#059669',
        pulseStroke: '#A7F3D0',
        electronPacketColor: '#ECFDF5',
        electronPacketDashArray: '2.4 21.6',
        haloStroke: '#10B981',
        haloOpacity: 0.26,
        strokeWidth: selected ? 2.9 : 2.5,
        shouldAnimateFlow: true,
        shouldPulseAura: true,
        flowDurationSec: 0.72,
        pulseDurationSec: 1.25,
        dashArray: '5 6',
        telemetryText: 'LOGIC HIGH (24V)',
        currentBadgeText: 'HIGH',
      });
    }

    return withCustomColor({
      category: 'idle',
      stateKey: 'idle',
      intensity: 0,
      flowRatio: 0,
      baseStroke: selected ? '#0284C7' : '#334155',
      pulseStroke: '#A7F3D0',
      electronPacketColor: '#ECFDF5',
      electronPacketDashArray: '2 22',
      haloStroke: '#10B981',
      haloOpacity: selected ? 0.18 : 0,
      strokeWidth: selected ? 2.8 : 1.9,
      shouldAnimateFlow: false,
      shouldPulseAura: false,
      flowDurationSec: 1.0,
      pulseDurationSec: 2.0,
      dashArray: '5 6',
      telemetryText: 'LOGIC LOW (0V)',
      currentBadgeText: null,
    });
  }

  // 3. Electrical Power & Control Domain (24V DC rails, coils, relays, switches)
  const currentA = Math.max(0, connState.currentA ?? 0);
  const currentNorm = clamp01(currentA / 2.5);
  const hasCurrent = currentA > 0.005;
  const isSurge = currentA >= 3.5;

  if (connState.energized || hasCurrent) {
    const baseStroke = selected
      ? '#B45309'
      : isSurge
        ? '#DC2626'
        : sampleGradient(ELECTRICAL_CURRENT_STOPS, currentNorm);
    const pulseStroke = isSurge
      ? '#FECACA'
      : interpolateHexColor('#FEF08A', '#FDBA74', currentNorm);
    const intensity = isSurge ? 1 : Math.max(hasCurrent ? 0.28 : 0.16, currentNorm);
    const flowRatio = isSurge ? 1 : clamp01(currentA / 2.0);
    const flowDurationSec = Number((1.15 - flowRatio * 0.87).toFixed(2)); // 1.15s -> 0.28s
    const pulseDurationSec = Number((2.1 - intensity * 1.35).toFixed(2)); // 2.1s -> 0.75s

    return withCustomColor({
      category: isSurge
        ? 'electrical_surge'
        : currentNorm >= 0.55
          ? 'electrical_heavy'
          : 'electrical_live',
      stateKey: isSurge
        ? 'electrical_surge'
        : hasCurrent
          ? currentNorm >= 0.55
            ? 'electrical_heavy'
            : 'electrical_flowing'
          : 'electrical_energized',
      intensity,
      flowRatio,
      baseStroke,
      pulseStroke,
      electronPacketColor: isSurge ? '#FFF1F2' : '#FFFFFF',
      electronPacketDashArray: isSurge ? '3 13' : '2.4 21.6',
      haloStroke: baseStroke,
      haloOpacity: Number((0.15 + intensity * 0.28).toFixed(2)),
      strokeWidth: Number(((selected ? 3.0 : 2.4) + intensity * 0.9).toFixed(2)),
      shouldAnimateFlow: Boolean(connState.flowing || hasCurrent),
      shouldPulseAura: true,
      flowDurationSec,
      pulseDurationSec,
      dashArray: isSurge ? '10 5' : '6 7',
      telemetryText: `${connState.energized ? '24V' : '0V'} · ${currentA.toFixed(2)} A`,
      currentBadgeText: hasCurrent ? formatCompactCurrentLabel(currentA) : null,
    });
  }

  return withCustomColor({
    category: 'idle',
    stateKey: 'idle',
    intensity: 0,
    flowRatio: 0,
    baseStroke: selected ? '#0284C7' : '#334155',
    pulseStroke: '#FEF08A',
    electronPacketColor: '#FFFFFF',
    electronPacketDashArray: '2 22',
    haloStroke: '#D97706',
    haloOpacity: selected ? 0.18 : 0,
    strokeWidth: selected ? 2.8 : 1.9,
    shouldAnimateFlow: false,
    shouldPulseAura: false,
    flowDurationSec: 1.0,
    pulseDurationSec: 2.0,
    dashArray: '6 7',
    telemetryText: '0V · 0.00 A',
    currentBadgeText: null,
  });
}

/** Returns the geometric midpoint along a multi-segment polyline. */
export function getPolylineMidpoint(points: ReadonlyArray<{ x: number; y: number }>): { x: number; y: number } | null {
  if (points.length === 0) return null;
  if (points.length === 1) return { x: points[0].x, y: points[0].y };

  let totalLen = 0;
  const segLens: number[] = [];
  for (let i = 1; i < points.length; i++) {
    const len = Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
    segLens.push(len);
    totalLen += len;
  }

  if (totalLen <= 1e-6) {
    return { x: points[0].x, y: points[0].y };
  }

  const target = totalLen / 2;
  let acc = 0;
  for (let i = 0; i < segLens.length; i++) {
    const segLen = segLens[i];
    if (acc + segLen >= target && segLen > 0) {
      const ratio = (target - acc) / segLen;
      return {
        x: points[i].x + (points[i + 1].x - points[i].x) * ratio,
        y: points[i].y + (points[i + 1].y - points[i].y) * ratio,
      };
    }
    acc += segLen;
  }

  const last = points[points.length - 1];
  return { x: last.x, y: last.y };
}

/**
 * Computes evenly spaced directional flow chevron markers along a wire polyline
 * so long or multi-segment wires clearly show current/fluid flow direction.
 */
export function computePolylineFlowMarkers(
  points: ReadonlyArray<{ x: number; y: number }>,
  maxMarkers = 4
): WireFlowMarker[] {
  if (points.length < 2) return [];

  let totalLen = 0;
  const segs: Array<{
    ax: number;
    ay: number;
    bx: number;
    by: number;
    len: number;
    angle: number;
  }> = [];

  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    if (len > 1e-3) {
      segs.push({
        ax: a.x,
        ay: a.y,
        bx: b.x,
        by: b.y,
        len,
        angle: (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI,
      });
      totalLen += len;
    }
  }

  if (totalLen < 24 || segs.length === 0) return [];

  const markerCount = Math.max(1, Math.min(maxMarkers, Math.floor(totalLen / 110) + 1));
  const markers: WireFlowMarker[] = [];

  for (let m = 1; m <= markerCount; m++) {
    const targetDist = (m / (markerCount + 1)) * totalLen;
    let acc = 0;
    for (const seg of segs) {
      if (acc + seg.len >= targetDist) {
        const localRatio = (targetDist - acc) / seg.len;
        markers.push({
          x: Number((seg.ax + (seg.bx - seg.ax) * localRatio).toFixed(1)),
          y: Number((seg.ay + (seg.by - seg.ay) * localRatio).toFixed(1)),
          angle: Number(seg.angle.toFixed(1)),
        });
        break;
      }
      acc += seg.len;
    }
  }

  return markers;
}

const SIGNAL_TRACE_BOUNDARY_TYPES = new Set<string>([
  'dc_supply',
  'ac_source',
  'three_phase_source',
  'battery',
  'current_source',
  'ground',
  'neutral',
  'tank',
  'air_supply',
  'gear_pump',
  'variable_pump',
  'compressor',
  'hydraulic_power_unit',
]);

const FLUID_VALVE_TYPES = new Set<string>([
  'valve_2_2',
  'valve_3_2',
  'valve_4_2',
  'valve_4_3',
  'valve_5_2',
  'valve_5_3',
  'proportional_valve',
]);

const FLUID_WORKING_PORTS = new Set<string>(['P', 'A', 'B', 'T', 'R', 'R1', 'R2']);

function pointToSegmentDistSq(pt: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq <= 1e-6) {
    return (pt.x - a.x) * (pt.x - a.x) + (pt.y - a.y) * (pt.y - a.y);
  }
  const t = clamp01(((pt.x - a.x) * dx + (pt.y - a.y) * dy) / lenSq);
  const projX = a.x + t * dx;
  const projY = a.y + t * dy;
  return (pt.x - projX) * (pt.x - projX) + (pt.y - projY) * (pt.y - projY);
}

function pointTouchesPolyline(pt: Point, points: ReadonlyArray<Point>, tolPx = 2.0): boolean {
  if (points.length === 0) return false;
  const tolSq = tolPx * tolPx;
  if (points.length === 1) {
    const dx = pt.x - points[0].x;
    const dy = pt.y - points[0].y;
    return dx * dx + dy * dy <= tolSq;
  }
  for (let i = 1; i < points.length; i++) {
    if (pointToSegmentDistSq(pt, points[i - 1], points[i]) <= tolSq) {
      return true;
    }
  }
  return false;
}

/**
 * Checks whether two connections directly join via a shared component port or a T-junction wire-tap.
 */
function areConnectionsDirectlyJoined(a: CircuitConnection, b: CircuitConnection): boolean {
  if (a.id === b.id) return true;
  if (
    (a.from_component === b.from_component && a.from_port === b.from_port) ||
    (a.from_component === b.to_component && a.from_port === b.to_port) ||
    (a.to_component === b.from_component && a.to_port === b.from_port) ||
    (a.to_component === b.to_component && a.to_port === b.to_port)
  ) {
    return true;
  }

  const aEnds: Point[] = [];
  if (a.points.length > 0) {
    aEnds.push(a.points[0], a.points[a.points.length - 1]);
  }
  if (a.from_junction) aEnds.push(a.from_junction);
  if (a.to_junction) aEnds.push(a.to_junction);

  for (const pt of aEnds) {
    if (pointTouchesPolyline(pt, b.points)) return true;
  }

  const bEnds: Point[] = [];
  if (b.points.length > 0) {
    bEnds.push(b.points[0], b.points[b.points.length - 1]);
  }
  if (b.from_junction) bEnds.push(b.from_junction);
  if (b.to_junction) bEnds.push(b.to_junction);

  for (const pt of bEnds) {
    if (pointTouchesPolyline(pt, a.points)) return true;
  }

  return false;
}

/**
 * Resolves internal signal continuation ports on a component when tracing from `entryPort`.
 * Stops at boundary supplies/grounds/tanks so the trace highlights the full signal branch
 * without bleeding into unrelated parallel branches across common rails.
 */
function getInternalContinuationPorts(
  comp: CircuitComponent,
  entryPort: string,
  connectedPortsOnComp: ReadonlySet<string>
): string[] {
  if (SIGNAL_TRACE_BOUNDARY_TYPES.has(comp.type)) {
    return [];
  }

  if (FLUID_VALVE_TYPES.has(comp.type)) {
    if (!FLUID_WORKING_PORTS.has(entryPort)) return [];
    return Array.from(connectedPortsOnComp).filter(
      (p) => p !== entryPort && FLUID_WORKING_PORTS.has(p)
    );
  }

  if (
    comp.type === 'relay' ||
    comp.type === 'contactor' ||
    comp.type === 'time_delay_relay' ||
    comp.type === 'off_delay_relay'
  ) {
    const coilPorts = new Set(['A1', 'A2', '+', '-']);
    if (coilPorts.has(entryPort)) {
      return Array.from(connectedPortsOnComp).filter((p) => p !== entryPort && coilPorts.has(p));
    }
    return Array.from(connectedPortsOnComp).filter((p) => p !== entryPort && !coilPorts.has(p));
  }

  if (comp.type === 'ssr_module' || comp.type === 'optocoupler') {
    const ctrlPorts = new Set(['IN+', 'IN-', 'A', 'K']);
    if (ctrlPorts.has(entryPort)) {
      return Array.from(connectedPortsOnComp).filter((p) => p !== entryPort && ctrlPorts.has(p));
    }
    return Array.from(connectedPortsOnComp).filter((p) => p !== entryPort && !ctrlPorts.has(p));
  }

  if (
    comp.type === 'pressure_switch' ||
    comp.type === 'float_switch' ||
    comp.type === 'flow_switch'
  ) {
    if (entryPort === 'P') return [];
    return Array.from(connectedPortsOnComp).filter((p) => p !== entryPort && p !== 'P');
  }

  if (
    comp.type === 'wattmeter' ||
    comp.type === 'buck_converter' ||
    comp.type === 'boost_converter'
  ) {
    if (entryPort === 'GND' || entryPort === '-') return [];
    return Array.from(connectedPortsOnComp).filter(
      (p) => p !== entryPort && p !== 'GND' && p !== '-'
    );
  }

  // Default for 2-terminal series elements, passives, switches, meters, transformers, actuators, transistors
  return Array.from(connectedPortsOnComp).filter((p) => p !== entryPort);
}

/**
 * Computes the full continuous signal path starting from one or more clicked/selected wires.
 * Traverses across T-junction wire-taps, shared ports, and series/pass-through components
 * while stopping cleanly at power/fluid supply and ground/tank boundary terminals.
 */
export function computeContinuousSignalTrace(
  seedIds: ReadonlyArray<string>,
  connections: ReadonlyArray<CircuitConnection>,
  components: ReadonlyArray<CircuitComponent>
): ContinuousSignalTraceResult {
  const validSeeds = seedIds.filter((id) => connections.some((c) => c.id === id));
  const seedConnIds = new Set<string>(validSeeds);
  const tracedConnIds = new Set<string>(validSeeds);
  const directNetConnIds = new Set<string>(validSeeds);
  const tracedPortKeys = new Set<string>();
  const tracedCompIds = new Set<string>();

  if (validSeeds.length === 0) {
    return {
      active: false,
      seedConnIds,
      tracedConnIds,
      directNetConnIds,
      tracedPortKeys,
      tracedCompIds,
      traceColor: SIGNAL_TRACE_PATH_COLOR,
      tracePulseColor: SIGNAL_TRACE_PULSE_COLOR,
      traceHaloColor: SIGNAL_TRACE_HALO_COLOR,
    };
  }

  const compMap = new Map<string, CircuitComponent>();
  for (const comp of components) {
    compMap.set(comp.id, comp);
  }

  const connsByPortKey = new Map<string, CircuitConnection[]>();
  const connectedPortsByComp = new Map<string, Set<string>>();

  const registerEndpoint = (compId: string, portLabel: string, conn: CircuitConnection) => {
    const key = `${compId}::${portLabel}`;
    const list = connsByPortKey.get(key);
    if (list) list.push(conn);
    else connsByPortKey.set(key, [conn]);

    const portSet = connectedPortsByComp.get(compId);
    if (portSet) portSet.add(portLabel);
    else connectedPortsByComp.set(compId, new Set([portLabel]));
  };

  for (const conn of connections) {
    registerEndpoint(conn.from_component, conn.from_port, conn);
    registerEndpoint(conn.to_component, conn.to_port, conn);
  }

  // 1. Expand direct net (T-junction wire taps and non-boundary shared ports)
  const netQueue: CircuitConnection[] = connections.filter((c) => seedConnIds.has(c.id));
  while (netQueue.length > 0) {
    const curr = netQueue.shift()!;
    for (const candidate of connections) {
      if (directNetConnIds.has(candidate.id)) continue;
      // Check geometric T-junction tap or shared non-boundary port
      const sharesFrom =
        (curr.from_component === candidate.from_component &&
          curr.from_port === candidate.from_port) ||
        (curr.from_component === candidate.to_component && curr.from_port === candidate.to_port);
      const sharesTo =
        (curr.to_component === candidate.from_component && curr.to_port === candidate.from_port) ||
        (curr.to_component === candidate.to_component && curr.to_port === candidate.to_port);

      const fromComp = compMap.get(curr.from_component);
      const toComp = compMap.get(curr.to_component);
      const nonBoundaryFromShare =
        sharesFrom && (!fromComp || !SIGNAL_TRACE_BOUNDARY_TYPES.has(fromComp.type));
      const nonBoundaryToShare =
        sharesTo && (!toComp || !SIGNAL_TRACE_BOUNDARY_TYPES.has(toComp.type));

      const geometricTap =
        !sharesFrom && !sharesTo && areConnectionsDirectlyJoined(curr, candidate);

      if (nonBoundaryFromShare || nonBoundaryToShare || geometricTap) {
        directNetConnIds.add(candidate.id);
        tracedConnIds.add(candidate.id);
        netQueue.push(candidate);
      }
    }
  }

  // 2. Traverse continuous signal path across series / conducting components
  const pathQueue: CircuitConnection[] = connections.filter((c) => tracedConnIds.has(c.id));
  const visitedPorts = new Set<string>();

  while (pathQueue.length > 0) {
    const curr = pathQueue.shift()!;
    const endpoints: Array<{ compId: string; port: string }> = [
      { compId: curr.from_component, port: curr.from_port },
      { compId: curr.to_component, port: curr.to_port },
    ];

    // Also include any T-junction tapped connections along this connection
    for (const other of connections) {
      if (!tracedConnIds.has(other.id)) {
        const sharesFrom =
          (curr.from_component === other.from_component && curr.from_port === other.from_port) ||
          (curr.from_component === other.to_component && curr.from_port === other.to_port);
        const sharesTo =
          (curr.to_component === other.from_component && curr.to_port === other.from_port) ||
          (curr.to_component === other.to_component && curr.to_port === other.to_port);
        if (!sharesFrom && !sharesTo && areConnectionsDirectlyJoined(curr, other)) {
          tracedConnIds.add(other.id);
          pathQueue.push(other);
        }
      }
    }

    for (const ep of endpoints) {
      const portKey = `${ep.compId}::${ep.port}`;
      tracedPortKeys.add(portKey);
      tracedCompIds.add(ep.compId);

      if (visitedPorts.has(portKey)) continue;
      visitedPorts.add(portKey);

      const comp = compMap.get(ep.compId);
      const isBoundary = Boolean(comp && SIGNAL_TRACE_BOUNDARY_TYPES.has(comp.type));

      // If this port is not a shared boundary supply/ground rail, include any other wires on this same port
      if (!isBoundary) {
        const samePortConns = connsByPortKey.get(portKey) ?? [];
        for (const nextConn of samePortConns) {
          if (!tracedConnIds.has(nextConn.id)) {
            tracedConnIds.add(nextConn.id);
            pathQueue.push(nextConn);
          }
        }
      }

      // Step through the component to its internal continuation ports
      if (comp && !isBoundary) {
        const compPorts = connectedPortsByComp.get(comp.id);
        if (compPorts) {
          const exitPorts = getInternalContinuationPorts(comp, ep.port, compPorts);
          for (const exitPort of exitPorts) {
            const exitKey = `${comp.id}::${exitPort}`;
            tracedPortKeys.add(exitKey);
            const exitConns = connsByPortKey.get(exitKey) ?? [];
            for (const nextConn of exitConns) {
              if (!tracedConnIds.has(nextConn.id)) {
                tracedConnIds.add(nextConn.id);
                pathQueue.push(nextConn);
              }
            }
          }
        }
      }
    }
  }

  return {
    active: true,
    seedConnIds,
    tracedConnIds,
    directNetConnIds,
    tracedPortKeys,
    tracedCompIds,
    traceColor: SIGNAL_TRACE_PATH_COLOR,
    tracePulseColor: SIGNAL_TRACE_PULSE_COLOR,
    traceHaloColor: SIGNAL_TRACE_HALO_COLOR,
  };
}

/**
 * Computes real-time signal flow indicator node state for every connected component port on the canvas.
 */
export function computeConnectedPortSignalNodes(
  components: ReadonlyArray<CircuitComponent>,
  connections: ReadonlyArray<CircuitConnection>,
  simSnapshot: SimulationSnapshot | null | undefined,
  traceResult?: ContinuousSignalTraceResult | null,
  simMode: SimMode = 'hydraulic'
): Record<string, PortSignalNodeState> {
  const result: Record<string, PortSignalNodeState> = {};
  const compMap = new Map<string, CircuitComponent>();
  for (const c of components) {
    compMap.set(c.id, c);
  }

  const portBuckets = new Map<
    string,
    {
      compId: string;
      portLabel: string;
      conns: CircuitConnection[];
      hasOutgoing: boolean;
      hasIncoming: boolean;
    }
  >();

  const addEndpoint = (
    compId: string,
    portLabel: string,
    conn: CircuitConnection,
    isOutgoing: boolean
  ) => {
    const key = `${compId}::${portLabel}`;
    let bucket = portBuckets.get(key);
    if (!bucket) {
      bucket = {
        compId,
        portLabel,
        conns: [],
        hasOutgoing: false,
        hasIncoming: false,
      };
      portBuckets.set(key, bucket);
    }
    bucket.conns.push(conn);
    if (isOutgoing) bucket.hasOutgoing = true;
    else bucket.hasIncoming = true;
  };

  for (const conn of connections) {
    addEndpoint(conn.from_component, conn.from_port, conn, true);
    addEndpoint(conn.to_component, conn.to_port, conn, false);
  }

  for (const [portKey, bucket] of portBuckets.entries()) {
    const { compId, portLabel, conns, hasOutgoing, hasIncoming } = bucket;
    const compState = simSnapshot?.componentStates[compId];
    const portPressureBar = compState?.portPressures?.[portLabel] ?? 0;

    let domain: 'fluid' | 'electrical' | 'digital' =
      simMode === 'electrical' ? 'electrical' : 'fluid';
    let flowing = false;
    let energized = portPressureBar > 0.5;
    let maxPressureBar = portPressureBar;
    let maxFlowLpm = 0;
    let maxCurrentA = 0;
    let maxVoltage = compState?.voltage ?? 0;

    for (const c of conns) {
      const cs = simSnapshot?.connectionStates[c.id];
      if (!cs) continue;
      if (cs.domain) {
        domain = cs.domain;
      }
      const pBar = Math.max(0, cs.pressureBar ?? 0);
      const qLpm = Math.max(0, cs.flowLpm ?? 0);
      const iAmp = Math.max(0, cs.currentA ?? 0);
      if (pBar > maxPressureBar) maxPressureBar = pBar;
      if (qLpm > maxFlowLpm) maxFlowLpm = qLpm;
      if (iAmp > maxCurrentA) maxCurrentA = iAmp;

      if (cs.flowing || iAmp > 0.005 || qLpm > 0.05) {
        flowing = true;
      }
      if (cs.energized || pBar > 0.5 || iAmp > 0.005) {
        energized = true;
      }
    }

    const traced = Boolean(traceResult?.tracedPortKeys.has(portKey));
    const flowRole: 'source' | 'sink' | 'junction' =
      hasOutgoing && hasIncoming ? 'junction' : hasOutgoing ? 'source' : 'sink';

    let intensity = 0;
    let signalLabel = portLabel;
    if (domain === 'fluid') {
      const refP = simMode === 'pneumatic' ? 8 : 160;
      const refQ = simMode === 'pneumatic' ? 250 : 40;
      intensity = clamp01(Math.max(maxPressureBar / refP, maxFlowLpm / refQ));
      signalLabel =
        flowing || energized
          ? `${maxPressureBar.toFixed(0)}bar · ${maxFlowLpm.toFixed(1)}L/m`
          : '0 bar';
    } else if (domain === 'digital') {
      intensity = energized ? 0.85 : 0;
      signalLabel = energized ? 'LOGIC HIGH' : 'LOGIC LOW';
    } else {
      intensity = clamp01(Math.max(maxCurrentA / 2.5, energized ? 0.35 : 0));
      const vText = energized ? `${Math.round(maxVoltage || 24)}V` : '0V';
      signalLabel =
        maxCurrentA > 0.005 ? `${vText} · ${formatCompactCurrentLabel(maxCurrentA)}` : vText;
    }

    const flowDurationSec = Number((1.1 - intensity * 0.72).toFixed(2));

    let nodeFill = '#475569';
    let ringStroke = '#94A3B8';
    let coreColor = '#F8FAFC';

    if (traced) {
      nodeFill = SIGNAL_TRACE_PATH_COLOR;
      ringStroke = SIGNAL_TRACE_HALO_COLOR;
      coreColor = '#FDF4FF';
    } else if (domain === 'fluid') {
      if (flowing || energized) {
        nodeFill = '#0284C7';
        ringStroke = '#38BDF8';
        coreColor = '#E0F2FE';
      }
    } else if (domain === 'digital') {
      if (energized) {
        nodeFill = '#059669';
        ringStroke = '#34D399';
        coreColor = '#ECFDF5';
      }
    } else if (flowing || energized) {
      nodeFill = '#D97706';
      ringStroke = '#FBBF24';
      coreColor = '#FEF08A';
    }

    result[portKey] = {
      compId,
      portLabel,
      portKey,
      connectedConnIds: conns.map((c) => c.id),
      domain,
      flowRole,
      flowing,
      energized,
      traced,
      intensity,
      flowDurationSec,
      nodeFill,
      ringStroke,
      coreColor,
      signalLabel,
    };
  }

  return result;
}

