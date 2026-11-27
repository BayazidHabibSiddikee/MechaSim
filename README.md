# FluidSim Studio

> Open-source mechatronics simulation and engineering workspace for Linux.
> Design, simulate, and diagnose hydraulic, pneumatic, electrical, PLC, and MCU systems — with a live 3D Digital Twin.

[![CI](https://github.com/BayazidHabibSiddikee/Fluidsim-Linux/actions/workflows/ci.yml/badge.svg?branch=prod/release-readiness)](https://github.com/BayazidHabibSiddikee/Fluidsim-Linux/actions)

---

## Features

### Simulation Domains
- **Hydraulic** — pumps, cylinders, directional valves (4/2, 4/3, 5/3), relief valves, check valves, pressure reducers, flow controls, accumulators, flow meters, pressure gauges
- **Pneumatic** — compressed-air circuits with ISO 8573 air properties
- **Electrical & Digital** — branch-current solver, relays, solenoids, sensors, AC/DC sources, transformers, diodes, capacitors, inductors
- **PLC Ladder Logic** — full IEC 61131-3 Ladder editor, I/O mapping dashboard, timing diagrams
- **MCU IDE** — microcontroller firmware editor with C++ compiler and flash simulation

### Physics Engine
- Darcy–Weisbach pressure-drop calculation per connection (editable hose inner diameter & length)
- Hagen–Poiseuille laminar and Blasius turbulent friction factors
- Cylinder force, velocity, stroke, and swept-volume dynamics
- Accumulator polytropic gas law (N₂ bladder, γ = 1.4)
- Fault injection: blocked, leaking, stuck, open-circuit, short-circuit modes
- 22 independent analytical physics benchmarks (all verified against hand calculations)

### 3D Digital Twin
- Three.js WebGL digital twin with 2D Schematic, Split, and 3D modes
- Parametric geometry — cylinder dimensions, valve geometry, hose routing per port
- CAD import: FreeCAD (.FCStd), Fusion 360 (.f3d/.f3z), SolidWorks (.sldprt/.sldasm), STEP, IGES, STL, OBJ, GLB, 3MF, DXF
- Collision detection and diagnostic overlay
- Accurate fidelity reporting — exact mesh vs. parametric envelope vs. B-Rep tessellated

### Tools
- Simulation scope (4-channel oscilloscope)
- Real-time telemetry graph with CSV export
- Parts list and BOM
- Learning modules and guided experiments
- Project save/load (.ct format, JSON)

---

## Quick Start

```bash
git clone https://github.com/BayazidHabibSiddikee/Fluidsim-Linux.git
cd Fluidsim-Linux
chmod +x install.sh && ./install.sh
./run.sh
# Open http://localhost:3000 in your browser
```

## Requirements

| Requirement | Version |
|---|---|
| Node.js | 22 or 24 (LTS) |
| npm | 10+ |
| OS | Linux (Ubuntu 22.04+, Fedora 38+, Arch) |
| Browser | Chrome 120+, Firefox 120+, Edge 120+ |

> The browser application also works on Windows and macOS without changes.

---

## Development

```bash
npm run dev        # development server (http://localhost:3000)
npm run lint       # TypeScript type check (zero-error target)
npm test           # unit + physics tests (Vitest, 175 tests)
npm run build      # production Vite build
npm run test:e2e   # Playwright end-to-end tests (Chromium)
```

## Branch Strategy

| Branch | Purpose |
|---|---|
| `main` | Stable baseline (commit `813bb68`) |
| `backup/main-baseline` | Backup of original `main` |
| `prod/release-readiness` | Active release-preparation branch |

---

## Known Limitations

- **Native desktop packaging** (Tauri/AppImage/.deb) is in progress — see [TODO_REMAINING_WORK.txt](TODO_REMAINING_WORK.txt)
- **STEP curved-surface B-Rep**: Files with NURBS-only faces fall back to a bounding-envelope proxy (reported as `parametric_envelope`, not `step_brep_tessellated`)
- **SolidWorks / Fusion 360 native formats**: For exact curved geometry, export to STEP, STL, or 3MF from the source application
- **Bundle size**: The main JS bundle is ~2.4 MB (652 KB gzipped) — code-splitting is planned

---

## License

MIT — see [LICENSE](LICENSE).  
Third-party dependency licenses: see [THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md).
