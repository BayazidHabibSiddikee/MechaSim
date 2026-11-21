# PLAN.md — Project Goals, Scope & Architectural Blueprint

## Strategic Vision
> **FluidSim → FluidSim Studio → Mechatronics Digital Twin**

Build an open, cross-platform, engineering-grade FluidSIM alternative that runs natively on Linux and the web, progresses from accurate 2D multi-domain simulation to a synchronized 3D Digital Twin, and upholds verifiable physical modeling at every stage.

---

## Primary Project Goals

1. **Verifiable Multi-Domain Physics**
   - Separate simulation into pure, React-independent solvers:
     - **Hydraulic & Pneumatic Network Solver** (`src/engine/solver/networkSolver.ts` + `src/engine/fluidSolver.ts`): manifold topology, volumetric flow conservation, orifice/throttle resistance, proportional relief valve cracking and tank return bypass, check/pilot-check blocking, pressure reducers, configurable `4/3` & `5/3` valve center types, and reservoir volume tracking.
     - **Mechanical Dynamics Solver** (`src/engine/mechanicalSolver.ts`): Newton's Second Law cylinder motion ($a = (F_A - F_B - F_{\text{spring}} - F_{\text{load}} - F_{\text{friction}}) / m$) with swept-volume continuity, plus displacement-governed hydraulic/air motor speed and torque.
     - **Electrical & Digital Control Solver** (`src/engine/electricalSolver.ts`): closed-loop DC continuity to `-` / `0V GND`, Ohm's law current ($I = V / R$), series/parallel voltage division, open/short-circuit detection, fuse tripping, and full digital logic gate evaluation.

2. **Reliable, Deterministic Circuit Authoring**
   - ISO 1219 / IEC schematic drafting with 60+ vector symbols, synchronized 90° port rotation, orthogonal wire routing, and real-time O(V + E) circuit validation.
   - Exact fixed-timestep simulation speeds (`0.5x`, `1x`, `2x`, `4x`) with zero interval-clamping drift.
   - Complete Undo/Redo coverage across geometry, wiring, and Properties Panel edits.
   - Strict JSON schema validation and zero silent port fallbacks on file import.

3. **Real-Time Engineering Telemetry**
   - Live Recharts dual-axis oscilloscope plotting Pressure (`bar`) and Flow Rate (`L/min`) alongside non-destructive Properties Inspector readouts (velocity, net force, relief bypass flow, tank level, branch current, fault states).

4. **Maintainable, Tested Architecture**
   - Thin, pure React UI layer delegating state management to focused hooks (`useHistory`, `useSimulation`, `useViewport`) and delegating all physics to pure solver modules.
   - Automated Vitest regression suite verifying analytical hand calculations, the 9-step hydraulic load/relief benchmark, electrical laws, schema validation, and history transitions.

5. **Cross-Platform Linux Packaging & 3D Digital Twin Readiness**
   - Replace obsolete Python/PySide6 installers with Tauri native Linux packages (AppImage / `.deb`).
   - Drive a future synchronized `2D | Split | 3D` Three.js Digital Twin viewport directly from the unified `SimulationSnapshot` contract.

---

## Phased Roadmap (From Technical Audit)

| Phase | Focus Area | Key Deliverables | Status |
|-------|------------|------------------|--------|
| **Phase 1** | Reliability & Bug Fixes | Fixed-timestep `0.5x`–`4x` accumulator, complete Undo/Redo (including properties), pure React updaters, strict JSON schema validation, strict port lookup (`null` on invalid port), host-binding env controls, removal of obsolete Python installers | Complete |
| **Phase 2** | Modular Physics Engine | Pure separated solvers (`solver/networkSolver.ts`, `fluidSolver.ts`, `mechanicalSolver.ts`, `electricalSolver.ts`), Newton's 2nd law cylinders, proportional relief cracking & bypass flow, configurable `4/3` & `5/3` centers, displacement-torque motors, closed-loop electrical continuity & Ohm's law, solenoid/relay coupling | Core Complete |
| **Phase 3** | Frontend Architecture & UX | Extract `useHistory`, `useSimulation`, `useViewport` hooks from `App.tsx`, Recharts dual-axis oscilloscope, expanded `PropertiesPanel` readouts, CSV export & multi-select | Core Complete |
| **Phase 4** | Automated Verification | Vitest suite (`networkSolver`, `fluidSolver`, `mechanicalSolver` 9-step benchmark, `electricalSolver`, `schemaAndHistory`), CI pipeline, Playwright E2E smoke tests | Core Complete (23/23 tests) |
| **Phase 5** | Packaging & 3D Digital Twin | Tauri native Linux packaging (AppImage / `.deb`), synchronized `2D \| Split \| 3D` Three.js viewport driven by `SimulationSnapshot`, parametric 3D actuators & optional `GLB/GLTF` CAD import | Planned |

---

## Target Users
- Mechatronics, mechanical, and automation engineering students
- Hydraulics and pneumatics technicians prototyping industrial control circuits
- Linux engineers seeking a modern, reliable alternative to Windows-only FluidSIM

## Explicit Non-Goals
- **No in-browser B-Rep CAD kernel**: Do not rebuild FreeCAD / OpenCascade solid modeling inside the browser; import lightweight `GLB/GLTF` meshes (or externally converted `STEP` models) in Phase 5.
- **No 3D CFD / FEA fluid simulation**: Real-time 50 Hz lumped-parameter nodal network physics is the target fidelity for interactive circuit simulation.
- **No premature 3D work before core verification**: Core solvers, architecture boundaries, and automated physics tests (Phases 1–4) always take precedence over 3D visualization.

## Success Criteria
- All analytical physics benchmarks and 9-step load/relief circuit assertions pass automatically in `npm test`.
- Zero TypeScript lint errors (`npm run lint`) and clean Vite production builds (`npm run build`).
- Zero React updater side effects, zero silent port fallbacks, and 100% Undo/Redo coverage.
