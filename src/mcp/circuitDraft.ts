import { serializeCtFile } from '../core/filesystem/ctFormat';
import { validateCircuitData } from '../core/validation/circuitSchema';
import { SYMBOL_MAP } from '../symbols/catalog';
import type { CircuitComponent, CircuitConnection, CircuitData, SimMode } from '../types/circuit';

export const MCP_MAX_COMPONENTS = 500;
export const MCP_MAX_CONNECTIONS = 1000;

export class CircuitDraft {
  private circuit: CircuitData = { name: 'Untitled Circuit', mode: 'electrical', components: [], connections: [] };

  start(name: string, mode: SimMode): CircuitData {
    const trimmedName = name.trim();
    if (!trimmedName) throw new Error('Circuit name cannot be empty');
    this.circuit = { name: trimmedName, mode, components: [], connections: [] };
    return this.snapshot();
  }

  load(circuit: CircuitData): CircuitData {
    this.commit(structuredClone(circuit));
    return this.snapshot();
  }

  addComponent(args: {
    type: string;
    id?: string;
    name?: string;
    x: number;
    y: number;
    rotation?: number;
    properties?: Record<string, number | string | boolean>;
  }): CircuitData {
    const symbol = SYMBOL_MAP[args.type];
    if (!symbol) throw new Error(`Unknown component type: ${args.type}`);
    const id = args.id ?? `component_${this.circuit.components.length + 1}`;
    const [width, height] = symbol.defaultSize ?? [80, 60];
    const component: CircuitComponent = {
      id,
      type: symbol.id,
      name: args.name ?? symbol.shortName,
      x: args.x,
      y: args.y,
      width,
      height,
      rotation: args.rotation ?? 0,
      properties: { ...symbol.defaults, ...args.properties },
    };
    this.commit({ ...this.circuit, components: [...this.circuit.components, component] });
    return this.snapshot();
  }

  connect(args: {
    id?: string;
    fromComponent: string;
    fromPort: string;
    toComponent: string;
    toPort: string;
  }): CircuitData {
    const connection: CircuitConnection = {
      id: args.id ?? `connection_${this.circuit.connections.length + 1}`,
      from_component: args.fromComponent,
      from_port: args.fromPort,
      to_component: args.toComponent,
      to_port: args.toPort,
      points: [],
    };
    this.commit({ ...this.circuit, connections: [...this.circuit.connections, connection] });
    return this.snapshot();
  }

  snapshot(): CircuitData {
    return structuredClone(this.circuit);
  }

  exportCt(): { fileName: string; contents: string; circuit: CircuitData } {
    const circuit = this.snapshot();
    const validated = validateCircuitData(circuit);
    if (!validated.valid || !validated.data) throw new Error(validated.errors.join('; '));
    const slug = (circuit.name ?? 'circuit').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'circuit';
    return { fileName: `${slug}.ct`, contents: serializeCtFile(circuit), circuit };
  }

  private commit(candidate: CircuitData): void {
    if (candidate.components.length > MCP_MAX_COMPONENTS) {
      throw new Error(`Circuit exceeds the MCP component limit of ${MCP_MAX_COMPONENTS}`);
    }
    if (candidate.connections.length > MCP_MAX_CONNECTIONS) {
      throw new Error(`Circuit exceeds the MCP connection limit of ${MCP_MAX_CONNECTIONS}`);
    }
    const validated = validateCircuitData(candidate);
    if (!validated.valid || !validated.data) throw new Error(validated.errors.join('; '));
    this.circuit = validated.data;
  }
}
