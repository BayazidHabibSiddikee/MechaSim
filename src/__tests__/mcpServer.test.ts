import { describe, it, expect } from 'vitest';
import {
  createMechaSimMcpServer,
  listComponentsHandler,
  listCircuitExamplesHandler,
  validateCircuitHandler,
  runErcAndCoverageHandler,
  runSimulationHandler,
} from '../mcp/server';
import { CircuitDraft } from '../mcp/circuitDraft';
import { parseCtFile } from '../core/filesystem/ctFormat';
import { CIRCUIT_PRESETS } from '../presets/circuits';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import process from 'node:process';

describe('MechaSim MCP Server', () => {
  it('creates an McpServer instance', () => {
    const server = createMechaSimMcpServer();
    expect(server).toBeDefined();
  });

  it('lists components from catalog', () => {
    const res = listComponentsHandler({ search: 'cylinder' });
    expect(res.total).toBeGreaterThan(0);
    expect(res.components[0]).toHaveProperty('type');
    expect(res.components[0]).toHaveProperty('ports');
  });

  it('lists built-in circuit examples with useful counts', () => {
    const examples = listCircuitExamplesHandler();
    const mte3205 = examples.find((example) => example.id === 'mte3205_carton_packaging_machine');
    expect(mte3205).toMatchObject({
      title: 'MTE 3205: 6-Cylinder Carton Packaging Machine (PLC 16I/16O)',
      mode: 'pneumatic',
      componentCount: 61,
      connectionCount: 94,
    });
  });

  it('paginates the full catalog and reports the uncapped total', () => {
    const first = listComponentsHandler({ limit: 100 });
    expect(first.total).toBeGreaterThan(100);
    expect(first.components).toHaveLength(100);
    expect(first.offset).toBe(0);
    expect(first.hasMore).toBe(true);
    expect(first.nextOffset).toBe(100);

    const seen = new Set(first.components.map((component) => component.type));
    let page = first;
    let fetched = first.components.length;
    while (page.nextOffset !== null) {
      page = listComponentsHandler({ limit: 100, offset: page.nextOffset });
      expect(page.offset).toBe(fetched);
      for (const component of page.components) {
        expect(seen.has(component.type)).toBe(false);
        seen.add(component.type);
      }
      fetched += page.components.length;
    }
    expect(page.hasMore).toBe(false);
    expect(page.components.length).toBeLessThanOrEqual(100);
    expect(fetched).toBe(first.total);
    expect(seen.size).toBe(first.total);
  });

  it('normalizes direct handler pagination arguments safely', () => {
    expect(listComponentsHandler({ limit: 1000, offset: -4 }).limit).toBe(100);
    expect(listComponentsHandler({ limit: 1000, offset: -4 }).offset).toBe(0);
    expect(listComponentsHandler({ limit: 0 }).limit).toBe(1);
  });

  it('validates circuit data', () => {
    const res = validateCircuitHandler({ circuitJson: { components: [], connections: [] } });
    expect(res).toHaveProperty('valid');
  });

  it('runs headless simulation steps and reports actual fixed-step duration', () => {
    const circuit = CIRCUIT_PRESETS.find((preset) => preset.id === 'mte3205_carton_packaging_machine');
    expect(circuit).toBeDefined();
    if (!circuit) return;

    const res = runSimulationHandler({
      components: circuit.data.components,
      connections: circuit.data.connections,
      durationMs: 65,
      stepMs: 20,
    });
    expect(res.stepsExecuted).toBe(3);
    expect(res.stepMs).toBe(20);
    expect(res.durationMs).toBe(65);
    expect(res.simulatedDurationMs).toBe(60);
    expect(res.finalState).toBeDefined();
  });

  it('rejects a timestep that does not match the simulation engine', () => {
    const circuit = CIRCUIT_PRESETS.find((preset) => preset.id === 'mte3205_carton_packaging_machine');
    expect(circuit).toBeDefined();
    if (!circuit) return;

    expect(() => runSimulationHandler({
      components: circuit.data.components,
      connections: circuit.data.connections,
      stepMs: 10,
    })).toThrow(/only 20 ms/);
  });

  it('rejects malformed and oversized circuits before simulation or ERC', () => {
    const circuit = CIRCUIT_PRESETS.find((preset) => preset.id === 'mte3205_carton_packaging_machine');
    expect(circuit).toBeDefined();
    if (!circuit) return;

    expect(() => runSimulationHandler({
      components: [{ id: 'invalid' }],
      connections: [],
    })).toThrow(/Circuit validation failed/);
    expect(() => runErcAndCoverageHandler({
      components: [{ id: 'invalid' }],
      connections: [],
    })).toThrow(/Circuit validation failed/);

    const tooManyComponents = Array.from({ length: 501 }, (_, index) => ({
      ...circuit.data.components[0],
      id: `component_${index}`,
    }));
    expect(() => runSimulationHandler({ components: tooManyComponents, connections: [] }))
      .toThrow(/component limit of 500/);

    const tooManyConnections = Array.from({ length: 1001 }, (_, index) => ({
      ...circuit.data.connections[0],
      id: `connection_${index}`,
    }));
    expect(() => runErcAndCoverageHandler({
      components: circuit.data.components,
      connections: tooManyConnections,
    })).toThrow(/connection limit of 1000/);
  });

  it('reports oversized circuit payloads as validation errors', () => {
    const res = validateCircuitHandler({
      circuitJson: {
        components: Array.from({ length: 501 }, (_, index) => ({ id: `component_${index}` })),
        connections: [],
      },
    });
    expect(res.valid).toBe(false);
    expect(res.errors).toContain('Circuit exceeds the MCP component limit of 500');
  });
});

