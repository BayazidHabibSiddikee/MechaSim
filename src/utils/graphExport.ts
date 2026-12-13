import { ScopeFftResult, ScopeSampleFrame } from '../engine/scopeStream';
import { MonteCarloResult, SpiceSweepResult } from '../engine/spiceSweepAndMonteCarlo';
import { DisplacementStepPoint, TelemetryPoint } from '../components/TelemetryGraph';

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function sanitizeExportSlug(raw: string, fallback = 'graph'): string {
  const slug = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return slug || fallback;
}

export function triggerBlobDownload(blob: Blob, filename: string): void {
  if (typeof document === 'undefined') return;
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function downloadTextArtifact(
  content: string,
  filename: string,
  mimeType = 'text/plain;charset=utf-8'
): void {
  const blob = new Blob([content], { type: mimeType });
  triggerBlobDownload(blob, filename);
}

/**
 * Rasterizes a standalone SVG string onto an offscreen 2x high-DPI canvas and downloads a PNG.
 */
export async function exportSvgStringToPng(
  svgMarkup: string,
  filename: string,
  width = 960,
  height = 540
): Promise<void> {
  if (typeof document === 'undefined') return;
  const svgBlob = new Blob([svgMarkup], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(svgBlob);

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.decoding = 'async';
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error('Failed to rasterize SVG graph to PNG'));
      image.src = url;
    });

    const scale = 2;
    const canvas = document.createElement('canvas');
    canvas.width = width * scale;
    canvas.height = height * scale;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.scale(scale, scale);
    ctx.fillStyle = '#070c15';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);

    const pngBlob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), 'image/png', 1.0)
    );
    if (pngBlob) {
      triggerBlobDownload(pngBlob, filename.endsWith('.png') ? filename : `${filename}.png`);
    }
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * Serializes a live DOM <svg> chart element and downloads it as either .svg or high-DPI .png.
 */
