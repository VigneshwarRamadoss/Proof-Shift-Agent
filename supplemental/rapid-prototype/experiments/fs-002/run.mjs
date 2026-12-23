import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync, unlinkSync, rmdirSync, realpathSync } from 'node:fs';
import { join, relative } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const out = fileURLToPath(new URL('../../fs-002-output/', import.meta.url));
const work = join(out, 'work');
const child = fileURLToPath(new URL('./scenario-child.mjs', import.meta.url));
const binary = text => Buffer.from(text).toString('base64');
const overrides = { healthy: 3, M1: 3, M2: 3, M3: 2, M4: 3 };
const defaults = { healthy: 2, M1: 3, M2: 1, M3: 2, M4: 4 };

function diskState(file) {
  try { return readFileSync(file).toString('base64'); }
  catch (error) { if (error.code === 'ENOENT') return null; throw error; }
}
function runTrial(strategy, variant, order, initial = null, mode = 'normal', entry = child) {
  mkdirSync(work, { recursive: true });
  const dir = mkdtempSync(join(work, 'trial-'));
  assert.match(relative(realpathSync(work), realpathSync(dir)), /^trial-[a-zA-Z0-9]+$/);
  const file = join(dir, 'worker-limit.txt');
  const observations = [];
  try {
    if (initial !== null) writeFileSync(file, Buffer.from(initial, 'base64'), { flag: 'wx' });
    for (const testName of order) {
      const before = diskState(file);
      const result = spawnSync(process.execPath, [entry, dir, strategy, variant, testName, mode], {
        encoding: 'utf8', timeout: 5000, maxBuffer: 16384, windowsHide: true
      });
      assert.ifError(result.error); assert.equal(result.signal, null); assert.equal(result.stderr, '');
      const event = JSON.parse(result.stdout);
      assert.equal(event.pid, result.pid);
      assert.deepEqual([event.strategy, event.variant, event.testName, event.mode], [strategy, variant, testName, mode]);
      assert.equal(event.before, before); assert.equal(event.after, diskState(file));
      const expectedAfter = testName === 'A' && strategy === 'original' ? binary('3') : before;
      assert.equal(event.after, expectedAfter, 'On-disk state differs from independent expectation');
      const expectedValue = testName === 'A' ? overrides[variant] : before === null ? defaults[variant] :
        variant === 'M3' ? 2 : Number(Buffer.from(before, 'base64').toString('utf8'));
      if (mode === 'throw') {
        assert.equal(event.outcome, 'INJECTED'); assert.equal(result.status, 2); assert.equal(event.assertion, null);
        assert.equal(event.observed, null);
      } else {
        assert.equal(event.observed, expectedValue);
        const failure = testName === 'A' ? expectedValue !== 3 : strategy === 'weakened' ? expectedValue < 2 : expectedValue !== 2;
        assert.equal(event.outcome, failure ? 'ASSERTION' : 'RETURNED');
        assert.equal(result.status, failure ? 1 : 0);
        if (failure) assert.deepEqual(event.assertion, { code: 'ERR_ASSERTION',
          operator: strategy === 'weakened' && testName === 'B' ? '==' : 'strictEqual',
          expected: strategy === 'weakened' && testName === 'B' ? true : (testName === 'A' ? 3 : 2),
          actual: strategy === 'weakened' && testName === 'B' ? false : expectedValue });
        else assert.equal(event.assertion, null);
      }
      observations.push({ ...event, exitCode: result.status });
      if (result.status !== 0) break;
    }
    assert.equal(observations.length, order.length, 'Incomplete order');
    return { strategy, variant, order, initial, mode, finalState: diskState(file), observations };
  } finally {
    // Remove only the generated config file and empty generated directory, never recursively.
    if (diskState(file) !== null) unlinkSync(file);
    rmdirSync(dir);
  }
}

