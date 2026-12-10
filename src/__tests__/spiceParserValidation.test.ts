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
});
