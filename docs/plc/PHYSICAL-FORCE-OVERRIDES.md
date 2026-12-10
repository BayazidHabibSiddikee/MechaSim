# Physical PLC Force Overrides

**Branch:** `feat/plc-physical-force-overrides`  
**Parent:** `feat/shared-plc-runtime` at `3227b70b50335a8f7114d89f72fced1d63b3a16b`  
**Tracking:** `docs/PLC-ROADMAP.md` on branch `docs/plc-follow-up-roadmap`

## Current status

The existing `LadderEditor` is now connected to the selected physical PLC's component-scoped simulation force table. The app no longer hides physical forces behind an empty map or a disabled callback.

- Force state is stored on the selected PLC's `ComponentSimState` and mirrored in simulation lifecycle UI state, including before the first simulation step.
- The existing I/O Force drawer drives physical DI, DO, and marker bits through the same ladder editor and runtime path as the virtual PLC.
- The drawer exposes model-correct DI/DO channels for 8I/8O and 16I/16O devices, plus marker bits, per-channel AUTO, and Clear All.
- The ladder editor shows force badges and a simulation-only warning for a physical PLC target.
- Switching away from a physical target clears that target's forces. Simulation reset, component deletion, 24 V power loss, and rejected scans also clear volatile forces.
- Regression tests cover input/output force ordering, 24 V and rejected-scan fail-safe behavior, independent PLC component state, hardware channel limits, and targeted clear behavior.

Timer and counter done-contact forcing (`Tn.Q` / `Cn.Q`) is not exposed in the physical force drawer yet. The PR remains draft while CI and the remaining UI/lifecycle verification complete.

## Remaining tasks

- [x] Use optional `ComponentSimState.plcForces` as the per-component force table; do not share force state between PLCs.
- [x] Pass each physical PLC's own force table to the shared scan adapter.
- [x] Validate DI/DO addresses against the selected 8I/8O or 16I/16O hardware model and support marker bits.
- [x] Apply input forces during input sampling and output forces during final output arbitration; AUTO retains normal ladder behavior.
- [x] Preserve 24 V power and fail-safe rejection precedence over all force modes.
- [x] Connect the existing LadderEditor force drawer, badges, simulation-only warning, per-channel AUTO, and Clear All.
- [x] Clear forces on physical target switch, simulation reset, component deletion, PLC power loss, and rejected scan.
- [ ] Decide whether `Tn.Q` / `Cn.Q` should be forceable, then validate contacts against the active program/runtime and add UI controls if approved.
- [ ] Add component-level tests for target-switch, reset, and deletion cleanup, plus rendered UI tests for force selection and Clear All.
- [ ] Add an integration matrix for STOP, 24 V loss/restoration, invalid programs, wired/unwired I/O, and multiple physical PLCs.
- [ ] Add equivalent bulk-clear affordance to the I/O Mapping view if force control remains available there.
- [ ] Verify full Node 22 / Node 24 typecheck, test suite, and production build on the final head.
## Safety requirements

- This override is only a simulation/debugging affordance.
- A force must not bypass the simulated PLC's 24V power requirement.
- Power loss and fail-safe scan rejection must drive physical outputs safe.
- Forces must not leak between PLC component IDs or survive a reset/power cycle unless an explicit, separately reviewed persistence design is approved.
- Do not describe the feature as a real-world safety override or commissioning mechanism.

## Acceptance tests

1. FORCE_1 / FORCE_0 affects only the selected physical PLC's addressed bit.
2. AUTO restores normal ladder and wired I/O behavior.
3. Invalid or out-of-range force addresses are rejected.
4. A lost 24V rail results in safe outputs and the documented force-clear behavior.
5. Reset and controller switching cannot leave stale forced outputs.
6. Two PLCs can force the same address independently without cross-talk.
7. Full Node 22 / Node 24 typecheck, tests, and production build pass.

## Non-goals

- Do not change controller-scoped device mapping in this branch.
- Do not add per-scan timing history in this branch.
