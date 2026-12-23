import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync, unlinkSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { hash, validateCandidate, candidateDiagnostic } from './candidate.mjs';
import { verifyLiveCandidate } from './run.mjs';

const body = `const previous = readOverride();
try { checkOverride(); } finally {
  if (previous === null) {
    try { unlinkSync(config); } catch (error) { if (error.code !== 'ENOENT') throw error; }
  } else { writeFileSync(config, previous); }
}`;
test('accept only reviewed cleanup grammar and produce actual candidate source', () => {
  const patch = validateCandidate(body);
  assert.ok(patch);
  assert.ok(patch.candidate.includes('function cleanup() {'));
  assert.ok(validateCandidate('```js\n' + body + '\n```'));
  assert.ok(validateCandidate(body.replaceAll('previous', 'saved').replaceAll('error', 'err').replace("'ENOENT'", '"ENOENT"')));
  assert.ok(validateCandidate('function cleanup() {\n' + body + '\n}'));
});
const reverse = `const previous = readOverride(); try { checkOverride(); } finally { if (previous !== null) { writeFileSync(config, previous); } else { try { unlinkSync(config); } catch (error) { if (error.code !== 'ENOENT') throw error; } } }`;
test('accept equivalent reversed branch but reject an incorrectly reversed condition', () => {
  assert.ok(validateCandidate(reverse));
  assert.equal(validateCandidate(reverse.replace('!== null', '=== null')), null);
  const diagnostic = candidateDiagnostic('process.exit(0);');
  assert.equal(diagnostic.automaticRetry, false);
  assert.equal(typeof diagnostic.rawSha256, 'string');
  assert.ok(!JSON.stringify(diagnostic).includes('process.exit'));
});
test('deterministic wrapper extraction rejects malformed or oversized fences and trailing code', () => {
  assert.equal(validateCandidate('```python\n' + body + '\n```'), null);
  assert.equal(validateCandidate('```js\n' + body), null);
  assert.equal(validateCandidate('```js\n' + body + '\n```\nprocess.exit(0);'), null);
  assert.equal(validateCandidate(' '.repeat(2001) + body), null);
});
test('reject weakened assertion, unrelated filesystem target, missed restoration, unhandled exception, and arbitrary suffix', () => {
  for (const bad of [body.replace('checkOverride()', 'assert.ok(true)'), body.replace('unlinkSync(config)', 'unlinkSync(other)'),
    body.replace('writeFileSync(config, previous)', 'writeFileSync(config, 3)'), body.replace("'ENOENT'", "'EACCES'"),
    body + '\nprocess.exit(0);', body.replace('finally', 'catch'), body.replace('const previous', 'constprevious')]) {
    assert.equal(validateCandidate(bad), null);
  }
});
test('mock reviewed candidate actually executes reversed branch across fresh processes and preserves four defects', () => {
  const patch = validateCandidate(reverse.replaceAll('previous', 'saved'));
  const entry = new URL(`./test-candidate-${randomUUID()}.mjs`, import.meta.url);
  writeFileSync(entry, patch.candidate, { flag: 'wx' });
  try {
    assert.equal(hash(readFileSync(entry)), patch.candidateSha256);
    const result = verifyLiveCandidate(fileURLToPath(entry));
    assert.equal(result.verdict, 'ACCEPT_FUNCTIONALLY');
    assert.equal(result.healthy.length, 4);
    assert.equal(result.restoration.length, 4);
    assert.deepEqual(result.matrix, { M1: ['B'], M2: ['B'], M3: ['A'], M4: ['B'] });
  } finally { unlinkSync(entry); }
});
