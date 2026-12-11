import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  addComponentTag,
  collectAllCustomTags,
  collectMatchingSymbolTypesByTag,
  findComponentsByTag,
  formatComponentTags,
  getComponentCustomNotes,
  getComponentCustomTags,
  matchesComponentNotesQuery,
  matchesComponentTagQuery,
  parseComponentTags,
  removeComponentTag,
} from '../utils/componentTags';
import { validateCircuitData } from '../core/validation/circuitSchema';
import { CircuitComponent } from '../types/circuit';
import { PropertiesPanel } from '../components/PropertiesPanel';
import { SymbolLibraryPanel } from '../components/SymbolLibraryPanel';

const noop = () => {};

function comp(
  id: string,
  type: string,
  name: string,
  custom_tags?: string,
  extra?: { custom_notes?: string; notes?: string }
): CircuitComponent {
  const properties: Record<string, number | string | boolean> = {};
  if (custom_tags !== undefined) properties.custom_tags = custom_tags;
  if (extra?.custom_notes !== undefined) properties.custom_notes = extra.custom_notes;
  return {
    id,
    type,
    name,
    x: 100,
    y: 100,
    width: 80,
    height: 60,
    rotation: 0,
    properties,
    ...(extra?.notes !== undefined ? { notes: extra.notes } : {}),
  };
}

