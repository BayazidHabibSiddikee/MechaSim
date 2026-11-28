import { CircuitComponent } from '../types/circuit';

export type RealismPresetId = 'ideal' | 'factory' | 'field_aged' | 'harsh' | 'custom';

export interface HardwareRealismConfig {
  enabled: boolean;
  preset: RealismPresetId;
  /** Global ± tolerance band (%) applied when real-life mode is active */
  globalTolerancePct: number;
  /** Global signed ± efficiency offset/bias (-25% to +25%) */
  globalBiasPct: number;
  /** Deterministic simulation seed for reproducible hardware variance */
  seed: number;
}

export interface RealismPresetMeta {
  id: Exclude<RealismPresetId, 'custom'>;
  label: string;
  shortLabel: string;
  tolerancePct: number;
  biasPct: number;
  enabled: boolean;
  description: string;
}

export const REALISM_PRESETS: RealismPresetMeta[] = [
  {
    id: 'ideal',
    label: 'Ideal Benchmark (±0%)',
    shortLabel: 'Ideal ±0%',
    tolerancePct: 0,
    biasPct: 0,
    enabled: false,
    description: 'Zero variance or drift — deterministic analytical physics baseline.',
  },
  {
    id: 'factory',
    label: 'Factory Spec (±3%)',
    shortLabel: 'Factory ±3%',
    tolerancePct: 3,
    biasPct: 0,
    enabled: true,
    description: 'New-part manufacturing spread, mild supply ripple, and ±3% tolerance.',
  },
  {
    id: 'field_aged',
    label: 'Field Aged (-5% ±6%)',
    shortLabel: 'Aged -5% ±6%',
    tolerancePct: 6,
    biasPct: -5,
    enabled: true,
    description: 'Seal wear, coil heating, regulator droop, and realistic sensor jitter.',
  },
  {
    id: 'harsh',
    label: 'Harsh / Degraded (-12% ±10%)',
    shortLabel: 'Harsh -12% ±10%',
    tolerancePct: 10,
    biasPct: -12,
    enabled: true,
    description: 'Heavy voltage sag, noisy ADC/sensors, leakage, and MCU brownout risk.',
  },
];

export const EFFICIENCY_MIN_PCT = 5;
export const EFFICIENCY_MAX_PCT = 100;
export const EFFICIENCY_TOLERANCE_MAX_PCT = 25;
export const EFFICIENCY_BIAS_MIN_PCT = -25;
export const EFFICIENCY_BIAS_MAX_PCT = 25;

export function createDefaultHardwareRealismConfig(): HardwareRealismConfig {
  return {
    enabled: false,
    preset: 'ideal',
    globalTolerancePct: 0,
    globalBiasPct: 0,
    seed: 1337,
  };
}

export function buildRealismConfigFromPreset(
  preset: Exclude<RealismPresetId, 'custom'>,
  seed = 1337
): HardwareRealismConfig {
  const meta = REALISM_PRESETS.find((p) => p.id === preset) ?? REALISM_PRESETS[0];
  return {
    enabled: meta.enabled,
    preset: meta.id,
    globalTolerancePct: meta.tolerancePct,
    globalBiasPct: meta.biasPct,
    seed,
  };
}

export function isValidRealismPreset(value: unknown): value is RealismPresetId {
  return (
    value === 'ideal' ||
    value === 'factory' ||
    value === 'field_aged' ||
    value === 'harsh' ||
    value === 'custom'
  );
}

export function sanitizeHardwareRealismConfig(raw: unknown): HardwareRealismConfig {
  const def = createDefaultHardwareRealismConfig();
  if (!raw || typeof raw !== 'object') return def;
  const r = raw as Partial<HardwareRealismConfig>;
  const preset = isValidRealismPreset(r.preset) ? r.preset : def.preset;
  const tol = clampNumber(Number(r.globalTolerancePct ?? def.globalTolerancePct), 0, EFFICIENCY_TOLERANCE_MAX_PCT, 1);
  const bias = clampNumber(
    Number(r.globalBiasPct ?? def.globalBiasPct),
    EFFICIENCY_BIAS_MIN_PCT,
    EFFICIENCY_BIAS_MAX_PCT,
    1
  );
  const seed = Number.isFinite(Number(r.seed)) ? Math.round(Number(r.seed)) : def.seed;
  const enabled = typeof r.enabled === 'boolean' ? r.enabled : preset !== 'ideal';
  return {
    enabled,
    preset,
    globalTolerancePct: tol,
    globalBiasPct: bias,
    seed,
  };
}

export function clampNumber(val: number, min: number, max: number, decimals = 2): number {
  if (!Number.isFinite(val)) return min;
  const c = Math.min(max, Math.max(min, val));
  const f = Math.pow(10, decimals);
  return Math.round(c * f) / f;
}

export function adjustEfficiencyBias(currentBias: number, delta: number): number {
  const base = Number.isFinite(currentBias) ? currentBias : 0;
  return clampNumber(base + delta, EFFICIENCY_BIAS_MIN_PCT, EFFICIENCY_BIAS_MAX_PCT, 1);
}

