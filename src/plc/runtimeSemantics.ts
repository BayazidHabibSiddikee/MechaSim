export const PLC_INPUT_LOW_THRESHOLD_V = 5;
export const PLC_INPUT_HIGH_THRESHOLD_V = 15;
export const PLC_MAX_SCAN_DELTA_MS = 1000;

/** Invalid or negative time never advances a scan; long stalls are bounded. */
export function normalizePlcScanDeltaMs(dtMs: number): number {
  return Number.isFinite(dtMs) ? Math.min(Math.max(dtMs, 0), PLC_MAX_SCAN_DELTA_MS) : 0;
}

/** IEC 61131-2 Type 1 digital input behavior with a 5V..15V hysteresis band. */
export function samplePlcInputVoltage(voltage: number, previous: boolean): boolean {
  const safeVoltage = Number.isFinite(voltage) ? voltage : 0;
  if (safeVoltage >= PLC_INPUT_HIGH_THRESHOLD_V) return true;
  if (safeVoltage <= PLC_INPUT_LOW_THRESHOLD_V) return false;
  return previous;
}
