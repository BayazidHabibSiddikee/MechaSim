export type LogicGateKind = 'AND' | 'OR' | 'XOR' | 'NAND' | 'NOR' | 'NOT' | 'XNOR';

export interface SubcircuitNode {
  id: string;
  kind: LogicGateKind | 'SUBCIRCUIT';
  subcircuitId?: string;
}

export interface SubcircuitWire {
  from: { node: string; port: string }; // node = 'INPUT' | nodeId
  to: { node: string; port: string };   // node = 'OUTPUT' | nodeId
}

export interface SubcircuitDefinition {
  id: string;
  name: string;
  inputs: string[];
  outputs: string[];
  nodes: SubcircuitNode[];
  wires: SubcircuitWire[];
}

function evalGate(kind: LogicGateKind, a: boolean, b: boolean): boolean {
  switch (kind) {
    case 'AND': return a && b;
    case 'OR': return a || b;
    case 'XOR': return a !== b;
    case 'NAND': return !(a && b);
    case 'NOR': return !(a || b);
    case 'NOT': return !a;
    case 'XNOR': return a === b;
  }
}

export function evaluateSubcircuit(
  def: SubcircuitDefinition,
  inputValues: Record<string, boolean>,
  registry: Record<string, SubcircuitDefinition> = {}
): Record<string, boolean> {
  const signals = new Map<string, boolean>();
  for (const inp of def.inputs) {
    signals.set(`INPUT:${inp}`, Boolean(inputValues[inp]));
  }

  // Iterative fixed-point evaluation for DAG / combinational hierarchy
  const maxPasses = def.nodes.length + 2;
  for (let pass = 0; pass < maxPasses; pass++) {
    let changed = false;
    for (const node of def.nodes) {
      const nodeIn: Record<string, boolean> = {};
      for (const w of def.wires) {
        if (w.to.node === node.id) {
          const val = signals.get(`${w.from.node}:${w.from.port}`) ?? false;
          nodeIn[w.to.port] = val;
        }
      }

      if (node.kind === 'SUBCIRCUIT') {
        const subDef = node.subcircuitId ? registry[node.subcircuitId] : undefined;
        if (!subDef) throw new Error(`Unknown subcircuit: ${node.subcircuitId}`);
        const subOut = evaluateSubcircuit(subDef, nodeIn, registry);
        for (const [k, v] of Object.entries(subOut)) {
          const key = `${node.id}:${k}`;
          if (signals.get(key) !== v) {
            signals.set(key, v);
            changed = true;
          }
        }
      } else {
        const out = evalGate(node.kind, Boolean(nodeIn['A']), Boolean(nodeIn['B']));
        const key = `${node.id}:OUT`;
        if (signals.get(key) !== out) {
          signals.set(key, out);
          changed = true;
        }
      }
    }
    if (!changed) break;
  }

  const result: Record<string, boolean> = {};
  for (const outName of def.outputs) {
    const w = def.wires.find((x) => x.to.node === 'OUTPUT' && x.to.port === outName);
    result[outName] = w ? (signals.get(`${w.from.node}:${w.from.port}`) ?? false) : false;
  }
  return result;
}

