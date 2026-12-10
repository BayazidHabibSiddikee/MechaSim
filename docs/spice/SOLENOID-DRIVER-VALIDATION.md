# SPICE — Solenoid Driver Validation

**Branch:** `feat/spice-solenoid-driver-validation`  
**Initial base:** `fix/spice-parser-validation` (PR #7 head)  
**Dependency:** PR #7 strict parser validation  
**Status:** Specification only; no SPICE behavior changes are included in this commit.

## Goal

Validate transistor-level switching behavior for the 24 V solenoid driver used by the MechaSim hydraulic press / pneumatic clamp reference machine.

The current SPICE MNA implementation already contains R, L, source, diode, BJT, MOSFET, and switch model paths, with OP/DC/AC/transient analyses. PR #7 hardens parsing and gates solving on parse errors. This workstream must verify the actual supported circuit path rather than expand the parser indiscriminately.

## Reference driver circuit

Use a self-contained netlist (no external model files) that includes:

- 24 V DC supply and explicit ground/reference node.
- Solenoid coil represented by its measured or clearly declared series resistance and inductance.
- Low-side N-channel MOSFET switch with an explicit model card.
- Gate resistor and gate pull-down.
- Flyback diode connected with correct polarity across the coil.
- Logic-level pulse source for the gate drive.
- Optional TVS clamp variant only when its model behavior is supported and documented.

Keep the model parameters visible in the deck and test metadata. Do not present assumed values as measurements from a real coil.

## Scope

- Create reference SPICE decks for operating point and transient analysis of the driver.
- Verify parser diagnostics, model resolution, and simulation refusal on malformed or unsupported inputs.
- Verify MOSFET switching, coil current rise, flyback current decay, node voltages, and energy dissipation trends.
- Add a diode orientation fault deck and an open-coil / missing-ground fault deck.
- Set output sampling sufficiently fine to show switching transitions; report any sampling advisory.
- Compare simple RL behavior with an analytical time-constant reference, documenting tolerances and the influence of the nonlinear switch/diode model.
- Use model-fidelity diagnostics to distinguish supported behavior from simplified or placeholder behavior.
- Expose useful voltage/current traces in the SPICE workspace using the existing probe and analysis UI.
- Keep all decks deterministic and small enough for routine CI.

## Safety and fidelity boundaries

- This is an engineering simulation model, not a validated gate-driver design for a physical machine.
- Do not claim MOSFET safe-operating-area, thermal, EMI, reverse-recovery, avalanche, or PCB parasitic validation unless those effects are explicitly modeled and independently verified.
- Do not suppress parser or convergence warnings to make the reference deck pass.
- Unsupported models/directives must remain visible as diagnostics.

## Acceptance criteria

1. A known-good driver deck parses without errors and reports its analyzed lines and model fidelity.
2. A malformed/unsupported deck is rejected before the solver returns misleading waveforms.
3. The gate pulse controls the MOSFET and coil current in the expected direction.
4. Flyback diode polarity produces the documented current-decay/clamp behavior.
5. The open-coil and missing-reference fault cases produce diagnosable outcomes.
6. RL analytical checks pass within documented tolerance for the simplified linear reference case.
7. Transient sampling is sufficient to resolve the switching edge and flyback interval.
8. Node 22/24 typecheck, focused SPICE tests, full Vitest, and production build pass.

## Non-goals

- A complete SPICE3f5/LTspice compatibility claim.
- Automatic SPICE-to-physical-hardware design approval.
- PCB layout or Gerber generation (owned by the PCB driver-board branch).

## Contributor handoff

Work only on this branch. It is based on PR #7's parser-validation head; keep that parser behavior intact. Open the PR against `fix/spice-parser-validation` while PR #7 remains unmerged. Include the self-contained netlist, expected traces, tolerances, and model limitations in the PR description.
