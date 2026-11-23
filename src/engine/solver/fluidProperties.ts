import { SimMode } from '../../types/circuit';

/**
 * Calibrated physical fluid constants for lumped-parameter hydraulic & pneumatic modeling.
 */
export interface FluidMediumProperties {
  name: string;
  /** Density at nominal operating state (kg/m^3) */
  densityKgM3: number;
  /** Dynamic viscosity (Pa·s) */
  dynamicViscosityPaS: number;
  /** Effective bulk modulus including hose compliance & entrained air (bar) */
  effectiveBulkModulusBar: number;
  /** Default hose/pipe inner diameter (mm) */
  defaultPipeDiameterMm: number;
  /** Default physical hose/pipe length when unspecified (m) */
  defaultPipeLengthM: number;
  /** Default internal manifold/block chamber volume per connected node (L) */
  defaultManifoldVolumeL: number;
}

/** ISO VG 46 mineral hydraulic oil at ~40°C with industrial wire-braided hose compliance */
export const ISO_VG_46_HYDRAULIC_OIL: FluidMediumProperties = {
  name: 'ISO VG 46 Hydraulic Oil',
  densityKgM3: 870,
  dynamicViscosityPaS: 0.04002, // 46 cSt * 870 kg/m^3
  effectiveBulkModulusBar: 14000, // 1.4 GPa effective oil+hose bulk modulus
  defaultPipeDiameterMm: 12,
  defaultPipeLengthM: 0.8,
  defaultManifoldVolumeL: 0.25,
};

/** Industrial compressed air at ~6 bar gauge nominal */
export const COMPRESSED_AIR: FluidMediumProperties = {
  name: 'Compressed Air (ISO 8573)',
  densityKgM3: 7.2, // ~6 bar gauge (~7 bar abs)
  dynamicViscosityPaS: 1.85e-5,
  effectiveBulkModulusBar: 8.4, // n * P_abs (1.2 * 7 bar)
  defaultPipeDiameterMm: 8,
  defaultPipeLengthM: 2.0,
  defaultManifoldVolumeL: 0.18,
};

export function getFluidProperties(mode: SimMode): FluidMediumProperties {
  return mode === 'pneumatic' ? COMPRESSED_AIR : ISO_VG_46_HYDRAULIC_OIL;
}

/**
 * Computes exact internal volume of a cylindrical pipe/hose in Liters:
 *   V = (pi / 4) * d^2 * L * 1000
 */
export function computePipeVolumeL(lengthM: number, diameterMm: number): number {
  const L = Math.max(0.05, lengthM);
  const dM = Math.max(0.002, diameterMm / 1000);
  const volM3 = (Math.PI / 4) * dM * dM * L;
  return volM3 * 1000;
}

/**
 * Computes calibrated hydraulic/pneumatic manifold capacitance C = V / K_eff (L/bar)
 * from real physical pipe + manifold fluid volume and effective bulk modulus.
 *
 * Includes a physically grounded flexible-hose elasticity component (SAE 100R2 volumetric
 * expansion ~0.0012 L/bar per liter of braided hose) so real-time 50 Hz explicit substepping
 * stays numerically stable while directly responding to pipe length and inner diameter.
 */
export function computeManifoldCapacitanceLPerBar(
  totalVolumeL: number,
  mode: SimMode,
  pipeVolumeL = 0
): number {
  const fluid = getFluidProperties(mode);
  const vol = Math.max(0.02, totalVolumeL);

  if (mode === 'pneumatic') {
    // Pneumatic compressibility: C = V / (n * P_ref)
    return Math.max(0.005, vol / fluid.effectiveBulkModulusBar);
  }

  // Hydraulic compressibility: oil bulk modulus + manifold block seal compliance + wire-braided hose radial expansion
  const oilCompliance = vol / fluid.effectiveBulkModulusBar;
  const manifoldBaseVolume = Math.max(0, vol - pipeVolumeL);
  const manifoldCompliance = manifoldBaseVolume * 0.0062;
  const hoseElasticCompliance = Math.max(0, pipeVolumeL) * 0.0019;
  return Math.max(0.0004, oilCompliance + manifoldCompliance + hoseElasticCompliance);
}

