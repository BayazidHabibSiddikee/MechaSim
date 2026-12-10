import { describe, expect, it } from 'vitest';
import {
  buildAutoAssignIoPatches,
  buildControllerIoBindingsPatch,
  detectControllerOutputConflicts,
  extractPhysicalIoDevices,
  getPlcControllerIoChannelPools,
  mergeLogicalPlcInputs,
  resolveEffectivePlcInputs,
  resolvePlcOutputPatches,
} from '../plc/ioMapping';
import type { CircuitComponent, SimulationSnapshot } from '../types/circuit';
import { FluidSimEngine } from '../engine/simulation';
import { validateCircuitData } from '../core/validation/circuitSchema';

const PLC_DO_CHANNELS_FOR_TEST = Array.from({ length: 16 }, (_, index) => `Q${Math.floor(index / 8)}.${index % 8}`);

function component(
  id: string,
  type: string,
  properties: Record<string, string | number | boolean> = {}
): CircuitComponent {
  return {
    id,
    type,
    name: id,
    x: 0,
    y: 0,
    width: 64,
    height: 48,
    rotation: 0,
    properties,
  };
}

const controller8 = component('plc-8', 'plc_8i8o');
const controller16 = component('plc-16', 'plc_16i16o');

describe('controller-scoped PLC I/O mapping', () => {
  it('exposes the physical controller capacity and keeps virtual PLC at 16I/16O', () => {
    expect(getPlcControllerIoChannelPools([controller8], 'plc-8')).toMatchObject({
      controllerType: 'plc_8i8o',
      inputChannels: expect.arrayContaining(['I0.0', 'I0.7']),
      outputChannels: expect.arrayContaining(['Q0.0', 'Q0.7']),
    });
    expect(getPlcControllerIoChannelPools([controller8], 'plc-8').inputChannels).toHaveLength(8);
    expect(getPlcControllerIoChannelPools([controller8], 'plc-8').outputChannels).toHaveLength(8);

    expect(getPlcControllerIoChannelPools([controller16], 'plc-16').inputChannels).toHaveLength(16);
    expect(getPlcControllerIoChannelPools([controller16], 'plc-16').outputChannels).toHaveLength(16);
    expect(getPlcControllerIoChannelPools([], undefined)).toMatchObject({
      controllerType: 'virtual',
      inputChannels: expect.arrayContaining(['I1.7']),
      outputChannels: expect.arrayContaining(['Q1.7']),
    });
  });

  it('resolves the same sensor and valve to independent addresses for two PLCs', () => {
    const sensor = component('sensor-a', 'inductive_sensor', {
      plc_input: 'I0.7',
      tag: 'SENSOR_A',
      plc_io_bindings: JSON.stringify({
        'plc-8': { plc_input: 'I0.2' },
        'plc-16': { plc_input: 'I1.3' },
      }),
    });
    const valve = component('valve-a', 'valve_4_3', {
      plc_output: 'Q0.6',
      plc_output_b: 'Q0.7',
      plc_io_bindings: JSON.stringify({
        'plc-8': { plc_output: 'Q0.3', plc_output_b: 'Q0.4' },
        'plc-16': { plc_output: 'Q1.2', plc_output_b: 'Q1.3' },
      }),
    });

    const compact = extractPhysicalIoDevices([controller8, controller16, sensor, valve], null, 'plc-8');
    const industrial = extractPhysicalIoDevices([controller8, controller16, sensor, valve], null, 'plc-16');

    expect(compact.find((device) => device.compId === 'sensor-a')?.effectiveAddress).toBe('I0.2');
    expect(industrial.find((device) => device.compId === 'sensor-a')?.effectiveAddress).toBe('I1.3');
    expect(compact.find((device) => device.key === 'valve-a:extend')?.effectiveAddress).toBe('Q0.3');
    expect(compact.find((device) => device.key === 'valve-a:retract')?.effectiveAddress).toBe('Q0.4');
    expect(industrial.find((device) => device.key === 'valve-a:extend')?.effectiveAddress).toBe('Q1.2');
    expect(industrial.find((device) => device.key === 'valve-a:retract')?.effectiveAddress).toBe('Q1.3');

    // The virtual/legacy view still resolves the global properties, not either PLC's private map.
    const virtual = extractPhysicalIoDevices([sensor, valve]);
    expect(virtual.find((device) => device.compId === 'sensor-a')?.effectiveAddress).toBe('I0.7');
    expect(virtual.find((device) => device.key === 'valve-a:extend')?.effectiveAddress).toBe('Q0.6');
  });

  it('samples a field sensor only into the selected physical PLC input', () => {
    const sensor = component('sensor-a', 'inductive_sensor', {
      plc_input: 'I0.7',
      actuated: false,
      plc_io_bindings: JSON.stringify({
        'plc-8': { plc_input: 'I0.2' },
        'plc-16': { plc_input: 'I1.3' },
      }),
    });
    const snapshot: SimulationSnapshot = {
      time: 1,
      componentStates: {
        'sensor-a': {
          portPressures: {},
          actuated: true,
          energized: true,
        },
      },
      connectionStates: {},
    };

    const compactInputs = resolveEffectivePlcInputs(
      [controller8, controller16, sensor],
      snapshot,
      'plc-8',
      getPlcControllerIoChannelPools([controller8], 'plc-8').inputChannels
    );
    const industrialInputs = resolveEffectivePlcInputs(
      [controller8, controller16, sensor],
      snapshot,
      'plc-16',
      getPlcControllerIoChannelPools([controller16], 'plc-16').inputChannels
    );

    expect(compactInputs['I0.2']).toBe(24);
    expect(compactInputs['I1.3']).toBeUndefined();
    expect(industrialInputs['I1.3']).toBe(24);
    expect(industrialInputs['I0.2']).toBeUndefined();
  });

  it('maps physical PLC outputs only to that controller\'s valve channels', () => {
    const valve = component('valve-a', 'valve_4_3', {
      plc_output: 'Q0.6',
      plc_output_b: 'Q0.7',
      valve_pos: 0,
      actuated: false,
      plc_io_bindings: JSON.stringify({
        'plc-8': { plc_output: 'Q0.3', plc_output_b: 'Q0.4' },
        'plc-16': { plc_output: 'Q1.2', plc_output_b: 'Q1.3' },
      }),
    });

    expect(resolvePlcOutputPatches([valve], { 'Q0.3': 24 }, 'plc-8')).toEqual([
      { compId: 'valve-a', patch: { valve_pos: 1, actuated: true } },
    ]);
    expect(resolvePlcOutputPatches([valve], { 'Q1.2': 24 }, 'plc-16')).toEqual([
      { compId: 'valve-a', patch: { valve_pos: 1, actuated: true } },
    ]);
    expect(resolvePlcOutputPatches([valve], { 'Q0.3': 24 }, 'plc-16')).toEqual([]);
  });

  it('auto-maps within controller capacity and preserves every other controller/global mapping', () => {
    const sensor = component('sensor-a', 'inductive_sensor', {
      tag: 'SENSOR_A',
      plc_input: '',
      plc_io_bindings: JSON.stringify({
        'plc-16': { plc_input: 'I1.4' },
      }),
    });
    const lamp = component('lamp-a', 'lamp', {
      tag: 'LAMP_A',
      plc_output: '',
      plc_io_bindings: JSON.stringify({
        'plc-16': { plc_output: 'Q1.4' },
      }),
    });
    const components = [controller8, controller16, sensor, lamp];
    const devices = extractPhysicalIoDevices(components, null, 'plc-8');
    const result = buildAutoAssignIoPatches(
      devices,
      {},
      getPlcControllerIoChannelPools(components, 'plc-8').inputChannels,
      getPlcControllerIoChannelPools(components, 'plc-8').outputChannels,
      { controllerId: 'plc-8', components }
    );

    expect(result.assignedCount).toBeGreaterThan(0);
    const sensorPatch = JSON.parse(result.compPatches['sensor-a'].plc_io_bindings);
    const lampPatch = JSON.parse(result.compPatches['lamp-a'].plc_io_bindings);
    expect(sensorPatch['plc-8'].plc_input).toMatch(/^I0\.[0-7]$/);
    expect(lampPatch['plc-8'].plc_output).toMatch(/^Q0\.[0-7]$/);
    expect(sensorPatch['plc-16'].plc_input).toBe('I1.4');
    expect(lampPatch['plc-16'].plc_output).toBe('Q1.4');
    expect(result.compPatches['sensor-a'].plc_input).toBeUndefined();
    expect(result.compPatches['lamp-a'].plc_output).toBeUndefined();
  });



  it('reports field actuators claimed by multiple physical PLCs', () => {
    const lamp = component('lamp-shared', 'lamp', {
      plc_io_bindings: JSON.stringify({
        'plc-8': { plc_output: 'Q0.2' },
        'plc-16': { plc_output: 'Q1.2' },
      }),
    });

    expect(detectControllerOutputConflicts([controller8, controller16, lamp])).toEqual({
      'lamp-shared': ['plc-16', 'plc-8'].sort(),
    });
    expect(detectControllerOutputConflicts([controller8, lamp])).toEqual({});
  });

  it('rejects an upper-bank output assignment on compact hardware', () => {
    const valve = component('valve-a', 'valve_4_3', {
      plc_output: 'Q1.2',
      plc_output_b: '',
      plc_io_bindings: JSON.stringify({
        'plc-8': { plc_output: 'Q1.2' },
      }),
    });
    const compactOutputs = getPlcControllerIoChannelPools([controller8], 'plc-8').outputChannels;
    expect(resolvePlcOutputPatches([valve], { 'Q1.2': 24 }, 'plc-8', compactOutputs, true)).toEqual([]);
    expect(resolvePlcOutputPatches([valve], { 'Q1.2': 24 }, 'plc-16', PLC_DO_CHANNELS_FOR_TEST, true)).toEqual([
      { compId: 'valve-a', patch: { valve_pos: 1, actuated: true } },
    ]);
  });


  it('runs mapped input and output devices through a physical PLC scan without wires', () => {
    const plc = component('plc-a', 'plc_8i8o', {
      program: 'Q0.0 = I0.0\nQ0.1 = I0.0',
      auto_power: true,
    });
    const startSwitch = component('start-switch', 'switch_toggle', {
      actuated: true,
      plc_io_bindings: JSON.stringify({
        'plc-a': { plc_input: 'I0.0' },
      }),
    });
    const runLamp = component('run-lamp', 'lamp', {
      actuated: false,
      plc_io_bindings: JSON.stringify({
        'plc-a': { plc_output: 'Q0.0' },
      }),
    });
    const mappedValve = component('mapped-valve', 'valve_4_3', {
      plc_io_bindings: JSON.stringify({
        'plc-a': { plc_output: 'Q0.1' },
      }),
    });
    const components = [plc, startSwitch, runLamp, mappedValve];
    const engine = new FluidSimEngine();

    let snapshot = engine.step(components, []);
    expect(snapshot.componentStates['plc-a']?.plcInputs?.['I0.0']).toBe(true);
    expect(snapshot.componentStates['plc-a']?.plcOutputs?.['Q0.0']).toBe(true);
    expect(snapshot.componentStates['run-lamp']?.actuated).toBe(true);
    expect(snapshot.componentStates['mapped-valve']?.valvePos).toBe(1);

    startSwitch.properties.actuated = false;
    snapshot = engine.step(components, []);
    expect(snapshot.componentStates['plc-a']?.plcInputs?.['I0.0']).toBe(false);
    expect(snapshot.componentStates['plc-a']?.plcOutputs?.['Q0.0']).toBe(false);
    expect(Boolean(snapshot.componentStates['run-lamp']?.actuated)).toBe(false);
    expect(snapshot.componentStates['mapped-valve']?.valvePos).toBe(0);

    // Re-energize the mapped lamp, then remove the mapping while the PLC output
    // remains TRUE. The old logical command must not stay latched on the device.
    startSwitch.properties.actuated = true;
    snapshot = engine.step(components, []);
    expect(snapshot.componentStates['run-lamp']?.actuated).toBe(true);
    runLamp.properties.plc_io_bindings = JSON.stringify({});
    snapshot = engine.step(components, []);
    expect(snapshot.componentStates['run-lamp']?.actuated).toBe(false);
  });

  it('blocks a logical actuator mapped to two PLCs and reports the ownership conflict', () => {
    const plcA = component('plc-a', 'plc_8i8o', {
      program: 'Q0.0 = I0.0',
      auto_power: true,
    });
    const plcB = component('plc-b', 'plc_16i16o', {
      program: 'Q0.0 = I0.0',
      auto_power: true,
    });
    const startSwitch = component('start-switch', 'switch_toggle', {
      actuated: true,
      plc_io_bindings: JSON.stringify({
        'plc-a': { plc_input: 'I0.0' },
        'plc-b': { plc_input: 'I0.0' },
      }),
    });
    const runLamp = component('run-lamp', 'lamp', {
      actuated: false,
      plc_io_bindings: JSON.stringify({
        'plc-a': { plc_output: 'Q0.0' },
        'plc-b': { plc_output: 'Q1.0' },
      }),
    });
    const components = [plcA, plcB, startSwitch, runLamp];
    const engine = new FluidSimEngine();
    const snapshot = engine.step(components, []);

    expect(snapshot.componentStates['plc-a']?.plcErrors?.some((error) =>
      error.startsWith('IO_OUTPUT_CONFLICT:run-lamp:')
    )).toBe(true);
    expect(snapshot.componentStates['plc-b']?.plcErrors?.some((error) =>
      error.startsWith('IO_OUTPUT_CONFLICT:run-lamp:')
    )).toBe(true);
    expect(Boolean(snapshot.componentStates['run-lamp']?.actuated)).toBe(false);

    // Remove the duplicate claim: the remaining PLC can drive the lamp and
    // the previous conflict diagnostic must disappear from both controllers.
    runLamp.properties.plc_io_bindings = JSON.stringify({
      'plc-a': { plc_output: 'Q0.0' },
    });
    const recovered = engine.step(components, []);
    expect((recovered.componentStates['plc-a']?.plcErrors ?? []).some((error) =>
      error.startsWith('IO_OUTPUT_CONFLICT:run-lamp:')
    )).toBe(false);
    expect((recovered.componentStates['plc-b']?.plcErrors ?? []).some((error) =>
      error.startsWith('IO_OUTPUT_CONFLICT:run-lamp:')
    )).toBe(false);
    expect(recovered.componentStates['run-lamp']?.actuated).toBe(true);
  });


  it('round-trips controller bindings through circuit JSON validation and component copy', () => {
    const plc = component('plc-a', 'plc_8i8o');
    const sensor = component('sensor-a', 'inductive_sensor', {
      plc_io_bindings: JSON.stringify({ 'plc-a': { plc_input: 'I0.3' } }),
    });
    const lamp = component('lamp-a', 'lamp', {
      plc_io_bindings: JSON.stringify({ 'plc-a': { plc_output: 'Q0.2' } }),
    });
    const circuit = {
      name: 'Controller-scoped I/O persistence',
      components: [plc, sensor, lamp],
      connections: [],
    };

    const serialized = JSON.stringify(circuit);
    const reopened = JSON.parse(serialized);
    const validation = validateCircuitData(reopened);
    expect(validation.valid, validation.errors.join('; ')).toBe(true);
    expect(JSON.parse(reopened.components[1].properties.plc_io_bindings)['plc-a'].plc_input).toBe('I0.3');
    expect(JSON.parse(reopened.components[2].properties.plc_io_bindings)['plc-a'].plc_output).toBe('Q0.2');

    // Duplicating a field device preserves its controller bindings while its own component ID changes.
    const duplicate = { ...reopened.components[1], id: 'sensor-a-copy', name: 'Sensor A Copy', properties: { ...reopened.components[1].properties } };
    expect(JSON.parse(duplicate.properties.plc_io_bindings)['plc-a'].plc_input).toBe('I0.3');

    // Renaming the PLC display name leaves its stable component-ID binding intact.
    reopened.components[0].name = 'Renamed PLC';
    expect(JSON.parse(reopened.components[1].properties.plc_io_bindings)['plc-a'].plc_input).toBe('I0.3');
  });

  it('clearing one controller slot preserves other controllers and legacy properties', () => {
    const sensor = component('sensor-a', 'inductive_sensor', {
      plc_input: 'I0.7',
      plc_io_bindings: JSON.stringify({
        'plc-8': { plc_input: 'I0.2' },
        'plc-16': { plc_input: 'I1.3' },
      }),
    });
    const patch = buildControllerIoBindingsPatch(sensor, 'plc-8', { plc_input: '' });
    const bindings = JSON.parse(patch.plc_io_bindings);

    expect(bindings['plc-8'].plc_input).toBe('');
    expect(bindings['plc-16'].plc_input).toBe('I1.3');
    expect(sensor.properties.plc_input).toBe('I0.7');
  });

  it('ignores malformed binding metadata safely', () => {
    const malformed = component('sensor-bad', 'inductive_sensor', {
      plc_input: 'I0.5',
      plc_io_bindings: '{not-json',
    });
    const devices = extractPhysicalIoDevices([malformed], null, 'plc-8');
    expect(devices.find((device) => device.compId === 'sensor-bad')?.effectiveAddress).toBe('I0.5');
  });
});
