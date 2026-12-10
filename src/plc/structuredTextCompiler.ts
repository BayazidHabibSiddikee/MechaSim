import { getPlcBooleanExpression } from './booleanExpression';
import { LadderNode, PLCProgram, PLCRung } from './types';

export interface PlcCompileDiagnostic {
  severity: 'error';
  code: 'UNSUPPORTED_STATEMENT' | 'INVALID_EXPRESSION' | 'IO_OUT_OF_RANGE';
  line: number;
  message: string;
}

export interface PlcCompileResult {
  program: PLCProgram;
  diagnostics: PlcCompileDiagnostic[];
}

export interface PlcCompilerOptions {
  inputPorts?: readonly string[];
  outputPorts?: readonly string[];
}

const compiledProgramCache = new Map<string, PlcCompileResult>();

const NUMBER = '[+-]?(?:\\d+(?:\\.\\d*)?|\\.\\d+)(?:[eE][+-]?\\d+)?';
const TARGET = '[QM]\\d+(?:\\.\\d+)?';

function validateExpression(expression: string, line: number, diagnostics: PlcCompileDiagnostic[]): boolean {
  try {
    getPlcBooleanExpression(expression);
    return true;
  } catch (error) {
    diagnostics.push({
      severity: 'error',
      code: 'INVALID_EXPRESSION',
      line,
      message: error instanceof Error ? error.message : 'Invalid boolean expression',
    });
    return false;
  }
}

function validatePhysicalAddresses(
  expression: string,
  line: number,
  inputPorts: readonly string[],
  outputPorts: readonly string[],
  diagnostics: PlcCompileDiagnostic[]
): void {
  const tokens = expression.toUpperCase().match(new RegExp('(?:I|Q)\\d+\\.\\d+', 'g')) ?? [];
  for (const address of tokens) {
    const allowed = address.startsWith('I') ? inputPorts : outputPorts;
    if (!allowed.includes(address)) {
      diagnostics.push({
        severity: 'error',
        code: 'IO_OUT_OF_RANGE',
        line,
        message: address + ' is not available on the selected PLC hardware.',
      });
    }
  }
  const markers = expression.toUpperCase().match(new RegExp('M\\d+(?:\\.\\d+)?', 'g')) ?? [];
  for (const address of markers) {
    const [bank, bit] = address.slice(1).split('.').map(Number);
    const valid = bit === undefined ? bank >= 0 && bank <= 7 : bank >= 0 && bank <= 1 && bit >= 0 && bit <= 7;
    if (!valid) diagnostics.push({ severity: 'error', code: 'IO_OUT_OF_RANGE', line, message: address + ' is outside the supported marker range.' });
  }
}

function makeRung(line: number, condition: string, node: LadderNode, comment?: string): PLCRung {
  return { id: 'src-line-' + line, comment, condition, root: node };
}

function validateTargetAddress(
  target: string,
  line: number,
  outputPorts: readonly string[],
  diagnostics: PlcCompileDiagnostic[]
): boolean {
  const normalized = target.toUpperCase();
  if (normalized.startsWith('Q') && !outputPorts.includes(normalized)) {
    diagnostics.push({
      severity: 'error',
      code: 'IO_OUT_OF_RANGE',
      line,
      message: normalized + ' is not available on the selected PLC hardware.',
    });
    return false;
  }
  if (normalized.startsWith('M')) {
    const [bank, bit] = normalized.slice(1).split('.').map(Number);
    const valid = bit === undefined ? bank >= 0 && bank <= 7 : bank >= 0 && bank <= 1 && bit >= 0 && bit <= 7;
    if (!valid) {
      diagnostics.push({
        severity: 'error',
        code: 'IO_OUT_OF_RANGE',
        line,
        message: normalized + ' is outside the supported marker range M0..M7 / M0.0..M1.7.',
      });
      return false;
    }
  }
  return true;
}


function stripComments(raw: string): string {
  const slash = raw.indexOf('//');
  const hash = raw.indexOf('#');
  const cut = slash < 0 ? hash : hash < 0 ? slash : Math.min(slash, hash);
  return (cut < 0 ? raw : raw.slice(0, cut)).trim();
}

/**
 * Compiles the 2D PLC text language into the Ladder AST consumed by the
 * standalone PLC runtime. Unknown statements and invalid addresses fail closed.
 */