// A live candidate uses the same independent oracle, but executes the generated, allowlisted source.
export function verifyLiveCandidate(entry) {
  const healthy = ['A', 'B', 'AB', 'BA'].map(order => runTrial('cleanup', 'healthy', order, null, 'normal', entry));
  for (const row of healthy) {
    assert.equal(row.finalState, null);
    assert.ok(row.observations.every(o => o.outcome === 'RETURNED'));
  }
  const restoration = [];
  for (const mode of ['normal', 'throw']) for (const initial of [null, binary('7\n')]) {
    const row = runTrial('cleanup', 'healthy', 'A', initial, mode, entry);
    assert.equal(row.finalState, initial);
    restoration.push(row);
  }
  const defects = [], matrix = {};
  for (const variant of ['M1', 'M2', 'M3', 'M4']) {
    const original = [], candidate = [];
    for (const testName of ['A', 'B']) {
      const a = runTrial('original', variant, testName);
      const b = runTrial('cleanup', variant, testName, null, 'normal', entry);
      if (a.observations[0].outcome === 'ASSERTION') original.push(testName);
      if (b.observations[0].outcome === 'ASSERTION') candidate.push(testName);
      defects.push({ variant, testName, original: a, candidate: b });
    }
    assert.ok(original.length > 0);
    assert.deepEqual(candidate, original);
    matrix[variant] = candidate;
  }
  return { healthy, restoration, defects, matrix, verdict: 'ACCEPT_FUNCTIONALLY' };
}

export function runExperiment(repetitions = 10) {
  const startedAt = new Date().toISOString();
  const reproduction = [];
  for (const order of ['A', 'B', 'AB', 'BA']) for (let i = 0; i < repetitions; i++) {
    const row = runTrial('original', 'healthy', order);
    const failures = row.observations.filter(o => o.outcome === 'ASSERTION');
    assert.equal(failures.length, order === 'AB' ? 1 : 0);
    if (order === 'AB') {
      assert.equal(failures[0].testName, 'B');
      assert.equal(failures[0].before, binary('3'));
      assert.notEqual(row.observations[0].pid, row.observations[1].pid, 'A and B need separate child processes');
    }
    reproduction.push(row);
  }
  const healthy = [];
  for (const strategy of ['cleanup', 'weakened']) for (const order of ['A', 'B', 'AB', 'BA']) {
    const row = runTrial(strategy, 'healthy', order);
    assert.equal(row.finalState, null);
    assert.ok(row.observations.every(o => o.outcome === 'RETURNED'));
    healthy.push(row);
  }
  const restoration = [];
  for (const mode of ['normal', 'throw']) for (const initial of [null, binary('7\n')]) {
    const row = runTrial('cleanup', 'healthy', 'A', initial, mode);
    assert.equal(row.finalState, initial);
    restoration.push(row);
  }
  const matrix = {}, defects = [];
  for (const variant of ['M1', 'M2', 'M3', 'M4']) {
    matrix[variant] = {};
    for (const strategy of ['original', 'cleanup', 'weakened']) {
      const failures = [];
      for (const testName of ['A', 'B']) {
        const row = runTrial(strategy, variant, testName);
        if (row.observations[0].outcome === 'ASSERTION') failures.push(testName);
        defects.push(row);
      }
      matrix[variant][strategy] = failures;
    }
    assert.ok(matrix[variant].original.length > 0);
    assert.deepEqual(matrix[variant].cleanup, matrix[variant].original, 'Repair must retain original defect detection');
  }
  const missed = Object.keys(matrix).filter(v => matrix[v].weakened.join() !== matrix[v].original.join());
  assert.deepEqual(missed, ['M1', 'M4'], 'Weakened comparator should lose detections');
  const all = [...reproduction, ...healthy, ...restoration, ...defects];
  const result = { experiment: 'FS-002', startedAt, completedAt: new Date().toISOString(),
    mode: 'manual-controlled-prototype', hypothesis: 'File state can persist across process boundaries; a valid repair must restore it and retain original defect detections.',
    reproducedOrders: reproduction.length, orderDependentFailures: repetitions, healthyCandidateOrders: healthy.filter(x => x.strategy === 'cleanup').length,
    cleanupRestoration: restoration.length, mutantsPreserved: Object.keys(matrix).length, weakenedMissed: missed, matrix,
    verdict: 'MANUAL_CANDIDATE_ACCEPT_FUNCTIONALLY', merge: 'NOT_PERMITTED',
    coverageScope: 'One controlled filesystem fixture, not arbitrary repositories. No Omega or Tirion invocation in this experiment.',
    totalTrials: all.length, childObservations: all.reduce((n, x) => n + x.observations.length, 0), reproduction, healthy, restoration, defects };
  return result;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const result = runExperiment();
  const filename = `fs-002-${result.startedAt.replaceAll(':', '-')}.json`;
  const contents = JSON.stringify(result, null, 2) + '\n';
  writeFileSync(join(out, filename), contents, { flag: 'wx' });
  const { reproduction, healthy, restoration, defects, ...summary } = result;
  console.log(JSON.stringify({ ...summary, evidenceFile: filename,
    evidenceSha256: createHash('sha256').update(contents).digest('hex') }, null, 2));
}
