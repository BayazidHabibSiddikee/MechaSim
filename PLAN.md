# PLAN.md — Product Scope & Engineering Roadmap

## Purpose
Deliver a cross-platform, engineering-grade FluidSIM alternative (**FluidSim Studio**) for designing, validating, and simulating hydraulic, pneumatic, electrical, and digital control circuits in the browser — with a clear path toward native Linux packaging and a synchronized 3D Digital Twin viewport.

## Target Users
- Mechatronics, mechanical, and automation engineering students
- Industrial hydraulics & pneumatics technicians prototyping control circuits
- Linux engineers who need a native/web alternative to Windows-only FluidSIM

## Core Features
1. **Multi-Domain Schematic CAD Editor**: 60+ ISO 1219 / IEC symbols across Hydraulic, Pneumatic, Electrical, and Digital domains, synchronized port rotation, orthogonal wire routing, drag-and-drop placement, 4-corner resizing, and JSON/SVG export.
2. **Modular Multi-Domain Physics Engine**:
   - Fluid network solver with pressure-flow conductance, orifice throttling, proportional relief cracking & tank bypass flow, check/pilot-check valves, pressure reducers, and configurable `4/3` & `5/3` valve centers.
   - Mechanical dynamics solver using Newton's Second Law for cylinders and displacement-flow-torque physics for hydraulic/air motors.
   - Closed-loop electrical solver enforcing return continuity to `0V GND`/`-`, Ohm's law ($I = V/R$), open/short-circuit detection, fuse trips, and digital logic gates (`AND`, `OR`, `NOT`, `NAND`, `NOR`, `XOR`, `SR Latch`, `Timer`, `PLC`).
3. **Live Diagnostics & Telemetry**: Real-time Recharts dual-axis oscilloscope (Pressure in bar & Flow Rate in L/min), live component readouts, and O(V + E) circuit validation diagnostics.
4. **Reliable Editing Experience**: Exact speed control (`0.5x`–`4x`), full Undo/Redo across all geometry and property edits, strict JSON schema import validation.

## Explicit Non-Goals (Current Stage)
- **No in-browser B-Rep CAD kernel**: Do not attempt to rebuild FreeCAD/OpenCascade solid modeling inside the browser.
- **No full CFD / finite-element fluid solver**: Lumped-parameter network physics is the right balance for real-time 50 Hz interactive simulation.
- **No cloud database or auth bloat**: Local JSON/SVG workflows first; desktop packaging via Tauri later.

## Phased Milestones
- **Phase 1 — Reliability & Core Bug Fixes**: Fixed-timestep accumulator, full Undo/Redo, pure React updaters, strict JSON schema validation, strict port lookup.
- **Phase 2 — Modular Physics Engine**: Separate `fluidSolver.ts`, `mechanicalSolver.ts`, and `electricalSolver.ts` with physically grounded equations.
- **Phase 3 — Frontend Architecture Refactor**: Extract `useHistory`, `useSimulation`, and `useViewport` hooks out of `App.tsx`.
- **Phase 4 — Automated Verification**: Vitest test suite covering fluid, mechanical, electrical, digital, schema, validator, and history behavior.
- **Phase 5 — Distribution & 3D Digital Twin**: Tauri Linux packaging (AppImage / `.deb`), synchronized Three.js `2D | Split | 3D` viewport, and optional GLB/GLTF assembly loading.
