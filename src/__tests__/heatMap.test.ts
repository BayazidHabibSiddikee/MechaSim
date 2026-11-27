import { describe, expect, it } from 'vitest';
import {
  collectHeatBottlenecks,
  collectTopStressComponents,
  countComponentsBySeverity,
  evaluateComponentHeatStress,
  evaluateConnectionHeatStress,
  getHeatSensitivityGain,
  getHeatSeverity,
  getHeatThresholdTiers,
  sampleHeatColor,
} from '../utils/heatMap';
import { CircuitComponent, CircuitConnection, SimulationSnapshot } from '../types/circuit';

function comp(
  id: string,
  type: string,
  properties: Record<string, number | string | boolean> = {}
): CircuitComponent {
  return {
    id,
    type,
    name: id,
    x: 0,
    y: 0,
    width: 80,
    height: 60,
    rotation: 0,
    properties,
  };
}

describe('2D Canvas Heat Map Bottleneck Evaluator', () => {
  it('maps normalized stress scores to green -> amber -> orange -> red ramp and severities', () => {
    expect(getHeatSeverity(0.1)).toBe('nominal');
    expect(getHeatSeverity(0.35)).toBe('moderate');
    expect(getHeatSeverity(0.65)).toBe('elevated');
    expect(getHeatSeverity(0.9)).toBe('critical');

    const cLow = sampleHeatColor(0);
    const cHigh = sampleHeatColor(1);
    expect(cLow.toUpperCase()).toBe('#22C55E');
    expect(cHigh).toMatch(/^#[0-9a-f]{6}$/i);
    expect(cLow).not.toBe(cHigh);

    const hydTiers = getHeatThresholdTiers('hydraulic', 'all');
    expect(hydTiers).toHaveLength(4);
    expect(hydTiers[0].thresholdText).toContain('13 bar');
    expect(hydTiers[3].severity).toBe('critical');

    const elecTiers = getHeatThresholdTiers('electrical', 'electrical');
    expect(elecTiers[1].thresholdText).toContain('22–48%');
  });

  it('flags high hydraulic pressure drop and cavitation bottlenecks accurately', () => {
    const pumpCav = comp('p1', 'pump', { running: true, pressure_max: 150 });
    const cavStress = evaluateComponentHeatStress(
      pumpCav,
      {
        energized: true,
        voltage: 0,
        currentA: 0,
        portPressures: { P: 45, T: -0.8 },
        pressureA: 45,
        flowRate: 28,
        cavitation: true,
      },
      'hydraulic',
      'all'
    );
    expect(cavStress.severity).toBe('critical');
    expect(cavStress.badgeText).toBe('CAVITATION');

    const throttle = comp('th1', 'throttle', { opening: 15 });
    const dropStress = evaluateComponentHeatStress(
      throttle,
      {
        energized: true,
        voltage: 0,
        currentA: 0,
        portPressures: { A: 140, B: 85 },
        pressureA: 140,
        pressureB: 85,
        flowRate: 24,
      },
      'hydraulic',
      'pressure'
    );
    expect(dropStress.pressureDropBar).toBeCloseTo(55, 1);
    expect(dropStress.severity).toBe('critical');
    expect(dropStress.badgeText).toContain('ΔP 55.0 bar');
  });

  it('flags excessive electrical load on resistors, blown fuses, and dc_supply short circuits', () => {
    const resistor = comp('r1', 'resistor', { resistance: 10, power_rating_w: 1 });
    const rStress = evaluateComponentHeatStress(
      resistor,
      {
        energized: true,
        voltage: 12,
        currentA: 1.2,
        powerW: 14.4,
        lossW: 14.4,
        portPressures: {},
      },
      'electrical',
      'electrical'
    );
    expect(rStress.severity).toBe('critical');
    expect(rStress.score).toBe(1);

    const supply = comp('dc1', 'dc_supply', { voltage: 24, current_limit_a: 5 });
    const supplyStress = evaluateComponentHeatStress(
      supply,
      {
        energized: true,
        voltage: 24,
        currentA: 6.5,
        powerW: 156,
        shortCircuit: true,
        portPressures: {},
      },
      'electrical',
      'all'
    );
    expect(supplyStress.severity).toBe('critical');
    expect(supplyStress.badgeText).toBe('SHORT');

    // Pressure filter hides pure electrical load
    const filteredOut = evaluateComponentHeatStress(
      supply,
      { energized: true, voltage: 24, currentA: 4.5, portPressures: {} },
      'master',
      'pressure'
    );
    expect(filteredOut.score).toBe(0);
  });

  it('evaluates connection stress and ranks top bottlenecks descending', () => {
    const thHot = comp('th_hot', 'throttle', { opening: 10 });
    const tank = comp('t1', 'tank', {});
    const connOverload: CircuitConnection = {
      id: 'w_hot',
      from_component: 'dc1',
      from_port: 'P',
      to_component: 'r1',
      to_port: 'A',
      points: [],
    };
    const snapshot: SimulationSnapshot = {
      time: 1.2,
      componentStates: {
        th_hot: {
          energized: true,
          voltage: 0,
          currentA: 0,
          portPressures: { A: 130, B: 65 },
          flowRate: 25,
        },
        t1: {
          energized: true,
          voltage: 0,
          currentA: 0,
          portPressures: { T: 0 },
        },
      },
      connectionStates: {
        w_hot: {
          pressureBar: 0,
          flowLpm: 0,
          energized: true,
          flowing: false,
          voltage: 24,
          currentA: 14,
          domain: 'electrical',
        },
      },
    };

    const connStress = evaluateConnectionHeatStress(
      connOverload,
      snapshot.connectionStates.w_hot,
      'master',
      'all'
    );
    expect(connStress.severity).toBe('critical');
    expect(connStress.badgeText).toBe('14.00 A');

    const bottlenecks = collectHeatBottlenecks(
      [thHot, tank],
      [connOverload],
      snapshot,
      'master',
      'all',
      0.22
    );
    expect(bottlenecks.length).toBe(2); // tank is nominal and excluded
    expect(bottlenecks[0].score).toBeGreaterThanOrEqual(bottlenecks[1].score);
  });

  it('ranks the top 3 components experiencing the highest stress/pressure and counts severity tiers', () => {
    const p1 = comp('p1', 'pump', { running: true, pressure_max: 150 });
    const th1 = comp('th1', 'throttle', { opening: 10 });
    const r1 = comp('r1', 'resistor', { resistance: 10, power_rating_w: 2 });
    const v1 = comp('v1', 'valve_4_2', {});
    const tank = comp('t1', 'tank', {});

    const comps = [p1, th1, r1, v1, tank];
    const snap: SimulationSnapshot = {
      time: 2.5,
      componentStates: {
        p1: { energized: true, portPressures: { P: 120, T: 0 }, pressureA: 120, flowRate: 25, lossW: 120 },
        th1: { energized: true, portPressures: { A: 120, B: 60 }, pressureA: 120, pressureB: 60, flowRate: 25 },
        r1: { energized: true, voltage: 10, currentA: 0.4, powerW: 1.5, portPressures: {} },
        v1: { energized: true, valvePos: 1, portPressures: { P: 120, A: 119 }, flowRate: 25 },
        t1: { energized: true, portPressures: { T: 0 } },
      },
      connectionStates: {},
    };

    const top3 = collectTopStressComponents(comps, snap, 'master', 'all', 3);
    expect(top3).toHaveLength(3);
    expect(top3.map((x) => x.rank)).toEqual([1, 2, 3]);
    expect(top3[0].compId).toBe('th1'); // 60 bar ΔP = critical 100%
    expect(top3[1].compId).toBe('r1');  // 1.5W / 2W = 75% critical
    expect(top3[2].compId).toBe('p1');  // 120/150 bar -> elevated

    const criticalOnly = collectTopStressComponents(comps, snap, 'master', 'all', 3, 'critical');
    expect(criticalOnly.every((x) => x.severity === 'critical')).toBe(true);
    expect(criticalOnly).toHaveLength(2);

    const compMap = Object.fromEntries(
      comps.map((c) => [c.id, evaluateComponentHeatStress(c, snap.componentStates[c.id], 'master', 'all')])
    );
    const counts = countComponentsBySeverity(comps, compMap);
    expect(counts.critical).toBe(2);
    expect(counts.elevated).toBe(1);
    expect(counts.nominal).toBe(2); // v1 & tank
  });

  it('applies custom sensitivity levels and custom pressure/electrical thresholds', () => {
    expect(getHeatSensitivityGain('low')).toBeLessThan(getHeatSensitivityGain('medium'));
    expect(getHeatSensitivityGain('high')).toBeGreaterThan(getHeatSensitivityGain('medium'));

    // Moderate throttle ΔP = 24 bar @ low flow (3 L/min -> 120 W heat) & default (60 bar, medium) => score = 0.40
    const throttle = comp('th_custom', 'throttle', { opening: 40 });
    const simState = {
      energized: true,
      portPressures: { A: 100, B: 76 },
      pressureA: 100,
      pressureB: 76,
      flowRate: 3,
    };

    const mediumStress = evaluateComponentHeatStress(throttle, simState, 'hydraulic', 'pressure', {
      sensitivity: 'medium',
      hydraulicPressureRefBar: 60,
    });
    expect(mediumStress.score).toBeCloseTo(0.4, 2);
    expect(mediumStress.severity).toBe('moderate');

    // High sensitivity amplifies 0.40 * 1.45 = 0.58 (elevated)
    const highSensStress = evaluateComponentHeatStress(throttle, simState, 'hydraulic', 'pressure', {
      sensitivity: 'high',
      hydraulicPressureRefBar: 60,
    });
    expect(highSensStress.score).toBeCloseTo(0.58, 2);
    expect(highSensStress.severity).toBe('elevated');

    // Custom tight hydraulic threshold (30 bar) turns 24 bar drop critical
    const tightHydStress = evaluateComponentHeatStress(throttle, simState, 'hydraulic', 'pressure', {
      sensitivity: 'medium',
      hydraulicPressureRefBar: 30,
    });
    expect(tightHydStress.score).toBeCloseTo(0.8, 2);
    expect(tightHydStress.severity).toBe('critical');

    // Custom pneumatic threshold (2.0 bar) vs tolerant electrical threshold (10 A)
    const wireConn: CircuitConnection = {
      id: 'w_custom',
      from_component: 'dc1',
      from_port: 'P',
      to_component: 'r1',
      to_port: 'A',
      points: [],
    };
    const wireState = {
      pressureBar: 0,
      flowLpm: 0,
      energized: true,
      flowing: false,
      voltage: 24,
      currentA: 3.0,
      domain: 'electrical' as const,
    };
    const strictWire = evaluateConnectionHeatStress(wireConn, wireState, 'electrical', 'electrical', {
      sensitivity: 'medium',
      electricalCurrentRefA: 3.0,
    });
    expect(strictWire.severity).toBe('critical');

    const relaxedWire = evaluateConnectionHeatStress(wireConn, wireState, 'electrical', 'electrical', {
      sensitivity: 'low',
      electricalCurrentRefA: 10.0,
    });
    expect(relaxedWire.severity).toBe('nominal');

    // Legend tiers dynamically reflect custom sensitivity & thresholds
    const customTiers = getHeatThresholdTiers('hydraulic', 'pressure', {
      sensitivity: 'high',
      hydraulicPressureRefBar: 100,
    });
    expect(customTiers[3].thresholdText).toContain('52 bar');
  });
});
