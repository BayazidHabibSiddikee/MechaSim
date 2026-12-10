# Controller-Scoped Physical I/O Mapping

**Branch:** `feat/plc-controller-io-mapping`  
**Parent:** `feat/shared-plc-runtime` at `3227b70b50335a8f7114d89f72fced1d63b3a16b`  
**Tracking:** `docs/PLC-ROADMAP.md` on branch `docs/plc-follow-up-roadmap`

## Existing groundwork on the parent

- `plc_io_bindings` parsing and serialization helpers exist in `src/plc/ioMapping.ts`.
- `extractPhysicalIoDevices()` accepts a controller ID.
- `resolveEffectivePlcInputs()` accepts a controller ID and available input channels.
- `resolvePlcOutputPatches()` accepts a controller ID.
- `buildAutoAssignIoPatches()` accepts input/output channel pools.

This is helper groundwork only. The dashboard and actual physical solver path are not fully connected, and these later parent commits need fresh CI validation.

## Remaining tasks

- [ ] Pass active PLC ID and actual model capacity from `App.tsx` through `LadderEditor` to `PlcIoMappingDashboard`.
- [ ] Use controller-scoped binding patches for assign, unassign, clear, tag sync, and Auto Map. Do not overwrite the legacy/global address or another controller's binding.
- [ ] Restrict compact PLC channels to the lower 8I/8O bank and expose upper banks only for 16I/16O.
- [ ] Keep program address validation, symbol-table tags, and mapping diagnostics consistent with the selected controller.
- [ ] Implement and document logical mapping vs hardwired terminal precedence in the electrical solver. A wired physical input must not be double-driven by the logical map.
- [ ] Ensure output mappings act only on the selected PLC's target devices and cannot accidentally dispatch another PLC's outputs.
- [ ] Detect duplicate input claims, output conflicts, out-of-range channels, unbound devices, and stale controller IDs.
- [ ] Verify save/load, copy/paste, rename, delete, and controller-switch behavior for stored bindings.
- [ ] Add controller-binding tests plus multi-PLC solver integration tests.

## Acceptance tests

1. Two physical PLCs can independently assign the same field sensor to different input addresses.
2. Assigning or removing a mapping on PLC A never changes PLC B.
3. 8I/8O rejects `I1.x` / `Q1.x`; 16I/16O accepts the supported upper-bank addresses.
4. Auto Map never allocates a channel outside the selected controller's hardware.
5. A wired terminal remains the source of truth; logical/unwired mapping behavior is explicit and tested.
6. Output mapping for one PLC cannot actuate an output belonging to another PLC.
7. Conflicts are surfaced in the UI and do not silently choose an arbitrary actuator.
8. Full Node 22 / Node 24 typecheck, tests, and production build pass.

## Non-goals

- Do not add force overrides here; that is handled by `feat/plc-physical-force-overrides`.
- Do not add scan history here; that is handled by `feat/plc-physical-scan-telemetry`.
