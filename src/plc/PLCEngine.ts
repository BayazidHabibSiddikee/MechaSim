import {
  BitAddress,
  ForceValue,
  LadderNode,
  PLCMemory,
  PLCProgram,
  ScanTelemetry,
} from './types';
import { evaluatePlcBooleanExpr, getPlcBooleanExpression, PlcBooleanExpression } from './booleanExpression';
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
  /** Bit writes are staged for one scan, while readBit can observe earlier writes in scan order. */
  private pendingBitWrites: Map<string, boolean> | null = null;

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
    this.pendingBitWrites = null;
    this.running = false;
    this.lastTelemetry.running = false;
    for (const key of Object.keys(this.memory.Q)) {
      this.memory.Q[key] = false;
    }
  }

  /** Cold power loss clears all volatile state while preserving diagnostics. */
  public powerDown(): void {
    this.pendingBitWrites = null;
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
    this.pendingBitWrites = null;
    this.memory = this.createEmptyMemory();
    this.lastTelemetry = {
      scanCount: 0,
      lastScanMs: 0,
      running: this.running,
      nodePower: {},
    };
  }

  public setForce(address: BitAddress, mode: ForceValue): void {
    if (typeof address !== 'string') return;
    const normalizedAddress = address.trim().toUpperCase();
    if (!normalizedAddress || !['AUTO', 'FORCE_1', 'FORCE_0'].includes(mode)) return;
    if (mode === 'AUTO') {
      delete this.forces[normalizedAddress];
      return;
    }

    // Force-table entries must use an address exposed by this controller.
    // Normalize casing and whitespace so aliases cannot create duplicate keys.
    const isPhysicalInput = normalizedAddress.startsWith('I') && normalizedAddress in this.memory.I;
    const isPhysicalOutput = normalizedAddress.startsWith('Q') && normalizedAddress in this.memory.Q;
    const isMarker = normalizedAddress.startsWith('M') && normalizedAddress in this.memory.M;
    const isTimerContact = /^T\d+\.Q$/.test(normalizedAddress);
    const isCounterContact = /^C\d+\.Q$/.test(normalizedAddress);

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
    if (normalizedAddress.startsWith('Q')) {
      return this.pendingBitWrites?.get(normalizedAddress) ?? Boolean(this.memory.Q[normalizedAddress]);
    }
    if (normalizedAddress.startsWith('M')) {
      return this.pendingBitWrites?.get(normalizedAddress) ?? Boolean(this.memory.M[normalizedAddress]);
    }
    if (normalizedAddress.startsWith('T')) {
      const base = normalizedAddress.replace(/\.Q$/, '');
      return Boolean(this.memory.T[base]?.q);
    }
    if (normalizedAddress.startsWith('C')) {
      const base = normalizedAddress.replace(/\.Q$/, '');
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
      if (this.pendingBitWrites) this.pendingBitWrites.set(normalizedAddress, effectiveValue);
      else this.memory.Q[normalizedAddress] = effectiveValue;
    } else if (normalizedAddress.startsWith('M') && normalizedAddress in this.memory.M) {
      if (this.pendingBitWrites) this.pendingBitWrites.set(normalizedAddress, effectiveValue);
      else this.memory.M[normalizedAddress] = effectiveValue;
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

  private isReadableAddress(address: unknown): address is string {
    if (typeof address !== 'string') return false;
    const normalized = address.trim().toUpperCase();

    if (/^[IQ]\d+\.\d+$/.test(normalized)) {
      const image = normalized.startsWith('I') ? this.memory.I : this.memory.Q;
      return normalized in image;
    }
    if (/^M\d+(?:\.\d+)?$/.test(normalized)) {
      return normalized in this.memory.M;
    }
    return /^[TC]\d+(?:\.Q)?$/.test(normalized);
  }

  private isWritableAddress(address: unknown): address is string {
    if (typeof address !== 'string') return false;
    const normalized = address.trim().toUpperCase();
    if (/^Q\d+\.\d+$/.test(normalized)) return normalized in this.memory.Q;
    if (/^M\d+(?:\.\d+)?$/.test(normalized)) return normalized in this.memory.M;
    return false;
  }

  private validateBooleanExpression(expression: unknown): string | null {
    if (typeof expression !== 'string' || expression.trim().length === 0 || expression.length > 4096) {
      return 'Boolean expression must be a non-empty string of at most 4096 characters.';
    }

    try {
      const root = getPlcBooleanExpression(expression);
      const visit = (node: PlcBooleanExpression): boolean => {
        switch (node.type) {
          case 'constant':
            return true;
          case 'symbol':
            return this.isReadableAddress(node.symbol);
          case 'edge':
            return node.symbol === 'TRUE' || node.symbol === 'FALSE' ||
              node.symbol === '1' || node.symbol === '0' ||
              this.isReadableAddress(node.symbol);
          case 'not':
            return visit(node.operand);
          case 'and':
          case 'or':
          case 'xor':
            return visit(node.left) && visit(node.right);
        }
      };

      return visit(root) ? null : 'Boolean expression references an address unavailable on this PLC.';
    } catch (error) {
      return error instanceof Error ? error.message : 'Invalid boolean expression.';
    }
  }

  /**
   * Validate the complete scan image before sampling inputs or executing any
   * rung. Malformed trees and expressions must never leave a partially-written
   * output image or advance only part of the program state.
   */
  private validateProgram(program: PLCProgram): string | null {
    if (!program || typeof program !== 'object' || !Array.isArray(program.rungs)) {
      return 'PLC program must contain a rung array.';
    }
    if (program.rungs.length > 1000) return 'PLC program exceeds the 1000-rung safety limit.';

    const rungIds = new Set<string>();
    const nodeIds = new Set<string>();
    const visitedNodes = new WeakSet<object>();
    let nodeCount = 0;

    const visitNode = (node: unknown, depth: number): string | null => {
      if (!node || typeof node !== 'object' || Array.isArray(node)) {
        return 'Ladder node must be an object.';
      }
      if (depth > 64) return 'Ladder nesting exceeds the 64-level safety limit.';
      if (visitedNodes.has(node)) return 'Ladder tree contains a cycle or a reused node instance.';
      visitedNodes.add(node);
      nodeCount += 1;
      if (nodeCount > 4096) return 'PLC program exceeds the 4096-node safety limit.';

      const candidate = node as Record<string, unknown>;
      if (typeof candidate.id !== 'string' || candidate.id.trim().length === 0) {
        return 'Every ladder node must have a non-empty ID.';
      }
      if (nodeIds.has(candidate.id)) return `Duplicate ladder node ID: ${candidate.id}.`;
      nodeIds.add(candidate.id);

      const address = candidate.address;
      switch (candidate.kind) {
        case 'SERIES': {
          if (!Array.isArray(candidate.children)) return `SERIES node ${candidate.id} must contain a children array.`;
          for (const child of candidate.children) {
            const error = visitNode(child, depth + 1);
            if (error) return error;
          }
          return null;
        }
        case 'PARALLEL': {
          if (!Array.isArray(candidate.branches)) return `PARALLEL node ${candidate.id} must contain a branches array.`;
          for (const branch of candidate.branches) {
            const error = visitNode(branch, depth + 1);
            if (error) return error;
          }
          return null;
        }
        case 'NO':
        case 'NC':
        case 'R_TRIG':
        case 'F_TRIG':
          return this.isReadableAddress(address)
            ? null
            : `Node ${candidate.id} references an unavailable bit address.`;
        case 'COIL':
        case 'SET':
        case 'RESET':
          return this.isWritableAddress(address)
            ? null
            : `Node ${candidate.id} writes to an invalid or unavailable output address.`;
        case 'TON':
        case 'TOF':
          if (typeof address !== 'string' || !/^T\d+$/i.test(address.trim())) {
            return `Timer node ${candidate.id} must use a timer address such as T1.`;
          }
          return typeof candidate.presetMs === 'number'
            ? null
            : `Timer node ${candidate.id} must have a numeric preset.`;
        case 'CTU':
          if (typeof address !== 'string' || !/^C\d+$/i.test(address.trim())) {
            return `Counter node ${candidate.id} must use a counter address such as C1.`;
          }
          if (typeof candidate.preset !== 'number') {
            return `Counter node ${candidate.id} must have a numeric preset.`;
          }
          if (candidate.resetExpression !== undefined) {
            return this.validateBooleanExpression(candidate.resetExpression);
          }
          return null;
        case 'CTU_RESET':
          return typeof address === 'string' && /^C\d+$/i.test(address.trim())
            ? null
            : `Counter reset node ${candidate.id} must use a counter address such as C1.`;
        default:
          return `Node ${candidate.id} has an unsupported instruction kind.`;
      }
    };

    for (const rung of program.rungs) {
      if (!rung || typeof rung !== 'object' || Array.isArray(rung)) {
        return 'Every PLC rung must be an object.';
      }
      if (typeof rung.id !== 'string' || rung.id.trim().length === 0) {
        return 'Every PLC rung must have a non-empty ID.';
      }
      if (rungIds.has(rung.id)) return `Duplicate PLC rung ID: ${rung.id}.`;
      rungIds.add(rung.id);
      if (rung.condition !== undefined) {
        const expressionError = this.validateBooleanExpression(rung.condition);
        if (expressionError) return `Rung ${rung.id}: ${expressionError}`;
      }
      const nodeError = visitNode(rung.root, 0);
      if (nodeError) return `Rung ${rung.id}: ${nodeError}`;
    }

    return null;
  }

  private failSafeScan(dtMs: number, error: string): Record<string, number> {
    this.pendingBitWrites = null;
    const outputs: Record<string, number> = {};
    for (const address of Object.keys(this.memory.Q)) {
      this.memory.Q[address] = false;
      outputs[address] = 0;
    }
    this.lastTelemetry = {
      scanCount: this.lastTelemetry.scanCount,
      lastScanMs: dtMs,
      running: this.running,
      nodePower: {},
      error,
    };
    return outputs;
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
    this.pendingBitWrites = null;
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

    const programError = this.validateProgram(program);
    if (programError) return this.failSafeScan(safeDtMs, programError);
    if (!analogInputsV || typeof analogInputsV !== 'object' || Array.isArray(analogInputsV)) {
      return this.failSafeScan(safeDtMs, 'Input voltage image must be a record of channel voltages.');
    }

    // Keep a rollback image so an unexpected runtime exception cannot leave
    // half of a scan's timer/counter/marker writes committed.
    const previousMemory = this.snapshotMemory();

    try {
      // 1. Sample physical inputs with IEC 61131-2 hysteresis & forces
      this.sampleInputs(analogInputsV);

      // 2. Stage Q/M writes while evaluating rungs. Reads later in this same
      // scan see the most recent staged value, preserving scan-order behavior.
      this.pendingBitWrites = new Map<string, boolean>();

      // 3. Evaluate all rungs top-to-bottom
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

      // 4. Commit the last executed write for each bit in deterministic program
      // order. COIL writes on both powered and unpowered rungs; SET/RESET write
      // only when energized during a committed scan. Forces remain authoritative.
      for (const [address, value] of this.pendingBitWrites ?? []) {
        if (address.startsWith('Q')) this.memory.Q[address] = value;
        else if (address.startsWith('M')) this.memory.M[address] = value;
      }
      this.pendingBitWrites = null;

      // 5. Apply output forces & produce the final 24V/0V physical output image.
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
    } catch (error) {
      this.pendingBitWrites = null;
      this.memory = previousMemory;
      const message = error instanceof Error ? error.message : 'Unexpected PLC scan failure.';
      return this.failSafeScan(safeDtMs, `Scan aborted: ${message}`);
    }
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
