# MechaSim PLC Follow-up Roadmap

**Status date:** 2026-12-10  
**Parent implementation:** [PR #6 — shared PLC runtime and workspace binding](https://github.com/BayazidHabibSiddikee/MechaSim/pull/6)  
**Parent branch:** `feat/shared-plc-runtime`  
**Parent branch HEAD when these follow-up branches were created:** `3227b70b50335a8f7114d89f72fced1d63b3a16b`

This file is the active work tracker for the PLC integration follow-ups below. It supplements the general engineering phases in the root `BACKLOG.md`.

## Current foundation

The following behavior is already present in PR #6:

- The PLC workspace has a default virtual PLC and can bind to a selected `plc_8i8o` or `plc_16i16o` schematic component.
- The selected physical PLC's saved `program` is compiled into the ladder editor's canonical program model. Ladder edits and template loads are written back to that component.
- Physical PLC I/O, markers, timers, counters, scan count, and errors are adapted into the workspace view.
- The circuit solver is the execution owner for a physical PLC. The standalone scan loop is disabled while a physical target is selected.
- The standalone virtual PLC remains independent and can be selected without losing its program.
- The physical PLC already has wired 24V/0V power behavior and cold power-loss reset in the circuit solver.
- STOP/RESET/output propagation safeguards and shared-runtime behavior are covered by PR #6 tests.

The full Node 22 and Node 24 CI run passed on commit `10cd378b5c3000ebaad000da108b9a314b8f1239` (Actions run [48540174660](https://github.com/BayazidHabibSiddikee/MechaSim/actions/runs/48540174660)). **That green result does not cover the later controller-I/O helper commits now at parent HEAD `3227b70`; rerun CI for the current parent HEAD before relying on those additions.**

## Remaining workstreams

### 1. Controller-scoped physical I/O mapping

**Branch:** `feat/plc-controller-io-mapping`  
**PR:** [#9 — controller-scoped I/O mapping and logical I/O routing](https://github.com/BayazidHabibSiddikee/MechaSim/pull/9)  
**Status:** Implementation complete for the branch scope; draft PR; Node 22 / Node 24 CI green.

Verified at commit `17626f2734f01629950dcebd4d8f74531b187c87`:
- Dashboard receives the selected physical PLC ID and displays the correct 8I/8O or 16I/16O capacity. The virtual PLC remains 16I/16O.
- Manual assignment, Clear, and Auto Map write per-controller `plc_io_bindings` without overwriting other PLC maps or legacy/global properties.
- Logical field-device inputs are sampled only into unwired physical PLC input terminals. Wired terminals retain their real voltage, including 0 V.
- Logical outputs are applied only to unwired physical PLC outputs. Wired terminals retain electrical authority.
- Direct logical valve control is not mixed with a wired physical coil path.
- Multiple physical PLCs claiming the same field actuator are blocked and surfaced in PLC diagnostics. The conflict diagnostic clears when the duplicate claim is removed.
- Logical output ownership is tracked; stale overlays are released when the binding disappears or its controller is removed.
- Regression tests cover independent mappings, capacity limits, logical DI/DO, valve output, wired input precedence, conflict recovery, mapping removal, JSON round-trip/schema validation, and malformed metadata.

**Validation:** [GitHub Actions run 48552719258](https://github.com/BayazidHabibSiddikee/MechaSim/actions/runs/48552719258) passed on Node 22 and Node 24: typecheck, 579/579 Vitest tests, and production build.

**Still belongs in the Phase 6 integration gate:**
- Full UI-level save/load, copy/paste, deletion, and controller-switch tests.
- A combined schematic test with wired and logical/unwired DI/DO channels in the same machine.
- Multi-PLC STOP, RESET, invalid-program, 24 V power-loss/restoration, and target-removal matrix.

### 2. Physical PLC force overrides and diagnostics

**Branch:** `feat/plc-physical-force-overrides`  
**Status:** Not implemented for physical PLCs

The virtual PLC already supports force modes in `PLCEngine`. The physical PLC compatibility adapter currently creates a fresh runtime for each solver scan and does not accept or persist an external force table.

Still required:

- Add a per-physical-controller force state, not a shared global force map.
- Pass the active force table into the physical PLC scan adapter on each committed scan.
- Support the same validated address classes as the runtime: physical inputs `I`, physical outputs `Q`, markers `M`, and timer/counter done contacts `Tn.Q` / `Cn.Q`, constrained by the selected hardware.
- Make FORCE_1 / FORCE_0 override the correct stage of the scan; AUTO must restore normal program/electrical behavior.
- Ensure forces cannot keep outputs energized when the PLC loses 24V power or enters a fail-safe state. Define and test exactly when STOP, RESET, power loss, and controller switching clear forces.
- Show forced addresses in the I/O mapping and watch panels, add a visible simulation-only warning, and provide a clear-all-forces action.
- Add tests for force precedence, invalid addresses, upper-bank limits, power loss, reset, switching between PLCs, and force cleanup.

**Safety rule:** This is a simulation/debug feature only. A force override must never imply that real-world safety interlocks can be bypassed or that the simulated override is suitable for physical equipment commissioning.

### 3. Physical PLC scan timing and history

**Branch:** `feat/plc-physical-scan-telemetry`  
**Status:** Not implemented for physical PLCs

The physical PLC workspace currently receives live scan counts and state, but its adapted `lastScanMs` is zero and it does not produce the same per-scan timing history as the virtual controller.

Still required:

- Record physical PLC scan samples only on the solver's committed scan pass; intermediate electrical solver passes must not duplicate samples.
- Keep a bounded per-controller ring buffer (proposed maximum: 256 samples) so long simulations do not grow memory without limit.
- Distinguish the simulation scan interval / `dt` from measured execution duration. Do not label the solver timestep as CPU execution time.
- Record scan index, simulation time, scan interval, measured execution time if available, output image, and scan error/diagnostic status.
- Display the history in the Timing Diagram and report views, including the selected controller identity.
- Clear or segment history predictably on reset, power loss, and controller switching.
- Add regression tests for committed vs intermediate passes, bounded history, reset, multi-PLC isolation, and error samples.

### 4. PLC integration validation

**Branch:** `feat/phase-6-plc-integration-validation`  
**Status:** Blocked until the three implementation workstreams are integrated.

The validation branch owns multi-PLC end-to-end tests and the final Phase 6 acceptance gate. It must verify independent programs, mappings, force tables, timing histories, hardware address limits, wired-terminal precedence, and safe STOP/RESET/24V-loss behavior. See `docs/plc/INTEGRATION-VALIDATION.md` on that branch.

### 5. Cross-workstream integration and PLC release gate

After the three branches are integrated:

- Run the complete Node 22 and Node 24 CI matrix on the resulting head.
- Run the full PLC and electrical solver regression suites, not only focused tests.
- Verify schematic-first programming, PLC-workspace-first deployment, default virtual PLC use, and multiple independent physical PLCs.
- Verify power loss, STOP, RESET, and controller switching never leave a stale force or energized output.
- Update the engineering manual and PLC UI help to describe the final behavior and known limits.
- Keep PRs draft until the acceptance criteria and CI checks pass. Do not merge PR #6 or its follow-ups without explicit approval.

## Current known limitations

- Physical PLC force overrides are not yet implemented.
- Physical PLC per-scan timing history is not yet implemented.
- Controller-scoped I/O binding helpers exist on the parent branch, but the dashboard and solver integration are not yet complete.
- Physical PLC force status is therefore intentionally not exposed as working functionality in the workspace.

## Work tracking

Use [PLC branch plan](PLC-BRANCH-PLAN.md) for Phase 6 ownership, dependencies, and merge order, and [general workstream plan](WORKSTREAM-BRANCH-PLAN.md) for Phases 5–7. Update this roadmap whenever a workstream changes status; do not mark a task complete based only on code being committed—require tests and CI evidence.
