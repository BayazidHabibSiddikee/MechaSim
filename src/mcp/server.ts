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

export const MCP_MAX_COMPONENTS = 500;
export const MCP_MAX_CONNECTIONS = 1000;
const MCP_MAX_LIST_LIMIT = 100;

type CircuitInput = {
  components: CircuitComponent[];
  connections: CircuitConnection[];
};

type SimulationInput = CircuitInput & {
  durationMs?: number;
  stepMs?: number;
};

function componentSummary(symbol: (typeof SYMBOL_LIST)[number]) {
  return {
    type: symbol.id,
    name: symbol.name,
    domain: symbol.domain,
    category: symbol.category,
    ports: symbol.ports.map((port) => ({
      id: port.label,
      side: port.side,
      label: port.label,
    })),
    defaultProperties: symbol.defaults ?? {},
  };
}

export function getMechaSimInfoHandler() {
  const domainCounts = SYMBOL_LIST.reduce<Record<string, number>>((counts, symbol) => {
    const domain = symbol.domain ?? symbol.category ?? 'other';
    counts[domain] = (counts[domain] ?? 0) + 1;
    return counts;
  }, {});

  return {
    name: 'MechaSim',
    description: 'Multi-domain engineering schematic and simulation workbench.',
    supportedDomains: Object.keys(domainCounts).sort(),
    componentCount: SYMBOL_LIST.length,
    componentCountsByDomain: domainCounts,
    availableTools: [
      'get_mechasim_info',
      'list_components',
      'validate_circuit',
      'run_simulation',
      'run_erc_and_coverage',
      'run_validation_suite',
    ],
    limitations: [
      'The current MCP transport is local stdio; no remote HTTP endpoint is exposed.',
      'SPICE and PCB fabrication workflows are not yet exposed as MCP tools.',
      'Simulation results reflect the implemented behavioral models, not certified hardware validation.',
    ],
  };
}

export function listComponentsHandler(args: {
  category?: string;
  domain?: string;
  search?: string;
  limit?: number;
  offset?: number;
}) {
  const category = args.category?.trim().toLowerCase();
  const domain = args.domain?.trim().toLowerCase();
  const query = args.search?.trim().toLowerCase();
  const limit = Math.max(1, Math.min(Math.trunc(args.limit ?? MCP_MAX_LIST_LIMIT), MCP_MAX_LIST_LIMIT));
  const matches = SYMBOL_LIST.filter((symbol) => {
    const symbolCategory = (symbol.category ?? '').toLowerCase();
    const symbolDomain = (symbol.domain ?? '').toLowerCase();
    const symbolName = (symbol.name ?? '').toLowerCase();
    const symbolType = (symbol.id ?? '').toLowerCase();

    if (category && symbolCategory !== category && symbolDomain !== category) return false;
    if (domain && symbolDomain !== domain) return false;
    if (query && !symbolName.includes(query) && !symbolType.includes(query)) return false;
    return true;
  });

  const offset = Math.max(0, Math.min(Math.trunc(args.offset ?? 0), matches.length));
  const components = matches.slice(offset, offset + limit);

  return {
    total: matches.length,
    offset,
    limit,
    returned: components.length,
    components: components.map(componentSummary),
  };
}

export function validateCircuitHandler(args: { circuitJson: unknown }) {
  const raw = args.circuitJson;
  if (typeof raw === 'object' && raw !== null && !Array.isArray(raw)) {
    const value = raw as Record<string, unknown>;
    if (Array.isArray(value.components) && value.components.length > MCP_MAX_COMPONENTS) {
      return {
        valid: false,
        errors: ['Circuit exceeds the MCP component limit of ' + MCP_MAX_COMPONENTS],
      };
    }
    if (Array.isArray(value.connections) && value.connections.length > MCP_MAX_CONNECTIONS) {
      return {
        valid: false,
        errors: ['Circuit exceeds the MCP connection limit of ' + MCP_MAX_CONNECTIONS],
      };
    }
  }
  return validateCircuitData(raw);
}

function getValidatedCircuit(input: CircuitInput) {
  if (input.components.length > MCP_MAX_COMPONENTS) {
    throw new Error('Circuit exceeds the MCP component limit of ' + MCP_MAX_COMPONENTS);
  }
  if (input.connections.length > MCP_MAX_CONNECTIONS) {
    throw new Error('Circuit exceeds the MCP connection limit of ' + MCP_MAX_CONNECTIONS);
  }

  const validation = validateCircuitData({
    components: input.components,
    connections: input.connections,
  });
  if (!validation.valid || !validation.data) {
    throw new Error('Circuit validation failed: ' + validation.errors.join('; '));
  }
  return validation.data;
}

