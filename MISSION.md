# MechaSim — Mission, Product Boundaries & Long-Term Engineering Vision

> **Mission:** Make MechaSim a dependable multi-domain engineering environment where people can design, connect, simulate, inspect, and validate the electrical, embedded-control, hydraulic, and pneumatic systems that make real machines work.

This document defines the destination of the MechaSim project. It is a product mission, not a claim that every capability below is already implemented. Current implementation status and immediate tasks remain tracked in `PLAN.md`, `BACKLOG.md`, and `SESSIONS.md`.

## 1. The Product Ecosystem

MechaSim is part of a deliberately separated engineering ecosystem. Each product has a distinct responsibility; they should integrate through stable data and simulation interfaces instead of duplicating one another.

| Product | Primary responsibility | What it owns |
| --- | --- | --- |
| **MechaLab** | Mechanical design and system integration | Mechanical CAD, parts and assemblies, joints, kinematics, interactive rigid-body physics, mechanical context, system-level co-simulation coordination, and engineering validation across domains |
| **MechaSim** | Electrical, control, and fluid-power engineering | Electrical circuit models, PCB integration, PLC/MCU control, I/O mapping, hydraulic and pneumatic design, their physical solvers, and domain telemetry |
| **AgriRobot** | Robotics environment and interactive application/game | Robot behavior, agricultural environments, interactive simulation, and gameplay/runtime experiences |

**MechaSim must not become a second MechaLab.** It should remain the authoritative home of its electrical, control, hydraulic, and pneumatic engineering models. MechaLab should call or connect to those capabilities rather than rebuilding them.

The current repository contains the FluidSim Studio-derived web workbench and simulation foundation. This charter describes the broader MechaSim product direction built on that foundation.

## 2. What MechaSim Must Become

MechaSim should let an engineer move from a schematic or control design to a physically meaningful, inspectable simulation without treating each discipline as an isolated toy.

### 2.1 Electrical and digital engineering

- Create and validate electrical schematics and their connections.
- Model electrical behavior using explicit voltage, current, resistance, power, and fault states.
- Represent digital logic and control signals, including the relationships between controllers, drivers, sensors, and actuators.
- Preserve electrical connectivity and component/pin identity when importing external design data.
- Report invalid connections, open circuits, shorts, overcurrent, and other modeled faults instead of silently guessing.

### 2.2 PCB integration

- Treat PCB data as a functional engineering module, not merely a decorative 3D object.
- Import board geometry and component placement from suitable KiCad exports.
- Import electrical connectivity separately through schematic or netlist data; STEP geometry alone does not describe electrical nets.
- Reconcile footprints, component references, connector identities, and pin numbers before linking the board into the simulation.
- Allow mapped PCB connectors and driver outputs to participate in the wider electrical and control model.

KiCad remains the PCB design environment in this architecture. MechaSim's responsibility is to understand, validate, connect, and simulate the imported board in context—not to rush into building a replacement PCB editor.

### 2.3 PLC and microcontroller engineering

- Represent PLC and MCU devices as real system components with defined terminals, I/O channels, communication interfaces, and operating parameters.
- Support digital and analog input/output mapping.
- Connect controller I/O to modeled sensors, drivers, valves, relays, motors, and other actuators.
- Execute and simulate controller behavior through MechaSim's control runtime.
- Make I/O state, scan behavior, timing, diagnostics, and faults observable and testable.
- Keep controller projects and I/O mappings portable through versioned, documented interfaces where practical.

The goal is not only to draw a PLC beside a hydraulic circuit. The controller must be able to read simulated sensors and cause simulated physical behavior through its outputs.

### 2.4 Hydraulic and pneumatic engineering

- Author hydraulic and pneumatic circuits using clear, domain-appropriate symbols, ports, and connections.
- Model pumps, reservoirs, lines, valves, restrictions, accumulators, actuators, motors, sensors, and loads at an appropriate engineering level.
- Preserve pressure and flow continuity, valve behavior, fluid or air properties, actuator dynamics, and relevant physical limits.
- Expose meaningful operating parameters and live results to the user.
- Distinguish a simplified interactive model from a higher-fidelity engineering calculation.

### 2.5 Connected multi-domain simulation

The central outcome is a connected model in which electrical power, control logic, fluid power, and actuator behavior influence one another.

For example:
1. A PLC or MCU reads a simulated position or pressure sensor.
2. Its output drives an electrical driver, relay, or solenoid.
3. The electrical model determines whether the actuator is actually energized and whether its limits or faults are violated.
4. The hydraulic or pneumatic model changes valve state, pressure, and flow.
5. The actuator model responds with force, displacement, velocity, or motor torque/speed.
6. Updated sensor values return to the controller.
7. MechaSim records the results so the user can inspect timing, state changes, faults, and performance.

A connected feedback loop—not a collection of unrelated animations—is the definition of successful multi-domain simulation.

## 3. The Shared Engineering Model

MechaSim and MechaLab need a stable common language. The uploaded architecture calls this the **MechaLab Engineering Model (MEM)**. MEM should be treated as a shared integration contract, not as a reason to merge the two products into one codebase.