export function compilePlcTextProgram(
  source: string,
  options: PlcCompilerOptions = {}
): PlcCompileResult {
  const inputPorts = options.inputPorts ?? Array.from({ length: 16 }, (_, i) => 'I' + Math.floor(i / 8) + '.' + (i % 8));
  const outputPorts = options.outputPorts ?? Array.from({ length: 16 }, (_, i) => 'Q' + Math.floor(i / 8) + '.' + (i % 8));
  const cacheKey = inputPorts.join(',') + '|' + outputPorts.join(',') + '|' + (source ?? '');
  const cached = compiledProgramCache.get(cacheKey);
  if (cached) return cached;
  const diagnostics: PlcCompileDiagnostic[] = [];
  const rungs: PLCRung[] = [];

  (source ?? '').split(String.fromCharCode(10)).forEach((raw, index) => {
    const lineNumber = index + 1;
    const line = stripComments(raw.replaceAll(String.fromCharCode(13), ''));
    if (!line) return;

    let match: RegExpMatchArray | null;

    match = line.match(new RegExp('^TON\\s*\\(\\s*(T\\d+)\\s*,\\s*(.+?)\\s*,\\s*(' + NUMBER + ')\\s*\\)$', 'i'));
    if (match) {
      const address = match[1];
      const condition = match[2];
      if (!validateExpression(condition, lineNumber, diagnostics)) return;
      validatePhysicalAddresses(condition, lineNumber, inputPorts, outputPorts, diagnostics);
      rungs.push(makeRung(lineNumber, condition, {
        id: 'timer-' + lineNumber, kind: 'TON', address: address.toUpperCase(),
        presetMs: Math.min(Number.MAX_SAFE_INTEGER, Math.max(10, Number(match[3]) * 1000)),
      }, line));
      return;
    }

    match = line.match(new RegExp('^TOF\\s*\\(\\s*(T\\d+)\\s*,\\s*(.+?)\\s*,\\s*(' + NUMBER + ')\\s*\\)$', 'i'));
    if (match) {
      const address = match[1];
      const condition = match[2];
      if (!validateExpression(condition, lineNumber, diagnostics)) return;
      validatePhysicalAddresses(condition, lineNumber, inputPorts, outputPorts, diagnostics);
      rungs.push(makeRung(lineNumber, condition, {
        id: 'timer-' + lineNumber, kind: 'TOF', address: address.toUpperCase(),
        presetMs: Math.min(Number.MAX_SAFE_INTEGER, Math.max(10, Number(match[3]) * 1000)),
      }, line));
      return;
    }

    match = line.match(new RegExp('^CTU\\s*\\(\\s*(C\\d+)\\s*,\\s*(.+?)\\s*,\\s*(\\d+)(?:\\s*,\\s*(.+?))?\\s*\\)$', 'i'));
    if (match) {
      const address = match[1];
      const condition = match[2];
      const resetExpression = match[4];
      if (!validateExpression(condition, lineNumber, diagnostics)) return;
      if (resetExpression && !validateExpression(resetExpression, lineNumber, diagnostics)) return;
      validatePhysicalAddresses(condition, lineNumber, inputPorts, outputPorts, diagnostics);
      if (resetExpression) validatePhysicalAddresses(resetExpression, lineNumber, inputPorts, outputPorts, diagnostics);
      rungs.push(makeRung(lineNumber, condition, {
        id: 'counter-' + lineNumber, kind: 'CTU', address: address.toUpperCase(),
        preset: Math.max(1, Number.parseInt(match[3], 10) || 1),
        ...(resetExpression ? { resetExpression } : {}),
      }, line));
      return;
    }

    match = line.match(new RegExp('^CTU_RESET\\s*\\(\\s*(C\\d+)\\s*,\\s*(.+?)\\s*\\)$', 'i'));
    if (match) {
      const condition = match[2];
      if (!validateExpression(condition, lineNumber, diagnostics)) return;
      validatePhysicalAddresses(condition, lineNumber, inputPorts, outputPorts, diagnostics);
      rungs.push(makeRung(lineNumber, condition, {
        id: 'counter-reset-' + lineNumber, kind: 'CTU_RESET', address: match[1].toUpperCase(),
      }, line));
      return;
    }

    match = line.match(new RegExp('^(SET|RESET)\\s*\\(\\s*(' + TARGET + ')\\s*,\\s*(.+?)\\s*\\)$', 'i'));
    if (match) {
      const condition = match[3];
      const target = match[2].toUpperCase();
      if (!validateTargetAddress(target, lineNumber, outputPorts, diagnostics)) return;
      if (!validateExpression(condition, lineNumber, diagnostics)) return;
      validatePhysicalAddresses(condition, lineNumber, inputPorts, outputPorts, diagnostics);
      rungs.push(makeRung(lineNumber, condition, {
        id: 'latch-' + lineNumber, kind: match[1].toUpperCase() as 'SET' | 'RESET',
        address: target,
      }, line));
      return;
    }

    match = line.match(new RegExp('^(' + TARGET + ')\\s*:?=\\s*(.+)$', 'i'));
    if (match) {
      const condition = match[2];
      const target = match[1].toUpperCase();
      if (!validateTargetAddress(target, lineNumber, outputPorts, diagnostics)) return;
      if (!validateExpression(condition, lineNumber, diagnostics)) return;
      validatePhysicalAddresses(condition, lineNumber, inputPorts, outputPorts, diagnostics);
      rungs.push(makeRung(lineNumber, condition, {
        id: 'coil-' + lineNumber, kind: 'COIL', address: target,
      }, line));
      return;
    }

    diagnostics.push({
      severity: 'error',
      code: 'UNSUPPORTED_STATEMENT',
      line: lineNumber,
      message: 'Unsupported PLC statement: ' + line,
    });
  });

  const result = { program: { name: 'Compiled PLC Text Program', rungs }, diagnostics };
  if (compiledProgramCache.size >= 128) {
    const oldestKey = compiledProgramCache.keys().next().value;
    if (oldestKey !== undefined) compiledProgramCache.delete(oldestKey);
  }
  compiledProgramCache.set(cacheKey, result);
  return result;
}
