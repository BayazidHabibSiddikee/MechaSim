# Validation Gap Report: Fluidsim-Linux vs. Reference Projects

**Date:** 2025-12-02  
**Audited Codebase:** Fluidsim-Linux (React 19 + TypeScript + Vite 6 multi-domain mechatronics simulator)  
**Reference Projects:** RSpice, SKiDL, python-kicad, MCUSim, EoSim, SKiDL Codegen  

---

## Executive Summary

Fluidsim-Linux has a solid foundation for circuit validation including strict schema validation, port resolution, cross-domain fault detection, and deterministic simulation timing. However, it lacks several critical validation practices found in the reference projects:

1. No reference-output comparison (unlike RSpice's ngspice/Xyce cross-validation)
2. No Electrical Rule Checking (ERC) (unlike SKiDL's pin/net electrical validation)
3. No KiCad/PCB import pipeline (unlike python-kicad and SKiDL Codegen)
4. No MCU/SPICE co-simulation validation (unlike MCUSim)
5. No CI-oriented test organization (unlike EoSim)
6. No round-trip connectivity verification (unlike SKiDL Codegen)

---
## 1. Current Validation Coverage Map

| Validation Area | Fluidsim-Linux Status | Reference Project Counterpart | Gap Severity |
|-----------------|----------------------|------------------------------|--------------|
| Schematic import | Schema validation via `validateCircuitData()` | python-kicad, SKiDL Codegen | HIGH |
| Net connectivity | Union-Find in `electricalSolver.ts`; port resolution in `findPortOnComponent()` | SKiDL pin/net relationships | MEDIUM |
| MCU model | `mcuEngine.ts` MCU step execution | MCUSim MCU/SPICE coupling | HIGH |
| Electrical solver | Nodal analysis with fixed-voltage sources | RSpice reference-output comparison | HIGH |
| Co-simulation | Multi-domain (hydraulic/pneumatic/electrical/digital) | MCUSim, EoSim | MEDIUM |
| Component models | Symbol catalog with defaults; efficiency system | RSpice component model documentation | MEDIUM |
| Regression | Vitest tests for solver and schema | RSpice regression suites | HIGH |
| Failure handling | Cross-domain faults, short circuit detection | RSpice convergence failure detection | MEDIUM |

---
## 2. Detailed Gap Analysis

### 2.1 Schematic Import

**Fluidsim-Linux Current State:**
- `validateCircuitData()` in `src/core/validation/circuitSchema.ts` performs strict runtime validation of circuit JSON payloads
- Validates component IDs, types (against `SYMBOL_MAP`), rotations (0/90/180/270), port references, duplicate IDs, and connection target existence
- `findPortOnComponent()` returns `null` on unknown ports (strict, no silent fallback)
- Supports hydraulic, pneumatic, electrical, and master modes

**Missing vs. Reference Projects:**
- No KiCad schematic/PCB file import (python-kicad parses `.kicad_sch`, `.kicad_pcb`, netlist files)
- No SKiDL-style Python DSL for circuit definition
- No round-trip import verification (SKiDL Codegen checks connectivity preservation)

**Gap Severity:** HIGH — users cannot import existing KiCad/Eeschema designs

**Recommendation:** Build a KiCad netlist import pipeline (similar to python-kicad) that converts KiCad netlists to Fluidsim-Linux `CircuitData`, with round-trip connectivity verification

### 2.2 Net Connectivity

**Fluidsim-Linux Current State:**
- `electricalSolver.ts` uses Union-Find data structure for net connectivity analysis
- `networkSolver.ts` builds port-to-net mappings for hydraulic/pneumatic networks
- `validator.ts` performs bidirectional edge checks and O(V+E) connectivity analysis
- `findPortOnComponent()` strictly resolves ports, returns `null` on unknown (never falls back to `ports[0]`)

**Missing vs. Reference Projects:**
- No SKiDL-style electrical rule checking (ERC) for pin/net relationships
- No unconnected pin detection beyond basic port usage counting
- No floating net detection for electrical circuits
- No short-circuit detection beyond direct supply-to-ground shorts

### 2.3 MCU Model Validation

**Fluidsim-Linux Current State:**
- `src/engine/mcuEngine.ts` provides MCU step execution with board specs (`MCU_BOARD_SPECS`)
- Supports setup/loop execution model, pin modes, digital/analog I/O, PWM, serial
- MCU state tracked in `SimulationSnapshot.mcuMemory`
- Fault simulation via `faultSimulation.ts`

**Missing vs. Reference Projects:**
- No MCU/SPICE co-simulation validation (MCUSim integrates XSPICE with NGSpice)
- No firmware behavior verification against target MCU reference
- No GPIO/PWM timing accuracy validation
- No interrupt or peripheral model validation

**Gap Severity:** HIGH — no way to prove MCU emulation accuracy

**Recommendation:** Build MCU validation test suite comparing against known firmware behavior (ESP32 GPIO/PWM, Arduino digital I/O, etc.)

### 2.4 Electrical Solver

**Fluidsim-Linux Current State:**
- Nodal analysis solver with Union-Find for net identification
- Supports DC supplies, batteries, AC sources, 3-phase, lamps, resistors, diodes, transistors, op-amps, MOSFETs, IGBTs, relays, fuses, breakers, transformers, buck converters
- Ohm's law verified in tests (`V/R` current calculation)
- Short circuit detection with fuse blowing
- Voltage division in series circuits verified

**Missing vs. Reference Projects:**
- No reference-output comparison against ngspice or Xyce (RSpice strategy)
- No tolerance-based regression testing
- No convergence failure detection for nonlinear circuits
- No AC frequency sweep validation
- No transient analysis verification

### 2.5 Co-Simulation

**Fluidsim-Linux Current State:**
- Multi-domain support: hydraulic, pneumatic, electrical, digital in `SimMode`
- `SimulationSnapshot` unifies state across all domains
- Fixed-timestep accumulator in `useSimulation` with exact 0.5x, 1x, 2x, 4x speeds
- PLC engine (`plcEngine.ts`) for ladder logic
- Digital logic components alongside analog

**Missing vs. Reference Projects:**
- No event ordering verification between digital and analog domains
- No timing synchronization validation (MCUSim's MCU/SPICE coupling)
- No feedback loop stability analysis
- No co-simulation step-size sensitivity testing

**Gap Severity:** MEDIUM — multi-domain exists but co-simulation correctness is unproven

**Recommendation:** Build co-simulation tests verifying event ordering, timing, and feedback between digital logic and electrical solver

### 2.6 Component Models

**Fluidsim-Linux Current State:**
- `src/symbols/catalog.ts` defines ~150+ component types with ports, defaults, domains
- `efficiencySystem.ts` provides component efficiency modeling with realism config
- `faultSimulation.ts` provides fault modes: none, open_circuit, short_circuit, stuck, blocked, leak
- Each symbol has `meta` with spec, wiring, sensing documentation

**Missing vs. Reference Projects:**
- No documented model limitations or parameter ranges
- No tolerance analysis for component parameters
- No temperature derating models
- No aging/wear models

**Gap Severity:** MEDIUM — component models exist but limitations are undocumented
## 3. Prioritized Recommendations

### Phase 1: Critical (Weeks 1-4)

| # | Recommendation | Reference | Effort |
|---|---------------|-----------|--------|
| 1 | Build reference test suite: voltage divider, RC charging, diode circuit, full adder truth table | RSpice | Medium |
| 2 | Implement convergence failure detection and solver divergence warnings | RSpice | Medium |
| 3 | Add CI integration for automated test runs | EoSim | Low |
| 4 | Document component model parameters, limitations, tolerances | RSpice, SKiDL | Low |

### Phase 2: Important (Weeks 5-8)

| # | Recommendation | Reference | Effort |
|---|---------------|-----------|--------|
| 5 | Implement SKiDL-style ERC: unconnected pins, floating outputs, multiple drivers | SKiDL | Medium |
| 6 | Build MCU validation test suite (GPIO, PWM timing accuracy) | MCUSim | High |
| 7 | Add co-simulation event ordering and timing tests | MCUSim, EoSim | Medium |
| 8 | Implement regression snapshot comparison | RSpice | Medium |

### Phase 3: Strategic (Weeks 9-12)

| # | Recommendation | Reference | Effort |
|---|---------------|-----------|--------|
| 9 | Build KiCad netlist import pipeline with round-trip verification | python-kicad, SKiDL Codegen | High |
| 10 | Add tolerance-based regression suites with ngspice/Xyce reference comparison | RSpice | High |

---

**Recommendation:** Document model parameters, limitations, and tolerance ranges for each component type

### 2.7 Regression Testing

**Fluidsim-Linux Current State:**
## 4. Comparison with Reference Projects

### RSpice (GitHub: JaimeHW/RSpice)
**Domain:** Rust · Analog and mixed-signal simulation  
**Validation Architecture:** Compares simulation results against ngspice and Xyce reference outputs; uses independent Verilog simulators; runs regression suites with tolerances  
**Test Harness:** Reference-output comparison with justified tolerances; regression suites  
**Fluidsim Gap:** No external reference comparison; solver accuracy is unproven  
**Action:** Build reference test suite with hand-calculated and SPICE reference outputs

### SKiDL (GitHub: devbisme/skidl)
**Domain:** Python · MIT license  
**Validation Architecture:** Circuit connectivity representation, pin/net relationships, electrical rule checking (ERC)  
**Test Harness:** Connectivity validation before simulation  
**Fluidsim Gap:** No ERC; basic connectivity but no electrical rule validation  
**Action:** Implement ERC rules for unconnected pins, floating outputs, multiple drivers

### python-kicad (GitHub: esophagoose/python-kicad)
**Domain:** Python · MIT license  
**Validation Architecture:** Parser for KiCad schematic, PCB, and exported netlist files  
**Test Harness:** Import pipeline testing  
**Fluidsim Gap:** No KiCad import pipeline  
**Action:** Build KiCad netlist → CircuitData converter

### MCUSim (GitHub: mcusim/MCUSim)
**Domain:** Archived · C/C++ · GPL-3.0  
**Validation Architecture:** XSPICE library integrating microcontrollers with NGSpice (MCU/SPICE coupling)  
**Test Harness:** Co-simulation validation  
**Fluidsim Gap:** No co-simulation validation between MCU firmware and electrical solver  
**Action:** Build MCU firmware validation tests with known expected behavior

### EoSim (GitHub: embeddedos-org/eosim)
**Domain:** Embedded platform simulation  
**Validation Architecture:** Scenario testing and CI-oriented validation  
**Test Harness:** CI integration, platform definitions, test organization  
## 5. Conclusion

Fluidsim-Linux has strong foundational validation (schema, port resolution, cross-domain faults, deterministic timing) but lacks the reference-output comparison, ERC, import pipeline, and co-simulation validation that make the reference projects trustworthy for engineering use. The highest-impact improvements are:

1. **Reference test suite** (RSpice pattern) — proves solver accuracy
2. **ERC implementation** (SKiDL pattern) — catches connection errors before simulation
3. **KiCad import pipeline** (python-kicad pattern) — enables real-world design import
4. **CI integration** (EoSim pattern) — prevents regressions

Start with Phase 1 items to establish a validation baseline, then progress to import and co-simulation validation.

---
**Fluidsim Gap:** No CI integration; tests not organized by scenario/platform  
**Action:** Add GitHub Actions CI for automated test execution

### SKiDL Codegen (GitHub: freudenthal/skidl-codegen)
**Domain:** KiCad-to-SKiDL conversion  
**Validation Architecture:** Round-trip conversion checking pin/net connectivity preservation  
**Test Harness:** Connectivity preservation verification  
**Fluidsim Gap:** No round-trip import verification  
**Action:** Verify connectivity preservation after KiCad import

---
- Vitest tests in `src/__tests__/`
- `electricalSolver.test.ts`: Ohm's law, voltage division, short circuits, digital logic, sensors
- `schemaAndHistory.test.ts`: schema validation, port resolution, timing accumulator, undo/redo
- Other tests: PLC engine, wire layers, component tags, parametric geometry

**Missing vs. Reference Projects:**
- No regression suite with reference outputs and tolerances (RSpice strategy)
- No CI integration for automated regression runs
- No baseline snapshot comparison
- No performance regression tracking

**Gap Severity:** HIGH — no regression safety net for solver changes

**Recommendation:** Build regression test suite with reference outputs and tolerances for all solver domains

### 2.8 Failure Handling

**Fluidsim-Linux Current State:**
- `detectConnectionFault()` flags cross-domain wiring (fluid to electrical) and medium mismatch (hydraulic to pneumatic)
- `validateCircuit()` flags disconnected sources, floating actuators, unwired valves
- Short circuit detection trips fuses
- Component fault modes: open_circuit, short_circuit, stuck, blocked, leak
- `findPortOnComponent()` returns null on unknown ports (no silent fallback)

**Missing vs. Reference Projects:**
- No convergence failure detection for nonlinear solver
- No unsupported model detection with graceful degradation
- No solver divergence warnings
- No numerical instability detection

**Gap Severity:** MEDIUM — basic fault detection exists but solver-level failures unhandled

**Recommendation:** Add convergence failure detection, solver divergence warnings, and graceful degradation for unsupported models

---
**Gap Severity:** HIGH — cannot prove electrical results match reference simulators

**Recommendation:** Build reference test suite comparing against hand-calculated results and ngspice/Xyce outputs with justified tolerances (voltage divider, RC charging, diode circuits, full adder truth tables)

---
**Gap Severity:** MEDIUM — basic connectivity exists but ERC is missing

**Recommendation:** Implement SKiDL-style ERC rules: unconnected input pins, floating outputs, multiple drivers on a net, etc.

---