import assert from 'node:assert/strict';
import { workerLimit } from './worker-limit.js';

const tests = {
  A() {
    const previous = process.env.PROOFSHIFT_MAX_WORKERS;
    try {
      process.env.PROOFSHIFT_MAX_WORKERS = '3';
      assert.strictEqual(workerLimit(), 3);
    } finally {
      if (previous === undefined) delete process.env.PROOFSHIFT_MAX_WORKERS;
      else process.env.PROOFSHIFT_MAX_WORKERS = previous;
    }
  },
  B() {
    assert.strictEqual(workerLimit(), 2);
  },
};

const state = () => process.env.PROOFSHIFT_MAX_WORKERS ?? null;
const steps = [];
for (const name of process.argv.slice(2)) {
  const before = state();
  let failure = null;
  try {
    tests[name]();
  } catch (error) {
    if (!(error instanceof assert.AssertionError)) throw error;
    const { code, operator, expected, actual } = error;
    failure = { code, operator, expected, actual };
    process.exitCode = 1;
  }
  steps.push({ name, before, after: state(), failure });
  if (failure) break;
}
process.stdout.write(JSON.stringify({ pid: process.pid, steps }));
