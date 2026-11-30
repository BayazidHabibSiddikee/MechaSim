import { describe, it, expect, beforeEach } from 'vitest';
import { FluidSimEngine } from '../engine/simulation';
import { validateCircuit } from '../engine/validator';
import { CIRCUIT_PRESETS } from '../presets/circuits';
import { SYMBOL_MAP } from '../symbols/catalog';
import {
  extractActiveSounders,
  detectElectricalFailureEvents,
  soundFX,
} from '../utils/sound';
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

describe('Transducer Audio, Electrical Failure Sounds & MCU Screen Presets', () => {
  beforeEach(() => {
    soundFX.stopWorkingAudio();
  });

  it('resolves buzzer and speaker_8ohm driving frequencies and active sounder descriptors', () => {
    const components: CircuitComponent[] = [
      makeComp('v24', 'dc_supply', { voltage: 24, running: true }),
      makeComp('gnd', 'ground', {}),
      makeComp('bz1', 'buzzer', { resistance: 120, freq_hz: 2800, sound_pattern: 'pulse' }),
      makeComp('fg1', 'function_generator', {
        running: true,
        amplitude_v: 8,
        freq_hz: 1200,
        waveform: 'triangle',
        offset_v: 8,
      }),
      makeComp('sp1', 'speaker_8ohm', {
        resistance: 8,
        tone_hz: 880,
        waveform: 'triangle',
        sound_pattern: 'steady',
      }),
    ];
    const connections: CircuitConnection[] = [
      makeWire('c1', 'v24', '+', 'bz1', 'A'),
      makeWire('c2', 'bz1', 'K', 'gnd', 'G'),
      makeWire('c3', 'v24', '-', 'gnd', 'G'),
      makeWire('c4', 'fg1', '+', 'sp1', '+'),
      makeWire('c5', 'fg1', 'COM', 'gnd', 'G'),
      makeWire('c6', 'sp1', '-', 'gnd', 'G'),
    ];

    const engine = new FluidSimEngine();
    const snap = engine.step(components, connections);

    expect(snap.componentStates['bz1']?.energized).toBe(true);
    expect(snap.componentStates['bz1']?.freqHz).toBe(2800);
    expect(snap.componentStates['sp1']?.energized).toBe(true);
    expect(snap.componentStates['sp1']?.freqHz).toBe(1200);

    const soundersAtZero = extractActiveSounders(snap, components, 0.01);
    expect(soundersAtZero.length).toBe(2);
    const bzSounder = soundersAtZero.find(s => s.id === 'bz1');
    const spSounder = soundersAtZero.find(s => s.id === 'sp1');
    expect(bzSounder?.freqHz).toBe(2800);
    expect(spSounder?.freqHz).toBe(1200);
    expect(spSounder?.waveform).toBe('triangle');
  });

  it('detects electrical failure events for short circuit, protection trip, overcurrent, brownout, and wiring faults', () => {
    const components: CircuitComponent[] = [
      makeComp('v24', 'dc_supply', { voltage: 24, running: true }),
      makeComp('gnd', 'ground', {}),
      makeComp('f1', 'fuse', { rating_a: 2 }),
      makeComp('led1', 'led_indicator', { max_current_ma: 20 }),
      makeComp('mcu1', 'mcu_arduino', {}),
    ];

    const engine = new FluidSimEngine();
    const snap = engine.step(components, []);

    // 1. Short circuit on +24V rail
    snap.componentStates['v24'].shortCircuit = true;
    let events = detectElectricalFailureEvents(snap, components);
    expect(events.some(e => e.kind === 'short_circuit' && e.key === 'short:v24')).toBe(true);

    // 2. Protection trip on fuse
    snap.componentStates['f1'].blown = true;
    events = detectElectricalFailureEvents(snap, components);
    expect(events.some(e => e.kind === 'protection_trip' && e.key === 'blown:f1')).toBe(true);

    // 3. Overcurrent on LED (> max_current_ma * 1.1 = 22mA = 0.022A)
    snap.componentStates['led1'].currentA = 0.045;
    events = detectElectricalFailureEvents(snap, components);
    expect(events.some(e => e.kind === 'overcurrent' && e.key === 'overcurrent:led1')).toBe(true);

    // 4. MCU brownout fault
    snap.componentStates['mcu1'].brownout = true;
    events = detectElectricalFailureEvents(snap, components);
    expect(events.some(e => e.kind === 'brownout_fault' && e.key === 'brownout:mcu1')).toBe(true);

    // 5. Connection wiring fault
    snap.connectionStates['c_bad'] = {
      pressureBar: 0,
      energized: false,
      flowing: false,
      domain: 'electrical',
      fault: 'Cross-domain connection fault',
    };
    events = detectElectricalFailureEvents(snap, components);
    expect(events.some(e => e.kind === 'wiring_fault' && e.key === 'conn_fault:c_bad')).toBe(true);
  });

  it('validates and executes all 3 MCU hydraulic & pneumatic screen presets with live display output and sounders', () => {
    const presetIds = [
      'mcu_hydraulic_lcd_press',
      'mcu_pneumatic_oled_sorter',
      'mcu_electro_fluid_fault_monitor',
    ];

    for (const presetId of presetIds) {
      const preset = CIRCUIT_PRESETS.find(p => p.id === presetId);
      expect(preset, `Preset ${presetId} should exist`).toBeDefined();
      if (!preset) continue;

      const issues = validateCircuit(preset.data.components, preset.data.connections, preset.mode);
      const errors = issues.filter(i => i.level === 'error');
      expect(errors, `Preset ${presetId} should have zero validation errors`).toEqual([]);

      const engine = new FluidSimEngine();
      let snap = engine.step(preset.data.components, preset.data.connections);
      for (let i = 0; i < 40; i++) {
        snap = engine.step(preset.data.components, preset.data.connections);
      }

      if (presetId === 'mcu_hydraulic_lcd_press') {
        expect(snap.componentStates['hp_uno']?.mcuFirmwareErrors ?? []).toEqual([]);
        expect(snap.componentStates['hp_cyl']?.position).toBeGreaterThan(0.05);
        const lcdLines = snap.componentStates['hp_lcd']?.displayLines;
        expect(lcdLines).toBeDefined();
        expect(lcdLines?.[0]).toContain('1A1:');
        expect(lcdLines?.[1]).toContain('CYC:');
      }

      if (presetId === 'mcu_pneumatic_oled_sorter') {
        expect(snap.componentStates['ps_esp32']?.mcuFirmwareErrors ?? []).toEqual([]);
        expect(snap.componentStates['ps_cyl']?.position).toBeGreaterThan(0.05);
        const oledLines = snap.componentStates['ps_oled']?.displayLines;
        expect(oledLines).toBeDefined();
        expect(oledLines?.[0]).toContain('ESP32 PNEU SORTER');
        expect(oledLines?.[1]).toContain('2A1:');
        expect(oledLines?.[3]).toContain('SORTED:');
      }

      if (presetId === 'mcu_electro_fluid_fault_monitor') {
        expect(snap.componentStates['ef_uno']?.mcuFirmwareErrors ?? []).toEqual([]);
        expect(snap.componentStates['ef_cyl']?.position).toBeGreaterThan(0.05);
        const lcdLines = snap.componentStates['ef_lcd']?.displayLines;
        const oledLines = snap.componentStates['ef_oled']?.displayLines;
        expect(lcdLines?.[0]).toContain('3A1:');
        expect(oledLines?.[0]).toContain('DIAGNOSTIC MONITOR');

        // Also test activating the Overload Siren Test switch (ef_sw_alarm) to verify fault buzzer & speaker tone
        const alarmComps = preset.data.components.map(c =>
          c.id === 'ef_sw_alarm' ? { ...c, properties: { ...c.properties, actuated: true } } : c
        );
        let alarmSnap = snap;
        for (let i = 0; i < 8; i++) {
          alarmSnap = engine.step(alarmComps, preset.data.connections);
        }
        expect(alarmSnap.componentStates['ef_buz']?.energized).toBe(true);
        expect(alarmSnap.componentStates['ef_buz']?.freqHz).toBe(2800);
        expect(alarmSnap.componentStates['ef_spk']?.energized).toBe(true);
        expect(alarmSnap.componentStates['ef_spk']?.freqHz).toBe(520);
        expect(alarmSnap.componentStates['ef_lcd']?.displayLines?.[0]).toContain('FAULT ALARM');
      }
    }
  });
});
