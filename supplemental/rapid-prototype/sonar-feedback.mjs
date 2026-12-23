import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { validateReport } from './stage-review.mjs';

const sha = (algorithm, bytes) => createHash(algorithm).update(bytes).digest('hex');
const API = 'https://api.github.com';
const allowedRepo = 'VigneshwarRamadoss/Proof-Shift-Agent';
const allowedRepoId = 1503272219;
const allowedProject = 'VigneshwarRamadoss_Proof-Shift-Agent';
const allowedTarget = 'experiments/env-001/scenario.js';
const isCommit = value => /^[a-f0-9]{40}$/.test(value ?? '');

function checkConfig(e) {
  assert.equal(`${e.owner}/${e.repo}`, allowedRepo);
  assert.equal(e.repositoryId, allowedRepoId);
  assert.equal(e.projectKey, allowedProject);
  assert.equal(e.target, allowedTarget);
  assert.ok(Number.isSafeInteger(e.prNumber) && e.prNumber > 0);
  assert.match(e.branch, /^proofshift-candidate-[a-z0-9-]+$/);
  assert.equal(e.base, 'main');
  assert.ok(isCommit(e.commit) && isCommit(e.baseSha), 'Exact revision required');
}

function matchesPR(p, e) {
  return p?.number === e.prNumber && p.state === 'open' && p.draft === true && p.merged === false &&
    p.head?.ref === e.branch && p.head.sha === e.commit && p.head.repo?.id === e.repositoryId &&
    p.head.repo.full_name === allowedRepo && p.base?.ref === e.base && p.base.sha === e.baseSha &&
    p.base.repo?.id === e.repositoryId && p.base.repo.full_name === allowedRepo;
}

function sonarURL(value, e) {
  try {
    const u = new URL(value);
    return u.origin === 'https://sonarcloud.io' && !u.username && !u.password && !u.hash &&
      ['/dashboard', '/summary/new_code'].includes(u.pathname) &&
      u.searchParams.getAll('id').length === 1 && u.searchParams.get('id') === e.projectKey &&
      u.searchParams.getAll('pullRequest').length === 1 && u.searchParams.get('pullRequest') === String(e.prNumber) &&
      [...u.searchParams.keys()].every(k => ['id', 'pullRequest'].includes(k));
  } catch { return false; }
}

function provesPR(check, e) {
  return Array.isArray(check.pull_requests) && check.pull_requests.some(p => p.number === e.prNumber &&
    p.head?.sha === e.commit && p.head.ref === e.branch && p.head.repo?.id === e.repositoryId &&
    p.base?.ref === e.base && p.base.sha === e.baseSha && p.base.repo?.id === e.repositoryId);
}

function trustedApp(check) {
  return check.app?.id === 12526 && check.app?.slug === 'sonarqubecloud' &&
    check.app.owner?.id === 545988 && check.app.owner.login === 'SonarSource' &&
    check.name === 'SonarCloud Code Analysis';
}

