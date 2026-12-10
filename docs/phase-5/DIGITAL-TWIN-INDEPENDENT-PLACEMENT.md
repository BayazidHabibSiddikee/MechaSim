# Phase 5B — Independent 3D Physical Placement

**Branch:** `feat/phase-5-digital-twin-placement`  
**Initial base:** `feat/merge-fluidsim-linux-new`  
**Phase:** 5 — Native Linux Distribution & CAD-Integrated 3D Digital Twin  
**Status:** Unstarted; this branch currently contains the task specification only.

## Goal

Allow users to position and orient physical components independently in the 3D Digital Twin without changing the 2D schematic layout, electrical/fluid connections, or simulation topology.

The synchronized `2D | Split | 3D` viewport, procedural component models, port anchors, hose routing, and collision diagnostics are already listed as complete in Phase 5. This branch covers the missing independent 3D placement workflow only.

## Scope

- Define a persistent 3D transform model for each component (position, rotation, and only the scale controls that are physically meaningful).
- Keep 3D transforms separate from the existing 2D schematic coordinates and rotation fields.
- Add 3D translate/rotate gizmos with clear axis and unit conventions.
- Preserve sensible initial 3D placement for existing circuits; migration/default behavior must be deterministic.
- Ensure transform edits do not change schematic wires, port IDs, solver connectivity, or component properties.
- Persist transforms through circuit save/load, duplicate/copy, undo/redo, and component deletion.
- Integrate placement with existing 3D port anchors, hose routing, and collision diagnostics.
- Handle invalid, missing, or out-of-range transform values safely.

## Engineering constraints

- Document the world coordinate system, units, origin, and rotation convention.
- Never mutate 2D `x`, `y`, or schematic rotation as a side effect of 3D manipulation.
- Preserve compatibility with circuit files that do not yet contain 3D transform metadata.
- Avoid expensive geometry regeneration on every pointer movement; keep gizmo interaction responsive on modest hardware.
- Do not implement CAD mesh import in this branch; coordinate with `feat/phase-5-cad-assembly-import-export` on the transform/coordinate contract.

## Acceptance criteria

1. Moving or rotating a component in 3D leaves its 2D schematic position and wiring unchanged.
2. 3D transforms survive save/load and are undoable/redoable.
3. Existing circuit files without 3D transform data still render with deterministic default placement.
4. Duplicate, copy/paste, and deletion have documented transform behavior.
5. Existing 3D port anchors, hose routing, and collision checks remain correct after transforms.
6. Invalid transform data is rejected or normalized safely with visible diagnostics where appropriate.
7. Regression tests cover persistence, independence from 2D geometry, and transform math.
8. Node 22 and Node 24 typecheck, full tests, and production build pass.

## Deliverables

- Typed 3D transform schema and migration/default logic.
- 3D placement gizmos and interaction handling.
- Save/load/history integration and tests.
- Updated user documentation.

## Non-goals

- CAD file parsing/import/export.
- Editing the underlying 2D circuit topology in 3D.
- A full CAD constraint solver or B-Rep kernel.

## Contributor handoff

Work only on this branch. Keep the PR focused on 3D placement. Coordinate the transform schema with the CAD import/export contributor before finalizing it. Target `feat/merge-fluidsim-linux-new`; do not merge into `main`.
