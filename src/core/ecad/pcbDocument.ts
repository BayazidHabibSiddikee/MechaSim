import { PcbLayoutResult, PcbManualRoute } from '../../engine/ultiboardPcbEngine';
import { PcbPackageStyle } from '../../engine/ultiboardPcbEngine';

export interface PcbDocument {
  format: 'mechasim-pcb';
  version: 1;
  sourceCircuitId: string | null;
  layout: PcbLayoutResult;
  manualRoutes?: PcbManualRoute[];
}

export function createPcbDocument(layout: PcbLayoutResult, sourceCircuitId: string | null = null, manualRoutes: PcbManualRoute[] = []): PcbDocument {
  return { format: 'mechasim-pcb', version: 1, sourceCircuitId, layout: structuredClone(layout), manualRoutes: structuredClone(manualRoutes) };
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
  const isRecord = (value: unknown): value is Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value);
  if (!isRecord(parsed)) throw new Error('Invalid PCB document');
  const doc = parsed;
  if (doc.format !== 'mechasim-pcb' || doc.version !== 1) {
    throw new Error('Unsupported PCB document version');
  }
  if (doc.sourceCircuitId !== null && typeof doc.sourceCircuitId !== 'string') {
    throw new Error('Invalid PCB document source circuit');
  }
  const layout = doc.layout;
  if (!isRecord(layout) || !isRecord(layout.config) || !Array.isArray(layout.footprints) ||
      !Array.isArray(layout.nets) || !Array.isArray(layout.traces) ||
      !Array.isArray(layout.vias) || !Array.isArray(layout.mountingHoles) || !isRecord(layout.drc)) {
    throw new Error('Incomplete PCB geometry');
  }
  const finite = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);
  const positive = (n: unknown): n is number => finite(n) && n > 0;
  const packageStyles = new Set([
    'DIP-8', 'DIP-28', 'SOIC-8', 'TO-220', 'AXIAL-0.4', 'SMD-0805', 'HDR-16', 'HDR-4', 'TERM-2', 'RELAY-5P',
  ]);
  const validConfig = typeof layout.config.boardName === 'string' &&
    positive(layout.config.widthMm) && positive(layout.config.heightMm) &&
    positive(layout.config.gridPitchMm) && positive(layout.config.signalTraceWidthMm) &&
    positive(layout.config.powerTraceWidthMm) && finite(layout.config.clearanceMinMm) &&
    layout.config.clearanceMinMm >= 0 && positive(layout.config.viaOuterMm) &&
    positive(layout.config.viaDrillMm) && layout.config.viaDrillMm < layout.config.viaOuterMm &&
    typeof layout.config.preferSmdPassives === 'boolean' &&
    (layout.config.routingAngleMode === '45deg' || layout.config.routingAngleMode === 'orthogonal');
  const validFootprints = layout.footprints.every((value) => {
    if (!isRecord(value) || typeof value.compId !== 'string' || !value.compId ||
        typeof value.designator !== 'string' || typeof value.compName !== 'string' ||
        typeof value.compType !== 'string' || typeof value.packageStyle !== 'string' ||
        !packageStyles.has(value.packageStyle) ||
        !finite(value.xMm) || !finite(value.yMm) || !positive(value.widthMm) ||
        !positive(value.heightMm) || !finite(value.rotationDeg) || !Array.isArray(value.pads)) return false;
    return value.pads.every((pad) => isRecord(pad) && typeof pad.id === 'string' && !!pad.id &&
      finite(pad.pinNumber) && typeof pad.portLabel === 'string' &&
      (pad.netName === null || typeof pad.netName === 'string') &&
      finite(pad.xMm) && finite(pad.yMm) && positive(pad.widthMm) && positive(pad.heightMm) &&
      finite(pad.drillMm) && pad.drillMm >= 0 &&
      (pad.shape === 'circle' || pad.shape === 'rect' || pad.shape === 'oval') &&
      (pad.copperLayers === undefined || (Array.isArray(pad.copperLayers) &&
        pad.copperLayers.every((layer) => layer === 'F.Cu' || layer === 'B.Cu'))));
  });
  const validNets = layout.nets.every((net) => isRecord(net) && typeof net.netName === 'string' &&
    typeof net.isPowerOrGround === 'boolean' && Array.isArray(net.padIds) &&
    net.padIds.every((id) => typeof id === 'string'));
  const validTraces = layout.traces.every((trace) => isRecord(trace) && typeof trace.id === 'string' &&
    typeof trace.netName === 'string' && (trace.layer === 'F.Cu' || trace.layer === 'B.Cu') &&
    positive(trace.widthMm) && Array.isArray(trace.points) && trace.points.length >= 2 &&
    trace.points.every((point) => isRecord(point) && finite(point.xMm) && finite(point.yMm)));
  const validVias = layout.vias.every((via) => isRecord(via) && typeof via.id === 'string' &&
    typeof via.netName === 'string' && finite(via.xMm) && finite(via.yMm) &&
    positive(via.outerDiaMm) && positive(via.drillDiaMm) && via.drillDiaMm < via.outerDiaMm);
  const validHoles = layout.mountingHoles.every((hole) => isRecord(hole) && typeof hole.id === 'string' &&
    finite(hole.xMm) && finite(hole.yMm) && positive(hole.drillDiaMm) &&
    finite(hole.annularDiaMm) && hole.annularDiaMm >= hole.drillDiaMm);
  const boardConfig = layout.config as Record<string, unknown>;
  const validManualRoutes = doc.manualRoutes === undefined || (Array.isArray(doc.manualRoutes) &&
    doc.manualRoutes.every((route) => {
      if (!isRecord(route) || typeof route.id !== 'string' || !route.id ||
          typeof route.fromPadId !== 'string' || typeof route.toPadId !== 'string' ||
          route.fromPadId === route.toPadId || (route.layer !== 'F.Cu' && route.layer !== 'B.Cu')) return false;
      if (route.waypoints === undefined) return true;
      return Array.isArray(route.waypoints) && route.waypoints.length <= 64 &&
        route.waypoints.every((point) => isRecord(point) && finite(point.xMm) && finite(point.yMm) &&
          point.xMm >= 0 && point.yMm >= 0 && point.xMm <= (boardConfig.widthMm as number) &&
          point.yMm <= (boardConfig.heightMm as number));
    }));
  const manualRoutesMatchGeometry = doc.manualRoutes === undefined || (Array.isArray(doc.manualRoutes) && (() => {
    const routeIds = new Set<string>();
    const footprints = layout.footprints as unknown[];
    const nets = layout.nets as unknown[];
    return doc.manualRoutes.every((route) => {
      if (!isRecord(route) || typeof route.id !== 'string' || routeIds.has(route.id)) return false;
      routeIds.add(route.id);
      const from = footprints.flatMap((footprint) => isRecord(footprint) && Array.isArray(footprint.pads) ? footprint.pads : [])
        .find((pad) => isRecord(pad) && pad.id === route.fromPadId);
      const to = footprints.flatMap((footprint) => isRecord(footprint) && Array.isArray(footprint.pads) ? footprint.pads : [])
        .find((pad) => isRecord(pad) && pad.id === route.toPadId);
      if (!isRecord(from) || !isRecord(to) || !from.netName || from.netName !== to.netName) return false;
      return nets.some((net) => {
        if (!isRecord(net) || net.netName !== from.netName || !Array.isArray(net.padIds)) return false;
        const padIds = net.padIds;
        return padIds.some((id: unknown, index: number) => index < padIds.length - 1 &&
          ((id === from.id && padIds[index + 1] === to.id) || (id === to.id && padIds[index + 1] === from.id)));
      });
    });
  })());
  if (!validConfig || !validFootprints || !validNets || !validTraces || !validVias || !validHoles ||
      !validManualRoutes || !manualRoutesMatchGeometry || typeof layout.drc.passed !== 'boolean' || !Array.isArray(layout.drc.violations)) {
    throw new Error('Invalid PCB geometry');
  }
  return createPcbDocument(layout as unknown as PcbLayoutResult, doc.sourceCircuitId as string | null,
    (doc.manualRoutes as PcbManualRoute[] | undefined) ?? []);
}

export function parsePcbDocuments(value: unknown): Record<string, PcbDocument> {
  if (value === undefined || value === null) return {};
  if (typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('Invalid PCB document collection');
  }
  const documents: Record<string, PcbDocument> = {};
  for (const [sourceCircuitId, document] of Object.entries(value)) {
    if (!sourceCircuitId || sourceCircuitId === '__proto__' || sourceCircuitId === 'constructor' || sourceCircuitId === 'prototype') {
      throw new Error('Invalid PCB document collection key');
    }
    try {
      documents[sourceCircuitId] = parsePcbDocument(JSON.stringify(document));
    } catch (error) {
      const reason = error instanceof Error ? error.message : 'invalid geometry';
      throw new Error(`Invalid PCB document for circuit ${sourceCircuitId}: ${reason}`);
    }
  }
  return documents;
}
