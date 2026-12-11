import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { AboutMechaSimModal } from '../components/AboutMechaSimModal';

describe('About MechaSim', () => {
  it('describes the product, its engineering workspaces, and validation scope', () => {
    const html = renderToStaticMarkup(
      React.createElement(AboutMechaSimModal, { open: true, onClose: () => {} })
    );

    expect(html).toContain('MechaSim');
    expect(html).toContain('Simulation to Creation');
    expect(html).toContain('Mechatronics simulation software');
    expect(html).toContain('Fluid power &amp; mechanics');
    expect(html).toContain('Electrical &amp; SPICE');
    expect(html).toContain('Power electronics &amp; FFT');
    expect(html).toContain('PLC &amp; automation');
    expect(html).toContain('PCB &amp; ECAD');
    expect(html).toContain('Engineering scope');
    expect(html).toContain('not certified replacements');
    expect(html).toContain('https://github.com/BayazidHabibSiddikee/MechaSim');
  });

  it('renders nothing while closed', () => {
    const html = renderToStaticMarkup(
      React.createElement(AboutMechaSimModal, { open: false, onClose: () => {} })
    );
    expect(html).toBe('');
  });
});
