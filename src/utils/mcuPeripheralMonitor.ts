import { CircuitComponent, ComponentSimState } from '../types/circuit';
import {
  MCU_BOARD_SPECS,
  McuBoardSpec,
  McuBoardType,
  McuRuntimeMemory,
} from '../engine/mcuEngine';
import { BOARD_PROFILES } from '../engine/mcuFirmwareCompiler';
import type { McuCyclePhase } from '../engine/mcuCycleSimulator';

export interface McuTimerTelemetry {
  id: string;
  label: string;
  kind: 'wait' | 'blink' | 'ton' | 'sys';
  elapsedMs: number;
  presetMs: number;
  remainingMs: number;
  progressPct: number;
  active: boolean;
  done: boolean;
}

export interface McuPwmChannelTelemetry {
  pin: string;
  avgVoltage: number;
  logicVoltage: number;
  dutyPct: number;
  isPwm: boolean;
  digitalHigh: boolean;
  active: boolean;
  isLedPin: boolean;
}

export interface McuAdcChannelTelemetry {
  pin: string;
  voltage: number;
  logicVoltage: number;
  thresholdV: number;
  rawCount: number;
  adcMax: number;
  adcBits: 10 | 12;
  normalizedPct: number;
  digitalHigh: boolean;
}

export interface McuPeripheralSample {
  sampleIdx: number;
  timestampS: number;
  powered: boolean;
  phase: McuCyclePhase;
  cycleCount: number;
  instructionCount: number;
  lastStepCycles: number;
  cyclesPerSec: number;
  waitRemainingMs: number;
  blinkAccS: number;
  timers: McuTimerTelemetry[];
  pwmChannels: McuPwmChannelTelemetry[];
  adcChannels: McuAdcChannelTelemetry[];
}

export interface WaveformPoint {
  x: number;
  v: number;
}

export const PERIPHERAL_CHANNEL_COLORS = [
  '#22d3ee', // cyan-400
  '#f59e0b', // amber-500
  '#34d399', // emerald-400
  '#a78bfa', // violet-400
  '#fb7185', // rose-400
] as const;

export function getBoardAdcResolution(boardType: McuBoardType): {
  adcMax: number;
  adcBits: 10 | 12;
} {
  const profile = BOARD_PROFILES[boardType];
  const adcMax = profile?.adcMax ?? 1023;
  const adcBits: 10 | 12 = adcMax > 1023 ? 12 : 10;
  return { adcMax, adcBits };
}

