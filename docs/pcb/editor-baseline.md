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
| Place, duplicate, delete, undo/redo | No direct editor controls | Missing |
| Manual track, via, zone and board-outline editing | No direct editor controls | Missing |

Click selects a footprint; Shift-click adds footprints to the selection; dragging any selected footprint moves the group on the grid in create mode. The create view exposes nudge and rotation buttons. Double-click, keyboard shortcuts and right-click have no PCB-specific editing action. Imported boards are inspection-only. The visible 4/5 “Place Parts / Route & Vias” step labels still overstate the available interaction.

## Data and persistence

`PcbLayoutResult` holds board config in millimeters, footprints and absolute pad positions, nets, two copper layers of traces, vias, mounting holes and a derived DRC report. Generated boards come from schematic components and connections. Package and placement overrides live only in `PcbWorkbenchModal` state. `FluidSimProject` stores circuit, PLC, CAD and telemetry nodes, but no PCB document. Consequently PCB adjustments do not survive closing and reopening the workspace.

Phase 1 has a versioned document envelope, `.prj` archive round-trip validation and editor state restoration for generated boards. A browser test verifies nudge, drag and close/reopen. Board settings, footprint package choices, nudges and rotation are written into the active project document. Full browser export/import remains to be tested. Direct placement of new footprints and the remaining editing commands belong to Phase 2.

## Built-in 24 V logic circuit coverage

The generated footprint model includes all pins on built-in logic gates, including outputs, retains all 25 ports on the Arduino catalog symbol, and gives shared `rail_24v` / `rail_0v` symbols four terminal pads connected to one routed bus net each. The `24V Interlock & AND Logic` preset is a supported review-board example with zero unmapped wires, 100% routed completion, and zero internal DRC errors. KiCad CLI 10.0.8 reports zero violations, unconnected pads, and footprint errors for its portable project. The footprint dimensions and pin mapping remain estimates; use manufacturer-verified packages before fabrication.
