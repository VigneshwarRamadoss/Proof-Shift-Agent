import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mockPatch, offline } from './mock.js';
import { instrument, pinned, validatePatch, verifyBaseline } from './patch.js';
import { investigator, model, tirion } from './providers.js';
import { runRepair } from './workflow.js';

for (const file of ['scenario.js', 'evidence.json']) {
  test(`${file}: accept reviewed LF and CRLF inputs but reject content changes`, () => {
    const reviewed = pinned(file);
    assert.ok(reviewed.includes('\n') && !reviewed.includes('\r'));
    assert.equal(verifyBaseline(file, reviewed), reviewed);
    assert.equal(verifyBaseline(file, reviewed.replaceAll('\n', '\r\n')), reviewed);
    assert.throws(() => verifyBaseline(file, reviewed.replace('3', '4')), /Baseline changed/);
    assert.throws(() => verifyBaseline(file, reviewed.trimEnd()), /Baseline changed/);
  });
}

test('Omega hands the measured failure to the worker and checks its actual edit against M1–M4', async () => {
  let calls = 0;
  const proposal = mockPatch.replaceAll('saved', 'prior');
  const report = await runRepair({ ...offline(), propose(prompt) {
    calls++;
    assert.match(prompt, /"polluter":"A","victim":"B","expected":2,"actual":3/);
    assert.match(prompt, /assert.strictEqual\(workerLimit\(\), 3\)/);
    return proposal;
  } });
  assert.equal(calls, 1);
  assert.equal(report.mode, 'mock');
  assert.deepEqual(report.evidence.orders.map(o => o.count), [20, 20, 20, 20]);
  assert.equal(report.omega.status, 'succeeded');
  assert.equal(report.patch.candidateSha256, validatePatch(proposal).sha256);
  assert.notEqual(report.patch.candidateSha256, validatePatch(mockPatch).sha256);
  assert.match(instrument(report.patch.replacement), /const prior = process.env/);
  assert.equal(report.verdict, 'ACCEPT_FUNCTIONALLY');
  assert.equal(report.baseline.length, 10);
  assert.equal(report.trials.length, 15);
  assert.deepEqual(report.matrix, { M1: 'B', M2: 'B', M3: 'A', M4: 'B' });
});

test('reject changed assertions, extra code, unrelated writes and invalid cleanup at both boundaries', () => {
  for (const invalid of [mockPatch.replace('strictEqual', 'notStrictEqual'),
    mockPatch.replace('3);', '2);'), mockPatch.replace('finally', 'catch'),
    mockPatch.replace('PROOFSHIFT_MAX_WORKERS', 'OTHER'), mockPatch.replace('= saved;', '= 2;'),
    mockPatch + '\nprocess.exit(0);', mockPatch + '\nB() {}', '```js\n' + mockPatch + '\n```']) {
    assert.equal(validatePatch(invalid), null);
    assert.throws(() => instrument(invalid), /Unsupported/);
  }
});

test('an unsupported response is neither executed nor copied into the report', async () => {
  const r = await runRepair({ ...offline(), propose: () => mockPatch + '\nthrow new Error("untrusted-text");' });
  assert.equal(r.verdict, 'REJECT');
  assert.equal(r.trials, undefined);
  assert.ok(!JSON.stringify(r).includes('untrusted-text'));
});

test('unsubstantiated diagnosis prevents handoff; worker failure is inconclusive and not retried', async () => {
  let calls = 0;
  const propose = () => {
    calls++;
    throw new Error('private diagnostics');
  };
  const invalid = { id: 'bad', supports: ['text'], generate: async () => ({ content: '{}' }) };
  const first = await runRepair({ mode: 'mock', investigator: invalid, propose });
  assert.equal(first.verdict, 'INCONCLUSIVE');
  assert.equal(calls, 0);
  const second = await runRepair({ ...offline(), propose });
  assert.equal(second.verdict, 'INCONCLUSIVE');
  assert.equal(calls, 1);
  assert.ok(!JSON.stringify(second).includes('private diagnostics'));
});

test('Gemini transport permits one attempt only, even on a network failure', async () => {
  let calls = 0;
  const provider = investigator('offline-placeholder', async () => {
    calls++;
    throw new Error('offline test');
  });
  const request = { model, messages: [{ role: 'user', content: 'offline test' }], tools: [] };
  await assert.rejects(provider.generate(request));
  await assert.rejects(provider.generate(request));
  assert.equal(calls, 1);
});

test('Tirion uses fixed arguments and stdin, with no shell or interactive approvals', () => {
  const prompt = 'input; not a command';
  const output = tirion(prompt, (exe, args, options) => {
    assert.equal(exe, 'M:\\Tirion\\tirion.exe');
    assert.deepEqual(args, ['--prompt', '-', '--max-model-requests', '1', '--timeout', '60',
      '--deny-tool', '*', '--prompt-permission-mode', 'fail-on-ask', '--no-memory-auto-save', '--ephemeral']);
    assert.equal(options.shell, false);
    assert.equal(options.input, prompt);
    assert.equal(options.timeout, 65000);
    return { status: 0, stdout: mockPatch };
  });
  assert.equal(output, mockPatch);
  assert.throws(() => tirion(prompt, () => ({ status: 1, stdout: mockPatch })));
  assert.throws(() => tirion(prompt, () => ({ error: { code: 'ETIMEDOUT' } })));
});
