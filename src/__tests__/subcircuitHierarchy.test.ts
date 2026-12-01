import { describe, it, expect } from 'vitest';
import {
  evaluateSubcircuit,
  buildFullAdderSubcircuit,
  build4BitAdderSubcircuit,
} from '../engine/subcircuit';

describe('Hierarchical Subcircuits', () => {
  it('verifies all 512 input combinations of the 4-bit adder built from 4 Full Adder subcircuits', () => {
    const fullAdder = buildFullAdderSubcircuit();
    const adder4 = build4BitAdderSubcircuit();
    const registry = { [fullAdder.id]: fullAdder };

    for (let a = 0; a < 16; a++) {
      for (let b = 0; b < 16; b++) {
        for (let cin = 0; cin <= 1; cin++) {
          const out = evaluateSubcircuit(
            adder4,
            {
              A0: Boolean(a & 1),
              A1: Boolean(a & 2),
              A2: Boolean(a & 4),
              A3: Boolean(a & 8),
              B0: Boolean(b & 1),
              B1: Boolean(b & 2),
              B2: Boolean(b & 4),
              B3: Boolean(b & 8),
              Cin: Boolean(cin),
            },
            registry
          );
          const got =
            (out.S0 ? 1 : 0) +
            (out.S1 ? 2 : 0) +
            (out.S2 ? 4 : 0) +
            (out.S3 ? 8 : 0) +
            (out.Cout ? 16 : 0);
          expect(got).toBe(a + b + cin);
        }
      }
    }
  });
});
