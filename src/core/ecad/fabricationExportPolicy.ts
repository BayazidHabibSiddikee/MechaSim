import { PcbLayoutResult } from '../../engine/ultiboardPcbEngine';

/** Generated package guesses are useful for editing, but are not verified footprints. */
export function getEstimatedFootprintGerberBlockReason(
  entryMode: 'create' | 'inspect',
  layout: PcbLayoutResult,
): string | null {
  if (entryMode !== 'create' || layout.footprints.length === 0) return null;
  return 'Gerber export is blocked because generated package footprints are estimates, not verified manufacturer footprints. Export the KiCad board for review and replace each footprint with a verified library part first.';
}
