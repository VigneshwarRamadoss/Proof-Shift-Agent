import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, unlinkSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { hash, validateCandidate } from './candidate.mjs';
import { verifyLiveCandidate } from './run.mjs';

// Replay both accepted real reports from their saved, reviewed bodies. No model calls.
const runs = [
  ['3166641c-3ed6-4712-8716-c63f37a45895', 'ac7303ab27314e7b131956e47193196f937b8058d337fc38e81ef6ff84af4635'],
  ['50af7520-a0c0-4ed1-b918-b80b6428edf4', '4b9903afab6cb81a1a5d0172317e0c93fbc1ae42e6a039de7e8cc08e10f5467b']
];
for (const [id, expectedReportHash] of runs) {
  const bytes = readFileSync(new URL(`../../fs-002-output/live-fs-002-${id}.json`, import.meta.url));
  assert.equal(hash(bytes), expectedReportHash);
  const report = JSON.parse(bytes.toString('utf8'));
  assert.equal(report.mode, 'live');
  assert.equal(report.verdict, 'ACCEPT_FUNCTIONALLY');
  assert.equal(report.merge, 'NOT_PERMITTED');
  const patch = validateCandidate(report.patch.body);
  assert.ok(patch);
  assert.equal(patch.candidateSha256, report.patch.candidateSha256);
  const entry = new URL(`./replay-candidate-${randomUUID()}.mjs`, import.meta.url);
  writeFileSync(entry, patch.candidate, { flag: 'wx' });
  try {
    assert.equal(hash(readFileSync(entry)), report.patch.candidateSha256);
    const verified = verifyLiveCandidate(fileURLToPath(entry));
    assert.equal(verified.verdict, 'ACCEPT_FUNCTIONALLY');
    console.log(JSON.stringify({ runId: id, candidateSha256: patch.candidateSha256, verdict: verified.verdict,
      healthy: verified.healthy.length, restoration: verified.restoration.length, matrix: verified.matrix, merge: 'NOT_PERMITTED' }));
  } finally { unlinkSync(entry); }
}
