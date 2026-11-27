import { describe, expect, it } from 'vitest';
import {
  collectAllCustomTags,
  collectMatchingSymbolTypesByTag,
  findComponentsByTag,
  getComponentCustomTags,
  matchesComponentTagQuery,
  parseComponentTags,
} from '../utils/componentTags';
import { validateCircuitData } from '../core/validation/circuitSchema';
import { CircuitComponent } from '../types/circuit';

function comp(
  id: string,
  type: string,
  name: string,
  custom_tags?: string
): CircuitComponent {
  return {
    id,
    type,
    name,
    x: 100,
    y: 100,
    width: 80,
    height: 60,
    rotation: 0,
    properties: custom_tags !== undefined ? { custom_tags } : {},
  };
}

describe('Component Custom Tags & Tag Filtering', () => {
  it('parses comma/semicolon-separated tags cleanly and deduplicates case-insensitively', () => {
    expect(parseComponentTags('safety, clamp, #Safety, zone-a; clamp ')).toEqual([
      'safety',
      'clamp',
      'zone-a',
    ]);
    expect(parseComponentTags('')).toEqual([]);
    expect(parseComponentTags(undefined)).toEqual([]);
  });

  it('aggregates unique custom tags with counts sorted by frequency', () => {
    const comps = [
      comp('c1', 'pump', 'Main Pump', 'hydraulic, safety'),
      comp('c2', 'relief_valve', 'Relief 1', 'safety, high-pressure'),
      comp('c3', 'cylinder_double', 'Clamp Cyl', 'clamp'),
      comp('c4', 'tank', 'Reservoir'),
    ];

    expect(getComponentCustomTags(comps[0])).toEqual(['hydraulic', 'safety']);
    expect(collectAllCustomTags(comps)).toEqual([
      { tag: 'safety', count: 2 },
      { tag: 'clamp', count: 1 },
      { tag: 'high-pressure', count: 1 },
      { tag: 'hydraulic', count: 1 },
    ]);
  });

  it('matches single, substring, and multi-tag AND queries across components and symbol types', () => {
    const comps = [
      comp('c1', 'pump', 'Main Pump', 'safety, high-pressure'),
      comp('c2', 'valve_4_2', 'Control Valve', 'safety, manifold'),
      comp('c3', 'cylinder_double', 'Clamp Cylinder', 'clamp, actuator'),
    ];

    expect(findComponentsByTag(comps, '')).toEqual([]);
    expect(findComponentsByTag(comps, 'safe').map((c) => c.id)).toEqual(['c1', 'c2']);
    expect(findComponentsByTag(comps, 'safety, manifold').map((c) => c.id)).toEqual(['c2']);
    expect(matchesComponentTagQuery(comps[2], 'clamp')).toBe(true);
    expect(matchesComponentTagQuery(comps[2], 'safety')).toBe(false);

    const matchedTypes = collectMatchingSymbolTypesByTag(comps, 'safety');
    expect(matchedTypes.has('pump')).toBe(true);
    expect(matchedTypes.has('valve_4_2')).toBe(true);
    expect(matchedTypes.has('cylinder_double')).toBe(false);
  });

  it('preserves properties.custom_tags cleanly through circuitSchema validation', () => {
    const result = validateCircuitData({
      mode: 'hydraulic',
      components: [comp('p1', 'pump', 'P1', 'safety, critical-path')],
      connections: [],
    });

    expect(result.valid).toBe(true);
    expect(result.data?.components[0].properties.custom_tags).toBe('safety, critical-path');
  });
});
