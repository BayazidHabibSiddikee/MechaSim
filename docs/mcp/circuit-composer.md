# MCP circuit composer

Run `npm ci` and then `npm run mcp:serve` from the repository root to start the
MechaSim MCP server over stdio. Configure an MCP client to launch that command.

AI clients can discover and load a built-in design with `list_circuit_examples`
and `load_circuit_example`. The latter replaces the current draft with a
schema-validated template while preserving its component geometry, properties,
and wire routing. Use `validate_circuit` and `export_circuit` before importing
the resulting `.ct` file into the workbench.

The circuit draft tools are stateful within one server session:

1. `list_components` to discover component types and port labels. The response
   reports the full filtered `total`; request further pages with `limit` (up to
   100) and `offset`, following `nextOffset` while `hasMore` is true.
2. `start_circuit` with a name and domain mode.
3. `add_component` to place each symbol with coordinates and optional property overrides.
4. `connect_components` to wire valid ports. Invalid edits leave the draft unchanged.
5. `export_circuit` to receive a validated `.ct` file name and contents.

The local MCP boundary caps each circuit at 500 components and 1,000
connections. `validate_circuit`, `run_simulation`, and
`run_erc_and_coverage` reject malformed or oversized input before invoking
engineering logic. Simulation uses the engine's fixed 20 ms timestep;
`stepMs` may be omitted or set to 20, and other values are rejected. The
requested duration defaults to 500 ms and is clamped to 10–10,000 ms. The
engine advances only whole 20 ms steps, so results include
`simulatedDurationMs` to distinguish actual simulated time from the clamped
request. MCP schematic ERC is not PCB geometric DRC or fabrication approval.

Save the returned `contents` as the returned `fileName`, then use MechaSim's
**File → Open File** command to load it. The MCP server does not directly control
an open desktop window or write arbitrary files. The user remains in control of
which generated circuit is imported.

For a demonstration, start an electrical draft, place `dc_supply`, `lamp`, and
`ground` components, connect `+ → A`, `K → G`, and `- → G`, then export and open
the `.ct` file. Validate the visible schematic and simulation before describing
the result as a working engineering circuit.

## Reproducible demo recording

For a prepared MCP workflow, run `npx tsx scripts/record-mcp-demo.ts
/absolute/path/to/demo.mp4` after installing dependencies and Playwright
Chromium. It makes actual MCP stdio calls, imports the exported circuit, and
runs the simulation.

For a live AI-assisted recording, configure the Codex CLI in `PATH` (or set
`CODEX_CLI`) and run `npm run record:ai-demo -- docs/ai-assisted-circuit-demo.mp4`.
It starts a real Codex session against the local MechaSim MCP server, records
the calls and app import, then runs the circuit. The video is time-lapsed and
its overlay is part of the recording, not the app UI. It is a browser recording,
not a signed desktop installer or an independent circuit-accuracy claim.

For a live AI-assisted six-cylinder session, configure the Codex CLI and run
`npm run record:ai-six-cylinder-demo --
docs/ai-assisted-six-cylinder-codex-demo.mp4`. Codex selects the MTE 3205
example through the local MCP tools, validates and exports its 61 components
and 94 connections, and the recorder imports it, actuates Start Cycle, and
runs it in the UI. The video overlay follows actual Codex MCP events and is not
part of the application UI. The capture ends on a clean simulation screenshot.

[Watch the time-lapsed Codex/MCP session](../ai-assisted-six-cylinder-codex-demo.mp4):
the built-in six-cylinder packaging design is loaded and validated through MCP,
then imported into MechaSim, actuated, and run. The video uses Codex CLI, not a
ChatGPT UI. A separate [granular MCP reconstruction](../six-cylinder-mcp-packaging-demo.mp4)
shows the example being built from component and wire tool calls.

![MTE 3205 six-cylinder packaging circuit loaded and running in MechaSim](../release/screenshots/ai-six-cylinder-mcp-build.png)
