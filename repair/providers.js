import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { isDeepStrictEqual, parseEnv } from 'node:util';
import { createProviderFromModel } from '@future-agi/omega-core';
import { original } from './patch.js';

export const model = 'gemini-3.1-flash-lite';
export const instruction = `Diagnose the ENV-001 execution traces. Identify which test left an override and which test failed.
Return only JSON with keys polluter and victim (test names), expected and actual (numbers). No markdown.`;

export function diagnosis(content, evidence) {
  const finding = JSON.parse(content);
  const trace = evidence.orders.find(order => order.actual === 'FAIL');
  const [polluter, victim] = trace.steps;
  if (polluter.after !== victim.before || !isDeepStrictEqual(finding, {
    polluter: polluter.name, victim: victim.name,
    expected: victim.failure.expected, actual: victim.failure.actual,
  })) throw new Error('Unverified diagnosis');
  return finding;
}

export function repairPrompt(finding, evidence) {
  return `Repair ENV-001. ${JSON.stringify(finding)}. Observed traces: ${JSON.stringify(evidence.orders)}
Replace ONLY the body of Test A below. Preserve both assertions; B is outside the patch.
${original}
Return only the replacement body, no method header, markdown, comments or blank lines.
Use exactly eight lines with semicolons and single quotes. First save process.env.PROOFSHIFT_MAX_WORKERS
in a const named previous, saved or prior. Use try { then the original assignment and assertion on
separate lines, then } finally { and an unbraced if comparing the saved value === undefined with
delete on that line. On the next line use else to restore the saved value. Close the block.`;
}

export function investigator(key, send = fetch) {
  if (!key) throw new Error('Missing project credential');
  let sent = false;
  const provider = createProviderFromModel(`gemini:${model}`, {
    env: { GEMINI_API_KEY: key }, retry: false,
    async fetch(url, init) {
      if (sent || String(url) !== 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions' ||
          init.method !== 'POST' || JSON.parse(init.body).model !== model) throw new Error('Disallowed request');
      sent = true;
      const signals = [AbortSignal.timeout(60000), init.signal].filter(Boolean);
      return send(url, { ...init, signal: AbortSignal.any(signals), redirect: 'error' });
    },
  });
  // Only expose the non-streaming API: one complete diagnosis or no handoff.
  return { id: provider.id, supports: ['text'], generate: request => provider.generate(request) };
}

export function projectInvestigator() {
  const local = parseEnv(readFileSync(new URL('../.env', import.meta.url), 'utf8'));
  return investigator(local.GEMINI_API_KEY);
}

const failureCategories = new Set([
  'SPAWN_FAILED', 'PERMISSION_DENIED', 'TIMEOUT', 'OUTPUT_LIMIT',
  'TERMINATED', 'NONZERO_EXIT', 'EMPTY_OUTPUT', 'UNKNOWN_FAILURE',
]);

function classifyTirionFailure(child) {
  const code = typeof child?.error?.code === 'string' ? child.error.code : null;
  const stderr = typeof child?.stderr === 'string' ? child.stderr : '';
  const permissionDenied = code === 'EACCES' || code === 'EPERM' ||
    /\b(?:access is denied|permission denied|os error 5)\b/i.test(stderr);
  if (code === 'ETIMEDOUT') return 'TIMEOUT';
  if (code === 'ENOBUFS') return 'OUTPUT_LIMIT';
  if (permissionDenied) return 'PERMISSION_DENIED';
  if (child?.error) return 'SPAWN_FAILED';
  if (typeof child?.signal === 'string' && /^SIG[A-Z0-9]+$/.test(child.signal)) return 'TERMINATED';
  if (typeof child?.status === 'number' && child.status !== 0) return 'NONZERO_EXIT';
  if (child?.status === 0 && !child?.stdout?.trim()) return 'EMPTY_OUTPUT';
  return 'UNKNOWN_FAILURE';
}

export class TirionSubprocessError extends Error {
  constructor(diagnostic) {
    super('Tirion did not return a proposal');
    this.name = 'TirionSubprocessError';
    this.diagnostic = Object.freeze({
      stage: 'propose',
      provider: 'tirion',
      failureCategory: failureCategories.has(diagnostic.failureCategory)
        ? diagnostic.failureCategory : 'UNKNOWN_FAILURE',
      exitCode: Number.isInteger(diagnostic.exitCode) ? diagnostic.exitCode : null,
      signal: typeof diagnostic.signal === 'string' && /^SIG[A-Z0-9]+$/.test(diagnostic.signal)
        ? diagnostic.signal : null,
      durationMs: Number.isFinite(diagnostic.durationMs) && diagnostic.durationMs >= 0
        ? Math.round(diagnostic.durationMs) : 0,
      stdoutPresent: Boolean(diagnostic.stdoutPresent),
      stderrPresent: Boolean(diagnostic.stderrPresent),
      requestOutcome: 'UNKNOWN',
      automaticRetry: false,
    });
  }
}

export function tirion(prompt, spawn = spawnSync) {
  const started = performance.now();
  const child = spawn('M:\\Tirion\\tirion.exe', [
    '--prompt', '-', '--max-model-requests', '1', '--timeout', '60', '--deny-tool', '*',
    '--prompt-permission-mode', 'fail-on-ask', '--no-memory-auto-save', '--ephemeral',
  ], { input: prompt, encoding: 'utf8', shell: false, windowsHide: true, timeout: 65000, maxBuffer: 32768 });
  const durationMs = Math.round(performance.now() - started);
  if (child?.error || child?.signal || child?.status !== 0 || !child?.stdout?.trim()) {
    throw new TirionSubprocessError({
      failureCategory: classifyTirionFailure(child),
      exitCode: child?.status,
      signal: child?.signal,
      durationMs,
      stdoutPresent: typeof child?.stdout === 'string' && child.stdout.length > 0,
      stderrPresent: typeof child?.stderr === 'string' && child.stderr.length > 0,
    });
  }
  return child.stdout;
}
