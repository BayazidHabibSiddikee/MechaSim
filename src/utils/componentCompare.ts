import { CircuitComponent } from '../types/circuit';
import { SYMBOL_MAP } from '../symbols/catalog';

export type ComparisonStatus = 'match' | 'diff' | 'missing_a' | 'missing_b';

export interface ComponentComparisonRow {
  key: string;
  label: string;
  isMeta?: boolean;
  rawValA: number | string | boolean | undefined;
  rawValB: number | string | boolean | undefined;
  displayA: string;
  displayB: string;
  status: ComparisonStatus;
  isDiscrepancy: boolean;
  canSyncAtoB: boolean;
  canSyncBtoA: boolean;
}

export interface ComponentComparisonResult {
  compA: CircuitComponent;
  compB: CircuitComponent;
  sameType: boolean;
  rows: ComponentComparisonRow[];
  discrepancyCount: number;
  matchCount: number;
  diffKeysCount: number;
}

const PROPERTY_LABEL_OVERRIDES: Record<string, string> = {
  __meta_type: 'Component Type',
  __meta_rotation: 'Rotation',
  __meta_size: 'Symbol Size (W×H)',
  resistance: 'Resistance (Ω)',
  capacitance: 'Capacitance (µF)',
  inductance: 'Inductance (mH)',
  voltage: 'Voltage (V)',
  freq_hz: 'Frequency (Hz)',
  frequency: 'Frequency (Hz)',
  amplitude_v: 'Amplitude (Vpk)',
  offset_v: 'DC Offset (V)',
  duty_pct: 'Duty Cycle (%)',
  bore: 'Bore Diameter (mm)',
  rod_diameter: 'Rod Diameter (mm)',
  stroke: 'Stroke Length (mm)',
  mass: 'Load Mass (kg)',
  pressure: 'Pressure (bar)',
  max_flow_lpm: 'Max Flow (L/min)',
  displacement_cc: 'Displacement (cc/rev)',
  rpm: 'Speed (RPM)',
  kv_rating: 'Flow Coefficient (Kv)',
  custom_tags: 'Custom Tags',
  fault_mode: 'Fault Mode',
  efficiency_pct: 'Efficiency (%)',
};

