# BACKLOG.md — Phased Engineering Roadmap (Phases 1–7)

Tracked directly against the Technical Repository Audits and stabilization roadmap in `MISSION.md`.

---

## Phase 1 — Reliability & Core Bug Fixes (Complete)
- [x] Fix simulation speed timing bug (`4x` clamped to `2.5x`) and preserve elapsed time under heavy 3D GPU load via deterministic `requestAnimationFrame` accumulator (`src/hooks/useSimulationLifecycle.ts`)
- [x] Fix Undo/Redo gaps so `handleUpdateField`, `handleUpdateProperty`, and batch moves/deletes are fully undoable (`src/hooks/useHistoryManager.ts`)
- [x] Remove all side effects from React `setState` updaters
- [x] Implement strict JSON circuit import schema validation (`src/core/validation/circuitSchema.ts`)
- [x] Remove silent `ports[0]` fallback from `findPortOnComponent()` in `src/symbols/catalog.ts`
- [x] Support strict local host hardening (`VITE_HOST` / `VITE_ALLOWED_HOSTS`) in `vite.config.ts` while preserving preview sandbox defaults
- [x] Replace obsolete legacy Python/PySide6 installer scripts with modern Node.js/Vite Linux `install.sh` and `run.sh`

---

## Phase 2 — Modular Calibrated Simulation Engine (Complete)
- [x] Extract pure hydraulic/pneumatic topology builder into `src/engine/solver/networkSolver.ts` and coupled pressure-flow conservation solver into `src/engine/solver/hydraulicSolver.ts`
- [x] Add calibrated fluid properties (`src/engine/solver/fluidProperties.ts`): ISO VG 46 hydraulic oil & compressed air constants, pipe-volume bulk-modulus compliance, Hagen-Poiseuille / Blasius Darcy-Weisbach pipe pressure drop, CETOP/ISO 4411 valve $K_v$, and pump volumetric efficiency
- [x] Eliminate phantom universal leakage (strictly zero leak unless explicit `internal_leakage` is configured)
- [x] Implement dynamic pressure-dependent relief valve poppet dynamics, override slope, reseat hysteresis, return-line backpressure sensitivity, and conserved tank return flow
- [x] Implement configurable `4/3` & `5/3` directional valve center types (`closed`, `open`, `tandem`, `float`)
- [x] Implement dynamic reservoir fluid volume and fill-level balance (`tankVolumeL`, `level`)
- [x] Extract pure mechanical dynamics into `src/engine/mechanicalSolver.ts` with Newton's Second Law ($a = (F_A - F_B - F_{\text{spring}} - F_{\text{load}} - F_{\text{friction}}) / m$)
- [x] Implement displacement-governed hydraulic/air motor speed ($n = Q \cdot 1000 \cdot \eta_v / D$) and torque ($T = \Delta P \cdot D / (20\pi) \cdot \eta_m$)
- [x] Extract closed-loop electrical & digital solver (`src/engine/electricalSolver.ts`) with exact per-network KCL supply current isolation and per-wire branch current accounting
- [x] Add electro-hydraulic solenoid coupling (`Y1`/`Y2`), relay NO/NC latching (`K1`), adiabatic nitrogen accumulators ($P V^{1.4} = \text{const}$), and cavitation detection

---

## Phase 3 — Frontend Architecture Refactor & UX Polish (Complete)
- [x] Refactor `src/App.tsx` using dedicated `useHistoryManager.ts`, `useSimulationLifecycle.ts`, `useCircuitValidation.ts`, and `useViewport.ts` hooks
- [x] Expose cylinder bore, rod diameter, stroke, external load force, seal friction, `4/3`/`5/3` center type, load resistance, fuse rating, and live physics readouts in `PropertiesPanel.tsx`
- [x] Integrate Recharts real-time dual-axis Pressure (bar) & Flow Rate (L/min) telemetry oscilloscope (`TelemetryGraph.tsx`)
- [x] Add CSV telemetry export (`src/utils/telemetryCsv.ts` + `TelemetryGraph.tsx`)
- [x] Add multi-component marquee selection & atomic batch drag/delete on `CircuitCanvas.tsx`
- [x] Add procedural Web Audio working sounds & generative ambient music responding to active component connections (`src/utils/sound.ts`)
- [x] Clean up obsolete legacy repository artifacts (`releases/`, `CHANGES.txt`, old Python `doc/component_catalog.txt`)

---

## Phase 4 — Automated Verification & Testing (Complete)
- [x] Configure Vitest (`npm test`) with unit test suites covering `networkSolver`, `hydraulicSolver`, `fluidSolver`, `mechanicalSolver`, `electricalSolver`, `phase2Coupling`, `schemaAndHistory`, and `auditFixesAnd3D`
- [x] Add GitHub Actions CI workflow (`.github/workflows/ci.yml`) running `npm run lint`, `npm test`, and `npm run build` on push and pull requests
- [x] Add Playwright E2E smoke test suite (`playwright.config.ts`, `e2e/smoke.spec.ts`) covering 2D schematic, simulation playback, Split/3D Digital Twin WebGL view switching, Collision Guard, and presets

