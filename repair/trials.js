import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { scenarios } from '../experiments/env-001/check.js';
import { execute } from '../experiments/verification/execute.js';
import { after, evaluate, inspect } from '../experiments/verification/verify.js';
import { hash, pinned } from './patch.js';

export function reproduction() {
  const raw = pinned('evidence.json');
  const { trials, variable } = JSON.parse(raw);
  const orders = scenarios.map(scenario => {
    const group = trials.filter(t => t.scenario === scenario.name);
    if (group.length !== 20 || !group.every(t => t.actual === scenario.expected &&
        t.matched && isDeepStrictEqual(t.steps, scenario.steps))) throw new Error('Incomplete reproduction');
    const { order, actual, steps } = group[0];
    return { order, actual, count: group.length, steps };
  });
  return { variable, orders, evidenceSha256: hash(raw) };
}

const entry = fileURLToPath(new URL('./candidate-child.js', import.meta.url));
function runCandidate(t, body) {
  const timestamp = new Date().toISOString();
  const start = performance.now();
  const child = spawnSync(process.execPath, [entry, t.variant, t.order, 'candidate', t.mode, t.id], {
    input: body, encoding: 'utf8', timeout: 5000, maxBuffer: 16384, windowsHide: true,
    env: t.initial === null ? {} : { PROOFSHIFT_MAX_WORKERS: t.initial },
  });
  return { ...t, timestamp, durationMs: Math.round(performance.now() - start),
    pid: child.pid, exitCode: child.status, ...inspect(t, child) };
}

export function verify(body, deadline, observe = () => {}) {
  // Synchronous child processes block timer callbacks, so also check the clock directly.
  function checkBudget() {
    if (performance.now() + 5000 > deadline) throw new Error('Verification time limit');
  }
  const baseline = after.isolation.map(t => {
    checkBudget();
    const result = execute('original', t);
    observe(`verified:${t.id}`);
    return result;
  });
  const trials = after.campaign.map(t => {
    checkBudget();
    return runCandidate(t, body);
  });
  return { baseline, trials, ...evaluate(baseline, trials, after) };
}
