import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { PropertiesPanel, PropertySectionId } from '../components/PropertiesPanel';
import { CircuitComponent, ComponentSimState } from '../types/circuit';

const noop = () => {};

function makeComponent(
  type: string,
  properties: Record<string, number | string | boolean> = {},
  name = 'Test Comp'
): CircuitComponent {
  return {
    id: `comp-${type}`,
    type,
    name,
    x: 100,
    y: 200,
    width: 60,
    height: 40,
    rotation: 0,
    properties,
  };
}

function renderPanel(
  component: CircuitComponent,
  options?: {
    simState?: ComponentSimState;
    simRunning?: boolean;
    defaultExpandedSections?: Partial<Record<PropertySectionId, boolean>>;
  }
): string {
  return renderToStaticMarkup(
    React.createElement(PropertiesPanel, {
      component,
      connection: null,
      simState: options?.simState,
      simRunning: options?.simRunning ?? false,
      defaultExpandedSections: options?.defaultExpandedSections,
      onUpdateField: noop,
      onUpdateProperty: noop,
      onUpdateProperties: noop,
      onToggleActuation: noop,
      onRotate: noop,
      onDelete: noop,
    })
  );
}

describe('PropertiesPanel Collapsible Sections', () => {
  it('opens Live Telemetry and Basic by default while collapsing Physics, PLC Tags, and Diagnostics', () => {
    const cyl = makeComponent('cylinder_double', {
      bore: 50,
      stroke: 200,
      mass: 4,
      tag: '1A1',
    });
    const simState: ComponentSimState = {
      position: 0.5,
      velocity: 0.12,
      forceNetN: 1200,
      portPressures: { A: 80, B: 10 },
      pressureA: 80,
      pressureB: 10,
    };

    const html = renderPanel(cyl, { simState, simRunning: true });

    // Telemetry and Basic start expanded
    expect(html).toContain('data-testid="prop-section-telemetry"');
    expect(html).toContain('data-testid="prop-section-basic"');
    expect(html).toMatch(/data-testid="prop-section-telemetry"[^>]*>.*?aria-expanded="true"/);
    expect(html).toMatch(/data-testid="prop-section-basic"[^>]*>.*?aria-expanded="true"/);

    // Physics, PLC Tags, Diagnostics start collapsed
    expect(html).toMatch(/data-testid="prop-section-physics"[^>]*>.*?aria-expanded="false"/);
    expect(html).toMatch(/data-testid="prop-section-plc-tags"[^>]*>.*?aria-expanded="false"/);
    expect(html).toMatch(/data-testid="prop-section-diagnostics"[^>]*>.*?aria-expanded="false"/);

    // Basic controls & telemetry visible without overwhelming beginner with advanced/tag fields
    expect(html).toContain('Bore Diameter (mm)');
    expect(html).toContain('Stroke Length (mm)');
    expect(html).toContain('Extension');
    expect(html).not.toContain('Load Mass (kg)');
    expect(html).not.toContain('Actuator Tag (for Reed Sensors)');
    expect(html).not.toContain('Diagnostic Fault Simulation');
  });

  it('renders Physics, PLC Tags, and Diagnostics fields cleanly when expanded without duplicating Basic fields', () => {
    const cyl = makeComponent('cylinder_double', {
      bore: 50,
      stroke: 200,
      mass: 4,
      tag: '1A1',
    });

    const html = renderPanel(cyl, {
      defaultExpandedSections: {
        physics: true,
        plc_tags: true,
        diagnostics: true,
      },
    });

    expect(html).toMatch(/data-testid="prop-section-physics"[^>]*>.*?aria-expanded="true"/);
    expect(html).toMatch(/data-testid="prop-section-plc-tags"[^>]*>.*?aria-expanded="true"/);
    expect(html).toMatch(/data-testid="prop-section-diagnostics"[^>]*>.*?aria-expanded="true"/);

    expect(html).toContain('Rod Diameter (mm)');
    expect(html).toContain('Load Mass (kg)');
    expect(html).toContain('Seal Friction (N)');
    expect(html).toContain('Device Efficiency (±η)');
    expect(html).toContain('Actuator Tag (for Reed Sensors)');
    expect(html).toContain('Diagnostic Fault Simulation');

    // Verify no duplicate controls across Basic + Physics/PLC Tags
    expect(html.match(/Load Mass \(kg\)/g)?.length).toBe(1);
    expect(html.match(/Actuator Tag \(for Reed Sensors\)/g)?.length).toBe(1);
  });

  it('omits irrelevant optional sections for simple components like resistor and text_label', () => {
    const resistorHtml = renderPanel(makeComponent('resistor', { resistance: 220 }));
    expect(resistorHtml).toContain('data-testid="prop-section-basic"');
    expect(resistorHtml).toContain('data-testid="prop-section-physics"');
    expect(resistorHtml).toContain('data-testid="prop-section-diagnostics"');
    expect(resistorHtml).not.toContain('data-testid="prop-section-plc-tags"');
    expect(resistorHtml).not.toContain('data-testid="prop-section-telemetry"');

    const labelHtml = renderPanel(makeComponent('text_label', { text: 'Header' }));
    expect(labelHtml).toContain('data-testid="prop-section-basic"');
    expect(labelHtml).not.toContain('data-testid="prop-section-physics"');
    expect(labelHtml).not.toContain('data-testid="prop-section-plc-tags"');
    expect(labelHtml).not.toContain('data-testid="prop-section-diagnostics"');
  });

  it('shows summary badges on collapsed PLC Tags and active Fault Diagnostics headers', () => {
    const solenoid = makeComponent('solenoid', {
      tag: 'Y1',
      plc_output: 'Q0.2',
      fault_mode: 'open_circuit',
    });

    const html = renderPanel(solenoid);
    expect(html).toContain('Y1 · Q0.2');
    expect(html).toContain('Fault Active');
  });
});
