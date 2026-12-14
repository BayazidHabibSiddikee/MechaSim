import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { SYMBOL_LIST } from '../symbols/catalog';
import { CircuitDraft } from './circuitDraft';
import { validateCircuitData } from '../core/validation/circuitSchema';
import { FluidSimEngine } from '../engine/simulation';
import { CIRCUIT_PRESETS } from '../presets/circuits';
import {
  runCircuitErc,
  auditCircuitModelCoverage,
  runReferenceValidationSuite,
} from '../engine/validationLab';
import type { CircuitComponent, CircuitConnection } from '../types/circuit';

export function listComponentsHandler(args: {
  category?: string;
  search?: string;
  limit?: number;
  offset?: number;
}) {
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
  });
  const requestedLimit = Number.isFinite(args.limit) ? Math.trunc(args.limit!) : 100;
  const limit = Math.max(1, Math.min(requestedLimit, 100));
  const requestedOffset = Number.isFinite(args.offset) ? Math.trunc(args.offset!) : 0;
  const offset = Math.max(0, requestedOffset);
  const components = matches.slice(offset, offset + limit);
  const nextOffset = offset + components.length < matches.length ? offset + components.length : null;

  return {
    total: matches.length,
    limit,
    offset,
    hasMore: nextOffset !== null,
    nextOffset,
    components: components.map((s) => ({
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

export function listCircuitExamplesHandler() {
  return CIRCUIT_PRESETS.map(({ id, title, subtitle, mode, data }) => ({
    id,
    title,
    description: subtitle,
    mode,
    componentCount: data.components.length,
    connectionCount: data.connections.length,
  }));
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

export function createMechaSimMcpServer(): McpServer {
  const server = new McpServer({
    name: 'mechasim',
    version: '1.0.0',
  });
  const draft = new CircuitDraft();

  server.registerTool('list_circuit_examples', {
    description: 'List built-in MechaSim circuit examples that can be loaded into the current MCP draft.',
    inputSchema: {},
  }, async () => ({
    content: [{ type: 'text', text: JSON.stringify(listCircuitExamplesHandler()) }],
  }));

  server.registerTool('load_circuit_example', {
    description: 'Replace the current MCP draft with a validated built-in MechaSim circuit example. Call list_circuit_examples first to select an exact example ID. Preserves component positions, dimensions, properties, and wire routes.',
    inputSchema: { id: z.string().trim().min(1).max(128) },
  }, async ({ id }) => {
    const example = CIRCUIT_PRESETS.find((candidate) => candidate.id === id);
    if (!example) throw new Error(`Unknown MechaSim circuit example: ${id}`);
    const circuit = draft.load(example.data);
    return {
      content: [{ type: 'text', text: JSON.stringify({
        id: example.id,
        title: example.title,
        mode: circuit.mode,
        componentCount: circuit.components.length,
        connectionCount: circuit.connections.length,
        loaded: true,
      }) }],
    };
  });

  server.registerTool('start_circuit', {
    description: 'Start a new MechaSim circuit draft for AI-assisted editing.',
    inputSchema: {
      name: z.string().trim().min(1),
      mode: z.enum(['hydraulic', 'pneumatic', 'electrical', 'master']),
    },
  }, async ({ name, mode }) => ({
    content: [{ type: 'text', text: JSON.stringify(draft.start(name, mode)) }],
  }));

  server.registerTool('add_component', {
    description: 'Place a catalog component in the current circuit draft. Use list_components to find valid types and ports.',
    inputSchema: {
      type: z.string(),
      id: z.string().optional(),
      name: z.string().optional(),
      x: z.number().finite(),
      y: z.number().finite(),
      rotation: z.union([z.literal(0), z.literal(90), z.literal(180), z.literal(270)]).optional(),
      properties: z.record(z.string(), z.union([z.number().finite(), z.string(), z.boolean()])).optional(),
    },
  }, async (args) => ({
    content: [{ type: 'text', text: JSON.stringify(draft.addComponent(args)) }],
  }));

  server.registerTool('connect_components', {
    description: 'Connect two existing component ports in the current circuit draft.',
    inputSchema: {
      id: z.string().optional(),
      fromComponent: z.string(),
      fromPort: z.string(),
      toComponent: z.string(),
      toPort: z.string(),
    },
  }, async (args) => ({
    content: [{ type: 'text', text: JSON.stringify(draft.connect(args)) }],
  }));

  server.registerTool('export_circuit', {
    description: 'Return a validated .ct circuit file. Save the contents with the returned file name and open it in MechaSim.',
    inputSchema: {},
  }, async () => ({
    content: [{ type: 'text', text: JSON.stringify(draft.exportCt()) }],
  }));

  server.tool(
    'list_components',
    'List available hydraulic, pneumatic, electrical, and PLC components from the MechaSim catalog.',
    {
      category: z.string().optional().describe('Filter by category (e.g. pneumatic, hydraulic, electrical, plc)'),
      search: z.string().optional().describe('Search substring in component name or type'),
      limit: z.number().int().min(1).max(100).optional().describe('Page size (default 100, maximum 100)'),
      offset: z.number().int().min(0).optional().describe('Zero-based result offset (default 0)'),
    },
    async (args) => ({
      content: [{ type: 'text', text: JSON.stringify(listComponentsHandler(args), null, 2) }],
    })
  );

  server.tool(
    'validate_circuit',
    'Validate a MechaSim circuit JSON object against the circuit schema.',
    {
      circuitJson: z.unknown().describe('Circuit object with components and connections arrays'),
    },
    async (args) => ({
      content: [{ type: 'text', text: JSON.stringify(validateCircuitHandler(args), null, 2) }],
    })
  );

  server.tool(
    'run_simulation',
    'Run a headless MechaSim simulation for a given duration and return the final node/actuator state.',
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
  const server = createMechaSimMcpServer();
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
