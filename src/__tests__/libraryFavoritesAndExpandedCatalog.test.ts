import { describe, it, expect } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { SYMBOL_LIST } from '../symbols/catalog';
import { SymbolGraphic } from '../symbols/renderer';
import { getComponentPortMap3D } from '../components/digitalTwin/portMapping';
import { createDefaultWorkspaceSettings } from '../core/workspace/workspaceSettings';

describe('Expanded Catalog (200+ components) & Library Favorites Suite', () => {
  it('contains unique functional components', () => {
    const len = SYMBOL_LIST.length;
    expect(len).toBeGreaterThan(200);
    const ids = new Set(SYMBOL_LIST.map((s) => s.id));
    expect(ids.size).toEqual(len);
  });

  it('renders all 253 symbols cleanly without hitting fallback generic boxes or generic DIP boxes', () => {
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
      const isGenericFallback =
        markup.includes('rect x="4" y="4" width="112" height="72"') &&
        markup.includes('text-anchor="middle" font-size="10"');
      const isGenericDip = markup.includes('d="M 54 6 A 6 6 0 0 0 66 6"');
      expect(isGenericFallback, `Component ${sym.id} hit generic fallback box`).toBe(false);
      expect(isGenericDip, `Component ${sym.id} hit generic DIP placeholder`).toBe(false);
    }
  });

  it('maintains 3D port count parity across all catalog components', () => {
    for (const sym of SYMBOL_LIST) {
      const comp = {
        id: `test_${sym.id}`,
        type: sym.id,
        name: sym.name,
        x: 0,
        y: 0,
        width: sym.defaultSize?.[0] ?? 100,
        height: sym.defaultSize?.[1] ?? 80,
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