export function extractMcuPeripheralSnapshot(params: {
  boardType: McuBoardType;
  component: CircuitComponent | null;
  simState?: ComponentSimState;
  sampleIdx: number;
  timestampS?: number;
}): McuPeripheralSample {
  const { boardType, component, simState, sampleIdx } = params;
  const spec: McuBoardSpec = MCU_BOARD_SPECS[boardType];
  const { adcMax, adcBits } = getBoardAdcResolution(boardType);
  const mem = simState?.mcuMemory as Partial<McuRuntimeMemory> | undefined;

  const powered = Boolean(
    simState?.energized ?? (component?.properties.auto_power !== false)
  );
  const phase: McuCyclePhase =
    mem?.phase ?? (powered ? 'FETCH_EXEC' : 'UNPOWERED');
  const cycleCount = mem?.cycleCount ?? 0;
  const instructionCount = mem?.instructionCount ?? 0;
  const lastStepCycles = mem?.lastStepCycles ?? 0;
  const cyclesPerSec = mem?.cyclesPerSec ?? 0;
  const waitRemainingMs = Math.max(0, mem?.waitRemainingMs ?? 0);
  const waitUntilMs = Math.max(0, mem?.waitUntilMs ?? 0);
  const blinkAccS = Math.max(0, mem?.blinkAcc ?? 0);

  const timers: McuTimerTelemetry[] = [];

  // 1. Firmware / SysTick Timer (Cycle clock elapsed ms)
  const coreClockHz = spec.clockMhz * 1_000_000;
  const sysTickMs = coreClockHz > 0 ? (cycleCount / coreClockHz) * 1000 : 0;
  const delayPropS = Math.max(0.1, Number(component?.properties.delay_s ?? 1.5));
  const blinkHz = Math.max(0.1, Number(component?.properties.blink_hz ?? 1.0));
  const mode = String(component?.properties.mode ?? 'follow');

  if (mode === 'blink') {
    const periodMs = Math.round((1 / blinkHz) * 1000);
    const phaseMs = Math.round(((blinkAccS % (1 / blinkHz)) || 0) * 1000);
    const progressPct = periodMs > 0 ? Math.min(100, (phaseMs / periodMs) * 100) : 0;
    timers.push({
      id: 'TIM_OSC',
      label: `Oscillator (${blinkHz.toFixed(1)} Hz)`,
      kind: 'blink',
      elapsedMs: phaseMs,
      presetMs: periodMs,
      remainingMs: Math.max(0, periodMs - phaseMs),
      progressPct,
      active: powered && phase !== 'HALTED',
      done: progressPct >= 50,
    });
  }

  // Hardware delay() wait timer (C++ firmware)
  const delayEstPresetMs =
    waitRemainingMs > 0
      ? Math.max(waitRemainingMs, delayPropS * 1000, waitUntilMs > 0 ? Math.min(waitUntilMs, Math.max(100, waitRemainingMs)) : 100)
      : delayPropS * 1000;
  const delayElapsedMs = waitRemainingMs > 0 ? Math.max(0, delayEstPresetMs - waitRemainingMs) : 0;
  const delayProgressPct =
    waitRemainingMs > 0 && delayEstPresetMs > 0
      ? Math.max(4, Math.min(100, (delayElapsedMs / delayEstPresetMs) * 100))
      : 0;

  if (mode === 'firmware' || waitRemainingMs > 0) {
    timers.push({
      id: 'TIM0_WAIT',
      label: waitRemainingMs > 0 ? 'delay() Timer' : 'delay() Idle',
      kind: 'wait',
      elapsedMs: Math.round(delayElapsedMs),
      presetMs: Math.round(delayEstPresetMs),
      remainingMs: Math.round(waitRemainingMs),
      progressPct: waitRemainingMs > 0 ? delayProgressPct : 0,
      active: waitRemainingMs > 0,
      done: false,
    });
  }

  // Named TON timers from mcuMemory.timers
  if (mem?.timers) {
    for (const [tKey, rawVal] of Object.entries(mem.timers)) {
      const tVal = rawVal as { preset?: number; acc?: number; done?: boolean };
      const presetMs = Math.max(1, Math.round((tVal.preset || 1) * 1000));
      const elapsedMs = Math.min(presetMs, Math.max(0, Math.round((tVal.acc || 0) * 1000)));
      const remainingMs = Math.max(0, presetMs - elapsedMs);
      const progressPct = Math.min(100, Math.max(0, (elapsedMs / presetMs) * 100));
      timers.push({
        id: tKey,
        label: tKey === 'T0' ? 'On-Delay Timer T0' : tKey,
        kind: 'ton',
        elapsedMs,
        presetMs,
        remainingMs,
        progressPct,
        active: elapsedMs > 0 && !tVal.done,
        done: Boolean(tVal.done),
      });
    }
  }

  // Ensure a core SysTick / Cycle counter timer card is always available
  const tickWindowMs = 1000;
  const wrappedSysMs = Math.round((sysTickMs % tickWindowMs) * 10) / 10;
  timers.push({
    id: 'SYSTICK',
    label: `SysTick (${spec.clockMhz} MHz)`,
    kind: 'sys',
    elapsedMs: Math.round(sysTickMs * 100) / 100,
    presetMs: tickWindowMs,
    remainingMs: Math.max(0, Math.round(tickWindowMs - wrappedSysMs)),
    progressPct: (wrappedSysMs / tickWindowMs) * 100,
    active: powered && cyclesPerSec > 0,
    done: false,
  });

  // 2. PWM / GPIO Output Channels
  const pwmChannels: McuPwmChannelTelemetry[] = spec.outputPins.map((pin) => {
    const analogV =
      simState?.mcuAnalogOutputs?.[pin] ?? mem?.analogOutputs?.[pin];
    const digitalHigh = Boolean(
      simState?.plcOutputs?.[pin] ?? mem?.outputs?.[pin]
    );
    const isPwm = analogV !== undefined;
    const rawV = isPwm
      ? Math.max(0, Math.min(spec.logicVoltage, analogV))
      : digitalHigh
        ? spec.logicVoltage
        : 0;
    const avgVoltage = powered ? rawV : 0;
    const dutyPct =
      spec.logicVoltage > 0
        ? Math.max(0, Math.min(100, (avgVoltage / spec.logicVoltage) * 100))
        : 0;
    return {
      pin,
      avgVoltage,
      logicVoltage: spec.logicVoltage,
      dutyPct,
      isPwm,
      digitalHigh: powered && digitalHigh,
      active: powered && (digitalHigh || dutyPct > 0.5),
      isLedPin: pin === spec.ledPin,
    };
  });

  // 3. ADC / Input Pin Voltages
  const adcChannels: McuAdcChannelTelemetry[] = spec.inputPins.map((pin) => {
    const rawVolt = Math.max(0, simState?.portVoltages?.[pin] ?? 0);
    const clampedVolt = Math.min(spec.logicVoltage, rawVolt);
    const normalizedPct =
      spec.logicVoltage > 0
        ? Math.max(0, Math.min(100, (clampedVolt / spec.logicVoltage) * 100))
        : 0;
    const rawCount = Math.max(
      0,
      Math.min(adcMax, Math.round((clampedVolt / Math.max(0.1, spec.logicVoltage)) * adcMax))
    );
    const digitalHigh = Boolean(
      simState?.plcInputs?.[pin] ??
        mem?.inputs?.[pin] ??
        (powered && rawVolt >= spec.logicHighThresholdV)
    );
    return {
      pin,
      voltage: rawVolt,
      logicVoltage: spec.logicVoltage,
      thresholdV: spec.logicHighThresholdV,
      rawCount,
      adcMax,
      adcBits,
      normalizedPct,
      digitalHigh,
    };
  });

  return {
    sampleIdx,
    timestampS: params.timestampS ?? sampleIdx * 0.1,
    powered,
    phase,
    cycleCount,
    instructionCount,
    lastStepCycles,
    cyclesPerSec,
    waitRemainingMs,
    blinkAccS,
    timers,
    pwmChannels,
    adcChannels,
  };
}

