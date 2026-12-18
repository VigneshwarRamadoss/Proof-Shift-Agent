import { writeFileSync } from 'node:fs';
import { before, after, evaluate } from './verify.js';
import { execute } from './execute.js';

const startedAt = new Date().toISOString();
const start = performance.now();

function measure(plan) {
  const baseline = plan.isolation.map(t => execute('original', t));
  const candidates = ['A', 'B', 'C', 'D', 'E'].map(subject => {
    const trials = plan.campaign.map(t => execute(subject, t));
    return { subject, trials, ...evaluate(baseline, trials, plan) };
  });
  return { mutants: plan.mutants, baseline, candidates };
}

const evidence = { startedAt, node: process.version, before: measure(before), after: measure(after) };
const durationMs = Math.round(performance.now() - start);
evidence.durationMs = durationMs;
const summary = [
  '# ENV-001: functional repair comparison', '',
  `Started ${startedAt} on Node ${process.version}. Duration: ${durationMs} ms.`, '',
  'Manual fixtures, not AI proposals. Mutant cells identify the detecting test. Missing evidence is marked `?`.', '',
  'M1: default 3. M2: default 1. M3: override ignored. M4: default 4. Each mutant test runs in isolation.', '',
];

function row({ subject, trials, matrix, verdict }, mutants) {
  const healthy = trials.filter(t => t.variant === 'healthy' && t.mode === 'normal' && t.initial === null);
  const orders = healthy.some(t => t.error) ? '?' : healthy.every(t =>
    t.report.steps.every(s => s.outcome === 'returned')) ? 'Pass' : 'Fail';
  const restore = trials.some(t => t.error) ? '?' : trials.every(t =>
    t.report.steps.every(s => s.before === s.after)) ? 'Pass' : 'Fail';
  const cells = mutants.map(m => matrix?.[m] ?? '?');
  return `| ${subject} | ${orders} | ${restore} | ${cells.join(' | ')} | ${verdict} |`;
}

for (const [title, result] of [['Before: original campaign', evidence.before], ['After: M4 included', evidence.after]]) {
  const { mutants, baseline, candidates } = result;
  const controls = mutants.map(m => {
    const pair = baseline.filter(t => t.variant === m);
    return pair.some(t => t.error) ? '?' : pair.find(t => t.detected)?.order ?? 'MISSED';
  });
  summary.push(`## ${title}`, '',
    `| Subject | Healthy orders | Restore | ${mutants.join(' | ')} | Decision |`,
    `|${' --- |'.repeat(mutants.length + 4)}`,
    `| Original | Isolated only | Not scored | ${controls.join(' | ')} | Reference |`,
    ...candidates.map(candidate => row(candidate, mutants)), '');
  for (const { subject, reasons } of candidates) summary.push(`- **${subject}**: ${reasons.join('; ')}`);
  summary.push('');
}
summary.push('', 'Functional results only. No SonarQube or human approval. [Trial evidence](./evidence.json)', '');
writeFileSync(new URL('./evidence.json', import.meta.url), JSON.stringify(evidence, null, 2) + '\n');
writeFileSync(new URL('./comparison.md', import.meta.url), summary.join('\n'));
console.log(summary.join('\n'));
if ([evidence.before, evidence.after].some(result =>
  result.candidates.some(candidate => candidate.verdict === 'INCONCLUSIVE'))) process.exitCode = 1;
