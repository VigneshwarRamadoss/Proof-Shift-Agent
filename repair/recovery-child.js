// Test worker: no live entry point or credentials. Block only at the requested
// boundary so the parent can kill this process, even inside synchronous verify().
import { offline } from './mock.js';
import { runRepair } from './workflow.js';

const [root, runId, boundary] = process.argv.slice(2);
if (!process.send) throw Error('Requires the recovery test supervisor');
function observe(event) {
  process.send({ event });
  if (event === boundary) {
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 90000);
    throw Error('Supervisor did not interrupt worker');
  }
}
const mock = offline();
const report = await runRepair({ ...mock, root, runId, resume: boundary === 'resume', observe,
  investigator: { ...mock.investigator, generate(request) {
    observe('call:investigate');
    return mock.investigator.generate(request);
  } },
  propose(prompt) {
    observe('call:propose');
    return mock.propose(prompt);
  },
});
process.send({ report });