export function hashComponentSeed(compId: string, seed = 1337): {
  unitStatic: number; // -1..+1
  phaseRad: number;
  freqHz: number;
} {
  let h = (2166136261 ^ (seed >>> 0)) >>> 0;
  for (let i = 0; i < compId.length; i++) {
    h ^= compId.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  const u1 = ((h & 0xffff) / 0xffff) * 2 - 1;
  const u2 = (((h >>> 16) & 0xffff) / 0xffff) * Math.PI * 2;
  const freqHz = 0.25 + ((h % 97) / 97) * 0.65;
  return {
    unitStatic: u1,
    phaseRad: u2,
    freqHz,
  };
}

export interface ResolvedEfficiency {
  nominalPct: number;
  tolerancePct: number;
  biasPct: number;
  effectivePct: number;
  effectiveRatio: number;
  /** Signed deviation relative to nominalPct (negative = worse, positive = better) */
  deltaPct: number;
  /** Multiplicative voltage/output sag factor (1.0 when ideal) */
  voltageFactor: number;
  /** Relative signal/ADC noise amplitude (0 when ideal) */
  noiseAmplitude: number;
  /** True when non-ideal tolerance or bias is actively shaping this component */
  activeImperfection: boolean;
}

/**
 * Resolves real-world ± efficiency for any fluid, mechanical, electrical, sensor, or MCU component.
 * Preserves 100% exact ideal deterministic behavior when `realismConfig?.enabled !== true`
 * and component-level `efficiency_tolerance` and `efficiency_bias` are unset/zero.
 */
export function resolveComponentEfficiency(
  comp: CircuitComponent,
  defaultNominalPct = 100,
  realismConfig?: HardwareRealismConfig | null,
  simTimeSec = 0,
  loadFactor = 0
): ResolvedEfficiency {
  const rawNom = Number(comp.properties.efficiency);
  const nominalPct = clampNumber(
    Number.isFinite(rawNom) ? rawNom : defaultNominalPct,
    10,
    EFFICIENCY_MAX_PCT,
    1
  );

  const rawCompTol = Number(comp.properties.efficiency_tolerance);
  const compTolPct = Number.isFinite(rawCompTol)
    ? clampNumber(Math.abs(rawCompTol), 0, EFFICIENCY_TOLERANCE_MAX_PCT, 1)
    : undefined;

  const rawCompBias = Number(comp.properties.efficiency_bias);
  const compBiasPct = Number.isFinite(rawCompBias)
    ? clampNumber(rawCompBias, EFFICIENCY_BIAS_MIN_PCT, EFFICIENCY_BIAS_MAX_PCT, 1)
    : undefined;

  const globalActive = Boolean(realismConfig?.enabled);
  const tolerancePct =
    compTolPct !== undefined
      ? compTolPct
      : globalActive
        ? clampNumber(Math.abs(realismConfig?.globalTolerancePct ?? 0), 0, EFFICIENCY_TOLERANCE_MAX_PCT, 1)
        : 0;
  const biasPct =
    compBiasPct !== undefined
      ? compBiasPct
      : globalActive
        ? clampNumber(realismConfig?.globalBiasPct ?? 0, EFFICIENCY_BIAS_MIN_PCT, EFFICIENCY_BIAS_MAX_PCT, 1)
        : 0;

  const activeImperfection = globalActive || tolerancePct > 0 || Math.abs(biasPct) > 0;
  if (!activeImperfection) {
    return {
      nominalPct,
      tolerancePct: 0,
      biasPct: 0,
      effectivePct: nominalPct,
      effectiveRatio: nominalPct / 100,
      deltaPct: 0,
      voltageFactor: 1,
      noiseAmplitude: 0,
      activeImperfection: false,
    };
  }

  const { unitStatic, phaseRad, freqHz } = hashComponentSeed(comp.id, realismConfig?.seed ?? 1337);
  const dynamicWave = Math.sin(2 * Math.PI * freqHz * simTimeSec + phaseRad);
  const combinedUnit = Math.max(-1, Math.min(1, unitStatic * 0.65 + dynamicWave * 0.35));

  // Optional mild load-dependent thermal droop when real-life mode is active
  const clampedLoad = Math.max(0, Math.min(1.5, loadFactor));
  const loadDeratePct = clampedLoad > 0 ? clampedLoad * (1 - nominalPct / 100) * 12 : 0;

  const rawEffective = nominalPct + biasPct + combinedUnit * tolerancePct - loadDeratePct;
  const effectivePct = clampNumber(rawEffective, EFFICIENCY_MIN_PCT, EFFICIENCY_MAX_PCT, 2);
  const deltaPct = clampNumber(effectivePct - nominalPct, -95, 95, 2);

  // Subtle realistic voltage droop/ripple derived from efficiency delta + nominal shortfall
  const nomShortfallRatio = Math.max(0, 1 - nominalPct / 100);
  const deltaRatio = deltaPct / 100;
  const ripple = tolerancePct > 0 ? (tolerancePct / 100) * 0.15 * dynamicWave : 0;
  const voltageFactor = clampNumber(
    1 + deltaRatio * 0.55 - nomShortfallRatio * clampedLoad * 0.2 + ripple,
    0.45,
    1.12,
    4
  );

  const noiseAmplitude = clampNumber(
    (tolerancePct / 100) * 0.65 + (biasPct < 0 ? (-biasPct / 100) * 0.2 : 0),
    0,
    0.25,
    4
  );

  return {
    nominalPct,
    tolerancePct,
    biasPct,
    effectivePct,
    effectiveRatio: effectivePct / 100,
    deltaPct,
    voltageFactor,
    noiseAmplitude,
    activeImperfection: true,
  };
}

/**
 * Formats a concise badge string for the ± efficiency state, e.g. "90% ±5% (-3.2%)".
 */
export function formatEfficiencyDeltaLabel(resolved: ResolvedEfficiency): string {
  const sign = resolved.deltaPct >= 0 ? '+' : '';
  return `${resolved.effectivePct.toFixed(1)}% (${sign}${resolved.deltaPct.toFixed(1)}%)`;
}