/**
 * Generates crisp multi-cycle PWM square-wave coordinates for D3 line generators.
 * Domain of `x` is `[0, periods]`, range of `v` is `[0, logicVoltage]`.
 */
export function buildPwmSquareWavePoints(
  dutyPct: number,
  logicVoltage: number,
  periods = 3
): WaveformPoint[] {
  const clampedDuty = Math.max(0, Math.min(100, dutyPct));
  const vHigh = logicVoltage;
  const vLow = 0;

  if (clampedDuty <= 0.2) {
    return [
      { x: 0, v: vLow },
      { x: periods, v: vLow },
    ];
  }
  if (clampedDuty >= 99.8) {
    return [
      { x: 0, v: vHigh },
      { x: periods, v: vHigh },
    ];
  }

  const dFrac = clampedDuty / 100;
  const eps = 0.015;
  const pts: WaveformPoint[] = [];

  for (let p = 0; p < periods; p++) {
    const startX = p;
    const fallX = p + dFrac;
    const endX = p + 1;

    pts.push({ x: startX, v: vLow });
    pts.push({ x: Math.min(fallX, startX + eps), v: vHigh });
    pts.push({ x: Math.max(startX + eps, fallX), v: vHigh });
    pts.push({ x: Math.min(endX, fallX + eps), v: vLow });
    if (p === periods - 1) {
      pts.push({ x: endX, v: vLow });
    }
  }

  return pts;
}

export function appendPeripheralHistory(
  history: McuPeripheralSample[],
  next: McuPeripheralSample,
  maxLength = 72
): McuPeripheralSample[] {
  if (maxLength <= 0) return [];
  const merged = [...history, next];
  if (merged.length <= maxLength) return merged;
  return merged.slice(merged.length - maxLength);
}
