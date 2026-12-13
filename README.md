# MechaSim - Simulation to Creation

MechaSim is a cross-platform engineering workspace for hydraulic, pneumatic, electrical, SPICE, power-electronics, FFT, PCB/ECAD, PLC, MCU, and 3D digital-twin workflows. It runs as a Tauri desktop application and as a browser build.

## MechaSim in action

[![Watch the MechaSim MCP circuit-building demo](docs/release/screenshots/mcp-built-circuit.png)](docs/demo.mp4)

Watch the local MCP workflow create, validate, and simulate a 24 V lamp circuit. The MCP tool-call panel is a clearly labeled demo overlay, not a live ChatGPT session.

- [Circuit creation and simulation demo (MP4)](docs/demo.mp4)
- [Current-flow visualization demo (MP4)](docs/demo-current-flow.mp4)

## Workbench screenshots

| 2D design workbench | Power FFT analyzer |
| --- | --- |
| ![MechaSim 2D circuit workbench with component library, schematic, and inspector](docs/release/screenshots/workbench-start.png) | ![MechaSim Power FFT analyzer showing waveform measurements, harmonic spectrum, and physical frequency axis](docs/release/screenshots/fft-analysis.png) |

| Desktop at minimum supported size | PCB Studio |
| --- | --- |
| ![MechaSim fitted to its 1024 by 680 minimum desktop window](docs/release/screenshots/minimum-window.png) | ![PCB Studio showing an imported board, geometric DRC, and a warning that no schematic netlist is linked](docs/release/screenshots/pcb-workbench.png) |

The PCB capture shows geometry and imported copper connectivity only. Without a linked schematic/netlist, it does not establish schematic-to-board correctness or fabrication readiness.

## Circuit-building demo

[![Watch the MechaSim MCP circuit-building demo](docs/release/screenshots/mcp-built-circuit.png)](docs/ai-assisted-circuit-demo.mp4)

The clip records real MechaSim MCP calls that create and run a 24 V lamp circuit. The call sequence is scripted; the video does not depict a live ChatGPT session.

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

Windows, Linux, and macOS desktop bundles are currently release-candidate builds. They are unsigned and still require clean-machine installation and manual-upgrade qualification before public distribution. See [desktop release qualification](docs/release/desktop-qualification.md).

## Documentation
- `MISSION.md` — Technical repository audit, architectural principles, and long-term Digital Twin vision
- `PLAN.md` — Product scope, explicit non-goals, and phased roadmap
- `BACKLOG.md` — Prioritized task tracker
- `SESSIONS.md` — Chronological engineering log
- `AGENTS.md` — AI agent & contributor rules
- `DESIGN.md` — Visual identity, tokens, and layout standards
- `SCHEMA.md` — Circuit JSON schema and simulation state contracts
- `SKILL.md` — Repeatable engineering workflows
