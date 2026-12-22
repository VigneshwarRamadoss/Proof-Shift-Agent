import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { offline } from './mock.js';
import { hash } from './patch.js';
import { runRepair } from './workflow.js';

const root = mkdtempSync(join(tmpdir(), 'env-001-'));
const startedAt = new Date().toISOString();
const cases = [];
const statePath = id => join(root, id, 'state.json');
const read = id => JSON.parse(readFileSync(statePath(id), 'utf8'));
const calls = worker => worker.events.filter(e => e.startsWith('call:'));
const matrix = { M1: 'B', M2: 'B', M3: 'A', M4: 'B' };

async function worker(runId, boundary) {
  const child = fork(new URL('./recovery-child.js', import.meta.url), [root, runId, boundary], {
    execArgv: [], env: { SystemRoot: process.env.SystemRoot, OMEGA_FI_TRACING: 'off', OMEGA_TELEMETRY: '0' },
    timeout: 75000,
  });
  const events = [];
  let report, interrupted = false;
  child.on('message', message => {
    if (message.report) report = message.report;
    else events.push(message.event);
    if (message.event === boundary) interrupted = child.kill('SIGKILL');
  });
  const [code, signal] = await once(child, 'close');
  if (['resume', 'control'].includes(boundary)) {
    assert.equal(code, 0);
    assert.equal(report.runId, runId);
  } else {
    assert.ok(interrupted);
    assert.equal(signal, 'SIGKILL');
    assert.equal(report, undefined);
  }
  return { pid: child.pid, code, signal, events, report };
}

// Compare the full observations except process identity and wall-clock metadata.
function comparable({ verdict, matrix, reasons, baseline, trials, patch, finding }) {
  const normalize = ({ pid, timestamp, durationMs, report: { pid: childPid, ...trace }, ...rest }) =>
    ({ ...rest, trace });
  return { verdict, matrix, reasons, patch, finding, baseline: baseline.map(normalize), trials: trials.map(normalize) };
}
let control;
const controlId = randomUUID();
before(async () => {
  const { report, ...execution } = await worker(controlId, 'control');
  assert.equal(report.verdict, 'ACCEPT_FUNCTIONALLY');
  assert.deepEqual(report.matrix, matrix);
  assert.equal(report.baseline.length, 10);
  assert.equal(report.trials.length, 15);
  control = comparable(report);
  cases.push({ boundary: 'control', execution, matrix: report.matrix, verdict: report.verdict,
    baseline: report.baseline.length, candidate: report.trials.length, observationHash: hash(JSON.stringify(control)) });
});
after(() => {
  rmSync(root, { recursive: true, force: true });
  if (process.env.PROOFSHIFT_RECOVERY_EVIDENCE === '1') {
    const file = new URL(`../runs/recovery-mock-${startedAt.replaceAll(':', '-')}.json`, import.meta.url);
    writeFileSync(file, JSON.stringify({ startedAt, endedAt: new Date().toISOString(), node: process.version,
      mode: 'offline mock', cases }, null, 2) + '\n', { flag: 'wx' });
    console.log('Evidence:', file.pathname.split('/').at(-1));
  }
});

for (const boundary of ['checkpoint:investigate', 'checkpoint:propose', 'verified:healthy/A/absent/normal',
  'saved:investigate', 'saved:propose', 'call:investigate', 'call:propose']) {
  test(`forced exit at ${boundary}: recover without duplicate requests or stop safely`, async () => {
    const runId = randomUUID();
    const first = await worker(runId, boundary);
    const { state } = read(runId);
    const { report, ...restart } = await worker(runId, 'resume');
    const entry = { boundary, runId, first, restart, completed: state.checkpoint.completedNodeIds,
      next: state.checkpoint.nextNodeIds, verdict: report.verdict };
    assert.notEqual(first.pid, restart.pid);
    assert.equal(first.events.at(-1), boundary);
    if (boundary.startsWith('call:')) {
      assert.equal(state.requests[boundary.split(':')[1]].status, 'pending');
      assert.equal(report.verdict, 'INCONCLUSIVE');
      assert.deepEqual(restart.events, []);
    } else {
      assert.deepEqual([...calls(first), ...calls(restart)], ['call:investigate', 'call:propose']);
      for (const stage of state.checkpoint.completedNodeIds) {
        assert.ok(!restart.events.includes(`checkpoint:${stage}`));
      }
      if (boundary.startsWith('saved:')) assert.ok(restart.events.includes(boundary.replace('saved:', 'reuse:')));
      assert.deepEqual(report.matrix, matrix);
      assert.deepEqual(comparable(report), control);
      entry.matrix = report.matrix;
      entry.observationHash = hash(JSON.stringify(comparable(report)));
    }
    cases.push(entry);
  });
}

