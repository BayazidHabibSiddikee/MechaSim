# Electrical — Solenoid Driver System-Level Model

**Branch:** `feat/electrical-solenoid-driver-model`  
**Initial base:** `feat/merge-fluidsim-linux-new`  
**Phase:** 7 — Cross-domain system integration  
**Status:** Specification only; no electrical solver behavior changes are included in this commit.

## Goal

Verify the system-level electrical path from PLC output and 24 V supply through the driver switch and solenoid coil to the hydraulic/pneumatic valve actuator.

This branch owns the main electrical solver / component-coupling behavior. The SPICE branch owns transistor-level analysis. The two results should be compared where equivalent assumptions exist, but neither solver should silently replace the other.

## Scope

- Audit the currently supported symbols, ports, and electrical-solver semantics for the selected driver path before adding new component types.
- Define the reference topology: protected 24 V rail, return path, logic/control input, switching device or supported driver abstraction, solenoid coil load, and flyback path where modeled.
- Validate complete supply and return continuity; a high-side voltage alone must not energize a load.
- Validate coil current, voltage drop, switching state, and fault detection with explicit resistance and inductance assumptions.
- Trace PLC output state to the electrical driver and then to the intended solenoid valve state.
- Add regression cases for open coil, shorted load, missing ground, missing 24 V, stuck-on control, and loss of control power.
- Compare relevant steady-state and transient expectations with the SPICE reference deck. Document where the lumped electrical solver does not model transistor switching dynamics.
- Keep solver state deterministic across start, stop, reset, and repeated simulation runs.

## Engineering constraints

- Do not duplicate the SPICE MNA solver inside `electricalSolver.ts`.
- Do not silently introduce an ideal MOSFET model and claim semiconductor-level accuracy.
- If the electrical solver uses a relay/ideal switch abstraction, name and document that abstraction clearly.
- A simulated E-stop is not a certified safety function. Do not describe the result as suitable for direct real-machine control.
- Preserve electrical return-path continuity and existing current-isolation semantics.

## Acceptance criteria

1. The selected electrical topology has an explicit complete supply and return path.
2. PLC output changes only the intended driver/coil state.
3. Open circuit, short circuit, missing ground, and supply-loss cases are detected.
4. The valve/actuator coupling responds to the driver state without double actuation.
5. Repeated run/stop/reset cycles do not preserve stale energized outputs.
6. Reference tests are reproducible and carry explicit units and component assumptions.
7. SPICE comparison is documented with matching parameters and known model differences.
8. Node 22/24 typecheck, electrical reference tests, full Vitest, and production build pass.

## Non-goals

- Full semiconductor SPICE fidelity in the electrical solver.
- PCB layout and manufacturing exports.
- Replacing the PLC scan engine.
- Real-world E-stop certification.

## Contributor handoff

Work only on this branch. Check actual symbol and solver support before deciding whether a new component is necessary. Keep the driver abstraction consistent with the SPICE and PCB reference circuit: same voltage, coil parameters, designator, and net names where practical. Open the PR against `feat/merge-fluidsim-linux-new`.
