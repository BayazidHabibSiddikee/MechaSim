import { describe, it, expect } from 'vitest';
import {
  createFluidsimMcpServer,
  listComponentsHandler,
  validateCircuitHandler,
  runSimulationHandler,
} from '../mcp/server';

describe('Fluidsim-Linux MCP Server', () => {
  it('creates an McpServer instance', () => {
    const server = createFluidsimMcpServer();
    expect(server).toBeDefined();
  });

  it('lists components from catalog', () => {
    const res = listComponentsHandler({ search: 'cylinder' });
    expect(res.total).toBeGreaterThan(0);
    expect(res.components[0]).toHaveProperty('type');
    expect(res.components[0]).toHaveProperty('ports');
  });

  it('validates circuit data', () => {
    const res = validateCircuitHandler({ circuitJson: { components: [], connections: [] } });
    expect(res).toHaveProperty('valid');
  });

  it('runs headless simulation steps', () => {
    const res = runSimulationHandler({ components: [], connections: [], durationMs: 60, stepMs: 20 });
    expect(res.stepsExecuted).toBe(3);
    expect(res.finalState).toBeDefined();
  });
});
