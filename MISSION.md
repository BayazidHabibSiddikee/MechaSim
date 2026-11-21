# FluidSim Studio — Mission, Technical Audit & Strategic Roadmap

## Vision

Rebuild FluidSIM as an open, cross-platform, engineering-grade mechatronics simulation platform:

> **FluidSim → FluidSim Studio → Mechatronics Digital Twin**

1. **FluidSim (Schematic & Circuit Editor)** — ISO 1219 hydraulic/pneumatic and IEC electrical/digital drafting with port-level wiring, validation, undo/redo, and JSON/SVG export.
2. **FluidSim Studio (Physically Grounded Multi-Domain Simulator)** — Separated hydraulic/pneumatic, mechanical, and electrical/digital solvers with real-time pressure/flow/current telemetry, verifiable hand-calculation accuracy, and automated regression testing.
3. **Mechatronics Digital Twin (2D Schematic + Synchronized 3D Viewport)** — Future stage coupling the 2D schematic and unified simulation state to a lightweight Three.js / React Three Fiber 3D assembly viewer (`2D | Split | 3D`) and optional external CAD geometry import (`STEP / GLTF / GLB`), without rebuilding a full B-Rep CAD kernel inside the browser.

---

## Technical Repository Audit (Baseline Findings)

The following technical audit evaluated the migrated React + Vite + TypeScript repository across 10 engineering areas: core functionality, fluid mechanics, circuit editing, simulation physics, GUI/UX, architecture, Linux distribution, performance/reliability, security, and testing.

### 1. Critical Defects Identified

1. **Obsolete Linux Python Installer (Legacy Packaging)**
   - Legacy `install.sh`, `run.sh`, and `bin/fl_sim*` referenced deleted Python/PySide6 entrypoints (`main.py`, `launcher.py`, `requirements.txt`).
   - *Direction*: Legacy Python scripts removed; future native Linux packaging should use Tauri (AppImage / `.deb`) wrapping the React + Vite frontend.

2. **Heuristic Physics Engine (Non-Physical Scaling & Pressure Propagation)**
   - Monolithic `src/engine/simulation.ts` propagated pressure heuristically (`if (pu > pv) portPressure.set(v, pu)`) without real flow conservation, orifice conductance, or volumetric flow balance.
   - Cylinder acceleration used an artificial scaling hack (`mass * 35`) instead of Newton's Second Law:
     $$a = \frac{F_{\text{net}} - F_{\text{friction}} - F_{\text{load}}}{m}$$
   - Hydraulic/air motor speed was heuristic instead of displacement/flow governed ($Q = D \cdot n / \eta_v$, $T = \Delta P \cdot D / (2\pi)$).
   - Tank fluid level was hardcoded (`0.78`) instead of tracking reservoir volume balance.
   - `4/3` and `5/3` directional valves only supported center-closed; open/tandem/float centers were missing.
   - *Direction*: Separate into three interconnected, pure, React-independent solvers:
     1. Fluid network solver (`src/engine/fluidSolver.ts`)
     2. Mechanical dynamics solver (`src/engine/mechanicalSolver.ts`)
     3. Electrical & digital control solver (`src/engine/electricalSolver.ts`)

3. **Incomplete Relief Valve Modelling**
   - Previously checked `pIn >= setP - 0.5` and clamped manifold pressure without calculating proportional opening, cracking/overshoot slope, relief bypass flow $Q_{\text{relief}}(P)$, or tank return flow.
   - *Direction*: Model proportional cracking, pressure-dependent bypass flow returning to tank, and load-induced pressure rise against the relief curve.

4. **Electrical Solver Ignored Complete Return Paths**
   - Lamps, solenoids, and relays energized solely when their `+`/`A`/`A1` terminal was high, ignoring return continuity through `K`/`A2` to `-`/`0V GND`, Ohm's law ($I = V / R$), load resistance, open-circuit detection, and short-circuit detection.
   - *Direction*: Enforce complete closed-loop continuity to `0V GND` / `-`, compute branch current ($I = V/R$), voltage drop, open-circuit isolation, and short-circuit / fuse-trip detection.

### 2. Functional & Application Bugs Identified

5. **Simulation Speed Timing Bug**
   - `intervalMs = Math.max(8, Math.round(20 / simSpeed))` with fixed `dt = 0.02` clamped `4x` speed to `20 / 8 = 2.5x`.
   - *Direction*: Replace interval clamping with a fixed-timestep accumulator (`requestAnimationFrame` + deterministic sub-stepping) so `0.5x`, `1x`, `2x`, and `4x` run at exact speeds.

6. **Incomplete Undo/Redo Coverage**
   - `handleUpdateField()` and `handleUpdateProperty()` bypassed history snapshots, so parameter and coordinate edits in the Properties Panel could not be undone with `Ctrl+Z`.
   - *Direction*: Centralize circuit mutations through `useHistory` so all property, coordinate, rotation, placement, move, resize, wire, and delete operations are undoable.

