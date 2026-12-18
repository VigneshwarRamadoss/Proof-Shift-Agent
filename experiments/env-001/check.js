import { isDeepStrictEqual } from 'node:util';

// Independent expectations: null means the variable is absent.
const a = { name: 'A', before: null, after: '3', failure: null };
const b = { name: 'B', before: null, after: null, failure: null };
const contaminated = {
  name: 'B', before: '3', after: '3',
  failure: { code: 'ERR_ASSERTION', operator: 'strictEqual', expected: 2, actual: 3 },
};

export const scenarios = [
  { name: 'A alone', expected: 'PASS', steps: [a] },
  { name: 'B alone', expected: 'PASS', steps: [b] },
  { name: 'A then B', expected: 'FAIL', steps: [a, contaminated] },
  { name: 'B then A', expected: 'PASS', steps: [b, a] },
];

export function check(scenario, child) {
  let report;
  try {
    report = JSON.parse(child.stdout);
  } catch {
    // A partial or missing report is not an assertion failure.
  }
  const valid = !child.error && !child.signal && !child.stderr &&
    child.pid > 0 && report?.pid === child.pid && Array.isArray(report.steps);
  const actual = !valid ? 'ERROR' : child.status === 0 ? 'PASS' : child.status === 1 ? 'FAIL' : 'ERROR';
  const steps = valid ? report.steps : [];
  return {
    pid: child.pid ?? null,
    exitCode: child.status,
    actual,
    steps,
    error: child.error?.code ?? child.signal ?? (child.stderr ? 'STDERR' : !valid ? 'INVALID_REPORT' : null),
    matched: actual === scenario.expected && isDeepStrictEqual(steps, scenario.steps),
  };
}
