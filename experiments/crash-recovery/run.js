import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const now = () => new Date().toISOString();
const startedAt = now();
const directory = `crash-recovery-${startedAt.replaceAll(':', '-')}`;
const cwd = fileURLToPath(new URL(`../../runs/${directory}/`, import.meta.url));
const version = JSON.parse(readFileSync(new URL('../../node_modules/@future-agi/omega-core/package.json', import.meta.url))).version;
assert.equal(version, '1.5.0');
mkdirSync(cwd);
const report = { startedAt, omega: version, node: process.version, mode: 'offline tools only',
  events: [], executions: { add: 0, double: 0 }, passed: false };
function record(event, details = {}) {
  report.events.push({ at: now(), event, ...details });
}
function inspectCheckpoint(event) {
  const bytes = readFileSync(join(cwd, 'checkpoint.json'));
  const { phase, completedNodeIds, nextNodeIds } = JSON.parse(bytes);
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  record(event, { phase, completedNodeIds, nextNodeIds, sha256 });
  assert.equal(phase, 'after_superstep');
  assert.deepEqual(completedNodeIds, ['input', 'add']);
  assert.deepEqual(nextNodeIds, ['double']);
  return sha256;
}

async function launch(mode) {
  const child = fork(new URL('./worker.js', import.meta.url), [mode], {
    cwd, execArgv: [], env: { SystemRoot: process.env.SystemRoot },
  });
  record('spawn', { mode, pid: child.pid });
  let failure, beforeKill, result;
  const timer = setTimeout(() => {
    failure = Error('Worker timed out');
    child.kill('SIGKILL');
  }, 60000);
  child.on('message', message => {
    try {
      if (message.stage) {
        const { stage, value } = message;
        assert.ok(Object.hasOwn(report.executions, stage));
        report.executions[stage]++;
        record('entered', { mode, stage, value });
        if (stage === 'double' && mode === 'start') {
          beforeKill = inspectCheckpoint('before kill');
          assert.ok(child.kill('SIGKILL'));
          record('kill requested', { pid: child.pid, signal: 'SIGKILL' });
        }
      } else {
        result = message;
        record('result', { status: result.status, output: result.output });
      }
    } catch (error) {
      failure = error;
      child.kill('SIGKILL');
    }
  });
  try {
    const [code, signal] = await once(child, 'close');
    record('closed', { mode, code, signal });
    if (failure) throw failure;
    if (mode === 'start') {
      assert.ok(beforeKill);
      assert.equal(signal, 'SIGKILL');
      assert.equal(inspectCheckpoint('after exit'), beforeKill);
    } else {
      assert.equal(code, 0);
      assert.deepEqual(result, { status: 'succeeded', output: 42 });
    }
  } finally {
    clearTimeout(timer);
  }
}

try {
  await launch('start');
  await launch('resume');
  assert.deepEqual(report.executions, { add: 1, double: 2 });
  assert.deepEqual(report.events.filter(e => e.event === 'entered').map(e => [e.mode, e.stage, e.value]),
    [['start', 'add', 20], ['start', 'double', 21], ['resume', 'double', 21]]);
  report.passed = true;
} finally {
  report.endedAt = now();
  writeFileSync(join(cwd, 'report.json'), JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
  console.log(directory, report);
}
