# PCB — Solenoid Driver Board Workflow

**Branch:** `feat/pcb-solenoid-driver-board`  
**Initial base:** `fix/mechasim-pcb-validation-branding` (PR #3 head)  
**Dependency:** PR #3 PCB connectivity, pin mapping, DRC, and export hardening  
**Status:** Specification only; no PCB engine behavior changes are included in this commit.

## Goal

Create a traceable PCB workbench example for the SPICE-validated 24 V solenoid driver and verify the complete schematic-to-board-to-export path.

This branch builds on PR #3. It must not repeat the generic pin-mapping and connectivity fixes already under review.

## Reference board contents

The reference design should include only parts that have an explicit, verified symbol-to-footprint mapping:

- 24 V supply input and coil output terminals.
- Low-side MOSFET driver stage.
- Flyback diode with verified polarity and current path.
- Gate resistor and gate pull-down.
- Logic/control input connector with a clearly defined common reference.
- Local supply decoupling and protection parts only where the selected library models support them.
- Test points for supply, gate, drain, and ground where supported.

The circuit and PCB must carry the same stable designators and net names as the SPICE reference deck.

## Scope

- Create a small driver-board reference circuit or import path using the supported ECAD bridge.
- Verify every schematic symbol pin maps to the intended footprint pad; never guess an unknown pin.
- Verify net continuity across pads, copper traces, and plated vias.
- Run DRC for clearances, board edge distances, drill overlap, unrouted nets, and every additional rule actually implemented.
- Verify SMD/through-hole transitions and board outline / mounting-hole rules.
- Export KiCad-compatible board/schematic data and Gerber / Excellon artifacts when DRC and export preconditions pass.
- Add negative cases for swapped connector pins, reversed diode, open trace, disconnected pad, and invalid footprint mapping.
- Preserve a source-to-export manifest with board revision, configuration, generated layer list, and DRC summary.
- Label any synthetic fallback, unsupported footprint, unmodeled rule, or export limitation explicitly.

## Fabrication boundary

A passing software DRC result does not equal manufacturing approval. The current auto-router and modeled DRC rule set must not be represented as a complete commercial EDA DRC engine. The release documentation must state which rules are checked and which require external KiCad review.

Do not export or label a board fabrication-ready when it relies on synthetic fallback geometry, has unresolved connectivity/DRC errors, or contains unverified footprints.

## Acceptance criteria

1. All components in the reference board use explicit, verified footprints.
2. Every schematic pin maps to exactly one intended pad, with no arbitrary fallback.
3. Every net has verified pad-to-pad copper connectivity.
4. The board passes every currently implemented mandatory DRC rule.
5. Intentionally broken traces/pin mappings/polarities are caught by automated tests.
6. Gerber and Excellon outputs are created only when export gates pass.
7. KiCad interchange files round-trip with documented limits and preserved net names/designators.
8. The board exports include a DRC report and source revision metadata.
9. Node 22/24 typecheck, focused PCB tests, full Vitest, and production build pass.

## Non-goals

- Claiming IPC class compliance or certification.
- Replacing KiCad's full production DRC and design review.
- Redesigning the SPICE solver or adding unsupported semiconductor models.
- Treating imported CAD meshes as electrical footprints.

## Contributor handoff

Work only on this branch. It is based on PR #3's head; keep generic PCB hardening changes out of this PR. Open the PR against `fix/mechasim-pcb-validation-branding` while PR #3 remains unmerged. Coordinate net names, designators, and component parameters with `feat/spice-solenoid-driver-validation`.
