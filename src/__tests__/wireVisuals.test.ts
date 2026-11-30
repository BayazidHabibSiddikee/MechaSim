import { describe, expect, it } from 'vitest';
import {
  computeConnectionVisualProfile,
  computePolylineFlowMarkers,
  getPolylineMidpoint,
  interpolateHexColor,
} from '../utils/wireVisuals';

describe('wireVisuals', () => {
  it('interpolates #RRGGBB hex colors cleanly and clamps out-of-range ratios', () => {
    expect(interpolateHexColor('#000000', '#ffffff', 0)).toBe('#000000');
    expect(interpolateHexColor('#000000', '#ffffff', 1)).toBe('#ffffff');
    expect(interpolateHexColor('#000000', '#ffffff', 0.5)).toBe('#808080');
    expect(interpolateHexColor('#102030', '#405060', -0.5)).toBe('#102030');
    expect(interpolateHexColor('#102030', '#405060', 1.8)).toBe('#405060');
  });

  it('computes exact geometric midpoints along orthogonal polylines', () => {
    expect(getPolylineMidpoint([])).toBeNull();
    expect(getPolylineMidpoint([{ x: 10, y: 20 }])).toEqual({ x: 10, y: 20 });
    expect(
      getPolylineMidpoint([
        { x: 0, y: 0 },
        { x: 100, y: 0 },
        { x: 100, y: 100 },
      ])
    ).toEqual({ x: 100, y: 0 });
    expect(
      getPolylineMidpoint([
        { x: 0, y: 0 },
        { x: 40, y: 0 },
        { x: 40, y: 120 },
      ])
    ).toEqual({ x: 40, y: 40 });
  });

  it('returns calm idle styling when connection state is absent', () => {
    const idle = computeConnectionVisualProfile(undefined);
    expect(idle.category).toBe('idle');
    expect(idle.stateKey).toBe('idle');
    expect(idle.baseStroke).toBe('#334155');
    expect(idle.shouldAnimateFlow).toBe(false);
    expect(idle.shouldPulseAura).toBe(false);
    expect(idle.telemetryText).toBeNull();
    expect(idle.currentBadgeText).toBeNull();

    const selectedIdle = computeConnectionVisualProfile(undefined, { selected: true });
    expect(selectedIdle.baseStroke).toBe('#0284C7');
    expect(selectedIdle.strokeWidth).toBeGreaterThan(idle.strokeWidth);
  });

  it('scales hydraulic wire color, pulse speed, and flow speed with pressure and L/min', () => {
    const lowP = computeConnectionVisualProfile(
      { domain: 'fluid', energized: true, flowing: true, pressureBar: 16, flowLpm: 5 },
      { simMode: 'hydraulic' }
    );
    const highP = computeConnectionVisualProfile(
      { domain: 'fluid', energized: true, flowing: true, pressureBar: 145, flowLpm: 36 },
      { simMode: 'hydraulic' }
    );

    expect(lowP.category).toBe('fluid_pressurized');
    expect(highP.category).toBe('fluid_pressurized');
    expect(lowP.baseStroke).not.toBe(highP.baseStroke);
    expect(highP.intensity).toBeGreaterThan(lowP.intensity);
    expect(highP.strokeWidth).toBeGreaterThan(lowP.strokeWidth);
    expect(highP.pulseDurationSec).toBeLessThan(lowP.pulseDurationSec);
    expect(highP.flowDurationSec).toBeLessThan(lowP.flowDurationSec);
    expect(highP.stateKey).toBe('fluid_high');
    expect(lowP.stateKey).toBe('fluid_pressurized');
    expect(highP.telemetryText).toBe('145.0 bar · 36.0 L/min');
    expect(highP.currentBadgeText).toBe('36.0 L/m');
    expect(highP.electronPacketColor).toBe('#F0F9FF');
  });

  it('scales pneumatic pressures against 8 bar and flags overpressure alerts', () => {
    const pneumaticNominal = computeConnectionVisualProfile(
      { domain: 'fluid', energized: true, flowing: true, pressureBar: 6.2, flowLpm: 180 },
      { simMode: 'pneumatic' }
    );
    const hydraulicSamePressure = computeConnectionVisualProfile(
      { domain: 'fluid', energized: true, flowing: true, pressureBar: 6.2, flowLpm: 180 },
      { simMode: 'hydraulic' }
    );
    expect(pneumaticNominal.intensity).toBeGreaterThan(hydraulicSamePressure.intensity);
    expect(pneumaticNominal.stateKey).toBe('fluid_high');

    const overpressure = computeConnectionVisualProfile(
      { domain: 'fluid', energized: true, flowing: false, pressureBar: 195, flowLpm: 0 },
      { simMode: 'hydraulic' }
    );
    expect(overpressure.stateKey).toBe('fluid_overpressure');
    expect(overpressure.baseStroke).toBe('#DC2626');
    expect(overpressure.shouldAnimateFlow).toBe(false);
    expect(overpressure.shouldPulseAura).toBe(true);
  });

  it('renders unpressurized return/tank drain flow in teal with animated dashes', () => {
    const drain = computeConnectionVisualProfile(
      { domain: 'fluid', energized: false, flowing: true, pressureBar: 0.2, flowLpm: 18 },
      { simMode: 'hydraulic' }
    );
    expect(drain.category).toBe('fluid_drain_flow');
    expect(drain.stateKey).toBe('fluid_drain_flow');
    expect(drain.baseStroke).toBe('#0D9488');
    expect(drain.shouldAnimateFlow).toBe(true);
    expect(drain.shouldPulseAura).toBe(false);
    expect(drain.currentBadgeText).toBe('18.0 L/m');
  });

  it('scales electrical wire color, thickness, pulse, electron packet stream, and current badge across load levels', () => {
    const standby = computeConnectionVisualProfile({
      domain: 'electrical',
      pressureBar: 0,
      energized: true,
      flowing: false,
      currentA: 0,
    });
    const smallLoad = computeConnectionVisualProfile({
      domain: 'electrical',
      pressureBar: 0,
      energized: true,
      flowing: true,
      currentA: 0.042,
    });
    const normalLoad = computeConnectionVisualProfile({
      domain: 'electrical',
      pressureBar: 0,
      energized: true,
      flowing: true,
      currentA: 0.45,
    });
    const heavyLoad = computeConnectionVisualProfile({
      domain: 'electrical',
      pressureBar: 0,
      energized: true,
      flowing: true,
      currentA: 1.9,
    });
    const surge = computeConnectionVisualProfile({
      domain: 'electrical',
      pressureBar: 0,
      energized: true,
      flowing: true,
      currentA: 4.2,
    });

    expect(standby.stateKey).toBe('electrical_energized');
    expect(standby.shouldAnimateFlow).toBe(false);
    expect(standby.shouldPulseAura).toBe(true);

    expect(smallLoad.currentBadgeText).toBe('42 mA');
    expect(normalLoad.stateKey).toBe('electrical_flowing');
    expect(normalLoad.shouldAnimateFlow).toBe(true);
    expect(normalLoad.currentBadgeText).toBe('0.45 A');
    expect(normalLoad.electronPacketColor).toBe('#FFFFFF');

    expect(heavyLoad.category).toBe('electrical_heavy');
    expect(heavyLoad.stateKey).toBe('electrical_heavy');
    expect(heavyLoad.intensity).toBeGreaterThan(normalLoad.intensity);
    expect(heavyLoad.flowDurationSec).toBeLessThan(normalLoad.flowDurationSec);
    expect(heavyLoad.pulseDurationSec).toBeLessThan(normalLoad.pulseDurationSec);
    expect(heavyLoad.baseStroke).not.toBe(normalLoad.baseStroke);

    expect(surge.category).toBe('electrical_surge');
    expect(surge.stateKey).toBe('electrical_surge');
    expect(surge.baseStroke).toBe('#DC2626');
    expect(surge.telemetryText).toBe('24V · 4.20 A');
    expect(surge.currentBadgeText).toBe('4.20 A');
  });

  it('supports digital HIGH/LOW logic wire state transitions', () => {
    const low = computeConnectionVisualProfile({
      domain: 'digital',
      pressureBar: 0,
      energized: false,
      flowing: false,
    });
    const high = computeConnectionVisualProfile({
      domain: 'digital',
      pressureBar: 0,
      energized: true,
      flowing: true,
    });

    expect(low.category).toBe('idle');
    expect(low.stateKey).toBe('idle');
    expect(low.telemetryText).toBe('LOGIC LOW (0V)');

    expect(high.category).toBe('digital_high');
    expect(high.stateKey).toBe('digital_high');
    expect(high.baseStroke).toBe('#059669');
    expect(high.shouldAnimateFlow).toBe(true);
    expect(high.shouldPulseAura).toBe(true);
    expect(high.telemetryText).toBe('LOGIC HIGH (24V)');
    expect(high.currentBadgeText).toBe('HIGH');
  });

  it('computes evenly spaced directional flow chevron markers along polylines', () => {
    expect(computePolylineFlowMarkers([{ x: 0, y: 0 }, { x: 20, y: 0 }])).toEqual([]);
    const markers = computePolylineFlowMarkers([
      { x: 0, y: 0 },
      { x: 200, y: 0 },
      { x: 200, y: 200 },
    ], 4);
    expect(markers.length).toBeGreaterThanOrEqual(2);
    expect(markers[0].angle).toBeCloseTo(0, 2);
    expect(markers[markers.length - 1].angle).toBeCloseTo(90, 2);
  });
});

