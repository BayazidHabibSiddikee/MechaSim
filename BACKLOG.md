# BACKLOG.md — Prioritized Task Tracker

## Now (Ready to Pick Up Next)
- [ ] Add electro-hydraulic coupling (energized `solenoid` tag `Y1` automatically actuates directional valve tagged `Y1`)
- [ ] Add multi-component selection & marquee drag on `CircuitCanvas`
- [ ] Add CSV telemetry export from `TelemetryGraph`
- [ ] Clean up legacy unused repository directories (`releases/`, old Python `doc/` notes)

## Next (Advanced Simulation & Tooling)
- [ ] Add accumulator nitrogen pre-charge gas law ($P V^\gamma = \text{const}$)
- [ ] Add variable-displacement pressure-compensated pump swashplate curve
- [ ] Add relay NO/NC contact pairs controlled by relay coils (`K1`)
- [ ] Add automated browser E2E smoke tests (Playwright)

## Later (Phase 5 — Packaging & 3D Digital Twin)
- [ ] Tauri native desktop wrapper with Linux AppImage and `.deb` CI build pipeline
- [ ] Unified 3D Digital Twin viewport (`2D | Split | 3D`) powered by Three.js / React Three Fiber
- [ ] Parametric 3D procedural actuators (cylinders, valves, manifolds, motors, hoses) bound to `SimulationSnapshot`
- [ ] External CAD assembly import (`GLB/GLTF` native + optional FreeCAD headless `STEP → GLB` converter)

## Done
- [x] Migrated legacy Python/PySide6 codebase to React 19 + TypeScript + Vite 6 + Tailwind CSS v4
- [x] Built 60+ ISO 1219 / IEC SVG symbol catalog and live animated canvas renderer
- [x] Implemented 4 ready-to-run starter presets (Hydraulic, Pneumatic, Relief/Motor, 24V Interlock Logic)
- [x] Integrated Recharts real-time Pressure (bar) & Flow Rate (L/min) telemetry oscilloscope
- [x] Deleted incompatible legacy Python launcher scripts (`main.py`, `install.sh`, `run.sh`, `bin/fl_sim*`)
- [x] Added `VITE_HOST` / `VITE_ALLOWED_HOSTS` environment overrides in `vite.config.ts`
- [x] Created structured documentation suite (`MISSION.md`, `AGENTS.md`, `PLAN.md`, `BACKLOG.md`, `SESSIONS.md`, `DESIGN.md`, `SCHEMA.md`, `SKILL.md`)
- [x] Fixed simulation speed timing bug (`4x` clamped to `2.5x`) with deterministic `requestAnimationFrame` fixed-timestep accumulator (`src/hooks/useSimulation.ts`)
- [x] Centralized Undo/Redo in `src/hooks/useHistory.ts` covering all geometry, wiring, and Properties Panel edits
- [x] Removed all side effects from React `setState` updaters across `src/App.tsx`
- [x] Implemented strict JSON circuit schema validator (`src/core/validation/circuitSchema.ts`) and wired into file import
- [x] Removed silent `ports[0]` fallback from `findPortOnComponent()` in `src/symbols/catalog.ts`
- [x] Separated physics engine into modular pure solvers (`fluidSolver.ts`, `mechanicalSolver.ts`, `electricalSolver.ts`, orchestrated by `simulation.ts`)
- [x] Implemented Newton's 2nd law cylinder dynamics, proportional relief valve cracking & tank bypass flow, displacement-torque motor physics, tank volume balance, and configurable `4/3` & `5/3` valve center types (`closed`, `open`, `tandem`, `float`)
- [x] Implemented closed-loop DC electrical solver with return continuity to `-`/`0V GND`, Ohm's law current ($I = V / R$), series/parallel nodal voltage drop, and short-circuit / fuse-trip protection
- [x] Extracted `useHistory`, `useSimulation`, and `useViewport` hooks out of `src/App.tsx`
- [x] Installed Vitest and added 20 unit & physics tests across 4 suites (`npm test` passing 20/20)
