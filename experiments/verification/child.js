import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { workerLimit } from './application.js';

const [variant, order, subject, mode, id] = process.argv.slice(2);
const state = () => process.env.PROOFSHIFT_MAX_WORKERS ?? null;

async function baseline() {
  const scenario = new URL('../env-001/scenario.js', import.meta.url).href;
  if (variant !== 'healthy') {
    registerHooks({
      resolve(specifier, context, next) {
        if (context.parentURL === scenario && specifier === './worker-limit.js') {
          return { url: new URL('./application.js', import.meta.url).href, shortCircuit: true };
        }
        return next(specifier, context);
      },
    });
  }
  // The original script consumes argv and emits its own assertion report.
  process.argv = [process.execPath, scenario, order];
  await import(scenario);
}

function observe(test, name) {
  const before = state();
  const reads = [];
  const checks = [];
  const injected = new Error('cleanup probe');
  let assertion;
  let outcome = 'returned';

  function read() {
    const value = workerLimit();
    reads.push({ state: state(), value });
    if (mode === 'throw') throw injected;
    return value;
  }

  function compare(operator, actual, expected) {
    checks.push({ operator, actual, expected });
    try {
      if (operator === 'strictEqual') assert.strictEqual(actual, expected);
      else assert.ok(actual >= expected);
    } catch (error) {
      if (error instanceof assert.AssertionError) assertion = error;
      throw error;
    }
  }

  try {
    const result = test({ read,
      strictEqual: (actual, expected) => compare('strictEqual', actual, expected),
      atLeast: (actual, expected) => compare('atLeast', actual, expected),
    });
    if (result !== undefined) throw new Error('Unexpected test return');
  } catch (error) {
    if (error === injected) outcome = 'injected';
    else if (assertion && error === assertion) outcome = 'assertion';
    else throw error;
  }
  return { name, before, reads, checks, outcome, after: state() };
}

if (subject === 'original') {
  await baseline();
} else {
  const { fixtures } = await import('./fixtures.js');
  const steps = Array.from(order, name => observe(fixtures[subject][name], name));
  process.stdout.write(JSON.stringify({ id, pid: process.pid, steps }));
}
