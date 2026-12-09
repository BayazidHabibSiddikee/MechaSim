import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  MediaInterfaceController,
  SimulationEventBus,
  mediaInterface,
  simulationEventBus,
  type SimulationBusEvent,
} from '../engine/mediaInterface';
import { MediaInterface } from '../components/MediaInterface';
import { McuAudioMapperPanel } from '../components/McuAudioMapperPanel';
import { McuIdeDrawer } from '../components/McuIdeDrawer';
import { CIRCUIT_PRESETS } from '../presets/circuits';
import { FluidSimEngine } from '../engine/simulation';
import { extractActiveSounders, soundFX } from '../utils/sound';
import type { CircuitComponent, SimulationSnapshot } from '../types/circuit';

describe('MediaInterface API, Register/Event MP3 Mapper & Musical Circuits', () => {
  it('registers external audio tracks, configures pin triggers, and emits media:load and media:trigger events on SimulationEventBus', () => {
    const bus = new SimulationEventBus();
    const controller = new MediaInterfaceController(bus);
    const events: SimulationBusEvent[] = [];
    const unsub = bus.onAll((e) => events.push(e));

    const track = controller.registerAudioTrack({
      compId: 'mcu_1',
      trackName: 'alarm_chime.mp3',
      durationSec: 6.4,
      sampleRateHz: 48000,
      triggerMode: 'rising_edge',
      triggerPin: 'D8',
      loop: false,
      volume: 0.9,
    });

    expect(track.compId).toBe('mcu_1');
    expect(track.triggerMode).toBe('rising_edge');
    expect(track.triggerPin).toBe('D8');
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      type: 'media:load',
      compId: 'mcu_1',
      trackName: 'alarm_chime.mp3',
      triggerPin: 'D8',
      triggerMode: 'rising_edge',
    });

    controller.configurePinTrigger('mcu_1', {
      triggerPin: 'D9',
      loop: true,
    });
    expect(controller.getTrack('mcu_1')?.triggerPin).toBe('D9');
    expect(controller.getTrack('mcu_1')?.loop).toBe(true);

    const trig = controller.triggerPlayback('mcu_1', 'play', 1.25, 'spk_1');
    expect(trig).toMatchObject({
      type: 'media:trigger',
      compId: 'mcu_1',
      targetCompId: 'spk_1',
      pin: 'D9',
      action: 'play',
      trackName: 'alarm_chime.mp3',
      reason: 'manual',
    });

    controller.unregisterAudioTrack('mcu_1');
    expect(controller.getTrack('mcu_1')).toBeNull();
    expect(bus.getEventHistory('media:unload')).toHaveLength(1);
    unsub();
  });

  it('detects MCU GPIO rising edges, UART serial commands, and speaker energization across simulation steps', () => {
    const bus = new SimulationEventBus();
    const controller = new MediaInterfaceController(bus);

    const components: CircuitComponent[] = [
      {
        id: 'mcu_1',
        type: 'mcu_arduino',
        name: 'U1',
        x: 100,
        y: 100,
        width: 140,
        height: 160,
        rotation: 0,
        properties: {
          audio_track_name: 'siren_loop.mp3',
          audio_pin: 'D8',
          audio_trigger_mode: 'rising_edge',
        },
      },
      {
        id: 'spk_1',
        type: 'speaker_8ohm',
        name: 'SPK1',
        x: 320,
        y: 100,
        width: 60,
        height: 60,
        rotation: 0,
        properties: {},
      },
    ];

    const snapLow: SimulationSnapshot = {
      time: 0.02,
      componentStates: {
        mcu_1: {
          portPressures: {},
          energized: true,
          portVoltages: { D8: 0 },
          plcOutputs: { D8: false },
        },
        spk_1: {
          portPressures: {},
          energized: false,
          audioSourceCompId: 'mcu_1',
        },
      },
      connectionStates: {},
    };
    controller.evaluateSimulationStep(snapLow, components);

    const snapHigh: SimulationSnapshot = {
      time: 0.04,
      componentStates: {
        mcu_1: {
          portPressures: {},
          energized: true,
          portVoltages: { D8: 5 },
          plcOutputs: { D8: true },
          mcuConsole: ['AUDIO:PLAY'],
          mcuMemory: {
            prevInputs: {},
            toggleStates: {},
            blinkAcc: 0,
            pinModes: { D8: 'OUTPUT' },
            consoleLines: ['AUDIO:PLAY'],
            phase: 'RUN',
          },
        },
        spk_1: {
          portPressures: {},
          energized: true,
          audioMode: 'mp3',
          audioSourceCompId: 'mcu_1',
          audioTrackName: 'siren_loop.mp3',
        },
      },
      connectionStates: {},
    };

    const emittedHigh = controller.evaluateSimulationStep(snapHigh, components);
    const pinEdges = emittedHigh.filter((e) => e.type === 'mcu:pin-edge');
    expect(pinEdges).toHaveLength(1);
    expect(pinEdges[0]).toMatchObject({
      type: 'mcu:pin-edge',
      mcuId: 'mcu_1',
      pin: 'D8',
      edge: 'rising',
      voltage: 5,
    });

    const triggers = emittedHigh.filter((e) => e.type === 'media:trigger');
    expect(triggers.length).toBeGreaterThanOrEqual(2);
    expect(triggers.some((t) => t.type === 'media:trigger' && t.reason === 'rising_edge')).toBe(true);
    expect(triggers.some((t) => t.type === 'media:trigger' && t.reason === 'serial_cmd')).toBe(true);

    const snapStop: SimulationSnapshot = {
      time: 0.06,
      componentStates: {
        mcu_1: {
          portPressures: {},
          energized: true,
          portVoltages: { D8: 0 },
          plcOutputs: { D8: false },
        },
        spk_1: {
          portPressures: {},
          energized: false,
        },
      },
      connectionStates: {},
    };
    const emittedStop = controller.evaluateSimulationStep(snapStop, components);
    expect(
      emittedStop.some((e) => e.type === 'media:trigger' && e.action === 'stop')
    ).toBe(true);
  });

  it('triggers Web Audio MP3 playback when mapped CPU registers, SRAM variables, EEPROM addresses, or simulation events match', () => {
    const bus = new SimulationEventBus();
    const controller = new MediaInterfaceController(bus);

    controller.upsertMappingRule({
      id: 'rule_reg16',
      compId: 'mcu_reg',
      trackName: 'victory_fanfare_8bit.mp3',
      durationSec: 3.2,
      sourceType: 'register',
      targetKey: 'R16',
      comparator: 'eq',
      thresholdValue: 42,
      outputPin: 'D8',
      loop: false,
      volume: 0.9,
      enabled: true,
    });

    controller.upsertMappingRule({
      id: 'rule_var_beat',
      compId: 'mcu_reg',
      trackName: 'bassline_groove_loop.mp3',
      durationSec: 6.0,
      sourceType: 'sram_var',
      targetKey: 'beatStep',
      comparator: 'gte',
      thresholdValue: 2,
      outputPin: 'D9',
      loop: false,
      volume: 0.85,
      enabled: true,
    });

    controller.upsertMappingRule({
      id: 'rule_sim_start',
      compId: 'mcu_reg',
      trackName: 'cyberpunk_synth_arp.mp3',
      durationSec: 4.8,
      sourceType: 'sim_event',
      targetKey: 'sim:started',
      comparator: 'eq',
      thresholdValue: 1,
      outputPin: 'D8',
      loop: true,
      volume: 0.88,
      enabled: true,
    });

    const components: CircuitComponent[] = [
      {
        id: 'mcu_reg',
        type: 'mcu_arduino',
        name: 'U1',
        x: 0,
        y: 0,
        width: 140,
        height: 160,
        rotation: 0,
        properties: {},
      },
      {
        id: 'spk_reg',
        type: 'speaker_8ohm',
        name: 'SPK1',
        x: 200,
        y: 0,
        width: 60,
        height: 60,
        rotation: 0,
        properties: {},
      },
    ];

    const regsStep1 = new Array(32).fill(0);
    regsStep1[16] = 10;

    // Step 1: sim started (time=0.02), R16=10, beatStep=0 -> only sim:started rule fires
    const snap1: SimulationSnapshot = {
      time: 0.02,
      componentStates: {
        mcu_reg: {
          portPressures: {},
          energized: true,
          mcuMemory: {
            prevInputs: {},
            toggleStates: {},
            blinkAcc: 0,
            registers: regsStep1,
            vars: { beatStep: 0 },
          },
        },
        spk_reg: {
          portPressures: {},
          energized: true,
          audioSourceCompId: 'mcu_reg',
        },
      },
      connectionStates: {},
    };

    const evts1 = controller.evaluateSimulationStep(snap1, components);
    expect(
      evts1.some(
        (e) =>
          e.type === 'media:trigger' &&
          e.ruleId === 'rule_sim_start' &&
          e.reason === 'sim_event'
      )
    ).toBe(true);

    // Step 2: R16 becomes 42 and beatStep becomes 2 -> both register and SRAM var rules fire
    const regsStep2 = new Array(32).fill(0);
    regsStep2[16] = 42;
    const snap2: SimulationSnapshot = {
      time: 0.04,
      componentStates: {
        mcu_reg: {
          portPressures: {},
          energized: true,
          mcuMemory: {
            prevInputs: {},
            toggleStates: {},
            blinkAcc: 0,
            registers: regsStep2,
            vars: { beatStep: 2 },
          },
        },
        spk_reg: {
          portPressures: {},
          energized: true,
          audioSourceCompId: 'mcu_reg',
        },
      },
      connectionStates: {},
    };

    const evts2 = controller.evaluateSimulationStep(snap2, components);
    expect(
      evts2.some(
        (e) =>
          e.type === 'media:trigger' &&
          e.ruleId === 'rule_reg16' &&
          e.reason === 'register_match' &&
          e.trackName === 'victory_fanfare_8bit.mp3'
      )
    ).toBe(true);
    expect(
      evts2.some(
        (e) =>
          e.type === 'media:trigger' &&
          e.ruleId === 'rule_var_beat' &&
          e.reason === 'register_match' &&
          e.trackName === 'bassline_groove_loop.mp3'
      )
    ).toBe(true);

    const rulesAfter = controller.getMappingRules('mcu_reg');
    expect(rulesAfter.find((r) => r.id === 'rule_reg16')?.triggerCount).toBe(1);
    expect(rulesAfter.find((r) => r.id === 'rule_var_beat')?.triggerCount).toBe(1);
  });

  it('renders McuAudioMapperPanel and McuIdeDrawer Audio & MP3 Mapper tab cleanly via SSR', () => {
    const mcuComponent: CircuitComponent = {
      id: 'mcu_ui',
      type: 'mcu_arduino',
      name: 'U1',
      x: 0,
      y: 0,
      width: 140,
      height: 160,
      rotation: 0,
      properties: {
        audio_track_name: 'robot_voice.mp3',
        audio_pin: 'D8',
        audio_trigger_mode: 'rising_edge',
        audio_playing: true,
        audio_register_mappings: JSON.stringify([
          {
            id: 'r_test_1',
            compId: 'mcu_ui',
            trackName: 'cyberpunk_synth_arp.mp3',
            durationSec: 4.8,
            sourceType: 'register',
            targetKey: 'R16',
            comparator: 'eq',
            thresholdValue: 1,
            outputPin: 'D8',
            loop: false,
            volume: 0.88,
            enabled: true,
            triggerCount: 2,
          },
        ]),
      },
    };

    const mapperMarkup = renderToStaticMarkup(
      React.createElement(McuAudioMapperPanel, {
        component: mcuComponent,
        gpioPins: ['D2', 'D8', 'D9'],
        registerCount: 32,
        onPersistMappings: () => {},
      })
    );
    expect(mapperMarkup).toContain('data-testid="mcu-audio-mapper-panel"');
    expect(mapperMarkup).toContain('data-testid="ide-audio-source-type"');
    expect(mapperMarkup).toContain('data-testid="ide-audio-target-key"');
    expect(mapperMarkup).toContain('data-testid="ide-audio-add-rule-btn"');
    expect(mapperMarkup).toContain('data-testid="ide-audio-rule-row-r_test_1"');
    expect(mapperMarkup).toContain('cyberpunk_synth_arp.mp3');

    const ideMarkup = renderToStaticMarkup(
      React.createElement(McuIdeDrawer, {
        component: mcuComponent,
        simRunning: false,
        onUploadFirmware: () => {},
        onClose: () => {},
      })
    );
    expect(ideMarkup).toContain('data-testid="ide-open-audio-mapper-btn"');
    expect(ideMarkup).toContain('data-testid="ide-bottom-tab-audio"');
    expect(ideMarkup).toContain('Audio &amp; MP3 Mapper');

    const mediaPropsMarkup = renderToStaticMarkup(
      React.createElement(MediaInterface, {
        component: mcuComponent,
        gpioPins: ['D2', 'D3', 'D8', 'D9'],
        mode: 'mcu',
        onUpdateProperty: () => {},
        onUpdateProperties: () => {},
      })
    );
    expect(mediaPropsMarkup).toContain('data-testid="media-interface-panel"');
    soundFX.clearComponentAudioFile('mcu_ui');
  });

  it('builds and simulates the musical circuit presets (arduino_mp3_music_studio and live_mic_speaker_audio_amp)', () => {
    const studioPreset = CIRCUIT_PRESETS.find((p) => p.id === 'arduino_mp3_music_studio');
    const audioAmpPreset = CIRCUIT_PRESETS.find((p) => p.id === 'live_mic_speaker_audio_amp');
    expect(studioPreset).toBeDefined();
    expect(audioAmpPreset).toBeDefined();

    const engine = new FluidSimEngine();
    engine.setMode('electrical');
    const studioSnap = engine.step(
      studioPreset!.data.components,
      studioPreset!.data.connections
    );

    const studioSounders = extractActiveSounders(
      studioSnap,
      studioPreset!.data.components
    );
    expect(studioSounders.length).toBeGreaterThanOrEqual(1);
    expect(studioSounders.some((s) => s.id === 'mus_spk_main' && s.audioMode === 'mp3')).toBe(true);

    simulationEventBus.clearHistory();
    mediaInterface.evaluateSimulationStep(studioSnap, studioPreset!.data.components);
    const rules = mediaInterface.getMappingRules('mus_arduino');
    expect(rules.length).toBe(2);

    // Live Mic -> LM358 Preamp -> Volume Pot -> Mute SW -> 8Ω Speaker routes in 'mic' mode by default
    const ampEngine = new FluidSimEngine();
    ampEngine.setMode('electrical');
    let ampSnap = ampEngine.step(audioAmpPreset!.data.components, audioAmpPreset!.data.connections);
    for (let i = 0; i < 6; i++) {
      ampSnap = ampEngine.step(audioAmpPreset!.data.components, audioAmpPreset!.data.connections);
    }
    const micSounders = extractActiveSounders(ampSnap, audioAmpPreset!.data.components);
    expect(micSounders.some((s) => s.id === 'aud_spk' && s.audioMode === 'mic')).toBe(true);

    // Adding an MP3 file to the 8Ω Speaker immediately switches it to 'mp3' mode
    const withMp3Components = audioAmpPreset!.data.components.map((c) =>
      c.id === 'aud_spk'
        ? { ...c, properties: { ...c.properties, audio_track_name: 'custom_song.mp3', audio_playing: true } }
        : c
    );
    const mp3Snap = ampEngine.step(withMp3Components, audioAmpPreset!.data.connections);
    const mp3Sounders = extractActiveSounders(mp3Snap, withMp3Components);
    expect(mp3Sounders.some((s) => s.id === 'aud_spk' && s.audioMode === 'mp3' && s.audioTrackName === 'custom_song.mp3')).toBe(true);
  });
});
