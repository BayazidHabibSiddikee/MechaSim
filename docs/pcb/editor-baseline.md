# PCB Studio capability baseline

Checked against application commit `018fca0` on 2026-12-14. Repository `main` is now `ddf2ea2`; only documentation changed after that application baseline. This is an in-app PCB editor and verification workflow with explicit fabrication limits; it should not be described as a full KiCad replacement.

## Current design and validation workflow

| Capability | Current behavior | Boundary |
| --- | --- | --- |
| Create a board from the active schematic or inspect an imported KiCad board | Generates a layout or loads a board for inspection | Imported boards are inspection-only. |
| Place and refine generated footprints | Drag, group-move, nudge, rotate, choose supported package styles, and set exact coordinates | Generated package dimensions and pin maps remain estimates. |
| Edit the source schematic from PCB Studio | Add supported electronic symbols, duplicate or remove selected parts; connected schematic wires are updated with the part | Available in create mode; package geometry remains estimated; undo/redo is available. |
| Route copper | Start a route between pads on the same net, select a copper layer, and add waypoints | This is guided same-net routing; there is no unrestricted cross-net route or manual via placement. |
| Inspect connectivity and DRC | Highlights nets and markers; checks geometric DRC and schematic/net-name consistency | A name-level match does not prove copper continuity. Disconnected copper blocks fabrication export. |
| Export a portable KiCad review project | Downloads the board, project and local footprint definitions | Generated packages are estimates, so this supports review/editing in KiCad, not manufacturing. |
| Export Gerber | Export is blocked for estimated/unverified footprints | Keep blocked until manufacturer package geometry and pin mapping are verified and independent CAM validation passes. |

Additional editor limitations: direct placement from a verified footprint
library, manual via placement, copper zones, and board-outline editing are not
available in the current main build. Board generation/settings and editor state
have project persistence, but project round-trip and upgrade behavior still
need release acceptance checks.

## Evidence already in CI

The browser suite in the current main CI exercises board creation, footprint
placement and persistence, manual same-net routing, waypoint routing,
connectivity warnings, Gerber export blocking, and portable KiCad project
download. The latest integrated main CI run is [49195620227](https://github.com/BayazidHabibSiddikee/MechaSim/actions/runs/49195620227), with the PCB editing additions from PR #64.

The repository includes KiCad CLI 10.0.8 validation evidence for selected
generated review fixtures: zero DRC violations, unconnected pads, and footprint
errors in those fixtures. This does not generalize to arbitrary user boards,
manufacturer package correctness, external CAM inspection, or fabrication
readiness.

## Safe next engineering steps

1. Add a verified footprint library with manufacturer links and pin mappings;
   do not turn estimated packages into Gerber-eligible geometry.
2. Add persisted board-document editing for direct component placement,
   board outlines, vias, and copper zones.
3. Expand routing and electrical connectivity checks, then test with KiCad CLI
   and a separate CAM viewer before enabling fabrication export.
4. Test project save/export/import and recovery through the packaged desktop app.
