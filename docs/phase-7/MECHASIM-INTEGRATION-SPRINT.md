# MechaSim Integration Sprint — Hydraulic Press + Pneumatic Clamp

**Sprint duration:** 8 hours (target schedule, not a guaranteed completion estimate)  
**Execution branch:** `feat/phase-7-system-integration` after approved subsystem branches are integrated  
**Primary controller:** PLC  
**Secondary controller path:** MCU validation is optional and does not block the PLC-led sprint.

## Purpose

Validate MechaSim as one connected engineering workflow using a hydraulic press controlled by a pneumatic clamp. The sprint exercises the fluid, mechanical, electrical, PLC, SPICE, PCB, UI, persistence, and preview-deployment paths.

**This is an integration / release-validation sprint.** Feature branches, reference circuits, and tests must be implemented and reviewed before the eight-hour clock starts. The schedule is not a promise to implement all subsystems from scratch in eight hours.

## Required pre-sprint baseline

Do not start the timed sprint until these conditions are met:

- PR #2's current integration conflict / non-mergeable status has been resolved or an explicitly approved equivalent integration base exists.
- PR #3 PCB hardening is reviewed and its required checks pass.
- PR #7 SPICE parser validation is reviewed and its required checks pass.
- PLC stack PR #4 → PR #5 → PR #6 has passed focused tests and full CI on the exact current head.
- The reference press/clamp circuit exists and its hydraulic, pneumatic, and mechanical behavior has stable expected ranges.
- PLC I/O mapping and the sequence state contract are agreed.
- The electrical driver and SPICE driver reference use the same declared coil, supply, and net parameters.
- The PCB board has verified footprints, net mapping, implemented DRC results, and export-gate behavior.
- A preview deployment target and access method are ready.

If a prerequisite is missing, record it as a blocker and do not disguise implementation work as sprint validation.

## Eight-hour execution plan

### Hour 0–1 — Baseline stability: PLC + SPICE parser

**Tasks**
- Run Node 22 and Node 24 typecheck, full test suite, and production build on the approved integration head.
- Verify PLC shared-runtime behavior: program compile, scan, timers/counters, STOP, RESET, 24 V control-power loss, fail-safe output reset, and physical/virtual target ownership.
- Verify PR #7 SPICE parser cases: malformed numeric values, unsupported devices/directives, unresolved models, mismatched model types, malformed / nested subcircuits, and solver refusal on parse errors.
- Confirm PCB PR #3 checks are green and no fabrication export is permitted for unresolved mandatory DRC/connectivity errors.

**Important naming correction**
The currently tracked strict parser-fix PR #7 is the **SPICE parser**, not a PLC parser. Keep PLC runtime verification and SPICE parser verification as two separate checklists.

**Exit evidence**
- CI run links and exact commit SHA.
- PLC and SPICE test summaries.
- No unexplained failing baseline test.

### Hour 1–2 — Combined machine fixture

**Tasks**
- Load the hydraulic press + pneumatic clamp reference project.
- Verify hydraulic supply, relief, directional valve, press cylinder, mechanical load, pneumatic supply/preparation, clamp valve, and clamp actuator.
- Verify sensor identities and initial states.
- Check pressure, flow, stroke, force, and clamp feedback against the documented reference ranges.
- Save and reopen the project.

**Exit evidence**
- Versioned reference project / preset.
- Annotated I/O and component map.
- Expected initial conditions and measurement ranges.

### Hour 2–4 — Control integration

**Tasks**
Implement or validate the PLC state sequence:

1. IDLE / READY.
2. Clamp command.
3. Clamp-engaged confirmation.
4. Press descent permissive and motion.
5. Bottom detection and bounded dwell.
6. Press retract.
7. Press-home confirmation.
8. Clamp release and release confirmation.
9. Return to IDLE / CYCLE COMPLETE.

Also verify:
- Bounded timeouts for every sensor-dependent transition.
- Missing, stuck, contradictory, or delayed sensors enter a latched fault state.
- Emergency stop removes motion commands and applies the explicitly documented simulated actuator states.
- E-stop reset requires manual re-arm; no automatic restart after reset or power restoration.
- STOP, RESET, invalid PLC scan, and loss of 24 V cannot leave stale output commands.

**Safety boundary**
The simulated E-stop behavior is a model validation aid, not a safety-rated control design. The clamp's safe state must be chosen from the reference machine's hazard assumptions; it must not be assumed that automatic clamp release is always safe. Nothing in this sprint certifies an actual industrial press.

**Exit evidence**
- PLC program and I/O map.
- State-transition trace.
- E-stop / fault response table.
- Watch / timing captures.

### Hour 4–5 — SPICE and PCB solenoid driver

**Tasks**
- Simulate the 24 V solenoid-driver deck in SPICE using the declared coil resistance/inductance, MOSFET, gate drive, and flyback path.
- Verify gate voltage, drain voltage, coil current rise, flyback behavior, and current decay with suitable transient sampling.
- Check open-coil, reversed-flyback-diode, missing-ground, and control-pulse fault cases.
- Verify that the system-level electrical solver's driver abstraction produces consistent expected coil / valve states; document differences from transistor-level SPICE.
- Open the corresponding driver PCB design, verify symbol-to-footprint and pad-to-net mapping, run the implemented DRC, and generate the supported export bundle only when the gates pass.
- Record all unsupported device models, PCB checks not implemented, and assumptions.

