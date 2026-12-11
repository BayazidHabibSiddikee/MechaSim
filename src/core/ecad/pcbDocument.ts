import { PcbLayoutResult } from '../../engine/ultiboardPcbEngine';
import { PcbPackageStyle } from '../../engine/ultiboardPcbEngine';

export interface PcbDocument {
  format: 'mechasim-pcb';
  version: 1;
  sourceCircuitId: string | null;
  layout: PcbLayoutResult;
}

export function createPcbDocument(layout: PcbLayoutResult, sourceCircuitId: string | null = null): PcbDocument {
  return { format: 'mechasim-pcb', version: 1, sourceCircuitId, layout: structuredClone(layout) };
}

export function serializePcbDocument(document: PcbDocument): string {
  return JSON.stringify(document);
}

export function restorePcbEditorOverrides(base: PcbLayoutResult, saved: PcbDocument) {
  const footprintOverrides: Record<string, PcbPackageStyle> = {};
  const placementOverrides: Record<string, { dxMm: number; dyMm: number; rotDeg: number }> = {};
  for (const footprint of saved.layout.footprints) {
    const original = base.footprints.find((item) => item.compId === footprint.compId);
    if (!original) continue;
    if (footprint.packageStyle !== original.packageStyle) {
      footprintOverrides[footprint.compId] = footprint.packageStyle;
    }
    if (footprint.xMm !== original.xMm || footprint.yMm !== original.yMm || footprint.rotationDeg !== original.rotationDeg) {
      placementOverrides[footprint.compId] = {
        dxMm: Number((footprint.xMm - original.xMm).toFixed(2)),
        dyMm: Number((footprint.yMm - original.yMm).toFixed(2)),
        rotDeg: footprint.rotationDeg,
      };
    }
  }
  return { footprintOverrides, placementOverrides };
}

/** Reject corrupt or unsupported documents before they enter the editor. */
export function parsePcbDocument(raw: string): PcbDocument {
  const parsed: unknown = JSON.parse(raw);
  if (!parsed || typeof parsed !== 'object') throw new Error('Invalid PCB document');
  const doc = parsed as Partial<PcbDocument>;
  if (doc.format !== 'mechasim-pcb' || doc.version !== 1) {
    throw new Error('Unsupported PCB document version');
  }
  const layout = doc.layout;
  if (!layout || !layout.config || !Array.isArray(layout.footprints) ||
      !Array.isArray(layout.nets) || !Array.isArray(layout.traces) ||
      !Array.isArray(layout.vias) || !Array.isArray(layout.mountingHoles)) {
    throw new Error('Incomplete PCB geometry');
  }
  const finite = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);
  if (!finite(layout.config.widthMm) || layout.config.widthMm <= 0 ||
      !finite(layout.config.heightMm) || layout.config.heightMm <= 0 ||
      layout.footprints.some((fp) => !fp.compId || !finite(fp.xMm) || !finite(fp.yMm) ||
        !finite(fp.rotationDeg) || !Array.isArray(fp.pads) ||
        fp.pads.some((pad) => !pad.id || !finite(pad.xMm) || !finite(pad.yMm) ||
          !finite(pad.widthMm) || !finite(pad.heightMm))) ||
      layout.traces.some((trace) => !trace.id || !Array.isArray(trace.points) ||
        trace.points.some((point) => !finite(point.xMm) || !finite(point.yMm)))) {
    throw new Error('Invalid PCB geometry');
  }
  return createPcbDocument(layout, typeof doc.sourceCircuitId === 'string' ? doc.sourceCircuitId : null);
}