The shared model should be able to represent:

- Stable component IDs that do not change when display names change.
- Component types, model versions, and domain-specific parameters.
- Explicit ports and terminal identities: electrical, control, hydraulic, pneumatic, and mechanical where applicable.
- Connections that identify both the component and the exact port at each end.
- Physical units and value ranges for every exchanged quantity.
- References to geometry, simulation models, and external source files.
- Simulation timestamps, state, diagnostics, assumptions, and model-fidelity metadata.

A motor, for example, is more than a picture: it can have a mechanical shaft interface, electrical terminals, and a dynamic model with resistance, inductance, torque constant, back-EMF constant, inertia, friction, and operating limits. Not every component needs every interface.

Schema and model versions must be explicit. Stable IDs and versioned contracts are required so a change in one product does not silently break saved projects or integrations in another.

## 4. MechaSim ↔ MechaLab Integration

MechaLab provides the mechanical assembly and the overall system context. MechaSim provides the domain models and simulation behavior for the engineering areas it owns.

The integration should support two implementation paths, selected according to deployment needs:

1. **Native library/API:** use a direct interface when the products can safely share a process and compatible runtime dependencies.
2. **Local IPC:** use a versioned local protocol (Protocol Buffers over local sockets is a proposed option) when the applications or simulation engines need process isolation.

The interface should expose lifecycle operations equivalent to:

- `LoadModel`: load a validated, versioned engineering model.
- `SetInputs`: provide an input frame, controller outputs, or boundary conditions.
- `Advance`: advance the engine by an explicit simulation interval and return a result frame.
- `Reset`: reset the model to a defined initial condition.

Every exchanged frame must identify its model version, timestamp, units, status, and diagnostics. The contract must define error handling, determinism expectations, and behavior when an engine cannot complete a requested step.

There must be **one authoritative simulation clock at the system-coordination layer**. Individual solvers may use internal substeps, but they must not independently invent elapsed simulation time. The coordinator must define synchronization, sample-and-hold behavior, and the handling of delays between subsystems.

MechaSim should keep its own development lifecycle and implementation choices. The Rust core proposed for MechaLab is a MechaLab decision; it does **not** imply that MechaSim must be rewritten in Rust.

### 4.1 Preserve the Existing MechaSim Engine

**The current TypeScript/C++ engine is the implementation baseline. Keep it.** The mission is to make MechaSim more capable, dependable, maintainable, and interoperable—not to change its implementation language for architectural fashion.

- Do not port the MechaSim engine to Rust as a prerequisite for integration with MechaLab.
- Do not replace working TypeScript or C++ solver code without a demonstrated correctness, performance, security, or maintenance reason and a verified migration plan.
- Keep the existing engine responsibilities and useful capabilities intact while improving their boundaries, tests, diagnostics, and interfaces.
- Expose MechaSim capabilities through stable, documented contracts. MechaLab should communicate with those contracts rather than depend on MechaSim's internal source layout, runtime, or language-specific data structures.
- Choose native calls, bindings, local IPC, or another transport based on measured deployment constraints. Do not commit prematurely to a transport or serialization technology.
- Preserve the current lightweight resource profile. The project owner reports a present upper footprint of approximately **300 MB**; before turning that into a formal performance gate, document whether the measurement is installed size, peak RAM, or another resource. Track startup time, idle and peak memory, simulation latency, and project size separately.

A language-neutral boundary is the important architectural requirement. The internal implementation may remain TypeScript/C++, while MechaLab's Rust application consumes versioned messages and results through an adapter.

## 5. The End-to-End Proof Project

The project should ultimately prove its architecture with a realistic **electro-hydraulic control system**, not only with isolated sample circuits.

### Reference system

- Arduino-compatible controller or PLC.
- Solenoid-driver PCB.
- Hydraulic solenoid valve.
- Pump and reservoir.
- Hydraulic cylinder.
- Position sensor.
- Mechanical load.
- Electrical supply, wiring, terminals, and protection appropriate to the model.

### Expected workflow

1. Assemble the mechanical structure and load in MechaLab.
2. Import the PCB's physical representation and its electrical connectivity as separate data sources.
3. Map board components, connector references, and pin identities to the electrical/control model.
4. Connect the controller and driver to the valve and sensor.
5. Run the controller, electrical, and hydraulic/pneumatic models as one coordinated simulation.
6. Feed cylinder position and other sensor readings back to the controller.
7. Show pressure, flow, current, valve state, cylinder position, velocity, force, and relevant faults in the appropriate engineering views.
8. Export or hand off the resulting robot/system model to AgriRobot where useful.

**Acceptance proof:** the controller must be able to command the simulated valve, the valve must change the fluid-power behavior, the cylinder must move against its modeled load, and sensor feedback must influence subsequent controller behavior. Each link must be observable and covered by repeatable tests.

This single demonstration should exercise the actual interfaces between MechaSim and MechaLab. If it requires manually faking a subsystem's outputs, the integration is not complete.

## 6. Engineering Trust, Validation, and Testability

MechaSim is an engineering tool. Visual plausibility is not enough.

