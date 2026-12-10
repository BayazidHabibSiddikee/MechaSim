# Controller-Scoped Physical I/O Mapping

**Branch:** `feat/plc-controller-io-mapping`  
**Parent:** `feat/shared-plc-runtime` at `3227b70b50335a8f7114d89f72fced1d63b3a16b`  
**Tracking:** `docs/PLC-ROADMAP.md` on branch `docs/plc-follow-up-roadmap`

## Implementation completed so far

The following application changes are committed on this branch:

- `plc_io_bindings` is parsed and resolved by physical PLC component ID. Legacy/global address properties remain the compatibility fallback when the selected controller has no scoped entry.
- `getPlcControllerIoChannelPools()` resolves 8I/8O versus 16I/16O capacity; the virtual PLC remains 16I/16O.
- `LadderEditor` passes the selected physical PLC ID into the mapping dashboard.
- Manual assignment, unassignment, Clear, and Auto Map write only the selected controller's scoped binding. Other controller entries and global properties are preserved.
- The dashboard displays the selected controller and channel capacity, restricts channel selection/Auto Map to available hardware, and warns on out-of-range mappings.
- The physical scan reads logical field-device inputs only for unwired input terminals. Any wired terminal is authoritative, including an actual 0 V. Sensor output polarity and current limit-switch state are applied before logical input resolution.
- The physical output path applies logical mappings only to unwired Q terminals. It supports mapped valves, electrical actuators, and pressure-source run commands. Valve control will not mix direct logical spool control with a physically wired coil path.
- Output claims by multiple physical PLCs are blocked. The PLC diagnostics report the conflicting device and the conflict diagnostics are removed when the mapping is corrected.
- Regression coverage includes controller capacity, independent sensor/valve mappings, logical DI/DO scan execution, 8I/8O upper-bank rejection, wired-input precedence, Auto Map bounds, conflict detection/recovery, JSON save/load validation, component copy behavior, and malformed metadata.

## Remaining work

- [ ] Verify controller-binding lifecycle for actual UI save/load, copy/paste, component deletion, PLC deletion, and controller switching. The current JSON round-trip test covers circuit serialization/validation and a copied component object, but not every UI operation.
- [ ] Add a full schematic integration case with a wired physical PLC DI/DO terminal alongside a second logical/unwired channel, proving that the wired terminal remains authoritative end to end.
- [ ] Add a fail-safe integration matrix for mapped outputs across PLC STOP, RESET, invalid program, 24 V power loss/restoration, target switching, and component deletion. No logical overlay may keep a target energized after its controller loses authority.
- [ ] Run the complete Node 22 and Node 24 workflow on the exact latest PR head. Keep this branch draft until both matrix jobs pass.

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
