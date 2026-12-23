import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, unlinkSync, realpathSync } from 'node:fs';
import { join, resolve, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkWithCleanup } from './cleanup.mjs';

// A and B run in different processes, but share ONE isolated test workspace.
const [workspace, strategy, variant, testName, mode = 'normal'] = process.argv.slice(2);
const workRoot = fileURLToPath(new URL('../../fs-002-output/work/', import.meta.url));
const directory = resolve(workspace);
const childDir = relative(realpathSync(workRoot), realpathSync(directory));
assert.match(childDir, /^trial-[a-zA-Z0-9]+$/, 'Only a generated trial workspace is allowed');
assert.ok(['original', 'cleanup', 'weakened'].includes(strategy));
assert.ok(['healthy', 'M1', 'M2', 'M3', 'M4'].includes(variant));
assert.ok(['A', 'B'].includes(testName));
assert.ok(['normal', 'throw'].includes(mode) && (mode !== 'throw' || testName === 'A'));
const config = join(directory, 'worker-limit.txt');

function readOverride() {
  try { return readFileSync(config); }
  catch (error) { if (error.code === 'ENOENT') return null; throw error; }
}
function snapshot() { return readOverride()?.toString('base64') ?? null; }
function workerLimit() {
  const file = readOverride();
  if (file !== null) return variant === 'M3' ? 2 : Number(file.toString('utf8'));
  // Deliberately defective variants: incorrect default, and an incorrect override parser.
  return ({ healthy: 2, M1: 3, M2: 1, M3: 2, M4: 4 })[variant];
}
class InjectedFailure extends Error {}
const before = snapshot();
let assertion = null, observed = null, outcome = 'RETURNED';
function checkOverride() {
  writeFileSync(config, '3');
  if (mode === 'throw') throw new InjectedFailure('controlled exception');
  observed = workerLimit();
  assert.strictEqual(observed, 3);
}
function cleanup() {
  const previous = readOverride();
  checkWithCleanup(checkOverride, () => {
    if (previous === null) {
      try { unlinkSync(config); } catch (error) { if (error.code !== 'ENOENT') throw error; }
    } else writeFileSync(config, previous);
  });
}
try {
  if (testName === 'A') {
    if (strategy === 'original') checkOverride(); else cleanup();
  } else {
    observed = workerLimit();
    if (strategy === 'weakened') assert.ok(observed >= 2); else assert.strictEqual(observed, 2);
  }
} catch (error) {
  if (error instanceof InjectedFailure) { outcome = 'INJECTED'; process.exitCode = 2; }
  else if (error instanceof assert.AssertionError) {
    outcome = 'ASSERTION'; process.exitCode = 1;
    assertion = { code: error.code, operator: error.operator, expected: error.expected, actual: error.actual };
  } else throw error;
}
console.log(JSON.stringify({ pid: process.pid, strategy, variant, testName, mode, before, after: snapshot(), observed, outcome, assertion }));
