# Reference Machine — Hydraulic Press with Pneumatic Clamp

**Branch:** `feat/reference-press-clamp-machine`  
**Initial base:** `feat/merge-fluidsim-linux-new`  
**Phase:** 7 — Cross-domain system integration  
**Status:** Specification only; no reference circuit or simulation behavior changes are included in this commit.

## Goal

Create one deterministic, reusable reference machine that demonstrates MechaSim's hydraulic, pneumatic, mechanical, electrical, and PLC subsystems operating together.

The repository already has press/clamp-related preset material (including `hyd_timer_counter_press`, `ef_sw_clamp`, and `mcu_hydraulic_lcd_press`). Inspect and reuse valid components and patterns before adding a new preset; do not duplicate a preset under a new name without a clear need.

## Reference machine architecture

### Hydraulic press

- Hydraulic power unit: reservoir, pump, pressure relief, and required return path.
- Double-acting press cylinder with a defined load and stroke.
- Directional valve with explicit center behavior and de-energized state.
- Pressure sensing and upper/lower position feedback.
- Pressure and flow signals available for expected-value checks.

### Pneumatic clamp

- Compressed-air source and required preparation / pressure regulation components supported by the catalog.
- Clamp actuator, directional valve, and explicit default/de-energized behavior.
- Clamp engaged/released confirmation sensors.
- Clamp pressure or supply-health diagnostic where supported.

### Mechanical behavior

- Defined masses, loads, friction, stroke, and end stops.
- Expected force, velocity, displacement, and cycle timing ranges.
- No artificial solver scaling; reference expectations must trace back to documented units and equations.

## Scope

- Build a saved circuit preset or fixture representing the combined machine.
- Keep hydraulic and pneumatic supplies distinct and label pressure units.
- Connect solenoid actuators through the supported electrical/valve coupling path.
- Add deterministic simulation tests for isolated subsystems and the combined reference.
- Check hydraulic pressure/flow conservation and cylinder displacement under load.
- Check pneumatic clamp state and pressure/flow response.
- Add sensor states that can be consumed by the PLC integration branch.
- Document initial conditions, component parameters, and expected state/time/pressure ranges.
- Add fault-injection hooks or test fixtures for low hydraulic pressure, low air pressure, stuck/missing clamp feedback, stuck press sensor, and supply loss.

## Acceptance criteria

1. The reference machine opens from a clean checkout and validates with no broken ports.
2. The clamp reaches its commanded state before the press descent is permitted by the expected sequence contract.
3. The press extends and retracts under documented load and returns to a known home state.
4. Pressure, flow, force, and displacement remain within documented ranges for the reference setup.
5. Hydraulic and pneumatic domains remain distinct and conserve their modeled flows/pressures according to their respective solvers.
6. Sensor outputs are deterministic and usable by the PLC/control branch.
7. Fault fixtures produce observable and repeatable outcomes.
8. The preset saves and reloads without changing topology or critical parameters.
9. Node 22/24 typecheck, focused fluid/mechanical tests, full Vitest, and production build pass.

## Non-goals

- Claiming industrial press certification or a safety-rated design.
- Adding new general-purpose hydraulic/pneumatic solvers.
- Transistor-level driver verification (SPICE branch).
- Fabrication design (PCB branch).

## Contributor handoff

Work only on this branch. First audit and reuse the existing press/clamp presets. Keep machine geometry and expected test values documented so the PLC and Phase 7 integration contributors can consume the same fixture. Open the PR against `feat/merge-fluidsim-linux-new`.
