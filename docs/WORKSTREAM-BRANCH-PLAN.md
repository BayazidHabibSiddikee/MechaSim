# MechaSim Phase 5–7 Workstream and Branch Plan

**Status date:** 2026-12-10  
**Repository:** `BayazidHabibSiddikee/MechaSim`  
**Purpose:** Split unfinished work into small contributor-owned branches that can be reviewed and integrated in order.

## Phase status

| Phase | Focus | Status |
|---|---|---|
| 1 | Reliability and core bug fixes | Complete |
| 2 | Calibrated multi-domain simulation engine | Complete |
| 3 | Frontend architecture and UX | Complete |
| 4 | Automated verification foundation | Complete |
| 5 | Native Linux distribution and CAD-integrated 3D Digital Twin | In progress |
| 6 | Unified PLC workspace and physical controller integration | In progress |
| 7 | Cross-domain system integration and release validation | Planned; blocked on Phases 5 and 6 |

Do not create placeholder branches for Phases 1–4 unless new regressions are discovered. They are already marked complete in `BACKLOG.md`.

## Phase 5 — Native Linux distribution and 3D Digital Twin

The existing 2D/Split/3D viewport, procedural component models, 3D port anchors, hose routing, and collision checks are already present. The unfinished tasks are split across these branches:

| Branch | Work | Initial base | PR target / dependency |
|---|---|---|---|
| `feat/phase-5-tauri-linux-packaging` | Tauri Linux desktop app; AppImage and `.deb` packaging | `feat/merge-fluidsim-linux-new` | Target `feat/merge-fluidsim-linux-new` |
| `feat/phase-5-digital-twin-placement` | Independent persistent 3D transforms and gizmos, separate from 2D schematic layout | `feat/merge-fluidsim-linux-new` | Target `feat/merge-fluidsim-linux-new` |
| `feat/phase-5-cad-assembly-import-export` | GLB/GLTF import, STL/GLTF export, optional isolated STEP→GLB | `feat/merge-fluidsim-linux-new` | Coordinate transform schema with placement; preferably stack PR on placement branch |

Task specifications are stored in `docs/phase-5/` on the corresponding feature branches. CAD import/export must not infer electrical, PLC, hydraulic, or mechanical connectivity from imported mesh geometry.

## Phase 6 — Unified PLC workspace and physical controller integration

Parent implementation: [PR #6](https://github.com/BayazidHabibSiddikee/MechaSim/pull/6), branch `feat/shared-plc-runtime`, currently stacked on PR #5 and PR #4.

| Branch | Work | Initial base | PR target / dependency |
|---|---|---|---|
| `feat/plc-controller-io-mapping` | Per-controller I/O bindings, channel capacity, logical I/O routing, wired-terminal precedence, conflict diagnostics | `feat/shared-plc-runtime` at `3227b70b50335a8f7114d89f72fced1d63b3a16b` | [Draft PR #9](https://github.com/BayazidHabibSiddikee/MechaSim/pull/9); Node 22/24 CI green on `17626f2`; final machine-level fault matrix remains in the integration branch |
| `feat/plc-physical-force-overrides` | Per-PLC force state and fail-safe cleanup | Same PR #6 parent | Target `feat/shared-plc-runtime`; validate with mapping |
| `feat/plc-physical-scan-telemetry` | Bounded per-controller scan history and UI | Same PR #6 parent | Target `feat/shared-plc-runtime`; use stable controller lifecycle |
| `feat/phase-6-plc-integration-validation` | Multi-PLC integration tests and final Phase 6 gate | `feat/shared-plc-runtime` | Update after the three feature branches are integrated |

Implementation order:
1. Complete controller-scoped I/O mapping first; its controller identity and capacity contract are shared by the other features.
2. Implement force overrides with per-controller state and fail-safe precedence.
3. Implement physical scan telemetry. It may be developed in parallel, but its final UI must use the stable controller identity and lifecycle.
4. Integrate all three, then run the full Phase 6 acceptance matrix on the validation branch.

The parent branch already contains partial controller-I/O helper groundwork. The dashboard, solver semantics, duplicate/conflict diagnostics, and end-to-end tests remain unfinished. The last recorded green Node 22/24 CI run was on commit `10cd378b5c3000ebaad000da108b9a314b8f1239`, not the later parent HEAD `3227b70b`; rerun CI on the actual combined head.

## Phase 7 — Cross-domain system integration and release validation

| Branch | Work | Initial base | Dependency |
|---|---|---|---|
| `feat/phase-7-system-integration` | Electro-hydraulic reference project, end-to-end tests, performance baseline, packaging and release evidence | `feat/merge-fluidsim-linux-new` | Planning branch only until Phases 5 and 6 are integrated |

Phase 7 is deliberately a final acceptance gate rather than a new feature bucket. It validates one small reference project across electrical control, PLC sequencing, hydraulics, mechanical motion, and the 3D Digital Twin. It must also verify packaged-app behavior, save/load, model-fidelity caveats, and known limitations. Do not start the final acceptance run against a branch that lacks the approved Phase 5/6 results.

## PR and merge order

1. Keep the existing base integration branch `feat/merge-fluidsim-linux-new` as the target for Phase 5 feature PRs. Coordinate with existing PR #2, PR #3, PR #4 and PR #7 before combining changes.
2. Keep the PLC stack ordered: PR #4 → PR #5 → PR #6. Do not flatten or bypass this dependency chain.
3. While PR #6 remains open, the three PLC workstream PRs target `feat/shared-plc-runtime`. Integrate one at a time, then update/rebase sibling branches and the Phase 6 validation branch.
4. After the Phase 5 and Phase 6 feature results have reached the agreed integration baseline, retarget/rebase `feat/phase-7-system-integration` and run final cross-domain acceptance.
5. Keep the documentation branch `docs/plc-follow-up-roadmap` separate from application code. It owns the active roadmap and contributor branch matrix.
6. PR #8 (mission charter) is a separate documentation change against `main`; review it independently.
7. Do not merge any branch directly to `main` from these task branches. Keep PRs draft until all focused and full CI checks pass. No merge is performed by this plan.

## Contributor rules

- Work on the assigned branch only. Read its `docs/...` task file before editing code.
- Keep one feature/workstream per PR. Avoid opportunistic refactors.
- Add regression tests for success, invalid input, boundary cases, failure paths, and relevant multi-controller/multi-component behavior.
- Do not claim a task is complete because a helper or UI control exists; verify the complete user-visible and solver path.
- Report exact changed files, test commands/results, CI run URLs, known limitations, and any schema or migration changes.
- Coordinate shared contracts early: Phase 5 CAD/placement coordinate system; Phase 6 controller identity/I/O capacity/force lifecycle.
- Never merge automatically. The repository maintainer performs final review and merge decisions.

## Branch-specific task specifications

- Phase 5: see `docs/phase-5/*.md` on each Phase 5 branch.
- Phase 6: see `docs/plc/CONTROLLER-IO-MAPPING.md`, `docs/plc/PHYSICAL-FORCE-OVERRIDES.md`, `docs/plc/SCAN-TELEMETRY.md`, and `docs/plc/INTEGRATION-VALIDATION.md` on their corresponding branches.
- Phase 7: see `docs/phase-7/SYSTEM-INTEGRATION-AND-RELEASE-GATE.md` on `feat/phase-7-system-integration`.
