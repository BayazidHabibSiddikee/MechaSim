export interface PngExportResult {
  filename: string;
  widthPx: number;
  heightPx: number;
  scale: number;
}

export interface PngExportOptions {
  scale?: number;
  maxDimension?: number;
  backgroundColor?: string;
}

export function sanitizeExportFilename(name: string, ext: 'png' | 'svg' = 'png'): string {
  const slug = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return `${slug || 'circuit'}.${ext}`;
}

export function computeHighResScale(
  width: number,
  height: number,
  desiredScale = 3,
  maxDimension = 4096
): number {
  const safeW = Math.max(1, width);
  const safeH = Math.max(1, height);
  const maxAllowedScale = Math.min(maxDimension / safeW, maxDimension / safeH);
  const clamped = Math.min(desiredScale, Math.max(1, maxAllowedScale));
  return Math.max(1, Math.round(clamped * 100) / 100);
}

/**
 * Ensures serialized SVG markup has explicit xmlns, width, height, viewBox,
 * and an opaque schematic paper background rect for crisp PNG rasterization.
 */
export function buildStandaloneSvgForExport(
  rawSvgMarkup: string,
  width: number,
  height: number,
  backgroundColor = '#F8FAFC'
): string {
  const safeW = Math.max(1, Math.round(width));
  const safeH = Math.max(1, Math.round(height));
  const openTagMatch = rawSvgMarkup.match(/<svg\b([^>]*)>/i);
  if (!openTagMatch) {
    return rawSvgMarkup;
  }

  let attrs = openTagMatch[1] ?? '';
  attrs = attrs
    .replace(/\s+width="[^"]*"/gi, '')
    .replace(/\s+height="[^"]*"/gi, '')
    .replace(/\s+viewBox="[^"]*"/gi, '');

  if (!/\bxmlns=/.test(attrs)) {
    attrs += ' xmlns="http://www.w3.org/2000/svg"';
  }
  attrs += ` width="${safeW}" height="${safeH}" viewBox="0 0 ${safeW} ${safeH}"`;

  const bgRect =
    backgroundColor === 'transparent'
      ? ''
      : `<rect data-export-bg="true" x="0" y="0" width="${safeW}" height="${safeH}" fill="${backgroundColor}"/>`;
  const replaced = rawSvgMarkup.replace(/<svg\b[^>]*>/i, `<svg${attrs}>${bgRect}`);
  return replaced;
}

export async function exportSvgElementToPng(
  svgElement: SVGSVGElement,
  circuitName: string,
  options?: PngExportOptions
): Promise<PngExportResult> {
  const rect = svgElement.getBoundingClientRect();
  const width = Math.max(1, Math.round(rect.width || svgElement.clientWidth || 1200));
  const height = Math.max(1, Math.round(rect.height || svgElement.clientHeight || 800));

  const desiredScale = options?.scale ?? Math.max(2, Math.min(3, Math.ceil(window.devicePixelRatio || 2)));
  const scale = computeHighResScale(width, height, desiredScale, options?.maxDimension ?? 4096);
  const widthPx = Math.max(1, Math.round(width * scale));
  const heightPx = Math.max(1, Math.round(height * scale));
  const backgroundColor = options?.backgroundColor ?? '#F8FAFC';

  const serialized = new XMLSerializer().serializeToString(svgElement);
  const standaloneSvg = buildStandaloneSvgForExport(serialized, width, height, backgroundColor);

  const svgBlob = new Blob([standaloneSvg], { type: 'image/svg+xml;charset=utf-8' });
  const svgUrl = URL.createObjectURL(svgBlob);

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.decoding = 'async';
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error('Failed to render schematic SVG into PNG image.'));
      image.src = svgUrl;
    });

    const canvas = document.createElement('canvas');
    canvas.width = widthPx;
    canvas.height = heightPx;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('2D canvas context unavailable for PNG export.');
    }

    if (backgroundColor !== 'transparent') {
      ctx.fillStyle = backgroundColor;
      ctx.fillRect(0, 0, widthPx, heightPx);
    } else {
      ctx.clearRect(0, 0, widthPx, heightPx);
    }
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.scale(scale, scale);
    ctx.drawImage(img, 0, 0, width, height);

    const filename = sanitizeExportFilename(circuitName, 'png');
    const pngBlob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), 'image/png')
    );

    const a = document.createElement('a');
    if (pngBlob) {
      const pngUrl = URL.createObjectURL(pngBlob);
      a.href = pngUrl;
      a.download = filename;
      a.click();
      window.setTimeout(() => URL.revokeObjectURL(pngUrl), 1000);
    } else {
      a.href = canvas.toDataURL('image/png');
      a.download = filename;
      a.click();
    }

    return { filename, widthPx, heightPx, scale };
  } finally {
    URL.revokeObjectURL(svgUrl);
  }
}
