import { describe, expect, it } from 'vitest';
import { parseSpiceDeck, solveSpiceDeck } from '../engine/spiceMnaSolver';

describe('SPICE parser validation and model-fidelity reporting', () => {
  it('reports unsupported dot-directives instead of silently skipping them', () => {
    const deck = parseSpiceDeck(`
* Unsupported directive test
V1 in 0 5
R1 in 0 1k
.TEMP 85
.FOUR 1k V(in)
.OP
.END
`);
    expect(deck.unsupportedDirectives).toEqual(['.TEMP', '.FOUR']);
    expect(deck.diagnostics.filter((d) => d.code === 'UNSUPPORTED_DIRECTIVE')).toHaveLength(2);
    expect(deck.skippedLines).toEqual([5, 6]);
    expect(deck.simulatedLines).toContain(3);
    expect(deck.simulatedLines).toContain(4);
  });

  it('reports unsupported device prefixes and malformed device definitions', () => {
    const deck = parseSpiceDeck(`
* Unsupported and malformed devices
V1 in 0 5
K1 L1 L2 0.99
Q1 c b
.OP
`);
    expect(deck.diagnostics.some((d) => d.code === 'UNSUPPORTED_DEVICE')).toBe(true);
    expect(deck.diagnostics.some((d) => d.code === 'MALFORMED_DEVICE')).toBe(true);
    expect(deck.modelFidelitySummary.unsupported).toBe(1);
    expect(deck.errors.length).toBeGreaterThanOrEqual(2);
  });

  it('reports unresolved .MODEL references and tracks simplified fidelity', () => {
    const deck = parseSpiceDeck(`
* Unresolved model test
V1 in 0 5
D1 in 0 UNKNOWN_DIODE
.OP
`);
    expect(deck.diagnostics.some((d) => d.code === 'UNRESOLVED_MODEL')).toBe(true);
    expect(deck.modelFidelitySummary.simplified).toBe(1);
  });

  it('validates subcircuit pin counts, nested definitions, and unclosed blocks', () => {
    const pinMismatch = parseSpiceDeck(`
* Subcircuit pin mismatch
.SUBCKT DIV2 in out gnd
R1 in out 1k
R2 out gnd 1k
.ENDS
V1 in 0 5
X1 in out DIV2
`);
    expect(pinMismatch.diagnostics.some((d) => d.code === 'SUBCKT_PIN_MISMATCH')).toBe(true);

    const nested = parseSpiceDeck(`
* Nested subcircuit
.SUBCKT OUTER a b
.SUBCKT INNER x y
R1 x y 1k
.ENDS
.ENDS
`);
    expect(nested.diagnostics.some((d) => d.code === 'NESTED_SUBCKT')).toBe(true);
    expect(nested.diagnostics.some((d) => d.code === 'UNMATCHED_ENDS')).toBe(true);

    const unclosed = parseSpiceDeck(`
* Unclosed subcircuit
.SUBCKT OPEN a b
R1 a b 1k
`);
    expect(unclosed.diagnostics.some((d) => d.code === 'UNCLOSED_SUBCKT')).toBe(true);
  });

  it('terminates parsing at .END and ignores trailing lines', () => {
    const deck = parseSpiceDeck(`
* .END termination test
V1 in 0 5
R1 in 0 1k
.OP
.END
K1 L1 L2 0.99
`);
    expect(deck.devices).toHaveLength(2);
    expect(deck.errors).toHaveLength(0);
    expect(deck.diagnostics).toHaveLength(0);
  });

  it('reports .ENDS name mismatches and device/model type mismatches', () => {
    const endsMismatch = parseSpiceDeck(`
* .ENDS name mismatch
.SUBCKT STAGE1 a b
R1 a b 1k
.ENDS STAGE2
`);
    expect(endsMismatch.diagnostics.some((d) => d.code === 'ENDS_NAME_MISMATCH')).toBe(true);

    const modelMismatch = parseSpiceDeck(`
* Device/model type mismatch
.MODEL MY_NPN NPN (BF=100)
V1 in 0 5
D1 in 0 MY_NPN
.OP
`);
    expect(modelMismatch.diagnostics.some((d) => d.code === 'MODEL_TYPE_MISMATCH')).toBe(true);
  });

  it('preserves accurate line numbers across + continuation lines', () => {
    const deck = parseSpiceDeck(`
* Continuation line test
V1 in 0
+ 5
K1 L1 L2 0.99
.OP
`);
    const err = deck.diagnostics.find((d) => d.code === 'UNSUPPORTED_DEVICE');
    expect(err).toBeDefined();
    expect(err?.lineNumber).toBe(5);
  });

  it('refuses to run solveSpiceDeck when parseSpiceDeck reports errors', () => {
    const res = solveSpiceDeck(`
* Unsupported device should block simulation
V1 in 0 5
R1 in 0 1k
K1 L1 L2 0.99
.OP
`);
    expect(res.converged).toBe(false);
    expect(res.convergenceMethod).toBe('none');
    expect(res.traces).toHaveLength(0);
    expect(res.errors.length).toBeGreaterThan(0);
  });

  // ── Gap 1 fixes: malformed / unknown .MODEL cards ────────────────────────

  it('reports MALFORMED_DIRECTIVE for .MODEL with unknown device type', () => {
    const deck = parseSpiceDeck(`
* Unknown model type
.MODEL MYBJT IGBT (BF=100)
V1 in 0 5
R1 in 0 1k
.OP
`);
    const diag = deck.diagnostics.find((d) => d.code === 'MALFORMED_DIRECTIVE');
    expect(diag).toBeDefined();
    expect(diag?.message).toMatch(/IGBT/);
    // The model must NOT have been silently registered
    expect(deck.models.has('MYBJT')).toBe(false);
    // Parse error must block solve
    const res = solveSpiceDeck(`
* Unknown model type blocks solve
.MODEL MYBJT IGBT (BF=100)
V1 in 0 5
R1 in 0 1k
.OP
`);
    expect(res.converged).toBe(false);
    expect(res.convergenceMethod).toBe('none');
  });

  it('reports MALFORMED_DIRECTIVE for .MODEL with missing name or type tokens', () => {
    const deck = parseSpiceDeck(`
* .MODEL with only one token after directive
.MODEL ONLYONE
V1 in 0 5
R1 in 0 1k
.OP
`);
    expect(deck.diagnostics.some((d) => d.code === 'MALFORMED_DIRECTIVE')).toBe(true);
    expect(deck.models.has('ONLYONE')).toBe(false);
  });

  // ── Gap 2 fixes: malformed analysis directives ───────────────────────────

  it('reports MALFORMED_DIRECTIVE for .DC with too few tokens', () => {
    const deck = parseSpiceDeck(`
* DC with missing tokens
V1 in 0 5
R1 in 0 1k
.DC V1 0
.OP
`);
    expect(deck.diagnostics.some((d) => d.code === 'MALFORMED_DIRECTIVE')).toBe(true);
    expect(deck.directives.some((d) => d.kind === 'dc')).toBe(false);
  });

  it('reports MALFORMED_DIRECTIVE for .AC with too few tokens', () => {
    const deck = parseSpiceDeck(`
* AC missing fstop
V1 in 0 AC 1
R1 in 0 1k
.AC DEC 20 1
`);
    expect(deck.diagnostics.some((d) => d.code === 'MALFORMED_DIRECTIVE')).toBe(true);
    expect(deck.directives.some((d) => d.kind === 'ac')).toBe(false);
  });

  it('reports MALFORMED_DIRECTIVE for .AC with invalid sweep type', () => {
    const deck = parseSpiceDeck(`
* AC with bad sweep keyword
V1 in 0 AC 1
R1 in 0 1k
.AC LOG 20 1 1MEG
`);
    expect(deck.diagnostics.some((d) => d.code === 'MALFORMED_DIRECTIVE')).toBe(true);
    // Diagnostic message should name the bad sweep token
    const diag = deck.diagnostics.find((d) => d.code === 'MALFORMED_DIRECTIVE');
    expect(diag?.message).toMatch(/LOG/);
    expect(deck.directives.some((d) => d.kind === 'ac')).toBe(false);
  });

  it('reports MALFORMED_DIRECTIVE for .TRAN with too few tokens', () => {
    const deck = parseSpiceDeck(`
* TRAN with only one numeric token
V1 in 0 PULSE(0 5 0 1n 1n 0.5m 1m)
R1 in 0 1k
.TRAN 1u
`);
    expect(deck.diagnostics.some((d) => d.code === 'MALFORMED_DIRECTIVE')).toBe(true);
    expect(deck.directives.some((d) => d.kind === 'tran')).toBe(false);
  });

  // ── Gap 3 fixes: invalid R/C/L values and missing V/I source ────────────

  it('reports MALFORMED_DEVICE for R with non-numeric value token', () => {
    const deck = parseSpiceDeck(`
* Non-numeric resistance
V1 in 0 5
R1 in 0 MISSING
.OP
`);
    expect(deck.diagnostics.some((d) => d.code === 'MALFORMED_DEVICE')).toBe(true);
    // R1 must NOT appear in the device list
    expect(deck.devices.some((d) => d.ref === 'R1')).toBe(false);
  });

  it('reports MALFORMED_DEVICE for R with zero or negative value', () => {
    const deckZero = parseSpiceDeck(`
* Zero resistance
V1 in 0 5
R1 in 0 0
.OP
`);
    expect(deckZero.diagnostics.some((d) => d.code === 'MALFORMED_DEVICE')).toBe(true);
    expect(deckZero.devices.some((d) => d.ref === 'R1')).toBe(false);

    const deckNeg = parseSpiceDeck(`
* Negative resistance
V1 in 0 5
R1 in 0 -1k
.OP
`);
    expect(deckNeg.diagnostics.some((d) => d.code === 'MALFORMED_DEVICE')).toBe(true);
    expect(deckNeg.devices.some((d) => d.ref === 'R1')).toBe(false);
  });

  it('reports MALFORMED_DEVICE for C and L with zero or negative values', () => {
    const deckC = parseSpiceDeck(`
* Zero capacitance
V1 in 0 5
C1 in 0 0
.OP
`);
    expect(deckC.diagnostics.some((d) => d.code === 'MALFORMED_DEVICE')).toBe(true);
    expect(deckC.devices.some((d) => d.ref === 'C1')).toBe(false);

    const deckL = parseSpiceDeck(`
* Negative inductance
V1 in 0 5
L1 in 0 -1m
.OP
`);
    expect(deckL.diagnostics.some((d) => d.code === 'MALFORMED_DEVICE')).toBe(true);
    expect(deckL.devices.some((d) => d.ref === 'L1')).toBe(false);
  });

  it('reports MALFORMED_DEVICE for V source with no value or waveform', () => {
    const deck = parseSpiceDeck(`
* Voltage source with no value
V1 in 0
R1 in 0 1k
.OP
`);
    expect(deck.diagnostics.some((d) => d.code === 'MALFORMED_DEVICE')).toBe(true);
    expect(deck.devices.some((d) => d.ref === 'V1')).toBe(false);
  });

  it('zero/negative R and malformed V block solve when present', () => {
    const resZero = solveSpiceDeck(`
* Zero R blocks solve
V1 in 0 5
R1 in 0 0
.OP
`);
    expect(resZero.converged).toBe(false);
    expect(resZero.convergenceMethod).toBe('none');

    const srcMissing = solveSpiceDeck(`
* Missing source value blocks solve
V1 in 0
R1 in 0 1k
.OP
`);
    expect(srcMissing.converged).toBe(false);
    expect(srcMissing.convergenceMethod).toBe('none');
  });
});