async function resumeControl() {
  let attempts = 0;
  const unexpected = () => { attempts++; throw Error('Unexpected request'); };
  const mock = offline();
  const events = [];
  const report = await runRepair({ ...mock, root, runId: controlId, resume: true,
    investigator: { ...mock.investigator, generate: unexpected }, propose: unexpected, observe: e => events.push(e) });
  assert.equal(attempts, 0);
  assert.deepEqual(events, []);
  return report;
}

test('completed verification is re-evaluated without rerunning trials', async () => {
  const report = await resumeControl();
  assert.deepEqual(comparable(report), control);
  cases.push({ boundary: 'completed', verdict: report.verdict, repeatedCalls: 0 });
});

test('missing request claim blocks reuse even with an intact checkpoint', async () => {
  const claim = join(root, controlId, 'propose.json');
  const original = readFileSync(claim);
  rmSync(claim);
  try {
    const report = await resumeControl();
    assert.equal(report.verdict, 'INCONCLUSIVE');
    cases.push({ fault: 'missingClaim', verdict: report.verdict, repeatedCalls: 0 });
  } finally {
    writeFileSync(claim, original);
  }
});

test('provider error leaves a pending record and no retry or diagnostics', async () => {
  const runId = randomUUID();
  let attempts = 0;
  const propose = () => { attempts++; throw Error('private provider error'); };
  for (const resume of [false, true]) {
    const report = await runRepair({ ...offline(), root, runId, resume, propose });
    assert.equal(report.verdict, 'INCONCLUSIVE');
    assert.equal(attempts, 1);
    assert.equal(read(runId).state.requests.propose.status, 'pending');
    assert.ok(!JSON.stringify([report, read(runId)]).includes('private provider error'));
  }
  cases.push({ fault: 'providerError', attempts, verdict: 'INCONCLUSIVE' });
});

test('missing, corrupted, unrelated or ambiguous recovery data cannot authorize work', async () => {
  const file = statePath(controlId);
  const original = readFileSync(file);
  const faults = {
    missing: () => rmSync(file),
    truncated: () => writeFileSync(file, '{'),
    checksum: () => writeFileSync(file, original.toString().replace('after_superstep', 'failed')),
    noCheckpoint: s => delete s.checkpoint,
    wrongFrontier: s => { s.checkpoint.nextNodeIds = ['investigate']; },
    foreignRun: s => { s.requests.propose.binding.runId = randomUUID(); },
    wrongStage: s => { s.requests.investigate.binding.stage = 'propose'; },
    wrongRequest: s => { s.requests.propose.binding.requestHash = hash('other'); },
    wrongResponse: s => { s.requests.propose.response += ' '; },
    missingRecord: s => delete s.requests.propose,
    unknownStatus: s => { s.requests.investigate.status = 'unknown'; },
    incompleteTrials: s => { s.verification.trials.pop(); },
  };
  for (const [fault, change] of Object.entries(faults)) {
    const { state } = JSON.parse(original);
    change(state);
    if (!['missing', 'truncated', 'checksum'].includes(fault)) {
      writeFileSync(file, JSON.stringify({ state, sha256: hash(JSON.stringify(state)) }));
    }
    try {
      const report = await resumeControl();
      assert.equal(report.verdict, 'INCONCLUSIVE', fault);
      cases.push({ fault, verdict: report.verdict, repeatedCalls: 0 });
    } finally {
      writeFileSync(file, original);
    }
  }
});
