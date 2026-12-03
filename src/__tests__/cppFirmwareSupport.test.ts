import { describe, expect, it } from 'vitest';
import { compileMcuFirmware, executeMcuFirmwareStep } from '../engine/mcuFirmwareCompiler';
import { executeMcuCycleSlice } from '../engine/mcuCycleSimulator';
import { executeMcuStep } from '../engine/mcuEngine';

describe('C++ / Arduino Firmware Engine Support', () => {
  it('compiles and executes user helper functions with parameters and return values', () => {
    const code = `
      int clampDuty(int val, int hi) {
        if (val > hi) {
          return hi;
        }
        return val * 2;
      }

      void setRelay(int pin, bool active) {
        digitalWrite(pin, active ? HIGH : LOW);
      }

      void setup() {
        pinMode(D8, OUTPUT);
        pinMode(D9, OUTPUT);
      }

      void loop() {
        int duty = clampDuty(80, 200);
        analogWrite(D9, duty);
        setRelay(D8, duty >= 150);
      }
    `;

    const res = compileMcuFirmware(code, 'mcu_arduino');
    expect(res.ok).toBe(true);
    expect(res.errors).toEqual([]);

    const vm = executeMcuCycleSlice({
      program: res.program!,
      boardType: 'mcu_arduino',
      revision: 1,
      inputVoltages: {},
      simTimeSec: 0.02,
      dtSec: 0.02,
      powered: true,
      advanceState: true,
    });

    expect(vm.outputs.D8).toBe(true);
    expect(vm.analogOutputs.D9).toBeCloseTo((160 / 255) * 5, 2);
  });

  it('supports 1D arrays, initializer lists, indexed reads/writes, and for-loop break/continue', () => {
    const code = `
      int thresholds[4] = {10, 25, 40, 80};
      int acc = 0;

      void setup() {
        pinMode(D8, OUTPUT);
        for (int i = 0; i < 4; i++) {
          if (i == 1) continue;
          if (thresholds[i] >= 80) break;
          thresholds[i] += 5;
          acc += thresholds[i];
        }
        digitalWrite(D8, acc == 60);
      }

      void loop() {
      }
    `;

    const res = compileMcuFirmware(code, 'mcu_arduino');
    expect(res.ok).toBe(true);

    const vm = executeMcuFirmwareStep({
      program: res.program!,
      boardType: 'mcu_arduino',
      revision: 1,
      inputVoltages: {},
      simTimeSec: 0.02,
      powered: true,
      advanceState: true,
    });

    // i=0 -> thresholds[0]=15, acc=15; i=1 -> continue; i=2 -> thresholds[2]=45, acc=60; i=3 -> break
    expect(vm.vars.acc).toBe(60);
    expect(vm.outputs.D8).toBe(true);
  });

  it('supports switch/case, do-while, bitwise/shift operators, binary literals, casts, and math/bit builtins', () => {
    const code = `
      int mode = 2;
      int mask = 0b0011;
      int outVal = 0;

      void setup() {
        Serial.begin(115200);
        pinMode(D8, OUTPUT);
        mask |= (1 << 2);
        mask &= 0x07;
        int bit2 = bitRead(mask, 2);

        switch (mode) {
          case 1:
            outVal = 10;
            break;
          case 2:
          case 3:
            outVal = (int)sqrt(144.0) + bit2;
            break;
          default:
            outVal = -1;
            break;
        }

        int count = 0;
        do {
          count++;
        } while (count < 3);

        outVal += count;
        Serial.println(mask, BIN);
        Serial.println(255, HEX);
        digitalWrite(D8, outVal == 16);
      }

      void loop() {}
    `;

    const res = compileMcuFirmware(code, 'mcu_arduino');
    expect(res.ok).toBe(true);

    const vm = executeMcuCycleSlice({
      program: res.program!,
      boardType: 'mcu_arduino',
      revision: 1,
      inputVoltages: {},
      simTimeSec: 0.05,
      dtSec: 0.05,
      powered: true,
      advanceState: true,
    });

    expect(vm.vars.mask).toBe(7);
    expect(vm.vars.outVal).toBe(16);
    expect(vm.outputs.D8).toBe(true);
    expect(vm.consoleLines.some((l) => l.endsWith(' 111'))).toBe(true);
    expect(vm.consoleLines.some((l) => l.endsWith(' FF'))).toBe(true);
  });

  it('respects inputPins[0] enable gating in simple blink mode when wired LOW', () => {
    const memLow = executeMcuStep({
      boardType: 'mcu_arduino',
      mode: 'blink',
      blinkHz: 5,
      delayS: 1,
      program: '',
      inputVoltages: { D2: 0 },
      dt: 0.05,
      simTimeSec: 0.05,
      powered: true,
      advanceState: true,
    });
    expect(memLow.outputs.D8).toBe(false);

    const memHigh = executeMcuStep({
      boardType: 'mcu_arduino',
      mode: 'blink',
      blinkHz: 5,
      delayS: 1,
      program: '',
      inputVoltages: { D2: 5 },
      dt: 0.05,
      simTimeSec: 0.05,
      powered: true,
      advanceState: true,
    });
    expect(memHigh.outputs.D8).toBe(true);
  });
});
