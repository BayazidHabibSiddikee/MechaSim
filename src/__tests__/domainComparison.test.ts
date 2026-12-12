import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { TelemetryGraph, TelemetryPoint } from '../components/TelemetryGraph';
import { SYMBOL_MAP } from '../symbols/catalog';
import { CircuitComponent } from '../types/circuit';
import { CIRCUIT_PRESETS } from '../presets/circuits';
import { FluidSimEngine } from '../engine/simulation';
import {
  buildCrossDomainOverlaySeries,
  buildDomainComparisonSvg,
  discoverDomainSignals,
  formatDomainComparisonCsv,
  pickDefaultCrossDomainPair,
} from '../utils/domainComparison';

function makeComp(
  id: string,
  type: string,
  name: string,
  properties: Record<string, number | string | boolean> = {}
): CircuitComponent {
  const def = SYMBOL_MAP[type];
  if (!def) throw new Error(`Unknown type ${type}`);
  const [width, height] = def.defaultSize ?? [80, 60];
  return {
    id,
    type,
    name,
    x: 100,
    y: 100,
    width,
    height,
    rotation: 0,
    properties: { ...def.defaults, ...properties },
  };
}

describe('Cross-Domain Telemetry Comparison View', () => {
  it('discovers signals across fluid, electrical, mechanical, and digital domains and auto-pairs cross-domain signals', () => {
    const cyl = makeComp('cyl1', 'cylinder_double', 'Cyl A');
    const pump = makeComp('pump1', 'gear_pump', 'Main Pump');
    const sol = makeComp('sol1', 'solenoid', 'Solenoid Y1');
    const plc = makeComp('plc1', 'plc_8i8o', 'PLC-1');
    const note = makeComp('note1', 'sticky_note', 'Note');

    const history: Record<string, TelemetryPoint[]> = {
      cyl1: [
        { t: 0, pressure: 0, pressureB: 60, flow: 0, positionPct: 0 },
        { t: 0.08, pressure: 75, pressureB: 10, flow: 12, positionPct: 25 },
      ],
      sol1: [
        { t: 0, pressure: 0, flow: 0, voltage: 0, currentA: 0, energized: 0 },
        { t: 0.08, pressure: 0, flow: 0, voltage: 24, currentA: 0.48, energized: 1 },
      ],
      plc1: [
        { t: 0, pressure: 0, flow: 0, energized: 0 },
        { t: 0.08, pressure: 0, flow: 0, energized: 1 },
      ],
    };

    const options = discoverDomainSignals([cyl, pump, sol, plc, note], history);
    expect(options.some((o) => o.compId === 'note1')).toBe(false);
    expect(options.some((o) => o.id === 'cyl1::pressure' && o.domain === 'hydraulic' && o.unit === 'bar')).toBe(true);
    expect(options.some((o) => o.id === 'cyl1::positionPct' && o.domain === 'mechanical' && o.unit === '%')).toBe(true);
    expect(options.some((o) => o.id === 'sol1::voltage' && o.domain === 'electrical' && o.unit === 'V')).toBe(true);
    expect(options.some((o) => o.id === 'plc1::energized' && o.domain === 'digital')).toBe(true);

    const pairFromFluid = pickDefaultCrossDomainPair(options, 'cyl1');
    expect(pairFromFluid.signalAId).toBe('cyl1::pressure');
    expect(pairFromFluid.signalBId).toBe('sol1::voltage');

    const pairFromElec = pickDefaultCrossDomainPair(options, 'sol1');
    expect(pairFromElec.signalAId).toBe('sol1::voltage');
    expect(pairFromElec.signalBId).toBe('cyl1::pressure');
  });

  it('aligns timestamps, normalizes 0-100%, and quantifies Pearson coupling & actuation lag', () => {
    const cyl = makeComp('cyl1', 'cylinder_double', 'Cyl A');
    const sol = makeComp('sol1', 'solenoid', 'Solenoid Y1');

    // Solenoid voltage steps to 24V at t=0.24s; cylinder pressure ramps up 1 step (0.08s) later at t=0.32s
    const solSeries: TelemetryPoint[] = [
      { t: 0.0, pressure: 0, flow: 0, voltage: 0, currentA: 0, energized: 0 },
      { t: 0.08, pressure: 0, flow: 0, voltage: 0, currentA: 0, energized: 0 },
      { t: 0.16, pressure: 0, flow: 0, voltage: 0, currentA: 0, energized: 0 },
      { t: 0.24, pressure: 0, flow: 0, voltage: 24, currentA: 0.5, energized: 1 },
      { t: 0.32, pressure: 0, flow: 0, voltage: 24, currentA: 0.5, energized: 1 },
      { t: 0.4, pressure: 0, flow: 0, voltage: 24, currentA: 0.5, energized: 1 },
      { t: 0.48, pressure: 0, flow: 0, voltage: 24, currentA: 0.5, energized: 1 },
      { t: 0.56, pressure: 0, flow: 0, voltage: 24, currentA: 0.5, energized: 1 },
    ];
    const cylSeries: TelemetryPoint[] = [
      { t: 0.0, pressure: 0, flow: 0, positionPct: 0 },
      { t: 0.08, pressure: 0, flow: 0, positionPct: 0 },
      { t: 0.16, pressure: 0, flow: 0, positionPct: 0 },
      { t: 0.24, pressure: 0, flow: 0, positionPct: 0 },
      { t: 0.32, pressure: 120, flow: 14, positionPct: 20 },
      { t: 0.4, pressure: 120, flow: 14, positionPct: 45 },
      { t: 0.48, pressure: 120, flow: 14, positionPct: 70 },
      { t: 0.56, pressure: 120, flow: 14, positionPct: 95 },
    ];

    const history = { sol1: solSeries, cyl1: cylSeries };
    const options = discoverDomainSignals([sol, cyl], history);
    const sigPressure = options.find((o) => o.id === 'cyl1::pressure')!;
    const sigVoltage = options.find((o) => o.id === 'sol1::voltage')!;
    const sigStroke = options.find((o) => o.id === 'cyl1::positionPct')!;

    const dual = buildCrossDomainOverlaySeries(history, sigVoltage, sigPressure, sigStroke, 'dual');
    expect(dual.rows).toHaveLength(8);
    expect(dual.rows[4].rawA).toBe(24);
    expect(dual.rows[4].rawB).toBe(120);
    expect(dual.rows[4].plotA).toBe(24);
    expect(dual.rows[4].plotB).toBe(120);
    expect(dual.metrics.pearsonR).toBeGreaterThan(0.7);
    expect(dual.metrics.couplingStrength).toBe('Strong');
    // Pressure (B) lags Voltage (A) by +0.08s
    expect(dual.metrics.lagSec).toBeCloseTo(0.08, 2);

    const norm = buildCrossDomainOverlaySeries(history, sigVoltage, sigPressure, null, 'normalized');
    expect(norm.rows[0].plotA).toBe(0);
    expect(norm.rows[0].plotB).toBe(0);
    expect(norm.rows[4].plotA).toBe(100);
    expect(norm.rows[4].plotB).toBe(100);
    // Raw physical values stay preserved for tooltips
    expect(norm.rows[4].rawA).toBe(24);
    expect(norm.rows[4].rawB).toBe(120);

    const csv = formatDomainComparisonCsv(dual.rows, sigVoltage, sigPressure, sigStroke);
    expect(csv).toContain('time_s,"Solenoid Y1 Voltage (V)","Cyl A Port A Pressure (bar)","Cyl A Stroke Position (%)"');
    expect(csv).toContain('0.32,24,120,20');

    const svg = buildDomainComparisonSvg({
      rows: dual.rows,
      signalA: sigVoltage,
      signalB: sigPressure,
      signalC: sigStroke,
      scaleMode: 'dual',
      metrics: dual.metrics,
    });
    expect(svg).toContain('<svg');
    expect(svg).toContain('Cross-Domain Coupling: Solenoid Y1 Voltage vs Cyl A Port A Pressure');
    expect(svg).toContain('Pearson r =');
  });

  it('couples live electro-hydraulic simulation preset data into Domain Comparison traces', () => {
    const preset =
      CIRCUIT_PRESETS.find((p) => p.id === 'relay_ladder_electro_hydraulic') ??
      CIRCUIT_PRESETS.find((p) => p.id === 'mte3205_carton_packaging_machine')!;
    expect(preset).toBeDefined();

    const comps = structuredClone(preset.data.components);
    const conns = structuredClone(preset.data.connections);
    const engine = new FluidSimEngine();
    engine.setMode(preset.mode);

    const history: Record<string, TelemetryPoint[]> = {};
    for (let step = 0; step < 12; step++) {
      const snap = engine.step(comps, conns);
      const t = Number(snap.time.toFixed(2));
      for (const c of comps) {
        const st = snap.componentStates[c.id];
        if (!st) continue;
        history[c.id] ??= [];
        history[c.id].push({
          t,
          pressure: Number((st.pressureA ?? st.reading ?? 0).toFixed(2)),
          pressureB: st.pressureB !== undefined ? Number(st.pressureB.toFixed(2)) : undefined,
          flow: Number((st.flowRate ?? 0).toFixed(2)),
          voltage: st.voltage !== undefined ? Number(st.voltage.toFixed(3)) : undefined,
          currentA: st.currentA !== undefined ? Number(st.currentA.toFixed(4)) : undefined,
          positionPct: st.position !== undefined ? Number((st.position * 100).toFixed(1)) : undefined,
          energized: st.energized || st.actuated ? 1 : 0,
        });
      }
    }

    const options = discoverDomainSignals(comps, history);
    const pair = pickDefaultCrossDomainPair(options);
    const sigA = options.find((o) => o.id === pair.signalAId)!;
    const sigB = options.find((o) => o.id === pair.signalBId)!;
    expect(sigA).toBeDefined();
    expect(sigB).toBeDefined();
    expect(sigA.domain).not.toBe(sigB.domain);

    const overlay = buildCrossDomainOverlaySeries(history, sigA, sigB, null, 'dual');
    expect(overlay.rows).toHaveLength(12);
    expect(overlay.metrics.statsA).not.toBeNull();
    expect(overlay.metrics.statsB).not.toBeNull();
  });

  it('renders TelemetryGraph Domain Comparison tab and controls cleanly via SSR', () => {
    const cyl = makeComp('cyl1', 'cylinder_double', 'Cyl A');
    const sol = makeComp('sol1', 'solenoid', 'Solenoid Y1');
    const history: Record<string, TelemetryPoint[]> = {
      cyl1: [
        { t: 0, pressure: 0, flow: 0, positionPct: 0 },
        { t: 0.08, pressure: 80, flow: 10, positionPct: 18 },
        { t: 0.16, pressure: 95, flow: 11, positionPct: 42 },
      ],
      sol1: [
        { t: 0, pressure: 0, flow: 0, voltage: 0, currentA: 0, energized: 0 },
        { t: 0.08, pressure: 0, flow: 0, voltage: 24, currentA: 0.5, energized: 1 },
        { t: 0.16, pressure: 0, flow: 0, voltage: 24, currentA: 0.5, energized: 1 },
      ],
    };

    const html = renderToStaticMarkup(
      React.createElement(TelemetryGraph, {
        open: true,
        onToggleOpen: () => {},
        selectedComponent: cyl,
        components: [cyl, sol],
        onSelectComponent: () => {},
        series: history.cyl1,
        telemetryHistory: history,
        displacementSeries: [],
        simRunning: false,
        defaultTab: 'comparison',
        onClearSeries: () => {},
      })
    );

    expect(html).toContain('data-testid="telemetry-tab-comparison"');
    expect(html).toContain('Domain Comparison');
    expect(html).toContain('data-testid="telemetry-domain-comparison-view"');
    expect(html).toContain('data-testid="domain-compare-select-a"');
    expect(html).toContain('data-testid="domain-compare-select-b"');
    expect(html).toContain('data-testid="domain-compare-select-c"');
    expect(html).toContain('data-testid="domain-compare-swap-btn"');
    expect(html).toContain('data-testid="domain-compare-scale-toggle"');
    expect(html).toContain('data-testid="domain-compare-coupling-summary"');
    expect(html).toContain('data-testid="domain-compare-chart"');
    expect(html).toContain('data-testid="domain-compare-export-csv-btn"');
    expect(html).toContain('data-testid="domain-compare-export-svg-btn"');
    expect(html).toContain('data-testid="domain-compare-export-png-btn"');
    expect(html).toContain('95.00 bar');
    expect(html).toContain('24.00 V');
  });
});