export function decideFeedback(report, { expected: e, prBefore, prAfter, content, checks }, source = 'replay') {
  const result = { source, decision: 'BLOCKED_QUALITY_GATE', qualityGate: 'UNVERIFIED', merge: 'NOT_PERMITTED' };
  try {
    checkConfig(e);
    const { patch, verified } = validateReport(report);
    Object.assign(result, { functionalVerdict: verified.verdict, candidateSha256: patch.sha256, commit: e.commit, prNumber: e.prNumber });
    assert.ok(matchesPR(prBefore, e) && matchesPR(prAfter, e), 'PR/revision mismatch or draft changed');
    assert.equal(content?.type, 'file');
    assert.equal(content.path, e.target);
    assert.equal(content.encoding, 'base64');
    assert.ok(typeof content.content === 'string' && content.content.length <= 20000);
    const bytes = Buffer.from(content.content.replace(/\s/g, ''), 'base64');
    assert.equal(sha('sha256', bytes), patch.sha256, 'Remote candidate bytes differ from the verified patch');
    const blob = Buffer.concat([Buffer.from(`blob ${bytes.length}\0`), bytes]);
    assert.equal(sha('sha1', blob), content.sha, 'Git blob identity mismatch');
    assert.ok(Array.isArray(checks?.check_runs) && checks.total_count === checks.check_runs.length && checks.total_count <= 100,
      'Missing or incomplete check list');
    const sonar = checks.check_runs.filter(trustedApp);
    assert.equal(sonar.length, 1, 'Missing or ambiguous trusted SonarQube check');
    const check = sonar[0];
    assert.equal(check.head_sha, e.commit, 'Check belongs to another commit');
    assert.ok(provesPR(check, e) && sonarURL(check.details_url, e), 'Check belongs to another PR/project');
    assert.ok(Number.isSafeInteger(check.id) && check.id > 0);
    result.checkRunId = check.id;
    assert.equal(check.status, 'completed', 'Check is not completed');
    assert.ok(Number.isFinite(Date.parse(check.completed_at)), 'Completion timestamp is missing');
    assert.equal(check.conclusion, 'success', 'SonarQube check did not succeed');
    assert.equal(check.output?.title, 'Quality Gate passed', 'SonarQube did not explicitly pass the gate');
    result.qualityGate = 'PASSED';
    result.decision = source === 'live' ? 'READY_FOR_HUMAN_REVIEW' : 'REPLAY_PASSED_NO_LIVE_AUTHORIZATION';
    result.evidenceURL = check.details_url;
  } catch (error) {
    result.reason = error instanceof Error ? error.message : 'Unverified evidence';
  }
  return result;
}

// Fixed public, read-only GitHub API requests. No credentials, arbitrary hosts, writes or redirects.
async function getJSON(path) {
  const endpoint = new URL(path, API);
  assert.equal(endpoint.origin, API);
  const response = await fetch(endpoint, { redirect: 'error', signal: AbortSignal.timeout(10000),
    headers: { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'ProofShift-candidate-review' } });
  if (!response.ok) throw new Error(`GitHub read failed: HTTP ${response.status}`);
  const raw = await response.text();
  if (raw.length > 2_000_000) throw new Error('GitHub response too large');
  return JSON.parse(raw);
}

export async function collectFeedback(expected, get = getJSON) {
  checkConfig(expected);
  const base = `/repos/${expected.owner}/${expected.repo}`;
  const prPath = `${base}/pulls/${expected.prNumber}`;
  const prBefore = await get(prPath);
  assert.ok(matchesPR(prBefore, expected), 'PR revision changed before fetching evidence');
  const [content, checks] = await Promise.all([
    get(`${base}/contents/${expected.target}?ref=${expected.commit}`),
    get(`${base}/commits/${expected.commit}/check-runs?filter=latest&per_page=100`)
  ]);
  const prAfter = await get(prPath);
  return { expected, prBefore, prAfter, content, checks };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const report = JSON.parse(readFileSync(new URL('./input/live-report.json', import.meta.url), 'utf8'));
  const snapshot = JSON.parse(readFileSync(new URL('./input/sonar-feedback-snapshot.json', import.meta.url), 'utf8'));
  const mode = process.argv[2];
  let result;
  try {
    if (mode === '--live') result = decideFeedback(report, await collectFeedback(snapshot.expected), 'live');
    else if (mode === '--replay') result = decideFeedback(report, snapshot, 'replay');
    else throw new Error('Specify --live or --replay explicitly');
  } catch (error) {
    result = { source: mode, decision: 'BLOCKED_QUALITY_GATE', qualityGate: 'UNVERIFIED', merge: 'NOT_PERMITTED', reason: error.message };
  }
  console.log(JSON.stringify(result, null, 2));
  if (result.decision === 'BLOCKED_QUALITY_GATE') process.exitCode = 1;
}
