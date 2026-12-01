import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  buildComponentComparison,
  buildSyncPropertiesPatch,
} from '../utils/componentCompare';
import { PropertiesPanel } from '../components/PropertiesPanel';
import { SYMBOL_MAP } from '../symbols/catalog';
import { CircuitComponent } from '../types/circuit';

const noop = () => {};

function makeComp(
  id: string,
  type: string,
  name: string,
  properties: Record<string, number | string | boolean> = {},
  rotation = 0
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
    rotation,
    properties: { ...def.defaults, ...properties },
  };
}

describe('Side-by-Side Component Property Comparison', () => {
  it('detects matching and differing properties between two same-type components and sorts discrepancies first', () => {
    const r1 = makeComp('r1', 'resistor', 'R1', { resistance: 100, tolerance_pct: 5 }, 0);
    const r2 = makeComp('r2', 'resistor', 'R2', { resistance: 470, tolerance_pct: 5 }, 90);

    const cmp = buildComponentComparison(r1, r2);
    expect(cmp.sameType).toBe(true);
    expect(cmp.discrepancyCount).toBeGreaterThanOrEqual(2); // rotation + resistance

    const resRow = cmp.rows.find((r) => r.key === 'resistance')!;
    expect(resRow.status).toBe('diff');
    expect(resRow.isDiscrepancy).toBe(true);
    expect(resRow.displayA).toBe('100');
    expect(resRow.displayB).toBe('470');
    expect(resRow.canSyncAtoB).toBe(true);
    expect(resRow.canSyncBtoA).toBe(true);

    const tolRow = cmp.rows.find((r) => r.key === 'tolerance_pct')!;
    expect(tolRow.status).toBe('match');
    expect(tolRow.isDiscrepancy).toBe(false);

    // Discrepancies appear before matching rows
    const firstMatchIdx = cmp.rows.findIndex((r) => !r.isDiscrepancy);
    const lastDiffIdx = cmp.rows.reduce((acc, r, i) => (r.isDiscrepancy ? i : acc), -1);
    expect(lastDiffIdx).toBeLessThan(firstMatchIdx);
  });

  it('flags missing_a / missing_b discrepancies across differing component types and blocks foreign key sync', () => {
    const r1 = makeComp('r1', 'resistor', 'R1', { resistance: 220 });
    const c1 = makeComp('c1', 'capacitor', 'C1', { capacitance: 10 });

    const cmp = buildComponentComparison(r1, c1);
    expect(cmp.sameType).toBe(false);

    const resRow = cmp.rows.find((r) => r.key === 'resistance')!;
    expect(resRow.status).toBe('missing_b');
    expect(resRow.isDiscrepancy).toBe(true);
    expect(resRow.canSyncAtoB).toBe(false);

    const capRow = cmp.rows.find((r) => r.key === 'capacitance')!;
    expect(capRow.status).toBe('missing_a');
    expect(capRow.isDiscrepancy).toBe(true);
    expect(capRow.canSyncBtoA).toBe(false);

    const patch = buildSyncPropertiesPatch(r1, c1);
    expect(patch.resistance).toBeUndefined();
  });

  it('builds a clean sync patch for differing properties on same-type components', () => {
    const fg1 = makeComp('fg1', 'function_generator', 'XFG1', {
      waveform: 'square',
      freq_hz: 1200,
      duty_pct: 25,
    });
    const fg2 = makeComp('fg2', 'function_generator', 'XFG2', {
      waveform: 'sine',
      freq_hz: 500,
      duty_pct: 50,
    });

    const patch = buildSyncPropertiesPatch(fg1, fg2);
    expect(patch).toEqual({
      duty_pct: 25,
      freq_hz: 1200,
      waveform: 'square',
    });
  });

  it('renders side-by-side comparison and highlights discrepancies in PropertiesPanel when 2 components are selected', () => {
    const cyl1 = makeComp('cyl1', 'cylinder_double', 'Cyl A', { bore: 50, stroke: 200 });
    const cyl2 = makeComp('cyl2', 'cylinder_double', 'Cyl B', { bore: 80, stroke: 200 });

    const html = renderToStaticMarkup(
      React.createElement(PropertiesPanel, {
        component: cyl2,
        connection: null,
        selectedCompIds: ['cyl1', 'cyl2'],
        selectedConnIds: [],
        allComponents: [cyl1, cyl2],
        simRunning: false,
        onUpdateField: noop,
        onUpdateProperty: noop,
        onUpdateProperties: noop,
        onToggleActuation: noop,
        onRotate: noop,
        onDuplicate: noop,
        onDelete: noop,
      })
    );

    expect(html).toContain('Side-by-Side Comparison');
    expect(html).toContain('data-testid="properties-compare-panel"');
    expect(html).toContain('data-testid="compare-discrepancy-count"');
    expect(html).toContain('1 Discrepancy');
    expect(html).toContain('data-testid="compare-row-bore"');
    expect(html).toContain('data-compare-status="diff"');
    expect(html).toContain('data-compare-status="match"');
    expect(html).toContain('data-testid="compare-sync-a-to-b-btn"');
    expect(html).toContain('Cyl A');
    expect(html).toContain('Cyl B');
  });

  it('renders Compare Side-by-Side section in single-component PropertiesPanel when circuit has other components', () => {
    const r1 = makeComp('r1', 'resistor', 'R1', { resistance: 100 });
    const r2 = makeComp('r2', 'resistor', 'R2', { resistance: 330 });

    const html = renderToStaticMarkup(
      React.createElement(PropertiesPanel, {
        component: r1,
        connection: null,
        selectedCompIds: ['r1'],
        selectedConnIds: [],
        allComponents: [r1, r2],
        simRunning: false,
        defaultExpandedSections: { compare: true },
        onUpdateField: noop,
        onUpdateProperty: noop,
        onUpdateProperties: noop,
        onToggleActuation: noop,
        onRotate: noop,
        onDelete: noop,
      })
    );

    expect(html).toContain('data-testid="prop-section-compare"');
    expect(html).toContain('data-testid="properties-compare-panel"');
    expect(html).toContain('data-testid="compare-row-resistance"');
    expect(html).toContain('data-compare-status="diff"');
  });
});
