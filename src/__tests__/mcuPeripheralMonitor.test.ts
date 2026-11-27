import { describe, expect, it } from 'vitest';
import {
  appendPeripheralHistory,
  buildPwmSquareWavePoints,
  extractMcuPeripheralSnapshot,
  getBoardAdcResolution,
} from '../utils/mcuPeripheralMonitor';
import { CircuitComponent, ComponentSimState } from '../types/circuit';
import type { McuRuntimeMemory } from '../engine/mcuEngine';

function makeMcuComponent(
  type: string,
  props: Record<string, number | string | boolean> = {}
): CircuitComponent {
  return {
    id: 'mcu_1',
    type,
    name: 'U1',
    x: 0,
    y: 0,
    width: 140,
    height: 120,
    rotation: 0,
    properties: {
      mode: 'firmware',
      auto_power: true,
      delay_s: 1.0,
      ...props,
    },
  };
}

function makeSimState(partial: Partial<ComponentSimState> = {}): ComponentSimState {
  return {
    energized: true,
    voltage: 5,
    currentA: 0.05,
    portPressures: {},
    portVoltages: {},
    ...partial,
  };
}

describe('MCU Peripheral Monitor D3 Telemetry Helpers', () => {
  it('resolves exact ADC bit-depth and max count per architecture', () => {
    expect(getBoardAdcResolution('mcu_arduino')).toEqual({ adcMax: 1023, adcBits: 10 });
    expect(getBoardAdcResolution('arduino_nano')).toEqual({ adcMax: 1023, adcBits: 10 });
    expect(getBoardAdcResolution('esp32_devkit')).toEqual({ adcMax: 4095, adcBits: 12 });
    expect(getBoardAdcResolution('stm32_nucleo')).toEqual({ adcMax: 4095, adcBits: 12 });
    expect(getBoardAdcResolution('rpi_pico')).toEqual({ adcMax: 4095, adcBits: 12 });
  });

  it('extracts Timer countdown, PWM duty cycles, and ADC input quantization accurately', () => {
    const comp = makeMcuComponent('esp32_devkit');
    const simState = makeSimState({
      portVoltages: {
        GPIO4: 1.65, // 50% of 3.3V -> ~2048
        GPIO5: 3.3,  // 100% -> 4095 HIGH
        GPIO13: 0.0,
      },
      plcInputs: {
        GPIO4: false, // below 1.8V V_IH
        GPIO5: true,
        GPIO13: false,
      },
      plcOutputs: {
        GPIO12: true,
        GPIO2: false,
      },
      mcuAnalogOutputs: {
        GPIO18: 1.65, // 50% PWM duty on 3.3V board
      },
      mcuMemory: ({
        inputs: { GPIO4: false, GPIO5: true },
        outputs: { GPIO12: true },
        timers: { T0: { acc: 0.75, preset: 1.5, done: false } },
        prevInputs: {},
        toggleStates: {},
        blinkAcc: 0.25,
        scanCount: 15,
        cycleCount: 240_000,
        instructionCount: 4200,
        lastStepCycles: 3200,
        cyclesPerSec: 160_000,
        phase: 'DELAY_WAIT',
        waitRemainingMs: 400,
        waitUntilMs: 1400,
      } satisfies McuRuntimeMemory) as unknown as ComponentSimState['mcuMemory'],
    });

    const sample = extractMcuPeripheralSnapshot({
      boardType: 'esp32_devkit',
      component: comp,
      simState,
      sampleIdx: 5,
      timestampS: 0.5,
    });

    expect(sample.powered).toBe(true);
    expect(sample.phase).toBe('DELAY_WAIT');
    expect(sample.waitRemainingMs).toBe(400);
    expect(sample.cyclesPerSec).toBe(160_000);

    // Timers include delay() wait, T0 on-delay, and SysTick
    const waitTimer = sample.timers.find((t) => t.id === 'TIM0_WAIT');
    expect(waitTimer).toBeDefined();
    expect(waitTimer!.active).toBe(true);
    expect(waitTimer!.remainingMs).toBe(400);

    const tonTimer = sample.timers.find((t) => t.id === 'T0');
    expect(tonTimer).toBeDefined();
    expect(tonTimer!.progressPct).toBeCloseTo(50, 1);

    // PWM channels
    const pwm18 = sample.pwmChannels.find((c) => c.pin === 'GPIO18')!;
    expect(pwm18.isPwm).toBe(true);
    expect(pwm18.dutyPct).toBeCloseTo(50, 1);
    expect(pwm18.avgVoltage).toBeCloseTo(1.65, 2);

    const dig12 = sample.pwmChannels.find((c) => c.pin === 'GPIO12')!;
    expect(dig12.isPwm).toBe(false);
    expect(dig12.dutyPct).toBe(100);

    // ADC channels
    const adc4 = sample.adcChannels.find((c) => c.pin === 'GPIO4')!;
    expect(adc4.adcBits).toBe(12);
    expect(adc4.rawCount).toBe(2048);
    expect(adc4.digitalHigh).toBe(false);

    const adc5 = sample.adcChannels.find((c) => c.pin === 'GPIO5')!;
    expect(adc5.rawCount).toBe(4095);
    expect(adc5.digitalHigh).toBe(true);
  });

  it('generates exact 3-period square-wave coordinates for 0%, 50%, and 100% PWM duty cycles', () => {
    const lowPts = buildPwmSquareWavePoints(0, 5, 3);
    expect(lowPts).toEqual([
      { x: 0, v: 0 },
      { x: 3, v: 0 },
    ]);

    const highPts = buildPwmSquareWavePoints(100, 3.3, 3);
    expect(highPts).toEqual([
      { x: 0, v: 3.3 },
      { x: 3, v: 3.3 },
    ]);

    const midPts = buildPwmSquareWavePoints(50, 5, 3);
    // Should contain rising & falling edges across 3 periods [0..3]
    expect(midPts.length).toBeGreaterThan(8);
    expect(midPts.some((p) => p.v === 5)).toBe(true);
    expect(midPts.some((p) => p.v === 0)).toBe(true);
    expect(midPts[midPts.length - 1].x).toBe(3);
  });

  it('caps rolling peripheral history length deterministically', () => {
    const comp = makeMcuComponent('mcu_arduino');
    let hist: ReturnType<typeof extractMcuPeripheralSnapshot>[] = [];
    for (let i = 0; i < 15; i++) {
      hist = appendPeripheralHistory(
        hist,
        extractMcuPeripheralSnapshot({
          boardType: 'mcu_arduino',
          component: comp,
          sampleIdx: i,
        }),
        10
      );
    }
    expect(hist.length).toBe(10);
    expect(hist[0].sampleIdx).toBe(5);
    expect(hist[9].sampleIdx).toBe(14);
  });
});
