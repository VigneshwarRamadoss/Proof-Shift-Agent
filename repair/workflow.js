import { agent, agentStep, createOmega, defineWorkflow } from '@future-agi/omega-core';
import { hash, original, validatePatch } from './patch.js';
import { diagnosis, instruction, repairPrompt } from './providers.js';
import { reproduction, verify } from './trials.js';

export async function runRepair({ mode, investigator, propose }) {
  const start = performance.now();
  const report = { mode, startedAt: new Date().toISOString(), verdict: 'INCONCLUSIVE',
    merge: 'Not permitted', qualityGate: 'Not evaluated', events: [] };
  function event(stage) {
    report.events.push({ stage, timestamp: new Date().toISOString() });
  }
  const signal = AbortSignal.timeout(180000);
  try {
    event('Validate Phase 1 observations');
    const evidence = reproduction();
    report.evidence = evidence;
    report.investigator = investigator.id;
    let handedOff = false;
    const worker = {
      id: 'tirion-repair', supports: ['text'],
      async generate(request) {
        signal.throwIfAborted();
        if (handedOff) throw new Error('Request limit reached');
        handedOff = true;
        event('Check investigator handoff');
        const message = request.messages.findLast(m => m.role === 'user');
        const previous = JSON.parse(message.content);
        report.finding = diagnosis(previous.content, evidence);
        event('Request Test A replacement');
        const content = await propose(repairPrompt(report.finding, evidence));
        report.responseSha256 = hash(content.trim());
        return { content };
      },
    };
    const app = createOmega({ providers: [investigator, worker], maxTurns: 1,
      modelRetry: false, onTurnLimit: 'error' });
    const flow = defineWorkflow({ name: 'ENV-001 repair', steps: [
      agentStep('investigate', agent({ name: 'Investigator', model: investigator.id, instructions: instruction, tools: [] })),
      agentStep('propose', agent({ name: 'Repair', model: worker.id, instructions: 'Propose a minimal patch.', tools: [] })),
    ] });
    event('Run Omega investigator');
    const result = await app.runWorkflow(flow, JSON.stringify(evidence), { signal });
    report.omega = { status: result.status, steps: result.steps.map(s => ({ id: s.nodeId, status: s.status })) };
    if (result.status !== 'succeeded' || !report.finding || !report.responseSha256) throw new Error('Workflow failed');
    event('Validate proposal');
    if (hash(result.output.trim()) !== report.responseSha256) throw new Error('Proposal changed in transit');
    const patch = validatePatch(result.output);
    if (!patch) {
      report.verdict = 'REJECT';
      report.reasons = ['Outside the Test A allowlist; no candidate code executed.'];
    } else {
      report.patch = { target: 'experiments/env-001/scenario.js:A', original, replacement: patch.body,
        candidateSha256: patch.sha256 };
      event('Run original and candidate in fresh processes');
      Object.assign(report, verify(patch.body, start + 180000));
    }
  } catch {
    // Never persist provider diagnostics, credentials or unvalidated model output.
    report.reasons = [`Could not complete: ${report.events.at(-1).stage}`];
  }
  report.durationMs = Math.round(performance.now() - start);
  report.completedAt = new Date().toISOString();
  return report;
}
