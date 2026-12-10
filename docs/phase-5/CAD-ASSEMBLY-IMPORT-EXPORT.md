# Phase 5C — CAD Assembly Mesh Import and Export

**Branch:** `feat/phase-5-cad-assembly-import-export`  
**Initial base:** `feat/merge-fluidsim-linux-new`  
**Phase:** 5 — Native Linux Distribution & CAD-Integrated 3D Digital Twin  
**Status:** Unstarted; this branch currently contains the task specification only.

## Goal

Allow users to bring external CAD assembly meshes into the 3D Digital Twin and export supported mesh formats without attempting to build a full browser-based parametric/B-rep CAD kernel.

## Scope

- Support native GLB/GLTF assembly import.
- Support the committed export formats in the product backlog: STL and GLTF.
- Preserve assembly hierarchy and useful node/object names where the source format provides them.
- Define mesh unit, origin, axis, scale, and material handling; make conversions explicit and predictable.
- Provide clear import errors for unsupported extensions, malformed files, missing resources, invalid meshes, and resource-limit violations.
- Keep imported CAD geometry separate from schematic component identity and simulation state.
- Connect imported mesh transforms to the independent 3D placement contract from `feat/phase-5-digital-twin-placement`.
- Investigate an optional headless FreeCAD `STEP → GLB` conversion pipeline. Treat it as an optional adapter, not a required dependency for browser import.
- Document unsupported CAD semantics and mesh-fidelity limits.

## Engineering constraints

- This is mesh visualization/interchange, not native parametric CAD editing.
- Do not infer hydraulic, electrical, mechanical, or PLC connectivity from a mesh.
- Do not execute content from imported files.
- Avoid unbounded memory use: define sensible file-size, triangle-count, and texture limits with recoverable errors.
- Sanitize file names and avoid writing imported files to arbitrary filesystem locations.
- Do not make FreeCAD or another external CAD executable mandatory for GLB/GLTF workflows.
- Coordinate 3D coordinate conventions with the independent placement branch before locking transform semantics.

## Acceptance criteria

1. GLB and GLTF files import with documented unit/axis behavior.
2. Supported imported assemblies retain useful hierarchy and transforms.
3. STL and GLTF export produce valid files for a representative assembly.
4. Missing textures, unsupported extensions, corrupt files, and oversized meshes fail gracefully.
5. Imported CAD meshes do not silently alter circuit wiring or solver behavior.
6. Save/load preserves imported asset references or embeds assets according to an explicit documented strategy.
7. Optional STEP conversion reports missing FreeCAD or conversion failure clearly and does not break the core app.
8. Regression tests cover import validation, transform preservation, export structure, and resource limits.
9. Node 22 and Node 24 typecheck, full tests, and production build pass.

## Deliverables

- Mesh import/export pipeline and typed asset metadata.
- UI entry point and actionable import/export diagnostics.
- Optional, isolated STEP conversion adapter if feasible.
- Test fixtures that are small and license-safe.
- User documentation describing supported formats and limitations.

## Non-goals

- Full B-rep/feature-tree editing.
- Automatic conversion of mesh geometry into solver components.
- Guaranteeing manufacturing-grade STEP fidelity through a mesh conversion path.

## Contributor handoff

Work only on this branch. Coordinate the 3D transform schema with the placement contributor. For integration, open the PR against `feat/phase-5-digital-twin-placement` after the transform contract is agreed, or target `feat/merge-fluidsim-linux-new` and explicitly document how the placement dependency is handled. Do not merge into `main`.
