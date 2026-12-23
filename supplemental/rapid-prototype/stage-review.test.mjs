import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { reviewDecision, validateReport } from './stage-review.mjs';

const input = () => JSON.parse(readFileSync(new URL('./input/live-report.json', import.meta.url), 'utf8'));
test('real saved live report: revalidate all 25 independent observations and exact candidate', () => {
  const { patch, verified } = validateReport(input());
  assert.equal(verified.verdict, 'ACCEPT_FUNCTIONALLY');
  assert.equal(patch.sha256, input().patch.candidateSha256);
});
test('reject tampered candidate and changed hash', () => {
  const report = input();
  report.patch.replacement = report.patch.replacement.replace('workerLimit(), 3', 'workerLimit(), 2');
  assert.throws(() => validateReport(report));
  const another = input();
  another.patch.candidateSha256 = '0'.repeat(64);
  assert.throws(() => validateReport(another));
});
test('reject missing or modified independent verification evidence', () => {
  const report = input();
  report.trials.pop();
  assert.throws(() => validateReport(report));
  const another = input();
  another.trials[0].detected = !another.trials[0].detected;
  assert.throws(() => validateReport(another));
});
test('mock results cannot become live review artifacts', () => {
  const report = input();
  report.mode = 'mock';
  assert.throws(() => validateReport(report));
});
test('unknown, failed, or unrelated scan blocks review; bound passing scan permits human review only', () => {
  const functionalVerdict = 'ACCEPT_FUNCTIONALLY';
  for (const scanStatus of ['NONE', 'ERROR', 'OK', undefined]) {
    assert.equal(reviewDecision({ functionalVerdict, scanStatus }), 'BLOCKED_QUALITY_GATE');
  }
  assert.equal(reviewDecision({ functionalVerdict, scanStatus: 'ERROR', scanBoundToCandidate: true }), 'BLOCKED_QUALITY_GATE');
  assert.equal(reviewDecision({ functionalVerdict, scanStatus: 'OK', scanBoundToCandidate: true }), 'READY_FOR_HUMAN_REVIEW');
  assert.equal(reviewDecision({ functionalVerdict: 'REJECT', scanStatus: 'OK', scanBoundToCandidate: true }), 'BLOCKED_FUNCTIONAL');
});
