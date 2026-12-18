import { spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { check, scenarios } from './check.js';

const script = fileURLToPath(new URL('./scenario.js', import.meta.url));
const startedAt = new Date().toISOString();
const start = performance.now();
const trials = [];
const summary = [
  '# ENV-001: worker limit by test order', '',
  `Started ${startedAt} on Node ${process.version}. Each trial starts a new process without PROOFSHIFT_MAX_WORKERS.`, '',
  '| Order | Expected | Pass | Fail | Error | Matched |',
  '| --- | --- | ---: | ---: | ---: | ---: |',
];

for (const scenario of scenarios) {
  const order = scenario.steps.map(step => step.name);
  const counts = { PASS: 0, FAIL: 0, ERROR: 0 };
  let matched = 0;
  for (let attempt = 1; attempt <= 20; attempt++) {
    const timestamp = new Date().toISOString();
    const before = performance.now();
    // Absolute executable path and an empty environment: no inherited overrides or keys.
    const child = spawnSync(process.execPath, [script, ...order], {
      env: {}, encoding: 'utf8', timeout: 5000, windowsHide: true,
    });
    const durationMs = Math.round(performance.now() - before);
    const result = check(scenario, child);
    trials.push({ scenario: scenario.name, order, attempt, expected: scenario.expected,
      timestamp, durationMs, ...result });
    counts[result.actual]++;
    if (result.matched) matched++;
  }
  summary.push(`| ${scenario.name} | ${scenario.expected} | ${counts.PASS} | ${counts.FAIL} | ${counts.ERROR} | ${matched}/20 |`);
}

const durationMs = Math.round(performance.now() - start);
const success = trials.every(trial => trial.matched);
summary.push('', success
  ? 'Reproduced: A left the override at 3. Only B after A failed strict equality (expected 2, received 3) and exited with code 1.'
  : 'Not reproduced as specified. Inspect unmatched trials in the evidence.',
  '', `Total: ${trials.length} fresh processes in ${durationMs} ms. [JSON evidence](./evidence.json)`, '');
const evidence = { startedAt, durationMs, node: process.version, variable: 'PROOFSHIFT_MAX_WORKERS',
  absentValue: null, success, trials };
writeFileSync(new URL('./evidence.json', import.meta.url), JSON.stringify(evidence, null, 2) + '\n');
writeFileSync(new URL('./summary.md', import.meta.url), summary.join('\n'));
console.log(summary.join('\n'));
if (!success) process.exitCode = 1;
