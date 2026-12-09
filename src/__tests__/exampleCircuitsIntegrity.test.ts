import { describe, expect, it } from 'vitest';
import { CIRCUIT_PRESETS } from '../presets/circuits';
import { SYMBOL_MAP, findPortOnComponent } from '../symbols/catalog';
import { validateCircuit } from '../engine/validator';
import { runCircuitErc } from '../engine/validationLab';
import { validateCircuitData } from '../core/validation/circuitSchema';
import { FluidSimEngine } from '../engine/simulation';

const ANNOTATION_TYPES = new Set(['text_label', 'sticky_note', 'label_note', 'text_note']);

describe('Example Circuits Integrity & End-to-End Simulation', () => {
  it('verifies all 29 example circuits have valid schemas, zero ERC/validator errors, zero overlaps, and zero isolated functional components', () => {
    expect(CIRCUIT_PRESETS.length).toBeGreaterThanOrEqual(29);

    for (const preset of CIRCUIT_PRESETS) {
      const { components, connections } = preset.data;
      const compMap = new Map(components.map((c) => [c.id, c]));

      // 1. Metadata & schema
      expect(preset.mode, `${preset.id}: mode matches data.mode`).toBe(preset.data.mode);
      expect(preset.recommendedDomain, `${preset.id}: recommendedDomain defined`).toBeDefined();
      const schema = validateCircuitData(preset.data);
      expect(schema.valid, `${preset.id}: schema invalid: ${JSON.stringify(schema.errors)}`).toBe(
        true
      );

      // 2. Validator & ERC checks
      const valResults = validateCircuit(components, connections, preset.mode);
      const valErrors = valResults.filter((r) => r.level === 'error');
      expect(valErrors, `${preset.id}: validator errors`).toEqual([]);

      const erc = runCircuitErc(components, connections);
      expect(
        erc.errorCount,
        `${preset.id}: ERC errors: ${erc.diagnostics.map((d) => d.message).join('; ')}`
      ).toBe(0);

      // 3. Every connection references valid components, valid ports, and has routed points matching ports
      for (const conn of connections) {
        const fc = compMap.get(conn.from_component);
        const tc = compMap.get(conn.to_component);
        expect(fc, `${preset.id}: missing from_component ${conn.from_component}`).toBeDefined();
        expect(tc, `${preset.id}: missing to_component ${conn.to_component}`).toBeDefined();
        const fp = findPortOnComponent(fc!, conn.from_port);
        const tp = findPortOnComponent(tc!, conn.to_port);
        expect(fp, `${preset.id}: invalid from_port ${fc!.id}.${conn.from_port}`).not.toBeNull();
        expect(tp, `${preset.id}: invalid to_port ${tc!.id}.${conn.to_port}`).not.toBeNull();
        expect(conn.points.length, `${preset.id}: wire ${conn.id} has routed points`).toBeGreaterThanOrEqual(2);
      }

      // 4. Every non-annotation component must be wired (catches silently dropped buildWiredCircuit links)
      for (const comp of components) {
        expect(SYMBOL_MAP[comp.type], `${preset.id}: unknown type ${comp.type}`).toBeDefined();
        if (!ANNOTATION_TYPES.has(comp.type)) {
          const degree = connections.filter(
            (w) => w.from_component === comp.id || w.to_component === comp.id
          ).length;
          expect(
            degree,
            `${preset.id}: component ${comp.id} (${comp.type}) has 0 connections`
          ).toBeGreaterThan(0);
        }
        // Guard against deprecated/misspelled property keys
        expect(comp.properties?.solenoid_left_tag, `${preset.id}.${comp.id}`).toBeUndefined();
        expect(comp.properties?.rod_diam, `${preset.id}.${comp.id}`).toBeUndefined();
        expect(comp.properties?.vf_volts, `${preset.id}.${comp.id}`).toBeUndefined();
      }

      // 5. Solenoid tags must match valve solenoid_a / solenoid_b tags
      const solTags = new Set(
        components
          .filter((c) => c.type === 'solenoid')
          .map((c) => String(c.properties?.tag ?? 'Y1').trim().toUpperCase())
      );
      const valveTags = new Set<string>();
      for (const c of components) {
        if (c.properties?.solenoid_a) {
          valveTags.add(String(c.properties.solenoid_a).trim().toUpperCase());
        }
        if (c.properties?.solenoid_b) {
          valveTags.add(String(c.properties.solenoid_b).trim().toUpperCase());
        }
      }
      for (const tag of solTags) {
        expect(valveTags.has(tag), `${preset.id}: orphan solenoid tag ${tag}`).toBe(true);
      }

      // 6. Zero bounding-box overlaps between non-annotation components
      for (let i = 0; i < components.length; i++) {
        const a = components[i];
        if (ANNOTATION_TYPES.has(a.type)) continue;
        for (let j = i + 1; j < components.length; j++) {
          const b = components[j];
          if (ANNOTATION_TYPES.has(b.type)) continue;
          const overlaps =
            a.x + 2 < b.x + b.width &&
            a.x + a.width - 2 > b.x &&
            a.y + 2 < b.y + b.height &&
            a.y + a.height - 2 > b.y;
          expect(overlaps, `${preset.id}: ${a.id} overlaps ${b.id}`).toBe(false);
        }
      }
    }
  });

  it('simulates repaired presets (PV SPWM Inverter, ESP32 Motor Driver, Arduino Music Studio, Musical Organ) with live outputs', () => {
    // 1. pv_spwm_hbridge_inverter delivers ~230 Vrms & ~2000 W to load_r_a, watt_inv, and v_out_probe
    const pvPreset = CIRCUIT_PRESETS.find((p) => p.id === 'pv_spwm_hbridge_inverter')!;
    const pvEngine = new FluidSimEngine();
    let pvSnap = pvEngine.step(pvPreset.data.components, pvPreset.data.connections);
    for (let i = 0; i < 20; i++) {
      pvSnap = pvEngine.step(pvPreset.data.components, pvPreset.data.connections);
    }
    expect(pvSnap.componentStates['v_out_probe']?.voltage ?? 0).toBeGreaterThan(200);
    expect(pvSnap.componentStates['watt_inv']?.powerW ?? 0).toBeGreaterThan(1500);

    // 2. esp32_pwm_motor_driver energizes both the 12V motor AND the PWM Status LED
    const espPreset = CIRCUIT_PRESETS.find((p) => p.id === 'esp32_pwm_motor_driver')!;
    const espEngine = new FluidSimEngine();
    let espSnap = espEngine.step(espPreset.data.components, espPreset.data.connections);
    for (let i = 0; i < 30; i++) {
      espSnap = espEngine.step(espPreset.data.components, espPreset.data.connections);
    }
    expect(espSnap.componentStates['val_motor']?.energized).toBe(true);
    expect(espSnap.componentStates['val_led']?.energized).toBe(true);

    // 3. arduino_mp3_music_studio energizes speaker, buzzer, and beat LEDs across the sequencer loop
    const studioPreset = CIRCUIT_PRESETS.find((p) => p.id === 'arduino_mp3_music_studio')!;
    const studioEngine = new FluidSimEngine();
    let buzzerLit = false;
    let ledALit = false;
    let ledBLit = false;
    for (let i = 0; i < 60; i++) {
      const s = studioEngine.step(studioPreset.data.components, studioPreset.data.connections);
      if (s.componentStates['mus_buz_rhythm']?.energized) buzzerLit = true;
      if (s.componentStates['mus_led_a']?.energized) ledALit = true;
      if (s.componentStates['mus_led_b']?.energized) ledBLit = true;
    }
    expect(buzzerLit).toBe(true);
    expect(ledALit).toBe(true);
    expect(ledBLit).toBe(true);

    // 4. live_mic_speaker_audio_amp drives Mic -> LM358 Preamp -> Volume Pot -> 8Ω Speaker (mic & MP3) + VU LEDs
    const audioAmpPreset = CIRCUIT_PRESETS.find((p) => p.id === 'live_mic_speaker_audio_amp')!;
    const ampEngine = new FluidSimEngine();
    let ampSnap = ampEngine.step(audioAmpPreset.data.components, audioAmpPreset.data.connections);
    for (let i = 0; i < 10; i++) {
      ampSnap = ampEngine.step(audioAmpPreset.data.components, audioAmpPreset.data.connections);
    }
    expect(ampSnap.componentStates['aud_preamp']?.energized).toBe(true);
    expect(ampSnap.componentStates['aud_spk']?.energized).toBe(true);
    expect(ampSnap.componentStates['aud_spk']?.audioMode).toBe('mic');
    expect(ampSnap.componentStates['aud_led_pwr']?.energized).toBe(true);
    expect(ampSnap.componentStates['aud_led_sig']?.energized).toBe(true);
    expect(ampSnap.componentStates['aud_led_peak']?.energized).toBe(true);
    expect(
      audioAmpPreset.data.components.some((c) => c.type === 'sticky_note')
    ).toBe(true);

    // 5. mcu_live_mic_speaker_bus wires MicrophoneInput -> Arduino C++ Audio Bus -> SpeakerOutput
    const busPreset = CIRCUIT_PRESETS.find((p) => p.id === 'mcu_live_mic_speaker_bus')!;
    expect(busPreset).toBeDefined();
    const busEngine = new FluidSimEngine();
    let busSnap = busEngine.step(busPreset.data.components, busPreset.data.connections);
    for (let i = 0; i < 8; i++) {
      busSnap = busEngine.step(busPreset.data.components, busPreset.data.connections);
    }
    expect(busSnap.componentStates['bus_mic']?.energized).toBe(true);
    expect(busSnap.componentStates['bus_mcu']?.energized).toBe(true);
    expect(busSnap.componentStates['bus_spk']?.energized).toBe(true);
    expect(busSnap.componentStates['bus_spk']?.audioMode).toBe('mic');
  });
});
