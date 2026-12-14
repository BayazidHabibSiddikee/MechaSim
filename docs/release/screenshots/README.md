# MechaSim release screenshots

These current-workbench captures are included for PR review and release
materials. They are captured from the current Chromium workbench by
`scripts/record-mcp-demo.ts`.

## First-launch workbench

![MechaSim opens one pneumatic design in the workbench](./workbench-start.png)

## Minimum desktop window

![MechaSim at 1024 by 680 with the circuit fitted and main controls visible](./minimum-window.png)

## FFT spectrum analysis

![FFT frequency spectrum with primary readouts and the chart visible](./fft-analysis.png)

## PCB inspection

![Imported two-layer board and geometric validation results](./pcb-workbench.png)

## PCB placement editor

![PCB footprint selected with exact X and Y position, rotation, and undo and redo controls](./pcb-editor-controls.png)

![PCB creation blocked on a pneumatic-only source instead of inventing electronics](./pcb-source-warning.png)

## MCP-built circuit

![An MCP-created and simulated 24 V lamp circuit showing 0.50 A](./mcp-built-circuit.png)

## Six-cylinder packaging example

![The MTE 3205 six-cylinder packaging circuit with its live MCP build progress overlay](./mcp-six-cylinder-build.png)

The [six-cylinder MCP demo](../../ai-assisted-six-cylinder-packaging-demo.mp4)
reconstructs and validates the saved MTE 3205 example, imports the result, and
starts the pneumatic/PLC simulation. The tool-call panel is a video overlay,
not part of the MechaSim interface.

The 60-second AI-assisted H.264 promotional demo is [docs/ai-assisted-circuit-demo.mp4](../../ai-assisted-circuit-demo.mp4).
It time-lapses a live Codex session invoking the local MCP server, importing the
validated `.ct` export, and running the circuit. The floating call panel is a
video overlay, not part of the application. It is not a ChatGPT UI recording.
The earlier prepared MCP workflow is [docs/demo.mp4](../../demo.mp4).

## Six-cylinder packaging example

![MTE 3205 six-cylinder pneumatic packaging circuit running after Codex MCP import](./ai-six-cylinder-mcp-build.png)

The 20-second H.264 promotional demo is
[docs/ai-assisted-six-cylinder-codex-demo.mp4](../../ai-assisted-six-cylinder-codex-demo.mp4).
It records a live Codex CLI session using the MCP server to discover and load
the MTE 3205 example, validate and export 61 components and 94 connections,
import the `.ct` file, actuate Start Cycle, and run the pneumatic PLC simulation.
The call panel is a video overlay, not application UI; the recording is not a
ChatGPT interface.
The PCB view labels geometric DRC limitations; it does not claim full electrical
connectivity validation or fabrication readiness.
