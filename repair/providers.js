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

export function tirion(prompt, spawn = spawnSync) {
  const child = spawn('M:\\Tirion\\tirion.exe', [
    '--prompt', '-', '--max-model-requests', '1', '--timeout', '60', '--deny-tool', '*',
    '--prompt-permission-mode', 'fail-on-ask', '--no-memory-auto-save', '--ephemeral',
  ], { input: prompt, encoding: 'utf8', shell: false, windowsHide: true, timeout: 65000, maxBuffer: 32768 });
  if (child.error || child.signal || child.status !== 0 || !child.stdout?.trim()) {
    throw new Error('Tirion did not return a proposal');
  }
  return child.stdout;
}
