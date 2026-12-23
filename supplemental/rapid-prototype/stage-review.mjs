import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';
import { hash, original, validatePatch } from '../../repair/patch.js';
import { after, evaluate } from '../../experiments/verification/verify.js';

const root = dirname(fileURLToPath(import.meta.url));
const expectedMatrix = { M1: 'B', M2: 'B', M3: 'A', M4: 'B' };

export function validateReport(report) {
  assert.equal(report.mode, 'live', 'A live report is required');
  assert.equal(report.verdict, 'ACCEPT_FUNCTIONALLY');
  assert.equal(report.merge, 'Not permitted');
  assert.equal(report.omega?.status, 'succeeded');
  assert.equal(report.patch?.target, 'experiments/env-001/scenario.js:A');
  assert.equal(report.patch.original, original);
  const patch = validatePatch(report.patch.replacement);
  assert.ok(patch, 'Candidate fails the original allowlist');
  assert.equal(patch.sha256, report.patch.candidateSha256, 'Candidate identity mismatch');
  const verified = evaluate(report.baseline, report.trials, after);
  assert.equal(verified.verdict, 'ACCEPT_FUNCTIONALLY', 'Independent replay failed');
  assert.deepEqual(verified.matrix, expectedMatrix);
  return { patch, verified };
}

export function reviewDecision({ functionalVerdict, scanStatus, scanBoundToCandidate = false }) {
  if (functionalVerdict !== 'ACCEPT_FUNCTIONALLY') return 'BLOCKED_FUNCTIONAL';
  if (!scanBoundToCandidate || scanStatus !== 'OK') return 'BLOCKED_QUALITY_GATE';
  return 'READY_FOR_HUMAN_REVIEW';
}

function runOrder(scenarioPath, order) {
  const env = { ...process.env };
  delete env.PROOFSHIFT_MAX_WORKERS;
  const child = spawnSync(process.execPath, [scenarioPath, ...order], {
    encoding: 'utf8', timeout: 5000, maxBuffer: 16384, env, windowsHide: true
  });
  assert.ifError(child.error);
  assert.equal(child.signal, null);
  assert.equal(child.status, 0, 'Staged candidate failed healthy orders');
  assert.equal(child.stderr, '');
  const result = JSON.parse(child.stdout);
  assert.deepEqual(result.steps, [...order].map(name => ({ name, before: null, after: null, failure: null })));
  return { order, exitCode: child.status, steps: result.steps };
}

export function stage(reportBytes, outputRoot = join(root, 'review-output')) {
  const report = JSON.parse(reportBytes.toString('utf8'));
  const { patch, verified } = validateReport(report);
  mkdirSync(outputRoot, { recursive: true });
  const folder = mkdtempSync(join(outputRoot, 'candidate-'));
  const destination = join(folder, 'experiments', 'env-001');
  mkdirSync(destination, { recursive: true });
  const scenarioPath = join(destination, 'scenario.js');
  const worker = readFileSync(join(root, '..', '..', 'experiments', 'env-001', 'worker-limit.js'));
  writeFileSync(join(folder, 'package.json'), '{"private":true,"type":"module"}\n', { flag: 'wx' });
  writeFileSync(scenarioPath, patch.candidate, { flag: 'wx' });
  writeFileSync(join(destination, 'worker-limit.js'), worker, { flag: 'wx' });
  assert.equal(hash(readFileSync(scenarioPath, 'utf8')), patch.sha256);
  const freshHealthyChecks = ['A', 'B', 'AB', 'BA'].map(order => runOrder(scenarioPath, order));
  const record = {
    prototype: true, runId: report.runId, sourceReportSha256: createHash('sha256').update(reportBytes).digest('hex'),
    target: 'experiments/env-001/scenario.js', candidateSha256: patch.sha256,
    functionalVerdict: verified.verdict, replayedObservations: report.baseline.length + report.trials.length,
    defectMatrix: verified.matrix, freshHealthyChecks,
    qualityGate: 'NOT_EVALUATED', scanBoundToCandidate: false,
    decision: reviewDecision({ functionalVerdict: verified.verdict }), merge: 'Not permitted',
    next: 'Apply only the staged scenario.js to a dedicated review branch. Verify the PR commit and candidate hash, and obtain a SonarQube analysis for that exact revision. Do not infer candidate approval from main or PR #1.'
  };
  writeFileSync(join(folder, 'review.json'), JSON.stringify(record, null, 2) + '\n', { flag: 'wx' });
  return { folder, record };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { folder, record } = stage(readFileSync(join(root, 'input', 'live-report.json')));
  console.log(JSON.stringify({ folder, ...record }, null, 2));
}
