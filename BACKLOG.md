# BACKLOG.md — Phased Engineering Roadmap (Phases 1–5)

Tracked directly against the Technical Repository Audit recommendations in `MISSION.md`.

---

## Phase 1 — Reliability & Core Bug Fixes (Complete)
- [x] Fix simulation speed timing bug (`4x` clamped to `2.5x` by `Math.max(8, 20 / simSpeed)`) via deterministic `requestAnimationFrame` accumulator (`src/hooks/useSimulation.ts`)
- [x] Fix Undo/Redo gaps so `handleUpdateField` and `handleUpdateProperty` edits are fully undoable (`src/hooks/useHistory.ts`)
- [x] Remove all side effects from React `setState` updaters (`handleUpdateProperty`, `handleToggleActuation`, move/resize/rotate)
- [x] Implement strict JSON circuit import schema validation (`src/core/validation/circuitSchema.ts`)
- [x] Remove silent `ports[0]` fallback from `findPortOnComponent()` in `src/symbols/catalog.ts`
- [x] Support strict local host hardening (`VITE_HOST` / `VITE_ALLOWED_HOSTS`) in `vite.config.ts` while preserving preview sandbox defaults
- [x] Remove incompatible legacy Python/PySide6 installer scripts (`install.sh`, `run.sh`, `bin/fl_sim*`, `main.py`)

---

## Phase 2 — Modular Physically Grounded Simulation Engine (Complete)
- [x] Extract pure hydraulic/pneumatic topology builder and nodal pressure-flow propagation into `src/engine/solver/networkSolver.ts`
- [x] Refactor `src/engine/fluidSolver.ts` as coupled fluid-mechanical coordinator using `networkSolver.ts`
- [x] Implement proportional relief valve cracking, pressure override band, real bypass flow returning to tank, and pressure recovery on unloading
- [x] Implement configurable `4/3` & `5/3` directional valve center types (`closed`, `open`, `tandem`, `float`)
- [x] Implement dynamic reservoir fluid volume and fill-level balance (`tankVolumeL`, `level`)
- [x] Extract pure mechanical dynamics into `src/engine/mechanicalSolver.ts` with Newton's Second Law ($a = (F_A - F_B - F_{\text{spring}} - F_{\text{load}} - F_{\text{friction}}) / m$) removing the artificial `mass * 35` scaling factor
- [x] Implement displacement-governed hydraulic/air motor speed ($n = Q \cdot 1000 \cdot \eta_v / D$) and torque ($T = \Delta P \cdot D / (20\pi) \cdot \eta_m$)
- [x] Extract closed-loop electrical & digital solver into `src/engine/electricalSolver.ts` enforcing return continuity to `-` / `0V GND`, Ohm's law ($I = V / R$), series voltage division, short-circuit detection, and fuse trips
- [x] Add electro-hydraulic solenoid coupling (energized `solenoid` tag `Y1`/`Y2` automatically shifts directional valve tagged `solenoid_a`/`solenoid_b`)
- [x] Add relay NO/NC contact symbols (`relay_contact_no`, `relay_contact_nc`) dynamically controlled by relay coils (`K1`) with seal-in latching support
- [x] Add adiabatic nitrogen accumulator gas law ($P V^{1.4} = \text{const}$), live oil/bladder rendering, and sub-atmospheric cavitation/starvation warnings

---

## Phase 3 — Frontend Architecture Refactor & UX Polish (Core Complete)
- [x] Extract `useHistory.ts`, `useSimulation.ts`, and `useViewport.ts` custom hooks out of `src/App.tsx`
- [x] Expose external load force, seal friction, `4/3`/`5/3` center type, load resistance, fuse rating, and live velocity/force/bypass/current/fault telemetry in `PropertiesPanel.tsx`
- [x] Integrate Recharts real-time dual-axis Pressure (bar) & Flow Rate (L/min) telemetry oscilloscope (`TelemetryGraph.tsx`)
- [ ] Add CSV telemetry export from `TelemetryGraph.tsx`
- [ ] Add multi-component marquee selection & batch drag/delete on `CircuitCanvas.tsx`
- [ ] Clean up obsolete legacy repository artifacts (`releases/`, old Python `doc/` text files)

---

## Phase 4 — Automated Verification & Testing (Core Complete)
- [x] Install Vitest and configure `npm test` script
- [x] Add `src/__tests__/networkSolver.test.ts` (manifold merging, drain pinning, accumulator capacitance, analytical pressure ramp, orifice symmetry)
- [x] Add `src/__tests__/fluidSolver.test.ts` (relief cracking/recovery, check & pilot-check blocking, `4/3` closed/tandem/open centers, pressure reducer, throttle)
- [x] Add `src/__tests__/mechanicalSolver.test.ts` (Newton's 2nd law check, full 9-step hydraulic load/relief benchmark, motor RPM/torque formulas)
- [x] Add `src/__tests__/electricalSolver.test.ts` (open-circuit lamp rejection, Ohm's law current, series voltage division, short-circuit & fuse trips, all digital logic truth tables)
- [x] Add `src/__tests__/schemaAndHistory.test.ts` (strict schema validation, strict port lookup, exact `0.5x`–`4x` accumulator speed, property/coordinate undo/redo, validator diagnostics)
- [ ] Add GitHub Actions CI workflow running `npm test`, `npm run lint`, and `npm run build` on pull requests
- [ ] Add Playwright end-to-end UI smoke tests for canvas wiring, valve actuation, and file import/export

---

## Phase 5 — Native Linux Distribution & 3D Digital Twin (Planned)
- [ ] Package FluidSim Studio as a lightweight native Linux desktop app via Tauri (AppImage + `.deb` builds)
- [ ] Implement synchronized `2D | Split | 3D` Digital Twin viewport powered by Three.js / React Three Fiber driven by `SimulationSnapshot`
- [ ] Build parametric 3D procedural component models (cylinders with live piston extension, directional valves, manifolds, gauges, hoses with pressure color gradients)
- [ ] Support external CAD assembly mesh import (`GLB / GLTF` native + optional headless FreeCAD `STEP → GLB` conversion pipeline)
