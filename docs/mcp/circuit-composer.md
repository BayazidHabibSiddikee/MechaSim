# MCP circuit composer

Run `npm ci` and then `npm run mcp:serve` from the repository root to start the
MechaSim MCP server over stdio. Configure an MCP client to launch that command.

The circuit draft tools are stateful within one server session:

1. `list_components` to discover component types and port labels. The response
   reports the full filtered `total`; request further pages with `limit` (up to
   100) and `offset`, following `nextOffset` while `hasMore` is true.
2. `start_circuit` with a name and domain mode.
3. `add_component` to place each symbol with coordinates and optional property overrides.
4. `connect_components` to wire valid ports. Invalid edits leave the draft unchanged.
5. `export_circuit` to receive a validated `.ct` file name and contents.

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
