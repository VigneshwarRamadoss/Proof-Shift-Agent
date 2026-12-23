import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { hash, validateCandidate, candidateDiagnostic } from './candidate.mjs';
import { verifyLiveCandidate } from './run.mjs';

const model = 'qwen3:4b-instruct';
const baseUrl = 'http://127.0.0.1:11434/v1';
const evidenceURL = new URL('../../fs-002-output/fs-002-2026-12-23T13-45-59.802Z.json', import.meta.url);
const out = new URL('../../fs-002-output/', import.meta.url);
const expectedEvidenceHash = 'c8e68802549ef5855d0e8c88034c6cf153da440d621d8c1cc7465e708d378044';
const instruction = 'Diagnose the filesystem test isolation failure from the supplied traces. Return only JSON with keys polluter, victim, expected, actual. Test names as strings; expected and actual as numbers. No markdown.';
const runId = randomUUID();
const report = { experiment: 'FS-002', mode: 'live', runId, startedAt: new Date().toISOString(),
  verdict: 'INCONCLUSIVE', merge: 'NOT_PERMITTED', qualityGate: 'NOT_EVALUATED', events: [],
  model, investigationProvider: 'Ollama', proposalProvider: 'Tirion configured for Ollama' };
const event = (stage) => { report.events.push({ stage, time: new Date().toISOString() }); console.log(stage); };
let rejection = false;

