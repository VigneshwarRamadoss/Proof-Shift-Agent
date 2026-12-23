import { createHash } from 'node:crypto';
import { lstatSync, readFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { isDeepStrictEqual } from 'node:util';

const runs = resolve(import.meta.dirname, '../runs');
const defaultLog = join(runs, 'night-local-f8f0c745-6f88-43a5-a8fc-6021feb26a7c.jsonl');
const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
const categories = new Set(['TIMEOUT', 'OUTPUT_LIMIT', 'PERMISSION_DENIED', 'SPAWN_FAILED',
  'TERMINATED', 'NONZERO_EXIT', 'EMPTY_OUTPUT']);
const policy = 'Functional acceptance does not authorise a merge. SonarQube approval is unverified; independent evidence is required.';

class EvidenceError extends Error {}

function check(condition, message) {
  if (!condition) throw new EvidenceError(message);
}

function hashMatches(bytes, digest) {
  return typeof digest === 'string' && createHash('sha256').update(bytes).digest('hex') === digest.toLowerCase();
}

function decode(bytes) {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    throw new EvidenceError('Invalid UTF-8.');
  }
}

function parse(text, label) {
  try {
    return JSON.parse(text);
  } catch {
    throw new EvidenceError(`Invalid JSON or UTF-8 in ${label}.`);
  }
}

function validId(id) {
  return typeof id === 'string' && uuid.test(id);
}

function validateLog(bytes, manifest) {
  check(hashMatches(bytes, manifest?.logSha256), 'Log SHA-256 mismatch or missing digest.');
  const lines = decode(bytes).split('\n');
  if (lines.at(-1) === '') lines.pop();
  const starts = new Map();
  const jobs = new Map();
  const counts = { ACCEPT_FUNCTIONALLY: 0, REJECT: 0, INCONCLUSIVE: 0 };
  let previous = -Infinity;
  let first;
  let completion;
  let executionMs = 0;

  for (const [i, line] of lines.entries()) {
    const label = `log line ${i + 1}`;
    const row = parse(line, label);
    const time = Date.parse(row?.timestamp);
    check(Number.isFinite(time) && new Date(time).toISOString() === row.timestamp && time >= previous,
      `Invalid or out-of-order timestamp at ${label}.`);
    previous = time;
    if (i === 0) {
      check(row.event === 'NIGHT_START' && validId(row.nightId) && isDeepStrictEqual(row, manifest.start),
        'Missing or inconsistent NIGHT_START.');
      first = time;
    } else if (row.event === 'NIGHT_COMPLETE') {
      check(i === lines.length - 1, 'NIGHT_COMPLETE must be the final event.');
      completion = row;
    } else {
      const id = row.runId;
      check(['JOB_START', 'JOB_COMPLETE'].includes(row.event) && validId(id), `Unexpected event or invalid run ID at ${label}.`);
      if (row.event === 'JOB_START') {
        check(!starts.has(id), `Duplicate start: ${id}.`);
        starts.set(id, time);
      } else {
        check(starts.has(id), `Unmatched completion: ${id}.`);
        check(!jobs.has(id), `Duplicate completion: ${id}.`);
        check(typeof row.verdict === 'string' && Object.hasOwn(counts, row.verdict), `Invalid verdict: ${id}.`);
        counts[row.verdict]++;
        executionMs += time - starts.get(id);
        jobs.set(id, row);
      }
    }
  }
  for (const id of starts.keys()) check(jobs.has(id), `Unfinished experiment: ${id}.`);
  check(completion && jobs.size, 'Missing NIGHT_COMPLETE or no completed experiments.');
  check(isDeepStrictEqual(counts, completion.counts), 'Verdict counts disagree with NIGHT_COMPLETE.');
  check(isDeepStrictEqual(completion, manifest.completion), 'Manifest completion disagrees with log.');
  const elapsedMs = previous - first;
  // The runner uses a monotonic clock; event timestamps are wall-clock milliseconds.
  check(Number.isFinite(completion.elapsedHours) && completion.elapsedHours >= 0 &&
    Math.abs(completion.elapsedHours * 3600000 - elapsedMs) <= 1000, 'Inconsistent elapsed duration.');
  return { jobs, counts, elapsedMs, executionMs, start: manifest.start };
}

function reportIndex(manifest, jobs, directory) {
  check(Array.isArray(manifest.reports), 'Missing report index.');
  check(basename(directory) === 'runs' && lstatSync(directory).isDirectory(), 'Unsafe runs directory.');
  const index = new Map();
  for (const entry of manifest.reports) {
    const id = entry?.runId;
    const job = jobs.get(id);
    check(job && !index.has(id), 'Unmatched or duplicate manifest run ID.');
    const prefix = `runs/local-repair-${id}-`;
    const path = entry.path;
    check(typeof path === 'string' && path.startsWith(prefix) && path.endsWith('.json') &&
      validId(path.slice(prefix.length, -5)), `Unsafe report path: ${id}.`);
    check(path === job.report && entry.verdict === job.verdict && typeof entry.sha256 === 'string' &&
      /^[a-f0-9]{64}$/i.test(entry.sha256), `Inconsistent report metadata: ${id}.`);
    index.set(id, entry);
  }
  check(index.size === jobs.size, 'Incomplete manifest report index.');
  return index;
}

