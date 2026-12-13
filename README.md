# MechaSim - Simulation to Creation

An interactive engineering workbench for hydraulic, pneumatic, electrical, SPICE, power-electronics, FFT, PCB/ECAD, PLC, MCU, and 3D digital-twin simulation and design.

## MechaSim in action

| MCP circuit-building | Electrical current flow |
| --- | --- |
| [![Watch the MechaSim MCP circuit-building demo](docs/release/screenshots/mcp-built-circuit.png)](docs/demo.mp4) | [![Watch the electrical current-flow demo](docs/release/screenshots/current-flow.png)](docs/demo-current-flow.mp4) |

Watch MechaSim’s local MCP workflow create, validate, and simulate a 24 V lamp circuit, then see current animate through a closed electrical circuit. The MCP call overlay is an explanatory demo overlay showing actual local tool calls; it is not a live ChatGPT session. Click either image to play its video. The MCP clip is reproducible with `npx tsx scripts/record-mcp-demo.ts`; it starts the local MCP server, makes real circuit-drafting tool calls, imports the returned circuit, and records the workbench.

## Screenshots

| 2D workbench | FFT analysis |
| --- | --- |
| ![MechaSim workbench with a sample circuit, library, and inspector](docs/release/screenshots/workbench-start.png) | ![MechaSim FFT analyzer with its spectrum and frequency readouts](docs/release/screenshots/fft-analysis.png) |

| Desktop window at minimum size | PCB workbench |
| --- | --- |
| ![MechaSim fitted to a 1024 by 680 desktop window](docs/release/screenshots/minimum-window.png) | ![MechaSim PCB Studio showing geometric DRC pass and 100% PCB net continuity while no schematic is linked](docs/release/screenshots/pcb-workbench.png) |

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
