import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  VirtualInstrumentModal,
  computeBodeResponseCurve,
  isGraphCapableComponent,
  synthesizeOscillatorWaveform,
} from '../components/VirtualInstrumentModal';
import { PropertiesPanel } from '../components/PropertiesPanel';
import { SYMBOL_MAP } from '../symbols/catalog';
import { CircuitComponent, ComponentSimState } from '../types/circuit';

const noop = () => {};

function makeComp(
  id: string,
  type: string,
  properties: Record<string, number | string | boolean> = {}
): CircuitComponent {
  const def = SYMBOL_MAP[type];
  if (!def) throw new Error(`Unknown type ${type}`);
  const [width, height] = def.defaultSize ?? [80, 60];
  return {
    id,
    type,
    name: id,
    x: 100,
    y: 100,
    width,
    height,
    rotation: 0,
    properties: { ...def.defaults, ...properties },
  };
}

describe('Virtual Instrument Inside-Graph & Oscillator Inspection', () => {
  it('recognizes XBP1, XSC1, XFG1, XLA1, XWG1, XFC1, and oscillators as graph-capable', () => {
    for (const t of [
      'bode_plotter',
      'oscilloscope_2ch',
      'function_generator',
      'logic_analyzer',
      'word_generator',
      'frequency_counter',
      'ne555_timer',
      'crystal_osc',
      'clock_generator',
      'ac_source',
    ]) {
      expect(isGraphCapableComponent(t)).toBe(true);
    }
    expect(isGraphCapableComponent('resistor')).toBe(false);
  });

  it('computes accurate Bode Magnitude (dB) & Phase (°) curve for XBP1 with RC / Op-Amp circuit', () => {
    const xbp = makeComp('XBP1', 'bode_plotter', {
      f_start_hz: 10,
      f_stop_hz: 100000,
      mode: 'magnitude',
    });
    const xfg = makeComp('XFG1', 'function_generator', { freq_hz: 100 });
    const r1 = makeComp('R1', 'resistor', { resistance: 1000 });
    const c1 = makeComp('C1', 'capacitor', { capacitance: 1 }); // 1uF -> fc = 1/(2*pi*1000*1e-6) = 159.15 Hz
    const opamp = makeComp('U1', 'opamp_741', { gain: 4 });

    const bode = computeBodeResponseCurve(
      xbp,
      { measuredValue: 12.04, energized: true, portPressures: {} } as ComponentSimState,
      [xbp, xfg, r1, c1, opamp],
      80
    );

    expect(bode.points.length).toBe(81);
    expect(bode.cutoffHz).toBeCloseTo(159.15, 0);
    // Passband gain > roll-off gain at 100 kHz
    expect(bode.points[0].magDb).toBeGreaterThan(bode.points[80].magDb + 30);
    // Phase lags from near 0 deg to negative degrees
    expect(bode.points[0].phaseDeg).toBeGreaterThan(-10);
    expect(bode.points[80].phaseDeg).toBeLessThan(-90);
  });

  it('synthesizes multi-cycle waveforms for XFG1 and NE555 timer (including Vc capacitor curve)', () => {
    const xfg = makeComp('XFG1', 'function_generator', {
      waveform: 'square',
      freq_hz: 500,
      amplitude_v: 5,
      offset_v: 2,
      duty_pct: 25,
    });
    const synthXfg = synthesizeOscillatorWaveform(xfg, undefined, 100);
    expect(synthXfg.freqHz).toBe(500);
    expect(synthXfg.periodMs).toBeCloseTo(2, 3);
    expect(synthXfg.vPeakPos).toBeCloseTo(7, 2);
    expect(synthXfg.vPeakNeg).toBeCloseTo(-3, 2);

    const timer555 = makeComp('U555', 'ne555_timer', {
      r1_ohm: 1000,
      r2_ohm: 10000,
      c_uf: 10,
      vcc: 9,
    });
    const synth555 = synthesizeOscillatorWaveform(timer555, undefined, 100);
    expect(synth555.auxLabel).toContain('V_C');
    expect(synth555.samples.every((s) => typeof s.vAux === 'number')).toBe(true);
    expect(synth555.freqHz).toBeCloseTo(1.44 / ((1000 + 20000) * 10e-6), 2);
  });

  it('renders VirtualInstrumentModal front panels for XBP1, XSC1, XFG1, and XLA1', () => {
    const xbp = makeComp('XBP1', 'bode_plotter', { f_start_hz: 10, f_stop_hz: 100000 });
    const xsc = makeComp('XSC1', 'oscilloscope_2ch', { timebase_ms: 5, ch1_scale_v: 2, ch2_scale_v: 5 });
    const xfg = makeComp('XFG1', 'function_generator', { freq_hz: 1000, waveform: 'sine' });
    const xla = makeComp('XLA1', 'logic_analyzer');
    const comps = [xbp, xsc, xfg, xla];
    const states: Record<string, ComponentSimState> = {
      XBP1: { measuredValue: 12.04, energized: true, portPressures: {}, portVoltages: { 'IN+': 1, 'IN-': 0, 'OUT+': 4, 'OUT-': 0 } },
      XSC1: { energized: true, portPressures: {}, portVoltages: { CH1: 1.5, CH2: 6.0 } },
      XFG1: { voltage: 3.5, instantVoltage: 3.5, energized: true, portPressures: {} },
      XLA1: { count: 10, energized: true, portPressures: {} },
    };

    const htmlBode = renderToStaticMarkup(
      React.createElement(VirtualInstrumentModal, {
        isOpen: true,
        onClose: noop,
        selectedCompId: 'XBP1',
        onSelectCompId: noop,
        components: comps,
        connections: [],
        componentStates: states,
        telemetrySeries: [],
        onUpdateProperty: noop,
      })
    );
    expect(htmlBode).toContain('data-testid="virtual-instrument-bode-plotter"');
    expect(htmlBode).toContain('data-testid="bode-plotter-svg"');
    expect(htmlBode).toContain('data-testid="instrument-tab-XSC1"');
    expect(htmlBode).toContain('data-testid="instrument-tab-XFG1"');

    const htmlScope = renderToStaticMarkup(
      React.createElement(VirtualInstrumentModal, {
        isOpen: true,
        onClose: noop,
        selectedCompId: 'XSC1',
        onSelectCompId: noop,
        components: comps,
        connections: [],
        componentStates: states,
        telemetrySeries: [],
        onUpdateProperty: noop,
      })
    );
    expect(htmlScope).toContain('data-testid="virtual-instrument-oscilloscope-2ch"');
    expect(htmlScope).toContain('data-testid="oscilloscope-2ch-svg"');

    const htmlGen = renderToStaticMarkup(
      React.createElement(VirtualInstrumentModal, {
        isOpen: true,
        onClose: noop,
        selectedCompId: 'XFG1',
        onSelectCompId: noop,
        components: comps,
        connections: [],
        componentStates: states,
        telemetrySeries: [],
        onUpdateProperty: noop,
      })
    );
    expect(htmlGen).toContain('data-testid="virtual-instrument-oscillator"');
    expect(htmlGen).toContain('data-testid="oscillator-waveform-svg"');

    const htmlLogic = renderToStaticMarkup(
      React.createElement(VirtualInstrumentModal, {
        isOpen: true,
        onClose: noop,
        selectedCompId: 'XLA1',
        onSelectCompId: noop,
        components: comps,
        connections: [],
        componentStates: states,
        telemetrySeries: [],
        onUpdateProperty: noop,
      })
    );
    expect(htmlLogic).toContain('data-testid="virtual-instrument-logic-analyzer"');
    expect(htmlLogic).toContain('data-testid="logic-analyzer-timing-svg"');
  });

  it('shows inline inside-graph preview & Front Panel button in PropertiesPanel for XBP1, XSC1, XFG1, and oscillators even before simulation starts', () => {
    for (const comp of [
      makeComp('XBP1', 'bode_plotter'),
      makeComp('XSC1', 'oscilloscope_2ch'),
      makeComp('XFG1', 'function_generator', { waveform: 'triangle', freq_hz: 250 }),
      makeComp('U555', 'ne555_timer'),
    ]) {
      const html = renderToStaticMarkup(
        React.createElement(PropertiesPanel, {
          component: comp,
          connection: null,
          allComponents: [comp],
          simState: undefined,
          simRunning: false,
          onUpdateField: noop,
          onUpdateProperty: noop,
          onUpdateProperties: noop,
          onToggleActuation: noop,
          onOpenInstrumentGraph: noop,
          onRotate: noop,
          onDelete: noop,
        })
      );
      expect(html).toContain('data-testid="instrument-inline-waveform-card"');
      expect(html).toContain('data-testid="instrument-inline-waveform-svg"');
      expect(html).toContain('data-testid="instrument-open-front-panel-btn"');
      expect(html).toContain('data-testid="inspector-open-front-panel-btn"');
    }
  });
});
