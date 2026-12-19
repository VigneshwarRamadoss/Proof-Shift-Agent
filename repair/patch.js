import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

export const hash = text => createHash('sha256').update(text).digest('hex');

// Only the reviewed ENV-001 inputs may enter the workflow. Normalize Git's Windows checkout.
export function pinned(file, blob) {
  const text = readFileSync(new URL(`../experiments/env-001/${file}`, import.meta.url), 'utf8').replaceAll('\r\n', '\n');
  const actual = createHash('sha1').update(`blob ${Buffer.byteLength(text)}\0`).update(text).digest('hex');
  if (actual !== blob) throw new Error('Baseline changed');
  return text;
}

const source = pinned('scenario.js', '8857bc61e6baf2f0da824a081874055effcc9448');
const start = source.indexOf('  A() {\n') + '  A() {\n'.length;
const end = source.indexOf('  },\n  B()');
export const original = source.slice(start, end);
const setting = 'process.env.PROOFSHIFT_MAX_WORKERS';

// A patch is ONLY the replacement body of A. No paths, agent-selected commands,
// extra statements, calculated identifiers, changed assertions or unparsed suffixes.
export function validatePatch(raw) {
  if (typeof raw !== 'string' || raw.length > 1400 || /[^\x20-\x7e\t\r\n]/.test(raw)) return null;
  const lines = raw.replaceAll('\r\n', '\n').trim().split('\n').map(line => line.trim());
  const name = /^const (previous|saved|prior) = process\.env\.PROOFSHIFT_MAX_WORKERS;$/.exec(lines[0])?.[1];
  if (!name || lines.length !== 8) return null;
  const allowed = [
    `const ${name} = ${setting};`, 'try {', `${setting} = '3';`,
    'assert.strictEqual(workerLimit(), 3);', '} finally {',
    `if (${name} === undefined) delete ${setting};`, `else ${setting} = ${name};`, '}',
  ];
  if (!lines.every((line, i) => line === allowed[i])) return null;
  const body = lines.map((line, i) => ([2, 3, 5, 6].includes(i) ? '      ' : '    ') + line + '\n').join('');
  const candidate = source.slice(0, start) + body + source.slice(end);
  return { body, candidate, sha256: hash(candidate) };
}

// Use the actual patched methods, binding their two imports to the Phase 2 observers.
export function instrument(raw) {
  const patch = validatePatch(raw);
  if (!patch) throw new Error('Unsupported candidate');
  const methods = patch.candidate.slice(source.indexOf('const tests ='), patch.candidate.indexOf('const state ='));
  return `function bind({read: workerLimit, strictEqual}) {
    const assert = {strictEqual};
    ${methods}
    return tests;
  }
  export const fixtures = { candidate: {
    A(context) { bind(context).A(); }, B(context) { bind(context).B(); }
  } };`;
}
