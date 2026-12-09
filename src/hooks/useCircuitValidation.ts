import { useCallback, useMemo, useState } from 'react';
import {
  CircuitComponent,
  CircuitConnection,
  CircuitData,
  SimMode,
  ValidationResult,
} from '../types/circuit';
import { validateCircuit } from '../engine/validator';
import { validateCircuitData } from '../core/validation/circuitSchema';

export interface CircuitValidationSummary {
  results: ValidationResult[];
  errorCount: number;
  warnCount: number;
  fixableCount: number;
  isValid: boolean;
}

/** Pure circuit diagnostics summary helper (unit-testable without React DOM). */
export function summarizeCircuitValidation(
  components: CircuitComponent[],
  connections: CircuitConnection[],
  simMode: SimMode
): CircuitValidationSummary {
  const results = validateCircuit(components, connections, simMode);
  let errorCount = 0;
  let warnCount = 0;
  let fixableCount = 0;
  for (const r of results) {
    if (r.level === 'error') errorCount += 1;
    else if (r.level === 'warning') warnCount += 1;
    if (r.smartFix) fixableCount += 1;
  }
  return {
    results,
    errorCount,
    warnCount,
    fixableCount,
    isValid: errorCount === 0,
  };
}

/** Parses and strictly validates an imported JSON circuit string. */
export function parseValidatedCircuitJson(rawText: string): {
  ok: true;
  data: CircuitData;
} | {
  ok: false;
  error: string;
} {
  try {
    const parsed: unknown = JSON.parse(rawText);
    const validation = validateCircuitData(parsed);
    if (!validation.valid || !validation.data) {
      return { ok: false, error: validation.errors.slice(0, 2).join('; ') };
    }
    return { ok: true, data: validation.data };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Invalid JSON',
    };
  }
}

/**
 * Manages live circuit diagnostics (errors, warnings, drawer visibility)
 * and strict JSON import schema validation.
 */
export function useCircuitValidation(
  components: CircuitComponent[],
  connections: CircuitConnection[],
  simMode: SimMode
) {
  const [validationOpen, setValidationOpen] = useState(false);

  const summary = useMemo(
    () => summarizeCircuitValidation(components, connections, simMode),
    [components, connections, simMode]
  );

  const toggleValidationOpen = useCallback(() => {
    setValidationOpen((o) => !o);
  }, []);

  const closeValidation = useCallback(() => {
    setValidationOpen(false);
  }, []);

  return {
    validationResults: summary.results,
    errorCount: summary.errorCount,
    warnCount: summary.warnCount,
    fixableCount: summary.fixableCount,
    isValid: summary.isValid,
    validationOpen,
    setValidationOpen,
    toggleValidationOpen,
    closeValidation,
    parseValidatedCircuitJson,
  };
}