describe('MCP circuit draft', () => {
  it('rejects drafts that exceed bounded component or connection counts', () => {
    const preset = CIRCUIT_PRESETS.find((candidate) => candidate.id === 'mte3205_carton_packaging_machine');
    expect(preset).toBeDefined();
    if (!preset) return;

    const draft = new CircuitDraft();
    draft.load(preset.data);
    const tooManyComponents = Array.from({ length: 501 }, (_, index) => ({
      ...preset.data.components[0],
      id: `component_${index}`,
    }));
    expect(() => draft.load({ ...preset.data, components: tooManyComponents, connections: [] }))
      .toThrow(/component limit of 500/);

    const tooManyConnections = Array.from({ length: 1001 }, (_, index) => ({
      ...preset.data.connections[0],
      id: `connection_${index}`,
    }));
    expect(() => draft.load({ ...preset.data, connections: tooManyConnections }))
      .toThrow(/connection limit of 1000/);
    expect(draft.snapshot().components).toHaveLength(61);
    expect(draft.snapshot().connections).toHaveLength(94);
  });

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

  it('loads a built-in example as a validated draft and preserves its geometry and routing', () => {
    const preset = CIRCUIT_PRESETS.find((candidate) => candidate.id === 'mte3205_carton_packaging_machine');
    expect(preset).toBeDefined();
    if (!preset) return;

    const draft = new CircuitDraft();
    draft.start('Temporary Draft', 'electrical');
    draft.addComponent({ type: 'dc_supply', id: 'temporary-source', x: 20, y: 30 });
    const loaded = draft.load(preset.data);
    expect(loaded.name).toBe(preset.data.name);
    expect(loaded.mode).toBe('pneumatic');
    expect(loaded.components).toHaveLength(61);
    expect(loaded.connections).toHaveLength(94);
    expect(loaded.components.find((component) => component.id === 'mte_24v')).toMatchObject({ x: 60, y: 40, width: 560, height: 32 });
    expect(loaded.connections.some((connection) => connection.points.length > 0)).toBe(true);
    expect(loaded.components.some((component) => component.id === 'temporary-source')).toBe(false);
    const exported = draft.exportCt();
    const parsed = parseCtFile(exported.contents, exported.fileName);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.data.components).toHaveLength(61);
      expect(parsed.data.connections).toHaveLength(94);
      expect(parsed.data.connections.some((connection) => connection.points.length > 0)).toBe(true);
    }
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
      expect(tools.tools.map(tool => tool.name)).toContain('list_circuit_examples');
      expect(tools.tools.map(tool => tool.name)).toContain('load_circuit_example');
      const pageOutput = await client.callTool({ name: 'list_components', arguments: { limit: 2, offset: 1 } });
      const pageContent = pageOutput.content as Array<{ type: string; text?: string }>;
      const pageText = pageContent.find(item => item.type === 'text')?.text;
      expect(pageText).toBeTruthy();
      if (!pageText) return;
      const page = JSON.parse(pageText) as { total: number; limit: number; offset: number; components: unknown[] };
      expect(page.total).toBeGreaterThan(2);
      expect(page.limit).toBe(2);
      expect(page.offset).toBe(1);
      expect(page.components).toHaveLength(2);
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

  it('loads and exports the six-cylinder example through the real MCP protocol', async () => {
    const client = new Client({ name: 'mechasim-example-test', version: '1.0.0' });
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: ['--import', 'tsx', 'src/mcp/server.ts'],
      cwd: process.cwd(),
      stderr: 'pipe',
    });
    try {
      await client.connect(transport);
      const examplesResult = await client.callTool({ name: 'list_circuit_examples', arguments: {} });
      const examplesText = (examplesResult.content as Array<{ type: string; text?: string }>).find(item => item.type === 'text')?.text;
      expect(examplesText).toBeTruthy();
      if (!examplesText) return;
      const examples = JSON.parse(examplesText) as Array<{ id: string; componentCount: number; connectionCount: number }>;
      expect(examples.some(example => example.id === 'mte3205_carton_packaging_machine' && example.componentCount === 61 && example.connectionCount === 94)).toBe(true);

      const loaded = await client.callTool({ name: 'load_circuit_example', arguments: { id: 'mte3205_carton_packaging_machine' } });
      const loadedText = (loaded.content as Array<{ type: string; text?: string }>).find(item => item.type === 'text')?.text;
      expect(loadedText).toBeTruthy();
      if (!loadedText) return;
      expect(JSON.parse(loadedText)).toMatchObject({ loaded: true, componentCount: 61, connectionCount: 94, mode: 'pneumatic' });

      const exported = await client.callTool({ name: 'export_circuit', arguments: {} });
      const exportedText = (exported.content as Array<{ type: string; text?: string }>).find(item => item.type === 'text')?.text;
      expect(exportedText).toBeTruthy();
      if (!exportedText) return;
      const file = JSON.parse(exportedText) as { fileName: string; contents: string; circuit: { components: unknown[]; connections: unknown[] } };
      expect(file.circuit.components).toHaveLength(61);
      expect(file.circuit.connections).toHaveLength(94);
      expect(validateCircuitHandler({ circuitJson: file.circuit }).valid).toBe(true);
      expect(parseCtFile(file.contents, file.fileName).ok).toBe(true);
    } finally {
      await client.close();
    }
  }, 20_000);
});
