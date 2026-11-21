# FluidSim Studio

An interactive web-based hydraulic, pneumatic, electrical, and digital circuit simulator with ISO 1219 / IEC vector symbols and a real-time port-level physics engine.

## Features

- **Port-Level Physics & Logic Engine**
  - True port-to-port pressure propagation (`P`, `A`, `B`, `T`, `R`, `S`, `X`, `C`) for `2/2`, `3/2`, `4/2`, `4/3`, `5/2`, and `5/3` directional valves
  - Double-acting & single-acting cylinder dynamics with accurate net force calculation (`F_A - F_B`), chamber pressurization shading, and spring return
  - Check valves, pilot check valves, pressure relief valves, pressure reducers, throttle valves, shuttle (`OR`) and two-pressure (`AND`) pneumatic logic valves
  - Live pressure gauges, flow meters, and spinning hydraulic/air motors
  - Electrical & Digital solver (24V DC, switches, lamps, relays, solenoids, `AND`/`OR`/`NOT`/`NAND`/`NOR`/`XOR` gates, timers, SR latches, PLC)
- **Interactive CAD Canvas**
  - Snap-to-grid placement, drag-and-drop from the 4-domain Symbol Library, synchronized 90° rotation, 4-corner resize handles, and orthogonal auto-routing
  - Smooth cursor-centered wheel zoom and middle-mouse / right-mouse / Space+drag panning
  - Live pressurized line coloring with animated fluid flow pulses
- **Tools & File Support**
  - 4 ready-to-run starter circuits (Hydraulic Double-Acting, Pneumatic Throttle, Relief Valve & Motor Drive, 24V Interlock & AND Logic)
  - Real-time bidirectional circuit diagnostics
  - JSON circuit Save / Load and crisp SVG export

## Running Locally

```bash
npm install
npm run dev
```

Open `http://localhost:3000`.
