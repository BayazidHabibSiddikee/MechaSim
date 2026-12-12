import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { SymbolGraphic } from '../symbols/renderer';
import { SYMBOL_MAP, ELECTRICAL_TYPES, isActuatable } from '../symbols/catalog';
import { solveElectricalAndDigital } from '../engine/electricalSolver';
import { audioStreamBus } from '../engine/audioStreamBus';
import {
  FluidSimEngine,
  applyMasterLightingResetToComponents,
  applyMasterLightingResetToSnapshot,
} from '../engine/simulation';
import { extractActiveSounders, soundFX } from '../utils/sound';
import type {
  CircuitComponent,
  CircuitConnection,
  ComponentSimState,
  SimulationSnapshot,
} from '../types/circuit';

describe('Component Visuals, Pin Leads & Arduino MP3 / Live Mic-to-Speaker Audio', () => {
  it('renders universal port-lead bridges and detailed sensor/speaker symbols without gaps', () => {
    const typesToVerify = [
      'mcu_arduino',
      'sound_mic_sensor',
      'microphone_input',
      'speaker_8ohm',
      'speaker_output',
      'buzzer',
      'rotary_encoder',
      'joystick_2axis',
      'dht11_sensor',
    ] as const;

    for (const type of typesToVerify) {
      const def = SYMBOL_MAP[type];
      expect(def).toBeDefined();
      const [w, h] = def.defaultSize ?? [80, 60];
      const markup = renderToStaticMarkup(
        React.createElement(
          'svg',
          null,
          React.createElement(SymbolGraphic, {
            type,
            width: w,
            height: h,
          }),
        ),
      );
      expect(markup).toContain(`data-testid="symbol-port-lead-bridges-${type}"`);
      expect(markup).not.toContain('NaN');
    }

    const micDef = SYMBOL_MAP['sound_mic_sensor'];
    const [micW, micH] = micDef.defaultSize ?? [70, 44];
    const micMarkup = renderToStaticMarkup(
      React.createElement(
        'svg',
        null,
        React.createElement(SymbolGraphic, {
          type: 'sound_mic_sensor',
          width: micW,
          height: micH,
          simState: { portPressures: {}, energized: true, voltage: 3.8 },
        }),
      ),
    );
    expect(micMarkup).toContain('MIC1');
    expect(micMarkup).toContain('dB');

    const speakerDef = SYMBOL_MAP['speaker_8ohm'];
    const [spkW, spkH] = speakerDef.defaultSize ?? [60, 60];
    const speakerMarkup = renderToStaticMarkup(
      React.createElement(
        'svg',
        null,
        React.createElement(SymbolGraphic, {
          type: 'speaker_8ohm',
          width: spkW,
          height: spkH,
          simState: {
            portPressures: {},
            energized: true,
            audioMode: 'mp3',
            audioTrackName: 'synthwave.mp3',
            freqHz: 440,
          },
        }),
      ),
    );
    expect(speakerMarkup).toContain('MP3');
  });

  it('routes an uploaded MP3 on an Arduino pin to an 8-ohm speaker and energizes the wire flow', () => {
    const components: CircuitComponent[] = [
      {
        id: 'mcu1',
        type: 'mcu_arduino',
        name: 'U1',
        x: 100,
        y: 100,
        width: 140,
        height: 160,
        rotation: 0,
        properties: {
          logic_voltage: 5,
          audio_track_name: 'beetlejuice_theme.mp3',
          audio_playing: true,
          audio_pin: 'D8',
        },
      },
      {
        id: 'spk1',
        type: 'speaker_8ohm',
        name: 'SPK1',
        x: 340,
        y: 100,
        width: 60,
        height: 60,
        rotation: 0,
        properties: {
          impedance_ohm: 8,
          rated_power_w: 0.5,
          tone_freq_hz: 440,
        },
      },
    ];

    const connections: CircuitConnection[] = [
      {
        id: 'w_sig',
        from_component: 'mcu1',
        from_port: 'D8',
        to_component: 'spk1',
        to_port: '+',
        points: [],
      },
      {
        id: 'w_gnd',
        from_component: 'spk1',
        from_port: '-',
        to_component: 'mcu1',
        to_port: 'GND',
        points: [],
      },
    ];

    const compMap = new Map(components.map((c) => [c.id, c]));
    const compStates: Record<string, ComponentSimState> = {
      mcu1: { portPressures: {} },
      spk1: { portPressures: {} },
    };
    const connStates: SimulationSnapshot['connectionStates'] = {};

    solveElectricalAndDigital(components, connections, compMap, compStates, connStates, 0.05);

    const spkState = compStates['spk1'];
    expect(spkState).toBeDefined();
    expect(spkState.energized).toBe(true);
    expect(spkState.audioMode).toBe('mp3');
    expect(spkState.audioSourceCompId).toBe('mcu1');
    expect(spkState.audioTrackName).toBe('beetlejuice_theme.mp3');
    expect(connStates['w_sig']?.energized).toBe(true);
    expect(connStates['w_sig']?.flowing).toBe(true);
    expect(Math.abs(connStates['w_sig']?.currentA ?? 0)).toBeGreaterThan(0.01);

    const snapshot: SimulationSnapshot = {
      time: 0.05,
      componentStates: compStates,
      connectionStates: connStates,
    };
    const sounders = extractActiveSounders(snapshot, components);
    expect(sounders).toHaveLength(1);
    expect(sounders[0].id).toBe('spk1');
    expect(sounders[0].audioMode).toBe('mp3');
    expect(sounders[0].audioSourceCompId).toBe('mcu1');
  });

  it('routes a live microphone sensor directly to a speaker in mic mode', () => {
    const components: CircuitComponent[] = [
      {
        id: 'mic1',
        type: 'sound_mic_sensor',
        name: 'MIC1',
        x: 80,
        y: 100,
        width: 70,
        height: 44,
        rotation: 0,
        properties: {
          mic_live: true,
          sound_db: 78,
          sound_threshold_db: 60,
        },
      },
      {
        id: 'spk1',
        type: 'speaker_8ohm',
        name: 'SPK1',
        x: 260,
        y: 100,
        width: 60,
        height: 60,
        rotation: 0,
        properties: {
          impedance_ohm: 8,
          rated_power_w: 0.5,
        },
      },
    ];

    const connections: CircuitConnection[] = [
      {
        id: 'w_out',
        from_component: 'mic1',
        from_port: 'OUT',
        to_component: 'spk1',
        to_port: '+',
        points: [],
      },
      {
        id: 'w_ret',
        from_component: 'spk1',
        from_port: '-',
        to_component: 'mic1',
        to_port: '-',
        points: [],
      },
    ];

    const compMap = new Map(components.map((c) => [c.id, c]));
    const compStates: Record<string, ComponentSimState> = {
      mic1: { portPressures: {} },
      spk1: { portPressures: {} },
    };
    const connStates: SimulationSnapshot['connectionStates'] = {};

    solveElectricalAndDigital(components, connections, compMap, compStates, connStates, 0.05);

    const spkState = compStates['spk1'];
    expect(spkState).toBeDefined();
    expect(spkState.energized).toBe(true);
    expect(spkState.audioMode).toBe('mic');
    expect(spkState.audioSourceCompId).toBe('mic1');
    expect(connStates['w_out']?.energized).toBe(true);

    const snapshot: SimulationSnapshot = {
      time: 0.05,
      componentStates: compStates,
      connectionStates: connStates,
    };
    const sounders = extractActiveSounders(snapshot, components);
    expect(sounders).toHaveLength(1);
    expect(sounders[0].audioMode).toBe('mic');
    expect(sounders[0].audioSourceCompId).toBe('mic1');
  });

  it('renders tightened schematic pin circles and gapless electrical/digital component leads', () => {
    const electricalTypesToCheck = [
      'opamp_lm358',
      'spdt_switch',
      'vcvs_source',
      'vccs_source',
      'ccvs_source',
      'cccs_source',
      'crystal_osc',
      'cap_electrolytic',
      'igbt_transistor',
      'pmos_fet',
      'scr_thyristor',
      'triac_switch',
      'voltage_probe',
      'rgb_led',
      'bldc_motor',
      'vibration_motor',
      'adc_8bit',
      'dac_4bit',
      'mux_4_1',
      'demux_1_4',
      'switch_toggle',
      'relay_contact_no',
      'rail_24v',
    ] as const;

    for (const type of electricalTypesToCheck) {
      const def = SYMBOL_MAP[type];
      expect(def).toBeDefined();
      const [w, h] = def.defaultSize ?? [80, 60];
      const markup = renderToStaticMarkup(
        React.createElement(
          'svg',
          null,
          React.createElement(SymbolGraphic, {
            type,
            width: w,
            height: h,
          }),
        ),
      );
      expect(markup).toContain(`data-testid="symbol-port-lead-bridges-${type}"`);
      expect(markup).not.toContain('NaN');
    }

    // Verify opamp_lm358 input stems match catalog port offsets (0.28 and 0.72 of height=60 -> y=16.8 and y=43.2)
    const opampMarkup = renderToStaticMarkup(
      React.createElement(
        'svg',
        null,
        React.createElement(SymbolGraphic, {
          type: 'opamp_lm358',
          width: 70,
          height: 60,
        }),
      ),
    );
    expect(opampMarkup).toContain(`y1="${60 * 0.28}"`);
    expect(opampMarkup).toContain(`y1="${60 * 0.72}"`);

    // Verify spdt_switch output stems match catalog port offsets (0.28 and 0.72 of height=48 -> y=13.44 and y=34.56) and tightened r="1.8" contact circles
    const spdtMarkup = renderToStaticMarkup(
      React.createElement(
        'svg',
        null,
        React.createElement(SymbolGraphic, {
          type: 'spdt_switch',
          width: 64,
          height: 48,
        }),
      ),
    );
    expect(spdtMarkup).toContain('r="1.8"');
    expect(spdtMarkup).toContain(`y1="${48 * 0.28}"`);

    // Verify switch_toggle contact pivot circles are tightened to r="2.1"
    const toggleMarkup = renderToStaticMarkup(
      React.createElement(
        'svg',
        null,
        React.createElement(SymbolGraphic, {
          type: 'switch_toggle',
          width: 60,
          height: 40,
        }),
      ),
    );
    expect(toggleMarkup).toContain('r="2.1"');

    // Verify MCU PCB header pads are tightened to r="1.35"
    const mcuMarkup = renderToStaticMarkup(
      React.createElement(
        'svg',
        null,
        React.createElement(SymbolGraphic, {
          type: 'mcu_arduino',
          width: 140,
          height: 160,
        }),
      ),
    );
    expect(mcuMarkup).toContain('r="1.35"');
  });

  it('streams live PCM audio from MicrophoneInput through Arduino C++ audioStreamBus to SpeakerOutput', () => {
    audioStreamBus.reset();

    const engine = new FluidSimEngine();
    const components: CircuitComponent[] = [
      {
        id: 'mic_bus',
        type: 'microphone_input',
        name: 'MIC_IN',
        x: 40,
        y: 120,
        width: 104,
        height: 74,
        rotation: 0,
        properties: { ...SYMBOL_MAP.microphone_input.defaults, mic_live: true },
      },
      {
        id: 'mcu1',
        type: 'mcu_arduino',
        name: 'U1',
        x: 200,
        y: 100,
        width: 148,
        height: 168,
        rotation: 0,
        properties: {
          mode: 'firmware',
          auto_power: true,
          logic_voltage: 5,
          uploaded_firmware: `
int pcm = 0;
int lvl = 0;
void setup() {
  pinMode(D2, INPUT);
  pinMode(D9, OUTPUT);
  pinMode(D13, OUTPUT);
}
void loop() {
  pcm = audioRead(A0);
  lvl = audioLevel(D2);
  audioPassthrough(D2, D9, 1);
  digitalWrite(D13, lvl >= 55);
}
`,
        },
      },
      {
        id: 'spk_bus',
        type: 'speaker_output',
        name: 'SPK_OUT',
        x: 420,
        y: 120,
        width: 100,
        height: 78,
        rotation: 0,
        properties: { ...SYMBOL_MAP.speaker_output.defaults },
      },
      {
        id: 'gnd1',
        type: 'ground',
        name: 'GND',
        x: 260,
        y: 310,
        width: 48,
        height: 48,
        rotation: 0,
        properties: {},
      },
    ];

    const connections: CircuitConnection[] = [
      { id: 'c1', from_component: 'mcu1', from_port: '5V', to_component: 'mic_bus', to_port: 'VCC', points: [] },
      { id: 'c2', from_component: 'mic_bus', from_port: 'GND', to_component: 'gnd1', to_port: 'G', points: [] },
      { id: 'c3', from_component: 'mic_bus', from_port: 'OUT', to_component: 'mcu1', to_port: 'A0', points: [] },
      { id: 'c4', from_component: 'mic_bus', from_port: 'BUS', to_component: 'mcu1', to_port: 'D2', points: [] },
      { id: 'c5', from_component: 'mcu1', from_port: 'D9', to_component: 'spk_bus', to_port: 'IN+', points: [] },
      { id: 'c6', from_component: 'mcu1', from_port: 'D9', to_component: 'spk_bus', to_port: 'BUS', points: [] },
      { id: 'c7', from_component: 'spk_bus', from_port: 'IN-', to_component: 'gnd1', to_port: 'G', points: [] },
      { id: 'c8', from_component: 'mcu1', from_port: 'GND', to_component: 'gnd1', to_port: 'G', points: [] },
    ];

    // Push live hardware PCM sine frame onto audioStreamBus
    const pcmFrame = Float32Array.from({ length: 64 }, (_, i) => 0.45 * Math.sin((2 * Math.PI * i) / 16));
    audioStreamBus.pushMicFrame('mic_bus', pcmFrame, { sampleRateHz: 16000, hardwareActive: true });

    let snap = engine.step(components, connections);
    for (let i = 0; i < 6; i++) {
      snap = engine.step(components, connections);
    }

    const mcuVars = snap.componentStates.mcu1?.mcuMemory?.vars;
    expect(mcuVars?.lvl).toBeGreaterThanOrEqual(70);
    expect(snap.componentStates.mcu1?.plcOutputs?.D13).toBe(true);

    const spkState = snap.componentStates.spk_bus;
    expect(spkState?.energized).toBe(true);
    expect(spkState?.audioMode).toBe('mic');
    expect(spkState?.audioSourceCompId).toBe('mic_bus');

    const spkStream = audioStreamBus.getSpeakerStream('spk_bus');
    expect(spkStream?.active).toBe(true);
    expect(spkStream?.rms ?? 0).toBeGreaterThan(0.1);
    expect(spkStream?.passthroughMicCompId).toBe('mic_bus');

    const sounders = extractActiveSounders(snap, components);
    expect(sounders.some((s) => s.id === 'spk_bus' && s.type === 'speaker_output' && s.audioMode === 'mic')).toBe(true);

    audioStreamBus.reset();
  });

  it('defaults ambient working music to OFF and never fakes active hardware mic when browser mic API is unavailable or denied', async () => {
    audioStreamBus.reset();
    // Unsolicited background music must be OFF by default so it never plays instead of live mic audio
    expect(soundFX.musicEnabled).toBe(false);

    // Without allowSyntheticFallback, headless / denied permission must return active: false
    const res = await soundFX.startLiveMicrophone('mic_perm_test');
    expect(res.active).toBe(false);
    expect(res.mode === 'unavailable' || res.mode === 'denied').toBe(true);
    expect(soundFX.isLiveMicrophoneActive('mic_perm_test')).toBe(false);
    expect(audioStreamBus.getMicPermissionStatus().status === 'unavailable' || audioStreamBus.getMicPermissionStatus().status === 'denied').toBe(true);
    audioStreamBus.reset();
  });

  it('turns OFF all light, LED, lamp, sensor glow aura, and wire halo effects when simulation is stopped', async () => {
    const { CircuitCanvas } = await import('../components/CircuitCanvas');
    const components: CircuitComponent[] = [
      {
        id: 'dc1',
        type: 'dc_supply',
        name: 'PS1',
        x: 40,
        y: 80,
        width: 60,
        height: 60,
        rotation: 0,
        properties: { voltage: 24 },
      },
      {
        id: 'led1',
        type: 'led_indicator',
        name: 'D1',
        x: 180,
        y: 80,
        width: 60,
        height: 44,
        rotation: 0,
        properties: { color: 'emerald' },
      },
      {
        id: 'lamp1',
        type: 'lamp',
        name: 'H1',
        x: 280,
        y: 80,
        width: 56,
        height: 56,
        rotation: 0,
        properties: {},
      },
      {
        id: 's1',
        type: 'inductive_sensor',
        name: 'B1',
        x: 180,
        y: 180,
        width: 72,
        height: 44,
        rotation: 0,
        properties: { sensing_range_mm: 8, target_distance_mm: 2, output_type: 'PNP', contact_mode: 'NO' },
      },
      {
        id: 'mcu1',
        type: 'mcu_arduino',
        name: 'U1',
        x: 360,
        y: 180,
        width: 148,
        height: 168,
        rotation: 0,
        properties: { ...SYMBOL_MAP.mcu_arduino.defaults },
      },
      {
        id: 'plc1',
        type: 'plc_8i8o',
        name: 'PLC1',
        x: 540,
        y: 180,
        width: 240,
        height: 100,
        rotation: 0,
        properties: { ...SYMBOL_MAP.plc_8i8o.defaults },
      },
      {
        id: 'mic1',
        type: 'microphone_input',
        name: 'MIC1',
        x: 40,
        y: 220,
        width: 104,
        height: 74,
        rotation: 0,
        properties: { ...SYMBOL_MAP.microphone_input.defaults, mic_live: true },
      },
      {
        id: 'gnd1',
        type: 'ground',
        name: 'GND',
        x: 280,
        y: 340,
        width: 48,
        height: 48,
        rotation: 0,
        properties: {},
      },
    ];

    const connections: CircuitConnection[] = [
      { id: 'w_led', from_component: 'dc1', from_port: '+', to_component: 'led1', to_port: 'A', points: [{ x: 100, y: 100 }, { x: 180, y: 102 }] },
      { id: 'w_lamp', from_component: 'led1', from_port: 'K', to_component: 'lamp1', to_port: '1', points: [{ x: 240, y: 102 }, { x: 280, y: 108 }] },
      { id: 'w_sns_vcc', from_component: 'dc1', from_port: '+', to_component: 's1', to_port: '+', points: [{ x: 100, y: 100 }, { x: 180, y: 191 }] },
      { id: 'w_sns_gnd', from_component: 's1', from_port: '-', to_component: 'gnd1', to_port: 'G', points: [{ x: 180, y: 213 }, { x: 304, y: 340 }] },
      { id: 'w_sns_out', from_component: 's1', from_port: 'OUT', to_component: 'plc1', to_port: 'I0.0', points: [{ x: 252, y: 202 }, { x: 564, y: 180 }] },
    ];

    const energizedState: ComponentSimState = {
      portPressures: {},
      energized: true,
      open: true,
      actuated: true,
      voltage: 24,
      currentA: 0.5,
      ledBrightnessPct: 100,
      plcInputs: { 'I0.0': true },
      plcOutputs: { D13: true, 'Q0.0': true },
      analogValue: 78,
    };

    const snapshot: SimulationSnapshot = {
      time: 2.5,
      componentStates: {
        dc1: { ...energizedState },
        led1: { ...energizedState },
        lamp1: { ...energizedState },
        s1: { ...energizedState },
        mcu1: { ...energizedState },
        plc1: { ...energizedState },
        mic1: { ...energizedState },
      },
      connectionStates: {
        w_led: { domain: 'electrical', pressureBar: 0, flowLpm: 0, currentA: 0.5, currentDirection: 1, energized: true, flowing: true },
        w_lamp: { domain: 'electrical', pressureBar: 0, flowLpm: 0, currentA: 0.5, currentDirection: 1, energized: true, flowing: true },
        w_sns_vcc: { domain: 'electrical', pressureBar: 0, flowLpm: 0, currentA: 0.05, currentDirection: 1, energized: true, flowing: true },
        w_sns_gnd: { domain: 'electrical', pressureBar: 0, flowLpm: 0, currentA: 0.05, currentDirection: -1, energized: true, flowing: true },
        w_sns_out: { domain: 'digital', pressureBar: 0, flowLpm: 0, energized: true, flowing: true },
      },
    };

    const noop = () => {};
    const commonProps = {
      components,
      connections,
      selectedCompId: null,
      selectedConnId: null,
      activeTool: 'select' as const,
      activeSymbolId: null,
      simSnapshot: snapshot,
      simMode: 'electrical' as const,
      zoom: 1,
      pan: { x: 0, y: 0 },
      svgRef: { current: null },
      onZoomChange: noop,
      onPanChange: noop,
      onCursorMove: noop,
      onSelectComp: noop,
      onSelectConn: noop,
      onPlaceSymbol: noop,
      onMoveCompLive: noop,
      onCommitMove: noop,
      onResizeCompLive: noop,
      onCommitResize: noop,
      onCreateWire: noop,
      onDeleteComp: noop,
      onDeleteConn: noop,
      onToggleActuation: noop,
    };

    const runningHtml = renderToStaticMarkup(
      React.createElement(CircuitCanvas, { ...commonProps, simRunning: true }),
    );
    expect(runningHtml).toContain('sensor-glow-aura');
    expect(runningHtml).toContain('sensor-beacon-pulse');
    expect(runningHtml).toContain('wire-intensity-pulse');
    expect(runningHtml).toContain('wire-flow-chevron');
    expect(runningHtml).toContain('wire-electron-dot-w_led');
    expect(runningHtml).toContain('data-current-direction="reverse"');
    expect(runningHtml).toContain('fill="#FDE047"'); // lit lamp
    expect(runningHtml).toContain('data-energized="true"');

    // Stopping simulation (simRunning = false) must turn OFF every light effect even when snapshot remains in memory
    const stoppedHtml = renderToStaticMarkup(
      React.createElement(CircuitCanvas, { ...commonProps, simRunning: false }),
    );
    expect(stoppedHtml).not.toContain('sensor-glow-aura');
    expect(stoppedHtml).not.toContain('sensor-glow-ripple');
    expect(stoppedHtml).not.toContain('sensor-beacon-pulse');
    expect(stoppedHtml).not.toContain('TARGET ·');
    expect(stoppedHtml).not.toContain('wire-intensity-pulse');
    expect(stoppedHtml).not.toContain('wire-flow-chevron');
    expect(stoppedHtml).not.toContain('wire-electron-dot-');
    expect(stoppedHtml).not.toContain('fill="#FDE047"'); // lamp off
    expect(stoppedHtml).not.toContain('LIVE MIC'); // mic live indicator off
    expect(stoppedHtml).not.toContain('fill="#34D399"'); // live mic bars / sensor beacon off
    expect(stoppedHtml).not.toContain('fill="#10B981"'); // LED, MCU PWR, and PLC RUN/IN LEDs off
    expect(stoppedHtml).not.toContain('data-energized="true"');
    expect(stoppedHtml).not.toContain('data-flowing="true"');
    expect(stoppedHtml).toContain('data-energized="false"');

    // Verify individual SymbolGraphic light components turn OFF when simState is undefined (stopped)
    const micRunningSvg = renderToStaticMarkup(
      React.createElement('svg', null, React.createElement(SymbolGraphic, {
        type: 'microphone_input',
        width: 104,
        height: 74,
        properties: { ...SYMBOL_MAP.microphone_input.defaults, mic_live: true },
        simState: energizedState,
      })),
    );
    const micStoppedSvg = renderToStaticMarkup(
      React.createElement('svg', null, React.createElement(SymbolGraphic, {
        type: 'microphone_input',
        width: 104,
        height: 74,
        properties: { ...SYMBOL_MAP.microphone_input.defaults, mic_live: true },
      })),
    );
    expect(micRunningSvg).toContain('fill="#EF4444"');
    expect(micStoppedSvg).not.toContain('fill="#EF4444"');
    expect(micStoppedSvg).not.toContain('fill="#34D399"');

    const ledStoppedSvg = renderToStaticMarkup(
      React.createElement('svg', null, React.createElement(SymbolGraphic, {
        type: 'led_indicator',
        width: 60,
        height: 44,
        properties: { color: 'emerald' },
      })),
    );
    expect(ledStoppedSvg).not.toContain('fill="#10B981"');
    expect(ledStoppedSvg).toContain('fill="#E2E8F0"');

    const mcuStoppedSvg = renderToStaticMarkup(
      React.createElement('svg', null, React.createElement(SymbolGraphic, {
        type: 'mcu_arduino',
        width: 148,
        height: 168,
      })),
    );
    expect(mcuStoppedSvg).not.toContain('fill="#10B981"');

    const plcStoppedSvg = renderToStaticMarkup(
      React.createElement('svg', null, React.createElement(SymbolGraphic, {
        type: 'plc_8i8o',
        width: 240,
        height: 100,
      })),
    );
    expect(plcStoppedSvg).not.toContain('fill="#10B981"');
  });

  it('toggles LightingController on/off to drive lighting circuits and resets all lights immediately on stop via master reset', () => {
    expect(SYMBOL_MAP.lighting_controller).toBeDefined();
    expect(ELECTRICAL_TYPES.has('lighting_controller')).toBe(true);
    expect(isActuatable('lighting_controller')).toBe(true);

    const [lcW, lcH] = SYMBOL_MAP.lighting_controller.defaultSize ?? [112, 76];
    const lcOffSvg = renderToStaticMarkup(
      React.createElement(
        'svg',
        null,
        React.createElement(SymbolGraphic, {
          type: 'lighting_controller',
          width: lcW,
          height: lcH,
          properties: { ...SYMBOL_MAP.lighting_controller.defaults, actuated: false },
        })
      )
    );
    expect(lcOffSvg).toContain('data-testid="symbol-port-lead-bridges-lighting_controller"');
    expect(lcOffSvg).toContain('LIGHT OFF');

    const lcOnSvg = renderToStaticMarkup(
      React.createElement(
        'svg',
        null,
        React.createElement(SymbolGraphic, {
          type: 'lighting_controller',
          width: lcW,
          height: lcH,
          properties: { ...SYMBOL_MAP.lighting_controller.defaults, actuated: true },
          simState: { portPressures: {}, energized: true, actuated: true, ledBrightnessPct: 75 },
        })
      )
    );
    expect(lcOnSvg).toContain('LIGHT ON · 75%');

    const comps: CircuitComponent[] = [
      {
        id: 'sup1',
        type: 'dc_supply',
        name: 'V1',
        x: 40,
        y: 80,
        width: 80,
        height: 60,
        rotation: 0,
        properties: { voltage: 24, running: true },
      },
      {
        id: 'lc1',
        type: 'lighting_controller',
        name: 'LC1',
        x: 200,
        y: 80,
        width: lcW,
        height: lcH,
        rotation: 0,
        properties: { ...SYMBOL_MAP.lighting_controller.defaults, actuated: false },
      },
      {
        id: 'lamp1',
        type: 'lamp',
        name: 'L1',
        x: 400,
        y: 80,
        width: 60,
        height: 60,
        rotation: 0,
        properties: { resistance: 48 },
      },
      {
        id: 'led1',
        type: 'led_indicator',
        name: 'D1',
        x: 400,
        y: 180,
        width: 60,
        height: 44,
        rotation: 0,
        properties: { vf: 2.0, resistance: 220, color: 'emerald' },
      },
    ];

    const conns: CircuitConnection[] = [
      {
        id: 'w1',
        from_component: 'sup1',
        from_port: '+',
        to_component: 'lc1',
        to_port: 'COM',
        points: [{ x: 80, y: 80 }, { x: 312, y: 103 }],
      },
      {
        id: 'w2',
        from_component: 'lc1',
        from_port: 'OUT',
        to_component: 'lamp1',
        to_port: 'A',
        points: [{ x: 312, y: 133 }, { x: 430, y: 80 }],
      },
      {
        id: 'w3',
        from_component: 'lamp1',
        from_port: 'K',
        to_component: 'sup1',
        to_port: '-',
        points: [{ x: 430, y: 140 }, { x: 80, y: 140 }],
      },
      {
        id: 'w4',
        from_component: 'lc1',
        from_port: 'OUT',
        to_component: 'led1',
        to_port: 'A',
        points: [{ x: 312, y: 133 }, { x: 400, y: 202 }],
      },
      {
        id: 'w5',
        from_component: 'led1',
        from_port: 'K',
        to_component: 'sup1',
        to_port: '-',
        points: [{ x: 460, y: 202 }, { x: 80, y: 140 }],
      },
    ];

    const engine = new FluidSimEngine();
    engine.setMode('electrical');

    // Initially OFF
    const offSnap = engine.step(comps, conns);
    expect(offSnap.componentStates.lc1.energized).toBe(false);
    expect(offSnap.componentStates.lamp1.energized).toBe(false);
    expect(offSnap.componentStates.led1.energized).toBe(false);

    // Toggle LightingController ON via FluidSimEngine.computeToggledProperties
    const toggled = FluidSimEngine.computeToggledProperties(comps[1]);
    expect(toggled.nextProps.actuated).toBe(true);
    expect(toggled.label).toBe('LIGHTING ON');

    const compsOn = comps.map((c) => (c.id === 'lc1' ? { ...c, properties: toggled.nextProps } : c));
    const onSnap = engine.step(compsOn, conns);
    expect(onSnap.componentStates.lc1.energized).toBe(true);
    expect(onSnap.componentStates.lc1.ledBrightnessPct).toBe(100);
    expect(onSnap.componentStates.lamp1.energized).toBe(true);
    expect(onSnap.componentStates.lamp1.voltage).toBeCloseTo(24, 1);
    expect(onSnap.componentStates.led1.energized).toBe(true);
    expect(onSnap.componentStates.led1.ledBrightnessPct).toBeGreaterThan(0);

    // Apply Master Reset on simulation stop -> all lights and LightingController immediately OFF
    const resetCompsRes = applyMasterLightingResetToComponents(compsOn);
    expect(resetCompsRes.changed).toBe(true);
    expect(resetCompsRes.resetCount).toBe(1);
    expect(resetCompsRes.components.find((c) => c.id === 'lc1')?.properties.actuated).toBe(false);

    engine.masterResetLights(resetCompsRes.components);
    const resetSnap = applyMasterLightingResetToSnapshot(onSnap, resetCompsRes.components, conns)!;
    expect(resetSnap.componentStates.lc1.energized).toBe(false);
    expect(resetSnap.componentStates.lc1.actuated).toBe(false);
    expect(resetSnap.componentStates.lc1.ledBrightnessPct).toBe(0);
    expect(resetSnap.componentStates.lamp1.energized).toBe(false);
    expect(resetSnap.componentStates.lamp1.voltage).toBe(0);
    expect(resetSnap.componentStates.led1.energized).toBe(false);
    expect(resetSnap.componentStates.led1.ledBrightnessPct).toBe(0);
    expect(resetSnap.connectionStates.w2?.energized).toBe(false);
    expect(resetSnap.connectionStates.w4?.energized).toBe(false);
  });
});



