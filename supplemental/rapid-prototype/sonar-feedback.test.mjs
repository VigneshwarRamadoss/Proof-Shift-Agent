import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { collectFeedback, decideFeedback } from './sonar-feedback.mjs';

const read = filename => JSON.parse(readFileSync(new URL(`./input/${filename}`, import.meta.url), 'utf8'));
const report = () => read('live-report.json');
const sample = () => read('sonar-feedback-snapshot.json');
const check = s => s.checks.check_runs[0];

test('observed live check snapshot is cryptographically bound to the saved candidate; replay never authorizes live review', () => {
  const result = decideFeedback(report(), sample());
  assert.equal(result.qualityGate, 'PASSED');
  assert.equal(result.checkRunId, 158628307951);
  assert.equal(result.decision, 'REPLAY_PASSED_NO_LIVE_AUTHORIZATION');
  assert.equal(result.merge, 'NOT_PERMITTED');
});

const adversarialCases = [
  ['PR head changed after request', s => { s.prAfter.head.sha = 'f'.repeat(40); }],
  ['base revision changed', s => { s.prAfter.base.sha = 'f'.repeat(40); }],
  ['PR is no longer a draft', s => { s.prAfter.draft = false; }],
  ['candidate content changed', s => { s.content.content = Buffer.from('changed').toString('base64'); }],
  ['Git blob mismatch', s => { s.content.sha = 'f'.repeat(40); }],
  ['another commit has a passing check', s => { check(s).head_sha = 'f'.repeat(40); }],
  ['fake app impersonates SonarQube', s => { check(s).app.id = 123; }],
  ['wrong project or PR link', s => { check(s).details_url = check(s).details_url.replace('pullRequest=2', 'pullRequest=1'); }],
  ['unassociated PR check', s => { check(s).pull_requests = []; }],
  ['scan pending', s => { check(s).status = 'in_progress'; }],
  ['scan failed', s => { check(s).conclusion = 'failure'; }],
  ['scan skipped', s => { check(s).conclusion = 'skipped'; }],
  ['success without explicit quality gate pass', s => { check(s).output.title = 'Analysis complete'; }],
  ['no check', s => { s.checks = { total_count: 0, check_runs: [] }; }],
  ['multiple conflicting checks', s => { s.checks.check_runs.push({ ...check(s), id: 777, conclusion: 'failure' }); s.checks.total_count = 2; }],
  ['incomplete check pagination', s => { s.checks.total_count = 200; }],
];
for (const [name, mutate] of adversarialCases) test(`fail closed: ${name}`, () => {
  const s = sample(); mutate(s);
  const result = decideFeedback(report(), s);
  assert.equal(result.decision, 'BLOCKED_QUALITY_GATE');
  assert.equal(result.merge, 'NOT_PERMITTED');
});

test('functional failure cannot be overridden by an authentic static check', () => {
  const r = report(); r.trials.pop();
  assert.equal(decideFeedback(r, sample()).decision, 'BLOCKED_QUALITY_GATE');
});

test('read-only collector pins both immutable API requests and rechecks PR head', async () => {
  const s = sample(), calls = [];
  const collected = await collectFeedback(s.expected, async path => {
    calls.push(path);
    if (path.endsWith('/pulls/2')) return s.prBefore;
    if (path.includes('/contents/')) return s.content;
    if (path.includes('/check-runs?')) return s.checks;
    throw Error('Unexpected path');
  });
  assert.equal(calls.length, 4);
  assert.equal(calls[0], calls.at(-1));
  assert.ok(calls[1].endsWith(`?ref=${s.expected.commit}`));
  assert.ok(calls[2].includes(`/commits/${s.expected.commit}/check-runs`));
  assert.equal(decideFeedback(report(), collected).decision, 'REPLAY_PASSED_NO_LIVE_AUTHORIZATION');
});

test('read-only collector stops if the initial revision no longer matches', async () => {
  const s = sample(); s.prBefore.head.sha = 'f'.repeat(40);
  let calls = 0;
  await assert.rejects(collectFeedback(s.expected, async () => { calls++; return s.prBefore; }));
  assert.equal(calls, 1);
});