export async function exportDomSvgElement(
  svgEl: SVGSVGElement | null,
  filenameBase: string,
  format: 'svg' | 'png',
  titleBanner?: string
): Promise<void> {
  if (!svgEl) return;
  const clone = svgEl.cloneNode(true) as SVGSVGElement;
  clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');

  const vb = svgEl.viewBox?.baseVal;
  const width = vb && vb.width > 0 ? vb.width : svgEl.clientWidth || 720;
  const height = vb && vb.height > 0 ? vb.height : svgEl.clientHeight || 320;
  clone.setAttribute('width', String(width));
  clone.setAttribute('height', String(height));

  if (titleBanner && typeof document !== 'undefined') {
    const titleText = document.createElementNS('http://www.w3.org/2000/svg', 'text');
    titleText.setAttribute('x', '12');
    titleText.setAttribute('y', '14');
    titleText.setAttribute('fill', '#e2e8f0');
    titleText.setAttribute('font-family', 'IBM Plex Mono, monospace');
    titleText.setAttribute('font-size', '10');
    titleText.setAttribute('font-weight', 'bold');
    titleText.textContent = titleBanner;
    clone.appendChild(titleText);
  }

  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n${new XMLSerializer().serializeToString(clone)}`;
  if (format === 'svg') {
    downloadTextArtifact(
      xml,
      filenameBase.endsWith('.svg') ? filenameBase : `${filenameBase}.svg`,
      'image/svg+xml;charset=utf-8'
    );
  } else {
    await exportSvgStringToPng(
      xml,
      filenameBase.endsWith('.png') ? filenameBase : `${filenameBase}.png`,
      width,
      height
    );
  }
}

/**
 * Exports an HTML5 <canvas> (such as the 4-channel Oscilloscope canvas) with an engineering title banner to PNG.
 */
export async function exportCanvasGraphToPng(
  sourceCanvas: HTMLCanvasElement | null,
  filename: string,
  headerTitle: string,
  subtitle: string
): Promise<void> {
  if (!sourceCanvas || typeof document === 'undefined') return;
  const headerH = 44;
  const srcW = Math.max(640, sourceCanvas.width || sourceCanvas.clientWidth || 800);
  const srcH = Math.max(240, sourceCanvas.height || sourceCanvas.clientHeight || 300);

  const outCanvas = document.createElement('canvas');
  outCanvas.width = srcW;
  outCanvas.height = srcH + headerH;
  const ctx = outCanvas.getContext('2d');
  if (!ctx) return;

  // Dark instrument frame
  ctx.fillStyle = '#090d16';
  ctx.fillRect(0, 0, outCanvas.width, outCanvas.height);

  // Header strip
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, 0, outCanvas.width, headerH);
  ctx.strokeStyle = '#1e293b';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, headerH - 0.5);
  ctx.lineTo(outCanvas.width, headerH - 0.5);
  ctx.stroke();

  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 13px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText(headerTitle, 14, 18);

  ctx.fillStyle = '#38bdf8';
  ctx.font = '11px "IBM Plex Mono", monospace';
  ctx.fillText(subtitle, 14, 34);

  ctx.drawImage(sourceCanvas, 0, headerH, srcW, srcH);

  const blob = await new Promise<Blob | null>((resolve) =>
    outCanvas.toBlob((b) => resolve(b), 'image/png', 1.0)
  );
  if (blob) {
    triggerBlobDownload(blob, filename.endsWith('.png') ? filename : `${filename}.png`);
  }
}

export interface ScopeExportChannelDescriptor {
  slotName: string; // e.g. CH1, CH2, MATH
  channelId: string;
  label: string;
  unit: string;
  color: string;
}

/**
 * Builds a multi-channel CSV containing all enabled Oscilloscope channels over time.
 */
export function buildMultiChannelScopeCsv(
  frames: ReadonlyArray<ScopeSampleFrame>,
  channels: ReadonlyArray<ScopeExportChannelDescriptor>
): string {
  const activeCols = channels.filter((c) => c.channelId);
  const headerCols = [
    'time_s',
    ...activeCols.map(
      (c) => `"${c.slotName} ${c.label.replace(/"/g, '""')}${c.unit ? ` (${c.unit})` : ''}"`
    ),
  ];
  const lines = [headerCols.join(',')];

  for (const frame of frames) {
    const hasAny = activeCols.some((c) => frame.values[c.channelId] !== undefined);
    if (!hasAny) continue;
    const row = [
      frame.t.toFixed(6),
      ...activeCols.map((c) => {
        const v = frame.values[c.channelId];
        return v !== undefined && Number.isFinite(v) ? v.toFixed(5) : '';
      }),
    ];
    lines.push(row.join(','));
  }

  return `${lines.join('\n')}\n`;
}

/**
 * Generates a standalone, publication-grade vector SVG plot of the Oscilloscope
 * time-domain waveforms or FFT spectrum.
 */
