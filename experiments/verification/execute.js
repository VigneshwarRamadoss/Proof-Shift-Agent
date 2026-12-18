import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { inspect } from './verify.js';

const childPath = fileURLToPath(new URL('./child.js', import.meta.url));

export function execute(subject, trial) {
  const timestamp = new Date().toISOString();
  const before = performance.now();
  const { variant, order, initial, mode, id } = trial;
  const env = initial === null ? {} : { PROOFSHIFT_MAX_WORKERS: initial };
  const child = spawnSync(process.execPath, [childPath, variant, order, subject, mode, id], {
    env, encoding: 'utf8', timeout: 5000, windowsHide: true,
  });
  return { ...trial, timestamp, durationMs: Math.round(performance.now() - before),
    pid: child.pid, exitCode: child.status, ...inspect(trial, child, subject === 'original') };
}
