import { describe, it, expect } from 'vitest';
import {
  createFluidsimMcpServer,
  listComponentsHandler,
  validateCircuitHandler,
  runSimulationHandler,
} from '../mcp/server';
import { CircuitDraft } from '../mcp/circuitDraft';
import { parseCtFile } from '../core/filesystem/ctFormat';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import process from 'node:process';

describe('MechaSim MCP Server', () => {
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

describe('MCP circuit draft', () => {
  it('builds a validated circuit that opens through the MechaSim .ct parser', () => {
    const draft = new CircuitDraft();
    draft.start('AI Lamp Demo', 'electrical');
    draft.addComponent({ type: 'dc_supply', id: 'supply', x: 80, y: 160, properties: { voltage: 24 } });
    draft.addComponent({ type: 'lamp', id: 'lamp', x: 280, y: 160 });
    draft.addComponent({ type: 'ground', id: 'gnd', x: 480, y: 160 });
    draft.connect({ fromComponent: 'supply', fromPort: '+', toComponent: 'lamp', toPort: 'A' });
    draft.connect({ fromComponent: 'lamp', fromPort: 'K', toComponent: 'gnd', toPort: 'G' });
    draft.connect({ fromComponent: 'supply', fromPort: '-', toComponent: 'gnd', toPort: 'G' });

    const exported = draft.exportCt();
    expect(exported.fileName).toBe('ai-lamp-demo.ct');
    const parsed = parseCtFile(exported.contents, exported.fileName);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.data.components).toHaveLength(3);
      expect(parsed.data.connections).toHaveLength(3);
      expect(parsed.data.components[0].properties.voltage).toBe(24);
    }
  });

  it('rejects bad edits without corrupting the current draft', () => {
    const draft = new CircuitDraft();
    draft.start('Safe Draft', 'electrical');
    draft.addComponent({ type: 'dc_supply', id: 'source', x: 0, y: 0 });
    draft.addComponent({ type: 'ground', id: 'ground', x: 120, y: 0 });
    expect(() => draft.addComponent({ type: 'lamp', id: 'source', x: 50, y: 50 })).toThrow('duplicated');
    expect(() => draft.connect({ fromComponent: 'source', fromPort: 'INVALID', toComponent: 'ground', toPort: 'G' })).toThrow('invalid');
    expect(draft.snapshot().components).toHaveLength(2);
    expect(draft.snapshot().connections).toHaveLength(0);
  });

  it('rejects a blank name without replacing the current draft', () => {
    const draft = new CircuitDraft();
    draft.start('Existing Draft', 'electrical');
    expect(() => draft.start('   ', 'electrical')).toThrow('cannot be empty');
    expect(draft.snapshot().name).toBe('Existing Draft');
  });
});

describe('MCP stdio circuit tools', () => {
  it('exposes an importable draft through the real protocol', async () => {
    const client = new Client({ name: 'mechasim-test', version: '1.0.0' });
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: ['--import', 'tsx', 'src/mcp/server.ts'],
      cwd: process.cwd(),
      stderr: 'pipe',
    });
    try {
      await client.connect(transport);
      const tools = await client.listTools();
      expect(tools.tools.map(tool => tool.name)).toContain('export_circuit');
      await client.callTool({ name: 'start_circuit', arguments: { name: 'Protocol Demo', mode: 'electrical' } });
      await client.callTool({ name: 'add_component', arguments: { type: 'dc_supply', id: 'source', x: 40, y: 80 } });
      const output = await client.callTool({ name: 'export_circuit', arguments: {} });
      const content = output.content as Array<{ type: string; text?: string }>;
      const text = content.find(item => item.type === 'text');
      expect(text?.text).toBeTruthy();
      if (!text?.text) return;
      const file = JSON.parse(text.text) as { fileName: string; contents: string };
      const parsed = parseCtFile(file.contents, file.fileName);
      expect(parsed.ok).toBe(true);
      if (parsed.ok) expect(parsed.data.components[0].id).toBe('source');
    } finally {
      await client.close();
    }
  }, 20_000);
});