export function buildOscilloscopeSvg(options: {
  title: string;
  layoutMode: 'overlay' | 'stacked' | 'fft';
  frames: ReadonlyArray<ScopeSampleFrame>;
  channels: ReadonlyArray<ScopeExportChannelDescriptor>;
  fftResult?: ScopeFftResult | null;
  fftYScale?: 'db' | 'linear';
}): string {
  const width = 920;
  const height = 460;
  const padL = 68;
  const padR = 32;
  const padT = 56;
  const padB = 46;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const lines: string[] = [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-label="${escapeXml(options.title)}">`,
    `  <rect width="${width}" height="${height}" fill="#090d16" rx="10" />`,
    `  <rect x="${padL}" y="${padT}" width="${plotW}" height="${plotH}" fill="#0c121e" stroke="#1e293b" stroke-width="1.2" />`,
    `  <text x="${padL}" y="26" fill="#f8fafc" font-family="Plus Jakarta Sans, system-ui, sans-serif" font-size="15" font-weight="700">${escapeXml(options.title)}</text>`,
  ];

  // Legend row
  let legendX = padL;
  for (const ch of options.channels) {
    const txt = `${ch.slotName}: ${ch.label}${ch.unit ? ` (${ch.unit})` : ''}`;
    lines.push(
      `  <rect x="${legendX}" y="35" width="10" height="10" rx="2" fill="${ch.color}" />`,
      `  <text x="${legendX + 15}" y="44" fill="${ch.color}" font-family="IBM Plex Mono, monospace" font-size="11" font-weight="600">${escapeXml(txt)}</text>`
    );
    legendX += Math.max(130, txt.length * 6.8 + 28);
  }

  // Graticule grid (10x8 divisions)
  for (let gx = 1; gx < 10; gx++) {
    const x = (padL + (gx / 10) * plotW).toFixed(1);
    lines.push(
      `  <line x1="${x}" y1="${padT}" x2="${x}" y2="${padT + plotH}" stroke="#1e293b" stroke-dasharray="3 3" stroke-width="1" />`
    );
  }
  for (let gy = 1; gy < 8; gy++) {
    const y = (padT + (gy / 8) * plotH).toFixed(1);
    lines.push(
      `  <line x1="${padL}" y1="${y}" x2="${padL + plotW}" y2="${y}" stroke="#1e293b" stroke-dasharray="3 3" stroke-width="1" />`
    );
  }

  // FFT Spectrum Export Mode
  if (options.layoutMode === 'fft' && options.fftResult && options.fftResult.bins.length > 0) {
    const bins = options.fftResult.bins;
    const isDb = (options.fftYScale ?? 'db') === 'db';
    const maxFreq = Math.max(1, options.fftResult.nyquistHz);
    const maxBinDb = Math.max(0, ...bins.map((b) => (Number.isFinite(b.db) ? b.db : -80)));
    const minY = isDb ? -80 : 0;
    const maxY = isDb
      ? Math.max(20, Math.ceil((maxBinDb + 10) / 10) * 10)
      : Math.max(1, options.fftResult.fundamentalMag * 1.2);

    const pts = bins
      .map((b) => {
        const x = padL + (b.freqHz / maxFreq) * plotW;
        const rawY = isDb ? b.db : b.magnitude;
        const normY = Math.max(0, Math.min(1, (rawY - minY) / Math.max(1e-6, maxY - minY)));
        const y = padT + plotH - normY * plotH;
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ');

    const color = options.channels[0]?.color ?? '#22c55e';
    lines.push(
      `  <polyline fill="none" stroke="${color}" stroke-width="2.2" points="${pts}" />`,
      `  <text x="${padL + plotW / 2}" y="${height - 12}" text-anchor="middle" fill="#94a3b8" font-family="IBM Plex Mono, monospace" font-size="11">Frequency (0 Hz – ${maxFreq.toFixed(1)} Hz) · Fundamental f0 = ${options.fftResult.fundamentalHz.toFixed(1)} Hz · THD = ${options.fftResult.thdPct.toFixed(2)}%</text>`
    );
    lines.push(`</svg>`);
    return lines.join('\n');
  }

  // Time-domain waveform traces
  const frames = options.frames;
  const activeChannels = options.channels.filter((c) => c.channelId);

  if (frames.length >= 2 && activeChannels.length > 0) {
    const tMin = frames[0].t;
    const tMax = Math.max(tMin + 1e-3, frames[frames.length - 1].t);

    activeChannels.forEach((ch, chIdx) => {
      const laneCount = options.layoutMode === 'stacked' ? activeChannels.length : 1;
      const laneIdx = options.layoutMode === 'stacked' ? chIdx : 0;
      const laneTop = padT + (laneIdx / laneCount) * plotH + 6;
      const laneH = plotH / laneCount - 12;

      let vMin = Infinity;
      let vMax = -Infinity;
      for (const f of frames) {
        const v = f.values[ch.channelId];
        if (v !== undefined && Number.isFinite(v)) {
          if (v < vMin) vMin = v;
          if (v > vMax) vMax = v;
        }
      }
      if (!Number.isFinite(vMin) || !Number.isFinite(vMax)) {
        vMin = -1;
        vMax = 1;
      }
      if (Math.abs(vMax - vMin) < 1e-4) {
        vMin -= 1;
        vMax += 1;
      }

      const pts: string[] = [];
      for (const f of frames) {
        const v = f.values[ch.channelId];
        if (v === undefined || !Number.isFinite(v)) continue;
        const x = padL + ((f.t - tMin) / (tMax - tMin)) * plotW;
        const y = laneTop + laneH - ((v - vMin) / (vMax - vMin)) * laneH;
        pts.push(`${x.toFixed(1)},${y.toFixed(1)}`);
      }

      if (pts.length >= 2) {
        lines.push(
          `  <polyline fill="none" stroke="${ch.color}" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round" points="${pts.join(' ')}" />`
        );
      }

      lines.push(
        `  <text x="${padL - 8}" y="${(laneTop + 10).toFixed(1)}" text-anchor="end" fill="${ch.color}" font-family="IBM Plex Mono, monospace" font-size="10">${vMax.toFixed(1)}${escapeXml(ch.unit)}</text>`,
        `  <text x="${padL - 8}" y="${(laneTop + laneH).toFixed(1)}" text-anchor="end" fill="${ch.color}" font-family="IBM Plex Mono, monospace" font-size="10">${vMin.toFixed(1)}${escapeXml(ch.unit)}</text>`
      );
    });

    lines.push(
      `  <text x="${padL}" y="${height - 14}" fill="#94a3b8" font-family="IBM Plex Mono, monospace" font-size="11">t = ${tMin.toFixed(3)} s</text>`,
      `  <text x="${padL + plotW}" y="${height - 14}" text-anchor="end" fill="#94a3b8" font-family="IBM Plex Mono, monospace" font-size="11">t = ${tMax.toFixed(3)} s (Δt = ${(tMax - tMin).toFixed(3)} s)</text>`
    );
  } else {
    lines.push(
      `  <text x="${padL + plotW / 2}" y="${padT + plotH / 2}" text-anchor="middle" fill="#64748b" font-family="IBM Plex Mono, monospace" font-size="13">No oscilloscope samples recorded in window</text>`
    );
  }

  lines.push(`</svg>`);
  return lines.join('\n');
}