**Exit evidence**
- SPICE deck and trace export.
- Electrical solver result summary.
- PCB DRC report and export manifest.
- Matching net names, designators, coil parameters, and supply assumptions across the artifacts.

### Hour 5–6 — Full-cycle regression and fault injection

**Normal cycle**
`Clamp → Press → Dwell → Retract → Release`

**Required fault cases**
- Clamp feedback never arrives.
- Hydraulic pressure not ready / pressure loss during motion.
- Pneumatic supply loss / clamp feedback failure.
- Press end-position sensor stuck or contradictory.
- Solenoid coil open circuit.
- Driver supply / common return loss.
- Emergency stop during clamp, press-down, dwell, retract, and release.
- PLC STOP / RESET / invalid program / 24 V power loss.

**Assertions**
- The press-down permissive is never true before clamp confirmation.
- Faults and timeouts are observable and reproducible.
- Outputs transition to the documented simulated safe states.
- The sequence cannot auto-resume after E-stop or a latched fault.
- No solver, PLC, or electrical state leaks between repeated runs.
- The same test produces stable results across repeated executions.

**Exit evidence**
- Automated E2E / integration test report.
- Fault matrix with expected and observed results.
- Known limitations list.

### Hour 6–7 — Preview deployment

**Tasks**
- Build the production web bundle from the exact candidate commit.
- Deploy a preview from that commit using the approved hosting workflow.
- Smoke-test workspace navigation, reference project load/save, PLC program operation, SPICE transient run, PCB DRC/export gating, telemetry, and browser console/network errors.
- Verify that the preview uses no developer-only secrets or local files.
- If native Linux packaging is included in the candidate, install and smoke-test the AppImage and `.deb` separately; do not infer native readiness from a web preview.

**Exit evidence**
- Preview URL.
- Exact deployed commit SHA.
- Build and smoke-test logs.
- Tested browser / OS details.

### Hour 7–8 — Release decision

**Go criteria**
- Node 22 and Node 24 typecheck, full tests, and production build are green on the exact candidate.
- Required subsystem PR checks and end-to-end fault tests pass.
- No open release-blocking defect, unexplained simulation instability, or silent parser/model fallback.
- SPICE and PCB exports carry truthful model-fidelity / DRC limitations.
- Preview smoke test passes.
- Release notes identify the exact commit, test evidence, supported platforms, and known limitations.

**No-go criteria**
- Any P0/P1 defect remains.
- The reference cycle can enter press-down without clamp confirmation.
- E-stop, STOP, RESET, or power loss can leave an unintended motion command active.
- SPICE parser errors can still result in misleading successful waveforms.
- PCB fabrication export can pass with an unresolved mandatory DRC or connectivity failure.
- Cross-domain traces are not reproducible or model limitations are undisclosed.
- Required CI or preview evidence is missing.

**Decision outcomes**
- `GO — preview / release candidate`: evidence is complete for the stated scope.
- `CONDITIONAL GO — preview only`: safe for limited review; blockers and exclusions remain explicit.
- `NO-GO`: return named defects to their owning branches; do not bypass checks to meet the schedule.

A GO decision here means the **software release candidate** passed its declared validation scope. It does not mean the simulated machine is certified, safety-rated, or approved for real-world operation.

## Workstream ownership

| System | Owning branch / PR |
|---|---|
| PLC runtime stability | PR #4 → PR #5 → PR #6 |
| PLC physical I/O, force, timing | `feat/plc-controller-io-mapping`, `feat/plc-physical-force-overrides`, `feat/plc-physical-scan-telemetry` |
| PLC sequence and E-stop simulation | `feat/electrohydraulic-control-integration` |
| Hydraulic press + pneumatic clamp plant | `feat/reference-press-clamp-machine` |
| Mechanical behavior | Reference-machine branch, using existing `mechanicalSolver.ts` and tests |
| Electrical driver abstraction | `feat/electrical-solenoid-driver-model` |
| SPICE parser baseline | PR #7 |
| SPICE solenoid-driver transient verification | `feat/spice-solenoid-driver-validation` |
| PCB connectivity / DRC hardening | PR #3 |
| Solenoid driver PCB | `feat/pcb-solenoid-driver-board` |
| MCU alternative path | `feat/mcu-control-path-validation` (secondary / optional) |
| Final integration and release gate | `feat/phase-7-system-integration` |

## Sprint reporting template

Record:

- Candidate branch and exact commit SHA.
- CI workflow URLs and Node versions.
- Reference circuit / preset revision.
- PLC sequence and fault-matrix result.
- SPICE deck, trace exports, and diagnostics.
- PCB DRC report and export manifest.
- Preview URL and smoke-test environment.
- Open defects, model limitations, and final GO / CONDITIONAL GO / NO-GO decision.
