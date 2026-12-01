import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { SYMBOL_MAP } from '../symbols/catalog';
import { SymbolGraphic } from '../symbols/renderer';
import { CircuitComponent } from '../types/circuit';
import { normalizeSnapshotThumbnailSvg, SnapshotPropertyMap } from './partSnapshots';

/**
 * Renders a standalone, compact SVG thumbnail string for a component at the exact
 * moment a Part Snapshot is saved, preserving its visual state and properties.
 */
export function generateComponentThumbnailSvg(
  component: Pick<CircuitComponent, 'type' | 'properties' | 'width' | 'height'>,
  overrideProperties?: SnapshotPropertyMap
): string {
  const def = SYMBOL_MAP[component.type];
  const [defaultW, defaultH] = def?.defaultSize ?? [80, 60];
  const tw = Math.max(24, Number(component.width) || defaultW);
  const th = Math.max(24, Number(component.height) || defaultH);
  const pad = Math.max(6, Math.round(Math.max(tw, th) * 0.08));
  const mergedProps: Record<string, number | string | boolean> = {
    ...(def?.defaults ?? {}),
    ...(component.properties ?? {}),
    ...(overrideProperties ?? {}),
  };

  const innerGraphic = renderToStaticMarkup(
    React.createElement(
      'svg',
      {
        xmlns: 'http://www.w3.org/2000/svg',
        viewBox: `${-pad} ${-pad} ${tw + pad * 2} ${th + pad * 2}`,
        width: tw + pad * 2,
        height: th + pad * 2,
        preserveAspectRatio: 'xMidYMid meet',
      },
      React.createElement(SymbolGraphic, {
        type: component.type,
        width: tw,
        height: th,
        properties: mergedProps,
        thumbnail: true,
      })
    )
  );

  return normalizeSnapshotThumbnailSvg(innerGraphic) ?? innerGraphic;
}
