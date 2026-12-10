import {
  BitAddress,
  ForceValue,
  LadderNode,
  PLCMemory,
  PLCProgram,
  ScanTelemetry,
} from './types';

/**
 * Deterministic IEC 61131-3 PLC Scan Engine.
 * - Pure TypeScript (zero React / DOM imports)
 * - IEC 61131-2 input hysteresis (HIGH >= 15V, LOW <= 5V, 5V..15V deadband holds previous state)
 * - Strictly non-short-circuiting SERIES & PARALLEL evaluation so downstream coils/timers always update
 * - I/O Force Table overrides (FORCE_1 / FORCE_0) for hardware-independent debugging
 * - Fail-safe STOP mode drops all physical outputs to 0V immediately
 */
export class PLCEngine {
  public memory: PLCMemory;
  public forces: Record<string, ForceValue> = {};
  public running = false;
  public lastTelemetry: ScanTelemetry;

  private readonly inputCount: number;
  private readonly outputCount: number;

  constructor(inputCount = 16, outputCount = 16) {
    this.inputCount = inputCount;
    this.outputCount = outputCount;
    this.memory = this.createEmptyMemory();
    this.lastTelemetry = {
      scanCount: 0,
      lastScanMs: 0,
      running: false,
      nodePower: {},
    };
  }

  private createEmptyMemory(): PLCMemory {
    const I: Record<string, boolean> = {};
    const Q: Record<string, boolean> = {};
    const M: Record<string, boolean> = {};
    for (let i = 0; i < this.inputCount; i++) I[`I${Math.floor(i / 8)}.${i % 8}`] = false;
    for (let i = 0; i < this.outputCount; i++) Q[`Q${Math.floor(i / 8)}.${i % 8}`] = false;
    for (let i = 0; i < 16; i++) M[`M${Math.floor(i / 8)}.${i % 8}`] = false;
    return { I, Q, M, T: {}, C: {}, edges: {} };
  }

  public start(): void {
    this.running = true;
    this.lastTelemetry.running = true;
  }

  public stop(): void {
    this.running = false;
    this.lastTelemetry.running = false;
    for (const key of Object.keys(this.memory.Q)) {
      this.memory.Q[key] = false;
    }
  }

  public reset(): void {
    this.memory = this.createEmptyMemory();
    this.lastTelemetry = {
      scanCount: 0,
      lastScanMs: 0,
      running: this.running,
      nodePower: {},
    };
  }

  public setForce(address: BitAddress, mode: ForceValue): void {
    if (mode === 'AUTO') {
      delete this.forces[address];
    } else {
      this.forces[address] = mode;
    }
  }

  public readBit(address: BitAddress): boolean {
    const forced = this.forces[address];
    if (forced === 'FORCE_1') return true;
    if (forced === 'FORCE_0') return false;

    if (address.startsWith('I')) return Boolean(this.memory.I[address]);
    if (address.startsWith('Q')) return Boolean(this.memory.Q[address]);
    if (address.startsWith('M')) return Boolean(this.memory.M[address]);
    if (address.startsWith('T')) {
      const base = address.replace(/\.Q$/i, '');
      return Boolean(this.memory.T[base]?.q);
    }
    if (address.startsWith('C')) {
      const base = address.replace(/\.Q$/i, '');
      return Boolean(this.memory.C[base]?.q);
    }
    return false;
  }

  public writeBit(address: BitAddress, value: boolean): void {
    // Physical inputs cannot be written by ladder coils.
    if (address.startsWith('I')) return;
    // A force is an override, not merely a displayed value. Keep the backing
    // image consistent so the watch table and downstream logic agree.
    const forced = this.forces[address];
    const effectiveValue =
      forced === 'FORCE_1' ? true : forced === 'FORCE_0' ? false : value;
    if (address.startsWith('Q')) {
      this.memory.Q[address] = effectiveValue;
    } else if (address.startsWith('M')) {
      this.memory.M[address] = effectiveValue;
    }
  }

