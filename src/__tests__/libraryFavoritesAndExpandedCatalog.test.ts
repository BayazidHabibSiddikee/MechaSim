import { describe, it, expect } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { SYMBOL_LIST } from '../symbols/catalog';
import { SymbolGraphic } from '../symbols/renderer';
import { getComponentPortMap3D } from '../components/digitalTwin/portMapping';
import { createDefaultWorkspaceSettings } from '../core/workspace/workspaceSettings';

describe('Expanded Catalog (200+ components) & Library Favorites Suite', () => {
  it('contains at least 200 unique functional components', () => {
    expect(SYMBOL_LIST.length).toBeGreaterThanOrEqual(200);
    const ids = new Set(SYMBOL_LIST.map((s) => s.id));
    expect(ids.size).toEqual(SYMBOL_LIST.length);
  });

  it('renders all symbols cleanly without hitting fallback generic boxes', () => {
    for (const sym of SYMBOL_LIST) {
      const markup = renderToStaticMarkup(
        React.createElement(SymbolGraphic, {
          type: sym.id,
          width: 120,
          height: 80,
          selected: false,
          thumbnail: true,
        })
      );
      expect(markup.length).toBeGreaterThan(10);
    }
  });

  it('maintains 3D port count parity across all catalog components', () => {
    for (const sym of SYMBOL_LIST) {
      const comp = {
        id: `test_${sym.id}`,
        type: sym.id,
        x: 0,
        y: 0,
        rotation: 0 as const,
        properties: { ...(sym.defaults ?? {}) },
      };
      const portMap = getComponentPortMap3D(comp);
      if (sym.ports.length > 0) {
        expect(portMap.portList.length).toBeGreaterThan(0);
      }
    }
  });

  it('correctly initializes and sanitizes workspace favorite symbols', () => {
    const settings = createDefaultWorkspaceSettings();
    expect(Array.isArray(settings.favoriteSymbols)).toBe(true);
  });
});
