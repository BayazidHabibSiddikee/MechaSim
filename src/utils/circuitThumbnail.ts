import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { CircuitComponent, CircuitConnection, CircuitData, Point } from '../types/circuit';
import { SYMBOL_MAP, findPortOnComponent } from '../symbols/catalog';
import { SymbolGraphic } from '../symbols/renderer';

export const CIRCUIT_THUMBNAIL_WIDTH = 192;
export const CIRCUIT_THUMBNAIL_HEIGHT = 120;
export const CIRCUIT_THUMBNAIL_BG = '#F8FAFC';

export interface CircuitBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  width: number;
  height: number;
}

function getRotatedComponentBounds(comp: CircuitComponent): {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
} {
  const cx = comp.x + comp.width / 2;
  const cy = comp.y + comp.height / 2;
  const rot = (((comp.rotation || 0) % 360) + 360) % 360;
  const swap = rot === 90 || rot === 270;
  const effW = swap ? comp.height : comp.width;
  const effH = swap ? comp.width : comp.height;
  return {
    minX: cx - effW / 2,
    minY: cy - effH / 2,
    maxX: cx + effW / 2,
    maxY: cy + effH / 2,
  };
}

export function computeCircuitSchematicBounds(circuit: CircuitData): CircuitBounds | null {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const comp of circuit.components) {
    const b = getRotatedComponentBounds(comp);
    if (b.minX < minX) minX = b.minX;
    if (b.minY < minY) minY = b.minY;
    if (b.maxX > maxX) maxX = b.maxX;
    if (b.maxY > maxY) maxY = b.maxY;
  }

  for (const conn of circuit.connections) {
    for (const pt of conn.points ?? []) {
      if (!Number.isFinite(pt.x) || !Number.isFinite(pt.y)) continue;
      if (pt.x < minX) minX = pt.x;
      if (pt.y < minY) minY = pt.y;
      if (pt.x > maxX) maxX = pt.x;
      if (pt.y > maxY) maxY = pt.y;
    }
  }

  if (!Number.isFinite(minX) || !Number.isFinite(minY)) {
    return null;
  }

  return {
    minX,
    minY,
    maxX,
    maxY,
    width: Math.max(1, maxX - minX),
    height: Math.max(1, maxY - minY),
  };
}

function resolveConnectionPoints(
  conn: CircuitConnection,
  compMap: Map<string, CircuitComponent>
): Point[] {
  if (conn.points && conn.points.length >= 2) {
    return conn.points;
  }
  const fromComp = compMap.get(conn.from_component);
  const toComp = compMap.get(conn.to_component);
  if (!fromComp || !toComp) return [];
  const p1 = findPortOnComponent(fromComp, conn.from_port)?.pos;
  const p2 = findPortOnComponent(toComp, conn.to_port)?.pos;
  if (!p1 || !p2) return [];
  return [p1, p2];
}

function resolveThumbnailWireColor(
  conn: CircuitConnection,
  compMap: Map<string, CircuitComponent>,
  circuitMode?: CircuitData['mode']
): string {
  if (conn.color && /^#[0-9a-fA-F]{3,6}$/.test(conn.color)) {
    return conn.color;
  }
  const fromComp = compMap.get(conn.from_component);
  const domain = fromComp ? SYMBOL_MAP[fromComp.type]?.domain : undefined;
  if (domain === 'electrical' || domain === 'digital' || circuitMode === 'electrical') {
    return '#B45309';
  }
  if (domain === 'pneumatic' || circuitMode === 'pneumatic') {
    return '#0284C7';
  }
  return '#0369A1';
}

