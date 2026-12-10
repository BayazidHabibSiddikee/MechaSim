# Controller-Scoped Physical I/O Mapping

**Branch:** `feat/plc-controller-io-mapping`  
**Parent:** `feat/shared-plc-runtime` at `3227b70b50335a8f7114d89f72fced1d63b3a16b`  
**Tracking:** `docs/PLC-ROADMAP.md` on branch `docs/plc-follow-up-roadmap`

## Implementation completed so far

The following application changes are now committed on this branch:

- `plc_io_bindings` parsing, per-controller resolution, and patch serialization remain in `src/plc/ioMapping.ts`.
- `getPlcControllerIoChannelPools()` resolves 8I/8O versus 16I/16O capacity; the virtual PLC retains 16I/16O.
- `LadderEditor` passes the selected physical PLC component ID into `PlcIoMappingDashboard`.
- The dashboard displays the selected controller and its capacity, uses the correct DI/DO channel pools, and restricts manual assignment and Auto Map to legal channels.
- Manual mapping, clear, and Auto Map write the selected controller's `plc_io_bindings` object. They do not overwrite global legacy addresses or other controller entries.
- Existing out-of-range assignments are surfaced as a warning and cannot be selected by Auto Map.
- `extractPhysicalIoDevices()`, input resolution, and output resolution use the selected controller's scoped bindings.
- The physical PLC scan now samples logical field-device inputs only for input terminals with no electrical wire. A wired PLC input terminal remains authoritative even when its voltage is 0V.
- Regression tests cover controller capacity, independent sensor/valve mappings, logical input sampling, wired-terminal precedence, Auto Map bounds, output address bounds, malformed metadata, and clearing one controller slot.

## Remaining tasks

- [ ] Implement logical output mapping for unwired physical PLC output terminals, including safe handling for valves, solenoids, lamps, and pump/compressor run commands.
- [ ] Keep electrically wired PLC output terminals authoritative; logical output mapping must not double-drive a wired channel.
- [ ] Detect and surface cross-controller output claims to the same field actuator. Conflicting logical output claims must not choose an arbitrary controller.
- [ ] Keep duplicate input claims and invalid/out-of-range address diagnostics actionable in the dashboard and scan diagnostics.
- [ ] Verify save/load, copy/paste, rename, delete, and controller-switch behavior for stored bindings.
- [ ] Add end-to-end multi-PLC solver tests for wired versus logical DI/DO precedence and fail-safe output behavior.
- [ ] Run full Node 22 / Node 24 typecheck, tests, and production build on this branch's actual head.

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
