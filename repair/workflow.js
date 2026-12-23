import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { agent, agentStep, AgentWorkflowRunner, createOmega, defineWorkflow } from '@future-agi/omega-core';
import { after, evaluate } from '../experiments/verification/verify.js';
import { hash, original, validatePatch } from './patch.js';
import { diagnosis, instruction, repairPrompt, TirionSubprocessError } from './providers.js';
import { openRun } from './recovery.js';
import { reproduction, verify } from './trials.js';

export async function runRepair({ mode, investigator, propose, root, runId = randomUUID(), resume = false,
  observe = () => {} }) {
  const start = performance.now();
  const report = { mode, runId, resume, startedAt: new Date().toISOString(), verdict: 'INCONCLUSIVE',
    merge: 'Not permitted', qualityGate: 'Not evaluated', events: [] };
  function event(stage) {
    report.events.push({ stage, timestamp: new Date().toISOString() });
  }
  const signal = AbortSignal.timeout(180000);
  let rejected = false;
  let proposeDiagnostic;
  try {
    event('Validate Phase 1 observations');
    const evidence = reproduction();
    report.evidence = evidence;
    report.investigator = investigator.id;
    const input = JSON.stringify(evidence);
    event(resume ? 'Validate saved checkpoint and request records' : 'Initialize recovery');
    const run = openRun({ root, runId, mode, resume, input, observe });
    const { checkpoint, requests } = run.state;
    const investigation = { model: investigator.id, messages: [
      { role: 'system', content: instruction }, { role: 'user', content: input },
    ], tools: [], modalities: ['text'] };
    function checkFinding(content) {
      report.finding = diagnosis(content, evidence);
    }
    function checkProposal(content) {
      if (!validatePatch(content)) throw Error('Unsupported patch');
      report.responseSha256 = hash(content.trim());
    }
    if (checkpoint) {
      if (requests.investigate || checkpoint.completedNodeIds.includes('investigate')) {
        checkFinding(run.restored('investigate', investigation));
      }
      if (requests.propose || checkpoint.completedNodeIds.includes('propose')) {
        assert.ok(checkpoint.completedNodeIds.includes('investigate'));
        checkProposal(run.restored('propose', repairPrompt(report.finding, evidence)));
      }
    }
    const investigatorProvider = {
      id: investigator.id, supports: ['text'],
      async generate(request) {
        signal.throwIfAborted();
        const { agent, messages, tools, modalities } = request;
        assert.deepEqual({ model: agent.model, messages, tools, modalities }, investigation);
        const content = await run.request('investigate', investigation,
          async () => {
            const { content } = await investigator.generate(request);
            // Store only the four validated fields, never raw model text or metadata.
            return JSON.stringify(diagnosis(content, evidence));
          }, checkFinding);
        return { content };
      },
    };
    const worker = {
      id: 'tirion-repair', supports: ['text'],
      async generate(request) {
        signal.throwIfAborted();
        event('Check investigator handoff');
        const message = request.messages.findLast(m => m.role === 'user');
        const previous = JSON.parse(message.content);
        assert.equal(previous.content, requests.investigate.response);
        checkFinding(previous.content);
        event('Request Test A replacement');
        const prompt = repairPrompt(report.finding, evidence);
        const content = await run.request('propose', prompt, async () => {
          try {
            const response = await propose(prompt);
            rejected = !validatePatch(response);
            return response;
          } catch (error) {
            if (error instanceof TirionSubprocessError) proposeDiagnostic = error.diagnostic;
            throw error;
          }
        }, checkProposal);
        return { content };
      },
    };
    const app = createOmega({ providers: [investigatorProvider, worker], maxTurns: 1,
      modelRetry: false, onTurnLimit: 'error' });
    const { workflow } = defineWorkflow({ name: 'ENV-001 repair', steps: [
      agentStep('investigate', agent({ name: 'Investigator', model: investigator.id, instructions: instruction, tools: [] }), { inline: true }),
      agentStep('propose', agent({ name: 'Repair', model: worker.id, instructions: 'Propose a minimal patch.', tools: [] }), { inline: true }),
    ] });
    const runner = new AgentWorkflowRunner({ runtime: app.runtime, durability: 'sync', onCheckpoint: run.onCheckpoint });
    event(resume ? 'Resume Omega workflow' : 'Run Omega investigator');
    const result = checkpoint ? await runner.resume(workflow, { input, signal }, { checkpoint })
      : await runner.run(workflow, { input, signal });
    report.omega = { status: result.status, steps: result.steps.map(s => ({ id: s.nodeId, status: s.status })) };
    if (result.status !== 'succeeded' || !report.finding || !report.responseSha256) throw new Error('Workflow failed');
    event('Validate proposal');
    if (hash(result.output.trim()) !== report.responseSha256) throw new Error('Proposal changed in transit');
    const patch = validatePatch(result.output);
    assert.ok(patch);
    report.patch = { target: 'experiments/env-001/scenario.js:A', original, replacement: patch.body,
      candidateSha256: patch.sha256 };
    if (run.state.verification) {
      event('Revalidate saved trial observations');
      const { baseline, trials } = run.state.verification;
      Object.assign(report, { baseline, trials }, evaluate(baseline, trials, after));
    } else {
      event('Run original and candidate in fresh processes');
      const results = verify(patch.body, start + 180000, observe);
      run.finish(results);
      Object.assign(report, results);
    }
  } catch {
    // Never persist provider diagnostics, credentials or unvalidated model output.
    if (rejected) {
      report.verdict = 'REJECT';
      report.reasons = ['Outside the Test A allowlist; no candidate code executed.'];
    } else {
      if (proposeDiagnostic) report.diagnostic = proposeDiagnostic;
      report.reasons = [`Could not complete: ${report.events.at(-1).stage}`];
      if (resume) report.reasons.push('Review the saved run before any new request; its outcome may be uncertain.');
    }
  }
  report.durationMs = Math.round(performance.now() - start);
  report.completedAt = new Date().toISOString();
  return report;
}
