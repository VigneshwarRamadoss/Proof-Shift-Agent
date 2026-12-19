// Offline transport doubles only. Omega, the input evidence and the verifier are real.
import { investigator, model } from './providers.js';

export const mockPatch = `const saved = process.env.PROOFSHIFT_MAX_WORKERS;
try {
  process.env.PROOFSHIFT_MAX_WORKERS = '3';
  assert.strictEqual(workerLimit(), 3);
} finally {
  if (saved === undefined) delete process.env.PROOFSHIFT_MAX_WORKERS;
  else process.env.PROOFSHIFT_MAX_WORKERS = saved;
}`;

export function offline() {
  return {
    mode: 'mock',
    investigator: investigator('offline-placeholder', async (_url, { body }) => {
      const request = JSON.parse(body);
      const { orders } = JSON.parse(request.messages.findLast(m => m.role === 'user').content);
      const [first, last] = orders.find(o => o.actual === 'FAIL').steps;
      const content = JSON.stringify({ polluter: first.name, victim: last.name,
        expected: last.failure.expected, actual: last.failure.actual });
      return Response.json({ id: 'mock-investigation', model, object: 'chat.completion',
        choices: [{ index: 0, message: { role: 'assistant', content }, finish_reason: 'stop' }] });
    }),
    propose: () => mockPatch,
  };
}