function renderThumbnailComponent(comp: CircuitComponent): React.ReactNode {
  const cx = comp.x + comp.width / 2;
  const cy = comp.y + comp.height / 2;
  const rot = comp.rotation || 0;

  // Render sticky notes using pure SVG primitives (avoid <foreignObject> canvas tainting).
  if (comp.type === 'sticky_note') {
    return React.createElement(
      'g',
      {
        key: comp.id,
        transform: `rotate(${rot}, ${cx}, ${cy}) translate(${comp.x}, ${comp.y})`,
      },
      React.createElement('rect', {
        x: 0,
        y: 0,
        width: comp.width,
        height: comp.height,
        rx: 4,
        fill: '#FDE68A',
        stroke: '#D97706',
        strokeWidth: 2,
      }),
      React.createElement('line', {
        x1: 8,
        y1: Math.min(20, comp.height * 0.35),
        x2: Math.max(12, comp.width - 10),
        y2: Math.min(20, comp.height * 0.35),
        stroke: '#92400E',
        strokeWidth: 2,
      }),
      React.createElement('line', {
        x1: 8,
        y1: Math.min(34, comp.height * 0.62),
        x2: Math.max(12, comp.width * 0.7),
        y2: Math.min(34, comp.height * 0.62),
        stroke: '#92400E',
        strokeWidth: 1.5,
        opacity: 0.7,
      })
    );
  }

  return React.createElement(
    'g',
    {
      key: comp.id,
      transform: `rotate(${rot}, ${cx}, ${cy}) translate(${comp.x}, ${comp.y})`,
    },
    React.createElement(SymbolGraphic, {
      type: comp.type,
      width: comp.width,
      height: comp.height,
      properties: comp.properties,
      thumbnail: true,
    })
  );
}

/**
 * Builds a clean standalone SVG schematic fitted around all components and wires
 * for compact PNG thumbnail rasterization.
 */
export function buildCircuitThumbnailSvgMarkup(
  circuit: CircuitData,
  width = CIRCUIT_THUMBNAIL_WIDTH,
  height = CIRCUIT_THUMBNAIL_HEIGHT,
  backgroundColor = CIRCUIT_THUMBNAIL_BG
): string {
  const safeW = Math.max(32, Math.round(width));
  const safeH = Math.max(24, Math.round(height));
  const bounds = computeCircuitSchematicBounds(circuit);

  if (!bounds) {
    const emptySvg = React.createElement(
      'svg',
      {
        xmlns: 'http://www.w3.org/2000/svg',
        width: safeW,
        height: safeH,
        viewBox: `0 0 ${safeW} ${safeH}`,
      },
      React.createElement('rect', {
        x: 0,
        y: 0,
        width: safeW,
        height: safeH,
        fill: backgroundColor,
      }),
      React.createElement('rect', {
        x: 8,
        y: 8,
        width: safeW - 16,
        height: safeH - 16,
        rx: 4,
        fill: 'none',
        stroke: '#CBD5E1',
        strokeWidth: 1.2,
        strokeDasharray: '4 3',
      }),
      React.createElement('line', {
        x1: safeW / 2 - 14,
        y1: safeH / 2,
        x2: safeW / 2 + 14,
        y2: safeH / 2,
        stroke: '#94A3B8',
        strokeWidth: 1.2,
      }),
      React.createElement('line', {
        x1: safeW / 2,
        y1: safeH / 2 - 14,
        x2: safeW / 2,
        y2: safeH / 2 + 14,
        stroke: '#94A3B8',
        strokeWidth: 1.2,
      })
    );
    return renderToStaticMarkup(emptySvg);
  }

  const padding = Math.max(20, Math.max(bounds.width, bounds.height) * 0.1);
  const paddedMinX = bounds.minX - padding;
  const paddedMinY = bounds.minY - padding;
  const paddedW = bounds.width + padding * 2;
  const paddedH = bounds.height + padding * 2;

  const margin = 6;
  const innerW = Math.max(16, safeW - margin * 2);
  const innerH = Math.max(16, safeH - margin * 2);
  const scale = Math.min(innerW / paddedW, innerH / paddedH);
  const offsetX = margin + (innerW - paddedW * scale) / 2 - paddedMinX * scale;
  const offsetY = margin + (innerH - paddedH * scale) / 2 - paddedMinY * scale;

  // Keep wire strokes legible (~1.5px in output pixels) even for wide schematics
  const wireStrokeWidth = Math.max(1.8, Math.min(10, 1.5 / Math.max(0.05, scale)));
  const compMap = new Map(circuit.components.map((c) => [c.id, c]));

  const wireElements = circuit.connections.map((conn) => {
    const pts = resolveConnectionPoints(conn, compMap);
    if (pts.length < 2) return null;
    const pointsAttr = pts.map((p) => `${Math.round(p.x * 10) / 10},${Math.round(p.y * 10) / 10}`).join(' ');
    return React.createElement('polyline', {
      key: conn.id,
      points: pointsAttr,
      fill: 'none',
      stroke: resolveThumbnailWireColor(conn, compMap, circuit.mode),
      strokeWidth: wireStrokeWidth,
      strokeLinejoin: 'round',
      strokeLinecap: 'round',
    });
  });

  const componentElements = circuit.components.map((comp) => renderThumbnailComponent(comp));

  const svgElement = React.createElement(
    'svg',
    {
      xmlns: 'http://www.w3.org/2000/svg',
      width: safeW,
      height: safeH,
      viewBox: `0 0 ${safeW} ${safeH}`,
    },
    React.createElement('rect', {
      x: 0,
      y: 0,
      width: safeW,
      height: safeH,
      fill: backgroundColor,
    }),
    React.createElement(
      'g',
      {
        transform: `translate(${offsetX.toFixed(2)}, ${offsetY.toFixed(2)}) scale(${scale.toFixed(4)})`,
      },
      wireElements,
      componentElements
    )
  );

  // Strip any unexpected <foreignObject> tags to ensure safe non-tainted canvas rasterization
  return renderToStaticMarkup(svgElement).replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, '');
}