---

## Phase 5 — Native Linux Distribution & CAD-Integrated 3D Digital Twin (In Progress)

The synchronized `2D | Split | 3D` viewport, procedural component models, port anchors, hose routing, and spatial collision diagnostics are already implemented. The remaining Phase 5 work is split so separate contributors can work in parallel:

- [x] Synchronized 2D / Split / 3D Digital Twin viewport driven by `SimulationSnapshot` (`src/components/DigitalTwinView.tsx`).
- [x] Parametric procedural component models and 3D port-anchor / hose routing.
- [x] Real-time 3D collision detection and invalid hose-route diagnostics.
- [ ] **Native Linux Tauri packaging** — `feat/phase-5-tauri-linux-packaging`: build and smoke-test AppImage and `.deb` artifacts without breaking the web workflow.
- [ ] **Independent 3D physical placement** — `feat/phase-5-digital-twin-placement`: persistent 3D transforms and gizmos independent of 2D schematic coordinates and wiring.
- [ ] **CAD assembly mesh import/export** — `feat/phase-5-cad-assembly-import-export`: GLB/GLTF import, STL/GLTF export, and an optional isolated STEP-to-GLB adapter.

The CAD branch must coordinate its world-coordinate and transform contract with the independent 3D placement branch. See [docs/WORKSTREAM-BRANCH-PLAN.md](docs/WORKSTREAM-BRANCH-PLAN.md) and the task specifications under `docs/phase-5/` on each branch.

---

## Phase 6 — Unified PLC Workspace & Physical Controller Integration (In Progress)

The shared PLC runtime and virtual/schematic controller binding are tracked in [PR #6](https://github.com/BayazidHabibSiddikee/MechaSim/pull/6), stacked on PR #5 and PR #4. Physical controller follow-ups are split into independently reviewable branches:

- [ ] **Controller-scoped I/O mapping** — `feat/plc-controller-io-mapping`: finish per-PLC mappings, 8I/8O vs 16I/16O limits, mapped-device solver behavior, conflict diagnostics, and save/load coverage.
- [ ] **Physical PLC force overrides** — `feat/plc-physical-force-overrides`: per-controller I/Q/M/T.Q/C.Q force state, UI diagnostics, address validation, and safe fail-safe cleanup.
- [ ] **Physical PLC scan telemetry** — `feat/plc-physical-scan-telemetry`: bounded committed-pass scan history and Timing Diagram/report integration.
- [ ] **PLC integration validation** — `feat/phase-6-plc-integration-validation`: multi-PLC end-to-end regression, wired-terminal precedence, STOP/RESET/24V-loss checks, and full Node 22/24 CI.

The first three branches depend on the PR #6 shared-runtime baseline. The validation branch must be updated to the combined head after those three workstreams have been integrated. The controller-I/O helper layer already exists on the PR #6 parent branch but still needs full dashboard/solver integration and fresh CI; do not treat helper commits as a completed feature.

See [docs/PLC-ROADMAP.md](docs/PLC-ROADMAP.md) and [docs/PLC-BRANCH-PLAN.md](docs/PLC-BRANCH-PLAN.md) for the detailed PLC acceptance criteria.

---

## Phase 7 — Cross-Domain System Integration & Release Validation (Planned)

**Branch:** `feat/phase-7-system-integration`

Phase 7 is the final integration and evidence gate, not a catch-all feature branch. It starts after the approved Phase 5 and Phase 6 work has landed on the integration baseline.

- [ ] Build a deterministic electro-hydraulic reference project spanning electrical control, PLC sequencing, hydraulic actuation, mechanical response, and the 3D Digital Twin.
- [ ] Add end-to-end regression tests with documented expected state transitions and tolerances.
- [ ] Verify power loss, STOP, RESET, and fail-safe behavior across solver boundaries.
- [ ] Verify 2D topology is unchanged by 3D placement and imported CAD meshes.
- [ ] Verify save/load and native Linux packaging preserve the reference project.
- [ ] Record performance baselines, supported platform/architecture details, known limitations, and model-fidelity caveats.
- [ ] Produce release evidence: exact commit SHA, Node 22/24 CI links, E2E results, tested OS/architecture, artifact checksums, and release notes.

Phase 7 must not be marked complete while Phase 5 or Phase 6 dependencies are missing. Do not use it to add unrelated features or claim safety certification / real-machine suitability.

---

## Merge and contributor rules

- Phases 1–4 are complete; no new feature branches are needed for them unless a reproducible regression is found.
- Each contributor should work on one assigned branch and keep changes within that branch's task specification.
- Open PRs against the base specified in `docs/WORKSTREAM-BRANCH-PLAN.md`; do not target `main` directly.
- Keep PRs draft until focused tests, full Node 22/24 CI, and production build pass.
- Integrate dependent branches in the documented order. Rebase or retarget sibling branches only after the shared parent has advanced.
- A committed task document or helper function is not completion evidence. Require implementation, regression tests, and CI on the exact final branch head.
- No branch or PR is merged automatically. Final merge approval remains with the repository maintainer.
