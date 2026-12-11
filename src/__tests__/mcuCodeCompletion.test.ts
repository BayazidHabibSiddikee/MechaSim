import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  applyMcuCodeCompletion,
  buildConnectedMcuPinMap,
  extractCompletionContext,
  extractSketchSymbols,
  getMcuCodeCompletions,
} from '../engine/mcuCodeCompletion';
import { McuCodeEditor } from '../components/McuCodeEditor';
import { HardwareLabView } from '../components/HardwareLabView';
import { createDefaultHardwareRealismConfig } from '../engine/efficiencySystem';
import { CircuitComponent, CircuitConnection } from '../types/circuit';

function makeComp(
  id: string,
  type: string,
  name: string,
  properties: Record<string, number | string | boolean> = {}
): CircuitComponent {
  return {
    id,
    type,
    name,
    x: 100,
    y: 100,
    width: 120,
    height: 80,
    rotation: 0,
    properties,
  };
}

function makeConn(
  id: string,
  from_component: string,
  from_port: string,
  to_component: string,
  to_port: string
): CircuitConnection {
  return {
    id,
    from_component,
    from_port,
    to_component,
    to_port,
    points: [],
  };
}

describe('MCU Code Completion / IntelliSense Engine', () => {
  it('suggests hardware C++ functions such as pinMode, digitalWrite, and analogRead', () => {
    const code = 'void setup() {\n  dig\n}';
    const cursorOffset = code.indexOf('dig') + 3;
    const result = getMcuCodeCompletions({
      code,
      cursorOffset,
      boardType: 'mcu_arduino',
    });

    const labels = result.items.map((item) => item.label);
    expect(labels).toContain('digitalWrite');
    expect(labels).toContain('digitalRead');
    expect(labels).toContain('digitalPinToInterrupt');
    expect(result.context.prefix).toBe('dig');

    const dw = result.items.find((item) => item.label === 'digitalWrite')!;
    const applied = applyMcuCodeCompletion(
      code,
      dw,
      result.context.replaceStart,
      result.context.replaceEnd
    );
    expect(applied.nextCode).toContain('digitalWrite()');
    // Caret sits inside the parentheses for immediate pin entry
    expect(applied.nextCode[applied.nextCursorOffset]).toBe(')');
  });

  it('provides dot-member completions for Serial, Wire, EEPROM, and sketch peripheral variables', () => {
    const serialCode = 'void setup() {\n  Serial.p\n}';
    const serialRes = getMcuCodeCompletions({
      code: serialCode,
      cursorOffset: serialCode.indexOf('Serial.p') + 'Serial.p'.length,
    });
    expect(serialRes.context.mode).toBe('member');
    expect(serialRes.context.objectName).toBe('Serial');
    expect(serialRes.items.map((i) => i.label)).toEqual(
      expect.arrayContaining(['println', 'print'])
    );

    const servoCode = 'Servo gateServo;\nvoid setup() {\n  gateServo.a\n}';
    const servoRes = getMcuCodeCompletions({
      code: servoCode,
      cursorOffset: servoCode.indexOf('gateServo.a') + 'gateServo.a'.length,
    });
    expect(servoRes.items[0]?.label).toBe('attach');
  });

  it('suggests board-specific MCU pins (Arduino Uno, ESP32, STM32) and suppresses completions inside comments/strings', () => {
    const espCode = 'void setup() {\n  pinMode(GP\n}';
    const espRes = getMcuCodeCompletions({
      code: espCode,
      cursorOffset: espCode.indexOf('GP') + 2,
      boardType: 'esp32_devkit',
    });
    expect(espRes.items.map((i) => i.label)).toEqual(
      expect.arrayContaining(['GPIO12', 'GPIO2', 'GPIO21'])
    );

    const stmCode = 'void setup() {\n  pinMode(PC\n}';
    const stmRes = getMcuCodeCompletions({
      code: stmCode,
      cursorOffset: stmCode.indexOf('PC') + 2,
      boardType: 'stm32_bluepill',
    });
    expect(stmRes.items.map((i) => i.label)).toContain('PC13');

    const commentCode = '// digitalW';
    const commentRes = getMcuCodeCompletions({
      code: commentCode,
      cursorOffset: commentCode.length,
      boardType: 'mcu_arduino',
      forceOpen: false,
    });
    expect(commentRes.items).toHaveLength(0);
  });

  it('prioritizes wired circuit component pins and matches connected component names', () => {
    const uno = makeComp('u1', 'mcu_arduino', 'Arduino Uno');
    const relay = makeComp('k1', 'relay', 'Relay K1');
    const led = makeComp('d1', 'led_indicator', 'Status LED');
    const conns = [
      makeConn('c1', 'u1', 'D8', 'k1', 'coil+'),
      makeConn('c2', 'd1', 'A', 'u1', 'bottom:D13'),
    ];

    const pinMap = buildConnectedMcuPinMap(uno, 'mcu_arduino', [uno, relay, led], conns);
    expect(pinMap.get('D8')?.targets).toEqual(['Relay K1 (coil+)']);
    expect(pinMap.get('D13')?.targets).toEqual(['Status LED (A)']);

    // Typing inside digitalWrite(|) with Ctrl+Space lists wired pins at the top
    const callCode = 'void loop() {\n  digitalWrite(\n}';
    const callRes = getMcuCodeCompletions({
      code: callCode,
      cursorOffset: callCode.indexOf('digitalWrite(') + 'digitalWrite('.length,
      boardType: 'mcu_arduino',
      mcuComponent: uno,
      components: [uno, relay, led],
      connections: conns,
      forceOpen: true,
    });

    const topTwo = callRes.items.slice(0, 2).map((i) => i.label);
    expect(topTwo).toEqual(expect.arrayContaining(['D8', 'D13']));
    const d8Item = callRes.items.find((i) => i.label === 'D8')!;
    expect(d8Item.kind).toBe('wire');
    expect(d8Item.connectedTarget).toBe('Relay K1 (coil+)');

    // Searching by connected component name ("Relay") surfaces wired pin D8
    const searchByComp = 'void loop() {\n  digitalWrite(Rel\n}';
    const compRes = getMcuCodeCompletions({
      code: searchByComp,
      cursorOffset: searchByComp.indexOf('Rel') + 3,
      boardType: 'mcu_arduino',
      mcuComponent: uno,
      components: [uno, relay, led],
      connections: conns,
    });
    expect(compRes.items[0]?.label).toBe('D8');

    // Second argument of pinMode prioritizes OUTPUT / INPUT / INPUT_PULLUP
    const modeCode = 'void setup() {\n  pinMode(D8, O\n}';
    const modeRes = getMcuCodeCompletions({
      code: modeCode,
      cursorOffset: modeCode.indexOf(', O') + 3,
      boardType: 'mcu_arduino',
      mcuComponent: uno,
      components: [uno, relay, led],
      connections: conns,
    });
    expect(modeRes.items[0]?.label).toBe('OUTPUT');
  });

  it('extracts user #define constants, variables, and helper functions from the active sketch', () => {
    const code = [
      '#define PUMP_PIN D7',
      'const int threshold = 512;',
      'void pulseValve() {}',
      'void loop() {',
      '  pul',
      '}',
    ].join('\n');

    const symbols = extractSketchSymbols(code);
    expect(symbols.globals.map((g) => g.label)).toEqual(
      expect.arrayContaining(['PUMP_PIN', 'threshold', 'pulseValve'])
    );

    const ctx = extractCompletionContext(code, code.indexOf('pul') + 3);
    expect(ctx.prefix).toBe('pul');

    const res = getMcuCodeCompletions({
      code,
      cursorOffset: code.indexOf('pul') + 3,
      boardType: 'mcu_arduino',
    });
    expect(res.items.map((i) => i.label)).toContain('pulseValve');
  });

  it('renders McuCodeEditor and HardwareLabView with IntelliSense status bar hint cleanly via SSR', () => {
    const uno = makeComp('u1', 'mcu_arduino', 'Arduino Uno');
    const relay = makeComp('k1', 'relay', 'Relay K1');
    const conns = [makeConn('c1', 'u1', 'D8', 'k1', 'coil+')];

    const editorHtml = renderToStaticMarkup(
      React.createElement(McuCodeEditor, {
        value: 'void setup() { pinMode(D8, OUTPUT); }',
        onChange: () => {},
        boardType: 'mcu_arduino',
        mcuComponent: uno,
        components: [uno, relay],
        connections: conns,
      })
    );
    expect(editorHtml).toContain('Ctrl+Space Complete');
    expect(editorHtml).toContain('Ctrl+T Format');

    const labHtml = renderToStaticMarkup(
      React.createElement(HardwareLabView, {
        components: [uno, relay],
        connections: conns,
        simSnapshot: null,
        simRunning: false,
        selectedMcuId: 'u1',
        hardwareRealism: createDefaultHardwareRealismConfig(),
        onSelectMcuId: () => {},
        onUpdateComponentProperties: () => {},
        onUploadMcuFirmware: () => {},
        onClearMcuSerial: () => {},
        onUpdateHardwareRealism: () => {},
      })
    );
    expect(labHtml).toContain('Ctrl+Space Complete');
  });
});
