# Physical PLC Scan Telemetry and History

**Branch:** `feat/plc-physical-scan-telemetry`  
**Parent:** `feat/shared-plc-runtime` at `3227b70b50335a8f7114d89f72fced1d63b3a16b`  
**Tracking:** `docs/PLC-ROADMAP.md` on branch `docs/plc-follow-up-roadmap`

## Current status

The physical PLC exposes live I/O, marker, timer, counter, scan-count, powered/running, and error snapshots in the workspace. The adapter currently reports `lastScanMs: 0` and does not provide the virtual PLC's per-scan timing samples.

## Remaining tasks

- [ ] Define a compact physical scan sample schema keyed by PLC component ID.
- [ ] Record samples only on the final committed electrical solver pass. Intermediate passes must not create duplicate samples or advance the scan history.
- [ ] Keep history bounded (proposed 256 samples per controller) with deterministic eviction.
- [ ] Distinguish simulation scan interval (`dt`) from measured runtime execution duration. Do not present the physics timestep as CPU execution time.
- [ ] Include scan index, simulation timestamp, interval, measured execution duration (when available), output image, and diagnostic/error state.
- [ ] Preserve independent histories for multiple physical PLCs.
- [ ] Wire the physical samples into Timing Diagram, watch console, and report export.
- [ ] Define history behavior on STOP, RESET, power loss, program edit, and controller switching.
- [ ] Add tests for committed vs intermediate passes, bounded capacity, ordering, reset, errors, and multiple PLC isolation.

## Acceptance tests

1. One committed PLC scan adds exactly one history sample.
2. Intermediate solver passes add zero history samples.
3. History never grows beyond the configured capacity.
4. A second physical PLC has independent scan count and history.
5. Reset/power loss follows the documented history lifecycle without retaining stale samples.
6. The UI labels interval and execution time distinctly and does not misrepresent units.
7. Full Node 22 / Node 24 typecheck, tests, and production build pass.

## Non-goals

- Do not implement force overrides here; that is handled by `feat/plc-physical-force-overrides`.
- Do not change the controller-scoped I/O binding contract here.