export function buildFullAdderSubcircuit(): SubcircuitDefinition {
  return {
    id: 'full_adder',
    name: 'Full Adder',
    inputs: ['A', 'B', 'Cin'],
    outputs: ['Sum', 'Cout'],
    nodes: [
      { id: 'xor1', kind: 'XOR' },
      { id: 'xor2', kind: 'XOR' },
      { id: 'and1', kind: 'AND' },
      { id: 'and2', kind: 'AND' },
      { id: 'or1', kind: 'OR' },
    ],
    wires: [
      { from: { node: 'INPUT', port: 'A' }, to: { node: 'xor1', port: 'A' } },
      { from: { node: 'INPUT', port: 'B' }, to: { node: 'xor1', port: 'B' } },
      { from: { node: 'xor1', port: 'OUT' }, to: { node: 'xor2', port: 'A' } },
      { from: { node: 'INPUT', port: 'Cin' }, to: { node: 'xor2', port: 'B' } },
      { from: { node: 'xor2', port: 'OUT' }, to: { node: 'OUTPUT', port: 'Sum' } },
      { from: { node: 'xor1', port: 'OUT' }, to: { node: 'and1', port: 'A' } },
      { from: { node: 'INPUT', port: 'Cin' }, to: { node: 'and1', port: 'B' } },
      { from: { node: 'INPUT', port: 'A' }, to: { node: 'and2', port: 'A' } },
      { from: { node: 'INPUT', port: 'B' }, to: { node: 'and2', port: 'B' } },
      { from: { node: 'and1', port: 'OUT' }, to: { node: 'or1', port: 'A' } },
      { from: { node: 'and2', port: 'OUT' }, to: { node: 'or1', port: 'B' } },
      { from: { node: 'or1', port: 'OUT' }, to: { node: 'OUTPUT', port: 'Cout' } },
    ],
  };
}

export function build4BitAdderSubcircuit(): SubcircuitDefinition {
  return {
    id: 'adder_4bit',
    name: '4-Bit Ripple-Carry Adder',
    inputs: ['A0', 'A1', 'A2', 'A3', 'B0', 'B1', 'B2', 'B3', 'Cin'],
    outputs: ['S0', 'S1', 'S2', 'S3', 'Cout'],
    nodes: [
      { id: 'fa0', kind: 'SUBCIRCUIT', subcircuitId: 'full_adder' },
      { id: 'fa1', kind: 'SUBCIRCUIT', subcircuitId: 'full_adder' },
      { id: 'fa2', kind: 'SUBCIRCUIT', subcircuitId: 'full_adder' },
      { id: 'fa3', kind: 'SUBCIRCUIT', subcircuitId: 'full_adder' },
    ],
    wires: [
      { from: { node: 'INPUT', port: 'A0' }, to: { node: 'fa0', port: 'A' } },
      { from: { node: 'INPUT', port: 'B0' }, to: { node: 'fa0', port: 'B' } },
      { from: { node: 'INPUT', port: 'Cin' }, to: { node: 'fa0', port: 'Cin' } },
      { from: { node: 'fa0', port: 'Sum' }, to: { node: 'OUTPUT', port: 'S0' } },

      { from: { node: 'INPUT', port: 'A1' }, to: { node: 'fa1', port: 'A' } },
      { from: { node: 'INPUT', port: 'B1' }, to: { node: 'fa1', port: 'B' } },
      { from: { node: 'fa0', port: 'Cout' }, to: { node: 'fa1', port: 'Cin' } },
      { from: { node: 'fa1', port: 'Sum' }, to: { node: 'OUTPUT', port: 'S1' } },

      { from: { node: 'INPUT', port: 'A2' }, to: { node: 'fa2', port: 'A' } },
      { from: { node: 'INPUT', port: 'B2' }, to: { node: 'fa2', port: 'B' } },
      { from: { node: 'fa1', port: 'Cout' }, to: { node: 'fa2', port: 'Cin' } },
      { from: { node: 'fa2', port: 'Sum' }, to: { node: 'OUTPUT', port: 'S2' } },

      { from: { node: 'INPUT', port: 'A3' }, to: { node: 'fa3', port: 'A' } },
      { from: { node: 'INPUT', port: 'B3' }, to: { node: 'fa3', port: 'B' } },
      { from: { node: 'fa2', port: 'Cout' }, to: { node: 'fa3', port: 'Cin' } },
      { from: { node: 'fa3', port: 'Sum' }, to: { node: 'OUTPUT', port: 'S3' } },
      { from: { node: 'fa3', port: 'Cout' }, to: { node: 'OUTPUT', port: 'Cout' } },
    ],
  };
}
