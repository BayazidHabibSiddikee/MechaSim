# MechaSim MCP Server

MechaSim includes a local Model Context Protocol (MCP) server so compatible AI clients can discover components, validate circuit JSON, run bounded simulations, and inspect schematic ERC/model-coverage results.

## Requirements and launch

- Node.js 22.12 or newer
- A local clone of MechaSim with dependencies installed

From the repository root:

```bash
npm ci
npm run mcp
```

The server uses **stdio**. It is intended to be started and supervised by an MCP client; a terminal running `npm run mcp` will wait for JSON-RPC messages on standard input. Do not pipe ordinary text into that process.

The first run may download the temporary `tsx` runner through `npx`. No additional project dependency is written to `package.json` or `package-lock.json`.

## Connect an MCP client

### Claude Desktop or Cursor-style `mcpServers` configuration

Replace the example path with the absolute path to your local MechaSim clone:

```json
{
  "mcpServers": {
    "mechasim": {
      "command": "npx",
      "args": [
        "--yes",
        "tsx",
        "/absolute/path/to/MechaSim/src/mcp/server.ts"
      ]
    }
  }
}
```

Restart the client after saving its configuration. The client starts one local MechaSim process and communicates with it over stdin/stdout.

### Visual Studio Code

In the workspace's `.vscode/mcp.json`:

```json
{
  "servers": {
    "mechasim": {
      "type": "stdio",
      "command": "npx",
      "args": [
        "--yes",
        "tsx",
        "${workspaceFolder}/src/mcp/server.ts"
      ]
    }
  }
}
```

Use the MCP server management UI in VS Code to start or enable the MechaSim server.

## Exposed tools

| Tool | Purpose |
| --- | --- |
| `get_mechasim_info` | Returns the server identity, catalog domains, component counts, tool list, and current limitations. |
| `list_components` | Searches the component catalog by category, domain, or name/type. Supports `limit` (1–100) and `offset` pagination. |
| `validate_circuit` | Validates a circuit JSON object against MechaSim's strict component, connection, and port schema. |
| `run_simulation` | Runs the headless multi-domain FluidSim engine and returns final component/connection states. |

The simulation engine advances in fixed 20 ms steps. `stepMs` may be omitted or set to 20; other values are rejected. The requested duration is rounded down to a whole number of steps, and `simulatedDurationMs` reports the time actually advanced. Durations below 20 ms execute zero steps and return a null final state.
| `run_erc_and_coverage` | Runs schematic electrical rule checks and model-fidelity coverage analysis. |
| `run_validation_suite` | Runs the built-in Validation Lab reference benchmark suite. |

### Simulation and validation limits

To keep tool calls bounded:

- A circuit may contain at most 500 components and 1,000 connections.
- Simulation duration is clamped to 10–10,000 ms.
- Simulation timestep is clamped to 5–200 ms and cannot exceed the selected duration.
- Circuit schema validation runs before simulation and ERC/coverage execution.

The ERC tool checks the schematic's electrical rules and model coverage. It is **not** the PCB geometric DRC engine and does not certify a board for fabrication.

## Example workflow for an AI assistant

1. Call `get_mechasim_info` to inspect the available domains and tool limits.
2. Call `list_components` to discover valid component type IDs and port labels.
3. Construct circuit JSON using those catalog definitions.
4. Call `validate_circuit` and repair every schema error before simulation.
5. Call `run_erc_and_coverage` to inspect electrical conflicts and unsupported/approximate models.
6. Call `run_simulation` and explain the returned telemetry with its model limitations.

## Security and transport boundary

- The current server is **local stdio only**; it does not open an HTTP port or expose a public remote endpoint.
- The tools accept circuit data in the MCP request. They do not read or write arbitrary user files, invoke a shell, or modify the open editor document.
- The server writes protocol responses to stdout. Diagnostics should go to stderr so the JSON-RPC stream remains valid.
- Treat simulation output as engineering assistance, not certified design verification. Verify safety-critical designs independently.

## Current scope

The first MechaSim MCP release covers catalog discovery, strict schematic validation, headless multi-domain simulation, schematic ERC, and model coverage. SPICE analyses, PCB layout/DRC/fabrication export, and remote authenticated Streamable HTTP hosting are not exposed by this initial server. Those should be added as separate tools only when their underlying APIs and validation contracts are stable.
