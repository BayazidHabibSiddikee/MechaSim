import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { FluidSimEngine } from '../engine/simulation';
import { compileMcuFirmware } from '../engine/mcuFirmwareCompiler';
import { validateCircuitData } from '../core/validation/circuitSchema';
import { PROTEUS_COMPONENT_TYPES, SYMBOL_MAP, isActuatable } from '../symbols/catalog';
import { getComponentPortMap3D } from '../components/digitalTwin/portMapping';
import { McuIdeDrawer } from '../components/McuIdeDrawer';
import { McuCodeEditor } from '../components/McuCodeEditor';
import { CircuitComponent, CircuitConnection } from '../types/circuit';

function makeComp(
  id: string,
  type: string,
  properties: Record<string, number | string | boolean> = {}
): CircuitComponent {
  const def = SYMBOL_MAP[type];
  return {
    id,
    type,
    name: id,
    x: 100,
    y: 100,
    width: def?.defaultSize?.[0] ?? 80,
    height: def?.defaultSize?.[1] ?? 60,
    rotation: 0,
    properties: { ...(def?.defaults ?? {}), ...properties },
  };
}

function makeWire(
  id: string,
  from_component: string,
  from_port: string,
  to_component: string,
  to_port: string
): CircuitConnection {
  return { id, from_component, from_port, to_component, to_port, points: [] };
}

