import { describe, expect, it } from 'vitest';
import { validateCircuitData } from '../core/validation/circuitSchema';
import { findPortOnComponent } from '../symbols/catalog';
import { validateCircuit } from '../engine/validator';
import { CIRCUIT_PRESETS } from '../presets/circuits';
import { advanceAccumulator } from '../hooks/useSimulation';
import {
  commitHistoryState,
  createHistoryState,
  redoHistoryState,
  undoHistoryState,
} from '../hooks/useHistory';
import { CircuitComponent } from '../types/circuit';

describe('Schema Validation, Strict Port Lookup, Timing & Undo/Redo', () => {
  it('validates all built-in starter circuit presets cleanly', () => {
    for (const preset of CIRCUIT_PRESETS) {
      const res = validateCircuitData(preset.data);
      expect(res.valid, `Preset ${preset.id} failed: ${res.errors.join(', ')}`).toBe(true);
      expect(res.errors).toHaveLength(0);
    }
  });

  it('rejects malformed circuits (unknown type, bad rotation, invalid port, broken connection)', () => {
    const bad = {
      name: 'Corrupt',
      components: [
        {
          id: 'p1',
          type: 'nonexistent_widget',
          name: 'Bad',
          x: 0,
          y: 0,
          width: 80,
          height: 60,
          rotation: 45,
          properties: {},
        },
      ],
      connections: [],
    };
    const res1 = validateCircuitData(bad);
    expect(res1.valid).toBe(false);

    // Valid components but nonexistent port reference on connection
    const badPort = {
      name: 'Bad Port',
      components: [
        { id: 'p1', type: 'gear_pump', name: 'P1', x: 0, y: 0, width: 80, height: 60, rotation: 0, properties: {} },
        { id: 't1', type: 'tank', name: 'T1', x: 100, y: 0, width: 80, height: 60, rotation: 0, properties: {} },
      ],
      connections: [
        { id: 'w1', from_component: 'p1', from_port: 'INVALID_PORT', to_component: 't1', to_port: 'T', points: [] },
      ],
    };
    const res2 = validateCircuitData(badPort);
    expect(res2.valid).toBe(false);
    expect(res2.errors.some((e) => e.includes('INVALID_PORT'))).toBe(true);
  });

  it('returns null from findPortOnComponent for unknown ports instead of silently falling back to ports[0]', () => {
    const valve: CircuitComponent = {
      id: 'v1',
      type: 'valve_4_2',
      name: 'V1',
      x: 0,
      y: 0,
      width: 100,
      height: 56,
      rotation: 0,
      properties: {},
    };
    expect(findPortOnComponent(valve, 'P')?.label).toBe('P');
    expect(findPortOnComponent(valve, 'A')?.label).toBe('A');
    expect(findPortOnComponent(valve, 'NON_EXISTENT')).toBeNull();
    // Ambiguous side ('top' has both A and B on 4/2 valve) must NOT guess arbitrarily
    expect(findPortOnComponent(valve, 'top')).toBeNull();
  });

  it('runs fixed-timestep accumulator at exact 0.5x, 1x, 2x, and 4x speeds over 1 second', () => {
    const simulateOneSecondAt60Fps = (speed: number) => {
      let acc = 0;
      let totalSteps = 0;
      const frameDt = 1 / 60;
      for (let f = 0; f < 60; f++) {
        const res = advanceAccumulator(acc, frameDt, speed, 0.02);
        acc = res.nextAccumulatorSec;
        totalSteps += res.steps;
      }
      return totalSteps;
    };

    expect(simulateOneSecondAt60Fps(0.5)).toBe(25);
    expect(simulateOneSecondAt60Fps(1)).toBe(50);
    expect(simulateOneSecondAt60Fps(2)).toBe(100);
    expect(simulateOneSecondAt60Fps(4)).toBe(200); // Previously broken (~125 steps / 2.5x)
  });

  it('undoes and redoes property edits (e.g. cylinder bore & pump pressure) accurately', () => {
    const initialComp: CircuitComponent = {
      id: 'cyl1',
      type: 'cylinder_double',
      name: 'Cyl 1',
      x: 100,
      y: 100,
      width: 120,
      height: 60,
      rotation: 0,
      properties: { bore: 50, stroke: 200 },
    };

    let hist = createHistoryState({ components: [initialComp], connections: [] });
    // Edit bore from 50 -> 80
    hist = commitHistoryState(hist, {
      components: [{ ...initialComp, properties: { ...initialComp.properties, bore: 80 } }],
      connections: [],
    });
    expect(hist.present.components[0].properties.bore).toBe(80);

    // Edit coordinate x from 100 -> 240
    hist = commitHistoryState(hist, {
      components: [{ ...hist.present.components[0], x: 240 }],
      connections: [],
    });
    expect(hist.present.components[0].x).toBe(240);

    // Undo coordinate edit -> x = 100, bore still 80
    hist = undoHistoryState(hist);
    expect(hist.present.components[0].x).toBe(100);
    expect(hist.present.components[0].properties.bore).toBe(80);

    // Undo bore edit -> bore = 50
    hist = undoHistoryState(hist);
    expect(hist.present.components[0].properties.bore).toBe(50);

    // Redo -> bore = 80
    hist = redoHistoryState(hist);
    expect(hist.present.components[0].properties.bore).toBe(80);
  });

  it('flags disconnected sources and invalid port connections in circuit diagnostics validator', () => {
    const floatingPump: CircuitComponent = {
      id: 'p1',
      type: 'gear_pump',
      name: 'Pump 1',
      x: 0,
      y: 0,
      width: 72,
      height: 64,
      rotation: 0,
      properties: {},
    };
    const tank: CircuitComponent = {
      id: 't1',
      type: 'tank',
      name: 'Tank 1',
      x: 120,
      y: 0,
      width: 72,
      height: 52,
      rotation: 0,
      properties: {},
    };

    const issues1 = validateCircuit([floatingPump], [], 'hydraulic');
    expect(issues1.some((i) => i.level === 'error' && i.compId === 'p1')).toBe(true);

    const issues2 = validateCircuit(
      [floatingPump, tank],
      [
        {
          id: 'bad_w',
          from_component: 'p1',
          from_port: 'BOGUS',
          to_component: 't1',
          to_port: 'T',
          points: [],
        },
      ],
      'hydraulic'
    );
    expect(
      issues2.some((i) => i.level === 'error' && i.message.includes('invalid port "BOGUS"'))
    ).toBe(true);
  });

  it('commits and undoes multi-property 3-position valve state atomically in one step', () => {
    const valve: CircuitComponent = {
      id: 'v43',
      type: 'valve_4_3',
      name: '4/3 Valve',
      x: 0,
      y: 0,
      width: 120,
      height: 56,
      rotation: 0,
      properties: { valve_pos: 0, actuated: false, center_type: 'closed' },
    };

    let hist = createHistoryState({ components: [valve], connections: [] });
    hist = commitHistoryState(hist, {
      components: [{ ...valve, properties: { ...valve.properties, valve_pos: -1, actuated: true } }],
      connections: [],
    });

    expect(hist.present.components[0].properties.valve_pos).toBe(-1);
    expect(hist.present.components[0].properties.actuated).toBe(true);

    // Single undo restores both valve_pos and actuated together
    hist = undoHistoryState(hist);
    expect(hist.present.components[0].properties.valve_pos).toBe(0);
    expect(hist.present.components[0].properties.actuated).toBe(false);
  });
});
