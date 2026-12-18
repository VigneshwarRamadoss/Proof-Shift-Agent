import { isDeepStrictEqual as same } from 'node:util';

// The oracle is separate from the application implementations and the fixtures.
const values = { healthy: { A: 3, B: 2 }, M1: { A: 3, B: 3 },
  M2: { A: 3, B: 1 }, M3: { A: 2, B: 2 }, M4: { A: 3, B: 4 } };
export const mutants = ['M1', 'M2', 'M3'];
function trial(variant, order, initial = null, mode = 'normal') {
  const id = [variant, order, initial ?? 'absent', mode].join('/');
  return { id, variant, order, initial, mode };
}
export const isolation = ['healthy', ...mutants].flatMap(v => [trial(v, 'A'), trial(v, 'B')]);
export const campaign = [...isolation, trial('healthy', 'AB'), trial('healthy', 'BA'),
  trial('healthy', 'A', '7'), trial('healthy', 'A', null, 'throw'), trial('healthy', 'A', '7', 'throw')];

export const before = { mutants, isolation, campaign };
const holdout = [trial('M4', 'A'), trial('M4', 'B')];
export const after = {
  mutants: [...mutants, 'M4'],
  isolation: [...isolation, ...holdout],
  campaign: [...campaign, ...holdout],
};

function reference(t, report, status) {
  const name = t.order;
  const expected = values.healthy[name];
  const actual = values[t.variant][name];
  const failure = actual === expected ? null : { code: 'ERR_ASSERTION', operator: 'strictEqual', expected, actual };
  const step = { name, before: null, after: name === 'A' ? '3' : null, failure };
  if (status !== Number(Boolean(failure)) || !same(report.steps, [step])) {
    throw new Error('original trace or exit status disagrees with contract');
  }
  return { detected: Boolean(failure), issues: [] };
}

function candidate(t, report, status) {
  if (status !== 0 || report.id !== t.id || report.steps?.length !== t.order.length) {
    throw new Error('wrong trial, incomplete execution or abnormal exit');
  }
  let state = t.initial;
  let detected = false;
  const issues = [];
  for (const [i, name] of [...t.order].entries()) {
    const step = report.steps[i];
    const during = name === 'A' ? '3' : state;
    const value = during === null || t.variant === 'M3' ? values[t.variant][name] : Number(during);
    if (step.name !== name || step.before !== state || ![null, '3', '7'].includes(step.after) ||
        !same(step.reads, [{ state: during, value }]) || !Array.isArray(step.checks) || step.checks.length > 1) {
      throw new Error('missing or inconsistent test observation');
    }
    const check = step.checks[0];
    let outcome = 'returned';
    if (t.mode === 'throw') {
      if (check) throw new Error('unexpected comparison after injected error');
      outcome = 'injected';
    } else if (check) {
      if (!['strictEqual', 'atLeast'].includes(check.operator) || check.actual !== value ||
          check.expected !== values.healthy[name]) throw new Error('unrelated assertion');
      const passed = check.operator === 'strictEqual' ? value === check.expected : value >= check.expected;
      if (!passed) outcome = 'assertion';
    }
    if (step.outcome !== outcome) throw new Error('unverified outcome');
    if (state !== step.after) issues.push(`${name} left ${step.after ?? 'absent'} instead of ${state ?? 'absent'}`);
    if (outcome === 'assertion') {
      if (t.variant === 'healthy') issues.push(`${name} failed on healthy code`);
      else detected = true;
    }
    state = step.after;
  }
  return { detected, issues };
}

export function inspect(t, child, original = false) {
  if (child.error || child.signal || child.stderr || !(child.pid > 0)) {
    return { error: child.error?.code ?? child.signal ?? 'child execution error' };
  }
  let report;
  try {
    report = JSON.parse(child.stdout);
    if (report?.pid !== child.pid || !Array.isArray(report.steps)) throw new Error();
  } catch {
    return { error: 'missing or malformed child report' };
  }
  try {
    const result = (original ? reference : candidate)(t, report, child.status);
    return { ...result, report };
  } catch (error) {
    return { error: error.message };
  }
}

// Revalidate from raw process observations, never from a fixture's claimed verdict.
export function evaluate(baseline, trials, plan = before) {
  const errors = [];
  const reasons = [];
  const matrix = {};
  for (const [records, required, label] of [[baseline, plan.isolation, 'baseline'], [trials, plan.campaign, 'candidate']]) {
    if (!Array.isArray(records) || records.length !== required.length) {
      errors.push(`${label}: incomplete trial set`);
      continue;
    }
    for (const t of required) {
      const matches = records.filter(r => r?.id === t.id);
      const record = matches[0];
      if (matches.length !== 1 || record.error || !record.report) {
        errors.push(`${label} ${t.id}: ${record?.error ?? 'missing or duplicate observation'}`);
        continue;
      }
      const checked = inspect(t, { pid: record.pid, status: record.exitCode,
        stdout: JSON.stringify(record.report) }, label === 'baseline');
      if (checked.error || record.detected !== checked.detected || !same(record.issues, checked.issues)) {
        errors.push(`${label} ${t.id}: inconsistent evidence`);
        continue;
      }
      for (const issue of checked.issues) reasons.push(`${t.id}: ${issue}`);
      if (t.variant === 'healthy') continue;
      if (label === 'baseline') {
        if (record.detected) matrix[t.variant] = t.order;
      } else if (matrix[t.variant] === t.order && !record.detected) {
        reasons.push(`${t.variant}: ${t.order} missed the original defect`);
        matrix[t.variant] = 'MISSED';
      } else if (record.detected && matrix[t.variant] !== t.order) {
        errors.push(`${t.id}: unexpected control failure`);
      }
    }
  }
  if (errors.length) return { verdict: 'INCONCLUSIVE', reasons: errors, matrix: null };
  return { verdict: reasons.length ? 'REJECT' : 'ACCEPT_FUNCTIONALLY', matrix,
    reasons: reasons.length ? reasons : ['Healthy checks, restoration and original detections preserved.'] };
}