  private sampleInputs(analogInputsV: Record<string, number>): void {
    for (const key of Object.keys(this.memory.I)) {
      const forced = this.forces[key];
      if (forced === 'FORCE_1') {
        this.memory.I[key] = true;
        continue;
      }
      if (forced === 'FORCE_0') {
        this.memory.I[key] = false;
        continue;
      }
      // Missing or invalid channels are electrically absent (0V), not a
      // request to retain a stale HIGH input. The 5V..15V deadband still holds
      // state only when a valid voltage is actually present.
      const rawVoltage = analogInputsV[key];
      const hasVoltage = Object.prototype.hasOwnProperty.call(analogInputsV, key) &&
        Number.isFinite(rawVoltage);
      const v = hasVoltage ? rawVoltage : 0;
      if (v >= 15) this.memory.I[key] = true;
      else if (v <= 5) this.memory.I[key] = false;
    }
    // Also sample any extra dynamic input keys beyond initial count with forces & hysteresis
    for (const [key, v] of Object.entries(analogInputsV)) {
      if (key.startsWith('I') && !(key in this.memory.I)) {
        const forced = this.forces[key];
        if (forced === 'FORCE_1') {
          this.memory.I[key] = true;
        } else if (forced === 'FORCE_0') {
          this.memory.I[key] = false;
        } else if (v >= 15) {
          this.memory.I[key] = true;
        } else if (v <= 5) {
          this.memory.I[key] = false;
        } else if (!(key in this.memory.I)) {
          this.memory.I[key] = false;
        }
      }
    }
    // Apply forces to internal markers M0.x
    for (const [addr, mode] of Object.entries(this.forces)) {
      if (addr.startsWith('M')) {
        this.memory.M[addr] = mode === 'FORCE_1';
      }
    }
  }

  private evaluateNode(
    node: LadderNode,
    powerIn: boolean,
    dtMs: number,
    nodePower: Record<string, { in: boolean; out: boolean }>
  ): boolean {
    let powerOut = false;

    switch (node.kind) {
      case 'SERIES': {
        // Strictly NON-short-circuiting: evaluate every child even when cur becomes false
        let cur = powerIn;
        for (const child of node.children) {
          cur = this.evaluateNode(child, cur, dtMs, nodePower);
        }
        powerOut = cur;
        break;
      }

      case 'PARALLEL': {
        // Strictly NON-short-circuiting: evaluate all branches even if an earlier branch is true
        let anyOut = false;
        for (const branch of node.branches) {
          const bOut = this.evaluateNode(branch, powerIn, dtMs, nodePower);
          if (bOut) anyOut = true;
        }
        powerOut = anyOut;
        break;
      }

      case 'NO': {
        powerOut = powerIn && this.readBit(node.address);
        break;
      }

      case 'NC': {
        powerOut = powerIn && !this.readBit(node.address);
        break;
      }

      case 'COIL': {
        this.writeBit(node.address, powerIn);
        powerOut = powerIn;
        break;
      }

      case 'SET': {
        if (powerIn) this.writeBit(node.address, true);
        powerOut = powerIn;
        break;
      }

      case 'RESET': {
        if (powerIn) this.writeBit(node.address, false);
        powerOut = powerIn;
        break;
      }

      case 'TON': {
        const presetMs = Math.max(10, Number.isFinite(node.presetMs) ? node.presetMs : 10);
        const existing = this.memory.T[node.address] ?? {
          elapsedMs: 0,
          presetMs,
          q: false,
        };
        existing.presetMs = presetMs;
        if (powerIn) {
          existing.elapsedMs = Math.min(presetMs, existing.elapsedMs + dtMs);
          existing.q = existing.elapsedMs >= presetMs;
        } else {
          existing.elapsedMs = 0;
          existing.q = false;
        }
        this.memory.T[node.address] = existing;
        powerOut = existing.q;
        break;
      }

      case 'TOF': {
        const presetMs = Math.max(10, Number.isFinite(node.presetMs) ? node.presetMs : 10);
        const existing = this.memory.T[node.address] ?? {
          elapsedMs: 0,
          presetMs,
          q: false,
        };
        existing.presetMs = presetMs;
        if (powerIn) {
          existing.elapsedMs = 0;
          existing.q = true;
        } else if (existing.q) {
          existing.elapsedMs = Math.min(presetMs, existing.elapsedMs + dtMs);
          if (existing.elapsedMs >= presetMs) {
            existing.q = false;
          }
        }
        this.memory.T[node.address] = existing;
        powerOut = existing.q;
        break;
      }

      case 'CTU': {
        const preset = Math.max(1, Number.isFinite(node.preset) ? Math.round(node.preset) : 1);
        const existing = this.memory.C[node.address] ?? {
          count: 0,
          preset,
          q: false,
          prevIn: false,
        };
        existing.preset = preset;
        if (powerIn && !existing.prevIn) {
          existing.count += 1;
        }
        existing.prevIn = powerIn;
        existing.q = existing.count >= preset;
        this.memory.C[node.address] = existing;
        powerOut = existing.q;
        break;
      }

      case 'CTU_RESET': {
        const existing = this.memory.C[node.address] ?? {
          count: 0,
          preset: 1,
          q: false,
          prevIn: false,
        };
        if (powerIn) {
          existing.count = 0;
          existing.q = false;
        }
        this.memory.C[node.address] = existing;
        powerOut = powerIn;
        break;
      }

      case 'R_TRIG': {
        const key = `${node.id}:${node.address}`;
        const prev = Boolean(this.memory.edges[key]);
        const cur = powerIn && this.readBit(node.address);
        this.memory.edges[key] = cur;
        powerOut = cur && !prev;
        break;
      }

      case 'F_TRIG': {
        const key = `${node.id}:${node.address}`;
        const prev = Boolean(this.memory.edges[key]);
        const cur = powerIn && this.readBit(node.address);
        this.memory.edges[key] = cur;
        powerOut = !cur && prev;
        break;
      }
    }

    nodePower[node.id] = { in: powerIn, out: powerOut };
    return powerOut;
  }