// ── Follow-up: strict numeric validation ─────────────────────────────────────

describe('SPICE strict numeric validation — V/I sources, directives, and waveforms', () => {

  // ── V/I source non-numeric DC value ─────────────────────────────────────

  it('reports MALFORMED_DEVICE for V source with non-numeric plain DC token', () => {
    const deck = parseSpiceDeck(`
* Non-numeric V source value
V1 in 0 HELLO
R1 in 0 1k
.OP
`);
    expect(deck.diagnostics.some((d) => d.code === 'MALFORMED_DEVICE')).toBe(true);
    expect(deck.devices.some((d) => d.ref === 'V1')).toBe(false);
  });

  it('reports MALFORMED_DEVICE for V source with non-numeric token after DC keyword', () => {
    const deck = parseSpiceDeck(`
* DC keyword but non-numeric value
V1 in 0 DC MISSING
R1 in 0 1k
.OP
`);
    expect(deck.diagnostics.some((d) => d.code === 'MALFORMED_DEVICE')).toBe(true);
    expect(deck.devices.some((d) => d.ref === 'V1')).toBe(false);
  });

  it('reports MALFORMED_DEVICE for I source with non-numeric DC value and blocks solve', () => {
    const res = solveSpiceDeck(`
* Non-numeric I source
I1 in 0 NOTANUMBER
R1 in 0 1k
.OP
`);
    expect(res.converged).toBe(false);
    expect(res.convergenceMethod).toBe('none');
    expect(res.errors.length).toBeGreaterThan(0);
  });

  // ── .DC .AC .TRAN non-numeric required args ───────────────────────────────

  it('reports MALFORMED_DIRECTIVE for .DC with non-numeric start/stop/step tokens', () => {
    const deck = parseSpiceDeck(`
* DC with label tokens
V1 in 0 5
R1 in 0 1k
.DC V1 START STOP STEP
.OP
`);
    expect(deck.diagnostics.some((d) => d.code === 'MALFORMED_DIRECTIVE')).toBe(true);
    expect(deck.directives.some((d) => d.kind === 'dc')).toBe(false);
  });

  it('reports MALFORMED_DIRECTIVE for .AC with non-numeric pts/fstart/fstop', () => {
    const deck = parseSpiceDeck(`
* AC with label tokens
V1 in 0 AC 1
R1 in 0 1k
.AC DEC MANY LOW HIGH
`);
    expect(deck.diagnostics.some((d) => d.code === 'MALFORMED_DIRECTIVE')).toBe(true);
    expect(deck.directives.some((d) => d.kind === 'ac')).toBe(false);
  });

  it('reports MALFORMED_DIRECTIVE for .TRAN with non-numeric tstep/tstop', () => {
    const deck = parseSpiceDeck(`
* TRAN with label tokens
V1 in 0 5
R1 in 0 1k
.TRAN FAST LONG
`);
    expect(deck.diagnostics.some((d) => d.code === 'MALFORMED_DIRECTIVE')).toBe(true);
    expect(deck.directives.some((d) => d.kind === 'tran')).toBe(false);
  });

  // ── SIN / PULSE / PWL waveform arg counts and types ──────────────────────

  it('reports MALFORMED_DEVICE for SIN with fewer than 3 args', () => {
    const deck = parseSpiceDeck(`
* SIN missing freq
V1 in 0 SIN(0 5)
R1 in 0 1k
.OP
`);
    expect(deck.diagnostics.some((d) => d.code === 'MALFORMED_DEVICE')).toBe(true);
    expect(deck.devices.some((d) => d.ref === 'V1')).toBe(false);
  });

  it('reports MALFORMED_DEVICE for SIN with non-numeric freq', () => {
    const deck = parseSpiceDeck(`
* SIN with label as freq
V1 in 0 SIN(0 5 SIXTY_HZ)
R1 in 0 1k
.OP
`);
    expect(deck.diagnostics.some((d) => d.code === 'MALFORMED_DEVICE')).toBe(true);
    expect(deck.devices.some((d) => d.ref === 'V1')).toBe(false);
  });

  it('reports MALFORMED_DEVICE for SIN with zero frequency', () => {
    const deck = parseSpiceDeck(`
* SIN with zero freq
V1 in 0 SIN(0 5 0)
R1 in 0 1k
.OP
`);
    expect(deck.diagnostics.some((d) => d.code === 'MALFORMED_DEVICE')).toBe(true);
    expect(deck.devices.some((d) => d.ref === 'V1')).toBe(false);
  });

  it('reports MALFORMED_DEVICE for PULSE with fewer than 2 args', () => {
    const deck = parseSpiceDeck(`
* PULSE missing v2
V1 in 0 PULSE(0)
R1 in 0 1k
.OP
`);
    expect(deck.diagnostics.some((d) => d.code === 'MALFORMED_DEVICE')).toBe(true);
    expect(deck.devices.some((d) => d.ref === 'V1')).toBe(false);
  });

  it('reports MALFORMED_DEVICE for PULSE with non-numeric v2', () => {
    const deck = parseSpiceDeck(`
* PULSE with label as v2
V1 in 0 PULSE(0 HI)
R1 in 0 1k
.OP
`);
    expect(deck.diagnostics.some((d) => d.code === 'MALFORMED_DEVICE')).toBe(true);
    expect(deck.devices.some((d) => d.ref === 'V1')).toBe(false);
  });

  it('reports MALFORMED_DEVICE for PWL with fewer than 2 args', () => {
    const deck = parseSpiceDeck(`
* PWL with no complete t,v pair
V1 in 0 PWL(0)
R1 in 0 1k
.OP
`);
    expect(deck.diagnostics.some((d) => d.code === 'MALFORMED_DEVICE')).toBe(true);
    expect(deck.devices.some((d) => d.ref === 'V1')).toBe(false);
  });

  it('reports MALFORMED_DEVICE for PWL with non-numeric time token', () => {
    const deck = parseSpiceDeck(`
* PWL with label as time
V1 in 0 PWL(START 0 1m 5)
R1 in 0 1k
.OP
`);
    expect(deck.diagnostics.some((d) => d.code === 'MALFORMED_DEVICE')).toBe(true);
    expect(deck.devices.some((d) => d.ref === 'V1')).toBe(false);
  });

  it('valid SIN/PULSE/PWL with correct args parse without errors', () => {
    const deck = parseSpiceDeck(`
* Valid waveforms
V1 in 0 SIN(0 5 1k)
V2 out 0 PULSE(0 3.3 0 1n 1n 500u 1m)
V3 ramp 0 PWL(0 0 1m 5 2m 0)
R1 in 0 1k
R2 out 0 1k
R3 ramp 0 1k
.OP
.END
`);
    expect(deck.errors).toHaveLength(0);
    expect(deck.devices.some((d) => d.ref === 'V1')).toBe(true);
    expect(deck.devices.some((d) => d.ref === 'V2')).toBe(true);
    expect(deck.devices.some((d) => d.ref === 'V3')).toBe(true);
    const v1 = deck.devices.find((d) => d.ref === 'V1')!;
    expect(v1.source?.waveform).toBe('sin');
    expect(v1.source?.sin?.freq).toBe(1000);
    const v2 = deck.devices.find((d) => d.ref === 'V2')!;
    expect(v2.source?.waveform).toBe('pulse');
    expect(v2.source?.pulse?.v2).toBe(3.3);
    const v3 = deck.devices.find((d) => d.ref === 'V3')!;
    expect(v3.source?.waveform).toBe('pwl');
    expect(v3.source?.pwl).toHaveLength(3);
  });
});
