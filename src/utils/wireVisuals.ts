import { SimMode, SimulationSnapshot } from '../types/circuit';

export type ConnectionSimState = SimulationSnapshot['connectionStates'][string];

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
