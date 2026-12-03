import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { SYMBOL_LIST } from '../symbols/catalog';
import { validateCircuitData } from '../core/validation/circuitSchema';
import { FluidSimEngine } from '../engine/simulation';
import {
  runCircuitErc,
  auditCircuitModelCoverage,
  runReferenceValidationSuite,
} from '../engine/validationLab';
import type { CircuitComponent, CircuitConnection } from '../types/circuit';

export function listComponentsHandler(args: { category?: string; search?: string }) {
  const cat = args.category?.trim().toLowerCase();
  const q = args.search?.trim().toLowerCase();
  const matches = SYMBOL_LIST.filter((s) => {
    const sCat = (s.category ?? '').toLowerCase();
    const sDomain = (s.domain ?? '').toLowerCase();
    const sName = (s.name ?? '').toLowerCase();
    const sType = (s.id ?? '').toLowerCase();
    if (cat && sCat !== cat && sDomain !== cat) return false;
    if (q && !sName.includes(q) && !sType.includes(q)) return false;
    return true;
  }).slice(0, 100);

  return {
    total: matches.length,
    components: matches.map((s) => ({
      type: s.id,
      name: s.name,
      domain: s.domain,
      category: s.category,
      ports: s.ports.map((p) => ({ id: p.label, side: p.side, label: p.label })),
      defaultProperties: s.defaults ?? {},
    })),
  };
}

export function validateCircuitHandler(args: { circuitJson: unknown }) {
  return validateCircuitData(args.circuitJson);
}

export function runSimulationHandler(args: {
  components: CircuitComponent[];
  connections: CircuitConnection[];
  durationMs?: number;
  stepMs?: number;
}) {
  const durationMs = Math.max(10, Math.min(args.durationMs ?? 500, 10000));
  const stepMs = Math.max(5, Math.min(args.stepMs ?? 20, 200));
  const steps = Math.floor(durationMs / stepMs);

  const engine = new FluidSimEngine();
  let state: unknown = null;
  for (let i = 0; i < steps; i++) {
    state = engine.step(args.components, args.connections);
  }
  return {
    stepsExecuted: steps,
    durationMs,
    stepMs,
    finalState: state,
  };
}

export function createFluidsimMcpServer(): McpServer {
  const server = new McpServer({
    name: 'fluidsim-linux',
    version: '1.0.0',
  });

  server.tool(
    'list_components',
    'List available hydraulic, pneumatic, electrical, and PLC components from the Fluidsim-Linux catalog.',
    {
      category: z.string().optional().describe('Filter by category (e.g. pneumatic, hydraulic, electrical, plc)'),
      search: z.string().optional().describe('Search substring in component name or type'),
    },
    async (args) => ({
      content: [{ type: 'text', text: JSON.stringify(listComponentsHandler(args), null, 2) }],
    })
  );

  server.tool(
    'validate_circuit',
    'Validate a Fluidsim-Linux circuit JSON object against the circuit schema.',
    {
      circuitJson: z.unknown().describe('Circuit object with components and connections arrays'),
    },
    async (args) => ({
      content: [{ type: 'text', text: JSON.stringify(validateCircuitHandler(args), null, 2) }],
    })
  );

  server.tool(
    'run_simulation',
    'Run a headless Fluidsim-Linux simulation for a given duration and return the final node/actuator state.',
    {
      components: z.array(z.any()).describe('Array of CircuitComponent objects'),
      connections: z.array(z.any()).describe('Array of CircuitConnection objects'),
      durationMs: z.number().optional().describe('Total simulation duration in ms (default 500, max 10000)'),
      stepMs: z.number().optional().describe('Timestep in ms (default 20)'),
    },
    async (args) => ({
      content: [
        {
          type: 'text',
          text: JSON.stringify(
            runSimulationHandler({
              components: args.components as CircuitComponent[],
              connections: args.connections as CircuitConnection[],
              durationMs: args.durationMs,
              stepMs: args.stepMs,
            }),
            null,
            2
          ),
        },
      ],
    })
  );

  server.tool(
    'run_erc_and_coverage',
    'Run Electrical Rule Check (ERC) and model-fidelity coverage audit on a circuit.',
    {
      components: z.array(z.any()).describe('Array of CircuitComponent objects'),
      connections: z.array(z.any()).describe('Array of CircuitConnection objects'),
    },
    async (args) => ({
      content: [
        {
          type: 'text',
          text: JSON.stringify(
            {
              erc: runCircuitErc(
                args.components as CircuitComponent[],
                args.connections as CircuitConnection[]
              ),
              coverage: auditCircuitModelCoverage(args.components as CircuitComponent[]),
            },
            null,
            2
          ),
        },
      ],
    })
  );

  server.tool(
    'run_validation_suite',
    'Run the built-in MechaSim Validation Lab reference benchmark suite.',
    {},
    async () => ({
      content: [{ type: 'text', text: JSON.stringify(runReferenceValidationSuite(), null, 2) }],
    })
  );

  return server;
}

async function main() {
  const server = createFluidsimMcpServer();
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

const nodeProcess = (globalThis as unknown as {
  process?: { argv?: string[]; exit?: (code: number) => void };
}).process;

if (nodeProcess && Array.isArray(nodeProcess.argv) && nodeProcess.argv[1]?.endsWith('server.ts')) {
  main().catch((err) => {
    console.error('MCP server error:', err);
    nodeProcess.exit?.(1);
  });
}
