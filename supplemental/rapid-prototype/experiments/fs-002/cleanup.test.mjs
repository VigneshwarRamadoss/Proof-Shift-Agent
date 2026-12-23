import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkWithCleanup } from './cleanup.mjs';

test('cleanup executes and preserves a test error', () => {
  const primary = new Error('test');
  let restored = false;
  assert.throws(() => checkWithCleanup(() => { throw primary; }, () => { restored = true; }), error => error === primary);
  assert.ok(restored);
});
test('cleanup-only failure is not swallowed', () => {
  const cleanup = new Error('restore');
  assert.throws(() => checkWithCleanup(() => {}, () => { throw cleanup; }), error => error === cleanup);
});
test('simultaneous failures preserve both causes rather than masking the test error', () => {
  const primary = new Error('test'), cleanup = new Error('restore');
  assert.throws(() => checkWithCleanup(() => { throw primary; }, () => { throw cleanup; }),
    error => error instanceof AggregateError && error.errors[0] === primary && error.errors[1] === cleanup);
});