export function runSimulationHandler(args: SimulationInput) {
  const circuit = getValidatedCircuit(args);
  const requestedDuration = Number.isFinite(args.durationMs) ? (args.durationMs as number) : 500;
  const requestedStep = Number.isFinite(args.stepMs) ? (args.stepMs as number) : 20;
  const durationMs = Math.max(10, Math.min(requestedDuration, 10000));
  const stepMs = Math.min(Math.max(5, Math.min(requestedStep, 200)), durationMs);
  const steps = Math.max(1, Math.floor(durationMs / stepMs));

  const engine = new FluidSimEngine();
  let state: unknown = null;
  for (let index = 0; index < steps; index += 1) {
    state = engine.step(circuit.components, circuit.connections);
  }

  return {
    stepsExecuted: steps,
    durationMs,
    simulatedDurationMs: steps * stepMs,
    stepMs,
    finalState: state,
  };
}

export function runErcAndCoverageHandler(args: CircuitInput) {
  const circuit = getValidatedCircuit(args);
  return {
    erc: runCircuitErc(circuit.components, circuit.connections),
    coverage: auditCircuitModelCoverage(circuit.components),
  };
}

export function createMechaSimMcpServer(): McpServer {
  const server = new McpServer({
    name: 'mechasim',
    version: '1.1.0',
  });

  server.tool(
    'get_mechasim_info',
    'Describe MechaSim capabilities, supported component domains, tool names, and current MCP limitations.',
    {},
    async () => ({
      content: [{ type: 'text', text: JSON.stringify(getMechaSimInfoHandler(), null, 2) }],
    })
  );

  server.tool(
    'list_components',
    'Search the MechaSim component catalog, including hydraulic, pneumatic, electrical, digital, PLC, and supported MCU parts. Results are paginated.',
    {
      category: z.string().max(80).optional().describe('Filter by catalog category or domain, for example plc or hydraulic'),
      domain: z.string().max(80).optional().describe('Filter by exact component domain'),
      search: z.string().max(120).optional().describe('Search substring in component name or type'),
      limit: z.number().int().min(1).max(MCP_MAX_LIST_LIMIT).optional().describe('Maximum results to return (default 100, maximum 100)'),
      offset: z.number().int().min(0).max(100000).optional().describe('Number of matching components to skip'),
    },
    async (args) => ({
      content: [{ type: 'text', text: JSON.stringify(listComponentsHandler(args), null, 2) }],
    })
  );

  server.tool(
    'validate_circuit',
    'Validate a MechaSim circuit JSON object against the strict component, connection, and port schema. This does not run a simulation.',
    {
      circuitJson: z.unknown().describe('Circuit object with components and connections arrays'),
    },
    async (args) => ({
      content: [{ type: 'text', text: JSON.stringify(validateCircuitHandler(args), null, 2) }],
    })
  );

  server.tool(
    'run_simulation',
    'Run a bounded, headless multi-domain MechaSim simulation and return the final component and connection states. Circuit data is schema-validated before execution.',
    {
      components: z.array(z.unknown()).max(MCP_MAX_COMPONENTS).describe('Array of CircuitComponent objects (maximum 500)'),
      connections: z.array(z.unknown()).max(MCP_MAX_CONNECTIONS).describe('Array of CircuitConnection objects (maximum 1000)'),
      durationMs: z.number().finite().optional().describe('Requested simulation duration in ms (default 500, clamped to 10–10000)'),
      stepMs: z.number().finite().optional().describe('Requested timestep in ms (default 20, clamped to 5–200)'),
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
    'Run schematic electrical rule checks and model-fidelity coverage analysis. This is not PCB geometric DRC or fabrication approval.',
    {
      components: z.array(z.unknown()).max(MCP_MAX_COMPONENTS).describe('Array of CircuitComponent objects (maximum 500)'),
      connections: z.array(z.unknown()).max(MCP_MAX_CONNECTIONS).describe('Array of CircuitConnection objects (maximum 1000)'),
    },
    async (args) => ({
      content: [
        {
          type: 'text',
          text: JSON.stringify(
            runErcAndCoverageHandler({
              components: args.components as CircuitComponent[],
              connections: args.connections as CircuitConnection[],
            }),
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

// Backwards-compatible export for integrations that used the initial Fluidsim name.
export const createFluidsimMcpServer = createMechaSimMcpServer;

async function main() {
  const server = createMechaSimMcpServer();
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

const nodeProcess = (globalThis as unknown as {
  process?: { argv?: string[]; exit?: (code: number) => void };
}).process;

if (
  nodeProcess &&
  Array.isArray(nodeProcess.argv) &&
  (nodeProcess.argv[1]?.endsWith('server.ts') || nodeProcess.argv[1]?.endsWith('server.js'))
) {
  main().catch((err) => {
    console.error('MechaSim MCP server error:', err);
    nodeProcess.exit?.(1);
  });
}
