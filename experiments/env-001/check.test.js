import assert from 'node:assert/strict';
import test from 'node:test';
import { check, scenarios } from './check.js';

const ab = scenarios.find(scenario => scenario.name === 'A then B');
const report = steps => JSON.stringify({ pid: 42, steps });
const child = { pid: 42, status: 1, stdout: report(ab.steps), stderr: '' };

test('requires the full A then B trace, exact assertion and exit code', () => {
  assert.ok(check(ab, child).matched);
  const [a, b] = ab.steps;
  for (const steps of [[b], [a, { ...b, before: null }], [a, { ...b, failure: null }],
    [a, { ...b, failure: { ...b.failure, actual: 4 } }]]) {
    assert.equal(check(ab, { ...child, stdout: report(steps) }).matched, false);
  }
  assert.equal(check(ab, { ...child, status: 0 }).matched, false);
});

test('a crash, timeout, syntax error or incomplete report cannot reproduce the leak', () => {
  for (const fault of [
    { signal: 'SIGTERM', status: null },
    { error: { code: 'ETIMEDOUT' } },
    { stderr: 'SyntaxError', stdout: '' },
    { stdout: '{' },
    { status: 2 },
  ]) {
    const result = check(ab, { ...child, ...fault });
    assert.equal(result.actual, 'ERROR');
    assert.equal(result.matched, false);
  }
});
