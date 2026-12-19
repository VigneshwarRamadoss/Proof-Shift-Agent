import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { offline } from './mock.js';
import { projectInvestigator, tirion } from './providers.js';
import { runRepair } from './workflow.js';

const args = process.argv.slice(2);
if (args.length !== 1 || !['--mock', '--live'].includes(args[0])) {
  console.error('Choose --mock (offline) or --live (potentially billed).');
  process.exit(2);
}
process.env.OMEGA_FI_TRACING = 'off';
process.env.OMEGA_TELEMETRY = '0';
const mode = args[0].slice(2);
const dir = new URL('../runs/', import.meta.url);
mkdirSync(dir, { recursive: true });
const timestamp = new Date().toISOString();
const file = new URL(`repair-${mode}-${timestamp.replaceAll(':', '-')}.json`, dir);
let report;
try {
  const options = mode === 'mock' ? offline() : { mode, investigator: projectInvestigator(), propose: tirion };
  report = await runRepair(options);
} catch {
  report = { mode, startedAt: timestamp, completedAt: new Date().toISOString(),
    verdict: 'INCONCLUSIVE', reasons: ['Provider setup failed; check local configuration.'] };
}
writeFileSync(file, JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
console.log(mode, report.verdict, report.reasons.join('; '));
console.log('Report:', fileURLToPath(file));
if (report.verdict !== 'ACCEPT_FUNCTIONALLY') process.exitCode = 1;
