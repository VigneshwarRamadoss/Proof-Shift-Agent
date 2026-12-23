import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { morningReport } from './morning-report.mjs';

const id = '11111111-1111-4111-8111-111111111111';
const other = '22222222-2222-4222-8222-222222222222';
const hash = data => createHash('sha256').update(data).digest('hex').toUpperCase();

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'proofshift-morning-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const dir = join(root, 'runs');
  mkdirSync(dir);
  const logPath = join(dir, 'night.jsonl');
  const manifestPath = join(dir, 'manifest.json');
  const filename = `local-repair-${id}-${other}.json`;
  const report = { runId: id, verdict: 'INCONCLUSIVE' };
  const entry = { ...report, path: `runs/${filename}` };
  const events = [
    { event: 'NIGHT_START', nightId: other, model: 'test', timestamp: '2026-01-01T00:00:00.000Z' },
    { event: 'JOB_START', runId: id, timestamp: '2026-01-01T00:00:01.000Z' },
    { event: 'JOB_COMPLETE', ...report, report: entry.path, timestamp: '2026-01-01T00:00:04.000Z' },
    { event: 'NIGHT_COMPLETE', counts: { ACCEPT_FUNCTIONALLY: 0, REJECT: 0, INCONCLUSIVE: 1 },
      elapsedHours: 5 / 3600, timestamp: '2026-01-01T00:00:05.000Z' }
  ];
  const manifest = { start: events[0], completion: events[3], reports: [entry] };
  function run({ missing = false, tamper = '', suffix = '' } = {}) {
    const bytes = JSON.stringify(report);
    entry.sha256 = hash(bytes);
    if (!missing) writeFileSync(join(dir, filename), bytes + tamper);
    const log = events.map(row => JSON.stringify(row)).join('\r\n') + '\r\n';
    manifest.logSha256 = hash(log);
    writeFileSync(logPath, log + suffix);
    writeFileSync(manifestPath, JSON.stringify(manifest));
    return morningReport(logPath, manifestPath);
  }
  return { events, manifest, entry, report, run };
}

function invalid(result, reason) {
  assert.equal(result.ok, false);
  assert.match(result.markdown, reason);
  assert.doesNotMatch(result.markdown, /acceptance: [\d.]+%/);
}

test('valid evidence produces deterministic Markdown with separate wall and execution times', t => {
  const { run, report } = fixture(t);
  report.diagnostic = { provider: 'tirion', stage: 'propose', failureCategory: 'TIMEOUT' };
  const result = run();
  assert.deepEqual(run(), result);
  assert.equal(result.ok, true);
  assert.match(result.markdown, /acceptance: 0\.00%/);
  assert.match(result.markdown, /5\.000 s.*3\.000 s/);
  assert.match(result.markdown, /TIMEOUT \(1\)/);
  assert.match(result.markdown, /1 verified/);
  assert.match(result.markdown, /does not authorise a merge/);
  assert.match(result.markdown, /SonarQube approval is unverified/);
});

test('hashes cover raw log bytes, including whitespace', t => {
  invalid(fixture(t).run({ suffix: ' ' }), /Log SHA-256 mismatch/);
});

for (const [name, mutate, reason] of [
  ['duplicate start', rows => rows.splice(1, 0, rows[1]), /Duplicate start/],
  ['duplicate completion', rows => rows.splice(2, 0, rows[2]), /Duplicate completion/],
  ['unmatched completion', rows => rows.splice(1, 1), /Unmatched completion/],
  ['unfinished experiment', rows => rows.splice(2, 1), /Unfinished experiment/],
  ['truncated night', rows => rows.pop(), /Missing NIGHT_COMPLETE/],
  ['out-of-order timestamps', rows => { rows[2].timestamp = rows[0].timestamp; }, /timestamp/],
  ['inconsistent duration', rows => { rows[3].elapsedHours = 1; }, /elapsed duration/],
  ['mismatched counts', rows => { rows[3].counts.REJECT++; }, /Verdict counts/],
  ['unknown verdict', rows => { rows[2].verdict = 'PASS'; }, /Invalid verdict/]
]) {
  test(`withholds metrics for ${name} even with a matching hash`, t => {
    const { events, run } = fixture(t);
    mutate(events);
    invalid(run(), reason);
  });
}

test('rejects incomplete, repeated or inconsistent manifest entries', t => {
  const { entry, manifest, run } = fixture(t);
  manifest.reports = [];
  invalid(run(), /Incomplete manifest/);
  manifest.reports = [entry, entry];
  invalid(run(), /duplicate manifest/);
  manifest.reports.pop();
  entry.verdict = 'REJECT';
  invalid(run(), /Inconsistent report metadata/);
});

test('rejects traversal, absolute paths, wrong IDs and unexpected filenames even if the log agrees', t => {
  const { entry, events, run } = fixture(t);
  const path = entry.path;
  for (const bad of [`runs/../${path}`, `/${path}`, `C:\\${path}`, path.replace(id, other),
    path.replace('/', '\\'), `${path}.bak`, 'runs/other.json']) {
    events[2].report = entry.path = bad;
    invalid(run(), /Unsafe report path/);
  }
});

test('unavailable and hash-mismatched reports are distinct and cannot substantiate causes', t => {
  const { report, run } = fixture(t);
  report.diagnostic = { provider: 'tirion', stage: 'propose', failureCategory: 'TIMEOUT' };
  const missing = run({ missing: true });
  assert.equal(missing.ok, false);
  assert.match(missing.markdown, /1 unavailable, 0 corrupt/);
  const corrupt = run({ tamper: ' ' });
  assert.equal(corrupt.ok, false);
  assert.match(corrupt.markdown, /0 unavailable, 1 corrupt/);
  assert.match(corrupt.markdown, /SHA-256 mismatch/);
  assert.doesNotMatch(missing.markdown + corrupt.markdown, /TIMEOUT/);
});

test('unknown causes stay unknown; a matching hash cannot excuse the wrong run ID', t => {
  const { report, run } = fixture(t);
  report.reasons = ['Could not complete: Run Omega investigator'];
  assert.match(run().markdown, /Investigation incomplete; cause unknown/);
  report.runId = other;
  const result = run();
  assert.equal(result.ok, false);
  assert.match(result.markdown, /identity or verdict mismatch/);
});