function inspectReport(directory, entry) {
  const path = join(directory, basename(entry.path));
  try {
    const stat = lstatSync(path);
    if (!stat.isFile() || stat.nlink !== 1) return { error: 'unsafe file' };
    const bytes = readFileSync(path);
    if (!hashMatches(bytes, entry.sha256)) return { error: 'SHA-256 mismatch' };
    const report = parse(decode(bytes), 'report');
    if (report?.runId !== entry.runId || report.verdict !== entry.verdict) return { error: 'identity or verdict mismatch' };
    return { report };
  } catch (error) {
    if (error.code === 'ENOENT') return { unavailable: true };
    return { error: error instanceof EvidenceError ? 'invalid JSON' : 'read failed' };
  }
}

function failure(report) {
  if (!report) return 'Unknown cause (no verified report)';
  const d = report.diagnostic;
  if (d?.provider === 'tirion' && d.stage === 'propose' && categories.has(d.failureCategory)) {
    return `Tirion subprocess: ${d.failureCategory}`;
  }
  if (report.reasons?.[0] === 'Could not complete: Run Omega investigator') return 'Investigation incomplete; cause unknown';
  if (report.reasons?.[0] === 'Outside the Test A allowlist; no candidate code executed.') return 'Outside Test A allowlist';
  return 'Unknown cause';
}

function summarize(log, index, directory) {
  const { jobs, counts, elapsedMs, executionMs } = log;
  const missing = [];
  const invalid = [];
  const failures = new Map();
  for (const [id, job] of jobs) {
    const { report, error, unavailable } = inspectReport(directory, index.get(id));
    if (unavailable) missing.push(id);
    if (error) invalid.push(`${id}: ${error}`);
    if (job.verdict !== 'ACCEPT_FUNCTIONALLY') {
      const key = `${job.verdict} — ${failure(report)}`;
      if (!failures.has(key)) failures.set(key, []);
      failures.get(key).push(id);
    }
  }
  const status = invalid.length ? 'INVALID' : missing.length ? 'INCOMPLETE' : 'CONSISTENT';
  const verified = jobs.size - missing.length - invalid.length;
  const lines = [
    `Night \`${log.start.nightId}\` started ${log.start.timestamp}.`, '',
    `**Evidence: ${status}** — log SHA-256 matches the manifest; job pairs and final counts reconcile.`,
    '', '## Logged outcomes', '',
    `- ${jobs.size} completed experiments; functional acceptance: ${(100 * counts.ACCEPT_FUNCTIONALLY / jobs.size).toFixed(2)}%.`,
    ...Object.entries(counts).map(([name, count]) => `- ${name}: ${count}`),
    `- Elapsed: ${(elapsedMs / 3600000).toFixed(4)} h (${(elapsedMs / 1000).toFixed(3)} s); mean start-to-completion: ${(executionMs / jobs.size / 1000).toFixed(3)} s.`,
    `- Reports: ${verified} verified, ${missing.length} unavailable, ${invalid.length} corrupt or unsafe.`,
    '', '## Human review', ''
  ];
  for (const [label, ids] of failures) lines.push(`- ${label} (${ids.length}): ${ids.join(', ')}`);
  if (!failures.size) lines.push('- No rejected or inconclusive experiments.');
  for (const [action, items] of [['Locate missing reports', missing], ['Investigate invalid reports', invalid]]) {
    if (items.length) lines.push(`- ${action}: ${items.slice(0, 5).join(', ')}${items.length > 5 ? ` (+${items.length - 5} more)` : ''}`);
  }
  return { ok: status === 'CONSISTENT', lines };
}

export function morningReport(logPath = defaultLog, manifestPath = join(runs, 'endurance-manifest.json')) {
  const heading = '# ProofShift morning report';
  try {
    const manifest = parse(decode(readFileSync(manifestPath)), 'manifest');
    const log = validateLog(readFileSync(logPath), manifest);
    const directory = dirname(resolve(manifestPath));
    const index = reportIndex(manifest, log.jobs, directory);
    const { ok, lines } = summarize(log, index, directory);
    return { ok, markdown: [heading, '', ...lines, '', policy].join('\n') };
  } catch (error) {
    const reason = error instanceof EvidenceError ? error.message : 'Could not read evidence.';
    return { ok: false, markdown: `${heading}\n\n**Evidence: INVALID** — ${reason} Metrics withheld.\n\n${policy}` };
  }
}

if (import.meta.main) {
  const result = morningReport(...process.argv.slice(2));
  console.log(result.markdown);
  if (!result.ok) process.exitCode = 1;
}
