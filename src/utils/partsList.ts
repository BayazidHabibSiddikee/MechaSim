import { CircuitComponent, ComponentFaultMode, DomainMode } from '../types/circuit';
import { getComponentFaultMode, getFaultLabel } from '../engine/faultSimulation';
import { SYMBOL_MAP } from '../symbols/catalog';

export interface PartsListItemRow {
  compId: string;
  itemNumber: number;
  tag: string;
  name: string;
  type: string;
  symbolName: string;
  domain: DomainMode;
  category: string;
  specSummary: string;
  faultMode: ComponentFaultMode;
  properties: Record<string, number | string | boolean>;
}

export interface PartsListGroupRow {
  key: string;
  type: string;
  symbolName: string;
  domain: DomainMode;
  category: string;
  specSummary: string;
  count: number;
  tags: string[];
  primaryName: string;
  primaryProperties: Record<string, number | string | boolean>;
}

export interface PartsListResult {
  totalComponents: number;
  faultCount: number;
  domainCounts: Record<DomainMode, number>;
  items: PartsListItemRow[];
  grouped: PartsListGroupRow[];
}

function summarizeComponentSpecs(comp: CircuitComponent): string {
  const p = comp.properties;
  const parts: string[] = [];

  if (typeof p.pressure_max === 'number') parts.push(`${p.pressure_max} bar`);
  if (typeof p.pressure === 'number') parts.push(`${p.pressure} bar`);
  if (typeof p.cracking_pressure === 'number') parts.push(`P_crack ${p.cracking_pressure} bar`);
  if (typeof p.flow_rate === 'number') parts.push(`${p.flow_rate} L/min`);
  if (typeof p.bore_diameter === 'number' && typeof p.stroke_length === 'number') {
    parts.push(`Ø${p.bore_diameter}mm × ${p.stroke_length}mm`);
  }
  if (typeof p.displacement_cc === 'number') parts.push(`${p.displacement_cc} cc/rev`);
  if (typeof p.voltage === 'number') parts.push(`${p.voltage} V`);
  if (typeof p.frequency_hz === 'number') parts.push(`${p.frequency_hz} Hz`);
  if (typeof p.resistance_ohm === 'number') parts.push(`${p.resistance_ohm} Ω`);
  if (typeof p.inductance_mh === 'number') parts.push(`${p.inductance_mh} mH`);
  if (typeof p.capacitance_uf === 'number') parts.push(`${p.capacitance_uf} µF`);
  if (typeof p.trip_current_a === 'number') parts.push(`${p.trip_current_a} A trip`);
  if (typeof p.board === 'string') parts.push(p.board.toUpperCase());
  if (typeof p.tag === 'string' && p.tag.trim()) parts.push(`Tag ${p.tag.trim()}`);
  if (typeof p.efficiency === 'number' && p.efficiency < 100) parts.push(`η=${p.efficiency}%`);

  if (parts.length === 0) {
    const def = SYMBOL_MAP[comp.type];
    return def?.meta?.spec ?? 'Standard ISO/IEC element';
  }
  return parts.slice(0, 4).join(' · ');
}

/**
 * Generates a structured FluidSIM-style Parts List / Bill of Materials (BOM)
 * in both itemized-by-tag and grouped-by-specification views.
 */
export function buildPartsList(components: CircuitComponent[]): PartsListResult {
  const domainCounts: Record<DomainMode, number> = {
    all: 0,
    hydraulic: 0,
    pneumatic: 0,
    electrical: 0,
    digital: 0,
  };

  let faultCount = 0;
  const items: PartsListItemRow[] = components.map((comp, idx) => {
    const def = SYMBOL_MAP[comp.type];
    const domain: DomainMode = def?.domain ?? 'electrical';
    domainCounts[domain] = (domainCounts[domain] ?? 0) + 1;

    const faultMode = getComponentFaultMode(comp);
    if (faultMode !== 'none') faultCount += 1;

    const tag =
      (typeof comp.properties.tag === 'string' && comp.properties.tag.trim()) ||
      comp.name ||
      comp.id;

    return {
      compId: comp.id,
      itemNumber: idx + 1,
      tag,
      name: comp.name || def?.name || comp.type,
      type: comp.type,
      symbolName: def?.name ?? comp.type,
      domain,
      category: def?.category ?? 'General',
      specSummary: summarizeComponentSpecs(comp),
      faultMode,
      properties: { ...(comp.properties ?? {}) },
    };
  });

  const groupMap = new Map<string, PartsListGroupRow>();
  for (const item of items) {
    const key = `${item.type}::${item.specSummary}`;
    const existing = groupMap.get(key);
    if (existing) {
      existing.count += 1;
      existing.tags.push(item.name);
    } else {
      groupMap.set(key, {
        key,
        type: item.type,
        symbolName: item.symbolName,
        domain: item.domain,
        category: item.category,
        specSummary: item.specSummary,
        count: 1,
        tags: [item.name],
        primaryName: item.name,
        primaryProperties: { ...item.properties },
      });
    }
  }

  return {
    totalComponents: items.length,
    faultCount,
    domainCounts,
    items,
    grouped: Array.from(groupMap.values()).sort((a, b) => b.count - a.count || a.symbolName.localeCompare(b.symbolName)),
  };
}

function escapeCsvCell(raw: string): string {
  if (raw.includes(',') || raw.includes('"') || raw.includes('\n')) {
    return `"${raw.replace(/"/g, '""')}"`;
  }
  return raw;
}

export function exportPartsListCsv(components: CircuitComponent[], circuitName: string): string {
  const bom = buildPartsList(components);
  const header = ['Item', 'Designation', 'Symbol', 'Domain', 'Category', 'Rated Spec', 'Diagnostic Fault'].join(',');
  const rows = bom.items.map((row) =>
    [
      String(row.itemNumber),
      row.name,
      row.symbolName,
      row.domain,
      row.category,
      row.specSummary,
      getFaultLabel(row.faultMode),
    ]
      .map(escapeCsvCell)
      .join(',')
  );
  return [`# FluidSim Studio Parts List — ${circuitName || 'Untitled Circuit'}`, header, ...rows].join('\n');
}
