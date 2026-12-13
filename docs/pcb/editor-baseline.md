# PCB Studio preflight baseline

The global header is owned by `App.tsx` and remains mounted when the PCB workspace opens. PCB Studio is the embedded `PcbWorkbenchModal` below it.

## Controls and interactions

| Control | Current behavior | Classification |
| --- | --- | --- |
| Create/import PCB, sample board, link schematic | Loads or generates a layout | Working |
| Footprint package, arrow nudges, 90° rotate | Updates the active project's PCB document | Working for generated boards |
| Board width, height, routing settings | Regenerates the layout | Partial: no saved PCB document |
| Footprint click, net click, DRC marker click | Selects an item or highlights a net | Working for inspection |
| Copper/silkscreen/via/grid switches and zoom | Changes visibility or viewport | Working |
| Gerber, KiCad PCB and report downloads | Produces artifacts from current layout | Working for supported geometry; fabrication needs independent validation |
| Drag a footprint | Snaps its position to the board grid and saves it | Working for generated boards |
| Shift-click and drag a group of footprints | Moves the selected group together on the board grid | Working for generated boards |
| Add a supported electronic symbol from PCB Studio | Adds it to the source schematic and generates a PCB footprint | Working; package geometry is an estimate |
| Duplicate or remove selected parts | Updates the source schematic, PCB footprint list, connected wires, and selection | Working in create mode |
| Undo/redo schematic edits from PCB Studio | Keyboard shortcuts and visible in-modal history controls | Working; placement-specific history remains local to the board document |
| Place new parts from a footprint library | No direct editor controls | Missing |
| Manual track, via, zone and board-outline editing | No direct editor controls | Missing |

Click selects a footprint; Shift-click adds footprints to the selection; dragging any selected footprint moves the group on the grid in create mode. The create view exposes a limited set of source schematic symbols, nudge, rotation, duplicate, remove, and undo/redo controls. Added symbols remain part of the source schematic; their generated package geometry is an estimate. Removing a part also removes its schematic wires and is undoable. Imported boards are inspection-only. Users still cannot select verified manufacturer footprints from a library or manually edit the board outline, vias, or copper zones.

## Data and persistence

`PcbLayoutResult` holds board config in millimeters, footprints and absolute pad positions, nets, two copper layers of traces, vias, mounting holes and a derived DRC report. Generated boards come from schematic components and connections. Package and placement overrides live only in `PcbWorkbenchModal` state. `FluidSimProject` stores circuit, PLC, CAD and telemetry nodes, but no PCB document. Consequently PCB adjustments do not survive closing and reopening the workspace.

Phase 1 has a versioned document envelope, `.prj` archive round-trip validation and editor state restoration for generated boards. A browser test verifies nudge, drag and close/reopen. Board settings, footprint package choices, nudges and rotation are written into the active project document. Full browser export/import remains to be tested. Direct placement of new footprints and the remaining editing commands belong to Phase 2.