/**
 * Rasterizes standalone SVG markup into a compact `data:image/png;base64,...` data URL.
 * Returns `null` safely in non-DOM / SSR environments or if canvas encoding is unavailable.
 */
export async function rasterizeSvgMarkupToPngDataUrl(
  svgMarkup: string,
  width = CIRCUIT_THUMBNAIL_WIDTH,
  height = CIRCUIT_THUMBNAIL_HEIGHT,
  backgroundColor = CIRCUIT_THUMBNAIL_BG
): Promise<string | null> {
  if (typeof document === 'undefined' || typeof Image === 'undefined') {
    return null;
  }

  const safeW = Math.max(32, Math.round(width));
  const safeH = Math.max(24, Math.round(height));
  const canUseObjectUrl =
    typeof Blob !== 'undefined' &&
    typeof URL !== 'undefined' &&
    typeof URL.createObjectURL === 'function';

  let objectUrl: string | null = null;
  const imgSrc = canUseObjectUrl
    ? (objectUrl = URL.createObjectURL(new Blob([svgMarkup], { type: 'image/svg+xml;charset=utf-8' })))
    : `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgMarkup)}`;

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.decoding = 'async';
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error('Thumbnail SVG load failed'));
      image.src = imgSrc;
    });

    const canvas = document.createElement('canvas');
    canvas.width = safeW;
    canvas.height = safeH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    ctx.fillStyle = backgroundColor;
    ctx.fillRect(0, 0, safeW, safeH);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, safeW, safeH);

    const pngDataUrl = canvas.toDataURL('image/png');
    return typeof pngDataUrl === 'string' && pngDataUrl.startsWith('data:image/png')
      ? pngDataUrl
      : null;
  } catch {
    return null;
  } finally {
    if (objectUrl && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
      URL.revokeObjectURL(objectUrl);
    }
  }
}

/**
 * Generates a small PNG schematic preview (`data:image/png;base64,...`) for a circuit.
 */
export async function generateCircuitThumbnailPng(
  circuit: CircuitData,
  options?: {
    width?: number;
    height?: number;
    backgroundColor?: string;
  }
): Promise<string | null> {
  const width = options?.width ?? CIRCUIT_THUMBNAIL_WIDTH;
  const height = options?.height ?? CIRCUIT_THUMBNAIL_HEIGHT;
  const backgroundColor = options?.backgroundColor ?? CIRCUIT_THUMBNAIL_BG;
  const svgMarkup = buildCircuitThumbnailSvgMarkup(circuit, width, height, backgroundColor);
  return rasterizeSvgMarkupToPngDataUrl(svgMarkup, width, height, backgroundColor);
}

const PNG_DATA_URL_PREFIX = 'data:image/png;base64,';

/** Decodes a `data:image/png;base64,...` data URL into raw PNG bytes without Node-only Buffer. */
export function pngDataUrlToUint8Array(dataUrl: string): Uint8Array | null {
  if (typeof dataUrl !== 'string' || !dataUrl.startsWith(PNG_DATA_URL_PREFIX)) {
    return null;
  }
  const b64 = dataUrl.slice(PNG_DATA_URL_PREFIX.length).trim();
  if (!b64) return null;
  try {
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) {
      bytes[i] = bin.charCodeAt(i);
    }
    return bytes;
  } catch {
    return null;
  }
}

/** Encodes raw PNG bytes into a `data:image/png;base64,...` data URL. */
export function uint8ArrayToPngDataUrl(bytes: Uint8Array): string {
  let bin = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    bin += String.fromCharCode(...chunk);
  }
  return `${PNG_DATA_URL_PREFIX}${btoa(bin)}`;
}
