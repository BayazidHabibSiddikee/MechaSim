import { describe, it, expect } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import {
  createMechaSimMcpServer,
  getMechaSimInfoHandler,
  listComponentsHandler,
  validateCircuitHandler,
  runSimulationHandler,
  runErcAndCoverageHandler,
} from '../mcp/server';

describe('MechaSim MCP Server', () => {
  it('creates a MechaSim MCP server instance', () => {
    const server = createMechaSimMcpServer();
    expect(server).toBeDefined();
  });

  it('describes supported domains and exposed tools', () => {
    const info = getMechaSimInfoHandler();
    expect(info.name).toBe('MechaSim');
    expect(info.supportedDomains.length).toBeGreaterThan(0);
    expect(info.availableTools).toContain('run_simulation');
    expect(info.limitations).toContain(
      'SPICE and PCB fabrication workflows are not yet exposed as MCP tools.'
    );
  });

  it('lists matching catalog components with pagination metadata', () => {
    const firstPage = listComponentsHandler({ search: 'cylinder', limit: 1, offset: 0 });
    expect(firstPage.total).toBeGreaterThan(0);
    expect(firstPage.returned).toBe(1);
    expect(firstPage.components[0]).toHaveProperty('type');
    expect(firstPage.components[0]).toHaveProperty('ports');

    const nextPage = listComponentsHandler({ search: 'cylinder', limit: 1, offset: 1 });
    expect(nextPage.offset).toBe(1);
    if (firstPage.total > 1) {
      expect(nextPage.components[0].type).not.toBe(firstPage.components[0].type);
    }
  });

  it('validates an empty but structurally valid circuit', () => {
    const result = validateCircuitHandler({
      circuitJson: { components: [], connections: [] },
    });
    expect(result.valid).toBe(true);
    expect(result.errors).toEqual([]);
  });

  it('rejects unknown component types during validation', () => {
    const result = validateCircuitHandler({
      circuitJson: {
        components: [
          {
            id: 'unknown-1',
            type: 'not_a_real_component',
            name: 'Unknown',
            x: 0,
            y: 0,
            width: 40,
            height: 40,
            rotation: 0,
            properties: {},
          },
        ],
        connections: [],
      },
    });
    expect(result.valid).toBe(false);
    expect(result.errors.join(' ')).toContain('not_a_real_component');
  });

  it('runs a bounded headless simulation after validating the circuit', () => {
    const result = runSimulationHandler({
      components: [],
      connections: [],
      durationMs: 60,
      stepMs: 20,
    });
    expect(result.stepsExecuted).toBe(3);
    expect(result.simulatedDurationMs).toBe(60);
    expect(result.finalState).toBeDefined();
  });

  it('reports actual simulated time and rejects unsupported steps through MCP', async () => {
    const server = createMechaSimMcpServer();
    const client = new Client({ name: 'timing-test', version: '1.0.0' });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
    try {
      const response = await client.callTool({ name: 'run_simulation', arguments: { components: [], connections: [], durationMs: 65 } });
      const content = response.content as Array<{ type: string; text: string }>;
      const result = JSON.parse(content[0].text);
      expect(result.stepsExecuted).toBe(3);
      expect(result.simulatedDurationMs).toBe(60);
      expect(result.finalState.time).toBeCloseTo(0.06);
      const rejected = await client.callTool({ name: 'run_simulation', arguments: { components: [], connections: [], stepMs: 5 } });
      expect(rejected.isError).toBe(true);
      expect(JSON.stringify(rejected.content)).toContain('requires 20 ms');
    } finally {
      await client.close();
      await server.close();
    }
  });

  it('rejects malformed circuits before simulation', () => {
    expect(() =>
      runSimulationHandler({
        components: [
          {
            id: 'bad',
            type: 'unknown_symbol',
            name: 'Bad component',
            x: 0,
            y: 0,
            width: 40,
            height: 40,
            rotation: 0,
            properties: {},
          } as never,
        ],
        connections: [],
      })
    ).toThrow(/Circuit validation failed/);
  });

  it('runs ERC and model-coverage checks for a valid circuit', () => {
    const result = runErcAndCoverageHandler({ components: [], connections: [] });
    expect(result.erc.passed).toBe(true);
    expect(result.coverage).toBeDefined();
  });

  it('rejects oversized circuits at the validation boundary', () => {
    const result = validateCircuitHandler({
      circuitJson: { components: new Array(501).fill(null), connections: [] },
    });
    expect(result.valid).toBe(false);
    expect(result.errors.join(' ')).toContain('component limit');
  });
});
