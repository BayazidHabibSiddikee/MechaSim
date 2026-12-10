# Phase 6D — PLC Cross-Workstream Integration Validation

**Branch:** `feat/phase-6-plc-integration-validation`  
**Initial base:** `feat/shared-plc-runtime` at `3227b70b50335a8f7114d89f72fced1d63b3a16b`  
**Parent:** [PR #6](https://github.com/BayazidHabibSiddikee/MechaSim/pull/6)  
**Status:** Blocked on the three Phase 6 implementation workstreams; this branch currently contains the validation specification only.

## Goal

Validate the integrated physical PLC implementation after controller-scoped mapping, physical force overrides, and physical scan telemetry are ready. This branch is the Phase 6 integration gate, not a place to reimplement those features.

## Dependencies

- `feat/plc-controller-io-mapping`
- `feat/plc-physical-force-overrides`
- `feat/plc-physical-scan-telemetry`

The three implementation branches were created from the same PR #6 parent revision. Integrate them one at a time and update this branch to the resulting parent before running final validation.

## Required scenarios

1. Two physical PLCs operate in one schematic with independent programs, I/O bindings, forces, scan counts, and timing histories.
2. 8I/8O hardware rejects upper-bank addresses; 16I/16O hardware accepts only its supported range.
3. A wired PLC terminal remains electrically authoritative; logical/unwired mappings have explicit precedence and never double-drive a channel.
4. Duplicate/conflicting I/O claims are visible and do not route an output to an unintended actuator.
5. FORCE_1 / FORCE_0 / AUTO affect only the selected controller and supported address.
6. 24V power loss, STOP, RESET, invalid programs, and fail-safe scan rejection produce safe outputs and the documented force-clear behavior.
7. Intermediate electrical solver passes do not commit duplicate PLC scans, timers, force effects, or telemetry samples.
8. Switching PLC targets does not leak mappings, forces, program state, or history between controllers.
9. Save/load, copy/paste, rename, and delete preserve or clean up controller-scoped data deterministically.

## Required verification

- Focused tests for each workstream.
- Full PLC, electrical solver, and cross-component regression suites.
- TypeScript check, lint policy used by the repository, complete Vitest suite, and production build.
- Node 22 and Node 24 CI on the exact final commit.
- Manual smoke test for schematic-first programming and PLC-workspace-first deployment.
- Confirm the physical PLC remains solver-owned; the standalone scan loop must not execute concurrently.

## Acceptance criteria

- Every required scenario above has automated coverage where practical.
- Any manual-only check is recorded with exact steps and expected result.
- No stale energized output, force state, duplicate scan, or cross-controller state leakage remains.
- Full CI is green on the exact branch head.
- `docs/PLC-ROADMAP.md` and the relevant user documentation are updated.

## Non-goals

- Adding new PLC instruction semantics.
- Replacing the shared `PLCEngine`.
- Merging PR #6 or any Phase 6 branch automatically.

## Contributor handoff

Do not mark this branch complete while any dependency is unmerged or untested. After the three feature branches pass review, update this branch to the integrated head, run the full gate, and open a final Phase 6 validation PR against `feat/shared-plc-runtime` (or its successor integration branch). Keep it separate from `main` until the complete parent stack is approved.
