# MCU / Hardware Lab — Control Path Validation

**Branch:** `feat/mcu-control-path-validation`  
**Initial base:** `feat/merge-fluidsim-linux-new`  
**Phase:** 7 — Cross-domain system integration (secondary controller path)  
**Status:** Specification only; no MCU behavior changes are included in this commit.

## Goal

Validate the existing MCU simulation and Hardware Lab path as an alternative controller for the reference electro-hydraulic machine, without making MCU work a blocker for the PLC-led integration sprint.

The repository already contains MCU engine/compiler/cycle simulation, a worker, memory inspection, peripheral monitoring, pin mapping, and Hardware Lab UI. This workstream validates their end-to-end consistency and records which execution path is simulated versus actually compiled or flashed.

## Scope

- Audit board definitions and supported MCU families/pin capabilities.
- Verify code compile / build / cycle-simulation / peripheral-state / pin-mapping pipeline using the existing test architecture.
- Verify digital input and output mapping for sensor and solenoid-driver abstractions.
- Test timer/PWM/GPIO state, pin conflicts, invalid pins, unavailable peripherals, and MCU reset behavior for supported boards.
- Verify worker cancellation, repeated builds, memory-inspector snapshots, and peripheral-monitor consistency.
- Build one small MCU-controlled press/clamp sequence fixture as an optional alternative to the PLC program, reusing the same machine I/O contract.
- Ensure MCU and PLC controllers cannot drive the same physical outputs simultaneously unless an explicit arbitration mode is selected and tested.
- Document the difference between simulated firmware execution, generated firmware artifacts, and real hardware flashing.

## Engineering constraints

- Do not claim instruction-cycle or peripheral timing fidelity beyond what the simulator implements and tests.
- Do not silently map unsupported pins or peripherals to a substitute.
- Do not allow worker cancellation or stale results to overwrite a newer build/run state.
- Keep the MCU reference path separate from the PLC baseline test so regressions can be isolated.

## Acceptance criteria

1. At least one supported MCU board compiles and simulates the documented reference sequence.
2. Digital sensor inputs and actuator-driver outputs map to the documented pins.
3. Invalid pins, conflicting assignments, unsupported peripherals, and failed builds produce actionable diagnostics.
4. Reset/rebuild/cancel does not retain stale peripheral or output state.
5. PLC and MCU control sources cannot both command the same outputs unintentionally.
6. The reference machine can be run in PLC mode and MCU mode without duplicating the plant model.
7. Node 22/24 typecheck, MCU tests, full Vitest, and production build pass.

## Non-goals

- Claiming cycle-accurate emulation of every MCU family.
- Automatic flashing of physical equipment from this workstream.
- Making MCU support a prerequisite for the primary PLC-led press/clamp sprint.

## Contributor handoff

Work only on this branch. Reuse the same sensor/actuator contract as the PLC press/clamp sequence. Keep this work secondary and independently reviewable; open the PR against `feat/merge-fluidsim-linux-new` unless the Phase 7 integration owner explicitly stacks it on the reference-machine branch.
