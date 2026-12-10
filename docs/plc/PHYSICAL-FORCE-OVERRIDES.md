# Physical PLC Force Overrides

**Branch:** `feat/plc-physical-force-overrides`  
**Parent:** `feat/shared-plc-runtime` at `3227b70b50335a8f7114d89f72fced1d63b3a16b`  
**Tracking:** `docs/PLC-ROADMAP.md` on branch `docs/plc-follow-up-roadmap`

## Current status

The virtual `PLCEngine` supports `AUTO`, `FORCE_1`, and `FORCE_0`. The physical PLC scan adapter now accepts a force table scoped to the PLC component simulation state. The electrical solver passes only that component's table and clears it on 24 V loss or rejected program scans. Adapter-level regression tests cover forced inputs, forced outputs, power-loss precedence, and rejected-program behavior. UI wiring, force badges/warnings, timer/counter address validation, and reset/target-switch lifecycle verification remain.

## Remaining tasks

- [x] Choose a per-component simulation-state contract: optional `ComponentSimState.plcForces`; never use one global force table shared by every PLC.
- [x] Pass the selected component's force state to the physical scan adapter.
- [ ] Support only validated addresses available to that physical model: DI `I`, DO `Q`, marker `M`, timer done `Tn.Q`, and counter done `Cn.Q`.
- [ ] Keep input forces in the input sampling stage and output forces at final output arbitration. Preserve the normal rung write order when mode is AUTO.
- [x] Ensure a force cannot keep an output energized while the PLC is unpowered or after a fail-safe rejection.
- [ ] Define and test force behavior on STOP, RESET, loss/restoration of 24V, PLC target switching, and component deletion.
- [ ] Add force badges and clear controls to the I/O mapping and watch views.
- [ ] Display a clear simulation-only warning when any physical channel is forced.
- [ ] Add clear-all-forces and per-channel AUTO recovery.
- [ ] Add tests for invalid addresses, 8I/8O vs 16I/16O bounds, M/T.Q/C.Q behavior, multiple independent PLCs, and fail-safe cleanup. (Initial adapter tests now cover I/Q and fail-safe cases.)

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
