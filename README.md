# MechaSim - Simulation to Creation

MechaSim is mechatronics simulation software: a web-based, multi-domain workbench for designing and studying hydraulic, pneumatic, electrical, automation, embedded, and electromechanical systems. It combines a 2D schematic editor with simulation telemetry, a Three.js digital-twin view, and engineering-oriented analysis workspaces.

## Current workspaces

- **Fluid power and mechanics** — hydraulic and pneumatic network simulation, valves, cylinders, motors, pressure/flow telemetry, and coupled mechanical dynamics.
- **Electrical and SPICE analysis** — circuit authoring, a TypeScript SPICE-compatible Modified Nodal Analysis solver for a defined device/directive subset, transient/DC/AC analysis, waveform probing, measurements, and FFT.
- **Power electronics** — inverter scenarios, switching waveforms, harmonic analysis, and THD-oriented reports.
- **PLC** — ladder-logic editing, scan-cycle execution, I/O mapping, watch tools, timing views, and program deployment into the simulated circuit.
- **PCB and ECAD** — KiCad schematic/PCB interchange, footprint placement, prototype routing, DRC diagnostics, and Gerber/Excellon export.
- **MCU and hardware lab** — microcontroller-focused editing, hardware experiments, serial workflows, and supported Web Serial operations.
- **3D digital twin** — a synchronized Three.js representation of supported schematic components and their simulated state.
- **MCP for AI tools** — a local Model Context Protocol server for component discovery, circuit validation, headless simulation, schematic ERC, and model-coverage checks.

## Engineering scope and limitations

MechaSim is an evolving engineering and learning tool, not a certified replacement for every commercial simulator or PCB CAD package.

- The built-in SPICE solver implements a documented subset of SPICE devices and analysis directives. It is not ngspice and does not support every vendor model or SPICE dialect.
- The PCB workspace currently provides prototype footprint mapping, routing, and rule checks. A DRC pass is not manufacturing certification; validate exported boards in a dedicated PCB tool and against the fabricator's design rules before ordering.
- Synthetic PCB previews are demonstrations only. They are blocked from fabrication export.
- Firmware execution in a simulated MCU is distinct from running firmware on a physical board. Check the selected board and upload path before treating a simulation result as hardware validation.
- The current MCP server is local stdio only. Its schematic ERC tool is not PCB DRC, and its initial tool set does not yet expose SPICE analyses or PCB fabrication workflows.

## Getting started

Requires Node.js 22.12 or newer (Vitest 5 runtime requirement).

```bash
npm ci
npm run dev      # Dev server on http://localhost:3000
npm test         # Run the Vitest unit and regression suite
npm run lint     # TypeScript type check
npm run build    # Production Vite bundle
npm run mcp      # Start the local stdio MCP server for an AI client
```

For strict localhost-only binding on a local machine:

```bash
VITE_HOST=127.0.0.1 VITE_ALLOWED_HOSTS=localhost,127.0.0.1 npm run dev
```

## Project documentation

- `MISSION.md` — technical repository audit and architectural principles
- `PLAN.md` — product scope, non-goals, and phased roadmap
- `BACKLOG.md` — prioritized engineering work
- `SESSIONS.md` — chronological engineering log
- `AGENTS.md` — contributor and AI-agent rules
- `DESIGN.md` — visual identity and layout standards
- `SCHEMA.md` — circuit JSON schema and simulation state contracts
- `SKILL.md` — repeatable engineering workflows
- [`docs/MCP_SERVER.md`](docs/MCP_SERVER.md) — MCP setup, supported tools, and client configuration
