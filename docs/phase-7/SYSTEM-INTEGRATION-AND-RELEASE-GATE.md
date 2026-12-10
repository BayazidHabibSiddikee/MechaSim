# Phase 7 — Cross-Domain System Integration and Release Gate

**Branch:** `feat/phase-7-system-integration`  
**Initial base:** `feat/merge-fluidsim-linux-new`  
**Status:** Planning branch only; implementation is blocked until Phase 5 and Phase 6 features have been integrated.

## Goal

Prove that MechaSim works as one engineering environment, not merely as a set of individually passing modules. Phase 7 validates the full electro-hydraulic control workflow and prepares a traceable release candidate.

This phase adds integration and acceptance evidence. It should not become a catch-all for new features.

## Dependencies

- Phase 5: native Linux packaging, independent 3D placement, and CAD mesh import/export.
- Phase 6: shared PLC workspace, controller-scoped I/O mapping, physical force overrides, physical scan telemetry, and PLC integration validation.
- Existing electrical/SPICE/PCB work must be brought to the same agreed integration baseline before final release validation.

Do not begin final end-to-end acceptance on a branch that does not include the approved Phase 5 and Phase 6 results. Rebase or retarget this branch when those feature stacks have been integrated.

## Scope

### Reference engineering project

Create or maintain one small, deterministic reference project representing an electro-hydraulic control system:

- hydraulic power source, directional valve, and loaded actuator;
- electrical supply, protection, and solenoid control;
- a physical PLC with sensors and actuators, with a virtual PLC alternative for a schematic without physical PLC hardware;
- linked 2D schematic and 3D Digital Twin representation;
- optional imported CAD mesh for physical context, kept separate from simulation topology.

The reference project must include setup instructions and documented expected behavior. Avoid oversized assets that make the repository or CI unnecessarily heavy.

### Cross-domain validation

- Verify electrical solenoid states drive the intended hydraulic valve states.
- Verify PLC inputs and outputs produce expected control sequences.
- Verify hydraulic pressure/flow and mechanical displacement respond consistently to those control sequences.
- Verify power loss and fail-safe behavior across the electrical, PLC, and plant layers.
- Verify 2D topology and 3D transforms remain independent while the Digital Twin stays synchronized with simulation state.
- Verify imported meshes do not alter simulation results.
- Verify the reference project can be saved, reopened, and reproduced.

### Release evidence

- Add a deterministic end-to-end regression suite for the reference project.
- Record known limitations and any unsupported model behavior; do not label simplified models as fully validated physical behavior.
- Define a modest performance baseline for startup, simulation responsiveness, and memory usage on a documented reference machine.
- Verify native Linux artifacts and web build from the same approved source revision.
- Consolidate installation, user, engineering, and contributor documentation.
- Produce a release checklist with exact commit SHA, CI run links, tested OS/architecture, artifact checksums, and known issues.

## Acceptance criteria

1. The reference project runs from a clean checkout and reproduces expected state transitions.
2. Electrical, PLC, hydraulic, and mechanical outputs agree with documented expected behavior within stated tolerances.
3. Power loss, STOP, RESET, and fail-safe paths never leave unintended outputs energized.
4. 2D circuit connectivity is unchanged by 3D placement or CAD mesh import.
5. Save/load and the packaged Linux application preserve the reference project.
6. Node 22 and Node 24 typecheck, test, and build pass on the final integrated commit.
7. E2E tests pass on the approved release candidate; native artifacts are smoke-tested on the documented Linux target.
8. Release notes disclose limitations and the exact tested build identity.

## Non-goals

- Adding new solver physics during the release gate unless a reproducible defect blocks acceptance.
- Turning imported meshes into editable parametric CAD.
- Claiming safety certification or suitability for direct control of real machinery.
- Merging any PR automatically.

## Contributor handoff

Keep this branch as the final integration gate. It is intentionally not ready for implementation until Phase 5 and Phase 6 are integrated. When dependencies are ready, update the branch to their combined head, execute the acceptance matrix, and open a reviewable PR against the agreed integration branch. Do not merge into `main` without explicit maintainer approval.