/**
 * Generates a standalone vector SVG plot for Diagnostics Pressure & Flow telemetry.
 */
export function buildTelemetryPressureFlowSvg(
  componentName: string,
  series: ReadonlyArray<TelemetryPoint>,
  isDoubleCylinder: boolean
): string {
  const width = 880;
  const height = 420;
  const padL = 64;
  const padR = 64;
  const padT = 54;
  const padB = 44;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const tMin = series[0]?.t ?? 0;
  const tMax = Math.max(tMin + 0.1, series[series.length - 1]?.t ?? 1);

  let maxP = 10;
  let maxQ = 5;
  for (const pt of series) {
    if (pt.pressure > maxP) maxP = pt.pressure;
    if (pt.pressureB !== undefined && pt.pressureB > maxP) maxP = pt.pressureB;
    if (pt.flow > maxQ) maxQ = pt.flow;
  }
  maxP = Math.ceil(maxP * 1.1);
  maxQ = Math.ceil(maxQ * 1.1);

  const mapX = (t: number) => padL + ((t - tMin) / (tMax - tMin)) * plotW;
  const mapYP = (p: number) => padT + plotH - (Math.max(0, p) / Math.max(1, maxP)) * plotH;
  const mapYQ = (q: number) => padT + plotH - (Math.max(0, q) / Math.max(1, maxQ)) * plotH;

  const pPts = series.map((pt) => `${mapX(pt.t).toFixed(1)},${mapYP(pt.pressure).toFixed(1)}`).join(' ');
  const pbPts = isDoubleCylinder
    ? series
        .map((pt) => `${mapX(pt.t).toFixed(1)},${mapYP(pt.pressureB ?? 0).toFixed(1)}`)
        .join(' ')
    : '';
  const qPts = series.map((pt) => `${mapX(pt.t).toFixed(1)},${mapYQ(pt.flow).toFixed(1)}`).join(' ');

  const lines: string[] = [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-label="MechaSim Pressure and Flow Graph - ${escapeXml(componentName)}">`,
    `  <rect width="${width}" height="${height}" fill="#090d16" rx="10" />`,
    `  <rect x="${padL}" y="${padT}" width="${plotW}" height="${plotH}" fill="#0c121e" stroke="#1e293b" stroke-width="1.2" />`,
    `  <text x="${padL}" y="26" fill="#f8fafc" font-family="Plus Jakarta Sans, system-ui, sans-serif" font-size="15" font-weight="700">MechaSim Diagnostics — ${escapeXml(componentName)} (Pressure &amp; Flow)</text>`,
    `  <text x="${padL}" y="44" fill="#38bdf8" font-family="IBM Plex Mono, monospace" font-size="11">● Port A Pressure (bar)   ${isDoubleCylinder ? '● Port B Pressure (bar)   ' : ''}● Flow Rate Q (L/min)</text>`,
  ];

  for (let i = 0; i <= 4; i++) {
    const frac = i / 4;
    const y = padT + frac * plotH;
    const pVal = ((1 - frac) * maxP).toFixed(1);
    const qVal = ((1 - frac) * maxQ).toFixed(1);
    lines.push(
      `  <line x1="${padL}" y1="${y.toFixed(1)}" x2="${padL + plotW}" y2="${y.toFixed(1)}" stroke="#1e293b" stroke-dasharray="3 3" />`,
      `  <text x="${padL - 8}" y="${(y + 4).toFixed(1)}" text-anchor="end" fill="#38bdf8" font-family="IBM Plex Mono, monospace" font-size="10">${pVal} bar</text>`,
      `  <text x="${padL + plotW + 8}" y="${(y + 4).toFixed(1)}" fill="#10b981" font-family="IBM Plex Mono, monospace" font-size="10">${qVal} L/m</text>`
    );
  }

  if (pPts) {
    lines.push(`  <polyline fill="none" stroke="#0ea5e9" stroke-width="2.4" points="${pPts}" />`);
  }
  if (pbPts) {
    lines.push(
      `  <polyline fill="none" stroke="#818cf8" stroke-width="2" stroke-dasharray="5 3" points="${pbPts}" />`
    );
  }
  if (qPts) {
    lines.push(`  <polyline fill="none" stroke="#10b981" stroke-width="2.2" points="${qPts}" />`);
  }

  lines.push(
    `  <text x="${padL}" y="${height - 14}" fill="#94a3b8" font-family="IBM Plex Mono, monospace" font-size="11">t = ${tMin.toFixed(2)} s</text>`,
    `  <text x="${padL + plotW}" y="${height - 14}" text-anchor="end" fill="#94a3b8" font-family="IBM Plex Mono, monospace" font-size="11">t = ${tMax.toFixed(2)} s</text>`,
    `</svg>`
  );
  return lines.join('\n');
}

/**
 * Generates a standalone vector SVG plot for the FluidSIM Displacement-Step Diagram.
 */
export function buildDisplacementStepSvg(
  displacementSeries: ReadonlyArray<DisplacementStepPoint>,
  cylTracks: ReadonlyArray<{ key: string; label: string; color: string }>,
  digitalTracks: ReadonlyArray<{ key: string; label: string; color: string }>
): string {
  const width = 900;
  const height = 460;
  const padL = 92;
  const padR = 28;
  const padT = 50;
  const padB = 40;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const tMin = displacementSeries[0]?.t ?? 0;
  const tMax = Math.max(tMin + 0.1, displacementSeries[displacementSeries.length - 1]?.t ?? 1);
  const mapX = (t: number) => padL + ((t - tMin) / (tMax - tMin)) * plotW;

  const lines: string[] = [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-label="MechaSim Displacement-Step Diagram">`,
    `  <rect width="${width}" height="${height}" fill="#090d16" rx="10" />`,
    `  <rect x="${padL}" y="${padT}" width="${plotW}" height="${plotH}" fill="#0c121e" stroke="#1e293b" stroke-width="1.2" />`,
    `  <text x="${padL}" y="26" fill="#f8fafc" font-family="Plus Jakarta Sans, system-ui, sans-serif" font-size="15" font-weight="700">MechaSim Mechatronics — Displacement-Step Diagram</text>`,
  ];

  const cylH = digitalTracks.length > 0 ? plotH * 0.45 : plotH;
  const digTop = padT + cylH + 14;
  const digH = Math.max(40, plotH - cylH - 14);

  // Cylinder stroke band (0..100%)
  for (const tr of cylTracks) {
    const pts = displacementSeries
      .map((pt) => {
        const val = Math.max(0, Math.min(100, Number(pt[tr.key] ?? 0)));
        const y = padT + cylH - (val / 100) * cylH;
        return `${mapX(pt.t).toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ');
    if (pts) {
      lines.push(
        `  <polyline fill="none" stroke="${tr.color}" stroke-width="2.4" points="${pts}" />`,
        `  <text x="${padL - 8}" y="${(padT + 14).toFixed(1)}" text-anchor="end" fill="${tr.color}" font-family="IBM Plex Mono, monospace" font-size="10">${escapeXml(tr.label)} (0-100%)</text>`
      );
    }
  }

  // Digital step tracks
  if (digitalTracks.length > 0) {
    const laneH = digH / digitalTracks.length;
    digitalTracks.forEach((tr, idx) => {
      const laneBaseY = digTop + (idx + 1) * laneH - 4;
      const laneHighY = laneBaseY - laneH * 0.65;
      const pts: string[] = [];
      let prevY: number | null = null;
      for (const pt of displacementSeries) {
        const x = mapX(pt.t);
        const y = pt[tr.key] ? laneHighY : laneBaseY;
        if (prevY !== null && prevY !== y) {
          pts.push(`${x.toFixed(1)},${prevY.toFixed(1)}`);
        }
        pts.push(`${x.toFixed(1)},${y.toFixed(1)}`);
        prevY = y;
      }
      if (pts.length > 0) {
        lines.push(
          `  <polyline fill="none" stroke="${tr.color}" stroke-width="2" points="${pts.join(' ')}" />`,
          `  <text x="${padL - 8}" y="${(laneBaseY - 2).toFixed(1)}" text-anchor="end" fill="${tr.color}" font-family="IBM Plex Mono, monospace" font-size="10">${escapeXml(tr.label)}</text>`
        );
      }
    });
  }

  lines.push(
    `  <text x="${padL}" y="${height - 12}" fill="#94a3b8" font-family="IBM Plex Mono, monospace" font-size="11">t = ${tMin.toFixed(2)} s</text>`,
    `  <text x="${padL + plotW}" y="${height - 12}" text-anchor="end" fill="#94a3b8" font-family="IBM Plex Mono, monospace" font-size="11">t = ${tMax.toFixed(2)} s</text>`,
    `</svg>`
  );
  return lines.join('\n');
}

/**
 * Exports multi-trace SPICE parameter sweep data to CSV.
 */
export function buildSpiceSweepCsv(result: SpiceSweepResult): string {
  const header = [
    'trace_id',
    'trace_label',
    'param_value',
    'param_unit',
    `"${result.xAxisLabel} (${result.xAxisUnit})"`,
    `"${result.primaryYLabel} (${result.primaryYUnit})"`,
    `"${result.secondaryYLabel} (${result.secondaryYUnit})"`,
    'S11_dB',
    'S21_dB',
    'Zin_ohm',
    'VSWR',
  ].join(',');

  const rows: string[] = [header];
  for (const tr of result.traces) {
    for (const pt of tr.points) {
      rows.push(
        [
          tr.id,
          `"${tr.label.replace(/"/g, '""')}"`,
          tr.paramValue,
          tr.paramUnit,
          pt.x,
          pt.yPrimary,
          pt.ySecondary,
          pt.s11Db,
          pt.s21Db,
          pt.zinOhm,
          pt.vswr,
        ].join(',')
      );
    }
  }
  return `${rows.join('\n')}\n`;
}

/**
 * Exports Monte Carlo statistical tolerance envelope and trial distribution to CSV.
 */
export function buildMonteCarloCsv(result: MonteCarloResult): string {
  const lines: string[] = [
    `# MechaSim Monte Carlo Statistical Tolerance & Yield Report`,
    `# Metric: ${result.metricName} (${result.metricUnit})`,
    `# Runs: ${result.config.runs}, Seed: ${result.config.seed}, Distribution: ${result.config.distribution}`,
    `# Mean: ${result.meanMetric}, StdDev: ${result.stdDevMetric}, Cpk: ${result.cpk}, Yield: ${result.yieldPct}%`,
    `x_value,nominal_y,mean_y,min_y,max_y,minus_1sigma_y,plus_1sigma_y`,
  ];
  for (const pt of result.envelope) {
    lines.push(
      [
        pt.x.toFixed(4),
        pt.nominalY,
        pt.meanY,
        pt.minY,
        pt.maxY,
        pt.minusOneSigmaY,
        pt.plusOneSigmaY,
      ].join(',')
    );
  }
  return `${lines.join('\n')}\n`;
}