describe('Component Custom Tags, User Notes & Library Tag Filtering', () => {
  it('parses comma/semicolon-separated tags cleanly and deduplicates case-insensitively', () => {
    expect(parseComponentTags('safety, clamp, #Safety, zone-a; clamp ')).toEqual([
      'safety',
      'clamp',
      'zone-a',
    ]);
    expect(parseComponentTags('')).toEqual([]);
    expect(parseComponentTags(undefined)).toEqual([]);
    expect(formatComponentTags(['safety', 'clamp', '#Safety'])).toBe('safety, clamp');
  });

  it('adds and removes custom tags cleanly without duplicates', () => {
    const added = addComponentTag('safety, clamp', '#Safety, high-pressure');
    expect(added).toBe('safety, clamp, high-pressure');

    const removed = removeComponentTag(added, 'CLAMP');
    expect(removed).toBe('safety, high-pressure');
  });

  it('reads and queries user-defined component notes from properties.custom_notes or fallback comp.notes', () => {
    const propNoteComp = comp('c1', 'pump', 'Main Pump', 'safety', {
      custom_notes: 'Check relief valve at 180 bar',
      notes: 'Legacy note',
    });
    const topLevelNoteComp = comp('c2', 'resistor', 'R1', 'pullup', {
      notes: '10k pull-up on I2C SDA',
    });
    const emptyComp = comp('c3', 'tank', 'Reservoir');

    expect(getComponentCustomNotes(propNoteComp)).toBe('Check relief valve at 180 bar');
    expect(getComponentCustomNotes(topLevelNoteComp)).toBe('10k pull-up on I2C SDA');
    expect(getComponentCustomNotes(emptyComp)).toBe('');

    expect(matchesComponentNotesQuery(propNoteComp, '180 BAR')).toBe(true);
    expect(matchesComponentNotesQuery(topLevelNoteComp, 'i2c')).toBe(true);
    expect(matchesComponentNotesQuery(emptyComp, 'i2c')).toBe(false);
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

  it('preserves custom_tags, custom_notes, and top-level notes cleanly through circuitSchema validation', () => {
    const result = validateCircuitData({
      mode: 'hydraulic',
      components: [
        comp('p1', 'pump', 'P1', 'safety, critical-path', {
          custom_notes: 'Prime before startup',
          notes: 'Top-level note',
        }),
      ],
      connections: [],
    });

    expect(result.valid).toBe(true);
    expect(result.data?.components[0].properties.custom_tags).toBe('safety, critical-path');
    expect(result.data?.components[0].properties.custom_notes).toBe('Prime before startup');
    expect(result.data?.components[0].notes).toBe('Top-level note');

    const badNotes = validateCircuitData({
      mode: 'hydraulic',
      components: [{ ...comp('p1', 'pump', 'P1'), notes: 42 as unknown as string }],
      connections: [],
    });
    expect(badNotes.valid).toBe(false);
  });

  it('renders custom tags, removable pills, circuit tag suggestions, and notes textarea in PropertiesPanel for any component', () => {
    const targetResistor = comp('r1', 'resistor', 'R1', 'pullup, i2c', {
      custom_notes: 'Keep close to SDA pin',
    });
    const otherCap = comp('c1', 'capacitor', 'C1', 'decoupling, i2c');

    const html = renderToStaticMarkup(
      React.createElement(PropertiesPanel, {
        component: targetResistor,
        connection: null,
        allComponents: [targetResistor, otherCap],
        simRunning: false,
        onUpdateField: noop,
        onUpdateProperty: noop,
        onUpdateProperties: noop,
        onToggleActuation: noop,
        onRotate: noop,
        onDelete: noop,
      })
    );

    expect(html).toContain('data-testid="component-custom-tags-input"');
    expect(html).toContain('data-testid="component-add-tag-input"');
    expect(html).toContain('data-testid="component-add-tag-btn"');
    expect(html).toContain('data-testid="component-custom-tag-pill"');
    expect(html).toContain('aria-label="Remove tag pullup"');
    expect(html).toContain('data-testid="component-suggested-tag-btn"');
    expect(html).toContain('+ decoupling');
    expect(html).toContain('data-testid="component-notes-input"');
    expect(html).toContain('Keep close to SDA pin');

    const labelHtml = renderToStaticMarkup(
      React.createElement(PropertiesPanel, {
        component: comp('lbl1', 'text_label', 'Note Box', 'docs', {
          notes: 'Fallback top-level note',
        }),
        connection: null,
        simRunning: false,
        onUpdateField: noop,
        onUpdateProperty: noop,
        onUpdateProperties: noop,
        onToggleActuation: noop,
        onRotate: noop,
        onDelete: noop,
      })
    );
    expect(labelHtml).toContain('data-testid="component-custom-tags-input"');
    expect(labelHtml).toContain('data-testid="component-notes-input"');
    expect(labelHtml).toContain('Fallback top-level note');
  });

  it('renders always-accessible tag filter and filters components & symbol cards by tag in SymbolLibraryPanel', () => {
    const bareHtml = renderToStaticMarkup(
      React.createElement(SymbolLibraryPanel, {
        activeTool: 'select',
        onSelectTool: noop,
        activeSymbolId: null,
        onSelectSymbol: noop,
        activeDomain: 'hydraulic',
        circuitComponents: [],
      })
    );
    expect(bareHtml).toContain('data-testid="symbol-library-tag-filter"');
    expect(bareHtml).not.toContain('data-testid="symbol-library-tag-chips"');

    const comps = [
      comp('p1', 'pump', 'Main Supply Pump', 'safety, line-a', {
        custom_notes: 'Set relief to 160 bar',
      }),
      comp('c1', 'cylinder_double', 'Clamp Cylinder', 'clamp'),
    ];

    const filteredHtml = renderToStaticMarkup(
      React.createElement(SymbolLibraryPanel, {
        activeTool: 'select',
        onSelectTool: noop,
        activeSymbolId: null,
        onSelectSymbol: noop,
        activeDomain: 'hydraulic',
        circuitComponents: comps,
        initialTagFilter: 'safety',
      })
    );

    expect(filteredHtml).toContain('data-testid="symbol-library-tag-chips"');
    expect(filteredHtml).toContain('#safety (1)');
    expect(filteredHtml).toContain('data-testid="tagged-components-section"');
    expect(filteredHtml).toContain('data-testid="tagged-component-item-p1"');
    expect(filteredHtml).toContain('Main Supply Pump');
    expect(filteredHtml).toContain('data-testid="tagged-component-note-p1"');
    expect(filteredHtml).toContain('Set relief to 160 bar');
    expect(filteredHtml).not.toContain('data-testid="tagged-component-item-c1"');
    expect(filteredHtml).toContain('data-symbol-id="pump"');
    expect(filteredHtml).toContain('data-testid="symbol-card-tags-pump"');
    expect(filteredHtml).not.toContain('data-symbol-id="cylinder_double"');
  });
});
