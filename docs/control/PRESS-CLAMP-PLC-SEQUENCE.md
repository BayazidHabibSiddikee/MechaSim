# Control Integration — Press / Clamp PLC Sequence

**Branch:** `feat/electrohydraulic-control-integration`  
**Initial base:** `feat/shared-plc-runtime`  
**Dependencies:** shared PLC runtime (PR #6), controller-scoped I/O mapping workstream, and reference machine fixture  
**Status:** Specification only; no sequence implementation changes are included in this commit.

## Goal

Implement and validate the deterministic PLC sequence that coordinates pneumatic clamping and hydraulic pressing, with sensor feedback, interlocks, emergency-stop handling, and deliberate recovery.

## Required sequence

1. **IDLE / READY** — outputs are in the documented de-energized state; verify supplies and home sensors.
2. **CLAMP** — command the pneumatic clamp and wait for the clamp-engaged confirmation.
3. **PRESS DOWN** — permit press extension only after clamp confirmation and all permissives are true.
4. **PRESS BOTTOM / DWELL** — detect the bottom position and run a bounded dwell timer.
5. **PRESS RETRACT** — remove the down command and command retraction.
6. **PRESS HOME CONFIRMED** — require the upper/home sensor before releasing the clamp.
7. **CLAMP RELEASE** — command release and wait for release confirmation.
8. **CYCLE COMPLETE** — return to IDLE only after all expected feedback is consistent.

Add bounded timeouts for clamp engagement/release, press extension/retraction, and dwell. Timeout must enter a latched fault state rather than continuing the cycle.

## Safety / fault handling

- Emergency stop immediately removes motion commands and drives each simulated actuator to its explicitly documented safe state.
- The hydraulic press must not continue a down command after E-stop, loss of control power, failed permissive, or invalid PLC scan.
- Clamp E-stop behavior must be explicitly documented for the reference machine. Do not assume that releasing a clamp is always safe; select the simulated default based on the reference hazard assumptions and keep it consistent with the chosen valve/cylinder configuration.
- E-stop reset must require a deliberate manual re-arm. No automatic restart after power restoration or fault clearance.
- A missing, contradictory, or stuck sensor must block the next state and enter a diagnostic fault.
- STOP, RESET, power loss, invalid program, and fail-safe scan rejection must not leave stale energized outputs.
- This simulation logic is not a safety-rated PLC program and does not certify an actual press or clamp.

## Scope

- Define a stable I/O map for all permissives, end-position sensors, clamp feedback, pressure-ready signals, E-stop input, and solenoid commands.
- Implement the sequence using the shared PLC runtime and supported ladder instructions.
- Add clear state, timer, fault, and diagnostic names for the watch console and report.
- Verify scan order and timer semantics under the committed PLC scan path.
- Test normal cycle, sensor timeout, missing pressure, E-stop at each motion state, PLC STOP/RESET, power loss, and recovery.
- Coordinate the sequence with the reference machine preset; do not embed hardware-specific assumptions in generic runtime code.

## Acceptance criteria

1. The press cannot descend until clamp-engaged feedback is true.
2. The clamp cannot release until the press home feedback is true, except for the explicitly defined E-stop safe-state policy.
3. Every movement state has a bounded timeout and a deterministic latched fault transition.
4. E-stop removes motion commands and blocks restart until manual re-arm.
5. Power loss / STOP / RESET produce documented valve and actuator states with no stale output.
6. A full clamp → press → dwell → retract → release cycle completes deterministically.
7. Every named fault case is covered by regression tests.
8. Node 22/24 typecheck, PLC/electrical tests, full Vitest, and production build pass.

## Non-goals

- Safety certification or direct hardware control.
- Changing general PLC instruction semantics unless a specific defect is demonstrated.
- Duplicating electrical driver behavior from the electrical model branch.

## Contributor handoff

Work only on this branch. Keep the sequence reusable and keep machine-specific I/O definitions in the example/fixture layer where possible. It is initially based on the PR #6 PLC runtime; integrate with the reference machine fixture through the Phase 7 branch after the I/O and naming contracts are agreed.