7. **Impure React State Updaters**
   - `handleUpdateProperty()` and `handleToggleActuation()` triggered `engineRef.current.step()` and `setSimSnapshot()` inside `setComponents((prev) => ...)` updater callbacks.
   - *Direction*: Keep all React state updaters strictly pure; trigger simulation stepping cleanly outside updaters via `useSimulation`.

8. **Silent Port Fallback on Invalid Port References**
   - `findPortOnComponent()` silently fell back to `ports[0]` when given an unknown port label, masking corrupt circuit files and wiring bugs.
   - *Direction*: Return `null` when a port reference cannot be resolved; reject invalid ports in schema validation.

9. **Weak Circuit JSON Import Validation**
   - `handleOpenFile()` only checked `Array.isArray(parsed.components) && Array.isArray(parsed.connections)`.
   - *Direction*: Enforce strict schema validation (`src/core/validation/circuitSchema.ts`) checking unique component IDs, valid symbol types in `SYMBOL_MAP`, positive finite dimensions, valid rotations (`0 | 90 | 180 | 270`), property types, and valid connection endpoint & port references.

10. **Monolithic `App.tsx` & Zero Automated Tests**
    - `App.tsx` exceeded 1,000 lines managing canvas, history, simulation loop, file I/O, shortcuts, and telemetry.
    - No automated unit/physics tests existed.
    - *Direction*: Extract `useHistory`, `useSimulation`, and `useViewport` hooks; add Vitest with comprehensive unit tests covering every solver, schema validator, and hand-calculation benchmark.

11. **Dev Server Host Exposure Note**
    - `vite.config.ts` binds `0.0.0.0:3000` with `allowedHosts: true` as required by the AI Studio preview iframe sandbox.
    - *Direction*: Support `VITE_HOST` and `VITE_ALLOWED_HOSTS` environment variable overrides so local developers can lock down to `127.0.0.1` without breaking cloud preview environments.

---

## Phased Engineering Roadmap

### Phase 1 — Reliability & Bug Fixes (Immediate)
- Fixed-timestep simulation accumulator (exact `0.5x`, `1x`, `2x`, `4x` speed)
- Full Undo/Redo coverage including property & coordinate edits
- Pure React state updaters (zero side effects inside `setState` callbacks)
- Strict JSON circuit schema validator (`src/core/validation/circuitSchema.ts`)
- Strict `findPortOnComponent()` (no silent fallback to `ports[0]`)
- Configurable dev server host policy (`VITE_HOST` / `VITE_ALLOWED_HOSTS`)

### Phase 2 — Modular Physically Grounded Simulation Engine (Core Priority)
- Separate into `fluidSolver.ts`, `mechanicalSolver.ts`, `electricalSolver.ts`, orchestrated by `simulation.ts`
- Pressure-flow conductance, orifice throttling, proportional relief valve cracking & tank bypass flow
- Configurable `4/3` & `5/3` valve center types (`closed`, `open`, `tandem`, `float`)
- True Newton's Second Law cylinder dynamics ($a = (F_{\text{net}} - F_{\text{friction}} - F_{\text{load}}) / m$)
- Displacement-governed hydraulic/air motor speed & torque ($Q = D \cdot n / \eta_v$, $T = \Delta P \cdot D / (2\pi)$)
- Reservoir fluid volume & level tracking
- Closed-loop electrical continuity, Ohm's law ($I = V / R$), open-circuit & short-circuit/fuse detection

### Phase 3 — Architecture Cleanup
- Extract `useHistory`, `useSimulation`, and `useViewport` hooks from `src/App.tsx`
- Maintain clean separation between UI (`src/components`, `src/hooks`), core validation (`src/core/validation`), symbol catalog (`src/symbols`), and pure simulation solvers (`src/engine`)

### Phase 4 — Automated Verification & Testing
- Vitest test suite verifying:
  - Directional valves (`2/2`, `3/2`, `4/2`, `4/3` centers, `5/2`, `5/3`)
  - Check & pilot-check forward flow and reverse blocking
  - Relief valve cracking, pressure regulation, and bypass flow
  - Cylinder Newton's 2nd law hand-calculation benchmark & 9-step hydraulic load/relief test
  - Motor flow/RPM/torque physics
  - Electrical continuity, Ohm's law current, short-circuit detection, and digital logic truth tables
  - Strict JSON schema validation & invalid port rejection
  - Undo/Redo including property edits

### Phase 5 — Packaging & 3D Digital Twin (Future Stage)
- Native Linux desktop packaging via Tauri (AppImage + `.deb`)
- Synchronized Three.js / React Three Fiber 3D Digital Twin viewport (`2D | Split | 3D`) driven by the unified simulation state contract
- Optional CAD geometry import (`GLB/GLTF`, server/desktop `STEP` conversion) without embedding a full B-Rep CAD kernel in the browser