try {
  event('Validate independently measured FS-002 reproduction');
  const bytes = readFileSync(evidenceURL);
  assert.equal(hash(bytes), expectedEvidenceHash);
  const original = JSON.parse(bytes.toString('utf8'));
  assert.equal(original.reproduction.length, 40);
  const failing = original.reproduction.filter(row => row.order === 'AB');
  assert.equal(failing.length, 10);
  const trace = failing[0].observations;
  assert.ok(failing.every(row => row.observations[0].outcome === 'RETURNED' && row.observations[1].outcome === 'ASSERTION' &&
    row.observations[0].after === row.observations[1].before && row.observations[0].pid !== row.observations[1].pid));
  const expectedFinding = { polluter: trace[0].testName, victim: trace[1].testName, expected: trace[1].assertion.expected, actual: trace[1].assertion.actual };
  const evidence = { experiment: 'FS-002', trials: original.reproduction.length, failures: failing.length,
    traces: ['A','B','AB','BA'].map(order => { const row = original.reproduction.find(r => r.order === order);
      return { order, observations: row.observations.map(o => ({ test: o.testName, pid: o.pid, before: o.before === null ? 'absent' : Buffer.from(o.before, 'base64').toString(), after: o.after === null ? 'absent' : Buffer.from(o.after, 'base64').toString(), outcome: o.outcome, expected: o.assertion?.expected, actual: o.observed })) }; }) };
  report.evidenceSha256 = expectedEvidenceHash;
  report.reproduction = { trials: evidence.trials, failures: evidence.failures };

  event('Initialize real Omega runtime with telemetry disabled');
  process.env.OMEGA_FI_TRACING = 'off';
  process.env.OMEGA_TELEMETRY = '0';
  const { agent, agentStep, AgentWorkflowRunner, createOmega, defineWorkflow, chatCompletionsModel } =
    await import(new URL('../../../../node_modules/@future-agi/omega-core/dist/index.js', import.meta.url).href);
  let requestCount = 0, proposalCount = 0, finding, patch;
  const provider = chatCompletionsModel({ id: 'fs002-ollama-local', baseUrl, model,
    async fetch(url, init) {
      assert.equal(++requestCount, 1, 'Only one investigation request allowed');
      assert.equal(String(url), `${baseUrl}/chat/completions`);
      assert.equal(init.method, 'POST'); assert.equal(JSON.parse(init.body).model, model);
      return fetch(url, { ...init, redirect: 'error', signal: AbortSignal.any([AbortSignal.timeout(60000), init.signal].filter(Boolean)) });
    } });
  const investigator = { id: provider.id, supports: ['text'], async generate(request) {
    event('Ollama investigates measured traces');
    const response = await provider.generate(request);
    const parsed = JSON.parse(response.content);
    assert.deepEqual(parsed, expectedFinding, 'Diagnosis does not agree with independent evidence');
    finding = parsed;
    report.finding = finding;
    report.investigationRequests = requestCount;
    return { content: JSON.stringify(finding) };
  } };
  const worker = { id: 'fs002-tirion-repair', supports: ['text'], async generate(request) {
    event('Verify Omega handoff, then request bounded Tirion repair');
    assert.equal(++proposalCount, 1);
    const message = request.messages.findLast(m => m.role === 'user');
    assert.deepEqual(JSON.parse(JSON.parse(message.content).content), finding);
    assert.deepEqual(finding, expectedFinding);
    const prompt = `FS-002: ${JSON.stringify(finding)}. Repair Test A's persistent filesystem leak, not Test B. checkOverride() writes config, asserts the override is 3 and may throw. readOverride() returns the old bytes or null. Preserve the original checkOverride() and restore the old bytes even on exception.\nReturn ONLY JavaScript BODY matching this bounded structure (replace the capitalized placeholders with the correct existing variables or condition; do not output placeholder names):\nconst previous = readOverride();\ntry { checkOverride(); } finally {\n  if (PREVIOUS_WAS_ABSENT) {\n    try { unlinkSync(config); } catch (error) { if (NOT_MISSING_FILE) throw error; }\n  } else { writeFileSync(config, PREVIOUS_BYTES); }\n}\nRules: test for null with strict equality, rethrow when error.code is not ENOENT using strict inequality, and use the saved previous variable. Do not return a full function, comments, explanations, additional statements or alternative helpers. Use semicolons and single quotes.`;
    const result = spawnSync(process.env.PROOFSHIFT_TIRION_EXE || 'tirion', ['--prompt', '-', '--max-model-requests', '1', '--timeout', '60', '--deny-tool', '*',
      '--prompt-permission-mode', 'fail-on-ask', '--no-memory-auto-save', '--ephemeral'], {
      input: prompt, encoding: 'utf8', shell: false, windowsHide: true, timeout: 65000, maxBuffer: 32768,
      env: { ...process.env, TIRION_OFFLINE: '1', TIRION_BUILD_PROVIDER_PROFILE: 'ollama', TIRION_BUILD_BASE_MODEL: model, OLLAMA_NUM_CTX: '16384' }
    });
    report.proposalRequests = proposalCount;
    if (result.error || result.signal || result.status !== 0 || !result.stdout?.trim()) {
      const permissionDenied = ['EACCES', 'EPERM'].includes(result.error?.code) || /(?:access is denied|permission denied|os error 5)/i.test(result.stderr ?? '');
      const failureCategory = permissionDenied ? 'PERMISSION_DENIED' : result.error?.code === 'ETIMEDOUT' ? 'TIMEOUT'
        : result.error?.code === 'ENOBUFS' ? 'OUTPUT_LIMIT' : result.error ? 'SPAWN_FAILED' : result.signal ? 'TERMINATED'
          : result.status !== 0 ? 'NONZERO_EXIT' : 'EMPTY_OUTPUT';
      report.providerDiagnostic = { code: result.error?.code ?? null, exitCode: result.status, signal: result.signal ?? null,
        stdoutPresent: Boolean(result.stdout), stderrPresent: Boolean(result.stderr), failureCategory, automaticRetry: false };
      throw Error('Tirion did not return a candidate');
    }
    patch = validateCandidate(result.stdout);
    if (!patch) { report.rejectedProposal = candidateDiagnostic(result.stdout); rejection = true; throw Error('Tirion candidate outside safe grammar'); }
    report.patch = { rawSha256: patch.rawSha256, candidateSha256: patch.candidateSha256, body: patch.body };
    return { content: JSON.stringify({ candidateSha256: patch.candidateSha256 }) };
  } };
  const app = createOmega({ providers: [investigator, worker], maxTurns: 1, modelRetry: false, onTurnLimit: 'error' });
  const { workflow } = defineWorkflow({ name: 'FS-002 candidate repair', steps: [
    agentStep('investigate', agent({ name: 'Investigator', model: investigator.id, instructions: instruction, tools: [] }), { inline: true }),
    agentStep('propose', agent({ name: 'Repair', model: worker.id, instructions: 'Propose only the allowed cleanup body.', tools: [] }), { inline: true }),
  ] });
  const runner = new AgentWorkflowRunner({ runtime: app.runtime });
  const result = await runner.run(workflow, { input: JSON.stringify(evidence), signal: AbortSignal.timeout(150000) });
  report.omega = { status: result.status, steps: result.steps.map(s => ({ id: s.nodeId, status: s.status })) };
  assert.equal(result.status, 'succeeded');
  assert.ok(patch);
  assert.equal(JSON.parse(result.output).candidateSha256, patch.candidateSha256);

  event('Execute actual allowlisted candidate against independent verifier');
  const candidatePath = new URL(`./live-candidate-${runId}.mjs`, import.meta.url);
  writeFileSync(candidatePath, patch.candidate, { flag: 'wx' });
  assert.equal(hash(readFileSync(candidatePath)), patch.candidateSha256);
  report.candidateFile = `live-candidate-${runId}.mjs`;
  report.verification = verifyLiveCandidate(fileURLToPath(candidatePath));
  report.verdict = report.verification.verdict;
} catch (error) {
  report.verdict = rejection ? 'REJECT' : 'INCONCLUSIVE';
  report.reason = `Could not complete: ${report.events.at(-1)?.stage ?? 'initialization'}`;
  // No raw prompts, rejected model output, provider stderr, or secrets in evidence.
  console.log(report.reason, error.name);
}
report.completedAt = new Date().toISOString();
mkdirSync(out, { recursive: true });
const name = `live-fs-002-${runId}.json`;
const contents = JSON.stringify(report, null, 2) + '\n';
writeFileSync(new URL(name, out), contents, { flag: 'wx' });
console.log(JSON.stringify({ runId, verdict: report.verdict, model, omega: report.omega, finding: report.finding,
  providerDiagnostic: report.providerDiagnostic, rejectedProposal: report.rejectedProposal, candidateSha256: report.patch?.candidateSha256,
  healthyOrders: report.verification?.healthy.length, restorationCases: report.verification?.restoration.length,
  mutantMatrix: report.verification?.matrix, merge: report.merge, evidenceFile: name, evidenceSha256: hash(contents) }, null, 2));
if (report.verdict !== 'ACCEPT_FUNCTIONALLY') process.exitCode = 1;
