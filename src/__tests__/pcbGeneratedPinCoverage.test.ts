import { describe, expect, it } from 'vitest';
import { CIRCUIT_PRESETS } from '../presets/circuits';
import { SYMBOL_MAP } from '../symbols/catalog';
import { buildPcbLayoutFromCircuit, createDefaultPcbBoardConfig } from '../engine/ultiboardPcbEngine';

describe('schematic pin coverage in generated PCB layouts', () => {
  it('maps the output pin of a logic gate and all terminals of shared power rails', () => {
    const preset = CIRCUIT_PRESETS.find((candidate) => candidate.title === '24V Interlock & AND Logic');
    expect(preset).toBeDefined();
    if (!preset) return;

    const layout = buildPcbLayoutFromCircuit(
      preset.data.components,
      preset.data.connections,
      createDefaultPcbBoardConfig(preset.title)
    );

    const gate = layout.footprints.find((footprint) => footprint.compType === 'and_gate');
    const rails = layout.footprints.filter((footprint) =>
      footprint.compType === 'rail_24v' || footprint.compType === 'rail_0v'
    );

    expect(gate?.pads.map((pad) => pad.portLabel)).toContain('Y');
    expect(rails).toHaveLength(2);
    for (const rail of rails) {
      expect(rail.packageStyle).toBe('TERM-4');
      expect(rail.pads.map((pad) => pad.portLabel)).toEqual(['T1', 'T2', 'T3', 'T4']);
      expect(new Set(rail.pads.map((pad) => pad.netName)).size).toBe(1);
    }
    expect(layout.unmappedConnections).toEqual([]);
    expect(layout.drc.passed).toBe(true);
    expect(layout.drc.routedCompletionPct).toBe(100);
  });

  it('keeps every Arduino catalog port in the generated footprint instead of truncating at sixteen pins', () => {
    const preset = CIRCUIT_PRESETS.find((candidate) => candidate.title === 'ATmega328P Arduino + Relay & LEDs');
    expect(preset).toBeDefined();
    if (!preset) return;
    const component = preset.data.components.find((candidate) => candidate.type === 'mcu_arduino');
    expect(component).toBeDefined();
    if (!component) return;

    const layout = buildPcbLayoutFromCircuit(
      preset.data.components,
      preset.data.connections,
      createDefaultPcbBoardConfig(preset.title)
    );
    const footprint = layout.footprints.find((candidate) => candidate.compId === component.id);
    const mappedPorts = new Set(footprint?.pads.map((pad) => pad.portLabel));

    expect(footprint?.pads.length).toBe(SYMBOL_MAP[component.type].ports.length);
    expect(SYMBOL_MAP[component.type].ports.every((port) => mappedPorts.has(port.label))).toBe(true);
  });
});
