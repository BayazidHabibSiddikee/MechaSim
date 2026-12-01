export interface SerialBreakpointConfig {
  enabled: boolean;
  pattern: string;
  matchCase: boolean;
  useRegex: boolean;
}

export type SerialBreakpointStreamSource = 'sim' | 'usb' | 'tx' | 'sys';

export interface SerialBreakpointLogEntry {
  seq: number;
  simTimeSec: number;
  wallTime: string;
  text: string;
  source?: SerialBreakpointStreamSource;
}

export interface SerialBreakpointHit {
  pattern: string;
  matchedFragment: string;
  matchedLine: string;
  source: SerialBreakpointStreamSource;
  seq: number;
  simTimeSec: number;
  wallTime: string;
  mcuId?: string;
  mcuName?: string;
}

export interface BreakpointPatternValidation {
  valid: boolean;
  error?: string;
}

export const DEFAULT_SERIAL_BREAKPOINT_CONFIG: SerialBreakpointConfig = {
  enabled: false,
  pattern: '',
  matchCase: true,
  useRegex: false,
};

export function validateBreakpointPattern(
  pattern: string,
  useRegex: boolean
): BreakpointPatternValidation {
  if (!pattern) {
    return { valid: true };
  }
  if (!useRegex) {
    return { valid: true };
  }
  try {
    new RegExp(pattern);
    return { valid: true };
  } catch (err) {
    return {
      valid: false,
      error: err instanceof Error ? err.message : 'Invalid regular expression',
    };
  }
}

/**
 * Checks whether a single line or partial buffer contains the configured breakpoint sequence.
 * Returns the matched substring if triggered, or null if not matched / disabled / invalid.
 */
export function matchSerialBreakpointText(
  text: string,
  config: SerialBreakpointConfig
): string | null {
  if (!config.enabled || !config.pattern || !text) {
    return null;
  }

  if (config.useRegex) {
    try {
      const regex = new RegExp(config.pattern, config.matchCase ? '' : 'i');
      const match = regex.exec(text);
      return match ? match[0] : null;
    } catch {
      return null;
    }
  }

  if (config.matchCase) {
    const idx = text.indexOf(config.pattern);
    return idx >= 0 ? text.slice(idx, idx + config.pattern.length) : null;
  }

  const idx = text.toLowerCase().indexOf(config.pattern.toLowerCase());
  return idx >= 0 ? text.slice(idx, idx + config.pattern.length) : null;
}

export interface StreamBreakpointScanParams {
  entries: ReadonlyArray<SerialBreakpointLogEntry>;
  partialBuffer: string;
  config: SerialBreakpointConfig;
  afterSeq: number;
  lastMatchedPartial: string | null;
  defaultSource: SerialBreakpointStreamSource;
  simTimeSec: number;
  mcuId?: string;
  mcuName?: string;
}

export interface StreamBreakpointScanResult {
  hit: SerialBreakpointHit | null;
  nextAfterSeq: number;
  nextMatchedPartial: string | null;
}

/**
 * Scans incremental serial entries (seq > afterSeq) and the active partial line buffer
 * for a breakpoint match without re-triggering on previously inspected lines or buffers.
 */
export function scanSerialStreamForBreakpoint(
  params: StreamBreakpointScanParams
): StreamBreakpointScanResult {
  const {
    entries,
    partialBuffer,
    config,
    afterSeq,
    lastMatchedPartial,
    defaultSource,
    simTimeSec,
    mcuId,
    mcuName,
  } = params;

  const maxSeq = entries.length > 0 ? entries[entries.length - 1].seq : 0;
  // Detect buffer reset / clear
  const effectiveAfterSeq = maxSeq < afterSeq ? 0 : afterSeq;
  let pendingPartialPrefix = lastMatchedPartial;

  if (!config.enabled || !config.pattern) {
    return {
      hit: null,
      nextAfterSeq: maxSeq,
      nextMatchedPartial: partialBuffer ? pendingPartialPrefix : null,
    };
  }

  for (const entry of entries) {
    if (entry.seq <= effectiveAfterSeq) continue;

    // Skip duplicate trigger if the very next finalized line is simply the flush of an
    // uncommitted partial buffer that already paused the simulation.
    if (pendingPartialPrefix) {
      const wasSamePartialFlush = entry.text.startsWith(pendingPartialPrefix);
      pendingPartialPrefix = null;
      if (wasSamePartialFlush) {
        continue;
      }
    }

    const fragment = matchSerialBreakpointText(entry.text, config);
    if (fragment !== null) {
      return {
        hit: {
          pattern: config.pattern,
          matchedFragment: fragment,
          matchedLine: entry.text,
          source: entry.source ?? defaultSource,
          seq: entry.seq,
          simTimeSec: entry.simTimeSec,
          wallTime: entry.wallTime,
          mcuId,
          mcuName,
        },
        nextAfterSeq: entry.seq,
        nextMatchedPartial: null,
      };
    }
  }

  if (partialBuffer) {
    if (partialBuffer !== pendingPartialPrefix) {
      const fragment = matchSerialBreakpointText(partialBuffer, config);
      if (fragment !== null) {
        return {
          hit: {
            pattern: config.pattern,
            matchedFragment: fragment,
            matchedLine: partialBuffer,
            source: defaultSource,
            seq: maxSeq + 1,
            simTimeSec,
            wallTime: new Date().toLocaleTimeString([], { hour12: false }),
            mcuId,
            mcuName,
          },
          nextAfterSeq: maxSeq,
          nextMatchedPartial: partialBuffer,
        };
      }
    }
    return {
      hit: null,
      nextAfterSeq: maxSeq,
      nextMatchedPartial: pendingPartialPrefix,
    };
  }

  return {
    hit: null,
    nextAfterSeq: maxSeq,
    nextMatchedPartial: null,
  };
}