- Keep physical solvers independent of UI state and rendering.
- Use explicit units and documented sign conventions.
- Verify equations and solver behavior against analytical calculations and known reference cases.
- Add deterministic regression tests for normal operation, edge cases, invalid models, and fault conditions.
- Validate imported files and reject malformed or ambiguous connectivity rather than silently repairing it.
- Make solver assumptions, numerical limits, and model fidelity visible in diagnostics and reports.
- Distinguish simulated predictions from measured hardware results.
- Never present a passing simplified simulation as proof of real-world safety or regulatory compliance.

Engineering validation should grow from domain checks—connection validity, voltage/current limits, controller I/O mapping, pressure/flow limits, missing models, and actuator constraints—to cross-domain compatibility checks. Every result must be traceable to actual model data and solver output.

## 7. Performance and Operating Modes

MechaSim must remain usable on modest hardware. The minimum target in the architecture is a low-end machine with approximately 4 GB RAM and integrated graphics; this is a design target to benchmark, not a performance guarantee. Preserve the current TypeScript/C++ implementation's reported lightweight footprint (approximately 300 MB maximum, with the exact resource metric to be documented) rather than accepting dependency or runtime growth without measurement.

Provide three fidelity/performance profiles:

| Mode | Intended behavior |
| --- | --- |
| **Lightweight** | Simplified visualization and reduced solver work for learning, inspection, and less capable hardware |
| **Standard** | Normal interactive authoring and multi-domain simulation |
| **Engineering** | More detailed calculations, tighter time steps, and higher solver effort where justified |

Performance rules:

- Keep rendering and simulation work separated so a costly solve does not freeze the editor.
- Use fixed or explicitly controlled simulation steps and deterministic substepping where appropriate.
- Avoid simulating visual detail that does not affect the engineering result.
- Perform expensive imports and exports asynchronously.
- Recompute only the models affected by an edit where the architecture permits it.
- Profile CPU, RAM, GPU, simulation latency, and dropped frames on representative low-end hardware before claiming performance targets.

## 8. Explicit Boundaries and Non-Goals

MechaSim should stay focused on multi-domain engineering models and their simulation.

- Do not build a full parametric mechanical CAD system or a replacement for SolidWorks/FreeCAD; MechaLab owns that responsibility.
- Do not duplicate MechaLab's assembly, general-purpose kinematics, or general-purpose rigid-body physics engines.
- Do not build a proprietary PCB editor as a prerequisite for PCB integration; use and validate established PCB design data such as KiCad exports.
- Do not create a new SPICE, FEM, or CFD solver just to claim feature parity. Prefer reliable integration or appropriately scoped models unless a new solver is separately justified and validated.
- Do not recreate ROS or Gazebo. Provide focused adapters and exports when interoperability is useful.
- Do not treat a 3D representation as proof that the underlying component is electrically or physically connected.

These boundaries are not a reduction of ambition. They keep MechaSim excellent at the engineering domains it is meant to own.

## 9. Definition of Done — The MechaSim Destination

MechaSim is approaching its intended destination when all of the following are demonstrably true:

- [ ] A user can author, save, reopen, validate, and simulate electrical, digital, hydraulic, and pneumatic designs in a coherent project workflow.
- [ ] PLC and MCU models have explicit device definitions, I/O mapping, sensor/actuator connectivity, execution timing, and useful diagnostics.
- [ ] Imported PCB data retains both physical representation and verified electrical connectivity; mapped pins can participate in simulation.
- [ ] Electrical, control, hydraulic/pneumatic, and actuator models can exchange state through a documented, versioned interface.
- [ ] A system-level coordinator can run the coupled models with explicit time synchronization and observable errors.
- [ ] Results include useful time-series telemetry, diagnostics, repeatable reports, and clear statements of model assumptions.
- [ ] Automated tests cover analytical benchmarks, domain boundaries, fault cases, import/export contracts, and the electro-hydraulic end-to-end proof.
- [ ] MechaLab can use MechaSim as an independent engineering simulation partner without duplicating its solvers.
- [ ] AgriRobot can consume appropriate validated exports or shared component definitions without depending on MechaSim's internal implementation.
- [ ] The application remains responsive and its performance is measured on the intended lower-end hardware.

The definition of done is capability-based, not date-based. A feature is complete only when its engineering behavior, interfaces, tests, and user workflow have been verified.

## 10. How to Use the Repository Plans

- `MISSION.md` defines **why MechaSim exists, what it owns, and what the finished ecosystem should achieve**.
- `PLAN.md` defines the **product scope, active implementation phases, and success criteria**.
- `BACKLOG.md` tracks **individual engineering tasks and their completion state**.
- `SESSIONS.md` records **decisions, investigations, and verified work**.

Do not mark a mission-level capability complete merely because a UI control or placeholder exists. Update implementation status only after the underlying model, interface, and regression evidence are in place.

---

> The technical audit and implementation roadmap below are retained from the existing FluidSim Studio foundation. They describe the repository's engineering history and staged work; the mission and product boundaries above define the long-term MechaSim destination.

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