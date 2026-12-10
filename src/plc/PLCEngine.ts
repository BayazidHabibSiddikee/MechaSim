import {
  BitAddress,
  ForceValue,
  LadderNode,
  PLCMemory,
  PLCProgram,
  ScanTelemetry,
} from './types';
import { evaluatePlcBooleanExpr } from './booleanExpression';
import { normalizePlcScanDeltaMs, samplePlcInputVoltage } from './runtimeSemantics';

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
  /** Stateful function-block instances may commit at most once per PLC scan. */
  private readonly committedTimerAddresses = new Set<string>();
  private readonly committedCounterAddresses = new Set<string>();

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
    // Preserve legacy byte-style aliases used by the 2D PLC language.
    for (let i = 0; i < 8; i++) M[`M${i}`] = false;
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

  /** Cold power loss clears all volatile state while preserving diagnostics. */
  public powerDown(): void {
    const scanCount = this.lastTelemetry.scanCount;
    this.running = false;
    this.forces = {};
    this.memory = this.createEmptyMemory();
    this.lastTelemetry = {
      scanCount,
      lastScanMs: 0,
      running: false,
      nodePower: {},
    };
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
    const normalizedAddress = address.trim().toUpperCase();
    if (mode === 'AUTO') {
      delete this.forces[normalizedAddress];
      return;
    }

    // Force-table entries must use an address exposed by this controller.
    // Normalize casing and whitespace so aliases cannot create duplicate keys.
    const isPhysicalInput = normalizedAddress.startsWith('I') && normalizedAddress in this.memory.I;
    const isPhysicalOutput = normalizedAddress.startsWith('Q') && normalizedAddress in this.memory.Q;
    const isMarker = normalizedAddress.startsWith('M') && normalizedAddress in this.memory.M;
    const isTimerContact = /^T\\d+\\.Q$/.test(normalizedAddress);
    const isCounterContact = /^C\\d+\\.Q$/.test(normalizedAddress);

    if (!isPhysicalInput && !isPhysicalOutput && !isMarker && !isTimerContact && !isCounterContact) {
      return;
    }

    this.forces[normalizedAddress] = mode;
  }

  public readBit(address: BitAddress): boolean {
    const normalizedAddress = address.trim().toUpperCase();
    // Reject addresses outside the selected hardware / marker image even if
    // an external caller supplies a voltage or force for that address.
    if (normalizedAddress.startsWith('I') && !(normalizedAddress in this.memory.I)) return false;
    if (normalizedAddress.startsWith('Q') && !(normalizedAddress in this.memory.Q)) return false;
    if (normalizedAddress.startsWith('M') && !(normalizedAddress in this.memory.M)) return false;

    const forced = this.forces[normalizedAddress];
    if (forced === 'FORCE_1') return true;
    if (forced === 'FORCE_0') return false;

    if (normalizedAddress.startsWith('I')) return Boolean(this.memory.I[normalizedAddress]);
    if (normalizedAddress.startsWith('Q')) return Boolean(this.memory.Q[normalizedAddress]);
    if (normalizedAddress.startsWith('M')) return Boolean(this.memory.M[normalizedAddress]);
    if (normalizedAddress.startsWith('T')) {
      const base = normalizedAddress.replace(/\\.Q$/, '');
      return Boolean(this.memory.T[base]?.q);
    }
    if (normalizedAddress.startsWith('C')) {
      const base = normalizedAddress.replace(/\\.Q$/, '');
      return Boolean(this.memory.C[base]?.q);
    }
    return false;
  }

  public writeBit(address: BitAddress, value: boolean): void {
    const normalizedAddress = address.trim().toUpperCase();
    // Physical inputs cannot be written by ladder coils.
    if (normalizedAddress.startsWith('I')) return;
    // A force is an override, not merely a displayed value. Keep the backing
    // image consistent so the watch table and downstream logic agree.
    const forced = this.forces[normalizedAddress];
    const effectiveValue =
      forced === 'FORCE_1' ? true : forced === 'FORCE_0' ? false : value;
    if (normalizedAddress.startsWith('Q') && normalizedAddress in this.memory.Q) {
      this.memory.Q[normalizedAddress] = effectiveValue;
    } else if (normalizedAddress.startsWith('M') && normalizedAddress in this.memory.M) {
      this.memory.M[normalizedAddress] = effectiveValue;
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
      this.memory.I[key] = samplePlcInputVoltage(v, Boolean(this.memory.I[key]));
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
    nodePower: Record<string, { in: boolean; out: boolean }>,
    advanceTimers: boolean,
    rungId: string
  ): boolean {
    let powerOut = false;

    switch (node.kind) {
      case 'SERIES': {
        // Strictly NON-short-circuiting: evaluate every child even when cur becomes false
        let cur = powerIn;
        for (const child of node.children) {
          cur = this.evaluateNode(child, cur, dtMs, nodePower, advanceTimers, rungId);
        }
        powerOut = cur;
        break;
      }

      case 'PARALLEL': {
        // Strictly NON-short-circuiting: evaluate all branches even if an earlier branch is true
        let anyOut = false;
        for (const branch of node.branches) {
          const bOut = this.evaluateNode(branch, powerIn, dtMs, nodePower, advanceTimers, rungId);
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
        if (powerIn && advanceTimers) this.writeBit(node.address, true);
        powerOut = powerIn;
        break;
      }

      case 'RESET': {
        if (powerIn && advanceTimers) this.writeBit(node.address, false);
        powerOut = powerIn;
        break;
      }

      case 'TON': {
        const presetMs = Math.min(
          Number.MAX_SAFE_INTEGER,
          Math.max(10, Number.isFinite(node.presetMs) ? node.presetMs : 10)
        );
        const address = node.address.trim().toUpperCase();
        const current = this.memory.T[address];
        const currentElapsedMs = current?.elapsedMs ?? 0;
        const commitState = advanceTimers && !this.committedTimerAddresses.has(address);
        const elapsedMs = commitState
          ? powerIn ? Math.min(presetMs, currentElapsedMs + dtMs) : 0
          : currentElapsedMs;
        const q = powerIn && elapsedMs >= presetMs;

        // Preview passes and duplicate function-block instances may calculate
        // an output, but one timer address can commit only once per PLC scan.
        if (commitState) {
          this.memory.T[address] = { elapsedMs, presetMs, q };
          this.committedTimerAddresses.add(address);
        }
        powerOut = q;
        break;
      }

      case 'TOF': {
        const presetMs = Math.min(
          Number.MAX_SAFE_INTEGER,
          Math.max(10, Number.isFinite(node.presetMs) ? node.presetMs : 10)
        );
        const address = node.address.trim().toUpperCase();
        const current = this.memory.T[address];
        let elapsedMs = current?.elapsedMs ?? 0;
        let q = current?.q ?? false;
        const commitState = advanceTimers && !this.committedTimerAddresses.has(address);

        if (powerIn) {
          if (commitState) {
            elapsedMs = 0;
            q = true;
          }
          // A powered TOF is logically true immediately, even in a preview pass.
          powerOut = true;
        } else {
          if (q) {
            if (commitState) elapsedMs = Math.min(presetMs, elapsedMs + dtMs);
            // A shortened preset can expire the timer without additional time.
            if (elapsedMs >= presetMs) q = false;
          }
          powerOut = q;
        }

        // Preview passes and duplicate instances cannot mutate timer memory.
        if (commitState) {
          this.memory.T[address] = { elapsedMs, presetMs, q };
          this.committedTimerAddresses.add(address);
        }
        break;
      }

      case 'CTU': {
        const preset = Math.min(
          Number.MAX_SAFE_INTEGER,
          Math.max(1, Number.isFinite(node.preset) ? Math.round(node.preset) : 1)
        );
        const address = node.address.trim().toUpperCase();
        const current = this.memory.C[address];
        let count = current?.count ?? 0;
        const prevIn = current?.prevIn ?? false;
        const commitState = advanceTimers && !this.committedCounterAddresses.has(address);
        const resetRequested = node.resetExpression
          ? evaluatePlcBooleanExpr(node.resetExpression, (symbol) => this.readBit(symbol as BitAddress), (kind, symbol, index) => {
              const key = `condition:${rungId}:${node.id}:reset:${index}:${kind}:${symbol}`;
              const previous = Boolean(this.memory.edges[key]);
              const currentValue = symbol === 'TRUE' || symbol === '1'
                ? true
                : symbol === 'FALSE' || symbol === '0'
                  ? false
                  : this.readBit(symbol as BitAddress);
              if (advanceTimers) this.memory.edges[key] = currentValue;
              return kind === 'R_TRIG' ? currentValue && !previous : !currentValue && previous;
            })
          : false;

        // Preview the reset/count result without committing it during solver
        // iterations. Reset has priority over a simultaneous rising count edge.
        if (resetRequested) count = 0;
        else if (commitState && powerIn && !prevIn) {
          count = Math.min(Number.MAX_SAFE_INTEGER, count + 1);
        }

        const nextPrevIn = commitState ? powerIn : prevIn;
        const q = count >= preset;
        if (commitState) {
          this.memory.C[address] = { count, preset, q, prevIn: nextPrevIn };
          this.committedCounterAddresses.add(address);
        }
        powerOut = q;
        break;
      }

      case 'CTU_RESET': {
        const address = node.address.trim().toUpperCase();
        if (advanceTimers) {
          const existing = this.memory.C[address] ?? {
            count: 0,
            preset: 1,
            q: false,
            prevIn: false,
          };
          if (powerIn) {
            existing.count = 0;
            existing.q = false;
          }
          this.memory.C[address] = existing;
        }
        powerOut = powerIn;
        break;
      }

      case 'R_TRIG': {
        const address = node.address.trim().toUpperCase();
        const key = `${node.id}:${address}`;
        const prev = Boolean(this.memory.edges[key]);
        const cur = powerIn && this.readBit(address);
        if (advanceTimers) this.memory.edges[key] = cur;
        powerOut = cur && !prev;
        break;
      }

      case 'F_TRIG': {
        const address = node.address.trim().toUpperCase();
        const key = `${node.id}:${address}`;
        const prev = Boolean(this.memory.edges[key]);
        const cur = powerIn && this.readBit(address);
        if (advanceTimers) this.memory.edges[key] = cur;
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
    dtMs: number,
    advanceTimers = true
  ): Record<string, number> {
    const nodePower: Record<string, { in: boolean; out: boolean }> = {};
    // Guard every entry point, including single-step calls, against negative,
    // NaN, infinite, or excessively large scheduler deltas.
    const safeDtMs = normalizePlcScanDeltaMs(dtMs);
    this.committedTimerAddresses.clear();
    this.committedCounterAddresses.clear();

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
      const edgeEval = (kind: 'R_TRIG' | 'F_TRIG', symbol: string, index: number) => {
        const key = `condition:${rung.id}:${index}:${kind}:${symbol}`;
        const previous = Boolean(this.memory.edges[key]);
        const current = symbol === 'TRUE' || symbol === '1'
          ? true
          : symbol === 'FALSE' || symbol === '0'
            ? false
            : this.readBit(symbol as BitAddress);
        if (advanceTimers) this.memory.edges[key] = current;
        return kind === 'R_TRIG' ? current && !previous : !current && previous;
      };
      const rungPower = rung.condition
        ? evaluatePlcBooleanExpr(rung.condition, (symbol) => this.readBit(symbol as BitAddress), edgeEval)
        : true;
      this.evaluateNode(rung.root, rungPower, safeDtMs, nodePower, advanceTimers, rung.id);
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
      scanCount: this.lastTelemetry.scanCount + (advanceTimers ? 1 : 0),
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