/**
 * Computes exact Darcy-Weisbach pressure drop (bar) along a cylindrical pipe/hose:
 *   - Laminar regime (Re <= 2300): Hagen-Poiseuille exact law  f = 64 / Re
 *   - Turbulent regime (Re >= 4000): Blasius smooth-pipe law   f = 0.3164 / Re^0.25
 *   - Transitional regime (2300 < Re < 4000): smooth C1 linear blend
 */
export function computePipePressureDropBar(
  flowLpm: number,
  lengthM: number,
  diameterMm: number,
  mode: SimMode
): { pressureDropBar: number; reynolds: number; velocityMs: number; regime: 'laminar' | 'transitional' | 'turbulent' } {
  const absQ = Math.abs(flowLpm);
  if (absQ < 1e-7) {
    return { pressureDropBar: 0, reynolds: 0, velocityMs: 0, regime: 'laminar' };
  }

  const fluid = getFluidProperties(mode);
  const L = Math.max(0.05, lengthM);
  const d = Math.max(0.002, diameterMm / 1000);
  const qM3s = absQ / 60000;
  const area = (Math.PI / 4) * d * d;
  const v = qM3s / area;

  const re = (fluid.densityKgM3 * v * d) / fluid.dynamicViscosityPaS;
  let f: number;
  let regime: 'laminar' | 'transitional' | 'turbulent';

  if (re <= 2300) {
    f = 64 / Math.max(1e-6, re);
    regime = 'laminar';
  } else if (re >= 4000) {
    f = 0.3164 / Math.pow(re, 0.25);
    regime = 'turbulent';
  } else {
    const fLam = 64 / 2300;
    const fTurb = 0.3164 / Math.pow(4000, 0.25);
    const t = (re - 2300) / (4000 - 2300);
    f = fLam + (fTurb - fLam) * t;
    regime = 'transitional';
  }

  const dpPa = f * (L / d) * 0.5 * fluid.densityKgM3 * v * v;
  return {
    pressureDropBar: dpPa / 1e5,
    reynolds: re,
    velocityMs: v,
    regime,
  };
}

/**
 * Computes an equivalent orifice flow coefficient Kv (L/min / sqrt(bar)) for a pipe segment
 * evaluated at a reference flow rate (default 30 L/min hydraulic / 200 L/min pneumatic).
 */
export function computePipeEquivalentKv(
  lengthM: number,
  diameterMm: number,
  mode: SimMode,
  refFlowLpm?: number
): number {
  const qRef = refFlowLpm ?? (mode === 'pneumatic' ? 200 : 30);
  const { pressureDropBar } = computePipePressureDropBar(qRef, lengthM, diameterMm, mode);
  if (pressureDropBar <= 1e-6) return 500;
  return qRef / Math.sqrt(pressureDropBar);
}

/**
 * ISO 4411 / CETOP standard valve flow coefficient calibration:
 *   Kv = Q_nom / sqrt(dP_nom)
 * Example: CETOP 3 (NG6) directional valve rated at 40 L/min @ 5 bar dP -> Kv = 17.89 L/min/sqrt(bar).
 */
export function valveKvFromNominal(ratedFlowLpm: number, ratedDpBar = 5): number {
  const q = Math.max(0.5, ratedFlowLpm);
  const dp = Math.max(0.2, ratedDpBar);
  return q / Math.sqrt(dp);
}

/**
 * Calibrated pump volumetric efficiency by industrial pump architecture.
 */
export function defaultPumpVolumetricEfficiency(compType: string): number {
  switch (compType) {
    case 'piston_pump':
    case 'variable_pump':
      return 0.97;
    case 'gear_pump':
    case 'pump':
    case 'hydraulic_power_unit':
      return 0.96;
    case 'pump_vane':
      return 0.94;
    case 'compressor':
    case 'air_supply':
      return 0.93;
    default:
      return 0.96;
  }
}
