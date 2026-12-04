---
name: mechasim-fluid-power
description: Pneumatic and hydraulic simulation workflows in MechaSim / Fluidsim-Linux: fluid power solver, directional control valves (3/2, 4/2, 4/3, 5/2, 5/3, proportional), and single/double-acting cylinders with limit switches.
---

# MechaSim Fluid Power (Pneumatic & Hydraulic)

Grounded in Chapter 2 of `docs/MechaSim_Complete_Manual.pdf`.

## 1. Fluid Power Solver
- The network and hydraulic solvers compute:
  - Node pressures (`bar` / `Pa`)
  - Volumetric flow rates (`L/min`)
  - Cylinder piston extension and retraction dynamics at each fixed timestep
- Keep solver math pure TypeScript with zero React or DOM imports (`src/engine/solver/networkSolver.ts`, `src/engine/fluidSolver.ts`, `src/engine/mechanicalSolver.ts`).

## 2. Directional Control Valves
- Supported valve configurations: `3/2`, `4/2`, `4/3`, `5/2` bistable, `5/3`, and proportional valves.
- Supported operators: manual, solenoid, air-pilot, roller, and time-delay operators.
- Ensure every valve port is resolved strictly via `findPortOnComponent()` (return `null` on unknown ports; never fall back to `ports[0]`).

## 3. Actuators & Limit Switches
- Single-acting and double-acting cylinders interact mechanically with:
  - `limit_switch_no` (normally open)
  - `limit_switch_nc` (normally closed)
  - Roller valves
- Wire pressure sources and exhaust/tank references before running simulation.