describe('Proteus Simulation Components & Arduino Studio IDE', () => {
  it('registers all 10 Proteus components in catalog, schema validator, actuation toggles, and 3D port maps', () => {
    const expectedTypes = [
      'logic_state',
      'logic_probe',
      'clock_generator',
      'npn_transistor',
      'nmos_fet',
      'optocoupler',
      'dc_motor',
      'servo_motor',
      'seven_seg',
      'lcd_16x2',
    ];

    for (const t of expectedTypes) {
      expect(PROTEUS_COMPONENT_TYPES.has(t)).toBe(true);
      expect(SYMBOL_MAP[t]).toBeDefined();
      const comp = makeComp(`c_${t}`, t);
      const portMap = getComponentPortMap3D(comp);
      expect(portMap.portList.length).toBe(SYMBOL_MAP[t].ports.length);
    }

    expect(isActuatable('logic_state')).toBe(true);
    expect(isActuatable('clock_generator')).toBe(true);

    const ls = makeComp('ls1', 'logic_state', { actuated: false });
    expect(FluidSimEngine.computeToggledProperties(ls).nextProps.actuated).toBe(true);

    const clk = makeComp('clk1', 'clock_generator', { running: true });
    expect(FluidSimEngine.computeToggledProperties(clk).nextProps.running).toBe(false);

    const validated = validateCircuitData({
      components: expectedTypes.map((t, idx) => makeComp(`p_${idx}`, t)),
      connections: [],
      mode: 'electrical',
      name: 'Proteus Test',
    });
    expect(validated.valid).toBe(true);
    expect(validated.data?.components).toHaveLength(expectedTypes.length);
  });

  it('solves Logic State -> Logic Probe HIGH/LOW and detects floating Hi-Z (?) probe', () => {
    const engine = new FluidSimEngine();
    const lsOn = makeComp('ls', 'logic_state', { actuated: true, voltage: 5 });
    const probeDriven = makeComp('lp_driven', 'logic_probe', {});
    const probeFloat = makeComp('lp_float', 'logic_probe', {});
    const wire = makeWire('w1', 'ls', 'OUT', 'lp_driven', 'IN');

    const hiSnap = engine.step([lsOn, probeDriven, probeFloat], [wire]);
    expect(hiSnap.componentStates.ls.logicOut).toBe(true);
    expect(hiSnap.componentStates.lp_driven.measuredUnit).toBe('HIGH');
    expect(hiSnap.componentStates.lp_driven.logicOut).toBe(true);
    expect(hiSnap.componentStates.lp_float.measuredUnit).toBe('?');
    expect(hiSnap.componentStates.lp_float.open).toBe(true);

    const lsOff = makeComp('ls', 'logic_state', { actuated: false, voltage: 5 });
    const loSnap = engine.step([lsOff, probeDriven, probeFloat], [wire]);
    expect(loSnap.componentStates.lp_driven.measuredUnit).toBe('LOW');
    expect(loSnap.componentStates.lp_driven.logicOut).toBe(false);
  });

  it('alternates Clock Generator HIGH/LOW across simulation time steps', () => {
    const engine = new FluidSimEngine();
    const clk = makeComp('clk', 'clock_generator', { running: true, freq_hz: 2, duty_pct: 50, voltage: 5 });
    const probe = makeComp('lp', 'logic_probe', {});
    const wire = makeWire('w_clk', 'clk', 'CLK', 'lp', 'IN');

    // t = 0.02s -> phase = 0.04 < 0.5 -> HIGH
    const sHigh = engine.step([clk, probe], [wire]);
    expect(sHigh.componentStates.clk.logicOut).toBe(true);
    expect(sHigh.componentStates.lp.measuredUnit).toBe('HIGH');

    // Step 15 more frames (+0.30s -> t = 0.32s -> phase = 0.64 >= 0.5 -> LOW)
    let sLow = sHigh;
    for (let i = 0; i < 15; i++) {
      sLow = engine.step([clk, probe], [wire]);
    }
    expect(sLow.componentStates.clk.logicOut).toBe(false);
    expect(sLow.componentStates.lp.measuredUnit).toBe('LOW');
  });

  it('switches collector load via NPN BJT only when base is driven >= 0.7V', () => {
    const engine = new FluidSimEngine();
    const vcc = makeComp('vcc', 'dc_supply', { voltage: 12, running: true });
    const gnd = makeComp('gnd', 'ground', {});
    const lamp = makeComp('lamp', 'lamp', { voltage: 12, resistance: 24 });
    const q1 = makeComp('q1', 'npn_transistor', { vbe_on: 0.7, r_on: 1.5 });
    const lsLow = makeComp('ls', 'logic_state', { actuated: false, voltage: 5 });
    const conns = [
      makeWire('w1', 'vcc', '+', 'lamp', 'A'),
      makeWire('w2', 'lamp', 'K', 'q1', 'C'),
      makeWire('w3', 'q1', 'E', 'gnd', 'G'),
      makeWire('w4', 'vcc', '-', 'gnd', 'G'),
      makeWire('w5', 'ls', 'OUT', 'q1', 'B'),
    ];

    const offSnap = engine.step([vcc, gnd, lamp, q1, lsLow], conns);
    expect(offSnap.componentStates.q1.actuated).toBe(false);
    expect(offSnap.componentStates.lamp.energized).toBe(false);

    const lsHigh = makeComp('ls', 'logic_state', { actuated: true, voltage: 5 });
    const onSnap = engine.step([vcc, gnd, lamp, q1, lsHigh], conns);
    expect(onSnap.componentStates.q1.actuated).toBe(true);
    expect(onSnap.componentStates.lamp.energized).toBe(true);
    expect(onSnap.componentStates.q1.currentA ?? 0).toBeGreaterThan(0.3);
  });

  it('switches drain-source load via Enhancement N-MOSFET only when gate >= threshold', () => {
    const engine = new FluidSimEngine();
    const vcc = makeComp('vcc', 'dc_supply', { voltage: 12, running: true });
    const gnd = makeComp('gnd', 'ground', {});
    const lamp = makeComp('lamp', 'lamp', { voltage: 12, resistance: 24 });
    const fet = makeComp('m1', 'nmos_fet', { v_th: 2.0, r_ds_on: 0.2 });
    const lsOff = makeComp('ls', 'logic_state', { actuated: false, voltage: 5 });
    const conns = [
      makeWire('w1', 'vcc', '+', 'lamp', 'A'),
      makeWire('w2', 'lamp', 'K', 'm1', 'D'),
      makeWire('w3', 'm1', 'S', 'gnd', 'G'),
      makeWire('w4', 'vcc', '-', 'gnd', 'G'),
      makeWire('w5', 'ls', 'OUT', 'm1', 'G'),
    ];

    const offSnap = engine.step([vcc, gnd, lamp, fet, lsOff], conns);
    expect(offSnap.componentStates.m1.actuated).toBe(false);
    expect(offSnap.componentStates.lamp.energized).toBe(false);

    const lsOn = makeComp('ls', 'logic_state', { actuated: true, voltage: 5 });
    const onSnap = engine.step([vcc, gnd, lamp, fet, lsOn], conns);
    expect(onSnap.componentStates.m1.actuated).toBe(true);
    expect(onSnap.componentStates.lamp.energized).toBe(true);
  });

  it('isolates and switches phototransistor load through Optocoupler when input LED conducts', () => {
    const engine = new FluidSimEngine();
    const vcc = makeComp('vcc', 'dc_supply', { voltage: 12, running: true });
    const gnd1 = makeComp('gnd1', 'ground', {});
    const gnd2 = makeComp('gnd2', 'ground', {});
    const lamp = makeComp('lamp', 'lamp', { voltage: 12, resistance: 24 });
    const opto = makeComp('u1', 'optocoupler', { vf: 1.2, r_led: 100, r_on: 2.0 });
    const lsOff = makeComp('ls', 'logic_state', { actuated: false, voltage: 5 });

    const conns = [
      makeWire('w1', 'ls', 'OUT', 'u1', 'A'),
      makeWire('w2', 'u1', 'K', 'gnd1', 'G'),
      makeWire('w3', 'vcc', '+', 'lamp', 'A'),
      makeWire('w4', 'lamp', 'K', 'u1', 'C'),
      makeWire('w5', 'u1', 'E', 'gnd2', 'G'),
      makeWire('w6', 'vcc', '-', 'gnd2', 'G'),
    ];

    const offSnap = engine.step([vcc, gnd1, gnd2, lamp, opto, lsOff], conns);
    expect(offSnap.componentStates.u1.energized).toBe(false);
    expect(offSnap.componentStates.lamp.energized).toBe(false);

    const lsOn = makeComp('ls', 'logic_state', { actuated: true, voltage: 5 });
    const onSnap = engine.step([vcc, gnd1, gnd2, lamp, opto, lsOn], conns);
    expect(onSnap.componentStates.u1.energized).toBe(true);
    expect(onSnap.componentStates.lamp.energized).toBe(true);
  });

  it('drives DC Motor signed CW/CCW RPM and rotor shaft angle based on polarity', () => {
    const engine = new FluidSimEngine();
    const vcc = makeComp('vcc', 'dc_supply', { voltage: 12, running: true });
    const gnd = makeComp('gnd', 'ground', {});
    const mot = makeComp('mot', 'dc_motor', { rated_v: 12, max_rpm: 2400, resistance: 12, efficiency: 100 });

    const cwSnap = engine.step(
      [vcc, gnd, mot],
      [
        makeWire('w1', 'vcc', '+', 'mot', '+'),
        makeWire('w2', 'mot', '-', 'gnd', 'G'),
        makeWire('w3', 'vcc', '-', 'gnd', 'G'),
      ]
    );
    expect(cwSnap.componentStates.mot.energized).toBe(true);
    expect(cwSnap.componentStates.mot.speed ?? 0).toBeGreaterThan(2000);
    expect(cwSnap.componentStates.mot.angle ?? 0).toBeGreaterThan(0);

    const engineRev = new FluidSimEngine();
    const ccwSnap = engineRev.step(
      [vcc, gnd, mot],
      [
        makeWire('w1', 'vcc', '+', 'mot', '-'),
        makeWire('w2', 'mot', '+', 'gnd', 'G'),
        makeWire('w3', 'vcc', '-', 'gnd', 'G'),
      ]
    );
    expect(ccwSnap.componentStates.mot.speed ?? 0).toBeLessThan(-2000);
  });

  it('compiles Arduino Servo/tone API and sweeps Servo Motor angle to 135 degrees', () => {
    const sketch = `
      #include <Servo.h>
      Servo armServo;
      void setup() {
        armServo.attach(9);
        tone(8, 440);
      }
      void loop() {
        armServo.write(135);
      }
    `;
    const compiled = compileMcuFirmware(sketch, 'mcu_arduino');
    expect(compiled.ok).toBe(true);

    const engine = new FluidSimEngine();
    const uno = makeComp('uno', 'mcu_arduino', {
      mode: 'firmware',
      auto_power: true,
      uploaded_firmware: sketch,
      firmware_revision: 2,
    });
    const servo = makeComp('srv', 'servo_motor', { auto_power: true });
    const gnd = makeComp('gnd', 'ground', {});
    const conns = [
      makeWire('w_pwm', 'uno', 'D9', 'srv', 'PWM'),
      makeWire('w_gnd1', 'uno', 'GND', 'gnd', 'G'),
      makeWire('w_gnd2', 'srv', 'GND', 'gnd', 'G'),
    ];

    const snap = engine.step([uno, servo, gnd], conns);
    expect(snap.componentStates.uno.mcuMemory?.vars?.['__servoPinDeg_D9']).toBe(135);
    expect(snap.componentStates.srv.energized).toBe(true);
    expect(snap.componentStates.srv.angle).toBeCloseTo(135, 1);
  });

  it('decodes 4-bit BCD inputs on 7-Segment Display and powers 16x2 Character LCD', () => {
    const engine = new FluidSimEngine();
    const ls0 = makeComp('ls0', 'logic_state', { actuated: true, voltage: 5 }); // bit 0 = 1
    const ls1 = makeComp('ls1', 'logic_state', { actuated: false, voltage: 5 }); // bit 1 = 0
    const ls2 = makeComp('ls2', 'logic_state', { actuated: true, voltage: 5 }); // bit 2 = 4
    const ls3 = makeComp('ls3', 'logic_state', { actuated: true, voltage: 5 }); // bit 3 = 8 -> 1+4+8 = 13 (D)
    const seg = makeComp('seg1', 'seven_seg', {});
    const vcc = makeComp('vcc', 'dc_supply', { voltage: 5, running: true });
    const gnd = makeComp('gnd', 'ground', {});
    const lcd = makeComp('lcd1', 'lcd_16x2', { auto_power: false });

    const conns = [
      makeWire('d0', 'ls0', 'OUT', 'seg1', 'D0'),
      makeWire('d1', 'ls1', 'OUT', 'seg1', 'D1'),
      makeWire('d2', 'ls2', 'OUT', 'seg1', 'D2'),
      makeWire('d3', 'ls3', 'OUT', 'seg1', 'D3'),
      makeWire('sg', 'seg1', 'GND', 'gnd', 'G'),
      makeWire('lv', 'vcc', '+', 'lcd1', 'VCC'),
      makeWire('lg', 'lcd1', 'GND', 'gnd', 'G'),
      makeWire('vg', 'vcc', '-', 'gnd', 'G'),
    ];

    const snap = engine.step([ls0, ls1, ls2, ls3, seg, vcc, gnd, lcd], conns);
    expect(snap.componentStates.seg1.count).toBe(13);
    expect(snap.componentStates.seg1.energized).toBe(true);
    expect(snap.componentStates.lcd1.energized).toBe(true);
    expect(snap.componentStates.lcd1.voltage).toBeCloseTo(5.0, 1);
  });

  it('renders Arduino Studio IDE workbench and McuCodeEditor cleanly via SSR', () => {
    const uno = makeComp('uno1', 'mcu_arduino', {
      mode: 'firmware',
      firmware_filename: 'servo_sweep.ino',
      uploaded_firmware: 'void setup() { pinMode(13, OUTPUT); }\nvoid loop() { digitalWrite(13, HIGH); }',
    });

    const ideHtml = renderToStaticMarkup(
      React.createElement(McuIdeDrawer, {
        component: uno,
        simRunning: true,
        onUploadFirmware: () => {},
        onClose: () => {},
      })
    );

    expect(ideHtml).toContain('aria-label="Arduino Studio MCU IDE"');
    expect(ideHtml).toContain('aria-label="Verify Sketch"');
    expect(ideHtml).toContain('aria-label="Upload Firmware"');
    expect(ideHtml).toContain('data-testid="firmware-upload-progress"');
    expect(ideHtml).toContain('Serial Plotter');
    expect(ideHtml).toContain('Serial Monitor');
    expect(ideHtml).toContain('Example Sketches');

    const editorHtml = renderToStaticMarkup(
      React.createElement(McuCodeEditor, {
        value: 'Servo s;\nvoid setup() { s.attach(9); }',
        onChange: () => {},
      })
    );
    expect(editorHtml).toContain('Ctrl+T Format');
    expect(editorHtml).toContain('Servo');
  });
});
