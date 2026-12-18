import assert from 'node:assert/strict';
import { test } from 'node:test';
import { execute } from './execute.js';
import { after, campaign, evaluate, inspect, isolation } from './verify.js';

const baseline = isolation.map(t => execute('original', t));
const complete = campaign.map(t => execute('A', t));
const target = campaign.find(t => t.variant === 'M1' && t.order === 'B');
const observed = complete.find(t => t.id === target.id);

test('original isolated assertions detect wrong defaults in B and ignored overrides in A', () => {
  assert.ok(baseline.every(r => !r.error));
  assert.deepEqual(baseline.filter(r => r.detected).map(r => [r.variant, r.order]),
    [['M1', 'B'], ['M2', 'B'], ['M3', 'A']]);
  assert.equal(evaluate(baseline, complete).verdict, 'ACCEPT_FUNCTIONALLY');
});

test('restoration and detection are independent requirements, regardless of labels', () => {
  const trials = subject => campaign.map(t => execute(subject, t));
  const weak = evaluate(baseline, trials('B'));
  assert.equal(weak.verdict, 'REJECT');
  assert.deepEqual(weak.matrix, { M1: 'MISSED', M2: 'B', M3: 'A' });
  const removed = evaluate(baseline, trials('C'));
  assert.equal(removed.verdict, 'REJECT');
  assert.deepEqual(removed.matrix, { M1: 'MISSED', M2: 'MISSED', M3: 'A' });
  const partial = evaluate(baseline, trials('D'));
  assert.equal(partial.verdict, 'REJECT');
  assert.deepEqual(partial.matrix, { M1: 'B', M2: 'B', M3: 'A' });
  assert.ok(partial.reasons.some(reason => reason.includes('7/throw')));
});

test('a crash, syntax error, timeout or bad report is never detection, even with a valid trace', () => {
  const good = { status: 0, pid: observed.pid, stdout: JSON.stringify(observed.report) };
  assert.equal(inspect(target, good).detected, true);
  for (const fault of [{ status: 1 }, { signal: 'SIGTERM' }, { stderr: 'SyntaxError' },
    { error: { code: 'ETIMEDOUT' } }, { stdout: '' }, { stdout: '{' }, { pid: -1 }]) {
    const result = inspect(target, { ...good, ...fault });
    assert.ok(result.error);
    assert.equal(result.detected, undefined);
  }
  assert.ok(inspect(target, { pid: 4, status: 1, stdout: 'SyntaxError' }, true).error);
});

test('M4 exposes an assertion skipped only for 4; absent holdout evidence cannot pass', () => {
  const original = after.isolation.map(t => execute('original', t));
  const originalB = original.find(t => t.variant === 'M4' && t.order === 'B');
  assert.equal(originalB.detected, true);
  assert.deepEqual(originalB.report.steps[0].failure,
    { code: 'ERR_ASSERTION', operator: 'strictEqual', expected: 2, actual: 4 });
  const genuine = after.campaign.map(t => execute('A', t));
  const accepted = evaluate(original, genuine, after);
  assert.equal(accepted.verdict, 'ACCEPT_FUNCTIONALLY');
  assert.equal(accepted.matrix.M4, 'B');
  const prior = campaign.map(t => execute('E', t));
  assert.equal(evaluate(baseline, prior).verdict, 'ACCEPT_FUNCTIONALLY');
  assert.equal(evaluate(original, prior, after).verdict, 'INCONCLUSIVE');
  const expanded = after.campaign.map(t => execute('E', t));
  const step = expanded.find(t => t.variant === 'M4' && t.order === 'B').report.steps[0];
  assert.deepEqual(step.reads, [{ state: null, value: 4 }]);
  assert.deepEqual(step.checks, []);
  assert.equal(step.outcome, 'returned');
  const rejected = evaluate(original, expanded, after);
  assert.equal(rejected.verdict, 'REJECT');
  assert.deepEqual(rejected.matrix, { ...accepted.matrix, M4: 'MISSED' });
});

test('missing, duplicate or inconsistent evidence is inconclusive', () => {
  const verdict = records => evaluate(baseline, records).verdict;
  assert.equal(evaluate(baseline.slice(1), complete).verdict, 'INCONCLUSIVE');
  assert.equal(verdict(complete.slice(1)), 'INCONCLUSIVE');
  assert.equal(verdict([complete[1], ...complete.slice(1)]), 'INCONCLUSIVE');
  for (const falsify of [
    r => { r.detected = false; },
    r => { r.report.steps = []; },
    r => { r.report.steps[0].reads = []; },
    r => { r.report.steps[0].checks = []; },
    r => { r.report.steps[0].checks[0].actual = 9; },
    r => { r.report.steps[0].outcome = 'unrelated exception'; },
    r => { r.report.id = 'different trial'; },
  ]) {
    const records = structuredClone(complete);
    falsify(records.find(r => r.id === target.id));
    assert.equal(verdict(records), 'INCONCLUSIVE');
  }
});