  /**
   * Executes one deterministic PLC scan cycle (Read Inputs -> Solve Rungs -> Write Outputs).
   * Returns physical output voltages (`0V` or `24V`) per Q0.x channel.
   */
  public scan(
    program: PLCProgram,
    analogInputsV: Record<string, number>,
    dtMs: number
  ): Record<string, number> {
    const nodePower: Record<string, { in: boolean; out: boolean }> = {};
    // Guard every entry point, including single-step calls, against negative,
    // NaN, infinite, or excessively large scheduler deltas.
    const safeDtMs = Number.isFinite(dtMs)
      ? Math.min(Math.max(dtMs, 0), 1000)
      : 0;

    // Fail-safe STOP mode: immediately zero all physical outputs
    if (!this.running) {
      const zeroOut: Record<string, number> = {};
      for (const qKey of Object.keys(this.memory.Q)) {
        this.memory.Q[qKey] = false;
        zeroOut[qKey] = 0;
      }
      this.lastTelemetry = {
        scanCount: this.lastTelemetry.scanCount,
        lastScanMs: safeDtMs,
        running: false,
        nodePower,
      };
      return zeroOut;
    }

    // 1. Sample physical inputs with IEC 61131-2 hysteresis & forces
    this.sampleInputs(analogInputsV);

    // 2. Evaluate all rungs top-to-bottom
    for (const rung of program.rungs) {
      this.evaluateNode(rung.root, true, safeDtMs, nodePower);
    }

    // 3. Apply output forces & produce 24V/0V physical output image
    const outVoltages: Record<string, number> = {};
    for (const qKey of Object.keys(this.memory.Q)) {
      const forced = this.forces[qKey];
      const logical =
        forced === 'FORCE_1' ? true : forced === 'FORCE_0' ? false : Boolean(this.memory.Q[qKey]);
      this.memory.Q[qKey] = logical;
      outVoltages[qKey] = logical ? 24 : 0;
    }

    this.lastTelemetry = {
      scanCount: this.lastTelemetry.scanCount + 1,
      lastScanMs: safeDtMs,
      running: true,
      nodePower,
    };

    return outVoltages;
  }

  public snapshotMemory(): PLCMemory {
    const T: PLCMemory['T'] = {};
    for (const [k, v] of Object.entries(this.memory.T)) T[k] = { ...v };
    const C: PLCMemory['C'] = {};
    for (const [k, v] of Object.entries(this.memory.C)) C[k] = { ...v };
    return {
      I: { ...this.memory.I },
      Q: { ...this.memory.Q },
      M: { ...this.memory.M },
      T,
      C,
      edges: { ...this.memory.edges },
    };
  }
}
