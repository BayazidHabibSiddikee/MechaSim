# BACKLOG.md — Phased Engineering Roadmap (Phases 1–5)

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
- [x] Implement synchronized `2D | Split | 3D` Digital Twin workspace powered by Three.js driven live by `SimulationSnapshot` (`src/components/DigitalTwinView.tsx`)
- [x] Build parametric 3D procedural component models (cylinders scaled by `bore`, `rod_diameter`, `stroke`; valves, pumps, motors, tanks, accumulators scaled by properties) with exact per-port 3D anchor maps & rotated port-to-port hose routing (`src/components/digitalTwin/componentBuilders.ts`)
- [x] Implement real-time 3D spatial collision detection & invalid hose routing diagnostics (`src/components/digitalTwin/collisionDetection.ts`)
- [ ] Package FluidSim Studio as a native Linux desktop app via Tauri (AppImage + `.deb` builds)
- [ ] Support independent 3D physical component placement (3D transform gizmos decoupled from 2D schematic layout)
- [ ] Support external CAD assembly mesh import (`GLB / GLTF` native + STL/GLTF export + optional headless FreeCAD `STEP → GLB` pipeline)


---

## Phase 6 — Unified PLC Workspace & Physical Controller Integration (In Progress)

The main shared PLC runtime and selectable virtual/schematic controller binding are tracked in [PR #6](https://github.com/BayazidHabibSiddikee/MechaSim/pull/6). The remaining physical-controller work is split into independent branches:

- [ ] **Controller-scoped I/O mapping** — `feat/plc-controller-io-mapping`: finish per-PLC mappings, 8I/8O vs 16I/16O channel limits, mapped-device solver behavior, conflict diagnostics, and save/load coverage.
- [ ] **Physical PLC force overrides** — `feat/plc-physical-force-overrides`: implement per-controller I/Q/M/T.Q/C.Q force state, UI diagnostics, invalid-address checks, and safe clearing on fail-safe events.
- [ ] **Physical PLC scan telemetry** — `feat/plc-physical-scan-telemetry`: bounded per-scan timing history, committed-pass-only samples, and Timing Diagram/report integration.
- [ ] **Cross-workstream validation** — multi-PLC end-to-end tests, STOP/RESET/24V-loss safety checks, full Node 22/24 CI, and documentation updates.

See [docs/PLC-ROADMAP.md](docs/PLC-ROADMAP.md) for status and acceptance criteria, and [docs/PLC-BRANCH-PLAN.md](docs/PLC-BRANCH-PLAN.md) for branch dependencies and merge order. The helper layer committed after the last green PR #6 CI run still requires fresh validation.
