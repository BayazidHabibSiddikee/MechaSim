# FluidSim Studio

An interactive web-based hydraulic, pneumatic, electrical, and digital mechatronics simulator with ISO 1219 / IEC vector symbols, a modular multi-domain physics engine, and real-time Recharts telemetry.

## Features

- **Modular Multi-Domain Physics Engine**
  - **Fluid Network Solver**: Nodal pressure-flow conservation across hydraulic/pneumatic manifolds, orifice/throttle conductance, proportional pressure relief cracking with bypass flow to tank, check & pilot-check reverse blocking, pressure reducers, configurable `4/3` & `5/3` valve centers (`closed`, `open`, `tandem`, `float`), shuttle (`OR`) and two-pressure (`AND`) logic valves, and dynamic tank fluid volume tracking.
  - **Mechanical Dynamics Solver**: Newton's Second Law cylinder motion ($a = (F_A - F_B - F_{\text{spring}} - F_{\text{load}} - F_{\text{friction}}) / m$) with real swept volumetric flow coupling, plus displacement-governed hydraulic/air motor speed and torque.
  - **Closed-Loop Electrical & Digital Solver**: Full return-path continuity to `-` / `0V GND`, Ohm's law branch current ($I = V / R$), series/parallel voltage division, open-circuit & short-circuit detection, fuse overcurrent trips, and digital logic (`AND`, `OR`, `NOT`, `NAND`, `NOR`, `XOR`, `SR Latch`, `On-Delay Timer`, `PLC`).
- **Interactive CAD Workbench & Real-Time Oscilloscope**
  - 60+ ISO 1219 / IEC symbols across Hydraulic, Pneumatic, Electrical, and Digital domains with snap-to-grid placement, synchronized 90° rotation, 4-corner resize handles, and orthogonal wire routing.
  - Collapsible Recharts dual-axis live telemetry graph plotting Pressure (`bar`) and Flow Rate (`L/min`).
  - Exact fixed-timestep playback speeds (`0.5x`, `1x`, `2x`, `4x`), full Undo/Redo across all geometry and property edits, strict JSON schema import validation, and crisp SVG export.

## Getting Started

```bash
npm install
npm run dev      # Dev server on http://localhost:3000
npm test         # Run Vitest physics, electrical, schema & history test suite
npm run lint     # TypeScript strict type-check (tsc --noEmit)
npm run build    # Production bundle
```

For strict localhost-only binding on a local machine:

```bash
VITE_HOST=127.0.0.1 VITE_ALLOWED_HOSTS=localhost,127.0.0.1 npm run dev
```

## Documentation
- `MISSION.md` — Technical repository audit, architectural principles, and long-term Digital Twin vision
- `PLAN.md` — Product scope, explicit non-goals, and phased roadmap
- `BACKLOG.md` — Prioritized task tracker
- `SESSIONS.md` — Chronological engineering log
- `AGENTS.md` — AI agent & contributor rules
- `DESIGN.md` — Visual identity, tokens, and layout standards
- `SCHEMA.md` — Circuit JSON schema and simulation state contracts
- `SKILL.md` — Repeatable engineering workflows
- `docs/PLC-ROADMAP.md` — Current PLC implementation status, remaining work, and acceptance criteria
- `docs/PLC-BRANCH-PLAN.md` — PLC follow-up branches, dependencies, and merge order
- `docs/WORKSTREAM-BRANCH-PLAN.md` — Phases 5–7 contributor branches, PR targets, and integration order
