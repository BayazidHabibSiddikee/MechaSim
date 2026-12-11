import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { resolve } from 'node:path';

const execFileAsync = promisify(execFile);
const root = resolve(new URL('..', import.meta.url).pathname);
const fixtureDir = resolve(root, 'validation/ngspice');
const expectedVersion = process.env.NGSPICE_VERSION ?? '45.2';

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function parseMeasures(output) {
  const measures = {};
  for (const line of output.split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Za-z][\w]*)\s*=\s*([-+]?\d(?:[\d.eE+-]*\d)?|[-+]?\d(?:\.\d*)?[eE][-+]?\d+)\s*$/);
    if (match) measures[match[1].toLowerCase()] = Number(match[2]);
  }
  return measures;
}

function checkClose(name, actual, expected, absolute, relative = absolute) {
  const error = Math.abs(actual - expected);
  const limit = Math.max(absolute, Math.abs(expected) * relative);
  assert(Number.isFinite(actual), `${name}: ngspice returned ${actual}`);
  assert(error <= limit, `${name}: ${actual} differs from ${expected} by ${error} (limit ${limit})`);
}

async function runFixture(file) {
  const tempDir = await mkdtemp('/tmp/mechasim-ngspice-');
  const logFile = resolve(tempDir, 'run.log');
  try {
    const { stdout, stderr } = await execFileAsync('ngspice', ['-b', '-o', logFile, resolve(fixtureDir, file)], {
      maxBuffer: 4 * 1024 * 1024,
    });
    const log = await readFile(logFile, 'utf8');
    assert(!/fatal error|error\s*:/i.test(log), `${file}: ngspice reported an error\n${log}`);
    const measures = parseMeasures(`${stdout}\n${stderr}\n${log}`);
    if (file === 'operating-point-divider.cir') {
      const out = log.match(/^\s*out\s+([-+]?\d+(?:\.\d+)?(?:e[-+]?\d+)?)/im);
      const current = log.match(/^\s*v1#branch\s+([-+]?\d+(?:\.\d+)?(?:e[-+]?\d+)?)/im);
      measures.op_vout = out ? Number(out[1]) : Number.NaN;
      measures.op_iin = current ? Number(current[1]) : Number.NaN;
    }
    if (file === 'ac-rc.cir') {
      const row = log.match(/^0\s+[-+]?\d+(?:\.\d+)?(?:e[-+]?\d+)?\s+([-+]?\d+(?:\.\d+)?(?:e[-+]?\d+)?)\s+([-+]?\d+(?:\.\d+)?(?:e[-+]?\d+)?)/im);
      measures.ac_gain = row ? Number(row[1]) : Number.NaN;
      measures.ac_phase = row ? Number(row[2]) * (180 / Math.PI) : Number.NaN;
    }
    return measures;
  } finally {
    await rm(tempDir, { recursive: true, force: true });
  }
}

const version = await execFileAsync('ngspice', ['-v']);
assert(version.stdout.includes(`ngspice-${expectedVersion}`), `Expected ngspice ${expectedVersion}, got:\n${version.stdout}`);

const op = await runFixture('operating-point-divider.cir');
checkClose('op.vout', op.op_vout, 12, 1e-9, 1e-9);
checkClose('op.iin', op.op_iin, -0.25, 1e-9, 1e-9);

const dc = await runFixture('dc-divider.cir');
checkClose('dc.vout', dc.dc_vout, 2.5, 1e-9, 1e-9);
checkClose('dc.iin', dc.dc_iin, -0.0025, 1e-9, 1e-9);

const tran = await runFixture('transient-rc.cir');
checkClose('tran.vtau', tran.tran_vtau, 10 * (1 - Math.exp(-1)), 0.03, 0.01);
checkClose('tran.vfinal', tran.tran_vfinal, 10 * (1 - Math.exp(-5)), 0.03, 0.003);

const ac = await runFixture('ac-rc.cir');
const expectedGain = 1 / Math.sqrt(2);
checkClose('ac.gain', ac.ac_gain, expectedGain, 0.01, 0.02);
checkClose('ac.phase', ac.ac_phase, -45, 1.5, 0.05);

console.log(JSON.stringify({ version: expectedVersion, fixtures: 4, status: 'passed' }));