export function formatComparePropertyLabel(key: string): string {
  if (PROPERTY_LABEL_OVERRIDES[key]) return PROPERTY_LABEL_OVERRIDES[key];
  return key
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

export function formatComparePropertyValue(
  val: number | string | boolean | undefined
): string {
  if (val === undefined || val === null) return '—';
  if (typeof val === 'boolean') return val ? 'Enabled (true)' : 'Disabled (false)';
  if (typeof val === 'number') {
    if (!Number.isFinite(val)) return String(val);
    return Number.isInteger(val) ? String(val) : Number(val.toFixed(4)).toString();
  }
  const str = String(val);
  return str.length === 0 ? '(empty)' : str;
}

function valuesEqual(
  a: number | string | boolean | undefined,
  b: number | string | boolean | undefined
): boolean {
  if (a === undefined || b === undefined) return false;
  if (typeof a === 'number' && typeof b === 'number') {
    return Math.abs(a - b) <= 1e-9;
  }
  if (typeof a === 'boolean' && typeof b === 'boolean') {
    return a === b;
  }
  return String(a) === String(b);
}

/**
 * Compares two components (symbol metadata + effective property configurations)
 * side-by-side and flags discrepancies (differing values or properties only present on one).
 */
export function buildComponentComparison(
  compA: CircuitComponent,
  compB: CircuitComponent
): ComponentComparisonResult {
  const defA = SYMBOL_MAP[compA.type];
  const defB = SYMBOL_MAP[compB.type];
  const sameType = compA.type === compB.type;

  const rows: ComponentComparisonRow[] = [];

  // 1. Metadata & placement orientation rows
  const typeLabelA = defA?.shortName ?? compA.type;
  const typeLabelB = defB?.shortName ?? compB.type;
  rows.push({
    key: '__meta_type',
    label: formatComparePropertyLabel('__meta_type'),
    isMeta: true,
    rawValA: compA.type,
    rawValB: compB.type,
    displayA: typeLabelA,
    displayB: typeLabelB,
    status: sameType ? 'match' : 'diff',
    isDiscrepancy: !sameType,
    canSyncAtoB: false,
    canSyncBtoA: false,
  });

  const rotA = compA.rotation || 0;
  const rotB = compB.rotation || 0;
  rows.push({
    key: '__meta_rotation',
    label: formatComparePropertyLabel('__meta_rotation'),
    isMeta: true,
    rawValA: rotA,
    rawValB: rotB,
    displayA: `${rotA}°`,
    displayB: `${rotB}°`,
    status: rotA === rotB ? 'match' : 'diff',
    isDiscrepancy: rotA !== rotB,
    canSyncAtoB: false,
    canSyncBtoA: false,
  });

  // 2. Union of effective property keys (component.properties merged over SYMBOL_MAP defaults)
  const effA: Record<string, number | string | boolean> = {
    ...(defA?.defaults ?? {}),
    ...(compA.properties ?? {}),
  };
  const effB: Record<string, number | string | boolean> = {
    ...(defB?.defaults ?? {}),
    ...(compB.properties ?? {}),
  };

  const allKeys = Array.from(new Set([...Object.keys(effA), ...Object.keys(effB)])).sort();

  const propRows: ComponentComparisonRow[] = [];
  for (const key of allKeys) {
    const rawValA = effA[key];
    const rawValB = effB[key];
    if (rawValA === undefined && rawValB === undefined) continue;

    let status: ComparisonStatus;
    if (rawValA === undefined) {
      status = 'missing_a';
    } else if (rawValB === undefined) {
      status = 'missing_b';
    } else if (valuesEqual(rawValA, rawValB)) {
      status = 'match';
    } else {
      status = 'diff';
    }

    const isDiscrepancy = status !== 'match';
    const keyValidOnA = sameType || (defA?.defaults && key in defA.defaults) || key in compA.properties;
    const keyValidOnB = sameType || (defB?.defaults && key in defB.defaults) || key in compB.properties;

    propRows.push({
      key,
      label: formatComparePropertyLabel(key),
      rawValA,
      rawValB,
      displayA: formatComparePropertyValue(rawValA),
      displayB: formatComparePropertyValue(rawValB),
      status,
      isDiscrepancy,
      canSyncAtoB: isDiscrepancy && rawValA !== undefined && Boolean(keyValidOnB),
      canSyncBtoA: isDiscrepancy && rawValB !== undefined && Boolean(keyValidOnA),
    });
  }

  // Sort discrepancies before matching properties so differences stand out immediately
  propRows.sort((a, b) => {
    if (a.isDiscrepancy !== b.isDiscrepancy) return a.isDiscrepancy ? -1 : 1;
    return a.label.localeCompare(b.label);
  });

  // Order final rows: type/rotation discrepancies first if differing, then property discrepancies, then matches
  const metaDiscrepancies = rows.filter((r) => r.isDiscrepancy);
  const metaMatches = rows.filter((r) => !r.isDiscrepancy);
  const propDiscrepancies = propRows.filter((r) => r.isDiscrepancy);
  const propMatches = propRows.filter((r) => !r.isDiscrepancy);

  const orderedRows = [
    ...metaDiscrepancies,
    ...propDiscrepancies,
    ...metaMatches,
    ...propMatches,
  ];

  const discrepancyCount = orderedRows.filter((r) => r.isDiscrepancy).length;
  const matchCount = orderedRows.length - discrepancyCount;
  const diffKeysCount = propDiscrepancies.length;

  return {
    compA,
    compB,
    sameType,
    rows: orderedRows,
    discrepancyCount,
    matchCount,
    diffKeysCount,
  };
}

/**
 * Builds a patch of differing property values to synchronize `target` from `source`
 * without introducing incompatible foreign keys across differing symbol types.
 */
export function buildSyncPropertiesPatch(
  source: CircuitComponent,
  target: CircuitComponent
): Record<string, number | string | boolean> {
  const comparison = buildComponentComparison(source, target);
  const patch: Record<string, number | string | boolean> = {};
  for (const row of comparison.rows) {
    if (row.isMeta || !row.canSyncAtoB || row.rawValA === undefined) continue;
    patch[row.key] = row.rawValA;
  }
  return patch;
}
