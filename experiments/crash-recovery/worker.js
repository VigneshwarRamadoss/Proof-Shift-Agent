import { readFileSync, writeFileSync } from 'node:fs';
import { AgentWorkflowRunner, createOmega, defineWorkflow, tool, toolStep } from '@future-agi/omega-core';

const mode = process.argv[2];
if (!process.send || !['start', 'resume'].includes(mode)) throw Error('Use run.js');
const checkpointFile = 'checkpoint.json';
const inputSchema = { type: 'object', additionalProperties: true };
const add = tool({ name: 'add', description: 'Add one', inputSchema,
  execute({ value }) {
    process.send({ stage: 'add', value });
    return value + 1;
  },
});
const double = tool({ name: 'double', description: 'Double the previous result', inputSchema,
  async execute({ content }) {
    process.send({ stage: 'double', value: content });
    if (mode === 'start') {
      // Hold this tool open until the parent forcibly stops this worker.
      await new Promise(resolve => process.once('disconnect', resolve));
      throw Error('Parent disconnected');
    }
    return content * 2;
  },
});
const { workflow } = defineWorkflow({ name: 'Offline arithmetic', steps: [
  toolStep('add', add), toolStep('double', double),
] });
const { runtime } = createOmega({ tools: [add, double], providers: [] });
const runner = new AgentWorkflowRunner({ runtime, durability: 'sync',
  onCheckpoint(checkpoint) {
    // Preserve the original recovery point even after a successful resume.
    if (mode === 'start' && checkpoint.phase === 'after_superstep' &&
        checkpoint.completedNodeIds.includes('add') && checkpoint.nextNodeIds.includes('double')) {
      writeFileSync(checkpointFile, JSON.stringify(checkpoint), { flag: 'wx', flush: true });
    }
  },
});

if (mode === 'start') {
  await runner.run(workflow, { input: { value: 20 } });
  throw Error('Worker returned before interruption');
}
const checkpoint = JSON.parse(readFileSync(checkpointFile, 'utf8'));
const result = await runner.resume(workflow, { input: checkpoint.state.input }, { checkpoint });
process.send({ status: result.status, output: result.output });
